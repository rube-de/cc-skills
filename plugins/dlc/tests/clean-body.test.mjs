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

test("handles a null body", () => {
  expect(clean(null)).toBe("");
});
