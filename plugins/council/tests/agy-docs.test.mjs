import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

// Agents copy these examples verbatim, so each agy block must carry its own report-only guard.
const COUNCIL = join(import.meta.dir, "..");
const AGY_DENY = `AGY_DENY='{"permissions":{"deny":["write_file(*)","command(*)","read_url(*)","mcp(*)"]}}'`;

function markdownFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? markdownFiles(join(dir, e.name)) : e.name.endsWith(".md") ? [join(dir, e.name)] : [],
  );
}

const docs = markdownFiles(COUNCIL).map((file) => ({ file: relative(COUNCIL, file), text: readFileSync(file, "utf8") }));

// One fenced block can hold several `( … )` subshells; each is checked on its own.
const agyBlocks = docs.flatMap(({ file, text }) =>
  [...text.matchAll(/^[ \t]*(`{3,})bash[^\n]*\n([\s\S]*?)^[ \t]*\1`*[ \t]*$/gm)]
    .flatMap((m) => m[2].split(/^[ \t]*\([ \t]*$/m))
    .filter((code) => /^\s*agy /m.test(code))
    .map((code) => ({ where: `${file}: ${code.split("\n").find((l) => /^\s*agy /.test(l)).trim().slice(0, 60)}`, code })),
);

const calls = (code) => [...code.matchAll(/^\s*agy [^\n]*/gm)].map((m) => ({ at: m.index, text: code.slice(m.index) }));

test("finds the agy examples", () => {
  expect(agyBlocks.length).toBeGreaterThanOrEqual(10);
});

test("every agy call has the deny rules defined before it and fails closed if they're unset", () => {
  const bad = agyBlocks.filter(({ code }) =>
    calls(code).some(({ at, text }) => {
      const defined = code.indexOf(AGY_DENY);
      return defined === -1 || defined > at || !text.split("\n")[0].includes('--settings "${AGY_DENY:?}"');
    }),
  );
  expect(bad.map((b) => b.where)).toEqual([]);
});

test("print-mode calls put -p last and ask for no web search", () => {
  const bad = agyBlocks.filter(({ code }) =>
    calls(code).some(({ text }) => {
      if (!/ (-p|--print|--prompt)([ =]|$)/.test(text.split("\n")[0])) return false; // interactive call
      const m = text.match(/^[^\n]*? (?:-p|--print|--prompt)[ =]+("(?:[^"\\]|\\[\s\S])*"|'[^']*')([^\n]*)/);
      return !m || !/^\s*(#.*)?$/.test(m[2]) || !m[1].includes("Do not search the web.");
    }),
  );
  expect(bad.map((b) => b.where)).toEqual([]);
});

test("sandbox subshells stop if mktemp or cd fails", () => {
  const bad = agyBlocks.filter(({ code }) => code.includes("mktemp") && !/set -e[\s\S]*mktemp/.test(code));
  expect(bad.map((b) => b.where)).toEqual([]);
});

test("probe-agy.sh checks the same deny rules the docs use", () => {
  expect(readFileSync(join(COUNCIL, "scripts", "probe-agy.sh"), "utf8")).toContain(AGY_DENY);
});

test("no doc pipes into agy or puts a flag right after -p", () => {
  const bad = docs.flatMap(({ file, text }) =>
    text
      .split("\n")
      .map((line, i) => ({ line, at: `${file}:${i + 1}` }))
      .filter(({ line }) => /\| *agy\b/.test(line) || /agy[^|]*-p +--/.test(line))
      .map(({ at }) => at),
  );
  expect(bad).toEqual([]);
});
