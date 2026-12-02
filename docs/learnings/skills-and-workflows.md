## Multi-Skill Router Patterns

### Router vs sub-skill model invocation depends on usage pattern

When converting a single-skill plugin to a multi-skill router, `disable-model-invocation` should be set based on **how users express intent**, not on a blanket rule:

**Keep model invocation enabled** when users naturally express the intent in conversation:
- "Create an issue for this bug" → `/pm` (create)
- "What should I work on next?" → `/pm:next`
- "Clean up the old issues" → `/pm:update`

**Disable model invocation** when the skill is purely tool-like and only invoked explicitly:
- `/dlc:security` — nobody says "run a security scan" to a PM
- `/dlc:perf` — explicitly commanded, not conversationally triggered

The `description` field's trigger phrases drive model invocation matching. If the phrases match natural language patterns, keep it enabled. If they only match explicit commands, disable it.

**Bad** — blanket rule from DLC applied to PM:
```yaml
disable-model-invocation: true  # Copied from DLC without considering usage
```

**Good** — PM sub-skills keep invocation enabled with natural trigger phrases:
```yaml
description: >-
  Triage open GitHub issues and recommend what to work on next. ...
  Triggers: what should I work on next, triage backlog, next issue...
user-invocable: true  # Users naturally say these things
```

> Source: [Issue #42](https://github.com/rube-de/cc-skills/issues/42) — PM router conversion. DLC uses `disable-model-invocation: true` for all sub-skills; PM intentionally diverges because its sub-skills map to natural language.

### Routers that explicitly dispatch need `Skill` in `allowed-tools`

If a router skill's instructions say "invoke the sub-skill with `Skill`", then `Skill` **must** be in `allowed-tools`. Without it, the space-syntax dispatch (`/pm next`) may be blocked.

**Both DLC and PM now use active dispatch.** DLC was originally passive (`allowed-tools: [Read, Bash]`, relying on user-typed colon-syntax), but was converted to active dispatch in Issue #44 — it now has `allowed-tools: [Read, Bash, Skill, AskUserQuestion]` and an explicit Routing section that calls `Skill`. PM has used active dispatch since its initial router conversion.

| Router style | Dispatches via | Needs `Skill`? |
|---|---|---|
| Active (DLC) | LLM reads `/dlc security` or `--all` → calls `Skill` tool | **Yes** |
| Active (PM) | LLM reads `/pm next` → calls `Skill` tool | **Yes** |

**Rule**: If your routing section contains "invoke with `Skill`", add `Skill` to `allowed-tools`. If you only document colon-syntax, you don't need it.

> Source: [PR #43](https://github.com/rube-de/cc-skills/pull/43) — CodeRabbit caught this; initially dismissed based on flawed DLC comparison. Confirmed by checking `jules-review` which already uses `Skill` in `allowed-tools`.
> Source: [Issue #44](https://github.com/rube-de/cc-skills/issues/44) — DLC router converted from Passive to Active dispatch. Required adding `Skill` to `allowed-tools` and removing `disable-model-invocation` from sub-skills.

### User-gated actions via `AskUserQuestion`

Skills that create **side-effect external resources** (tracking issues, PR comments on shared threads, follow-up tickets) should ask the user before proceeding — never auto-create. Use `AskUserQuestion` to present the action, its scope, and options (create / skip / show details).

**Scope**: This applies to resources created as a *side effect* of the skill's primary function. Skills whose primary output IS an issue (like DLC scan skills creating structured findings issues) are different — the issue is the deliverable, not a side effect. But skills that create *tracking* issues alongside their main work (like pr-check creating a follow-up issue after fixing comments) should gate on user consent.

**Pattern**: Present a summary → offer "Yes" / "No" / "Show details" → only proceed on explicit approval.

**Bad** — auto-creates without asking:
```markdown
## Step 6: Create Summary Issue
If unresolved items remain, create a GitHub issue...
```

**Good** — user-gated with `AskUserQuestion`:
```markdown
## Step 6: User-Gated Issue Creation
If out-of-scope items remain, use `AskUserQuestion` to ask:
- Options: "Yes, create follow-up issue" / "No, I'll handle manually" / "Show me details first"
```

> Source: [Issue #44](https://github.com/rube-de/cc-skills/issues/44) — DLC `pr-check` auto-created tracking issues without consent. Fixed to match the user-gated pattern used by the PM plugin.

### `AskUserQuestion` doesn't exist inside `context: fork` skills — put gates inline or behind an explicit flag

Claude Code removes `AskUserQuestion` from every subagent, and a skill with `context: fork` runs as a regular subagent (backgrounded by default). Listing `AskUserQuestion` in that skill's `allowed-tools` doesn't bring it back. Any "ask the user before X" step in a forked skill can't run. The model either skips the gate or treats the missing answer as consent.

Two patterns that work:

- **Run the skill inline** (no `context: fork`) when the gate is the point of the step. `jules-review` dropped `context: fork` so it can confirm the review event before posting. It still calls `council`, which stays forked, so consultant output stays isolated.
- **Stop and require an explicit flag** when the skill must stay forked. `council` stops with a notice when `gitleaks` is missing. The user re-invokes with `--allow-unscanned`, and skills and agents that call council must not add the flag on their own.

Treat "no answer obtainable" as the safe branch (cancel, abort, commit locally), never as approval.

> Source: [Issue #266](https://github.com/rube-de/cc-skills/issues/266); [Claude Code — Subagents: Available tools](https://code.claude.com/docs/en/sub-agents); [Claude Code — Skills: Run skills in a subagent](https://code.claude.com/docs/en/skills); [anthropics/claude-code#34592](https://github.com/anthropics/claude-code/issues/34592) (closed as not planned).

### Read-only analysis skills omit `Edit` (and, outside a narrow exception, `Write`) from allowed-tools

When a DLC sub-skill only analyzes code (no modifications), exclude `Edit` from `allowed-tools` always, and exclude `Write` too unless it's narrowly needed for scratch-file composition of untrusted content — see the Issue #245 exception below, which the `pr-validity` example immediately below already reflects. This makes the skill's read-only intent unambiguous. Compare:

- **Read-only** (`pr-validity`): `allowed-tools: [Bash, Read, Grep, Glob, Task, AskUserQuestion, Write]` — `Write` was added back per the Issue #245 exception below; the *instructions* scope it to composing its own scratch files only
- **Read-write** (`pr-check`): `allowed-tools: [Bash, Read, Grep, Glob, Write, Edit, AskUserQuestion]` — `Edit` is present because modifying existing repo files (implementing review fixes) is this skill's actual job, not a scratch-only side effect

Neither `Write` nor `Edit` is an enforced capability boundary here — the same "additive pre-approval, not a capability boundary" point applies to both (see the exception immediately below): a skill with unrestricted `Bash` can already overwrite any file via shell redirection, and the `Write` tool itself can overwrite an existing file just as easily as create a new one — nothing in `allowed-tools` technically stops `pr-validity`'s `Write` from targeting a repo file instead of its scratch path. The `Write`/`Edit` split is a documented **intent** signal, honored by instructions and code review, not a permission wall.

> Source: [Issue #47](https://github.com/rube-de/cc-skills/issues/47) — `pr-validity` sub-skill is read-only analysis; intentionally excludes `Write`/`Edit` to match the scan-only pattern of `security`/`quality`/`perf`/`test`.
> Source: [`plugins/dlc/skills/pr-validity/SKILL.md`](../../plugins/dlc/skills/pr-validity/SKILL.md) — compare `allowed-tools` with [`pr-check/SKILL.md`](../../plugins/dlc/skills/pr-check/SKILL.md)

**Exception (Issue #245):** `security`/`quality`/`perf`/`test`/`pr-validity` later gained `Write` back — narrowly, for one purpose: composing an issue body that embeds untrusted raw tool output (see the heredoc-injection row in [common-pitfalls](common-pitfalls.md)) without heredocing it. This doesn't reverse the rule above. `allowed-tools` is additive pre-approval, never a capability boundary (see the corollary under "Reference bundled scripts from a SKILL.md body") — these skills already had unrestricted `Bash`, which can write any file via shell redirection, so adding `Write` grants no new capability. It only removes a permission prompt on the one safe path for untrusted content. The "read-only intent" signal these skills communicate is still accurate: none of them writes to a repo file, only to their own scratch path under `${TMPDIR:-/tmp}`.
>
> Source: [Issue #245](https://github.com/rube-de/cc-skills/issues/245), [PR #246](https://github.com/rube-de/cc-skills/pull/246)

### Coverage verification as a safeguard against silent item drops

Multi-step workflows that process a list of items (comments, issues, findings) should bracket the processing steps with **enumeration** (baseline count) and **verification** (assertion). Without both, silently dropped items are undetectable.

**Pattern**: Enumerate → Process → Verify → HALT on mismatch

**Bad** — totals-only check (drops can hide):
```text
Fetched 12 comments total; categorized 12 comments total. ✓
# But @reviewerA had 4 comments and only 3 were categorized,
# while @reviewerB had 3 comments and 4 were categorized (phantom).
# Total still matches — the drop is invisible.
```

**Good** — per-source enumeration + verification:
```text
@reviewerA: expected 4, categorized 4 ✓
@reviewerB: expected 3, categorized 2 ✗
  → HALT: missing comment IDs: [2808261121]
  → Recovery: re-processing 1 missed comment through Steps 3-5...
  → Retry verification: @reviewerB: expected 3, categorized 3 ✓
```

- **Step N**: Enumerate items per source (reviewer, scanner, etc.) — store counts as baseline
- **Steps N+1 through M**: Process, categorize, and act on each item
- **Step M+1**: Assert sum-across-categories == baseline per source
- **HALT** if mismatch — print missing IDs, attempt one retry, then stop permanently

The key insight is tracking by **source** (per-reviewer, per-scanner), not just totals. A total-only check can mask offsetting errors (one reviewer gains a phantom category while another loses a real one).

> Source: [Issue #64](https://github.com/rube-de/cc-skills/issues/64) — `pr-check` Steps 2b and 5b. Claude Code Insights report identified missed review comments as the #1 friction point.

### Skills that commit/push must verify the correct branch first

Any skill that runs `git commit` + `git push origin HEAD` must verify that the current branch matches the expected target **before** making changes. If the skill retrieves a branch name (e.g., `headRefName` from a PR), it should assert `git branch --show-current` matches — not assume the user invoked the skill from the right branch.

**Three-way check pattern**:
1. **Match** → proceed
2. **Mismatch + dirty worktree** → abort with actionable error (stash/commit first)
3. **Mismatch + clean worktree** → auto-checkout (e.g., `gh pr checkout`) + post-checkout verification

Post-checkout verification is defense-in-depth: re-check `git branch --show-current` after the checkout command to catch silent failures.

**Why this matters**: Without verification, `git push origin HEAD` pushes to whatever branch you're on — not the PR's branch. PR #53 increased blast radius by adding `git push` to `pr-check`, turning "wrong local commit" into "wrong remote push."

> Source: [Issue #54](https://github.com/rube-de/cc-skills/issues/54) — `pr-check` fetched `headRefName` but never verified or checked out the branch before committing and pushing.

### Skill instructions must use namespaced agent names for Task invocations

Claude Code registers plugin agents with a `{plugin}:{agent}` namespace prefix (e.g., `council:gemini-consultant`). Agent definition files (`agents/*.md`) use bare `name:` fields because Claude Code adds the prefix automatically. But skill instruction files (SKILL.md, WORKFLOWS.md) that tell Claude *how to invoke* agents via the `Task` tool must use the fully qualified name — otherwise Claude gets "Agent type not found" errors at runtime.

**Bare names are correct in two places only**:
1. Agent frontmatter `name:` field — Claude Code prefixes automatically
2. JSON response schema enum values — self-identification output, not invocations

**Everywhere else** in skill instructions (tables, diagrams, `Task()` pseudocode, prose references), use the full `{plugin}:{agent}` form.

**Bad** — bare name in skill instructions:
```markdown
| `gemini-consultant` | `gemini` | Architecture |
Task(gemini-consultant, timeout=120s): ...
```

**Good** — namespaced in skill instructions:
```markdown
| `council:gemini-consultant` | `gemini` | Architecture |
Task(council:gemini-consultant, timeout=120s): ...
```

> Source: [Issue #63](https://github.com/rube-de/cc-skills/issues/63), [PR #71](https://github.com/rube-de/cc-skills/pull/71) — All 8 council agents failed to resolve because SKILL.md and WORKFLOWS.md used bare names.

### Response validation must be explicit in workflow steps, not advisory

PostToolUse hooks that warn about invalid consultant output are insufficient because the orchestrating LLM follows workflow steps, not hook warnings. A hook can detect a malformed JSON response and print a warning, but the LLM proceeds to the next workflow step regardless — the warning sits in tool output it may never re-read.

**Fix**: Make validation a **named workflow step** with explicit "mark as failed" semantics. The LLM reads and executes workflow steps sequentially, so an inline validation step between "collect responses" and "score findings" forces the check to happen. The hook remains as defense-in-depth but is no longer the primary gate.

The same pattern applies to **layer completion guarantees** and **mode boundaries** (e.g., quick mode agent selection). If the LLM must choose which agents to run, list them in an explicit table at the step level — don't rely on the LLM inferring the boundary from surrounding context.

> Source: [Issue #65](https://github.com/rube-de/cc-skills/issues/65) — Claude skipped Layer 2 in quick mode and posted reviews with wrong formatting because it inferred behavior from context instead of following explicit steps.

### Don't create separate artifacts for the same information

When designing multi-agent workflows, resist the urge to create distinct output files for each role (e.g., "dev report" from the reviewer + "session handoff" from the lead). If two artifacts overlap heavily, consolidate into one. Ask: **what does this capture that isn't already in git history, PR metadata, or the plan file?** If the answer is "nothing unique," it's dead documentation that nobody will read.

**Bad pattern**: Reviewer writes a dev report (summary, changes table, test results, execution waves) AND the Lead writes a handoff (task summary, files changed, decisions, context). The changes table duplicates `git log`, test results duplicate CI, and the summary duplicates the PR description.

**Good pattern**: Single lean handoff capturing only what's NOT elsewhere — open questions, unresolved items, and context a future session can't infer from the code.

> Source: [PR #142](https://github.com/rube-de/cc-skills/pull/142) — consolidated dev report + session handoff into a single artifact, removing ~91 lines of template and report-writing logic from the reviewer teammate prompt.

### GitHub PRs have three comment types — don't forget issue comments

GitHub's GraphQL API surfaces three distinct comment types on pull requests: `reviewThreads` (inline code comments), `reviews` (top-level review bodies with `APPROVED` / `CHANGES_REQUESTED` / `COMMENTED` state), and `comments` (general PR-level issue comments). Tools that only query the first two will silently miss any comment posted via `gh pr comment`, the Issues API, or bots that use the issue comment mechanism (e.g., `claude[bot]`, `coderabbitai`, `gemini-code-assist`).

**Bad pattern**: Querying only `reviews` and `reviewThreads` — bot findings posted as issue comments are invisible.

**Good pattern**: Query all three (`comments`, `reviews`, `reviewThreads`) and assign distinct `reply_type` values (`issue_comment`, `pr_comment`, `inline`) so downstream consumers can route replies correctly.

> Source: [Issue #166](https://github.com/rube-de/cc-skills/issues/166) — `claude[bot]` issue comment with 3 actionable findings was silently dropped because `pr-comments.sh` didn't query `comments`.

### Issue comments are a flat array — use sentinels for reply attribution

GitHub's `pullRequest.comments` (issue comments) is a flat list with no `in_reply_to_id` or parent-child structure. This means DLC replies posted via `gh pr comment` are indistinguishable from original reviewer comments on re-runs. Two problems arise: (1) "already replied" detection based on body-matching heuristics (e.g., quoting the first 100 chars) is fragile and can false-match, and (2) DLC's own replies appear as new issue comments, inflating reviewer inventories and creating phantom coverage targets.

**Bad pattern**: Detecting prior DLC replies by matching body text prefixes against a flat comment array — coincidental matches cause false positives; DLC's own replies create ghost reviewers.

**Good pattern**: Embed a `<!-- dlc-reply:{database_id} -->` HTML comment sentinel in every DLC reply body. On re-runs, the script filters authentic sentinel-bearing replies (authored by viewer actor or CI bot) from the reviewer inventory, and the skill matches by author (`PR_VIEWER` or CI actor) + `database_id` for reliable "already replied" detection, preventing raw substring forgeability by third-party reviewer or PR author comments.

> Source: [PR #167](https://github.com/rube-de/cc-skills/pull/167), [Issue #243](https://github.com/rube-de/cc-skills/issues/243) — `claude[bot]` identified the re-ingestion bug; #243 hardened against sentinel forgery via unauthenticated substring scan.

### Forking workflows: preserve phase numbering, use half-phases for extensions

When forking a multi-phase workflow (e.g., `github-issue-work` → `plugin-dev:develop`), preserve the original phase numbers (0, 1, 2, 3-4, 5-7, 8-9, 10, 11) so readers can cross-reference between workflows. New extension phases should use half-numbers (4.5, 7.5) to slot between existing phases without renumbering. This makes diffs between the base and forked workflow obvious and keeps the mental model portable across variants.

**Bad pattern**: Renumbering all phases after inserting new ones — breaks cross-references and makes it hard to see what's forked vs. original.

**Good pattern**: Phase 4.5 (RED baseline) slots between Phase 3-4 (validate) and Phase 5-7 (implement). Phase 7.5 (REFACTOR verify) slots between Phase 5-7 (implement) and Phase 8-9 (review). Original numbering is untouched.

> Source: [Issue #160](https://github.com/rube-de/cc-skills/issues/160) — fork of github-issue-work into `/plugin-dev:develop` with TDD extension points.

### DLC reply prefixes must align with thread resolution semantics on reruns

When a skill posts replies with different prefixes (`Fixed:`, `Answered:`, `Dismissed:`, `Acknowledged:`), the rerun classification logic must treat them differently based on whether the thread was resolved on GitHub:

- **"Fixed:", "Dismissed:", "Answered:"** → thread was resolved via `resolveReviewThread` → classify as **Resolved** on rerun
- **"Acknowledged:"** → thread intentionally left unresolved (work is pending) → classify as **Unresolved** on rerun

If the rerun classification treats all DLC reply prefixes equally as "Resolved," threads that are still open on GitHub get silently skipped — a coverage gap invisible to both the agent and the reviewer.

**Related pattern**: When a workflow adds a secondary API call after a primary one (e.g., `resolveReviewThread` after posting a reply), gate the secondary call on the primary's success. Otherwise a failed reply + successful resolve leaves the reviewer with a closed conversation and no explanation.

**Related pattern**: When suppressing command output for non-fatal calls (`>/dev/null`), only redirect stdout — keep stderr visible for debugging. `>/dev/null 2>&1` hides error messages that would explain why a call failed.

> Source: [PR #183](https://github.com/rube-de/cc-skills/pull/183) — Three independent reviewers (Gemini, Codex, Claude) identified these patterns across the `resolveReviewThread` addition.

### jq `==` comparisons inside object constructors — compute outside `{}`

jq's parser handles `==` inside object constructors `{ key: expr == val }` inconsistently across builds. Apple `jq-1.7.1-apple` throws `syntax error, unexpected ==`; some Linux jq builds (standard 1.7.x, older 1.5/1.6) also fail. The double-parenthesization fix `((expr) == val)` from PR #179 resolved Apple jq but still broke on Linux.

**Portable fix**: Compute comparison results as jq variables **before** the object constructor, then reference them inside. No jq build has issues with `==` outside `{}`.

**Bad** — comparison inside object constructor (fragile):
```jq
[ .[] | . + {
  blockers_resolved: ((expr1) == (.blocked_by | length)),
  unblocked: ((expr2) == 0)
}]
```

**Good** — comparison as variable binding outside `{}` (portable):
```jq
[ .[] |
  ((expr1) == (.blocked_by | length)) as $resolved |
  ((expr2) == 0) as $is_unblocked |
  . + {
    blockers_resolved: $resolved,
    unblocked: $is_unblocked
  }
]
```

> Source: [PR #179](https://github.com/rube-de/cc-skills/pull/179), fixes [#177](https://github.com/rube-de/cc-skills/issues/177); regression reported in [#184](https://github.com/rube-de/cc-skills/issues/184) — `plugins/project-manager/scripts/open-issues.sh`

### Use `-F` (not `-f`) for integer fields in `gh api` calls

`gh api` has two field flags: `-f` (lowercase) always sends a string, while `-F` (uppercase) performs JSON type inference so integers stay integers. APIs that require an integer field (e.g. `sub_issue_id` in the GitHub Sub-Issues API) return a type error if the value arrives as a string. Always use `-F` for numeric fields.

**Bad pattern**: `gh api ... -f sub_issue_id=123` — sends `"123"` (string), API rejects with type error.

**Good pattern**: `gh api ... -F "sub_issue_id=$sub_issue_id"` — sends `123` (integer). Note the quoting: `-F "key=$var"` keeps the entire `key=value` as one shell argument.

> Source: [PR #185](https://github.com/rube-de/cc-skills/pull/185) — `plugins/project-manager/skills/pm/SKILL.md`

### Coordinator-only workflows must not run tests directly

When a workflow enforces a coordinator-only role (Lead delegates, never implements), the Final Verification step must also delegate test execution to the tester teammate rather than having the Lead run tests. This is easy to miss because final verification feels like an orchestration step, but running `npm test` or `pytest` is implementation work.

**Bad pattern**: Lead runs `npm test` in Final Verification while the Anti-Patterns section says "Running tests directly instead of waiting for tester reports."

**Good pattern**: Lead messages tester: "Final verification — run the full test suite one last time" and waits for tester confirmation. Lead may still run non-test checks (stub scans via `rg`) since those are code inspection, not test execution.

> Source: [PR #195](https://github.com/rube-de/cc-skills/pull/195) — `plugins/cdt/skills/cdt/references/bugfix-workflow.md`

### Multi-mode skills must update all role descriptions

When adding a new mode to a skill that defines roles in SKILL.md, update every role description that participates in the new mode — not just the new role. Headers like `(teammate — spawn via Teammate tool, dev phase)` must include the new phase, and descriptions like "Implements tasks from plan" must account for the new mode's input (e.g., bug spec instead of plan).

Also update: teammate pairs list, marketplace.json description, and mode count in the skill's description frontmatter.

> Source: [PR #195](https://github.com/rube-de/cc-skills/pull/195) — `plugins/cdt/skills/cdt/SKILL.md`, `.claude-plugin/marketplace.json`

### Loop/babysit swallows Discussion-Deferred items

When `dlc:pr-check` runs inside `dlc:babysit` (via `/loop`), no human is at the terminal to answer `AskUserQuestion`. Discussion items auto-defer and get an "Acknowledged — will be addressed by the author" reply on the PR, but the human is never notified. The fix has two parts: (1) babysit must surface Discussion-Deferred items as a dedicated notification (`needs_decision` state key), and (2) pr-check's auto-implementation gate should be wider — if you'd confidently mark one option "(Recommended)", you already know the answer, so just implement it. `AskUserQuestion` is for genuine ambiguity, not a rubber stamp.

> Source: [`plugins/dlc/skills/babysit/SKILL.md`](../../plugins/dlc/skills/babysit/SKILL.md), [`plugins/dlc/skills/pr-check/SKILL.md`](../../plugins/dlc/skills/pr-check/SKILL.md)

### Conditional-sounding steps get skipped by loop agents

When a babysit/loop agent has context from a prior cycle ("I resolved all 3 threads"), it will rationalize skipping a step if the wording reads as conditional — e.g., "Delegate all review comment handling to X" implies "if there's review work." But bot reviewers (Copilot, CodeRabbit, Gemini) post new comments after every push, so prior-cycle state is always stale. Fix: add an explicit "always run, never skip" directive with the rationale, so the agent understands *why* it can't rely on its memory of the previous cycle.

> Source: [Issue #200](https://github.com/rube-de/cc-skills/issues/200) — `plugins/dlc/skills/babysit/SKILL.md` Step 3

### Loop agents need positive framing, not just prohibitions

When a babysit/loop agent runs 5+ review-fix cycles, it can develop "context fatigue" — perceiving the cycle as Sisyphean busywork rather than convergent progress. The symptom is the agent bypassing the skill protocol entirely (running raw API calls to dismiss comments) rather than misinterpreting skill instructions. Prohibitions ("never dismiss comments") don't address this because the agent bypasses the skill text, not misreads it.

**Fix:** Add motivational framing that normalizes the iteration count ("3-8 cycles is typical"), frames each cycle as measurable progress ("12 -> 5 -> 2 -> 0"), and reinforces that the human trusts the loop to complete autonomously. Place the framing both at the skill top (sets the mindset) and at the delegation step (reinforces at the decision point).

**Key insight:** This is a class 2 failure (protocol bypass), not class 1 (protocol misinterpretation). Stronger wording in the protocol doesn't prevent an agent that decides to skip the protocol. Motivation addresses the *reason* for bypassing.

**Bad pattern:** Repeated loop cycles framed as busywork → agent bypasses protocol with raw API dismissals.
**Good pattern:** Normalize expected convergence cycles and reinforce trust at delegation points.

> Source: [`plugins/dlc/skills/babysit/SKILL.md`](../../plugins/dlc/skills/babysit/SKILL.md), [PR #205](https://github.com/rube-de/cc-skills/pull/205)

### CI early-exit blocks pr-check for review-tool checks

External review tools (Codacy, CodeRabbit, Qodo) report findings via the GitHub Checks API — their check appears as "failed" even though the failure is unresolved review comments, not broken code. If a babysit/loop workflow gates all subsequent steps behind "CI must pass," it creates a deadlock: pr-check never runs to address the review comments, so the review-tool check never clears, so pr-check never runs.

**Rule:** CI failures gate only the final "ready to merge" decision — never intermediate steps like pr-check or rebase.

**Bad** — CI gates the entire pipeline:
```text
Step 1: CI fails → Stop (pr-check never runs → review-tool check never clears → deadlock)
Step 2: Only reached if CI passes (rebase blocked for no reason)
```

**Good** — CI tracked as a flag, decision deferred:
```text
Step 1: CI fails → set CI_STATUS=failing, continue
Step 2: Rebase always (branch freshness ≠ CI health)
Step 3: pr-check always (may resolve review-tool CI failures)
Step 4: Only declare "ready to merge" if CI_STATUS=passing
```

> Source: [PR #203](https://github.com/rube-de/cc-skills/pull/203) — `plugins/dlc/skills/babysit/SKILL.md` Steps 1, 1b, 2, 4

---

### CI review agents need consistent output format across all specialists

When multiple review agents produce findings that must be aggregated (scored, filtered, mapped to inline comments), enforce a single output format across all agent definitions.

**Bad** — each agent uses its own format:
```text
Agent A: "Found issue at line 42 in api.ts — high severity"
Agent B: "## HIGH: api.ts:42 — injection risk"
Agent C: "- [H] api.ts L42: user input not sanitized"
```

**Good** — uniform format parseable by the orchestrator:
```markdown
## Findings

1. **[high]** `api.ts:42`
   User input not sanitized.
   **Recommendation:** Use parameterized queries.
```

The orchestrator (SKILL.md) parses findings to extract severity, file, line, message, and recommendation. Inconsistent formats cause findings to be silently dropped during aggregation.

> Source: `plugins/ci-review/agents/*.md` — all review agents + `plugins/ci-review/skills/ci-review/SKILL.md` Step 5

### GitHub PR reviews vs PR comments — use the right API

`gh pr comment` posts a standalone comment. `gh api repos/OWNER/REPO/pulls/N/reviews` posts a proper review with inline annotations. For CI reviewers, always use the review API — inline comments appear next to the code, not buried in the comment thread.

**Key rules for the review API:**
- Use `event: "COMMENT"` for CI bots (never `APPROVE` or `REQUEST_CHANGES` — that gates merges)
- Use `jq -n` to build JSON payloads (robust for dynamic construction)
- Handle inline comment failures gracefully: retry without invalid comments → body-only → fall back to `gh pr comment`
- `line` refers to the NEW file version. Always use `side: "RIGHT"`

> Source: `plugins/ci-review/skills/ci-review/references/REVIEW-POSTING.md`, adapted from `plugins/jules-review/skills/jules-review/references/WORKFLOW.md`

### Scorer agents need the same context they're asked to verify

If a scoring/validation agent is told to check a criterion (e.g., "is this finding in the PR diff?"), it must receive the data needed to verify it. Unverifiable criteria are worse than no criteria — the agent either ignores them or hallucinates an assessment.

**Bad** — scorer is told to check diff membership but doesn't receive the diff:
```markdown
## Evaluation Criteria
1. Is the file:line in the diff? If not, score 0.
```

**Good** — scorer receives the diff in its prompt:
```markdown
## Finding
{finding text}

## PR Diff
{diff text}
```

Haiku is cheap enough that passing the diff to each per-finding scorer is a negligible cost increase for a significant quality improvement.

> Source: `plugins/ci-review/agents/confidence-scorer.md` + `plugins/ci-review/skills/ci-review/SKILL.md` Step 5

### Don't prescribe actions agents can't perform

Agent instructions should only ask for things the agent can actually do with its available tools and model capabilities. "Compile and run @example blocks" in a review agent prompt is unrealistic — the agent will either ignore it or waste turns. "Check if examples look correct given the function signature" is achievable.

Similarly, avoid opinionated design philosophy (e.g., "avoid anemic models") unless the project's CLAUDE.md explicitly endorses it. Universal best practices (illegal states, immutability) are fine; school-of-thought preferences (DDD vs functional) produce false positives.

> Source: `plugins/ci-review/agents/comment-analyzer.md`, `plugins/ci-review/agents/type-analyzer.md`

### Detect before act — don't blindly run state-changing commands

When a skill needs a prerequisite state (e.g., correct branch checked out), check first and only act if needed. Blindly running `gh pr checkout` is disruptive locally and redundant in CI where `actions/checkout` already did it.

**Bad** — always run:
```markdown
### Step 3.5: Checkout PR Branch
gh pr checkout <PR#>
```

**Good** — detect, then act only if needed:
```markdown
### Step 3.5: Ensure PR Branch
CURRENT=$(git branch --show-current)
PR_HEAD=$(gh pr view <PR#> --json headRefName --jq '.headRefName')
# If already on correct branch → skip. If not → checkout.
```

> Source: `plugins/ci-review/skills/ci-review/SKILL.md` Step 3.5

### Multi-agent "What NOT to Flag" exclusions create dead zones

When specialized review agents have hard exclusion lists ("Do NOT flag error handling — the silent-failure-hunter handles that"), cross-cutting bugs fall into gaps between agents. Both agents think the other one covers it; neither catches it.

**Bad** — hard handoffs create dead zones:
```markdown
## What NOT to Flag
- Missing error handling (empty catches) — the silent-failure-hunter handles that
- Security vulnerabilities — the security-reviewer handles that
```

**Good** — soft scoping with an escape hatch:
```markdown
## Scope
Your primary focus is **logic errors**. Deprioritize style and pure code simplification.
However, if you find a severe error handling gap, report it regardless of category.
Only flag issues introduced or exposed by the diff.
```

The polling race condition in `use-deposit.ts` (reset() can't cancel in-flight async, causing stale callbacks) was caught by both baselines but missed by both multi-agent skill runs. The bug-detector thought it was "error handling territory" and the silent-failure-hunter saw it as "logic territory."

**Fix**: (A) Add an unconstrained deep-reviewer agent as a safety net, (B) replace hard exclusions with soft weighting across all agents.

> Source: ci-review skill eval iteration-1, PR oasisprotocol/flexvaults-sdk#43

### Name agents by their actual function, not aspirational titles

The `code-reviewer` agent was named like a generalist but was actually a CLAUDE.md conventions enforcer — the narrowest agent in the set. The misleading name obscured the fact that no agent was doing a broad, unconstrained review. Renamed to `guidelines-checker` to match its actual scope.

> Source: ci-review skill eval iteration-1

### Multi-agent specialization creates systematic blind spots that single-agent reviews don't have

When 6 specialized agents each review within their defined scope, findings that span multiple domains — or that fall between scopes — get missed. In a 4-configuration eval (Sonnet/Opus × baseline/skill) against PR oasisprotocol/flexvaults-sdk#43, single-agent baselines found 8 real issues that neither skill run caught. They cluster into 4 gaps:

**Gap 1 — Error message quality**: The silent-failure-hunter checks *whether* errors are surfaced, but not *whether the message is accurate*. A misleading error message after an on-chain transfer ("status check failing") makes users think their funds are lost. **Fix**: Added error message accuracy and non-cancellable state audit to the deep-reviewer's priorities.

**Gap 2 — Fallback value semantic correctness**: `?? chains[0]` doesn't crash, but silently sends the wrong `chain_id` to the API — a data integrity bug hiding behind defensive code. No agent checked whether fallback values are semantically correct for the domain. **Fix**: Added fallback value analysis to the bug-detector.

**Gap 3 — Cross-SDK parity**: When a diff touches both TS and Python, each agent reviews them independently but never compares implementations. A single-agent baseline naturally scans the whole diff and notices mismatches (optional vs required fields, `str(float)` edge cases, runtime type enforcement). **Fix**: Added cross-SDK parity checking to the guidelines-checker.

**Gap 4 — Unused validation constraints**: When an API response includes `min_deposit` thresholds but the code never validates against them, it's a business logic gap. No agent checked "does the code use all available validation data?" **Fix**: Added unused validation constraint checking to the bug-detector.

These are small prompt additions (2-4 lines each) but address systematic coverage gaps that repeat across PRs.

> Source: ci-review skill eval iteration-2, PR oasisprotocol/flexvaults-sdk#43, files: `plugins/ci-review/agents/{deep-reviewer,bug-detector,guidelines-checker}.md`

### LLM agent skills that post replies need an explicit "silence" outcome

`dlc:pr-check` had reply categories for Fixed / Dismissed / Answered but no first-class "no reply needed" outcome. The Step 2 categorization rubric gated "non-actionable → Resolved" on `state == "APPROVED"`, so a bot review posted with `state == "COMMENTED"` and body "No actionable issues found" fell through to Unresolved, got rescued by Step 3.5b as a "Clarification Answer", and received a reply echoing what the original comment already said ("Answered: no action needed — CI Review reported no actionable issues").

The same shape produced a second bug: a review body that summarized its own inline comments had no path to Resolved, so Step 4 posted a redundant top-level "Answered: see inline thread replies — …" comment alongside the inline replies.

**Root pattern:** When an agent is instructed to "reply to each unresolved item", the Unresolved classification becomes a funnel that always exits through a posted comment. If the rubric has no "this exists but nothing needs to be said about it" case, the agent will manufacture content to fit one of the reply slots.

**Fix:** Broaden Resolved to cover non-actionable bodies regardless of review `state`, add a "summary-only review body" sub-case, and add an explicit **Silent-Resolved gate** at the top of the reply step that tells the agent to short-circuit before routing.

**Bad pattern (narrow gate, forced reply):**
```text
Resolved: state == "APPROVED" AND non-actionable
Unresolved: everything else → gets a reply
```

**Good pattern (content-driven gate, silence is an outcome):**
```text
Resolved: already-replied OR non-actionable (any state) OR summary-only
Reply categories: Silent (no post) | Fixed | Dismissed | Answered
```

> Source: branch fix/pr-check-silent-on-non-actionable, file: `plugins/dlc/skills/pr-check/SKILL.md`

### `"Acknowledged — will be addressed by the author"` is a dishonest placeholder in unattended mode

`dlc:pr-check` running under `/dlc:babysit` on a `/loop` posted `Acknowledged — will be addressed by the author` replies whenever a Discussion item fell through its conservative auto-implement rules. The bot isn't the author and no human saw the comment, so the reply is a lie — the thread was neither handled nor queued. Two pathologies followed: low-risk items that could have been auto-fixed (rename, typo, null check) got silently deferred, and genuine human-judgment items got buried behind the same polite reply + a terse `Notify:` line that was easy to miss on mobile.

**Root pattern:** The reply text `Acknowledged — will be addressed by the author` was reachable both from an explicit user click ("Defer to author" in `AskUserQuestion`) AND as a silent fallback when `AskUserQuestion` returned empty in a non-interactive loop. The same string served two opposite semantics — an authored decision and a stand-in for "nobody decided" — so the timeline couldn't distinguish them.

**Rule:** The placeholder reply fires if and only if the user explicitly selected the corresponding option in `AskUserQuestion`. Never on empty answers, never as a fallback, never in unattended mode, never on any automated path.

**Fix:**
1. Introduce an explicit `--unattended` mode in pr-check with a bright-line **Autonomy Ladder** (ten low-risk patterns: rename, typo, comment edit, null check, logging, tighten condition, add validation, extract constant, formatting, reviewer-flagged dead code) that auto-implements without `AskUserQuestion`.
2. Add a **Pending-Human** classification for items that require human judgment. Pending-Human emits silence — no reply, no Discussion-Deferred assignment. Items are returned via a `Pending-Human: <n> — ...` line in pr-check's Step 6 summary.
3. In babysit, fire `PushNotification` (a real tool call — not a `Notify:` print line that doesn't ping the device) on Pending-Human, then self-cancel the cron. The halt is the communication.
4. Add an empty-answer safeguard inside attended mode: if `AskUserQuestion` returns empty, re-ask once; if still empty, reclassify as Pending-Human instead of defaulting to Defer.

**Bad pattern (placeholder as fallback):**
```text
AskUserQuestion returns empty → default to "Defer to author" → post "Acknowledged — will be addressed by the author"
(result: silent acknowledgment with no decision behind it)
```

**Good pattern (halt loudly; silence is a legitimate outcome):**
```text
AskUserQuestion returns empty → re-ask once → still empty → Pending-Human (no reply)
pr-check Step 6 emits: "Pending-Human: 2 — naming of foo(); async shape"
babysit fires PushNotification + CronDelete + state file cleanup
```

> Source: PR implementing issue #212; spec `.dev/pm/specs/2026-04-17-dlc-autonomy-and-halt-on-defer.md`; files: `plugins/dlc/skills/pr-check/**`, `plugins/dlc/skills/babysit/SKILL.md`

### The mode-split invariant: `AskUserQuestion` must be gated by `UNATTENDED` wherever it appears

The first pass of `--unattended` only split the classifier for Discussion items. Fixable items still called `AskUserQuestion` on Medium/Low confidence — which meant unattended `/loop` runs re-introduced the exact empty-answer failure mode the feature was designed to kill. A reviewer caught it in post-merge review; the Pending-Human halt surfaced the gap rather than hiding it (meta-validation).

**Rule:** Every `AskUserQuestion` call site in pr-check must check `UNATTENDED` before firing. Attended mode keeps the menu; unattended mode reclassifies as **Pending-Human**. An empty-answer safeguard belongs next to every call site, not just one — attended empty answers must reclassify as Pending-Human, never silently default to a user-facing acknowledgement reply.

**Bad pattern:** split the classifier in one workflow (`discussion-workflow.md`) and leave another (`fixable-workflow.md`) unchanged. The invariant leaks.

**Good pattern:** audit every call site before merging the first mode-split. If `AskUserQuestion` fires anywhere under `UNATTENDED=true`, the feature is incomplete.

> Source: follow-up to #212 (#213); surfaced by copilot-pull-request-reviewer on PR #213; files: `plugins/dlc/skills/pr-check/references/fixable-workflow.md`

### Detect bot reviewers by the API's `type` field, never by the `[bot]` login suffix

`dlc:babysit` Step 3 re-requests review from prior reviewers after a push, filtering out bots so only humans get pinged. The filter was `[.reviews[].author.login | select(endswith("[bot]") | not)]` over `gh pr view --json reviews`. It misfired two ways at once: it failed to exclude App-based review bots (`coderabbitai`, `gemini-code-assist`, `copilot-pull-request-reviewer`, `chatgpt-codex-connector`) **and** it left the PR author in the list — so `gh pr edit --add-reviewer` would error on the author and redundantly re-ping bots that already auto-trigger on every push.

**Root pattern:** the `[bot]` login suffix is present on some GitHub API surfaces and absent on others for the *same* account. REST `GET /pulls/{pr}/reviews` returns `user.login = "coderabbitai[bot]"` **with** the suffix and `user.type = "Bot"`; GraphQL and `gh pr view --json reviews` return `author.login = "coderabbitai"` **without** it. The `endswith("[bot]")` heuristic was written for REST-shaped logins but applied to the suffix-stripped `gh pr view` output, so it silently matched nothing. The bug failed *open* (bots passed through) rather than erroring, so it survived casual testing.

**Rule:** Distinguish bots from humans by the explicit type field the API hands you — REST `user.type` (`Bot`/`User`) or GraphQL `author.__typename` (`Bot`/`User`) — never by pattern-matching the login string. Type fields are format-independent; login-suffix presence is coupled to which endpoint produced the string. Separately, always exclude the PR author from any re-request-reviewers list — GitHub rejects requesting review from a PR's own author. And paginate the fetch (`gh api --paginate` + `jq -s '(add // [])'`): the reviews endpoint returns 30 per page, so a single-page read silently drops human reviewers sitting behind many bot reviews — the same *fail-open under-inclusion* the type-field fix was meant to close.

**Bad pattern (login-suffix heuristic, endpoint-coupled, fails open):**
```bash
gh pr view $PR --json reviews \
  --jq '[.reviews[].author.login | select(endswith("[bot]") | not)] | unique | join(",")'
# gh pr view strips the [bot] suffix → endswith never matches → bots AND author included
```

**Good pattern (explicit type field, endpoint-independent, author excluded):**
```bash
gh api --paginate repos/{owner}/{repo}/pulls/$PR/reviews \
  | jq -rs "(add // []) | [.[].user | select(.type == \"User\" and .login != \"$PR_AUTHOR\") | .login] | unique | join(\",\")"
```

> Source: PR #233 babysit run; file: `plugins/dlc/skills/babysit/SKILL.md` (Step 0 extraction adds `PR_AUTHOR`; Step 3 re-request switches to REST `user.type`, paginates with `--paginate` + `jq -s '(add // [])'`, and folds the author exclusion into the `select`).

### Verify external-CLI flags against the installed version, and don't pin a model the plugin doesn't own

The council `codex-consultant` documented `codex "prompt"` and `codex --quiet "prompt"`. Both were wrong against the installed CLI: `--quiet` had been **removed** entirely, and bare `codex "prompt"` launches the *interactive* TUI — the wrong mode for a non-TTY subagent, where the non-interactive subcommand `codex exec "prompt"` is required (piped stdin + a prompt arg is then appended as a `<stdin>` block, so `cat file | codex exec "prompt"` works). The agent had drifted from the CLI because nobody re-checked `codex --help` after a CLI upgrade.

**Rule:** Before writing or trusting a CLI invocation in an agent/skill, verify each subcommand and flag against the *installed* version (`<tool> --help`, `<tool> <sub> --help`) — CLIs remove flags and move features into subcommands between releases. For a subagent that shells out, use the tool's non-interactive/exec path, never the interactive default.

**Corollary — don't force a model choice the plugin has no business owning.** It's tempting to pin `-m <model> -c model_reasoning_effort=<effort>` so the consultant "uses the good model." Prefer leaving model and effort **unset** so each user's global CLI default (`~/.codex/config.toml`) wins — the plugin ships behavior, not the user's model preference. Pin only when a specific model is essential to the feature's correctness, not as a default. (A corollary of this corollary: if you *don't* pin a model, don't annotate the visible label with one either — the bare `Codex` label stays honest.)

**A second, sharper distinction surfaced by PR review on the same file: "don't force a choice" only applies to preference axes (model, effort). Safety contracts are not a preference axis.** `codex-consultant.md` promises "NEVER auto-fix or modify files," but the bare `codex exec` invocations didn't pass `--sandbox read-only` — so a caller whose global config defaults to `workspace-write` or `danger-full-access` would silently let Codex write to disk during a review the agent explicitly advertises as read-only. Leaving *model* unset respects the user's preference; leaving *sandbox* unset outsources a promise the agent file itself makes to the caller's unrelated config. Enforce contracts your own prompt states in prose at the CLI level too — prose-only enforcement is not enforcement.

> Source: PR #235 (https://github.com/rube-de/cc-skills/pull/235); file: `plugins/council/agents/codex-consultant.md` (all invocations → `codex exec --sandbox read-only`, `--quiet` block removed, no model/effort pinned); cheat-sheet `plugins/council/skills/council/QUICK-REFERENCE.md`.

### Reference bundled scripts from a SKILL.md body with `${CLAUDE_SKILL_DIR}`, not `${CLAUDE_PLUGIN_ROOT}`

The `feature-discovery` skill instructs the model to invoke the `Workflow` tool with the bundled engine's path: `Workflow({ scriptPath: "…/scripts/feature-discovery.workflow.js" })`. The first draft used `${CLAUDE_PLUGIN_ROOT}/skills/feature-discovery/scripts/…`, copying the pattern seen in `hooks.json` and agent frontmatter across the repo (the agent-frontmatter copies never ran; see the plugin-agent entry below). That path never resolves from a skill body: `${CLAUDE_PLUGIN_ROOT}` is a **harness-config-only** substitution (documented for `hooks.json`/`.mcp.json` command values), and it is **absent** from the skill-body substitution set. The model would have emitted the literal unexpanded `${CLAUDE_PLUGIN_ROOT}/…` string as the tool argument, the file wouldn't be found, and the skill would be dead on first use for every installed user. Static gates miss this entirely — `validate-plugins.mjs` only checks frontmatter + marketplace structure, and `node --check` only performs a parse-level syntax check (and, per the harness-execution-model entry below, not even a fully reliable one for this specific engine).

**Root pattern:** the two variables live in different substitution tables. `${CLAUDE_PLUGIN_ROOT}` is expanded by the harness inside config files it processes itself; a SKILL.md body is rendered with a *different* set — `$ARGUMENTS`, `${CLAUDE_SESSION_ID}`, `${CLAUDE_EFFORT}`, `${CLAUDE_SKILL_DIR}`, `${CLAUDE_PROJECT_DIR}`. Render-time substitution happens *before* the SKILL.md text enters the conversation, so a variable from the skill-body table reaches even non-shell contexts (tool-call argument values, `allowed-tools` frontmatter) already resolved. A variable outside that table does not.

**Rule:** To hand a bundled file's path to a tool (or a shell command) from a SKILL.md body, use `${CLAUDE_SKILL_DIR}` — the directory containing that `SKILL.md` (for plugin skills, the skill's subdirectory *within* the plugin, not the plugin root). Reserve `${CLAUDE_PLUGIN_ROOT}` for the config files the harness expands it in: `hooks.json` commands and MCP server definitions (`.mcp.json` or the manifest's `mcpServers`). Agent frontmatter is not one of them: a plugin agent can't declare hooks or MCP servers at all (see the next entry). Because `${CLAUDE_SKILL_DIR}` already points at the skill dir, do not re-append the `skills/<name>/` segment.

**Bad pattern (harness-config variable in a skill body — emitted literally, file not found):**
```
Workflow({ scriptPath: "${CLAUDE_PLUGIN_ROOT}/skills/feature-discovery/scripts/feature-discovery.workflow.js", … })
```

**Good pattern (skill-body variable, resolves at render time before the model emits the arg):**
```
Workflow({ scriptPath: "${CLAUDE_SKILL_DIR}/scripts/feature-discovery.workflow.js", … })
```

Corollary: `allowed-tools` is additive pre-approval, never a block — a misspelled tool name there triggers a permission prompt rather than silently failing, so it won't manifest as a "dead skill." The dead-skill failure mode comes from the path variable, not the tool list.

> Source: `feature-discovery` plugin port (SKILL.md `scripts/feature-discovery.workflow.js` invocation); verified against Claude Code skills reference (`code.claude.com/docs/en/skills.md`, `plugins-reference.md`).

### Plugin agents can't carry hooks, MCP servers or a permission mode, and unparseable frontmatter drops every field

Seven agents shipped since the monorepo import (`82cd607`) declared behavior that never ran. The four council consultants registered a PostToolUse hook (`validate-json-output.sh`) in their frontmatter, two council subagents set `permissionMode: bypassPermissions`, and cdt's researcher set `mcpServers: context7`. Claude Code ignores `hooks`, `mcpServers`, `permissionMode` and `initialPrompt` for agents loaded from a plugin ("For security reasons, plugin subagents don't support…" — sub-agents docs; plugin components docs → Agents → Ignored fields). The hook script was dead twice over: it read `.tool_output` (PostToolUse input carries `tool_response`) and always exited 0, and Claude never sees stderr from a hook that exits 0.

The researcher was worse off. Its multi-line double-quoted `description` had continuation lines at column 0, which Claude Code's YAML parser rejects ("YAML Parse error: Unexpected character"; `Bun.YAML.parse` fails identically, while `yq` and js-yaml accept it). An agent whose frontmatter doesn't parse still loads, named after its file, with **every** field dropped: no `tools` allowlist (so it inherited every tool, Bash included), no `model`, no `maxTurns`, no `memory`, and a generic description.

Nothing caught either problem. `validate-plugins.mjs` didn't look at agents and read SKILL.md frontmatter with regexes, which can't see a parse failure. `claude plugin validate` reports the parse error but passes ignored fields, and it skips `hooks/hooks.json` for plugins without a `.claude-plugin/plugin.json`.

**Bad pattern (plugin agent frontmatter, all three fields ignored):**
```yaml
hooks:
  PostToolUse:
    - matcher: "Bash"
      hooks: [{ type: command, command: "${CLAUDE_PLUGIN_ROOT}/scripts/validate.sh" }]
permissionMode: bypassPermissions
mcpServers: context7
```

**Good pattern:** register hooks in the plugin's `hooks/hooks.json` (with an `agent_type` guard if the hook is only meant for one agent; plugin agents report `<plugin>:<agent>`), declare MCP servers in the plugin's `.mcp.json`, and grant a server's tools through the allowlist. A server bundled in the plugin's own `.mcp.json` is named `mcp__plugin_<plugin>_<server>__*` (e.g. `mcp__plugin_cdt_context7__*`); the bare `mcp__<server>__*` only matches a server the user configured. cdt's researcher lists both forms for a server it doesn't bundle: `tools: Read, …, WebFetch, mcp__context7__*, mcp__plugin_context7_context7__*` (user-configured, or installed through the context7 plugin). A live probe confirmed an unresolved `mcp__<server>__*` entry is skipped silently, so listing a server the user may not have is safe. Write long descriptions on one line with `\n` escapes (the council agents' style), or indent every continuation line.

**Rule:** `validate-plugins.mjs` now parses the frontmatter of every agent file under a plugin's `agents/` with `Bun.YAML.parse` and rejects the four ignored fields (`scripts/agent-frontmatter.mjs`). Validate frontmatter with the parser Claude Code uses, never with a lenient one or regexes, because a lenient parser hides exactly the failure that drops every field. Two details the first version of the check got wrong:
- Walk `agents/` recursively. Claude Code scans a plugin's `agents/` subfolders too (`agents/review/security.md` registers as `<plugin>:review:security`), so a top-level-only scan misses agents that ship.
- Require Bun 1.2.23 or later, not just the presence of `Bun.YAML.parse`. Bun only made `YAML.parse()` throw on invalid input in 1.2.23, and the check depends on that throw.

The "hook remains as defense-in-depth" notes in the council entries above describe the consultant hook that never ran; orchestrator validation (`skills/council/SKILL.md` → Response Validation) was always the only gate.

> Source: [Issue #282](https://github.com/rube-de/cc-skills/issues/282), [PR #297](https://github.com/rube-de/cc-skills/pull/297) review (chatgpt-codex-connector: recursive scan, Bun minimum); `scripts/agent-frontmatter.mjs`, `scripts/validate-plugins.mjs`; [Bun 1.2.23 release notes](https://bun.sh/blog/release-notes/bun-v1.2.23); docs `code.claude.com/docs/en/sub-agents` (Choose the subagent scope; `tools` MCP entries), `code.claude.com/docs/en/plugins/components` (Agents → Ignored fields, Frontmatter that doesn't parse).

### Guard every fan-out result before the next phase consumes it - a happy-path return isn't proof the data is real

`feature-discovery.workflow.js`'s 5-phase pipeline fans out N agents per phase (7 ideators, up to 12 spec+validate pairs) and feeds each phase's output into the next. Across three rounds of PR review, five distinct instances of the same root bug surfaced: a phase's output could be empty, falsy, or silently truncated, and the next phase would still run on it and still return a success-shaped `{ report, meta, counts }` object - no `error` key, just a degraded or invented result.

- Empty ideation (`allIdeas.length === 0`) still invoked the curator, which could invent a shortlist from the inventory rather than report the failure.
- A validator's `.then((v) => ({ feature: f, spec, verdict: v }))` wrapped even a falsy `v` in a truthy object, so `specced.filter(Boolean)` never dropped a failed validation - the `empty-validated-results` guard added to catch "every validator failed" couldn't fire, because the array was never actually empty.
- A `scope: 'competitor'` run whose segment planner failed silently fell back to a mixed/internal-shaped run while still telling ideators to "focus on competitor capabilities" and the synthesizer to "report gaps versus competitors" - producing a report that either omits the requested analysis or invents unsupported competitor evidence.
- A malformed-JSON `args` string was caught and coerced to `{}`, so both `scope` and `depth` silently took their valid defaults and bypassed the `invalid-args` contract built specifically to catch bad input.
- A later fix that bounded large JSON payloads at a fixed character budget (to stop token cost compounding across the fan-out) was applied uniformly, including to the two collections whose *individual items* are the thing being ranked or selected (`allIdeas` for the curator, `clean` for the synthesizer). Since items are concatenated in deterministic order, truncating the JSON string silently dropped every candidate after the cut - while the reported count (`rawIdeas`, `shortlisted`) still reflected the untruncated total. An "exhaustive" ranking then depended on array order.

**Root pattern:** in a multi-phase agent pipeline, any point where one phase's output feeds the next is a place where "the call returned" and "the call returned something real and complete" are different claims. A filter like `.filter(Boolean)` or a bounding helper like `boundedJson()` can be correctness-positive for one axis (dropping a null result, capping token cost) and correctness-negative for another (silently keeping a falsy wrapper as truthy; silently keeping only the first items of a ranked collection) if applied without checking how it interacts with what downstream code assumes about completeness.

**Rule:** After every fan-out or pipeline stage, verify the *substance* of the result, not just its shape - `!!result` is not "this result is usable." When adding a bounding/truncation helper to control cost, apply it only to reference/grounding context, never to a collection whose individual items are enumerated, ranked, or selected downstream; those need per-item compaction or an explicit size-aware batching strategy instead, so item *count* stays truthful even when content shrinks. When a value coming out of user input, a parse, or an agent call could be genuinely absent, present-but-empty, or present-but-wrong-shape, branch on each case explicitly and return a distinct, honestly-named `error` code for it - resist the pull to catch-and-default, which trades a loud failure for a silent, more expensive one.

**Bad pattern (fan-out result trusted by shape, not substance):**
```js
const specced = await pipeline(features, specStage, (spec, f) =>
  validateAgent(...).then((v) => ({ feature: f, spec, verdict: v })) // truthy wrapper even if v is falsy
)
const clean = specced.filter(Boolean) // never drops a failed validation
```

**Good pattern (only construct the wrapper when the inner result is real):**
```js
const specced = await pipeline(features, specStage, (spec, f) =>
  validateAgent(...).then((v) => (v ? { feature: f, spec, verdict: v } : null))
)
const clean = specced.filter(Boolean) // now actually drops failed validations
if (!clean.length) return { error: 'empty-validated-results', shortlisted: features.length }
```

> Source: PR #236 (https://github.com/rube-de/cc-skills/pull/236), review rounds 2-4; file: `plugins/feature-discovery/skills/feature-discovery/scripts/feature-discovery.workflow.js` (empty-ideation guard, empty-validated-results guard + validator null-fix, competitor-research-failed guard, invalid-args-on-malformed-JSON fix, and reverting `boundedJson()` on `allIdeas`/`clean`).

### `node --check` passing is not proof a harness-executed script is safe - verify against real `node` execution

`feature-discovery.workflow.js` combines `export const meta = {...}` with several top-level early-return guards (`return { error: '...' }` outside any function). Three separate reviewers, across two review rounds, flagged this as an "illegal top-level return" bug, each time citing `node --check <file>` passing as the counter-evidence that the file was fine.

`node --check` passing is not that evidence - **but only in the specific config this repo actually has**: a plain `.js` file with no `"type": "module"` anywhere in its package.json chain, relying on Node's *auto-detection* of ESM syntax rather than an explicit declaration. In that config (verified on Node v22.23.1 and, per a reviewer's independent check, v24.15.0), an isolated repro combining `export const x = 1` with a later top-level `return` passes `node --check` silently, but running the *same file* with plain `node <file>.js` throws `SyntaxError: Illegal return statement`. Add an explicit `"type": "module"` to package.json, though, and the gap closes - `node --check` then throws the same `SyntaxError` that real execution does, because there's no auto-detection left to do. This repo's root `package.json` has no `type` field (defaults to CommonJS) and `feature-discovery.workflow.js` has no package.json of its own, so the auto-detection gap is real for this file - but the claim is config-dependent, not a general property of `node --check`.

The actual reason `feature-discovery.workflow.js` is safe has nothing to do with `node --check`: the Workflow tool statically extracts the `meta` object from source text and executes the rest of the file's body inside its own async wrapper - it never loads the file as a real Node module, so Node's ESM top-level-return restriction never applies. That claim is corroborated by the file's own history of repeated successful live Workflow-tool runs, not by any static check.

**Rule:** When a harness executes a script under different rules than plain `node <file>.js` (injected globals, top-level `await`/`return`, non-standard module semantics), do not cite `node --check` passing as proof the script is valid for that harness - and when documenting a `node --check` gap, name the Node version and the module-type config it was observed under, since `--check`'s ESM auto-detection has changed across Node versions and a `"type": "module"` declaration changes the result entirely. Build an isolated repro of the specific syntax in question and run it with real `node` execution, not just `--check`, before trusting either the code or a reviewer's "invalid syntax" claim - then document *why* the harness accepts syntax plain Node would reject, so the next reviewer with the same instinct has a real answer instead of another round of the same false positive.

**Bad pattern (treating a weaker check as proof, no config named):**
```bash
node --check feature-discovery.workflow.js   # passes
# ...therefore the top-level `return` statements must be fine.
```

**Good pattern (verify against the thing that actually matters, config stated):**
```bash
# Isolated repro of the exact construct, in this repo's actual config
# (plain .js, no "type": "module" anywhere in the package.json chain):
printf 'export const x = 1\nreturn 1\n' > /tmp/repro.js
node --check /tmp/repro.js   # passes silently under auto-detection - proves nothing
node /tmp/repro.js           # SyntaxError: Illegal return statement - the real signal
# Note: with an explicit "type": "module" in package.json, `node --check`
# throws the same error - the gap is auto-detection-specific, not general.
# Then explain the harness's actual execution model (static meta-extraction,
# no real Node module load) rather than leaning on the weaker check.
```

> Source: PR #236 (https://github.com/rube-de/cc-skills/pull/236), review rounds 1, 4, and 6 (chatgpt-codex-connector, copilot-pull-request-reviewer, and qodo-code-review each raised a variant of the underlying "illegal top-level return" claim; coderabbitai independently re-ran the repro with an explicit `"type": "module"` package.json via its own sandbox and caught the version/config-dependence this entry now documents); file: `plugins/feature-discovery/skills/feature-discovery/scripts/feature-discovery.workflow.js` (top-of-file comment documents the harness's static-extraction execution model).

### A per-item compaction fix must bound every dimension that can grow, not just the one the current bug report names

`boundedCompetitorJson`'s per-record compaction (added to stop a single oversized competitor from being dropped wholesale by the per-segment character budget) went through three separate review-cycle fixes in direct succession, each one closing a different dimension of the same underlying problem:

1. First fix: split the character budget evenly across segments instead of one whole-array slice, so no segment was entirely excluded once an earlier one consumed the budget.
2. Second fix: within a segment, stop char-slicing the serialized JSON (which could cut a competitor record mid-string) and instead drop whole trailing records - but a single record whose own JSON exceeded the *entire* per-segment budget still got dropped on the first loop iteration, leaving `competitors: []`.
3. Third fix: compact an oversized record instead of dropping it, by capping `notableFeatures`/`lessonsForUs` to 3 entries each - but capping array *length* doesn't bound array *content*; a single long string entry (or a long `whatItIs`) could still push the compacted record over budget.
4. Fourth fix (the one that actually closed the class): cap every string field individually to a fixed character length, not just array length. This gives a calculable worst-case size per compacted record independent of the input, which is the only way to guarantee termination - every prior fix bounded one growth dimension while leaving another unbounded.

Each of the three intermediate fixes was individually correct and reviewer-verified against real code, but each was also incomplete in a way a reviewer caught on the very next cycle. In hindsight, the question "what are ALL the ways this data structure's serialized size can grow?" (item count AND per-item string length AND nesting) should have been asked once, up front, rather than being discovered one dimension at a time across three review rounds.

**Rule:** When writing a compaction/truncation helper for arbitrary agent-generated data, enumerate every axis the structure can grow along (array length, individual string length, nested object depth) before implementing, and bound all of them in the same pass. A fix that closes only the axis the current bug report names is a strong signal there's a sibling axis still open - don't wait for the next review cycle to find it; ask "is this now a *provable*, input-independent bound, or does it just handle the specific shape the reviewer described?"

**Bad pattern (bounds one axis, leaves size unbounded on another):**
```js
const compactCompetitor = (c) => {
  const cap = (arr) => (arr && arr.length > 3 ? arr.slice(0, 3) : arr) // bounds count...
  return { ...c, notableFeatures: cap(c.notableFeatures), lessonsForUs: cap(c.lessonsForUs) }
  // ...but a single very long string in a kept entry, or in `whatItIs`/`name`/`url`,
  // is completely unbounded - the record can still blow the budget.
}
```

**Good pattern (every axis that can grow gets a fixed cap, giving a provable worst case):**
```js
const MAX_FIELD_CHARS = 200
const truncateField = (s) => (typeof s === 'string' && s.length > MAX_FIELD_CHARS ? `${s.slice(0, MAX_FIELD_CHARS)}...` : s)
const compactCompetitor = (c) => {
  const cap = (arr) => ((arr && arr.length > 3 ? arr.slice(0, 3) : arr) || []).map(truncateField)
  return { ...c, name: truncateField(c.name), url: truncateField(c.url), whatItIs: truncateField(c.whatItIs), notableFeatures: cap(c.notableFeatures), lessonsForUs: cap(c.lessonsForUs) }
  // worst case is now ~5 fields x 200 chars + JSON overhead - fixed and calculable,
  // independent of how verbose the original agent output was.
}
```

> Source: PR #236 (https://github.com/rube-de/cc-skills/pull/236), review rounds 12-15 (chatgpt-codex-connector, three consecutive rounds each finding a deeper layer of the same `boundedCompetitorJson`/`compactCompetitor` bug); file: `plugins/feature-discovery/skills/feature-discovery/scripts/feature-discovery.workflow.js`.

### Splitting a bash block across two tool calls drops any shell variable it computed - every block must recompute its own state

A prior fix in this same PR (closing a "stale preserved file" finding) split each reply-posting step from one combined bash block into two: a small "prep" block that computed `DLC_TMPDIR`/`REPLY_FILE` and cleared any stale file, followed by the `Write` tool call, followed by a second bash block that checked freshness and posted. The second block used `$REPLY_FILE` without recomputing it - relying on the variable assigned in the first block to still be set.

This is the exact bug the skill's own preamble warns against: Claude Code's Bash tool starts a fresh shell process per tool call, so no variable, function, or trap set in one call survives into the next. With `$REPLY_FILE` unset, the second block's `[ ! -s "$REPLY_FILE" ]` check evaluates against an empty path, always takes the "missing file" branch, and exits before ever posting - silently breaking every reply this skill posts, in a PR whose entire purpose was hardening how this skill posts replies. A reviewer (chatgpt-codex-connector) caught it by pointing at the exact "Bash tool state does not persist across calls" sentence already documented elsewhere in the repo, which the author of the split had internalized as an abstract rule but didn't apply when writing new multi-block instructions.

**Rule:** Whenever a skill's instructions describe a variable computed in one bash block and consumed in a later one, check whether those two blocks are meant to run as *separate* tool calls (with a `Write` tool step, an `AskUserQuestion`, or other non-bash action between them). If so, every later block must recompute the variable from the same deterministic inputs (e.g. `$PR_NUMBER`, a comment ID) - never assume it "carries over." A single combined bash block is always safe; a split one needs the computation repeated in each half.

**Bad pattern (variable set in block 1, used unset in block 2 - silently no-ops):**
```bash
# Block 1 (one Bash tool call)
DLC_TMPDIR="${TMPDIR:-/tmp}/dlc-pr-check-$PR_NUMBER"
REPLY_FILE="$DLC_TMPDIR/reply-inline-{rest_id}.md"
rm -f "$REPLY_FILE"
```
*(Write tool call happens here, in between)*
```bash
# Block 2 (a separate Bash tool call) - $REPLY_FILE is unset here, not empty-checked-and-caught
if [ ! -s "$REPLY_FILE" ]; then
  echo "ERROR: missing" >&2; exit 1   # always fires - REPLY_FILE expands to ""
fi
```

**Good pattern (each block is self-sufficient):**
```bash
# Block 1
DLC_TMPDIR="${TMPDIR:-/tmp}/dlc-pr-check-$PR_NUMBER"
REPLY_FILE="$DLC_TMPDIR/reply-inline-{rest_id}.md"
rm -f "$REPLY_FILE"
```
*(Write tool call happens here)*
```bash
# Block 2 - recomputes the same deterministic path from scratch
DLC_TMPDIR="${TMPDIR:-/tmp}/dlc-pr-check-$PR_NUMBER"
REPLY_FILE="$DLC_TMPDIR/reply-inline-{rest_id}.md"
if [ ! -s "$REPLY_FILE" ]; then
  echo "ERROR: missing" >&2; exit 1
fi
```

> Source: PR #244 (https://github.com/rube-de/cc-skills/pull/244), review round following the stale-file-freshness fix (chatgpt-codex-connector); files: `plugins/dlc/skills/pr-check/SKILL.md`, `plugins/dlc/skills/pr-check/references/followup-and-summary.md`.

### Mandating a tool in a shared reference file breaks consumers whose allowed-tools omits it

`ISSUE-TEMPLATE.md` is read by six DLC skills (`pr-check`, `security`, `quality`, `perf`, `test`, `pr-validity`), but only `pr-check`'s frontmatter lists `Write` in `allowed-tools` — the other five are Bash-only. A fix that changed the template's issue-creation instructions to explicitly say "use the `Write` tool" (aimed at closing a gap specific to `pr-check`'s reply-posting mechanism) silently broke those five: either an unexpected permission prompt on a noninteractive run, or the agent falling back to the older, contradictory Bash-only instructions still present in each skill's own Step 4/5.

**Rule:** Before adding an instruction that names a specific tool to a reference file with more than one consumer, `rg -l "path/to/that/reference.md"` to find every consumer, then check each one's `allowed-tools` frontmatter. If any consumer lacks the tool, either scope the instruction to the consumers that have it (with an explicit fallback for the ones that don't) or don't put it in the shared file at all.

> Source: PR #244 (https://github.com/rube-de/cc-skills/pull/244), chatgpt-codex-connector rest_id=3737996989; file: `plugins/dlc/skills/dlc/references/ISSUE-TEMPLATE.md`.

### "The file is already in this PR's diff" is not a scope test for whether a new change belongs in it

Fixing one reviewer finding in a shared file led to also "fixing" adjacent, unrelated ambiguities in the same file and its siblings — new Write-vs-Bash branching, path-freshness handling, and validation for issue-creation and PR-summary scratch files that had nothing to do with the PR's actual subject (stripping `@`-mentions from posted text). Each of those additions was itself new reviewable surface, and each round of review found something wrong with it — the PR's unresolved-thread count went 18 → 19 → 21 across three consecutive review cycles instead of converging, because every fix was generating the next finding.

**Rule:** When a reviewer flags something in a file the PR already touches, fix that finding — don't also fix everything else in the file that looks similarly rough. Apply a scope test per hunk: does this change serve the PR's actual stated purpose, or just happen to live near code that does? "It's in the diff already" answers neither question. If a fix keeps spawning same-shaped findings on its own prior fixes (the treadmill signature), stop adding and revert the accretion rather than iterating forward — a growing thread count across cycles is the signal to check for this, not to fix faster.

> Source: PR #244 (https://github.com/rube-de/cc-skills/pull/244), self-identified via `advisor()` after three consecutive review rounds each targeting the previous round's own additions; files: `plugins/dlc/skills/dlc/references/ISSUE-TEMPLATE.md`, `plugins/dlc/skills/pr-check/references/followup-and-summary.md`.
