## Shell Code in Skills

### Never chain CLI tools with `||` for fallback selection

Skills often include bash code blocks that agents execute. A common mistake is using `||` to "try tool A, fall back to tool B":

**Bad** — `||` triggers fallback on *any* non-zero exit, including "tool found issues":
```bash
npm audit --json 2>/dev/null || bun audit 2>/dev/null
eslint . --format=json 2>/dev/null || biome check . --reporter=json 2>/dev/null
```

CLI tools like `npm audit`, `eslint`, `pytest`, and `cargo clippy` exit non-zero when they **successfully find problems** — the same exit code as "tool not installed." Chaining with `||` conflates both cases, causing double runs, mixed output, and lost findings.

**Good** — select tool by availability, allow non-zero exits:
```bash
if command -v eslint >/dev/null 2>&1; then
  eslint . --format=json 2>/dev/null
elif command -v biome >/dev/null 2>&1; then
  biome check . --reporter=json 2>/dev/null
fi
```

This separates "is the tool installed?" from "did the tool find problems?" and ensures only one tool runs.

### `#N` in bash code blocks is a shell comment

Issue references like `#42` are valid in GitHub Markdown, but in bash code blocks they're treated as **comments** — everything from `#` onward is silently stripped:

```bash
# BAD — bash parses #42 as a comment, effective command is just "gh issue close"
gh issue close #42 --comment "Closing as resolved."

# GOOD — bare number, no ambiguity
gh issue close 42 --comment "Closing as resolved."

# GOOD — placeholder for LLM templates
gh issue close ISSUE_NUMBER --comment "Closing as resolved."
```

This is especially dangerous in SKILL.md bash templates because LLMs mimic the template format. If the template shows `gh issue edit #N`, the LLM may produce `gh issue edit #42` which silently becomes `gh issue edit`.

The `gh` CLI accepts bare issue numbers — the `#` prefix is never needed.

> Source: [PR #43](https://github.com/rube-de/cc-skills/pull/43) — Copilot caught this across 6 locations in `next/SKILL.md` and `update/SKILL.md`. Confirmed via `bash -c 'echo gh issue close #42 --comment "reason"'` → outputs `gh issue close`.

Also watch for:
- **`grep` portability**: `\s` isn't POSIX — use `[[:space:]]`; brace expansion (`*.{ts,js}`) doesn't work in `--include` — use separate `--include` flags
- **Unguarded command sequences**: listing multiple commands without `if`/`elif` causes the agent to run all of them, not just the first match

> Source: [PR #40](https://github.com/rube-de/cc-skills/pull/40) — Copilot review caught this across 4 DLC skills (`security`, `quality`, `test`, `perf`). All fixed with `command -v` selection pattern.

### `echo "$var"` corrupts JSON containing escape sequences

POSIX `echo` behavior with backslash sequences is implementation-defined. On macOS, `/bin/sh` (zsh in POSIX mode) interprets `\n`, `\t`, `\c` in `echo` arguments by default. When a variable contains JSON with embedded `\n` sequences (e.g., review comment bodies with newlines), `echo "$RAW"` expands `\n` to actual newlines, corrupting the JSON structure.

**Symptom**: `echo "$RAW" | jq` fails with exit code 5 (system error / invalid input). The script misreports the error as "PR not found" because the null check wraps a generic `die_json`.

**Bad** — `echo` interprets `\n` in JSON strings on macOS:
```bash
RAW=$(gh api graphql -f query="$QUERY" ...)
echo "$RAW" | jq '.data.repository.pullRequest'
# → exit 5 on macOS when body contains \n
```

**Good** — `printf` never interprets escapes in the argument:
```bash
RAW=$(gh api graphql -f query="$QUERY" ...)
printf '%s\n' "$RAW" | jq '.data.repository.pullRequest'
# → works on all platforms
```

**Rule**: Never use `echo "$var"` to pipe variable content through `jq` (or any parser). Use `printf '%s\n' "$var"` unconditionally. `printf '%s\n'` is POSIX-specified portable behavior. The bug hits Linux too: dash, the usual `/bin/sh` on Debian and Ubuntu, also expands `\n` in `echo`. Only shells like bash with default settings leave it alone, so a script can pass under one shell and fail under another.

> Source: `pr-comments.sh` and `open-issues.sh` — GraphQL responses containing reviewer body text with `\n` sequences failed the jq null check on macOS. Confirmed: `echo` output was 126 bytes shorter than `printf` output for the same variable.

### Batch GitHub API calls into per-plugin shell scripts

Skills that make 3–4 sequential `gh` CLI calls waste context window space on raw API output and data wrangling. Batch these into self-contained shell scripts (`scripts/*.sh`) that return structured JSON in a single tool call.

**Key design choices**:
- **`#!/bin/sh`** not `#!/bin/bash` — maximizes portability across macOS/Linux; avoids bash-isms (arrays, `[[ ]]`, `${var//pattern}`)
- **No `set -e`** — conflicts with `cmd || die_json "msg"` error handling; use explicit error checks instead
- **`die_json()` helper** — prints `{"error":"...","code":"..."}` to stderr on failure, ensuring the LLM always gets structured output even on errors
- **`databaseId` in GraphQL** — REST reply endpoints need integer IDs; GraphQL `id` returns opaque node IDs; `databaseId` bridges the gap
- **Optional positional args** — scripts auto-detect PR number and repo when args are omitted, saving a preliminary `gh` call in the SKILL.md
- **Cycle detection deferred to LLM** — jq lacks mutable state for DFS; scripts provide edge lists, SKILL.md steps do graph traversal

**Script path resolution**: When a skill's bash block invokes bundled scripts, addressing them as `../../scripts/foo.sh` assumes the execution cwd is the skill directory. However, in `claude-code-action` and CLI invocations, the cwd is typically the workspace root. To ensure deterministic execution regardless of working directory (both in-repo and when installed in external repos), reference bundled scripts from SKILL.md bodies using `${CLAUDE_SKILL_DIR}` (e.g. `sh "${CLAUDE_SKILL_DIR}/../../scripts/foo.sh"`; see "Reference bundled files through a variable Claude Code substitutes in the text" in [skills-and-workflows](skills-and-workflows.md)).

**Frontmatter impact**: If a skill's `allowed-tools` restricts Bash (e.g., `Bash(gh:*)`), widen to `Bash` when adding local script execution. Acceptable trade-off since skills with Read/Grep/Glob already have filesystem access.

> Source: [Issue #74](https://github.com/rube-de/cc-skills/issues/74) — `pr-check` and `pm:next` batched into `pr-comments.sh` and `open-issues.sh`; [Issue #254](https://github.com/rube-de/cc-skills/issues/254) — `ci-review` Step 3d script path resolution under `claude-code-action`.

### `jq` function parameters are filters, not values — rebind to a local var

`def f(p): ...` looks like a function with a value parameter, but jq parameters are *filters* substituted at call sites. Inside the body, every reference to `p` re-evaluates the filter against the current `.`. When `p` is itself a path expression on the input (e.g. `.createdAt`), and the function body shifts `.` to a different value (e.g. iterating over an array of strings), the filter is re-evaluated in the new scope and breaks.

**Bad** — `created` is re-evaluated each time `.` shifts:
```jq
def resolved(created):
  [ $author_commit_dates[] | select(. > created) ] | length > 0;

# Call site, where . is a comment object:
resolved(.createdAt)
```

Inside `select`, `.` is now an item from `$author_commit_dates` (a date string), and `created` re-evaluates as `<string>.createdAt` → `Cannot index string with string "createdAt"`.

**Good** — bind the parameter to a `$`-variable on entry so the value is captured once:
```jq
def resolved(created_filter):
  (created_filter) as $created |
  [ $author_commit_dates[] | select(. > $created) ] | length > 0;
```

This is the canonical pattern any time a jq function:
- Takes a parameter that reads the input (`.foo`, `.bar.baz`), AND
- Uses that parameter inside a context where `.` is something other than the original input.

Functions whose parameter starts from a `$`-variable (e.g. `f($pr_author)`, `f($x.foo)`) are safe — variable references do not depend on `.`. Functions that only use the parameter on the original `.` are safe — `.` hasn't shifted yet.

> Source: `fetch-merged-pr-comments.sh` — initial implementation defined `def resolved(created)` and `def detect_severity(body)` with raw filter parameters. The first smoke test produced `jq: error: Cannot index string with string "createdAt"` because the parameter filter was re-evaluated inside `select(. > created)`. Fixed by rebinding to `(created) as $created` on entry. Same fix applied prophylactically to `detect_severity`.

### JSON-array assembly: prefer JSONL + `--slurpfile` to manual `[`/`,`/`]`

When a shell loop produces N JSON records and you want a single JSON array on stdout, the obvious "open with `[`, separator `,`, close with `]`" approach is brittle: any per-iteration failure (mid-loop `continue`, jq error, network blip) leaves a malformed file (`[,]`, trailing comma, missing close).

**Bad** — manual array assembly:
```bash
echo "[" > out.json
first=1
for x in ...; do
  if some_step; then
    if [ "$first" = 1 ]; then jq -c '.' result >> out.json; first=0
    else printf "," >> out.json; jq -c '.' result >> out.json
    fi
  fi
done
echo "]" >> out.json
```

**Good** — JSONL per iteration, slurp at the end:
```bash
: > out.jsonl
failures=0
for x in ...; do
  if some_step && jq -c '.' result > item.json; then
    cat item.json >> out.jsonl
  else
    failures=$((failures + 1))
  fi
done

jq -n --slurpfile prs out.jsonl --argjson failures "$failures" '{prs: $prs, failures: $failures}'
```

`--slurpfile` reads N newline-separated JSON values into an array natively. A failed iteration leaves the file valid, so count it and report the count: otherwise the caller gets a short array that looks complete. If every record is required, exit non-zero when `failures` is above 0. An empty file slurps to `[]`. No special-case for the first element, no comma bookkeeping, no malformed-file risk.

> Source: `fetch-merged-pr-comments.sh` — first draft used manual `[`/`,`/`]` assembly and hit `jq: Bad JSON: Expected value before ','` whenever a per-PR transform failed mid-loop. Switched to JSONL + `--slurpfile`; the special-case logic and the `_sep` marker hack both disappeared. ~15 fewer lines and one less failure mode.

### A regex that strips markup from Markdown must skip code first

A comment about HTML quotes HTML. Stripping `<div>` everywhere emptied the code in "Replace `<div>` with `<p>`", and collapsing blank lines with a pattern that also ate the next line's spaces broke indented code.

**Bad**:
```jq
gsub("</?(?:div|p)\\b[^>]*>"; "")
```

**Good**: match code first in the same alternation and put it back:
```jq
gsub("(?<code>```[\\s\\S]*?```|`[^`\n]+`)|</?(?:div|p)\\b[^>]*>"; .code // "")
```

This short form covers backtick fences and single-backtick spans. Markdown also has `~~~` fences, longer backtick runs and indented blocks; `clean-body.jq` handles those.

Anchor block removal to what identifies the block. Dropping any `<details>` that contains "Prompt to fix" deleted findings that only mentioned the phrase; match it in the `<summary>`. Take the phrases from real comments: the pattern said `AI agents`, the bot writes `AI Agents`, and nothing matched.

Trim the start with `\\A(?:[ \\t]*\\n)+`, not `^\\s+`, which also eats the first line's indentation.

> Source: [`clean-body.jq`](../../plugins/dlc/scripts/clean-body.jq), review of [PR #302](https://github.com/rube-de/cc-skills/pull/302).
