import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Runs council-config.sh with a PATH that holds only stub CLIs, so the host's agy/omp/codex never leak in.
const SCRIPT = join(import.meta.dir, "..", "scripts", "council-config.sh");

let dir;
let bin;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "council-config-"));
  bin = join(dir, "bin");
  Bun.spawnSync(["mkdir", bin]);
  for (const tool of ["bash", "jq", "dirname", "mktemp", "mkdir", "mv", "cat", "grep", "printf", "rm"]) {
    const path = Bun.which(tool);
    if (path) symlinkSync(path, join(bin, tool));
  }
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

function stub(name, body) {
  const path = join(bin, name);
  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, 0o755);
}

// Signed in only when asked `agy models`, so a probe that calls another subcommand fails.
const agy = (signedIn) => stub("agy", `[ "$1" = models ] && exit ${signedIn ? 0 : 1}; exit 2`);

function run(...args) {
  const r = Bun.spawnSync(["bash", SCRIPT, ...args], {
    cwd: dir,
    env: { PATH: bin, HOME: dir },
  });
  return { code: r.exitCode, out: r.stdout.toString() + r.stderr.toString() };
}

const geminiRow = (out) => out.split("\n").find((l) => l.trimStart().startsWith("gemini"));

test("detect: agy signed in, no omp -> gemini recommended and picked", () => {
  agy(true);
  expect(geminiRow(run("detect").out)).toMatch(/CLI: yes +\| Auth: yes +\| Recommended: YES/);
  expect(run("get-available")).toEqual({ code: 0, out: "gemini\n" });
  expect(run("get-quick")).toEqual({ code: 0, out: "gemini\n" });
});

test("detect: agy signed out -> Auth: no", () => {
  agy(false);
  expect(JSON.parse(run("detect", "--json").out).gemini).toEqual({ cli: true, auth: false, recommended: false });
});

test("detect: no agy -> CLI: no, and get-available / get-quick skip gemini", () => {
  stub("omp", "exit 0");
  stub("codex", 'echo "Logged in using ChatGPT"');
  expect(geminiRow(run("detect").out)).toMatch(/CLI: no/);
  expect(run("get-available")).toEqual({ code: 0, out: "codex\n" });
  expect(run("get-quick")).toEqual({ code: 0, out: "codex\n" });
});

test("check-cli: gemini enabled without agy reports agy, not omp", () => {
  stub("codex", "exit 0");
  const r = run("check-cli");
  expect(r.code).toBe(1);
  expect(r.out).toContain("agy");
  expect(r.out).not.toContain("omp");
});

test("a config that still sets the removed subagent backend works and ignores it", () => {
  agy(true);
  stub("codex", "exit 0");
  const config = JSON.stringify({ version: 1, subagents: { backend: "omp", "review-scorer": { enabled: false } } });
  Bun.spawnSync(["mkdir", "-p", join(dir, ".dev", "council")]);
  writeFileSync(join(dir, ".dev", "council", "config.json"), config);

  expect(run("check-cli")).toEqual({ code: 0, out: "" });
  expect(run("get-enabled-subagents")).toEqual({ code: 0, out: "claude-deep-review claude-codebase-context\n" });
  const show = run("show");
  expect(show.code).toBe(0);
  expect(show.out).not.toMatch(/backend/i);
});

test("show: gemini runs via agy on gemini-4-neon-high", () => {
  agy(true);
  const r = run("show");
  expect(r.code).toBe(0);
  expect(r.out).toContain("via agy: gemini-4-neon-high | CLI: installed");
});

test("check-cli: glm enabled still needs omp, gemini alone does not", () => {
  agy(true);
  stub("codex", "exit 0");
  expect(run("check-cli").code).toBe(0);
  expect(run("write", "glm", "true").code).toBe(0);
  const r = run("check-cli");
  expect(r.code).toBe(1);
  expect(r.out).toContain("omp");
});

// Headers as `omp usage` prints them; a login that expired stays listed with 0 accounts.
const ompUsage = (glm, kimi) => stub("omp", `echo "Kimi Code (China) — ${kimi}"; echo "  ✗ abc — disabled 61d ago"; echo "Z.AI (API Key) — ${glm}"`);

test("detect: a provider omp lists with 0 accounts is not signed in", () => {
  ompUsage("1 account", "0 accounts");
  const detected = JSON.parse(run("detect", "--json").out);
  expect(detected.glm.auth).toBe(true);
  expect(detected.kimi.auth).toBe(false);
  ompUsage("0 accounts", "10 accounts");
  const swapped = JSON.parse(run("detect", "--json").out);
  expect(swapped.glm.auth).toBe(false);
  expect(swapped.kimi.auth).toBe(true);
});

test("init --auto leaves kimi off even when it is signed in; write turns it on", () => {
  ompUsage("1 account", "1 account");
  expect(run("init", "--auto").code).toBe(0);
  expect(run("get-enabled").out).toBe("glm\n");
  expect(run("write", "kimi", "true").code).toBe(0);
  expect(run("get-available").out).toBe("glm kimi\n");
});

test("get-timeout: defaults to 300s and rejects 0", () => {
  expect(run("get-timeout").out).toBe("300\n");
  expect(run("set-timeout", "0").code).not.toBe(0);
});

// Claude Code fills in only the ${…} form, and no shell variable survives from one Bash call to the next.
test("/council:config calls the script by its substituted path", () => {
  const doc = readFileSync(join(import.meta.dir, "..", "commands", "config.md"), "utf8");
  const calls = [...doc.matchAll(/```bash\n([\s\S]*?)```/g)].flatMap((m) => m[1].trim().split("\n"));
  expect(calls.length).toBeGreaterThan(10);
  expect(calls.filter((c) => !c.trim().startsWith('"${CLAUDE_PLUGIN_ROOT}/scripts/council-config.sh" '))).toEqual([]);
});
