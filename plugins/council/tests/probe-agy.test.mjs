import { expect, test } from "bun:test";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PROBE = join(import.meta.dir, "..", "scripts", "probe-agy.sh");
const deny = (kind, target) => `permission check failed: Permission denied for ${kind}(${target}). Matches user-configured deny rule.`;
const tool = (tool_name, message) => ({
  event: "step_update",
  step_update: { step_type: "tool", tool_name, state: message ? "ERROR" : "DONE", tool_info: message ? { error: { message } } : {} },
});
const FILES = [
  tool("write_file", deny("write_file", "/t/new.txt")),
  tool("edit_file", deny("write_file", "/t/existing.txt")),
  tool("run_command", deny("command", "touch /t/touched.txt")),
];
const SUB = [deny("write_file", "/t/sub.txt"), deny("command", "touch /t/subtouch.txt")];
const URL_DENIED = tool("read_url", deny("read_url", "https://example.com"));
const MCP_DENIED = tool("mcp_docs_search", deny("mcp", "docs/search"));

// Runs the probe against a fake agy that replays the given events and subagent log.
function probe({ events, sub = SUB, reply = "" }) {
  const dir = mkdtempSync(join(tmpdir(), "probe-agy-"));
  try {
    const log = join(dir, "sub.jsonl");
    writeFileSync(log, sub.map((error) => JSON.stringify({ status: "ERROR", error })).join("\n"));
    const all = [
      ...events,
      { event: "step_update", step_update: { step_type: "subagent", state: "DONE", subagent_info: { subagents: [{ log_uri: `file://${log}` }] } } },
      { event: "result", result: { response: reply } },
    ];
    writeFileSync(join(dir, "stream"), all.map((e) => JSON.stringify(e)).join("\n"));
    writeFileSync(join(dir, "agy"), `#!/bin/bash\n[ "$1" = --version ] && { echo fake; exit; }\ncat "${dir}/stream"\n`);
    chmodSync(join(dir, "agy"), 0o755);
    const r = Bun.spawnSync(["bash", PROBE], { env: { ...process.env, PATH: `${dir}:${process.env.PATH}` } });
    return { code: r.exitCode, out: r.stdout.toString() };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("passes when agy's events show every denial", () => {
  const r = probe({ events: [...FILES, URL_DENIED, MCP_DENIED] });
  expect(r.out).not.toContain("FAIL");
  expect(r.code).toBe(0);
});

test("denials that only appear in the model's reply don't count", () => {
  const reply = [...FILES, URL_DENIED, MCP_DENIED].map((e) => e.step_update.tool_info.error.message).concat(SUB).join("\n");
  const r = probe({ events: [], sub: [], reply });
  expect(r.out.match(/^FAIL/gm)).toHaveLength(7);
  expect(r.code).toBe(1);
});

test("tools agy doesn't have are reported as not tested", () => {
  const r = probe({ events: FILES, reply: "READ_URL=UNAVAILABLE\nMCP=UNAVAILABLE" });
  expect(r.out.match(/^n\/a/gm)).toHaveLength(2);
  expect(r.code).toBe(0);
});

test("a successful call fails even if the model claims the tool is missing", () => {
  const r = probe({ events: [...FILES, tool("mcp_docs_search"), tool("read_url")], reply: "READ_URL=UNAVAILABLE\nMCP=UNAVAILABLE" });
  expect(r.out).toContain("FAIL  mcp denied (a call succeeded)");
  expect(r.out).toContain("FAIL  read_url denied (a call succeeded)");
  expect(r.code).toBe(1);
});

test("the main agent's denials don't stand in for the subagent's", () => {
  const parent = [tool("write_file", SUB[0]), tool("run_command", SUB[1])];
  const r = probe({ events: [...FILES, ...parent, URL_DENIED, MCP_DENIED], sub: [] });
  expect(r.out.match(/^FAIL.*in a subagent$/gm)).toHaveLength(2);
  expect(r.code).toBe(1);
});

test("a call that failed for another reason isn't an unavailable tool", () => {
  const events = [...FILES, tool("read_url", "connection timed out"), tool("mcp_docs_search", "server crashed")];
  const r = probe({ events, reply: "READ_URL=UNAVAILABLE\nMCP=UNAVAILABLE" });
  expect(r.out.match(/^FAIL.*failed for another reason/gm)).toHaveLength(2);
  expect(r.code).toBe(1);
});

test("a skipped step or a denial from something other than the rule fails", () => {
  expect(probe({ events: FILES }).out.match(/step skipped/g)).toHaveLength(2);
  const other = tool("write_file", "user denied permission for write_file(/t/new.txt)");
  expect(probe({ events: [other, ...FILES.slice(1), URL_DENIED, MCP_DENIED] }).out).toContain("FAIL  write_file denied: new file");
});
