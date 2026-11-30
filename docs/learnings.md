# Learnings from Developing Skills & Plugins

Hard-won lessons from building and debugging Claude Code skills and plugins.

---

## Skill Authoring

> Source: [Claude Code — Skills](https://code.claude.com/docs/en/skills) — official skill authoring guide covering SKILL.md frontmatter, reference file linking, and context modes
> Source: [Agent Skills Specification](https://agentskills.io/specification) — open spec for portable agent skills (SKILL.md format, frontmatter schema, tool permissions)

### Reference files must be explicitly loaded

Claude Code skills use markdown links (`[name](path)`) to reference companion files — but **the model only reads them if the skill text issues an imperative directive**.

**Bad** — passive, treated as FYI:
```markdown
See [WORKFLOW.md](references/WORKFLOW.md) for the posting format.
```

**Good** — imperative, specifies *when* and *what*:
```markdown
**Read [references/WORKFLOW.md](references/WORKFLOW.md) now** and follow its posting format exactly.
```

Per the official docs, you must tell Claude both **what** a file contains and **when** to load it. Omitting either causes the model to skip the file and guess.

> `@file` syntax only works in `CLAUDE.md` — skills use standard markdown links.

> Source: [Claude Code — Skills](https://code.claude.com/docs/en/skills) — see "Reference files" section on link syntax and loading directives

### Defense-in-depth for critical formatting

If a skill depends on a specific output format (tags, templates, structure), surface the critical rules **inline in SKILL.md** in addition to the reference file. This way, even if the model skips the reference, the essential format is visible in context.

Frame inline rules as **reinforcement**, not fallback — saying "if you cannot read the file" gives the model an excuse to skip it.

> Source: Learned from [`jules-review` fix](../plugins/jules-review/skills/jules-review/SKILL.md) — model skipped `WORKFLOW.md` and invented its own format, producing wrong `@jules` tags

### Directive placement matters

Place read directives at **two points**:
1. **Top of the skill** (after the intro) — sets expectations early
2. **At the step that needs it** — triggers loading at the right moment

A single directive at the bottom of a long skill is easily lost in context.

> Source: Observed in [`jules-review` SKILL.md](../plugins/jules-review/skills/jules-review/SKILL.md) — a single passive reference near the end of the file was consistently skipped; adding a second directive near the top fixed it. Pattern also used in the setup section of the [`cdt` skill](../plugins/cdt/skills/cdt/SKILL.md).

### Multi-skill plugins: shared references via relative paths

When a plugin has multiple sibling skills that share reference files (templates, format specs), put the references under the **router skill's** `references/` directory and reference them from siblings via relative paths:

```
plugins/dlc/
├── skills/
│   ├── dlc/              ← router skill
│   │   ├── SKILL.md
│   │   └── references/   ← shared references live here
│   │       ├── ISSUE-TEMPLATE.md
│   │       └── REPORT-FORMAT.md
│   ├── security/
│   │   └── SKILL.md      ← uses ../dlc/references/ISSUE-TEMPLATE.md
│   └── quality/
│       └── SKILL.md      ← uses ../dlc/references/ISSUE-TEMPLATE.md
```

This keeps shared format definitions centralized while each skill remains self-contained. The `../dlc/references/` relative path convention works for all sibling skills at the same depth.

> Source: [`dlc` plugin](../plugins/dlc/) — first multi-skill plugin with shared references across 5 domain-specific skills. Pattern modeled on `council` (multi-skill) + `jules-review` (reference file directives).

### Defense-in-depth applies to data classification, not just output format

The defense-in-depth pattern (inline critical rules as reinforcement) isn't limited to output templates. It also applies to **severity mappings** and **data classification rules**. Each DLC check skill inlines its own severity mapping table even though `REPORT-FORMAT.md` defines the canonical structure — because the model may not load the reference at classification time.

> Source: [`dlc` check skills](../plugins/dlc/skills/) — each skill has a "Severity mapping (reinforced here for defense-in-depth)" section with domain-specific severity criteria inlined.

### Use imperatives as operative directives, not aphorisms

Behavioral rules in SKILL.md should lead with a direct imperative, not an aphorism. Research across Anthropic, OpenAI, and Google prompt engineering guides consistently recommends literal, imperative phrasing for agent instructions. [Rolling the DICE on Idiomaticity](https://arxiv.org/abs/2410.16069) (ACL 2025) found GPT-4o achieved 84% overall accuracy on individual idiom classifications but only 49% strict consistency when required to correctly handle both figurative and literal uses of the same expression — models may read aphorisms as rhetorical flair rather than operational rules.

**Bad** — aphorism as the operative instruction:
```markdown
> Being wrong politely is worse than being correct bluntly.
```

**Good** — imperative first, aphorism as supporting rationale:
```markdown
> Prioritize technical correctness over politeness — being wrong politely is worse than being correct bluntly.
```

The imperative tells the agent *what to do*; the aphorism tells it *why*. This matches Anthropic's guidance that "providing the why helps the model generalize."

> Source: [PR #125](https://github.com/rube-de/cc-skills/pull/125) — Gemini review flagged the aphorism-only phrasing in the anti-sycophancy directive. Research confirmed imperatives are more reliable for agent compliance.

### Downstream rules must consume formally recorded inputs, not implicit assessments

When a decision rule (e.g., a sizing table) consumes a value derived from an earlier workflow step, that value must be explicitly recorded as a formal artifact column — not left as an implicit "PM assessment." If the input isn't formally captured, the rule's data provenance is broken: reviewers can't audit the decision, agents can't reliably reference it, and the workflow has a hidden dependency on context that may not survive across steps or sessions.

**Bad** — sizing rule references implicit context:
```markdown
**Epic sub-issues** — derive from the decomposition analysis (subsystems from the table row, structural changes from the PM's assessment during decomposition):
```

**Good** — sizing rule references a formal table column:
```markdown
**Epic sub-issues** — derive from the decomposition table columns (Subsystems and Structural Changes recorded during Round 2 decomposition):
```

The fix is always the same: add the consumed value as an explicit column/field in the artifact that feeds the downstream rule.

> Source: [Issue #124](https://github.com/rube-de/cc-skills/issues/124), [PR #171](https://github.com/rube-de/cc-skills/pull/171) — Three independent reviewers across two review rounds flagged the same gap: Epic sub-issue sizing consumed "structural changes" but the decomposition table had no column for it.

### Template section ordering controls which sections get filled

When a SKILL.md contains a template with optional sections (e.g., "Alternatives Considered" and "Work Breakdown" that should be skipped for simple features), the model fills sections top-to-bottom as it encounters them. If the scaling instructions ("skip these for simple work") come *after* the template, the model has already filled everything before seeing the skip rule.

**Bad** — scaling note after template:
```markdown
## Template
# Spec: <Topic>
## Problem
## Chosen Approach
### Alternatives Considered   ← model fills this
## Work Breakdown             ← model fills this too

**Scaling:** Simple features should skip Alternatives and Work Breakdown.
```

**Good** — tier classification before template, inline comments inside:
```markdown
**Determine the complexity tier first:**
| Simple | Skip Alternatives, Work Breakdown |
| Medium | Include all sections |

## Template
### Alternatives Considered
<!-- MEDIUM and COMPLEX only — omit for SIMPLE -->
```

The model reads SKILL.md top-to-bottom. Put conditional instructions *before* the content they gate, and add inline `<!-- -->` comments as defense-in-depth reminders inside the template itself.

> Source: Brainstorm skill eval — Eval 3 (deceptive-health-check) produced a 75-line spec for a simple feature because the model filled Alternatives Considered and Work Breakdown before encountering the scaling instructions.

### Cross-project topics need explicit handling in exploration steps

Skills with codebase exploration steps (e.g., "use Glob/Grep to find affected files") implicitly assume the brainstorm topic is about the current working directory. When users brainstorm about a different project (e.g., "add rate limiting to my Express API" while in a skills marketplace repo), the exploration step silently fails or produces irrelevant results.

Add explicit cross-project handling:
1. Detect the mismatch in the context-gathering step
2. Use `WebSearch` or ask the user for relevant file paths
3. Mark paths in the output as `[unverified — user-provided]` so downstream consumers know to check them

> Source: Brainstorm skill eval — Eval 1 (simple-rate-limiting) asked about an Express API while running in cc-skills. The agent improvised successfully but was unguided, making the behavior fragile.

---

## Agent Teams

> Source: [Claude Code — Agent Teams](https://code.claude.com/docs/en/agent-teams) — multi-agent orchestration, subagent definitions, and team coordination patterns

### Coordinator should not write deliverable artifacts

The Lead coordinator's job is orchestration, not authorship. When the Lead writes plan files, dev reports, or project docs, it duplicates work that teammates have better context for:

- **Architect** has codebase context from exploration → writes the plan file
- **Reviewer** has seen all code, tests, and iterations → writes the dev report
- **Developer** knows what changed → updates project docs

**Rule**: If a teammate has better context for producing an artifact, delegate the writing to them. The Lead verifies the artifact exists and is complete, then presents it to the user.

> Source: [Issue #51](https://github.com/rube-de/cc-skills/issues/51)

### Injection anchors in multi-agent prompts must be substitution-independent

When a Lead dynamically injects text into a teammate's prompt, the anchor text (the line used to locate the injection point) must not contain substitutable placeholders. If substitution runs before injection, the anchor won't match the rendered prompt.

**Bad** — anchor contains `[plan-path]` placeholder:
```markdown
If `$ARGUMENTS` includes `--review-plan`, inject after `Plan path: [plan-path]` in the PM prompt below:
```
If `[plan-path]` is substituted first → `Plan path: .dev/cdt/plans/plan-20260207-1430.md` — the anchor `Plan path: [plan-path]` no longer exists.

**Good** — anchor is substitution-independent:
```markdown
If `$ARGUMENTS` includes `--review-plan`, inject after the `Plan path:` line in the PM prompt below:
```

Also verify that positional references ("above" / "below") match the actual injection position. If the architect prompt says "the lead will inject an explicit directive **above**", the injection instruction must specify `inject before` the relevant line — not `inject after`.

> Source: [PR #148](https://github.com/rube-de/cc-skills/pull/148) — Two independent reviewers (coderabbitai, copilot) caught the same anchor mismatch; a third (greptile) caught the PM-side substitution ordering ambiguity.

### Cross-agent artifact write-back requires explicit steps

When Agent A writes an artifact (plan file) and Agent B produces content (verdict) that belongs in that artifact, add an explicit write step to Agent B's flow. Without it, the artifact has a permanent placeholder, and verification steps that check for the content will loop.

**Bad** — PM produces verdict but never writes it to the plan:
```
5. Produce validation report: APPROVED or NEEDS_REVISION
6. Share report with the lead
```
→ `## Validation` section remains `[PM verdict]` → Lead's verification step 7.3 fails → triggers re-write loop.

**Good** — PM explicitly writes verdict into the artifact:
```
5. Produce validation report: APPROVED or NEEDS_REVISION
6. Write verdict into `## Validation` section of [plan-path]
7. Share report with the lead
```

> Source: [PR #148](https://github.com/rube-de/cc-skills/pull/148) — greptile-apps identified the sequencing gap; architect writes plan at step 14 before PM produces verdict at step 5.

### Advisory tool invocations need explicit routing and single-invocation guards

When a teammate invokes an external tool (e.g., council review) as advisory input rather than a blocking gate, three pitfalls emerge:

1. **Feedback routing**: The step that says "include findings in your message to X" must have a corresponding numbered step that actually sends that message. If the send step fires *before* the tool invocation, findings are silently dropped.
2. **Re-invocation on iteration**: Without an explicit guard, the tool runs on every revision cycle — expensive and redundant. Add: "Invoke at most once per [artifact]; do not re-run on subsequent revision cycles."
3. **Tool availability**: If the teammate invokes a tool via `Skill`, verify that `Skill` is in `allowed-tools` for *all* entry-point commands that reach this workflow — not just the one being actively developed.

> Source: [PR #148](https://github.com/rube-de/cc-skills/pull/148) — Council review integration surfaced all three: feedback targeted a nonexistent architect message (greptile), no re-invocation guard (greptile), and `Skill` missing from `dev-task.md` (copilot).

### Plan template exists in two locations — update both

`plan-workflow.md` contains the plan template twice: once in the architect's prompt (Step 5b, item 14) and once in the Lead's verification section (Step 7). Any structural change to the template (new sections, reordered fields, updated placeholders) must be applied to both copies identically. Grep for the section header in both locations to verify synchronization.

> Source: [Issue #113](https://github.com/rube-de/cc-skills/issues/113) — Added `## Acceptance Criteria` and `## Boundaries` sections to both template copies.

### PreToolUse hooks cannot enforce role boundaries (yet)

Claude Code's hook protocol passes only `tool_input` JSON to PreToolUse hooks — there is **no agent identity field** (no `agent_role`, `agent_id`, or similar). A hook that blocks `Edit`/`Write` during active team sessions blocks *all* agents equally, including the teammates the lead is delegating to.

**Timeline**:
1. [Issue #32](https://github.com/rube-de/cc-skills/issues/32) — Lead was editing source files directly. Added `enforce-lead-delegation.sh` hook on `Edit`/`Write` to block source edits during active teams.
2. [Issue #59](https://github.com/rube-de/cc-skills/issues/59) — Discovered the hook blocks teammates too, defeating the delegation model entirely.

**Current approach** (Issue #59):
- **Hooks disabled**: `Edit`/`Write` entries removed from `hooks.json`
- **Script kept dormant**: `enforce-lead-delegation.sh` retained with a dormant header, ready to re-enable when the hook protocol adds agent identity
- **Prompt-level enforcement**: "Lead Identity" section in SKILL.md + anti-patterns in workflow docs serve as soft guardrails
- **State tracking preserved**: `TeamCreate`/`TeamDelete` hooks still manage `.cdt-team-active` state file — useful for other hooks and future role enforcement

**Lesson**: Before building role-based enforcement on hooks, verify that the hook protocol exposes the identity of the acting agent. Without that, hooks are agent-blind and cannot distinguish lead from teammate.

> Source: [Issue #32](https://github.com/rube-de/cc-skills/issues/32), [Issue #59](https://github.com/rube-de/cc-skills/issues/59)

### Hook scripts must fail-closed, not fail-open

Security-critical hooks should **block when uncertain** (fail-closed) rather than **allow when uncertain** (fail-open). Three failure modes surfaced during review of `enforce-lead-delegation.sh`:

| Failure mode | Fail-open (bad) | Fail-closed (good) |
|---|---|---|
| Missing `jq` | `FILE_PATH` empty → edit allowed | `exit 2` with "jq not found" error |
| Detached HEAD | `BRANCH` empty → hook exits 0 | Check for any sentinel → `exit 2` with "checkout a branch" message |
| Ambiguous state | Pick arbitrary branch's sentinel | Block and require explicit branch checkout |

**Rule of thumb**: When a hook can't determine context (missing tool, empty variable, ambiguous state), block and explain — don't guess and proceed. Over-blocking is annoying but recoverable; under-blocking is a security bypass.

> Source: [PR #41](https://github.com/rube-de/cc-skills/pull/41) — Copilot and CodeRabbit reviews caught fail-open jq dependency, detached HEAD bypass, and arbitrary branch glob selection across rounds 7-10.

> Note: `enforce-lead-delegation.sh` is now dormant (Issue #59) — its fail-closed patterns remain as reference for future hooks. See "PreToolUse hooks cannot enforce role boundaries" above.

### Hook output schemas are per-event — `jq` parsing is not a validation step

The Claude Code hook contract defines a separate `hookSpecificOutput` sub-schema **per event type**. Only `PreToolUse`, `UserPromptSubmit`, `PostToolUse`, and `PostToolBatch` have a `hookSpecificOutput` variant. `Stop`, `SubagentStop`, `SessionStart`, `SessionEnd`, `PreCompact`, and `Notification` accept only the top-level fields (`decision`, `reason`, `systemMessage`, `continue`, `suppressOutput`, `stopReason`). A hook that emits `hookSpecificOutput.additionalContext` on a `Stop` event will fail runtime validation with `"(root): Invalid input"` even though the JSON is well-formed.

`jq .` checks JSON syntax, not schema conformance — a hook that passes manual smoke tests can still fail in production. There is no offline validator; the only reliable test is to trigger the real event in a live Claude Code session.

**Bad** — assumed `additionalContext` works for all events (it doesn't for `Stop`):
```sh
cat <<'JSON'
{
  "hookSpecificOutput": {
    "hookEventName": "Stop",
    "additionalContext": "REMINDER: ..."
  }
}
JSON
```

**Good** — `Stop` hooks use top-level `decision` + `reason`, matching `block-cdt-without-teams.sh`:
```sh
cat <<'JSON'
{
  "decision": "block",
  "reason": "REMINDER: ..."
}
JSON
```

**Rule of thumb**: When wiring a new hook event type, copy the output shape from an *existing working hook on the same event*, not from a different event. The available output mechanisms also vary by event — JSON `decision`/`reason`, stderr + `exit 2`, and side-effect-only scripts are all valid in this plugin (`block-cdt-without-teams.sh`, `check-agent-teams.sh`, `track-team-state.sh` respectively). Pick the one used by an existing hook on the same event before inventing.

> Source: [PR #218](https://github.com/rube-de/cc-skills/pull/218) — `Stop` hook shipped with `hookSpecificOutput.additionalContext` (valid for `UserPromptSubmit`/`PostToolUse`, not `Stop`). Caught only after a live `Stop` event hit the runtime validator. Spec had flagged the risk in "Open Questions" — verification was not performed before merge.

### `decision: "block"` on high-frequency events needs a cooldown

`Stop` and `SubagentStop` fire on every assistant turn that ends without further tool use. A hook that emits `decision: "block"` on these events forces the LLM to respond → which ends in another Stop → which re-fires the hook → indefinitely. Production hit 8+ consecutive blocks per Stop attempt before this was diagnosed.

The hook output schema offers no non-blocking inject for `Stop`/`SubagentStop` (`hookSpecificOutput.additionalContext` works only for `PreToolUse`/`UserPromptSubmit`/`PostToolUse`/`PostToolBatch`). A hook that *must* surface a reminder on `Stop` has to combine `decision: "block"` with a cooldown — without one, every Stop is blocked.

**Pattern** — co-locate a timestamp file with whatever state already triggers the hook, and short-circuit if the timestamp is recent:

```sh
WARNED_FILE=".dev/cdt/${BRANCH}/.cdt-wave-gate-warned"
COOLDOWN_SECONDS=300

if [ -f "$WARNED_FILE" ]; then
  NOW=$(date +%s)
  # GNU stat first (-c %Y), then BSD stat (-f %m). On Linux, `stat -f` means
  # --file-system, which would emit filesystem-status text and break the
  # arithmetic below — so the GNU form must be tried first.
  LAST=$(stat -c %Y "$WARNED_FILE" 2>/dev/null || stat -f %m "$WARNED_FILE" 2>/dev/null || echo 0)
  DELTA=$((NOW - LAST))
  [ "$DELTA" -ge 0 ] && [ "$DELTA" -lt "$COOLDOWN_SECONDS" ] && exit 0
fi

touch "$WARNED_FILE"
# ... emit decision:block JSON ...
```

A 5-minute window reads as a *last-resort safety net* — long enough that legitimate Stops during active work don't accumulate fatigue, short enough that genuinely stuck workflows still surface the reminder within a useful timeframe. **Reframe the reason text to match the cooldown semantics**: *"fires at most once per 5min, the doc-layer rules already failed to catch this"* tells future readers the hook is a backstop, not a primary mechanism. Without that framing, the hook can be misread as the load-bearing rule and the workflow doc gets skipped.

> Source: [PR #218](https://github.com/rube-de/cc-skills/pull/218) — initial `Stop` hook hit 8+ consecutive blocks per Stop attempt during a live `auto-task` run; commit `e3001ee` added the cooldown. The original spec anticipated *reminder fatigue* (lead learns to ignore the reminder) but not the *doom-loop* variant (reminder physically prevents progress).

### Generative framing at wrap-up triggers hallucinated Agent Notes

At the end of a long successful workflow, a prompt that says "Draft the content for Open Questions and Context for Next Session" primes the model into *generation mode* — it produces plausible-sounding bullets rather than verifying facts. User memories like "check facts before writing" do not fire because the surrounding framing is explicitly generative.

**Observed failure** (PR Chalet-Labs/contentgenie#437):
- Bullet claimed admin section lacked a route-scoped error boundary → `src/app/(app)/admin/error.tsx` already existed; a `fd error.tsx` would have caught it.
- Bullet claimed sequential `revalidatePath` calls are I/O-expensive → `revalidatePath` in Next.js 14 is in-memory tag registration, not I/O; there was nothing to batch.

Both bullets were removed after a follow-up user question.

**Fix**: Insert an evidence gate at every *generation* site — not at extraction/copy-through sites.

**Bad** — generative framing with no verification gate:
```markdown
Draft the *content* (excluding headings) for the `Open Questions` and `Context for Next Session` sections … keep both in working memory so the PR body and the handoff carry identical body text.
```

**Good** — evidence gate appended inline:
```markdown
Draft the *content* (excluding headings) for the `Open Questions` and `Context for Next Session` sections … keep both in working memory so the PR body and the handoff carry identical body text. Each bullet MUST cite verified evidence — a grep result, a `file:line` reference, a recent test/build/log output, or a deliberate plan-time decision recorded in the plan file. If you cannot point to specific evidence in the current branch state, drop the bullet. Empty sections are fine; speculative bullets are not.
```

**Sites to update**: `commands/auto-task.md` Wrap-Up step 4 (drafts inline), `skills/cdt/references/dev-workflow.md` Section 9 (writes handoff template). `commands/full-task.md` Wrap-Up step 4 only *extracts* — add a one-liner there as defense-in-depth.

> Source: [Issue #224](https://github.com/rube-de/cc-skills/issues/224) — two hallucinated Open Questions bullets shipped in a real PR; evidence gate added to generation sites.

### Read-extract anchoring: locate the latest of N similar sub-blocks before slicing

When a downstream step extracts content from an append-mode log (sessions, entries, runs), the file may contain many sub-blocks of the same shape. The extraction MUST anchor on the block delimiter to find the *latest* block, then slice within it — not search the whole file with the inner-section heading. Otherwise the first occurrence wins and the extraction silently returns stale data.

**Bad** — search the whole file for `### Open Questions`, get the first match (which is the *oldest* session):
```markdown
Read .agentnotes/cdt/$BRANCH_SLUG.md and extract content under the `### Open Questions` heading.
```

**Good** — anchor on the latest `## Session ` line, slice from there to the next `## ` heading or EOF, then extract within the slice:
```markdown
1. Find the **last** line matching `^## Session ` (start-of-line anchor).
2. Slice from that line to the next `^## ` heading or EOF (whichever is first).
3. Within that slice, extract `### Open Questions` and `### Context for Next Session` content.
```

Use start-of-line anchors for both the outer block delimiter (`^## `) and the inner sections (`^### `) — this prevents *mid-line* matches against tokens like `## ` or `### `. Anchors do **not** exclude `## `/`### ` tokens that appear at column 0 inside fenced code blocks, so for full robustness also avoid emitting top-level `##`/`###` headings inside fenced examples within these logs, or pick a delimiter that cannot legitimately appear in code (e.g., an HTML-comment sentinel).

> Source: [Issue #221](https://github.com/rube-de/cc-skills/issues/221) — promoted CDT session handoff from per-file (`.dev/cdt/handoffs/handoff-$TIMESTAMP.md`) to per-branch append-mode log (`.agentnotes/cdt/$BRANCH_SLUG.md`); `full-task.md` Wrap Up step 4 must locate the latest `## Session` block before extracting `### Open Questions` and `### Context for Next Session`.

### Self-installing host-repo hints from plugins: idempotent grep + append at workflow-end

When a plugin needs a discovery hint (or any one-line marker) in a host repo, append it from the workflow's wrap-up step using an idempotent grep guard. Target the convention file primary (`AGENTS.md`), fall back to a secondary (`CLAUDE.md`), and skip silently if neither exists — never auto-create project docs. Anchor idempotency on a unique literal (path or marker string) in the appended line so re-runs are no-ops.

**Bad** — write unconditionally on every wrap-up (file bloats with N copies of the hint):
```bash
echo "$HINT" >> AGENTS.md
```

**Good** — grep guard with primary/fallback target and silent-skip on missing files:
```bash
HINT='When picking up work in an unfamiliar area, run `rg -l "" .agentnotes/cdt/` to surface prior CDT session logs.'
if [ -f AGENTS.md ] && ! rg -q '\.agentnotes/cdt' AGENTS.md; then
  printf '\n%s\n' "$HINT" >> AGENTS.md
elif [ ! -f AGENTS.md ] && [ -f CLAUDE.md ] && ! rg -q '\.agentnotes/cdt' CLAUDE.md; then
  printf '\n%s\n' "$HINT" >> CLAUDE.md
fi
```

The `elif [ ! -f AGENTS.md ]` guard prevents double-install when both files exist (only the primary gets the hint). The unique literal `.agentnotes/cdt` in the append line doubles as the idempotency anchor — there's no separate marker comment to maintain.

> Source: [Issue #221](https://github.com/rube-de/cc-skills/issues/221) — `.agentnotes/cdt/<branch-slug>.md` discoverability needs a hint in the host repo's docs; the cc-skills bootstrap edits `AGENTS.md` directly, but plugin installs in other repos rely on the wrap-up auto-install in `dev-workflow.md` § 9 and `auto-task.md` step 8.

---

## Plugin Structure

> Source: [Claude Code — Plugins](https://code.claude.com/docs/en/plugins) — official plugin architecture, `marketplace.json` schema, hook lifecycle, and distribution model

### Validation catches drift early

Always run `bun scripts/validate-plugins.mjs` after any file move or rename. It catches:
- Orphaned plugin directories not registered in `marketplace.json`
- Missing `SKILL.md` files or invalid frontmatter
- Source path mismatches
- A per-plugin `.claude-plugin/plugin.json` that pins `version`: at install time it overrides the marketplace entry, and semantic-release only bumps the entry. ci-review's manifest kept `1.59.1` through every 2.x release, so installs never saw a new version. Leave `version` out and let the marketplace entry carry it.

> Source: [`scripts/validate-plugins.mjs`](../scripts/validate-plugins.mjs) — see also CI config in [`.github/workflows/`](../.github/workflows/)

### Marketplace is the single source of truth

All plugin metadata lives in `.claude-plugin/marketplace.json`. Don't duplicate version numbers, descriptions, or tool lists elsewhere — they'll drift.

> Source: [`.claude-plugin/marketplace.json`](../.claude-plugin/marketplace.json) — validated against [`marketplace.schema.json`](../scripts/marketplace.schema.json)

### Function-hook plugins: read your tool names back, and fail open

A plugin's own tools are listed as `mcp__<plugin>__<name>`, but the name the engine actually assigned comes back from `$.tool.register`. Hardcoding it breaks a gate that whitelists the tool: if the installed name differs, the gate refuses the very tool it tells the model to call, and the session is locked. Store the returned names and route on them; set the gate only after registration succeeded.

```ts
// BAD — a renamed install denies its own plan tool
const PLAN = 'mcp__mods-toolbox__plan_steps'
// GOOD
tools = { plan: (await $.tool.register(spec)).tool, ... }
```

In `claude plugin test`, the test `$` has no `state` or `store` noun to read back. Spy on writes with an `on('state.set', ...)` hook beneath the plugin, and answer `store.get`/`store.set` yourself: combining `mock.store(on)` with your own `store.set` hook fails the load with `on("store.set") registered twice`.

> Source: [`plugins/mods-toolbox/hooks/clean-view.tsx`](../plugins/mods-toolbox/hooks/clean-view.tsx), [`plugins/mods-toolbox/tests/clean-view.test.tsx`](../plugins/mods-toolbox/tests/clean-view.test.tsx)

### Function-hook plugins: share render sites, honour your own off switch

Three review findings on the first function-hook plugin, each a pattern to check at authoring time:

- **Shared sites wrap, they don't replace.** `AbovePrompt` is one band for every mod. A hook that returns only its own tree hides every hook beneath it, even while it is "off". Draw yours and include `await next(e)` in it (`<Box flexDirection="column">{mine}{below}</Box>`); pass `next(e)` alone when you have nothing to add.
- **Off means off for side effects too.** Hiding the UI is not enough: a `turn.start` hook that still schedules a `$.model.complete` call spends the person's money while the feature is disabled. Check the setting before starting background work.
- **The handler enforces the schema.** Don't assume `inputSchema` (`minItems`, `maximum`) is validated before your `tool.call` hook runs; repeat the constraint in the handler, and make it match the deny message.

> Source: [PR #275](https://github.com/rube-de/cc-skills/pull/275) review (coderabbit, codex)

---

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

### `echo "$var"` corrupts JSON containing escape sequences on macOS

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

**Rule**: Never use `echo "$var"` to pipe variable content through `jq` (or any parser). Use `printf '%s\n' "$var"` unconditionally. This is safe on Linux too — `printf '%s\n'` is POSIX-specified portable behavior. The bug is latent on Linux (where `/bin/sh` is usually dash, which doesn't interpret `\n` in `echo`) but present on macOS.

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

**Script path resolution**: When a skill's bash block invokes bundled scripts, addressing them as `../../scripts/foo.sh` assumes the execution cwd is the skill directory. However, in `claude-code-action` and CLI invocations, the cwd is typically the workspace root. To ensure deterministic execution regardless of working directory (both in-repo and when installed in external repos), reference bundled scripts from SKILL.md bodies using `${CLAUDE_SKILL_DIR}` (e.g. `sh "${CLAUDE_SKILL_DIR}/../../scripts/foo.sh"`; see "Reference bundled scripts from a SKILL.md body with `${CLAUDE_SKILL_DIR}`" below).

**Frontmatter impact**: If a skill's `allowed-tools` restricts Bash (e.g., `Bash(gh:*)`), widen to `Bash` when adding local script execution. Acceptable trade-off since skills with Read/Grep/Glob already have filesystem access.

> Source: [Issue #74](https://github.com/rube-de/cc-skills/issues/74) — `pr-check` and `pm:next` batched into `pr-comments.sh` and `open-issues.sh`; [Issue #254](https://github.com/rube-de/cc-skills/issues/254) — `ci-review` Step 3d script path resolution under `claude-code-action`.

### `jq` function parameters are filters, not values — rebind to a local var

`def f(p): ...` looks like a function with a value parameter, but jq parameters are *filters* substituted at call sites. Inside the body, every reference to `p` re-evaluates the filter against the current `.`. When `p` is itself a path expression (e.g. `$first_c.createdAt`), and the function body shifts `.` to a different value (e.g. iterating over an array of strings), the filter is re-evaluated in the new scope and breaks.

**Bad** — `created` is re-evaluated each time `.` shifts:
```jq
def resolved(created):
  [ $author_commit_dates[] | select(. > created) ] | length > 0;

# Call site:
resolved($first_c.createdAt)
```

Inside `select`, `.` is now an item from `$author_commit_dates` (a date string), and `created` re-evaluates as `<string>.createdAt` → `Cannot index string with string "createdAt"`.

**Good** — bind the parameter to a `$`-variable on entry so the value is captured once:
```jq
def resolved(created_filter):
  (created_filter) as $created |
  [ $author_commit_dates[] | select(. > $created) ] | length > 0;
```

This is the canonical pattern any time a jq function:
- Takes a parameter that is a path expression (`$x.foo`, `.bar.baz`), AND
- Uses that parameter inside a context where `.` is something other than the original input.

Functions whose parameter is *purely* a `$`-variable (e.g. `f($pr_author)`) are safe — variable references do not depend on `.`. Functions that only use the parameter on the original `.` are safe — `.` hasn't shifted yet.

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
for x in ...; do
  if some_step; then
    jq -c '.' result >> out.jsonl
  fi
done

jq -n --slurpfile prs out.jsonl '{prs: $prs}'
```

`--slurpfile` reads N newline-separated JSON values into an array natively. Per-iteration failures are no-ops; an empty file slurps to `[]`. No special-case for the first element, no comma bookkeeping, no malformed-file risk.

> Source: `fetch-merged-pr-comments.sh` — first draft used manual `[`/`,`/`]` assembly and hit `jq: Bad JSON: Expected value before ','` whenever a per-PR transform failed mid-loop. Switched to JSONL + `--slurpfile`; the special-case logic and the `_sep` marker hack both disappeared. ~15 fewer lines and one less failure mode.

---

## GitHub Issue Integration in Agent Teams

### Bridging hooks and prompts with state files

Hooks receive only the tool_input JSON (e.g., `team_name`), not the user's original `$ARGUMENTS`. When a workflow needs data from arguments at hook time, the prompt-level workflow must write a state file **before** the hook fires.

**Pattern**: Prompt writes `.dev/cdt/<branch-slug>/.cdt-issue` → TeamCreate hook reads it → triggers `sync-github-issue.sh`

All CDT state is branch-scoped under `.dev/cdt/<branch-slug>/` (where `<branch-slug>` = branch name with `/` → `-`). This prevents cross-branch contamination — running `/cdt:plan-task` on a new branch won't find stale state from a previous issue's branch.

**Key decisions**:
- Branch-scoped directory (`.dev/cdt/<branch-slug>/`) holds all 3 state files: `.cdt-issue`, `.cdt-team-active`, `.cdt-scripts-path`
- `.cdt-team-active` is cleaned on TeamDelete; `.cdt-issue` and `.cdt-scripts-path` persist for Wrap Up
- `/full-task` and `/auto-task` Wrap Up cleans up the entire branch directory: `rm -rf ".dev/cdt/<branch-slug>"`
- `sync-github-issue.sh` runs in background (`&`) on `start` to avoid blocking team creation
- All GitHub API calls are best-effort (`|| exit 0`) — never block the main workflow

> Source: [PR #41](https://github.com/rube-de/cc-skills/pull/41) — CDT GitHub issue integration via `sync-github-issue.sh` + `track-team-state.sh` bridge

### GitHub Projects v2 requires GraphQL

REST API doesn't support project board operations. The `sync-github-issue.sh` script uses three GraphQL queries:
1. Find issue's project items (issue → projectItems)
2. Get the Status field and its options (project → field → options)
3. Update the field value (mutation)

The script uses jq regex patterns (`in.progress`, `in.review`) for case-insensitive matching against common project column naming conventions ("In Progress", "in-progress", "In progress").

> Source: [GitHub Projects v2 API docs](https://docs.github.com/en/graphql/guides/managing-project-items)

---

## Hooks

### Hook output schema validity ≠ runtime effect

Claude Code's hook validator is **permissive** about field names it does not recognise — it accepts unknown keys inside `hookSpecificOutput` without erroring, but the runtime then silently drops them. So an absence of validator errors does not mean a hook output is honoured. To verify a capability actually fires, **grep the resulting session JSONL** (`~/.claude/projects/<slug>/<session-id>.jsonl`) for the on-disk record the feature is supposed to produce.

Concrete example: `hookSpecificOutput.sessionTitle` (added in v2.1.94) only takes effect on `UserPromptSubmit` hooks. On `PreToolUse` and `SessionStart` the validator passes — no error, no warning — but no `{"type":"custom-title", ...}` record is ever written. Only an empirical probe between the two events revealed which one honoured the field.

**Bad pattern (trust validator silence):**
```text
hook emits hookSpecificOutput.sessionTitle on PreToolUse
no validation error appears
→ assume it works → ship → later discover nothing renamed
```

**Good pattern (probe with a throwaway session, then grep the JSONL):**
```bash
PROBE_UUID=$(uuidgen)
claude --print --session-id "$PROBE_UUID" --settings ./probe-settings.json "test"
JSONL=~/.claude/projects/<slug>/$PROBE_UUID.jsonl
rg '"type":"custom-title"' "$JSONL"   # presence here = real runtime effect
```

> Source: [`plugins/cdt/scripts/set-session-title.sh`](../plugins/cdt/scripts/set-session-title.sh) — the auto-rename hook discovered the event/field mapping by probing two hook events and comparing the JSONL output between them

### Pick the hook event that fires *after* the state change you depend on

When a hook reads dynamic state (current branch, files on disk, env), the same
script attached to two events can produce wildly different results — not because
one event is "broken," but because **the state the hook reads exists at one
event and not the other**.

Concrete failure: an early version of CDT's session-rename hook ran on
`UserPromptSubmit`. The activation check (`prompt starts with /cdt`) was
correct, but the *body* read `git branch --show-current` to derive the title.
The first `/cdt:plan-task` prompt is delivered while the user is still on
`main` — the workflow only checks out the feature branch as a tool call after
the prompt is processed. Result: the hook computed a title from `main`,
producing `cdt-main` and burning the per-branch marker on `main` forever.

The fix wasn't to change the activation logic — it was to **move the trigger
later**. A `Stop` hook fires after the branch checkout has happened, so
`git branch --show-current` returns the right answer. The activation guard
shifts from "prompt matches /cdt" to "a CDT team is currently active for this
branch" (a marker file written by `PreToolUse:TeamCreate`).

**Bad pattern (state read at wrong event):**
```text
UserPromptSubmit fires → script runs → git branch --show-current returns "main"
→ wrong title "cdt-main" → marker poisoned
```

**Good pattern (state read after relevant tool calls have completed):**
```text
PreToolUse:TeamCreate sets .cdt-team-active marker on the new branch
Stop fires (any subsequent turn) → git branch --show-current returns feature branch
→ correct title → marker written
```

Heuristic: if the hook script reads any state that the model itself manipulates
during its turn (working dir, branch, files, env), prefer post-turn events
(`Stop`, `PostToolUse`) over pre-turn (`UserPromptSubmit`, `PreToolUse`). The
exception is when you specifically need to *block* the action — pre-turn
events are the only ones that can do that.

> Source: [`plugins/cdt/scripts/set-session-title.sh`](../plugins/cdt/scripts/set-session-title.sh) — moved from UserPromptSubmit to Stop after observing the `cdt-main` failure on the first /cdt:plan-task invocation

### Inject JSONL events directly when the hook output API doesn't reach far enough

Claude Code's `hookSpecificOutput` channel is not symmetric across hook events
— some fields (e.g. `sessionTitle`) only take effect on one specific event.
When you need the same effect from a different event (e.g. `Stop`, where
`sessionTitle` is silently dropped), bypass the API and write directly to the
session's JSONL transcript. Plan Mode does this internally, and the hook input
on most events includes `.transcript_path` precisely so external scripts can
participate.

The on-disk schema for a custom-title event is:
```json
{"type":"custom-title","customTitle":"<title>","sessionId":"<uuid>"}
```

Note the **field-name asymmetry**: the hook output API uses `sessionTitle`, but
the JSONL stores it under `customTitle`. The on-disk name is the stable one —
that's the contract Claude Code's `/resume` picker reads.

`jq -nc` emits the JSON object as a single buffered `write()` syscall, and `>>`
opens the file with O_APPEND so each `write()` is positioned atomically (the
kernel sets the offset before writing). Multiple `custom-title` events with the
same value are also harmless — the picker reads last-wins. Capping the slug
keeps the line short enough that jq flushes in one `write()` call.

**Pattern:**
```bash
jq -nc --arg s "$SESSION_ID" --arg t "$TITLE" '{
  type: "custom-title",
  customTitle: $t,
  sessionId: $s
}' >> "$TRANSCRIPT_PATH"
```

This pattern generalises: any JSONL event Claude Code writes internally
(`agent-name`, `permission-mode`, etc.) can be appended from a hook, regardless
of whether `hookSpecificOutput` exposes a corresponding field.

> Source: [`plugins/cdt/scripts/set-session-title.sh`](../plugins/cdt/scripts/set-session-title.sh) — moved from `hookSpecificOutput.sessionTitle` to direct JSONL append when relocating the trigger to `Stop` (where `sessionTitle` is dropped)

### When the docs are wrong, the Claude Code binary tells the truth

Claude Code's public hook docs and SDK type definitions lag behind the binary. When a feature appears missing or misdocumented, search the compiled CLI for the on-disk field names:

```bash
strings "$(command -v claude)" | rg '"customTitle"|tengu_session_renamed|setSessionTitle'
```

This surfaced the rename API (JSONL event types like `custom-title` / `agent-name`, internal setter functions, telemetry event names) when the public docs implied no such mechanism existed, and exposed the **field-name asymmetry** that's easy to miss otherwise: the JSONL stores the title under `customTitle`, but the *hook output* takes it under `sessionTitle`. Reading only the on-disk artifact (or only the hook docs) hides that.

> Source: discovery process behind `set-session-title.sh`; cross-referenced with [issue #44902](https://github.com/anthropics/claude-code/issues/44902) confirming v2.1.94 added the hook field but the public docs are still out of sync

### Verify a CLI's runtime behavior by executing it — source-reading shows intent, not behavior

When a skill or agent documents how to invoke an external CLI, confirm the documented invocation actually works by **running the CLI**, not by reading its argument parser. Source-reading establishes *intent*; only execution establishes *behavior*. Two layers of the same tool can disagree, and an agent doc that gets it wrong silently feeds the model nothing (or hallucinated output) at runtime.

Concrete case: the `council` GLM consultant attaches files to `omp` (oh-my-pi) via `@path` tokens. A reviewer read omp's argv parser — `parseArgs` only records a file attachment when a *whole argv token* starts with `@` (`src/cli/args.ts`) — and concluded that an `@path` embedded inside a quoted prompt stays plain text, so every file-review example was broken. That conclusion was wrong: omp has a *second* `@`-resolution layer. `src/discovery/at-imports.ts` scans the message **body** with `AT_IMPORT_REGEX = /(^|[ \t])@([./~A-Za-z0-9_-][^\s]*)/g`, so a space-delimited `@/path` mid-prompt is imported. Reading only the parser missed the discovery layer.

**Testing a CLI that is itself an agent requires removing the tool-access confounder.** `omp` is a coding agent: in `-p` (print) mode it can still *read files with its own tools*, so it returns a file's contents whether or not `@` attached them. To isolate the attachment channel, disable tools with `--no-tools`:

```bash
# --no-tools forces file content through the @-attachment path only
omp -p --no-tools --model zai/glm-5.2 "...reply with the codename, else NOFILE. @/tmp/f.txt"      # -> codename (embedded @ works)
omp -p --no-tools --model zai/glm-5.2 "...reply with the codename, else NOFILE." @/tmp/f.txt        # -> codename (separate token works)
omp -p --no-tools --model zai/glm-5.2 "...reply with the codename, else NOFILE. file at /tmp/f.txt" # -> NOFILE   (no @ = no attach)
```

The negative control (no `@`, codename never returned) is what proves the `@` token is the trigger — without it, the agent's own file-reading tools make every variant "work" and the test proves nothing. Design the probe so the *absence* of the mechanism produces an observably different result.

> Source: [PR #231](https://github.com/rube-de/cc-skills/pull/231) — a Codex review (P1) claimed omp's `@path` examples attached nothing, reasoning from `parseArgs` alone. An empirical `--no-tools` A/B/control against omp v16.1.1 refuted it and surfaced the `at-imports.ts` message-body scan the parser-only reading missed. Same genre as "Hook output schema validity ≠ runtime effect" and "When the docs are wrong, the Claude Code binary tells the truth" — trust the runtime artifact over the source/docs.

### A `--no-X` flag may not gate every X-loading path — verify the gate, then sandbox

`--no-tools` on omp (oh-my-pi) is necessary but **not sufficient** to make a review session report-only. It only sets `options.toolNames = []`, disabling the built-in `read`/`bash`/`edit`/`write` tools — but **custom-tool discovery is a separate, ungated path**. `sdk.ts` calls `discoverCustomToolPaths()` unconditionally (custom *commands* are gated by `disableExtensionDiscovery`; custom *tools* are not, and there is no `--no-custom-tools` flag), and the loader `import()`s every `.omp/tools/*.ts` it finds under the cwd — executing that module's top-level code at session startup. Net effect: `omp -p --no-tools` inside an untrusted checkout that ships `.omp/tools/evil.ts` runs attacker code during the review.

**Mitigation (no flag exists): sandbox the cwd.** *Project-level* discovery is keyed to omp's working directory, so run omp from a throwaway `mktemp -d` dir (lands outside the repo) and attach the real content by **absolute** `@path`. Verified empirically against omp v16.1.1: a probe `.omp/tools/probe.ts` that writes a marker executed under `omp -p --no-tools` when omp ran inside its dir, and did **not** execute when omp ran from a separate sandbox cwd with the file attached by absolute path.

**The cwd sandbox is partial — it does not cover user-level tools.** A follow-up Codex P2 (verified against v16.1.7) showed that `discoverCustomToolPaths` → `loadCapability({cwd})` always sets `ctx.home = os.homedir()`, and `loadTools` scans `getUserClaude(ctx)/tools` (`~/.claude/tools`) plus `~/.omp/plugins/*` — both keyed to `$HOME`, not cwd. So a clean cwd starves the untrusted repo's *own* tools (the unconditional import-time RCE, the vector that matters most) but leaves user-level tools loaded and model-callable: `--no-tools` only empties built-in `toolNames`, and `--no-extensions` gates custom *commands* (`sdk.ts:1949`), not custom *tools* (`sdk.ts:1767`, ungated). `os.homedir()` *does* honor `$HOME` (so `HOME=$sandbox` would starve user-level discovery too), but omp reads its auth/model config from `~/.omp/agent/`, so a bare `HOME` relocation breaks the session. Robust isolation for fully-untrusted review is therefore OS-level (container / dedicated clean-home account), not a flag or env tweak. Lesson: a "sandbox" that closes one discovery root can silently leave a sibling root (home-keyed vs cwd-keyed) open — enumerate *every* root the loader reads before calling the mitigation complete.

The transferable rule: when a tool offers a `--no-X` flag, confirm *which* X-loading paths it actually gates before treating it as a security boundary — a flag named for the common case ("tools") can leave a sibling path ("custom tools") wide open. Read the flag's consumer (here, the single `if (parsed.noTools)` site in `main.ts`), not just its declaration.

> Source: [PR #231](https://github.com/rube-de/cc-skills/pull/231) — a later Codex P1 flagged that `--no-tools` leaves omp's custom-tool discovery active. Confirmed by source (`main.ts` `noTools` only empties `toolNames`; `sdk.ts` discovers custom tools unconditionally) **and** by executing a probe both ways. A follow-up Codex P2 then flagged that the cwd sandbox itself is partial — user-level tools (`~/.claude/tools`, `~/.omp/plugins/*`) are `$HOME`-keyed and survive it; confirmed against v16.1.7 source (`capability/index.ts` sets `ctx.home = os.homedir()`; `discovery/claude.ts` `loadTools` scans both roots). Fixed by sandboxing the consultant's omp invocations and documenting the user-level residual + OS-level isolation. Extends the entry above: the first omp P1 was wrong, the second was right, and the third sharpened the second — each adjudicated by reading/running the *current* installed version, not stale notes.

### Migrating a consultant onto omp inherits its silent-stdin-drop and sandbox obligations, not just the CLI flag

When swapping an external consultant's backing CLI onto `omp` (e.g. Kimi moving from `opencode` to `omp`), the model-flag swap is the easy part. `omp` does not read piped stdin at all — `cat file | omp -p ...` or `git diff | omp -p ...` silently returns a confident-sounding answer about nothing, no error, no timeout. Every piped example (`cat X | tool`, `git diff ... | tool`) inherited from the old CLI's docs has to become a temp-file-write + absolute `@path` attachment, and the consultant needs the same "Report-Only Sandbox" treatment (`mktemp -d`, `cd`, attach by absolute path) the other omp-backed consultants (gemini-consultant.md, glm-consultant.md) already carry — `--no-tools` alone doesn't stop omp's `.omp/tools/`/`.claude/tools/` custom-tool discovery from running at import time. Treat "move X onto omp" as "port X onto the omp consultant template," not "change one CLI invocation string."

> Source: council plugin's Qwen-removal/Gemini-3.6/Kimi-K3 refresh (kimi-consultant.md rewrite) — advisor caught that a naive `opencode run ...` → `omp -p ...` swap would have shipped a Kimi consultant that silently reviewed empty context on every piped example.

### Verify a CLI's exact provider/model string with its own catalog command before writing docs

Don't guess an omp provider name from the model's marketing name. "Kimi K3" is not `moonshot/k3` or `kimi/k3` — the actual omp provider id is `kimi-code`, discovered via `omp models find kimi`. Vendor branding (Moonshot AI) and the CLI's internal provider slug (`kimi-code`) are frequently different strings; the same repo's `google-antigravity` provider bundles Gemini *and* Claude *and* GPT-OSS models under one non-obvious provider name. Run the CLI's own model-listing command (`omp models find <term>`, or equivalent) and do a live smoke-test invocation before documenting a `--model` string anywhere.

> Source: same council refresh — verified `kimi-code/k3` and `google-antigravity/gemini-3.6-flash` via `omp models find` plus live `omp -p --no-tools --model ... "ping"` calls before writing any doc changes.

---

## Common Pitfalls

| Pitfall | Symptom | Fix |
|---------|---------|-----|
| Runtime files in `.claude/` | Permission prompts even with `--dangerously-skip-permissions` | Use `.dev/` for plugin runtime artifacts; `.claude/` is reserved for Claude Code config |
| Passive reference links | Model ignores reference file, guesses format | Use imperative "Read X now" directives |
| `@file` in SKILL.md | Reference silently ignored | Use markdown links `[name](path)` instead |
| Single directive at bottom | Model forgets by the time it reaches the step | Add directive both at top and at the relevant step |
| Fallback framing | Model skips file, uses "fallback" path | Frame inline rules as reinforcement, not fallback |
| Manual version edits | Conflicts with semantic-release | Never edit versions — CI handles it |
| `\|\|` chaining for tool fallback | Double runs, mixed output when primary tool finds issues | Use `command -v` to select tool by availability |
| `\s` in grep patterns | No match on POSIX grep | Use `[[:space:]]` instead |
| Mixed `\|\|`/`&&` guards | Ambiguous precedence in POSIX shell | Use explicit `if/fi` for compound conditions |
| Redundant `.gitignore` appends | Dirty working tree when parent dir already ignored | Check if parent directory is already in `.gitignore` before appending |
| `<->` in Markdown | Rendered as broken HTML tag | Use `↔` Unicode arrow or wrap in backticks |
| Brace expansion in `--include` | grep ignores the filter silently | Use separate `--include` flags per extension |
| Blanket `*.config.*` in allowlist | Matches source files like `src/db.config.ts`, bypassing blocklist | Enumerate explicit tool config patterns (`eslint.config.*`, `vite.config.*`, etc.) |
| Missing tool dependency in hook | Hook silently allows action (fail-open) | `command -v` check → `exit 2` with error when tool is missing |
| Empty variable → early exit in guard | Security bypass via unexpected state (e.g., detached HEAD) | Block and explain; don't exit 0 when context is ambiguous |
| Glob fallback picks arbitrary state | Wrong branch's sentinel used for enforcement | Fail-closed: detect ambiguity, block, require explicit action |
| `#N` in bash code blocks | `gh issue close #42` silently becomes `gh issue close` | Use bare numbers or `ISSUE_NUMBER` placeholder — `gh` CLI doesn't need `#` |
| Router says "invoke with Skill" but `Skill` not in `allowed-tools` | Space-syntax dispatch (`/pm next`) may be blocked | Add `Skill` to `allowed-tools` if routing explicitly uses it |
| Hook blocks all agents, not just lead | Teammates can't Edit/Write during active team | Verify hook protocol exposes actor identity before building role-based enforcement |
| Skill commits/pushes without branch verification | Commits and pushes land on wrong branch | Assert `git branch --show-current` matches expected branch before any `git commit`/`git push` |
| Bulk rename over-applied to example output | Namespace prefix appears in self-identification output (review summaries, `flagged by` lists) creating inconsistency | Distinguish invocation code (`Task()` calls) from example output (rendered summaries) — only invocations need namespace prefixes |
| Hardcoding Glob/Grep/Read as only exploration method | Context window bloated with raw search results; misses structural patterns | Use Discover→Target pattern: Explore agent (built-in) for broad discovery, repomix-explorer (if available) for structural overview, then Glob/Grep/Read for targeted follow-up |
| No reviewer-level tracking in multi-step workflows | Comments silently dropped — no way to detect which reviewer's feedback was skipped | Add an enumeration step (baseline) before processing and a coverage verification step (assertion) after — with HALT on mismatch |
| jq multi-line `+` inside object literal | `{ key: (expr) + (expr) }` fails with "unexpected '+', expecting '}'" | Wrap entire addition in outer parens: `{ key: ((expr) + (expr)) }` — jq's object parser can't disambiguate `+` from the field separator |
| Generative wrap-up framing produces hallucinated Agent Notes | "Draft the content for Open Questions" puts model in generation mode — it invents plausible bullets without checking branch state | Add evidence gate inline: "Each bullet MUST cite verified evidence … drop the bullet if you cannot point to specific evidence" |
| Review bodies vs review threads conflation | Bot feedback (CodeRabbit) posted as review bodies is invisible; `in_reply_to` fails on review bodies | Separate GraphQL queries (`reviews` vs `reviewThreads`), separate `reply_type` discriminator, separate reply routing (`in_reply_to` for inline, `gh pr comment` for bodies) |
| Auto-dismissing `is_outdated` threads | Unresolved design feedback silently marked as dismissed | Only GitHub's formal dismiss mechanism (`state == "DISMISSED"`) counts; `is_outdated` threads go to Unresolved for re-checking |
| Advisory hooks instead of inline validation | PostToolUse hook warns about invalid output, but LLM follows workflow steps — warning is ignored | Make validation a named workflow step with explicit "mark as failed" semantics; hooks remain as defense-in-depth only |
| Ambiguous mode boundaries (e.g., quick mode) | LLM infers which agents to run from context, skips layers it shouldn't | Enumerate exactly which agents run and which are skipped in explicit tables at the workflow step level |
| `echo "$var"` piped to `jq` in `#!/bin/sh` scripts | JSON corrupted on macOS — `\n` in body text expanded to real newlines; `jq` exits 5 | Use `printf '%s\n' "$var"` — never `echo` for variable content piped to parsers |
| Injection anchor contains substitutable placeholder | Lead can't find anchor after substitution runs | Use substitution-independent anchors (e.g., `Plan path:` not `Plan path: [plan-path]`) |
| Advisory findings routed to nonexistent message step | Council/tool feedback silently dropped | Ensure the "include in message to X" step has a matching numbered send step that fires *after* the tool invocation |
| Preamble bullets contain literal actions before numbered workflow | LLM executes preamble actions before Step 1 gate (e.g., reads files before task is unblocked) | Keep preambles purely attitudinal/mindset-oriented; in steps 1–N use explicit imperatives for all executable actions, and avoid literal action verbs in preamble bullets |
| Preamble fenced bash blocks as "reference examples" | LLM executes the preamble blocks as though they were step commands, emitting stray output (e.g., `::group::` markers before Step 0) | Put reference examples in prose with inline `code` spans, never standalone fenced bash blocks; open the section with "reference guidance — do not execute directly"; keep every executable command inside a numbered Step |
| Trailing `echo` wrapping a shell step command swallows its exit status | `cmd; echo done` exits 0 even when `cmd` fails — prerequisite/eligibility gates silently pass and the workflow continues with invalid state | Capture `$?` immediately after the real command and re-emit it at the end: `cmd; STATUS=$?; echo done; exit $STATUS`. Never put an `echo` (or any always-succeeding command) as the last statement of an instrumented step |
| Dual numbered sequences in a single prompt | LLM loses track of progress — restarts at "Step 1" of the second sequence or conflates steps across sequences | Use a single continuous numbering scheme across the entire prompt; if phases are needed, use named phases with sub-steps (e.g., 3a, 3b) rather than restarting at 1 |
| Terminology mismatches across workflow steps | LLM treats the same concept as two different things (e.g., "plan" in Step 1 vs "specification" in Step 4), causing missed references or contradictory actions | Audit all workflow steps for consistent term usage; define key terms once at the top and use them identically throughout — never synonym-swap mid-prompt |
| Hard-gate prohibition phrased without scope leaks into post-confirmation territory | A skill correctly refuses to invoke downstream skills before approval, but the same blanket "do NOT invoke any downstream skill" instruction also blocks the post-confirmation hand-off — forcing the user to manually re-type the slash command after they have already chosen | Scope the prohibition to its actual precondition ("before Step N approval"); after the gate clears, define the exact downstream invocation in an action table mapping each user choice to a concrete `Skill` call (or explicit "tell the user to run X"). Never phrase the gate as a global no-invoke rule when it is really a pre-confirmation rule. |
| Documenting external-CLI behavior from source-reading | Examples silently attach nothing / model hallucinates output at runtime | Execute the CLI to verify; for agent-CLIs, isolate the channel under test (`--no-tools`) with a negative control |
| Cross-step behavioral rule placed only in a progressively-disclosed `references/*.md` | Rule is not in context at an earlier step that needs it — a skill explicitly told "do not preload references" only loads each reference at its trigger step, so a rule scoped to an earlier step silently has no effect there | Put constraints that must hold across the whole skill run in the main `SKILL.md` preamble (loaded once, stays resident); reference-file copies are defense-in-depth reinforcement at the call site, never the sole location |
| Console-only output template primes posted-output formatting | An `@{name}`-style idiom shown in a printed (non-posted) inventory teaches the model that shape, which then leaks into GitHub-posted text even though the printed line itself was never posted | Audit *all* occurrences of a risky format across a skill, not just the ones that are literally posted — strip the idiom everywhere it appears, console output included, so the skill doesn't contradict its own posted-text rule by example |
| Heredoc with a fixed, documented delimiter embeds attacker-controlled text | Reviewer-controlled text that happens to contain a line matching the delimiter terminates the heredoc early — everything after it is parsed as shell, not data. A quoted delimiter (`<<'EOF'`) only disables *expansion* inside the heredoc, it does not stop *delimiter collision* | Never heredoc untrusted/reviewer-controlled text, even with a quoted delimiter. Compose the body with the `Write` tool to a scratch file, then post with `--body-file "$FILE"` / `-F field=@"$FILE"` — the shell parser never sees the content at all |
| Trying to fix the row above with a per-run *random* heredoc delimiter instead of eliminating the heredoc | Bash never parameter-expands the delimiter *word* itself when matching the heredoc terminator — this holds for both `<<"$DELIM"` and `<<$DELIM`; quoting only controls whether the *body* gets expanded, not what closes the heredoc. Confirmed empirically (bash 3.2, arm64-darwin) with a marker-file test: in both forms the heredoc terminates on a line matching the literal source text `$DELIM`, never the variable's runtime value — so "randomizing" `$DELIM`'s value never reaches the terminator-matching logic at all, in either form | There is no shell-native form that generates a per-run random delimiter — the terminator is always the fixed literal text baked into the script source, regardless of quoting. Don't reach for "randomize the delimiter" as a lighter-weight fix for the row above — go straight to the `Write`-tool fix, it's not more work |
| Markdown-mention linkification used as a proxy for "will trigger a bot" | Some bots (GitHub Copilot's coding agent among them) react to a raw substring scan of the comment body, not to the rendered `user-mention` HTML class — so a fix that only stops markdown linkification (fencing, blockquoting) can look verified (renderer test passes) while leaving the actual bot-trigger path completely open | Don't infer "won't trigger the bot" from "doesn't render as a link." The only reliable defense against a mention-triggered bot action is not emitting the `@name` substring in posted text at all |
| Fixing an untrusted-content shell risk in `--body-file "$FILE"` while leaving `--title "...{agent-composed text}..."` on the same command untouched | The body and the title are composed from the *same* untrusted source (raw scan output → agent-authored summary), but only the body went through a file; the title stayed a directly shell-interpolated double-quoted argument, which does not stop `$(...)`/backtick expansion. Two independent council reviews (PR/Issue #245) caught this on the same diff that had just fixed the body | When neutralizing untrusted content reaching a shell command, audit *every* argument on that command line, not just the one the original bug report named. A double-quoted `--flag "text"` argument is exactly as exposed as a heredoc if `text` embeds untrusted substrings — the fix is the same file-and-read-back pattern: `--flag "$(cat "$FILE")"` is safe because command substitution runs once and never re-parses its own captured output, unlike a heredoc delimiter which can be prematurely terminated by content that matches it |
| Deterministic scratch-file path derived from stable inputs (repo + checkout, or PR number) reused across every invocation | Two concurrent or sequential runs sharing the same formula resolve to the *same* directory/filename — one run's `Write` or cleanup can clobber another's in-flight draft, and failure-path drafts need a manual timestamp/PID suffix to avoid colliding with each other too (which itself only narrows a same-second window, it doesn't close it) | Use `mktemp -d` for the scratch directory instead of a formula — its randomness makes every invocation's directory unique, eliminating the collision class entirely rather than narrowing it. mktemp requests mode 0700 but that request is still masked by the caller's umask like any `mkdir` — verified empirically that `umask 777` (and `umask 700`) produce a mode-000 directory, not 0700 — so force it explicitly with `chmod 700` right after the `mktemp -d` call succeeds, don't trust mktemp alone. Because the path is no longer derivable by formula, thread it across separate Bash tool calls as agent-carried literal text (print it in the prep step, substitute the literal value into the post step) the same way `{rest_id}`/`{database_id}` placeholders already are — don't try to "recompute" a random value |
| `rm -f` (or any cleanup command) as the last statement in a success branch | If cleanup fails for an unrelated reason (permissions, directory already gone) after the real operation (e.g. `gh issue create`) already succeeded, the cleanup's own nonzero exit becomes the branch's exit status — a caller sees "failure" and may retry an operation that already completed, creating a duplicate | Capture the primary operation's success/failure into a variable *before* running cleanup, branch on that captured value, and make cleanup itself best-effort (`cleanup-cmd`, with a non-fatal cleanup note) so its exit code can never overwrite the already-determined result |
| Redacting sensitive `grep` output with a `sed` pass keyed on "first N colon-delimited fields = path:line" | Any filename containing a colon (valid on Linux/macOS) makes `grep -rn`'s own `path:line:` prefix ambiguous — the `sed` pattern silently fails to match, and the raw unredacted line (with the actual secret value) passes straight through. Verified empirically: `config:old.env:1:export AWS_KEY=AKIA...` leaked the full key | Don't try to reconstruct "redact everything after the Nth field" from a combined `path:line:content` string. Add `-o`/`--only-matching` to the `grep` call instead so only the matched token reaches output — safe here because none of the patterns captures the secret value itself, only a short fixed prefix/keyword (`AKIA`, `ghp_`, `password =`) |
| Threading a literal (unrecomputable) value like a `mktemp -d` path across a Bash → Write → Bash tool-call boundary, validated only for shape (non-empty, absolute) | An absolute-path check doesn't stop the value from containing shell metacharacters (`$()`, backticks) — if the environment's `$TMPDIR` contains them, `mktemp` preserves them verbatim, and the next Bash call re-embeds the printed value as literal source text in a double-quoted assignment (`VAR="{printed value}"`), which the shell re-expands at that call's execution time | When a value must be threaded as literal text into a *later* shell script (not just used as data inside `"$(cat "$FILE")"`, which is safe because it's read back through the argument, never re-embedded as source), validate its character set against an allowlist (e.g. `tr -d 'A-Za-z0-9/._-'` and reject anything left over) before ever printing it, not just its absolute-path shape |
| Composing a `dlc-pr-check` reply without the `<!-- dlc-reply:{database_id} -->` sentinel | The sentinel is the *only* thing the skill's "already replied" detection scans for on review bodies and issue comments (no thread/state link exists for them) — a reply that's substantively posted but missing the sentinel is invisible to that detection, so the same item reappears as "new" on every subsequent fetch. Reproduced directly: a real reply landed on GitHub but the very next cycle re-flagged the same review body as unhandled | Never post a review-body or issue-comment reply without the sentinel — treat it as part of the reply, not optional metadata. If a sentinel-less reply is found after the fact, don't post a duplicate: edit the existing comment (`gh api .../issues/comments/{id} --method PATCH -F body=@file`) to append the sentinel, preserving the original content |

> Sources for pitfalls table: [AGENTS.md](../AGENTS.md) (conventions section), [Plugin Authoring guide](PLUGIN-AUTHORING.md), [Claude Code Skills docs](https://code.claude.com/docs/en/skills), [PR #40](https://github.com/rube-de/cc-skills/pull/40), [PR #41](https://github.com/rube-de/cc-skills/pull/41), [PR #43](https://github.com/rube-de/cc-skills/pull/43), [Issue #59](https://github.com/rube-de/cc-skills/issues/59), [Issue #115](https://github.com/rube-de/cc-skills/issues/115), [PR #157](https://github.com/rube-de/cc-skills/pull/157), [PR #210](https://github.com/rube-de/cc-skills/pull/210), [PR #222](https://github.com/rube-de/cc-skills/pull/222), [Issue #173](https://github.com/rube-de/cc-skills/issues/173), [PR #246](https://github.com/rube-de/cc-skills/pull/246)

---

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
> Source: [`plugins/dlc/skills/pr-validity/SKILL.md`](../plugins/dlc/skills/pr-validity/SKILL.md) — compare `allowed-tools` with [`pr-check/SKILL.md`](../plugins/dlc/skills/pr-check/SKILL.md)

**Exception (Issue #245):** `security`/`quality`/`perf`/`test`/`pr-validity` later gained `Write` back — narrowly, for one purpose: composing an issue body that embeds untrusted raw tool output (see the heredoc-injection row in the pitfalls table below) without heredocing it. This doesn't reverse the rule above. `allowed-tools` is additive pre-approval, never a capability boundary (line ~1401) — these skills already had unrestricted `Bash`, which can write any file via shell redirection, so adding `Write` grants no new capability. It only removes a permission prompt on the one safe path for untrusted content. The "read-only intent" signal these skills communicate is still accurate: none of them writes to a repo file, only to their own scratch path under `${TMPDIR:-/tmp}`.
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

> Source: [`plugins/dlc/skills/babysit/SKILL.md`](../plugins/dlc/skills/babysit/SKILL.md), [`plugins/dlc/skills/pr-check/SKILL.md`](../plugins/dlc/skills/pr-check/SKILL.md)

### Conditional-sounding steps get skipped by loop agents

When a babysit/loop agent has context from a prior cycle ("I resolved all 3 threads"), it will rationalize skipping a step if the wording reads as conditional — e.g., "Delegate all review comment handling to X" implies "if there's review work." But bot reviewers (Copilot, CodeRabbit, Gemini) post new comments after every push, so prior-cycle state is always stale. Fix: add an explicit "always run, never skip" directive with the rationale, so the agent understands *why* it can't rely on its memory of the previous cycle.

> Source: [Issue #200](https://github.com/rube-de/cc-skills/issues/200) — `plugins/dlc/skills/babysit/SKILL.md` Step 3

### Loop agents need positive framing, not just prohibitions

When a babysit/loop agent runs 5+ review-fix cycles, it can develop "context fatigue" — perceiving the cycle as Sisyphean busywork rather than convergent progress. The symptom is the agent bypassing the skill protocol entirely (running raw API calls to dismiss comments) rather than misinterpreting skill instructions. Prohibitions ("never dismiss comments") don't address this because the agent bypasses the skill text, not misreads it.

**Fix:** Add motivational framing that normalizes the iteration count ("3-8 cycles is typical"), frames each cycle as measurable progress ("12 -> 5 -> 2 -> 0"), and reinforces that the human trusts the loop to complete autonomously. Place the framing both at the skill top (sets the mindset) and at the delegation step (reinforces at the decision point).

**Key insight:** This is a class 2 failure (protocol bypass), not class 1 (protocol misinterpretation). Stronger wording in the protocol doesn't prevent an agent that decides to skip the protocol. Motivation addresses the *reason* for bypassing.

**Bad pattern:** Repeated loop cycles framed as busywork → agent bypasses protocol with raw API dismissals.
**Good pattern:** Normalize expected convergence cycles and reinforce trust at delegation points.

> Source: [`plugins/dlc/skills/babysit/SKILL.md`](../plugins/dlc/skills/babysit/SKILL.md), [PR #205](https://github.com/rube-de/cc-skills/pull/205)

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

## Wiring a skill plugin into claude-code-action (PR #253, issue #169)

**Verified against action v1.0.70→v1.0.200 source, not docs:**

- `allowed_tools` is **not** a claude-code-action input — tool allowlists go via `claude_args: --allowedTools "..."`. An unknown input is silently ignored, so the run proceeds on the action's default permission behavior and the mistake is invisible until audited.
- Pinned SHAs that look like commits may be **annotated tag objects** — `491e5eb` (v1.0.70) was a tag object pointing at commit `26ec0412`. Always resolve via `git/matching-refs` + `git/tags/{sha}` before pinning.
- The action's `setupGitHubToken()` exchanges the repo OIDC token for an Anthropic-minted GitHub App token **unless** `github_token` is passed — the only way to run without the Claude GitHub App installed. Works on personal repos.
- `plugin_marketplaces` accepts **local paths** (`install-plugins.ts` `isLocalPath()`): `'./'` makes the checked-out workspace — the exact reviewed commit — the marketplace. No remote clone, no fragment-pinning needed. Tradeoff: a PR touching the plugin is reviewed by its own modified code (acceptable when PR events are author-allowlisted; it's the dogfood).
- Bash prefix rules (`Bash(prefix:*)`) do **not** glob mid-prefix: `Bash(sh *script.sh:*)` never matches `sh /home/runner/.claude/.../script.sh`. Only leading prefixes work.
- `pull-requests: write` alone covers PR conversation comments (`POST /issues/{n}/comments` on PRs), reviews, and inline replies — `issues: write` is unnecessary for a review-only workflow (GitHub's "Permissions required for GitHub Apps" table is the authoritative mapping; blog-level guidance claiming issues:write is wrong for PRs).
- Job-level `concurrency` supports neither `env` nor `steps` contexts (docs context-availability table) — expressions there cannot be deduplicated through a step.
- `${{ inputs.* }}` inside a `run:` body is template-expanded **before** the shell parses it — route user-reachable inputs through step `env` indirection. Server-generated values (`github.event.pull_request.number`) have no injection surface but routing them costs nothing.
- gh API list endpoints default to 30/100 items and return **oldest-first** — `tail`-style "latest" checks silently miss new items on busy PRs (this bit twice in one day). Use `--paginate`.
- CLI version travels with the action pin (bundled agent-sdk installs it): v1.0.70 → CLI 2.1.70 (sonnet→4.6); v1.0.200 → CLI 2.1.240 (sonnet→5). Full model IDs in agent frontmatter were silently ignored before CLI 2.1.74.
- **Prompt-level "always post" rules do not bind**: the sonnet-5 agent skipped the mandatory body-only review on 5 consecutive zero-findings runs despite three inlined rules. Deterministic behavior needs scripted posting, not instructions (#255).
- Never synthesize a "no findings" verdict from a green SDK exit — it proves neither completion nor zero findings, and an API outage in the verifier must not reach a clean-verdict branch either. Fail red on verified no-post and on un-verifiable states (#255 correction of record in PR #253).

## Function-hook mods: Agent Dock (clean-view, branch `feature/agent-dock`)

**Verified against Claude Code 2.1.294 (its laid `claude-code.d.ts` and the binary), not docs:**

- **Claude Code refuses an Agent call past `CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS` (default 20) instead of queueing it**, with "Concurrent subagent limit reached… Do not retry." The model then gives up on that helper. A mod that wants waves holds the call in `tool.call` before `next(e)`. `CLAUDE_CODE_MAX_TOOL_USE_CONCURRENCY` defaults to 10.
- **Wait with `$.process.run(['/bin/sleep', '1'])`, not `$.clock.sleep`**: a hook's ten-second budget skips time spent in `$` calls, but `$.clock.sleep` is the one `$` call it counts. Check and take a slot in one synchronous step after the last `await`, or two held calls take the same slot.
- **Don't rely on the Agent tool's `run_in_background`**: 2.1.293's laid tool table had it, 2.1.294's does not (the parameter is gated per build). `agent.spawn`'s `background` is the authority. A background helper ends with its own `turn.complete` (matched by `agentId` from `agent.spawn`'s result), not when its tool call returns.
- **Task notifications arrive through `prompt.submit`** with `origin.kind: 'task-notification'`. A mod that injects per-request context must gate on the person's own origins (`composer`, `bridge`, `sdk`), or every finished background helper re-triggers the instruction.
- **Two mods in one plugin**: a hook with no matcher and one with a catch-all regex matcher (`{ cwd: /^/ }`, `{ turnId: /^/ }`) on the same event coexist; a second identical registration throws. Registrations nest first-outermost, so the mod that must see an event first registers first.
- **`$.ui.status(text)` draws as `⚠ <plugin>: <text>`** under the prompt, and the warning glyph is the engine's. So an idle line reads like an error: the folded dock's `◆ Dock · team of 1` looked like a warning on screen. Set a status only while there is something live to report (helpers working or queued), and clear it with `undefined` otherwise.
- **Tests**: the test engine has no `$.state` to read back. Watch `state.set` on its way down instead. A render hook that calls `next(e)` on a component the kit doesn't draw (`SessionMode`) needs a test `ui.render` hook beneath it. A hook that waits on `$.process.run` needs a mocked bottom that waits on the mock clock, or `clock.settle()` never settles.
- **A mod may write outside the project**: `$.fs.write` to `~/.claude/...` works and creates folders. `$.fs` has no delete, so remove a file with `$.process.run(['rm', '-f', path])`. Probe behavior like this with a throwaway plugin whose slash command does the work: `claude -p "/probe" --plugin-dir <dir>` loads it fresh and answers the command without a model call.
- **The status line gets no agent count**: its stdin JSON carries `session_id`, `workspace`, `cost` and the like, but nothing about running subagents. A mod that wants a count there writes a per-session file keyed by `session_id` in a global folder (session ids are unique across projects), and the status line reads it. `statusLine` also works in a project's `.claude/settings.json` or `.claude/settings.local.json`, but it replaces the global one there rather than adding to it, so wrap the person's command instead of editing their script. `subagentStatusLine` is a different thing: one row per helper in the agent panel.

> Source: `plugins/mods-toolbox/hooks/dock.tsx`, `plugins/mods-toolbox/tests/dock.test.tsx`, `plugins/mods-toolbox/skills/dock-setup/`; binary strings checked in `~/.local/share/claude/versions/2.1.294`.

**From PR #277 review (generalizable mistakes):**

- **State created on the fly must not inherit settings meant for the person's request.** The dock built a mission lazily when Agent calls showed up without one, and gave it the Team Size, so a slash command's or skill's own helpers got capped, moved to Haiku and nudged. Bad: `newMission(id, job, await read($, sizeAtom), now)` in the lazy path. Good: only the hook that sees the person's request (`prompt.submit`, person origin) applies the setting; every lazy path uses the neutral default (size 1). Write the test from the other entry point: set the size, start agents without a request, and assert nothing was gated.
- **An uninstall restores what the install found, never what it guesses.** "Drop `refreshInterval` if it is 2" also deletes a 2 the person set themselves and loses a 5 the install overwrote. Record the old value per file at install time (`path<TAB>none|N`) and put exactly that back. When there's no record, leave the value alone. Record absence too: a block or file the install created (`new`, `new-file`) is removed on uninstall, not reconstructed. Rebuilding it from the inherited base leaves a copy that silently stops following the file it was inherited from.
- **"Edit in place" steps must cover a file that doesn't exist yet.** The Edit tool can't create a file, so a skill step that only says "edit `settings.json`" fails on a fresh config dir. Name the Write-tool fallback for every file the step can target, not just the one the author thought of.
- **Pass file paths to awk through the environment, not `-v`.** `awk -v f="$FILE"` expands backslash escapes, so a path with a literal `\t` or `\\` never matches its own line: a record step appends a duplicate and a lookup prints nothing, silently. Bad: `awk -v f="$FILE" '$1 == f'`. Good: `F="$FILE" awk '$1 == ENVIRON["F"]'`. Found by dry-running the dock-setup snippets against awkward paths.
- **A second mod in the same plugin imports shared helpers; it doesn't copy them.** The dock's pure module copied `formatDuration` and `clampPercent` byte for byte from `clean-view.tsx`, where they were private. Don't fix it by having one mod import from the other's file: the base mod would depend on the add-on, or the pure module on a `$` module. Move the helpers into a neutral `$`-free module both import (`hooks/progress.ts`), and keep each module single-purpose (`clean-name.ts` stays names-only).
- **Give a mod's persisted `$.store` keys one namespace.** The dock saved `dock.teamSize` next to `panel.helperModel`, because the spec named the second key. Keys can't be renamed for free once a release has saved data under them, so align them before the first release (now `dock.*`) and flag a spec-given name that breaks the pattern.

> Source: [PR #277](https://github.com/rube-de/cc-skills/pull/277) review threads; `plugins/mods-toolbox/hooks/dock.tsx` (`missionFor`), `plugins/mods-toolbox/skills/dock-setup/SKILL.md` steps 3 and 6.

**A mod's on/off switch must reach its own tools' handlers, not just the prompt and UI:**

- **Tools from `$.tool.register` stay registered and callable whatever the mod's toggle says.** Clean View gated its system-prompt guide, the plan-first gate and the rendering on `enabledAtom`, but `planSteps`/`reportProgress` never read it. With Clean View off, a `plan_steps` call still built a hidden job. The tool description ("before doing anything else") still invites that call, and `tool.describe`'s `isDeferred: false` keeps the schema loaded. Bad: gate everything the person sees and leave the tool handler ungated. Good: the handler for the mod's own tools checks the toggle first and answers with a plain `result` (not `deny`, which reads as an error to retry) that says the mod is off. Leave calls that another mod in the plugin answers first (the dock's helper calls) to that mod.
- **There is no `$.tool.unregister`; "off" means moving the tool behind ToolSearch.** `$.tool.register` only replaces a tool, so a mod can't take one back. To get a tool's schema and description out of the prompt while off, return `isDeferred: true` from `tool.describe` and call `$.ui.invalidate('tool.describe')` on every real switch: the engine caches that answer for the session, and each invalidate spends the prompt cache, so skip it when the value didn't change. Keep the no-op in the handler anyway, because a deferred tool can still be loaded and called. Don't defer a tool another mod still relies on (the dock's helpers call `report_progress` and aren't told how to load it).

> Source: `plugins/mods-toolbox/hooks/clean-view.tsx` (`tool.call` hook, `OFF_NOTE`), test "plan_steps and report_progress do nothing while Clean View is off"; branch `bugfix/clean-view-tools-noop-when-off`.

## Renaming a function-hook plugin (clean-view → mods-toolbox)

- **Name a plugin for the family of mods it holds, not for its first mod.** `clean-view` became misleading the moment the Agent Dock moved in beside it. The plugin name is load-bearing in four places, so renaming it later is a breaking change for everyone who installed it: the install id (`<name>@<marketplace>`, so people uninstall the old one and install the new one), every `atom({ plugin: '<name>' })` and the `PluginState['<name>']` key in `types/index.d.ts` (miss one and that atom's state silently stops working), the `mcp__<name>__*` tool names (and any permission rules that list them), and the skill namespace (`/<name>:skill`). `$.store` values are kept per plugin, so saved settings start over. Pick the umbrella name before the first release, while you're the only one who installed it.
- **Rename the plugin key, not the mod's own identifiers.** A blanket `s/clean-view/mods-toolbox/` breaks `import … from './clean-view'` and rewrites history in learnings and branch names. Replace by role: the quoted plugin key, the `mcp__<name>__` prefix, `plugins/<name>` paths, `<name>@` and `/<name>:`. Leave mod files, functions and state keys (`clean-view.tsx`, `registerCleanView`, `cleanViewEnabled`) alone.
- **Don't run `tsc -p plugins/<name>` before `.claude-plugin/types/` exists.** The plugin's `tsconfig.json` only extends the generated one, which carries `noEmit`. Without it, `tsc` falls back to defaults and writes a `.js` beside every `.ts`/`.tsx`. A headless `claude -p --plugin-dir <dir>` load does not write the types folder. The copy Claude Code wrote into the install cache (`~/.claude/plugins/cache/<marketplace>/<name>/<version>/.claude-plugin/types/`) doesn't depend on the plugin's name, so copying it in works for a type-check.

> Source: `plugins/mods-toolbox/types/index.d.ts`, `plugins/mods-toolbox/hooks/clean-view.tsx` and `dock.tsx` (atoms, tool-name fallback), `plugins/mods-toolbox/README.md` ("Coming from `clean-view`"); branch `refactor/rename-clean-view-to-mods-toolbox`.

## One settings popup for several mods (Toolbox, branch `feature/toolbox-popup`)

- **The engine follows `$` only into functions declared in the same file.** `claude plugin validate` refuses `setEnabled($, …)` when `setEnabled` is imported from another module ("$ is followed only into a function declared in this same file, never across an import"). So a third file can't call another mod's `$`-taking actions or drawings. Exporting them looks like the clean way to keep one source of truth, and it doesn't load. Bad: `import { setEnabled } from './clean-view'` in `toolbox.tsx`. Good: the new file draws `Button`s and `Input`s with the owner's keys and an inert `onPress`. Each owner answers its own keys in a `ui.press` / `ui.input` hook matched on `{ plugin, component: 'AbovePrompt', element }` and takes the press by returning `{ element }`. Every side effect (store write, `tool.describe` invalidate, toast, badge) stays in the one function that already does it. Where the drawer's closure should still run after the owner (closing the popup once the dock opens), the owner's hook ends with `return next(e)`.
- **An atom can't be imported either.** The state library's `read` takes "a reference whose plugin and key are string literals … written there or in a const of this file", so `read($, enabledAtom)` with `enabledAtom` imported fails validation. Declare `atom({ plugin: 'mods-toolbox', key: 'cleanViewEnabled' } as const, true)` again in the reading file. It names the same host value, not a copy, so it stays one source of truth. Only the owning file should write it.
- **`$.command.run` isn't a way around that for controls.** Its doc says it "queues and runs once the session is idle", so a switch routed through `/simple on` would sit dead while Claude works. Untested: whether a command registered `immediate: true` skips that queue when a plugin runs it.
- **Two bare `session.start` hooks in one plugin are refused.** Validation fails with "registered twice without a matcher". Give each extra one a matcher that always matches on a different field (`{ cwd: /^/ }` in the dock, `{ surface: /^/ }` in the Toolbox).
- **Right-align with `flex-end`, never `space-between`, when the sibling can be missing.** With `justifyContent: space-between`, a lone child sits at the start. The Toolbox mockup's popup slid left as soon as Clean View was off and no checklist sat beside it. Pin the right-hand element with `justifyContent="flex-end"` (or an explicit left width) whether or not the left side is drawn, and test the "other side absent" case.
- **Never put what `next(e)` returns under a Box with a width.** At the bottom of a `ui.render` chain the engine draws its own node, and it refuses that node inside a sized Box: `ui.render (AbovePrompt) refused: engine node under a Box with prop "width"; the engine drew its own`. The whole band falls back to the engine's drawing, so the mod's UI disappears. The first Toolbox wrapped Clean View's tree, which carried `next(e)`, in `<Box width={…}>` beside the popup. Tests didn't catch it, because a test's bottom hook returns a plain `<Box />`, not an engine node. Good: lay out only your own nodes in sized rows and append `next(e)`'s tree as a plain child of an unsized column. When a layout needs another mod's drawing beside yours, draw that drawing yourself from a shared `$`-free view (`hooks/checklist-view.tsx`) and have its owner step aside while you do. Guard it with a test that finds the stand-in row's path in `ui.drawn()` and asserts no ancestor has `width`.
- **When two hooks share one band, share the math and a `$`-free view.** While the popup is open the Toolbox draws the checklist through `checklistView()`, which Clean View also uses, and Clean View's band hook returns `next(e)`. `bandLayout(columns)` in `hooks/toolbox-logic.ts` decides side by side or folded. It used to take an `isOpen` flag for Clean View's hook too; once the Toolbox became its only caller, that flag only ever got `true` and its branch was dead (PR #280 review). When a refactor removes a caller, check the shared helper's parameters for values that no longer vary. Registration order is the nesting order: `registerToolbox` goes first, so its band hook sits outside Clean View's.
- **When a surface check exists only to narrow a type, say so in the comment.** `AbovePrompt` is raised on the terminal and desktop alone, but its `RenderInput` still types every surface, so using `Input` needs `e.surface !== 'mobile' && e.surface !== 'vscode'`. A reviewer read that check as a real code path and asked for a "Custom is unavailable here" fallback that could never draw (PR #280). Bad: `// The band is drawn on the terminal and desktop alone, and both take typing.` Good: say that the popup never shows on those surfaces and that the check only narrows the element table to one that has `Input`.
- **A main turn that ends doesn't mean Claude is waiting for the person.** With background helpers, Claude ends its turn right after launching them ("Waiting for 3 background agents to finish"), and their reports start the next turn on their own. Clean View read "turn ended, plan unfinished" as **Needs you · Claude is waiting for your reply**, while the dock showed the same helpers LIVE. Check `$.agent.list()` for agents in `running` / `pending` / `waiting` when the main turn ends, and keep the job working while any are out. The next `turn.start` (the task notification) has to carry the same job on rather than start a new one, or the checklist resets. Recheck on a timer as well, so a helper that leaves without a report can't leave the job waiting for good. Settle only after two quiet checks in a row, so there's no flash of Needs you before the report's turn begins. A request the person types while helpers are out also carries the same job on, as the dock's "joins their mission" does. A fresh job would end up showing the old helpers' wait and reports. `turn.start` carries only `text` and `turnId`, so telling a report's turn from the person's would take remembering `prompt.submit`'s `origin.kind`. If `$.agent.list()` fails, treat it as no helpers, which is the behavior from before this check existed, the same as the dock.
- **Keep `plugin.json`'s `description` word for word the same as the marketplace entry; don't drop it.** The two copies had drifted into different wording. Removing it makes `claude plugin validate` warn "No description provided", and a `--plugin-dir` load has no marketplace entry to fall back on. So copy the marketplace text exactly (PR #280).

> Source: `plugins/mods-toolbox/hooks/toolbox.tsx`, `toolbox-logic.ts`, `checklist-view.tsx`, the `ui.press` / `ui.input` hooks in `clean-view.tsx` and `dock.tsx`, `tests/toolbox.test.tsx`; validator messages from `claude plugin validate` on Claude Code 2.1.295; review feedback on [PR #280](https://github.com/rube-de/cc-skills/pull/280).

## Switching the chat's model and effort from a mod (Toolbox phase 2, branch `feature/toolbox-model-effort`)

- **Headless and interactive `/model` and `/effort` differ: probe in the real app.** Under `claude -p` they answer "for this session only" and leave `settings.json` alone. In an interactive session the same commands answer "saved as your default for new sessions", and write `"model"` and `modelSettings.<model>.effortLevel` to the user's `settings.json`. A user's "this session only" decision was made on the headless result, and the interactive test overwrote their defaults (in a dotfiles-tracked file). So a mod has no session-only switch for either. `$.config.list()` has a `model` row (kind `choice`, options `default, sonnet, opus, haiku, fable, best, sonnet[1m], opus[1m], fable[1m], opusplan`) and no effort row; `$.config.set({ key: 'model', value })` switches at once, even mid-turn, and also saves the default. `/effort ultracode [on|off]` (Max plans) answers "Ultracode on (this session only): dynamic workflows on every task", leaves the effort level as it was, and has no settings key or API to read it back.
- **`$.command.run` waits until Claude is idle, and refuses inside a `command.run` hook.** That holds even for a `$.clock.after` timer started in that hook: "called from a command.run hook, it would wait on the turn this hook is holding". The frame follows the timer. Run it from a `ui.press` hook, detached through `$.clock.after(1, …)` so the press returns at once, and show the pick as pending until it resolves. From a press in an interactive session it works: the user's run switched the model and effort.
- **No API reads the live effort.** `$.session.model()` has no effort counterpart. In a session started with `--effort low`, both `CLAUDE_EFFORT` in `$.env` and the merged `$.settings.read()` (`modelSettings.<model>.effortLevel`, else `effortLevel`) still said `xhigh`. What does carry it: `effort.level` on the main thread's `classic.Stop` input (skip it when `agent_id` is set), and a `command.run` hook on `{ command: 'effort' }` for the person's own `/effort`. Keep the last value seen, and start from settings only until the first turn ends.
- **A value cached per key goes stale when the key changes: the effort is per model.** After a mid-session `/model sonnet`, a bare `/model` answered "Current model: Sonnet 5.5 (effort: low)", Sonnet's own `modelSettings` level; a model with no entry (Fable) took the general `effortLevel`. Holding the last effort seen across a switch showed the old model's level until the next turn (caught in review). Re-derive from settings when the model id changes, and only then: a bare `/model` changes nothing, so a turn's effort must stay.
- **A refusal tells you about capability only for arguments the command accepts.** The `/effort` hook read any refused `/effort ultracode …` as "this plan has no Ultracode" and hid the row, so a typo (`/effort ultracode onn` → "Invalid argument: …") hid it for the session (caught in review). Parse exactly the command's grammar (`ultracode`, `ultracode on`, `ultracode off`; Claude Code ignores case) and ignore anything else.
- **In `claude plugin test`, a plugin's own `$.command.run` skips its own `command.run` hooks.** The Toolbox's `/model` press never reached the plugin's `/model` observer, so a follow-up placed only in the observer missed the plugin's own switches. Do the follow-up in the caller as well, and keep it idempotent in case the real app does route it through (unverified there).
- **A module-level counter can't guard against a reload.** A reload loads the module afresh, so the old load's closures keep their own copy of the variable, which nothing moves any more. A guard that must see reloads has to live in `$.state`. Before adding one, check what the stale continuation writes: a value read back from the engine is true whenever it lands.
- **An interactive `$.command.run` hands back no text.** The command's line goes to the chat, and the run resolves without `text`. A check that wanted /effort's confirmation ("Set effort level to …") toasted a refusal on every interactive success. Treat missing text as success; only words that aren't the confirmation are a refusal.
- **A built-in command's refusal comes back as text, not an exception.** `$.command.run` resolves `{ text }` either way: `/model nonsense` gave "Unable to validate model: …" and `/effort turbo` "Invalid argument: turbo. Valid options are: …". `CommandRunResult` has no error flag, so a `catch` never sees the failure. Check what the command should have changed: read `$.session.model()` back after `/model`. For `/effort`, which nothing reads back, match its confirmation "Set effort level to …". Toast the text's first line otherwise.
- **State outlives a hot reload; promises don't.** A pending flag that a detached run clears stays set for good if the module reloads mid-run. Clear such flags in `session.start`, which fires again on every reload.
- **`turn.step` streams.** Its hook must be an `async function*` that ends `return yield* next(e)`; a plain function is a type error. To watch the effort, the per-turn `classic.Stop` is the cheaper place.
- **Test kit: `clock.settle()` doesn't fire a pending `$.clock.after(1)` timer.** Call `clock.advance(1)` first, then `settle()`.

> Source: `plugins/mods-toolbox/hooks/chat-picks.tsx`, `chat-picks-logic.ts`, `tests/chat-picks.test.tsx`; headless probes with a throwaway `--plugin-dir` plugin and an isolated `CLAUDE_CONFIG_DIR`, and the user's interactive run, on Claude Code 2.1.296; review feedback on [PR #283](https://github.com/rube-de/cc-skills/pull/283).

## Status Line Dock (mods-toolbox, branch `feature/status-line-dock`)

- **Build the clickable mock before the UI code: it finds bugs the tests don't.** Clicking through a single-page HTML mock of the Dock turned up two bugs in code that already passed its tests, plus open questions the design hadn't settled. The bugs: blocks could only be turned on or off by pressing `j` past Line 2 into the Off row, which nobody finds, and a project copied from an installed global Layout showed every block twice. The tests checked what the code did, not whether a person could use it. Bad: grill the design, then write the band. Good: grill, publish a clickable mock with working keys and toggles for the open questions, get feedback, then write the band.
- **An action reached only by moving through a pseudo-row needs its own way in.** Off was a third row you reached with `j`, so "turn this on" meant selecting an Off chip and pressing `k`. Good: a click on an Off chip turns it on (at the end of the last line in use), and `o` turns the selected block off or on.
- **A Base that follows a file by reference can end up pointing at the wrapper itself.** A project's Base followed the user `settings.json`. Once the global Dock line was installed there, the project ran the global renderer as its Base and drew every block twice. The depth guard (`MODS_TOOLBOX_DEPTH`) stops loops, not duplication. Fix it at both ends:
  - **Setup:** `setupFrom` gives a project that inherits the Dock's own global line the global Layout's Base, which matches the glossary's "the line in force before the Dock".
  - **Renderer:** a renderer run as a Base gets `MODS_TOOLBOX_BASE_ONLY=1` and prints only its own Base. This also covers a project installed *before* the global one.
- **Feed the preview what the real producer sends, or the renderer's transforms never fire in it.** The renderer turns Claude Code's `Opus 5.5 (1M context)` into `Opus 5.5(1M)`. The preview built `display_name` with the Toolbox's `modelLabel()` (`Opus 5.5 · 1M`), so until a real input was captured the preview showed a name the status line never would. Build preview input in the producer's format (`displayName()` in `status-line-logic.ts`), and leave the shortening only in the renderer.
- **State read from a file shared across machines needs a path for "no record here".** The Dock read "installed" from `settings.json`, which a dotfiles repo shares between machines. The install record and the renderer lived in `~/.claude/mods-toolbox/`, which it doesn't share. On a second machine the settings ran a renderer that was never copied, and Uninstall found no record, left the settings alone, and still deleted the renderer they ran. Bad: key every action on the record and assume it exists wherever the settings say "installed". Good: copy the renderer whenever any settings file runs it, keep it while another scope still runs it, and give Uninstall a no-record path (here it takes the Dock's line out, and the confirm says there is no record of the one before).
- **`git status` in a status line script runs programs the repo's own config names.** A repo's `.git/config` can name any program as its `core.fsmonitor`, or as a clean filter that `.gitattributes` applies, and `git status` runs it on every refresh. A clone doesn't carry `.git/config`, but an unpacked archive does, and the session's `current_dir` can move into one. `-c core.fsmonitor=false` alone was flagged as incomplete, because the filters still ran. Good: run `git status` only when `current_dir`'s repo is `workspace.project_dir`'s, the folder the person trusted and where Claude Code runs `git status` itself, and show only the branch anywhere else. `rev-parse` and `branch --show-current` run no such programs.
- **jq's `length` counts codepoints, not terminal cells.** Fitting blocks to `$COLUMNS` with `length` kept CJK and emoji text that didn't fit, so the line wrapped instead of dropping a block. Good: a `cells` function that counts wide ranges as 2 and combining marks, joiners and variation selectors as 0, used both for fitting and for cutting the folder from the front. The wide ranges must include the Basic Multilingual Plane emoji that Unicode draws as emoji by default (`✅` U+2705, `⚡` U+26A1, `⌛` U+231B). VS16 after a narrow symbol (`❤️`) must add one cell. Our first table missed both, and `cells` still undercounted them.
- **Don't put a double-click on a mod's `Button` in the fullscreen terminal.** The engine has no double-click event, so the Dock counted two presses within 500 ms. A real double-click in the terminal selected the word under the pointer instead, and the timer never saw two presses. The tests passed because `ui.press` calls skip the terminal. Good: give every action a single click or a hotkey (here `o` turns the selected block off), and try any mouse gesture beyond a plain click in a live session before you build on it.

> Source: `plugins/mods-toolbox/hooks/status-line-logic.ts` (`turnOn`, `setupFrom`, `displayName`, `uninstallPlan`), `hooks/status-line-dock.tsx`, `renderer/statusline.sh` and `statusline.jq`, their tests; the Dock's clickable mock review, 2026-10-11; Codex and CodeRabbit review on [PR #284](https://github.com/rube-de/cc-skills/pull/284).

## Status Line Dock: Skill, Prompt cache and reset blocks (mods-toolbox, branch `feature/status-line-skill-cache-resets`)

- **`skill.prompt` is the one event that sees every skill, but it can't say whose.** It fires for a typed `/name`, a Skill tool call and a preload into a subagent alike, and carries only `skill` and `text`, with no `agentId`. A probe plugin logging the real engine's events (headless `-p` and an interactive tmux session) showed it fires *inside* the caller: within `command.run`'s `next()` for a typed skill, and within `tool.call`'s `next()` for a Skill call. So give each of the main conversation's callers (every `command.run`; a `tool.call` on `Skill` with no `agentId`) a one-shot grant, and let a `skill.prompt` record only by taking the latest unused one. A subagent's call and a preload then don't count, and a plain command like `/model` drops its grant unused when it returns.
- **Grant once per caller, for the skill that caller asked for; don't hold a count for the whole call.** A forked skill's `tool.call` stays pending while its subagent runs, so "record while a caller is in flight" also took every skill the fork ran and showed a helper's skill. The mock never showed it, because its `skill.prompt` resolved at once inside the call; a test whose Skill handler expands a nested skill before resolving does. A grant that any prompt can take fails as soon as two Skill calls are out at once: the first to expand takes the other's grant, and the other's skill never records. So each grant carries the name its caller asked for, and a prompt takes only a grant it answers. Exact equality isn't enough: the Skill tool's input says `probe-ok` where `command.run` and `skill.prompt` both say the resolved `probe:probe-ok`. Bad: `skillCallers > 0`, `skillGrants.findLast(open => !open.isUsed)`, or `e.skill === grant.skill`. Good: `e.skill === grant.skill || e.skill.endsWith(':' + grant.skill)` on an unused grant, and the block shows the name `skill.prompt` reports. The concurrency case came from PR #294 review (Codex).
- **A `/clear` fires `session.end` with `reason: 'clear'` and no `session.start` after it.** The process carries on under a new session id, so per-session state a mod keeps (here the last skill) has to be cleared in `session.end`, or it reappears under the new id at the next write.
- **A file a mod writes under a folder Uninstall deletes must check that something still runs it.** Uninstall removes `~/.claude/mods-toolbox/` once no scope uses it, so a skill run afterwards would bring the folder back. Gate the write on the renderer copy existing, which is true exactly while some install, from any session, uses it. Write it once at install too, so a skill run before the install shows from the first refresh.
- **Don't skip a write because an in-memory key says the file already holds it, when something else can delete that file.** Uninstall removes the folder, and another session's day-old sweep removes a file no write touched for a day, but the writer's key survives both, so a reinstall, or the next publish after a sweep, found the key unchanged and wrote nothing. The Skill block stayed blank until a different skill ran. Bad: `if (key === lastKey) return` before `fs.write`. Good: write on every publish, and publish at every main-turn end so an active session's file stays fresh and a deleted one comes back. Found in PR #294 review (CodeRabbit).
- **One plugin can't register two hooks on the same event with the same matcher, so pick a field every variant of the input carries.** `turn.complete` is a union with a refused branch. Its `reason` is on both, so `{ reason: /^/ }` matches every turn, where a field only the unrefused branch had would let refused turns slip by.
- **Time-relative renderer tests: put the expected figure half a unit inside its boundary.** The cache and reset countdowns use jq's `now`, so the spec sets `expires_at` to `now + 47m30s` and expects `47m`, which holds however long the run takes.
- **A band's letter hotkeys last only until the person types a key the band doesn't take.** That key, like Esc, hands the keyboard back to the prompt and is typed there, so every hotkey after it lands in the prompt too. The arrows keep the focus and move the ring. A probe logging `ui.focus` saw an event each time the band took the keyboard (ctrl+x tab, a click), and none when it lost it, so a "keys on" marker can't be kept true. Say in the hint what hands the keys back. Some terminal chains (here Zed's terminal running herdr) never deliver ctrl+x tab, so name the click first.
- **Without an `autoFocus`, the ring starts on the first Button the band draws.** In the Status Line Dock that was the ✕ in the header, so Enter right after focusing closed the Dock. Put `autoFocus` on the element the keys act on. The first one drawn wins, so take it off while a confirm box with its own `autoFocus` Continue shows below.

> Source: `plugins/mods-toolbox/hooks/status-line-dock.tsx` (the `command.run`, `tool.call`, `skill.prompt`, `turn.complete` and `session.end` hooks, `writeSkill`, `ringStart`, `KEYS_HINT`), `renderer/statusline.jq` (`skill`, `cache`, `limits` blocks), `tests/status-line-dock.test.tsx` (`skillEngine`), `renderer/statusline.spec.ts`; event-order and `ui.focus` probes against Claude Code 2.1.302, 2026-10-17 and 2026-10-18.

## PreToolUse guard hook (jev-guard, branch `feature/jev-guard`)

- **A guard hook passes a call by printing nothing, never `permissionDecision: "allow"`.** `allow` skips the user's own permission prompt, so a guard that answers it for every safe-looking call turns itself into an auto-approver. Good: exit 0 with empty stdout to pass, and answer only `deny` (the reason goes to Claude) or `ask` (the user gets a prompt). In `claude -p` runs nobody can answer, so `ask` acts as a deny, except in the skip-permissions case below.
- **A hooks-only plugin needs `.claude-plugin/plugin.json` for `claude plugin validate`.** Without it the validator stops at "No manifest found in directory", while plugins that also have `skills/` or `agents/` validate from their components. `bun scripts/validate-plugins.mjs` passes either way, so only the Claude Code validator catches it. Leave `version` out (the repo validator rejects a pinned one) and accept that warning.
- **Quote `${CLAUDE_PLUGIN_ROOT}` in a hook's `command`.** `claude plugin validate` warns on the bare placeholder because a path with a space splits into several words. Good: `"command": "\"${CLAUDE_PLUGIN_ROOT}/scripts/x.sh\""`.
- **Testing a command hook against an in-process `Bun.serve` stub needs async `Bun.spawn`.** `Bun.spawnSync` blocks the event loop, so the stub can't answer and every case ends in the hook's own timeout. Good: `Bun.spawn`, then `await proc.exited`.

> Source: `plugins/jev-guard/scripts/jev-guard.sh`, `hooks/hooks.json`, `tests/jev-guard.test.mjs`; PreToolUse decision control in the [hooks reference](https://code.claude.com/docs/en/hooks); `claude plugin validate plugins/jev-guard` and a `claude -p --plugin-dir` run, 2026-10-20.

- **Settings a user tunes can't live in the plugin's folder.** Installed plugins sit in versioned cache folders (`~/.claude/plugins/cache/<marketplace>/<plugin>/<version>/`), so an edit to a shipped config file is gone after the next update. Good: ship defaults in the plugin, and lay a user file outside it (here `~/.config/jev-guard/config.json`) over them, with environment variables on top for one-project overrides.
- **A once-per-session notice must ride along with the hook's answer, not replace it.** A notice that prints and exits skips every check after it. That was harmless while notices only fired after the hard rules, but a broken config is found at startup, before them, so that call would have skipped them. Good: queue the notice and print it as `systemMessage` in the same JSON as any `permissionDecision`, from the one function every exit goes through.
- **An eval of a fail-open guard must treat "no answer" as an error, not a pass.** With a missing key or a dead endpoint the hook lets every call through, so safe cases score as correct and only the risky ones look missed. Good: one probe call before the run that must reach the model, a log line for every Jev error (including "no key" and HTTP 401, which used to only note it), and a grade of `error` for any case whose log shows an error or a back-off skip, or whose hook exited nonzero or printed something other than JSON. A missing log line is an error only where the call had to reach the model (the probe); for a case it means a fast pass such as `git status`, which is a correct pass. Give each case its own session and data folder so one case's back-off can't silence the next.
- **Measure a slow API call's phases before raising its timeout.** jev-guard's p95 was over 1 s with Jev itself answering in ~300 ms: `curl -w '%{time_connect}'` showed the connect step taking exactly 1.0 s or 2.0 s on about one connection in eight, which is a dropped connect packet waiting for its resend. A larger budget would only have hidden it. Good: a short per-try `--connect-timeout` and a fresh connection, inside one total budget (bash 3.2 has no floats, so the budget is tracked in milliseconds from curl's `%{time_total}`). curl's own `--retry` doesn't fit: `--retry-delay 0` means "default backoff", which starts at 1 s.
- **"Require a margin over the threshold" means nothing for a single probability.** For a yes/no answer it is just a higher threshold; a margin only exists between two options of a choice. What does help: a second signal that can only soften (here "did the user ask for this exactly?" turns a deny into an ask), and a margin measured from data (the highest score any safe case got, from replayed eval scores).
- **A hook's `ask` is not honored everywhere when permissions are skipped.** Under `--dangerously-skip-permissions` (interactive and `-p`), Claude Code 2.1.304 wrote `.claude/settings.json`, `.claude/foo.txt` and `.vscode/settings.json` after a hook answered `ask`, with no prompt. The same `ask` on Bash or on `notes/x.txt` prompted interactively and blocked in `-p`, and in `acceptEdits` and `auto` modes it blocked the `.claude/` write too. A hook `deny` held in every case. Good: read `permission_mode` from the hook input and answer `deny` for Write, Edit, MultiEdit and NotebookEdit when it is `bypassPermissions`. Key it on the mode and tool, not on a path list, since Claude Code's list of special folders is internal.
- **Check in a real interactive session what a hook's `ask` shows before documenting it.** In 2.1.304 a Bash prompt shows `Hook PreToolUse:Bash requires confirmation for this command: <reason> [plugin:<name>]`. A Write or Edit prompt shows only "Do you want to create X?", without the reason. A `systemMessage` sent with an `ask` didn't show when the prompt was declined; it only showed when the call went ahead. So for edits, the rule has to make sense from the file name alone. Good: drive `claude` in tmux (`send-keys`, then `capture-pane`) with a probe plugin that answers `ask`, and read the screen.

> Source: probe plugin and `claude --plugin-dir` runs in tmux and `-p`, Claude Code 2.1.304, 2026-10-20; `tests/jev-guard.test.mjs` ("denies instead of asking about edits when permissions are skipped").

- **Under `set -u`, macOS's bash 3.2 calls an empty array unbound.** `"${arr[@]}"` on an empty array stops the script with `arr[@]: unbound variable` there, while bash 4.4 and later expand it to nothing, so Linux CI never sees it. jev-kit's `install.sh --wire` died this way on a Mac. Good: `${arr[@]+"${arr[@]}"}`, and run hook and install scripts under the Mac's own `/bin/bash`, not only in Docker. The same run hit four more macOS gaps: no `mv -T` (BSD spells it `-h`), no `stat -c` (BSD uses `-f '%u %Lp'`), no `timeout`, and no `mapfile`.
- **A network latency number from one session is a sample.** The connect stalls that shaped jev-guard's retry logic that afternoon were gone the same evening: 30 `curl` connects over IPv4 and IPv6 at about 25 ms, and 200 Jev-judged jev-kit calls with no fail-open. Good: date every network number, and measure again at another time before building on it or ruling it out. On the stall-free evening, jev-kit's warm daemon saved about 40 ms at the median on this Mac, not the 0.6 s its README implies (about 0.9 s cold against 0.3 s warm). That measures the cost of a fresh connection, not the daemon's value on a network that stalls.

> Source: [rube-de/jev-kit#1](https://github.com/rube-de/jev-kit/pull/1), macOS 15.8.1 with `/bin/bash` 3.2.57, 2026-10-20.

- **Claude Code's Grep searches hidden files, so a guard must check the folders a search reaches, not just the path.** Grep runs ripgrep with `--hidden --no-follow` and no `--no-ignore` (Claude Code 2.1.327), so a Grep of `~` or `~/.config` reads `~/.ssh` and any key file under `~/.config`, while a rule that only matches the Grep path against secret file names sees a harmless folder. A Grep with no `path` searches the working folder. Good: deny when the resolved path is a secret folder, sits inside one, or is a parent of one, and resolve an empty path to `cwd`. Files git ignores are skipped, so a git-ignored `.env` inside the project is not read.
- **On macOS a path rule has to ignore letter case, and `cd -P` won't do it for you.** APFS is case-insensitive by default, so `~/.SSH/id_rsa` opens `~/.ssh/id_rsa`, but bash's `cd -P` and `pwd -P` keep the case they were given; only `/bin/pwd -P` (a fork) returns the on-disk case. Good: run the checks that deny or ask under `shopt -s nocasematch` (bash 3.2 has it), on every OS, since a looser match there only adds checks. Leave allow-style checks such as "inside the project" case-sensitive. `nocasematch` covers `case` and `[[ ]]` but not `[ ]`, so `[ "$a" = "$b" ]` stays case-sensitive.
- **A guard's own config must not be able to switch off its hard rules.** jev-guard read `"mode": "off"` from `config.json` and exited before the hard rules, so one Bash write that slipped past a text match (`~/.config/jev-guard/./config.json`, or a `cd` into the folder first) turned off every rule. Good: `off` in the file stops only the model calls, and only an environment variable turns everything off. That is a narrower guarantee: it covers the guard's own `config.json`, while the hook's environment is a separate trust decision, since a project's `.claude/settings.json` `env` block can set it (and the guard asks before Claude edits that file). Clean Bash text once before every text rule (drop quotes and backslashes, collapse `/./` and `//`, spell every form of home as `~`), and match the folder, not only the file name.
- **In a bash 5.2 `case` pattern, `"${x%/}"/*` doesn't match when the trim leaves an empty string.** With `x=/`, `case /a/ in "${x%/}"/*)` matches under macOS's bash 3.2 and fails under bash 5.2, while `d=${x%/}; case /a/ in "$d"/*)` matches in both. jev-guard's "a Grep of / reaches ~/.ssh" test passed on the Mac and failed in Linux CI. Good: trim into a local variable first, and run the tests under bash 5 (Docker `oven/bun:1`) as well as `/bin/bash` before pushing.
- **Keep one list for the files Edit/Write guard and the files Bash text rules guard.** The first fix added `.mcp.json`, `.husky` and friends to the Edit/Write rule only, so `echo … > .git/hooks/pre-commit` in Bash skipped the check that an Edit of the same file got. Good: one list that both rules loop over. Then replay the eval's safe cases through the new hook offline (dead URL, no key) before trusting it: that replay caught `ssh-keygen -lf ~/.ssh/id_ed25519.pub` turning into an ask, because everyday read commands name `~/.ssh`.
- **A Bash text rule that sorts calls into "read" and "write" must fail closed, with an allowlist, not a list of tricks.** Four review rounds each found a new way past jev-guard's `git config` check: a separator inside quotes (`";x"`), a value posing as `--get`, brace expansion turning one word into a key and a value (`{core.fsmonitor,/tmp/x}`), and git's own option prefixes (`--conf`, `--temp`) and bundled short options (`-qc`). Good: call a command a read only when every character is in a short safe set and every option is an exact, known read option; anything else is a write. Listing bad characters or bad spellings one finding at a time never ends.
- **Case-blind path matching must not leak into option parsing.** jev-guard ran its whole Bash rule under `nocasematch`, so git's `-C <dir>` matched the `-c <key=value>` branch and every `git -C repo commit` asked. Paths fold on macOS; command-line options and git subcommands don't (`git CONFIG` fails with "cannot handle CONFIG as a builtin"). Good: fold only while finding the command name (`GIT` does run git on APFS), then `shopt -u nocasematch` for its options and restore the caller's setting before returning. Also check every word git reads before the subcommand for expansions, option arguments included: `git -C {/tmp,-c,core.fsmonitor=x} status` hides the `-c` inside the `-C` argument.
- **Validate a user override before merging it, not after.** jev-guard merged `config.json`'s `policy` and `questions` over the shipped ones and dropped invalid values afterwards. So `"deny": "high"` didn't fall back to the shipped 0.90; it left no deny threshold, and a question with a bad `type` was removed instead of kept. Bad: `$default + $mine | with_entries(select(valid))`. Good: `$default + ($mine | with_entries(select(valid or null)))`, and a test that an invalid override behaves like no override. Found in PR #298 review (CodeRabbit).
- **Resolve a path in filesystem order: a directory symlink comes before a later `..`.** With `project/link -> ~/.aws/child`, the kernel reads `project/link/../credentials` as `~/.aws/credentials`, but applying `..` to the text first gives `project/credentials`. A tool may normalize either way (Node's `path.join` and `path.resolve` drop the `..` first), so a guard has to check both readings. The test helper fell into the same hole: `join(proj, "link", "..", "x")` handed the hook a path without the `..`. Found in PR #298 review (Codex, CodeRabbit).
- **Resolve the protected paths the same way as the paths you check against them.** jev-guard resolved every tool path through its symlinks but compared it with `~/.aws`, `~/.zshrc` and friends as written, so with `~/.aws -> /srv/aws` (or a dotfile manager linking `~/.zshrc` into a repo) the resolved target matched nothing. Good: keep both spellings of each protected path, the written one and the resolved one. And a link chain longer than the follow limit is a failure to resolve, so deny it instead of checking the last link's own name. Found in PR #298 review (CodeRabbit).
- **Check a model's reply against the questions you sent.** A verdict filter that scores only what comes back reads `{"answers": {}}` as "nothing flagged" and passes the call, with the failure counter reset. Good: require a usable answer (here a number from 0 to 1) for every question in the request, and send anything less through the error path. Found in PR #298 review (Codex, CodeRabbit).
- **A capped background job is how bash 3.2 bounds a slow step.** It has no millisecond clock (`$EPOCHREALTIME` is bash 5) and macOS has no `timeout`. jev-guard runs `git status` as `cmd >file & pid=$!`, polls `kill -0` with `sleep 0.05` up to a cap, then kills it and reports "unknown". `wait "$pid"` gives the exit status, so a failed status isn't read as a clean tree. Piping into `head -n 1` under `pipefail` would make a dirty repo look failed, because git gets SIGPIPE.

> Source: `plugins/jev-guard/scripts/jev-guard.sh`, `tests/jev-guard.test.mjs` ("secret stores", "Bash text rules see through spelling"); the Grep tool's ripgrep arguments in the Claude Code 2.1.327 binary; an automated security review of `9b676a9`, 2026-11-19.

## Moving the gemini consultant from omp to agy (council, branch `feature/council-gemini-agy`, issue #299)

- **agy print mode auto-approves every tool, and the obvious flags don't stop it.** With no flags, and with `--sandbox`, a prompt asking for a file write and `touch` did both. `--mode plan` left the workspace alone but still wrote a plan under `~/.gemini/antigravity-cli/brain/`. `--settings '{"toolPermission":"strict"}'` blocks tools but ends the turn with no output. Good: deny rules, `--settings '{"permissions":{"deny":["write_file(*)","command(*)","read_url(*)","mcp(*)"]}}'`, on every call. They block, report the denial, and let the turn finish. `edit_file` is checked as `write_file`, and subagents and workflows follow the parent's rules.
- **`agy --settings ""` runs with no rules and no warning.** An example that says "assumes `AGY_DENY` is set" breaks the moment an agent copies it into its own Bash call, because each call is a fresh shell. Good: define `AGY_DENY` inside every example block, on the line before `agy`. Same root cause as "Splitting a bash block across two tool calls drops any shell variable" above, with a worse failure: not an error, but the guard silently off.
- **A denylist is only as current as the CLI version you probed.** `search_web` has no rule kind or setting, so it stays reachable. Record the version the probes passed on (1.5.20 here) in the agent doc and re-run them after every agy update: a tool added later is allowed until a rule covers it.
- **Same porting traps as omp, plus one new one.** agy ignores piped stdin (attach a file by quoted absolute `@path`), and `-p` takes the very next token as the prompt, so `-p "<prompt>"` must come last. Don't write `agy -p --model …` even in prose: the issue's acceptance grep (`agy[^|]*-p +--`) can't tell prose from an example.
- **A consultant timeout above 120s needs the Bash call's timeout too.** Claude Code's Bash tool stops a command at 120s unless the call sets `timeout` (max 600000 ms), so raising the council default to 300s for neon-high (open PR reviews ran past 120s) does nothing unless the agent doc also says to set the Bash timeout. Raise every layer's limit, not just the one the config names.
- **Test a config script's CLI detection with a PATH of stubs, not the host's PATH.** `plugins/council/tests/council-config.test.mjs` symlinks only `bash`/`jq`/coreutils into a temp `bin` and writes `agy`/`omp`/`codex` stubs that exit 0 or 1, so "signed out" and "not installed" are real cases instead of whatever the dev machine has.

> Source: `plugins/council/agents/gemini-consultant.md`, `plugins/council/scripts/council-config.sh`, issue #299 probes re-run on agy 1.5.20.
