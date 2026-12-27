import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

// Runs ask-omp.sh against a stub omp that replays events recorded from omp 19.8.14.
const COUNCIL = join(import.meta.dir, "..");
const SCRIPT = join(COUNCIL, "scripts", "ask-omp.sh");

let dir;

beforeEach(() => (dir = realpathSync(mkdtempSync(join(tmpdir(), "ask-omp-")))));
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const answer = (provider, model, text, extra = {}) => ({
  type: "message_end",
  message: { role: "assistant", provider, model, stopReason: "stop", content: [{ type: "thinking", thinking: "hm" }, { type: "text", text }], ...extra },
});

function ask(events, { exit = 0, args = ["kimi-code/k3", "Review this"] } = {}) {
  writeFileSync(join(dir, "events"), events.map((e) => (typeof e === "string" ? e : JSON.stringify(e))).join("\n") + "\n");
  writeFileSync(
    join(dir, "omp"),
    `#!/bin/bash
printf '%s\\n' "$@" > "${dir}/args"
pwd > "${dir}/cwd"
while [ $# -gt 0 ]; do [ "$1" = --config ] && cat "$2" > "${dir}/config"; shift; done
cat "${dir}/events"
[ ${exit} = 0 ] || echo "No API key found for kimi-code." >&2
exit ${exit}
`,
  );
  chmodSync(join(dir, "omp"), 0o755);
  const r = Bun.spawnSync(["bash", SCRIPT, ...args], { cwd: dir, env: { ...process.env, PATH: `${dir}${delimiter}${process.env.PATH}` } });
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
}

test("prints only the answer when the requested model gave it", () => {
  const user = { type: "message_end", message: { role: "user", content: [{ type: "text", text: "Review this" }] } };
  expect(ask(["Working...", { type: "session" }, user, answer("kimi-code", "k3", "Looks good")])).toEqual({ code: 0, out: "Looks good\n", err: "" });
});

test("ignores the effort suffix when it compares models", () => {
  const r = ask([answer("zai", "glm-5.3", "Fine")], { args: ["zai/glm-5.3:max", "Review this"] });
  expect(r).toEqual({ code: 0, out: "Fine\n", err: "" });
  expect(readFileSync(join(dir, "args"), "utf8")).toContain("--model\nzai/glm-5.3:max\n");
});

test("rejects an answer from another model and doesn't print it", () => {
  const r = ask([answer("openai-codex", "gpt-6.3-astra", "I am GPT")]);
  expect(r.code).not.toBe(0);
  expect(r.out).toBe("");
  expect(r.err).toContain("openai-codex/gpt-6.3-astra answered instead of kimi-code/k3");
});

test("rejects the same model name from another provider", () => {
  expect(ask([answer("other", "k3", "Hi")]).code).not.toBe(0);
});

test("fails without output when omp fails, and passes its reason on", () => {
  const r = ask([], { exit: 1 });
  expect(r.code).not.toBe(0);
  expect(r.out).toBe("");
  expect(r.err).toContain("No API key found for kimi-code.");
});

test("fails when the model errored, was cut off, or said nothing", () => {
  expect(ask([answer("kimi-code", "k3", "", { stopReason: "error", errorMessage: "quota used up" })]).err).toContain("quota used up");
  expect(ask([answer("kimi-code", "k3", "Half a rev", { stopReason: "length" })]).code).not.toBe(0);
  expect(ask([answer("kimi-code", "k3", "")]).code).not.toBe(0);
  expect(ask([{ type: "session" }]).code).not.toBe(0);
});

test("turns omp's model fallback off and runs outside the caller's directory", () => {
  ask([answer("kimi-code", "k3", "ok")]);
  expect(Bun.YAML.parse(readFileSync(join(dir, "config"), "utf8"))).toEqual({ retry: { modelFallback: false } });
  expect(readFileSync(join(dir, "args"), "utf8")).toContain("--no-tools\n");
  const cwd = readFileSync(join(dir, "cwd"), "utf8").trim();
  expect(cwd).not.toBe(dir);
  expect(existsSync(cwd)).toBe(false);
});

test("no council doc calls glm or kimi through plain omp -p", () => {
  const bad = readdirSync(COUNCIL, { recursive: true })
    .filter((p) => p.endsWith(".md"))
    .flatMap((p) => readFileSync(join(COUNCIL, p), "utf8").split("\n").map((line, i) => ({ line, at: `${p}:${i + 1}` })))
    .filter(({ line }) => /\bomp (-p|--print)\b.*--model[= ]"?(zai|kimi-code)\//.test(line));
  expect(bad.map(({ at }) => at)).toEqual([]);
});
