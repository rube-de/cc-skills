import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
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
  for (const tool of ["bash", "jq", "dirname", "mktemp", "mkdir", "mv", "cat", "grep", "printf"]) {
    const path = Bun.which(tool);
    if (path) symlinkSync(path, join(bin, tool));
  }
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

function stub(name, exitCode = 0) {
  const path = join(bin, name);
  writeFileSync(path, `#!/bin/sh\nexit ${exitCode}\n`);
  chmodSync(path, 0o755);
}

function run(...args) {
  const r = Bun.spawnSync(["bash", SCRIPT, ...args], {
    cwd: dir,
    env: { PATH: bin, HOME: dir },
  });
  return { code: r.exitCode, out: r.stdout.toString() + r.stderr.toString() };
}

const geminiRow = (out) => out.split("\n").find((l) => l.trimStart().startsWith("gemini"));

test("detect: agy signed in, no omp -> gemini recommended", () => {
  stub("agy", 0);
  expect(geminiRow(run("detect").out)).toMatch(/CLI: yes +\| Auth: yes +\| Recommended: YES/);
});

test("detect: agy signed out -> Auth: no", () => {
  stub("agy", 1);
  expect(JSON.parse(run("detect", "--json").out).gemini).toEqual({ cli: true, auth: false, recommended: false });
});

test("detect: no agy -> CLI: no, and get-available / get-quick skip gemini", () => {
  stub("omp", 0);
  expect(geminiRow(run("detect").out)).toMatch(/CLI: no/);
  expect(run("get-available").out).not.toContain("gemini");
  expect(run("get-quick").out.trim()).not.toBe("gemini");
});

test("check-cli: gemini enabled without agy reports agy, not omp", () => {
  stub("codex", 0);
  const r = run("check-cli");
  expect(r.code).toBe(1);
  expect(r.out).toContain("agy");
  expect(r.out).not.toContain("omp");
});

test("show: gemini runs via agy on gemini-4-neon-high", () => {
  expect(run("show").out).toContain("via agy: gemini-4-neon-high");
});
