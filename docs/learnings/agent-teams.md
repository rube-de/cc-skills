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
