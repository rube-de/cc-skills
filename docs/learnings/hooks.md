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
JSONL=$(ls ~/.claude/projects/*/"$PROBE_UUID".jsonl)
rg '"type":"custom-title"' "$JSONL"   # presence here = real runtime effect
```

> Source: [`plugins/cdt/scripts/set-session-title.sh`](../../plugins/cdt/scripts/set-session-title.sh) — the auto-rename hook discovered the event/field mapping by probing two hook events and comparing the JSONL output between them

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

> Source: [`plugins/cdt/scripts/set-session-title.sh`](../../plugins/cdt/scripts/set-session-title.sh) — moved from UserPromptSubmit to Stop after observing the `cdt-main` failure on the first /cdt:plan-task invocation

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

> Source: [`plugins/cdt/scripts/set-session-title.sh`](../../plugins/cdt/scripts/set-session-title.sh) — moved from `hookSpecificOutput.sessionTitle` to direct JSONL append when relocating the trigger to `Stop` (where `sessionTitle` is dropped)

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
