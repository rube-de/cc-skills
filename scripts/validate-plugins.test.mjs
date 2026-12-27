import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

const SCRIPT = join(import.meta.dir, "validate-plugins.mjs");

let root;
afterEach(() => root && rmSync(root, { recursive: true, force: true }));

// A one-plugin marketplace, in both catalogs, that passes every other check, with the given agent file.
function fixture(agentFrontmatter) {
  root = mkdtempSync(join(tmpdir(), "validate-plugins-"));
  mkdirSync(join(root, ".claude-plugin"));
  writeFileSync(
    join(root, ".claude-plugin/marketplace.json"),
    JSON.stringify({
      name: "fixture",
      version: "1.0.0",
      description: "Fixture marketplace",
      owner: { name: "fixture" },
      plugins: [
        {
          name: "demo",
          description: "A demo plugin for the validator tests",
          version: "1.0.0",
          source: "./plugins/demo",
          category: "development",
        },
      ],
    })
  );
  mkdirSync(join(root, ".omp-plugin"));
  writeFileSync(join(root, ".omp-plugin/marketplace.json"), JSON.stringify(readCatalog(root)));
  mkdirSync(join(root, "plugins/demo/agents"), { recursive: true });
  writeFileSync(join(root, "plugins/demo/agents/helper.md"), `---\n${agentFrontmatter}\n---\n\nYou help.\n`);
  return root;
}

const readCatalog = (dir) => JSON.parse(readFileSync(join(dir, ".claude-plugin/marketplace.json"), "utf-8"));

// The fixture with its omp catalog edited.
function ompFixture(edit) {
  const dir = fixture(CLEAN);
  const catalog = readCatalog(dir);
  edit(catalog);
  writeFileSync(join(dir, ".omp-plugin/marketplace.json"), JSON.stringify(catalog));
  return dir;
}

function run(...args) {
  const proc = Bun.spawnSync([process.execPath, SCRIPT, ...args]);
  return { exitCode: proc.exitCode, stdout: proc.stdout.toString(), stderr: proc.stderr.toString() };
}

const validate = (dir) => run("--root", dir);

const CLEAN = `name: helper\ndescription: "Helps."\ntools: Read`;

describe("validate-plugins.mjs omp catalog check", () => {
  test("passes when every omp entry matches the Claude catalog", () => {
    const { exitCode, stdout } = validate(ompFixture(() => {}));
    expect(stdout).toContain("✓ omp catalog matches the Claude catalog");
    expect(exitCode).toBe(0);
  });

  test("fails without an omp catalog, since omp would then offer every Claude plugin", () => {
    const dir = fixture(CLEAN);
    rmSync(join(dir, ".omp-plugin"), { recursive: true });
    const { exitCode, stdout } = validate(dir);
    expect(exitCode).toBe(1);
    expect(stdout).toContain(".omp-plugin/marketplace.json is missing");
  });

  test("fails on a plugin the Claude catalog doesn't have", () => {
    const { exitCode, stdout } = validate(ompFixture((c) => (c.plugins[0].name = "other")));
    expect(exitCode).toBe(1);
    expect(stdout).toContain("other: not in .claude-plugin/marketplace.json");
  });

  for (const [field, value] of [
    ["version", "1.0.1"],
    ["description", "A different description"],
    ["source", "./plugins/elsewhere"],
    ["category", "quality"],
    ["author", { name: "someone else" }],
    ["keywords", ["extra"]],
  ]) {
    test(`fails when ${field} differs, naming the plugin and field`, () => {
      const { exitCode, stdout } = validate(ompFixture((c) => (c.plugins[0][field] = value)));
      expect(exitCode).toBe(1);
      expect(stdout).toContain(`demo: "${field}" differs`);
    });
  }

  test("fails when the marketplace name differs, since users install <plugin>@<name>", () => {
    const { exitCode, stdout } = validate(ompFixture((c) => (c.name = "renamed")));
    expect(exitCode).toBe(1);
    expect(stdout).toContain('marketplace "name" differs');
  });

  test("fails when the omp catalog breaks the schema", () => {
    const { exitCode, stdout } = validate(ompFixture((c) => delete c.owner));
    expect(exitCode).toBe(1);
    expect(stdout).toContain("must have required property 'owner'");
  });
});

describe("validate-plugins.mjs omp skill text check", () => {
  // The fixture with a skill made of the given body and, optionally, a linked file.
  function skillFixture(body, linked) {
    const dir = fixture(CLEAN);
    const skill = join(dir, "plugins/demo/skills/run");
    mkdirSync(skill, { recursive: true });
    writeFileSync(join(skill, "SKILL.md"), `---\nname: run\ndescription: Runs the demo.\n---\n\n${body}\n`);
    if (linked) writeFileSync(join(skill, "WORKFLOWS.md"), `${linked}\n`);
    return dir;
  }

  const PATH_NOTE = "If `CLAUDE_PLUGIN_ROOT` still shows as an unexpanded placeholder, use the plugin's folder.";
  const NAME_NOTE = "Launch `demo:helper` in Claude Code and `helper` in omp.";

  test("passes when both notes are there", () => {
    const body = `${PATH_NOTE}\n\n${NAME_NOTE}\n\nsh "\${CLAUDE_PLUGIN_ROOT}/scripts/run.sh"`;
    const { exitCode, stdout } = validate(skillFixture(body, `${NAME_NOTE}\n\nTask(demo:helper)`));
    expect(stdout).toContain("✓ omp plugins' skill text works on omp");
    expect(exitCode).toBe(0);
  });

  test("fails on CLAUDE_SKILL_DIR, which omp never expands", () => {
    const { exitCode, stdout } = validate(skillFixture('sh "${CLAUDE_SKILL_DIR}/run.sh"'));
    expect(exitCode).toBe(1);
    expect(stdout).toContain("plugins/demo/skills/run/SKILL.md: omp never expands ${CLAUDE_SKILL_DIR}");
  });

  test("fails when a linked file uses CLAUDE_PLUGIN_ROOT and SKILL.md has no path note", () => {
    const { exitCode, stdout } = validate(skillFixture("Read WORKFLOWS.md.", 'sh "${CLAUDE_PLUGIN_ROOT}/run.sh"'));
    expect(exitCode).toBe(1);
    expect(stdout).toContain("plugins/demo/skills/run/SKILL.md: say what to do when CLAUDE_PLUGIN_ROOT isn't expanded");
  });

  test("fails on a prefixed agent name in a file that doesn't give omp's name", () => {
    const { exitCode, stdout } = validate(skillFixture(NAME_NOTE, "Task(demo:helper)"));
    expect(exitCode).toBe(1);
    expect(stdout).toContain('plugins/demo/skills/run/WORKFLOWS.md: "demo:helper" is unknown on omp');
  });

  test("fails on a command that asks with AskUserQuestion only", () => {
    const dir = fixture(CLEAN);
    mkdirSync(join(dir, "plugins/demo/commands"));
    writeFileSync(join(dir, "plugins/demo/commands/config.md"), "Ask with `AskUserQuestion`.\n");
    const { exitCode, stdout } = validate(dir);
    expect(exitCode).toBe(1);
    expect(stdout).toContain("plugins/demo/commands/config.md: omp has no AskUserQuestion");
  });

  test("fails on a skill that asks with AskUserQuestion only", () => {
    const { exitCode, stdout } = validate(skillFixture("Read WORKFLOWS.md.", "Ask with `AskUserQuestion`."));
    expect(exitCode).toBe(1);
    expect(stdout).toContain("plugins/demo/skills/run: omp has no AskUserQuestion");
  });

  test("fails when omp's `ask` is only mentioned on an unrelated line", () => {
    const body = "Ask with `AskUserQuestion`.\n\nOn omp, never `ask` twice.";
    expect(validate(skillFixture(body)).stdout).toContain("plugins/demo/skills/run: omp has no AskUserQuestion");
  });

  test("passes when a linked file names omp's question tool, or only allowed-tools lists AskUserQuestion", () => {
    const both = "Ask with `AskUserQuestion` (Claude Code) or `ask` (omp).";
    const dir = skillFixture("`AskUserQuestion` routing is in WORKFLOWS.md.", both);
    mkdirSync(join(dir, "plugins/demo/commands"));
    writeFileSync(join(dir, "plugins/demo/commands/config.md"), "---\nallowed-tools: [AskUserQuestion]\n---\n\nShow it.\n");
    const { exitCode, stdout } = validate(dir);
    expect(stdout).toContain("✓ omp plugins' skill text works on omp");
    expect(exitCode).toBe(0);
  });

  test("checks a skill folder that is a symlink, and ignores a broken one", () => {
    const dir = skillFixture("Ask with `AskUserQuestion`.");
    const skills = join(dir, "plugins/demo/skills");
    renameSync(join(skills, "run"), join(dir, "shared-run"));
    symlinkSync(join(dir, "shared-run"), join(skills, "run"));
    symlinkSync(join(dir, "gone"), join(skills, "broken"));
    const { exitCode, stdout } = validate(dir);
    expect(exitCode).toBe(1);
    expect(stdout).toContain("plugins/demo/skills/run: omp has no AskUserQuestion");
  });

  test("ignores a stray file in skills/, such as .DS_Store", () => {
    const dir = skillFixture("Do it.");
    writeFileSync(join(dir, "plugins/demo/skills/.DS_Store"), "x");
    const { exitCode, stdout } = validate(dir);
    expect(stdout).toContain("✓ omp plugins' skill text works on omp");
    expect(exitCode).toBe(0);
  });

  test("leaves plugins outside the omp catalog alone", () => {
    const dir = skillFixture('sh "${CLAUDE_SKILL_DIR}/run.sh"');
    const catalog = readCatalog(dir);
    catalog.plugins = [];
    writeFileSync(join(dir, ".omp-plugin/marketplace.json"), JSON.stringify(catalog));
    expect(validate(dir).stdout).not.toContain("omp never expands");
  });
});

describe("validate-plugins.mjs agent frontmatter check", () => {
  test("passes a clean plugin agent", () => {
    const { exitCode, stdout } = validate(fixture(CLEAN));
    expect(stdout).toContain("✓ Plugin agent frontmatter valid");
    expect(exitCode).toBe(0);
  });

  for (const field of ["hooks", "mcpServers", "permissionMode", "initialPrompt"]) {
    test(`fails on ${field}, naming the file and field`, () => {
      const { exitCode, stdout } = validate(fixture(`${CLEAN}\n${field}: x`));
      expect(exitCode).toBe(1);
      expect(stdout).toContain(`plugins/demo/agents/helper.md: "${field}" is ignored for plugin agents`);
    });
  }

  test("checks agents in subfolders of agents/", () => {
    const dir = fixture(CLEAN);
    mkdirSync(join(dir, "plugins/demo/agents/review"));
    writeFileSync(join(dir, "plugins/demo/agents/review/security.md"), `---\n${CLEAN}\nhooks: x\n---\n\nYou review.\n`);
    const { exitCode, stdout } = validate(dir);
    expect(exitCode).toBe(1);
    expect(stdout).toContain('plugins/demo/agents/review/security.md: "hooks" is ignored for plugin agents');
  });

  test("fails on frontmatter that is not valid YAML, naming the file", () => {
    const { exitCode, stdout } = validate(fixture(`name: helper\ndescription: "Line one.\n\nLine two."\ntools: Read`));
    expect(exitCode).toBe(1);
    expect(stdout).toContain("plugins/demo/agents/helper.md: frontmatter is not valid YAML");
  });
});

describe("validate-plugins.mjs --root", () => {
  test("accepts --root=<dir>", () => {
    const { exitCode, stdout } = run(`--root=${fixture(`${CLEAN}\nhooks: x`)}`);
    expect(stdout).toContain('"hooks" is ignored');
    expect(exitCode).toBe(1);
  });

  test("rejects --root without a value", () => {
    const { exitCode, stderr } = run("--root");
    expect(exitCode).toBe(1);
    expect(stderr).toContain("Usage:");
  });

  test("rejects a directory without a marketplace", () => {
    root = mkdtempSync(join(tmpdir(), "validate-plugins-"));
    const { exitCode, stderr } = run("--root", root);
    expect(exitCode).toBe(1);
    expect(stderr).toContain("No .claude-plugin/marketplace.json");
  });

  test("rejects unknown flags", () => {
    const { exitCode, stderr } = run("--rot", "x");
    expect(exitCode).toBe(1);
    expect(stderr).toContain("Usage:");
  });
});
