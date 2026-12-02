import { expect, test } from "bun:test";
import { join } from "node:path";

const SCRIPTS = join(import.meta.dir, "..", "scripts");

function clean(body) {
  const r = Bun.spawnSync(["jq", "-r", "-L", SCRIPTS, 'include "clean-body"; .body | clean_body'], {
    stdin: new TextEncoder().encode(JSON.stringify({ body })),
  });
  expect(r.exitCode).toBe(0);
  return r.stdout.toString().replace(/\n$/, "");
}

test("keeps the finding, drops bot markup and the repeated agent prompt", () => {
  const body = [
    "<!-- coderabbit-ai-generated:v1 -->",
    '**<picture><img src="x.svg" width="16"></picture> Minor** · **Quick win**',
    "",
    "**Check `agy models` in the fallback.**",
    "",
    "<details>",
    "<summary><picture><source srcset=\"d.svg\"><img src=\"b.svg\"></picture> Prompt to fix issue</summary>",
    "<dl><dd>",
    "```",
    "Review comment at plugins/x.md line 3: update the check",
    "```",
    "</dd></dl>",
    "</details>",
    "<!-- fingerprinting:abc -->",
  ].join("\n");
  expect(clean(body)).toBe("** Minor** · **Quick win**\n\n**Check `agy models` in the fallback.**");
});

test("leaves code with angle brackets and other details blocks alone", () => {
  const body = "Use `Array<string>` here.\n\n<details>\n<summary>Review info</summary>\n\nProfile: CHILL\n</details>";
  expect(clean(body)).toBe("Use `Array<string>` here.\n\nReview info\n\nProfile: CHILL");
});

test("keeps HTML and blank lines inside fenced and inline code", () => {
  const fence = "```html\n<!-- note -->\n<div>value</div>\n\n\n<p>x</p>\n```";
  expect(clean(`<p>Replace \`<div>\` with \`\`<p>\`\`:</p>\n\n${fence}\n\n<div>after</div>`)).toBe(
    `Replace \`<div>\` with \`\`<p>\`\`:\n\n${fence}\n\nafter`,
  );
  expect(clean("~~~\n<div>\n~~~\n<sub>x</sub>")).toBe("~~~\n<div>\n~~~\nx");
});

test("keeps tags quoted with escaped backticks", () => {
  const body = "passing `Replace \\`<div>\\` with \\`<p>\\` in the message.` fails";
  expect(clean(body)).toBe(body);
  expect(clean("<summary>`a.ts`</summary>")).toBe("`a.ts`");
});

test("an unpaired backtick doesn't protect markup in later paragraphs", () => {
  expect(clean("a ` tick\n\n<sub>x</sub> `y`")).toBe("a ` tick\n\nx `y`");
});

test("keeps indentation at the start and after blank lines", () => {
  expect(clean("\n    first\n\n\n    indented code\n  continuation\n")).toBe("    first\n\n\n    indented code\n  continuation");
});

test("dropping a nested agent prompt keeps the details block around it", () => {
  const body = "<details>\n<summary>Finding</summary>\nkeep\n<details>\n<summary>Prompt for AI agents</summary>\nx\n</details>\n</details>";
  expect(clean(body)).toBe("Finding\nkeep");
});

test("keeps HTML in indented code", () => {
  expect(clean("Example:\n\n    <div>value</div>\n\n\t<p>x</p>\n\n<div>after</div>")).toBe(
    "Example:\n\n    <div>value</div>\n\n\t<p>x</p>\n\nafter",
  );
  expect(clean("Example:\n  \n    <div>value</div>")).toBe("Example:\n\n    <div>value</div>");
  expect(clean("\n    <div>first</div>")).toBe("    <div>first</div>");
  expect(clean("a\n\n\n    one\n\n\n    <p>two</p>\n\n\nb")).toBe("a\n\n    one\n\n\n    <p>two</p>\n\nb");
  expect(clean("a paragraph\n    <sub>continued</sub>")).toBe("a paragraph\n    continued");
});

test("drops a details block only when its summary names an agent prompt", () => {
  const label = "<details><summary>Context</summary>The button label is `Prompt to fix`.</details>";
  expect(clean(label)).toBe("ContextThe button label is `Prompt to fix`.");
  expect(clean("<details><summary>`Prompt to fix` is mislabeled</summary>why</details>")).toBe("`Prompt to fix` is mislabeledwhy");
  expect(clean("keep\n\n<details>\n<summary>🤖 Prompt for AI Agents</summary>\n\nrepeat\n</details>")).toBe("keep");
});

test("handles a null body", () => {
  expect(clean(null)).toBe("");
});
