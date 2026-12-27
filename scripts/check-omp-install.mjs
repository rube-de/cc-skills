#!/usr/bin/env bun
// Installs every plugin in the omp catalog into a throwaway HOME with the `omp` on PATH,
// then checks that omp finds each skill and command. Sends no prompt, so it needs no model.
// Usage: bun scripts/check-omp-install.mjs [root]

import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { basename, join, resolve } from "path";

const root = resolve(process.argv[2] ?? join(import.meta.dir, ".."));
const catalog = JSON.parse(readFileSync(join(root, ".omp-plugin/marketplace.json"), "utf-8"));
const omp = Bun.which("omp");
if (!omp) {
  console.error("omp is not on PATH: bun add -g @oh-my-pi/pi-coding-agent");
  process.exit(1);
}

const home = mkdtempSync(join(tmpdir(), "omp-install-"));
const cwd = join(home, "empty");
const env = { PATH: process.env.PATH, HOME: home, TERM: "dumb" };

function run(...args) {
  const proc = Bun.spawnSync([omp, ...args], { cwd, env, timeout: 60_000 });
  const output = `${proc.stdout}${proc.stderr}`;
  if (proc.exitCode !== 0) throw new Error(`omp ${args.join(" ")} failed:\n${output}`);
  return output;
}

function expectedCommands() {
  return catalog.plugins.flatMap(({ name, source }) => {
    const list = (dir) => (existsSync(join(root, source, dir)) ? readdirSync(join(root, source, dir)) : []);
    return [
      ...list("skills")
        .filter((skill) => existsSync(join(root, source, "skills", skill, "SKILL.md")))
        .map((skill) => `skill:${skill}`),
      ...list("commands")
        .filter((file) => file.endsWith(".md"))
        .map((file) => `${name}:${basename(file, ".md")}`),
    ];
  });
}

// get_available_commands also lists skills that disable-model-invocation hides from the system prompt.
async function availableCommands() {
  const proc = Bun.spawn(
    [omp, "--mode", "rpc", "--model", "fake/none", "--no-session", "--no-title", "--offline", "--no-lsp"],
    { cwd, env, stdin: "pipe", stdout: "pipe", stderr: "pipe", timeout: 60_000 }
  );
  const stderr = new Response(proc.stderr).text();
  proc.stdin.write('{"id":"commands","type":"get_available_commands"}\n');
  proc.stdin.flush();
  try {
    let buffer = "";
    const decoder = new TextDecoder();
    for await (const chunk of proc.stdout) {
      buffer += decoder.decode(chunk, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop();
      for (const line of lines) {
        if (!line.startsWith("{")) continue;
        const frame = JSON.parse(line);
        if (frame.id !== "commands") continue;
        if (!frame.data?.commands) throw new Error(`omp could not list its commands: ${line}`);
        return frame.data.commands.map((command) => command.name);
      }
    }
  } finally {
    proc.kill();
  }
  throw new Error(`omp exited before listing its commands:\n${await stderr}`);
}

let failure;
try {
  mkdirSync(cwd);
  mkdirSync(join(home, ".omp/agent"), { recursive: true });
  // omp won't start without a model. This one is never called.
  writeFileSync(
    join(home, ".omp/agent/models.yml"),
    `providers:
  fake:
    baseUrl: http://127.0.0.1:9/v1
    apiKey: placeholder
    api: openai-completions
    models:
      - id: none
        name: none
        contextWindow: 200000
        maxTokens: 4096
`
  );

  console.log(run("--version").trim());
  run("plugin", "marketplace", "add", root);

  const offered = [...run("plugin", "discover").matchAll(/^ {2}([a-z0-9-]+)@/gm)].map((m) => m[1]).sort();
  const listed = catalog.plugins.map((p) => p.name).sort();
  if (!Bun.deepEquals(offered, listed)) {
    throw new Error(`omp offers [${offered}], but the omp catalog lists [${listed}]`);
  }

  for (const name of listed) run("plugin", "install", `${name}@${catalog.name}`);
  console.log(`✓ ${listed.length} plugins installed: ${listed.join(", ")}`);

  const expected = expectedCommands();
  const available = new Set(await availableCommands());
  const missing = expected.filter((command) => !available.has(command));
  if (missing.length > 0) throw new Error(`omp did not find: ${missing.join(", ")}`);
  console.log(`✓ ${expected.length} skills and commands found`);
} catch (err) {
  failure = err;
} finally {
  rmSync(home, { recursive: true, force: true });
}

if (failure) {
  console.error(`✗ ${failure.message}`);
  process.exit(1);
}
