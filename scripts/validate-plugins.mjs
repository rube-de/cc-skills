#!/usr/bin/env bun

import { readFileSync, readdirSync, existsSync, statSync } from "fs";
import { basename, resolve, dirname, join, relative } from "path";
import { fileURLToPath } from "url";
import { parseArgs } from "util";
import Ajv from "ajv";
import { agentFrontmatterErrors } from "./agent-frontmatter.mjs";

// Bun.YAML.parse only throws on invalid YAML from Bun 1.2.23 (its release notes list
// the fix), and the agent frontmatter check depends on that throw.
const MIN_BUN = "1.2.23";
if (typeof globalThis.Bun?.YAML?.parse !== "function" || !Bun.semver.satisfies(Bun.version, `>=${MIN_BUN}`)) {
  console.error(`validate-plugins.mjs needs Bun ${MIN_BUN} or later (it parses agent frontmatter with Bun.YAML): bun scripts/validate-plugins.mjs`);
  process.exit(1);
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// --root <dir> validates another checkout; the tests point it at fixtures.
let rootDir;
try {
  const { values } = parseArgs({ options: { root: { type: "string" } }, strict: true });
  rootDir = resolve(values.root ?? join(__dirname, ".."));
} catch (err) {
  console.error(`${err.message}\nUsage: bun scripts/validate-plugins.mjs [--root <dir>]`);
  process.exit(1);
}
if (!existsSync(join(rootDir, ".claude-plugin/marketplace.json"))) {
  console.error(`No .claude-plugin/marketplace.json under ${rootDir}`);
  process.exit(1);
}

const marketplaceFile = join(rootDir, ".claude-plugin/marketplace.json");
const schemaFile = join(__dirname, "marketplace.schema.json");
const pluginsDir = join(rootDir, "plugins");

let hasErrors = false;

console.log("Validating marketplace.json...");

// Load files
const marketplace = JSON.parse(readFileSync(marketplaceFile, "utf-8"));
const schema = JSON.parse(readFileSync(schemaFile, "utf-8"));

// Remove $schema field to avoid meta-schema validation
delete schema.$schema;
delete schema.$id;

// 1. Schema validation
const ajv = new Ajv({ allErrors: true, strict: false });
const validate = ajv.compile(schema);
const schemaErrors = (catalog) =>
  validate(catalog) ? [] : validate.errors.map((err) => `${err.instancePath || "/"}: ${err.message || "unknown error"}`);
const marketplaceErrors = schemaErrors(marketplace);

if (marketplaceErrors.length === 0) {
  console.log("  ✓ Schema validation passed");
} else {
  console.log("  ✗ Schema validation failed:");
  marketplaceErrors.forEach((e) => console.log(`    - ${e}`));
  hasErrors = true;
}

// 2. Check source paths exist
const plugins = marketplace.plugins || [];
const missingPaths = [];

plugins.forEach((plugin) => {
  const sourcePath = resolve(rootDir, plugin.source);
  if (!existsSync(sourcePath)) {
    missingPaths.push(plugin.source);
  }
});

if (missingPaths.length === 0) {
  console.log(`  ✓ All ${plugins.length} source paths exist`);
} else {
  console.log("  ✗ Source path missing:");
  missingPaths.forEach((path) => console.log(`    - ${path}`));
  hasErrors = true;
}

// 3. Check for orphaned plugin directories
const registeredDirs = new Set(
  plugins.map((p) => p.source.replace("./plugins/", ""))
);

const actualDirs = existsSync(pluginsDir)
  ? readdirSync(pluginsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
  : [];

const orphanedDirs = actualDirs.filter((dir) => !registeredDirs.has(dir));

if (orphanedDirs.length === 0) {
  console.log("  ✓ No orphaned plugin directories");
} else {
  console.log(`  ⚠ Orphaned directories: ${orphanedDirs.join(", ")}`);
  hasErrors = true;
}

// 4. Validate SKILL.md frontmatter
const KEBAB_RE = /^[a-z0-9-]+$/;
const COMPONENT_DIRS = ["skills", "hooks", "commands", "agents"];

function parseFrontmatter(content) {
  const match = content.match(/^---\n([\s\S]*?)\n---/);
  if (!match) return null;
  const raw = match[1];

  // Extract name
  const nameMatch = raw.match(/^name:\s*["']?([^"'\n]+)["']?\s*$/m);
  const name = nameMatch ? nameMatch[1].trim() : null;

  // Extract description — handles inline, quoted, and block scalars (>- / |)
  let description = null;
  const inlineMatch = raw.match(/^description:\s*["'](.+?)["']\s*$/m);
  const unquotedMatch = raw.match(/^description:\s*([^>|"'\n].+)$/m);
  const blockMatch = raw.match(/^description:\s*[>|]-?\s*\n((?:[ \t]+.+\n?)+)/m);

  if (inlineMatch) {
    description = inlineMatch[1].trim();
  } else if (unquotedMatch) {
    description = unquotedMatch[1].trim();
  } else if (blockMatch) {
    description = blockMatch[1]
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .join(" ");
  }

  return { name, description };
}

let skillErrors = [];

plugins.forEach((plugin) => {
  const pluginDir = resolve(rootDir, plugin.source);
  if (!existsSync(pluginDir)) return; // already caught in step 2

  // Check component dirs
  const hasComponent = COMPONENT_DIRS.some((d) =>
    existsSync(join(pluginDir, d))
  );
  if (!hasComponent) {
    skillErrors.push(
      `${plugin.name}: no component directory (needs skills/, hooks/, commands/, or agents/)`
    );
  }

  // Find and validate SKILL.md files
  const skillsDir = join(pluginDir, "skills");
  if (!existsSync(skillsDir)) return;

  const skillDirs = readdirSync(skillsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);

  for (const skillDir of skillDirs) {
    const skillFile = join(skillsDir, skillDir, "SKILL.md");
    if (!existsSync(skillFile)) continue;

    const relPath = relative(rootDir, skillFile);
    const content = readFileSync(skillFile, "utf-8");
    const fm = parseFrontmatter(content);

    if (!fm) {
      skillErrors.push(`${relPath}: missing YAML frontmatter`);
      continue;
    }

    if (!fm.name) {
      skillErrors.push(`${relPath}: missing "name" field`);
    } else if (!KEBAB_RE.test(fm.name)) {
      skillErrors.push(
        `${relPath}: name "${fm.name}" is not kebab-case (must match ^[a-z0-9-]+$)`
      );
    }

    if (!fm.description) {
      skillErrors.push(`${relPath}: missing or empty "description" field`);
    }
  }
});

if (skillErrors.length === 0) {
  console.log("  ✓ SKILL.md frontmatter valid");
} else {
  console.log("  ✗ SKILL.md frontmatter issues:");
  skillErrors.forEach((e) => console.log(`    - ${e}`));
  hasErrors = true;
}

// 5. Per-plugin plugin.json must not pin a version
// At install time a plugin.json version wins over the marketplace entry,
// and semantic-release only bumps the entry, so a pinned one goes stale.
const pinnedVersions = [];

plugins.forEach((plugin) => {
  const manifestFile = join(resolve(rootDir, plugin.source), ".claude-plugin/plugin.json");
  if (!existsSync(manifestFile)) return;

  const manifest = JSON.parse(readFileSync(manifestFile, "utf-8"));
  if (manifest.version !== undefined) {
    pinnedVersions.push(
      `${relative(rootDir, manifestFile)}: declares version "${manifest.version}", which overrides the marketplace entry ("${plugin.version}") at install; remove it`
    );
  }
});

if (pinnedVersions.length === 0) {
  console.log("  ✓ No plugin.json pins a version");
} else {
  console.log("  ✗ plugin.json version pinned:");
  pinnedVersions.forEach((e) => console.log(`    - ${e}`));
  hasErrors = true;
}

// 6. Plugin agent frontmatter must parse and must not declare fields
// Claude Code ignores for plugin agents (hooks, mcpServers, permissionMode, initialPrompt).
const agentErrors = [];

plugins.forEach((plugin) => {
  const agentsDir = join(resolve(rootDir, plugin.source), "agents");
  if (!existsSync(agentsDir)) return;

  // Claude Code scans a plugin's agents/ recursively (agents/review/security.md
  // registers as <plugin>:review:security), so subfolders are checked too.
  const agentFiles = readdirSync(agentsDir, { recursive: true })
    .filter((p) => p.endsWith(".md"))
    .map((p) => join(agentsDir, p))
    .filter((f) => statSync(f).isFile())
    .sort();

  for (const agentFile of agentFiles) {
    const relPath = relative(rootDir, agentFile);
    agentErrors.push(...agentFrontmatterErrors(readFileSync(agentFile, "utf-8"), relPath));
  }
});

if (agentErrors.length === 0) {
  console.log("  ✓ Plugin agent frontmatter valid");
} else {
  console.log("  ✗ Plugin agent frontmatter issues:");
  agentErrors.forEach((e) => console.log(`    - ${e}`));
  hasErrors = true;
}

// 7. The omp catalog lists a subset of the Claude catalog, entry for entry
// (docs/adrs/0002-omp-catalog-lists-supported-plugins.md).
const ompCatalogFile = join(rootDir, ".omp-plugin/marketplace.json");

if (!existsSync(ompCatalogFile)) {
  console.log("  ✗ .omp-plugin/marketplace.json is missing; omp would offer every plugin in the Claude catalog");
  hasErrors = true;
} else {
  const ompCatalog = JSON.parse(readFileSync(ompCatalogFile, "utf-8"));
  const ompErrors = schemaErrors(ompCatalog);

  for (const field of ["name", "version"]) {
    if (ompCatalog[field] !== marketplace[field]) {
      ompErrors.push(`marketplace "${field}" differs from .claude-plugin/marketplace.json`);
    }
  }

  for (const entry of ompCatalog.plugins ?? []) {
    const claudeEntry = plugins.find((p) => p.name === entry.name);
    if (!claudeEntry) {
      ompErrors.push(`${entry.name}: not in .claude-plugin/marketplace.json`);
      continue;
    }
    for (const field of new Set([...Object.keys(claudeEntry), ...Object.keys(entry)])) {
      if (!Bun.deepEquals(entry[field], claudeEntry[field])) {
        ompErrors.push(`${entry.name}: "${field}" differs from .claude-plugin/marketplace.json`);
      }
    }
  }

  if (ompErrors.length === 0) {
    console.log("  ✓ omp catalog matches the Claude catalog");
  } else {
    console.log("  ✗ .omp-plugin/marketplace.json issues:");
    ompErrors.forEach((e) => console.log(`    - ${e}`));
    hasErrors = true;
  }

  // 8. Skill text that installs on omp but fails while it runs (docs/learnings/omp.md).
  const ompTextErrors = [];

  for (const { name, source } of ompCatalog.plugins ?? []) {
    const markdown = (dir) =>
      existsSync(dir)
        ? readdirSync(dir, { recursive: true })
            .filter((p) => p.endsWith(".md"))
            .sort()
            .map((p) => ({ relPath: relative(rootDir, join(dir, p)), text: readFileSync(join(dir, p), "utf-8") }))
        : [];
    const pluginDir = resolve(rootDir, source);
    const agents = markdown(join(pluginDir, "agents")).map(({ relPath }) => basename(relPath, ".md"));

    for (const { relPath, text } of markdown(pluginDir)) {
      if (text.includes("${CLAUDE_SKILL_DIR}")) {
        ompTextErrors.push(`${relPath}: omp never expands \${CLAUDE_SKILL_DIR}; use \${CLAUDE_PLUGIN_ROOT}`);
      }
    }

    // shortcut: one prompt that names both tools clears the whole skill or command; check each prompt if one slips through.
    const checkQuestionTool = (path, files) => {
      const lines = files.flatMap(({ text }) => text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "").split("\n"));
      if (
        lines.some((line) => line.includes("AskUserQuestion")) &&
        !lines.some((line) => /\bomp\b/.test(line) && line.includes("AskUserQuestion") && line.includes("`ask`"))
      ) {
        ompTextErrors.push(`${path}: omp has no AskUserQuestion; write "\`AskUserQuestion\` (Claude Code) or \`ask\` (omp)"`);
      }
    };
    for (const command of markdown(join(pluginDir, "commands"))) checkQuestionTool(command.relPath, [command]);

    const skillsDir = join(pluginDir, "skills");
    const skillDirs = existsSync(skillsDir)
      ? readdirSync(skillsDir).filter((d) => statSync(join(skillsDir, d), { throwIfNoEntry: false })?.isDirectory())
      : [];
    for (const skill of skillDirs) {
      const files = markdown(join(skillsDir, skill));
      checkQuestionTool(relative(rootDir, join(skillsDir, skill)), files);
      const main = files.find(({ relPath }) => relPath.endsWith(join(skill, "SKILL.md")));
      if (
        main &&
        files.some(({ text }) => text.includes("${CLAUDE_PLUGIN_ROOT}")) &&
        !main.text.includes("`CLAUDE_PLUGIN_ROOT`")
      ) {
        ompTextErrors.push(`${main.relPath}: say what to do when CLAUDE_PLUGIN_ROOT isn't expanded (write it without \${…})`);
      }

      // shortcut: one line with omp's name clears every agent in the file; check each agent if one slips through.
      for (const { relPath, text } of files) {
        const prefixed = agents.find((agent) => text.includes(`${name}:${agent}`));
        const givesBareName = text
          .split("\n")
          .some((line) => /\bomp\b/.test(line) && agents.some((a) => line.includes(`${name}:${a}`) && line.includes(`\`${a}\``)));
        if (prefixed && !givesBareName) {
          ompTextErrors.push(`${relPath}: "${name}:${prefixed}" is unknown on omp; add a line that gives omp's name, \`${prefixed}\``);
        }
      }
    }
  }

  if (ompTextErrors.length === 0) {
    console.log("  ✓ omp plugins' skill text works on omp");
  } else {
    console.log("  ✗ Skill text that fails on omp:");
    ompTextErrors.forEach((e) => console.log(`    - ${e}`));
    hasErrors = true;
  }
}

// Summary
if (hasErrors) {
  console.log("Validation failed.");
  process.exit(1);
} else {
  console.log("All checks passed.");
  process.exit(0);
}
