# Council Quick Reference

Agents are written with their Claude Code names. In omp, drop the prefix: `council:claude-deep-review` is `claude-deep-review`. See "Host Differences" in [SKILL.md](SKILL.md) for script paths and the other differences.

## Contents

- Invocation (Explicit Only)
- Pre-Flight & Configuration Check
- Expertise Weights
- Workflow Selection
- Review Workflow Flow
- Partial Success Modes
- Structured Response Schema
- Confidence Scoring (Review Workflows)
- Synthesis Formula
- Output Template (General)
- Output Template (Review Workflows)
- CLI Commands
- Pre-Launch Checklist
- Anti-Pattern Quick Check

## Invocation (Explicit Only)

| Command | Action | API Calls |
|---------|--------|-----------|
| `/council` | General council invocation | 4 parallel |
| `/council review` | Code review (broad + auto-escalation) | 4 + scoring + escalation |
| `/council review security` | Focused security review | 4 + scoring |
| `/council review architecture` | Focused architecture review | 4 + scoring |
| `/council review bugs` | Focused bug detection | 4 + scoring |
| `/council review quality` | Focused quality/CLAUDE.md review | 4 + scoring |
| `/council plan` | Plan validation mode | 4 parallel |
| `/council consensus [topic]` | Multi-round consensus | 4-12 (multi-round) |
| `/council adversarial` | Adversarial review | 4 parallel |
| `/council quick` | Parallel Triage — 2 agents only (5 agents skipped) | 2+ (escalates if needed) |

**Note**: Does NOT auto-trigger. Requires explicit invocation.

### Review Mode Behavior

```
/council review              → Auto-detect concerns, broad pass + escalation, both layers
/council review security     → All 4 external focus on security + both Claude subagents
/council review bugs quality → Run bugs round, then quality round, merge results
/council review --blind      → Claude subagents via CLI (no tool access), equal footing
/council review --allow-unscanned → Proceed when gitleaks is missing (leading flag only; user-approved only; an installed gitleaks still scans and detections still abort)
```

### Review Architecture (Dual-Layer)

```
Layer 1: External Consultants                    Layer 2: Claude Subagents
(model diversity, same prompt)                   (concern depth, tool access)
┌────────┬────────┬────────┬────────┐            ┌──────────────┬──────────────┐
│ Gemini │ Codex  │ GLM    │ Kimi   │            │ Deep Review  │  Codebase    │
│  CLI   │  CLI   │  CLI   │  CLI   │            │ opus/sonnet  │  Context     │
└────────┴────────┴────────┴────────┘            │ Security +   │  (sonnet)    │
         ↓ consensus                              │ Bugs + Perf  │  Quality +   │
                                                  │              │  Compliance +│
         ALL run in parallel                      │              │  History +   │
                    ↓                             │              │  Docs        │
              ┌───────────┐                       └──────────────┴──────────────┘
              │  Scorer   │ ← merges + scores all findings   ↓ depth
              │ (sonnet)  │   (optional / conditional)
              └───────────┘
Backend: native (Task), omp, or claude-cli (configured via /council:config)
```

## Pre-Flight & Configuration Check

```bash
CONFIG_SCRIPT="${CLAUDE_PLUGIN_ROOT}/scripts/council-config.sh"
if [ -x "$CONFIG_SCRIPT" ] && (command -v jq >/dev/null 2>&1 || command -v jaq >/dev/null 2>&1); then
  if ! "$CONFIG_SCRIPT" exists; then
    echo "Notice: Council running with defaults. Run /council:config to customize active consultants."
  fi
  "$CONFIG_SCRIPT" check-cli || true
fi
```

Then run the Secret Scanning Gate (SKILL.md Step 2). It stops the council when secrets are detected, or when `gitleaks` is missing and `--allow-unscanned` was not passed.

Configure active consultants anytime with `/council:config` (or `/council config`).
## Expertise Weights

```
┌────────────────────────────────────────────────────────────────────┐
│                    CONSULTANT EXPERTISE MATRIX                     │
├─────────────┬─────────┬─────────┬─────────┬────────────────────────┤
│ Task        │ Gemini  │ Codex   │ GLM-5.3 │ Kimi K3                │
├─────────────┼─────────┼─────────┼─────────┼────────────────────────┤
│ Security    │ 0.90    │ 0.80    │ 0.75    │ 0.70                   │
│ PR Review   │ 0.85    │ 0.90    │ 0.75    │ 0.80                   │
│ Architecture│ 0.85    │ 0.70    │ 0.80    │ 0.75                   │
│ Code Quality│ 0.70    │ 0.80    │ 0.70    │ 0.80                   │
│ Performance │ 0.75    │ 0.85    │ 0.70    │ 0.80                   │
│ Brainstorm  │ 0.65    │ 0.60    │ 0.85    │ 0.80                   │
│ Algorithms  │ 0.70    │ 0.75    │ 0.85    │ 0.80                   │
│ Debugging   │ 0.75    │ 0.90    │ 0.75    │ 0.80                   │
└─────────────┴─────────┴─────────┴─────────┴────────────────────────┘
```

## Workflow Selection

```
┌──────────────────────────────────────────────────────────────────────┐
│                       Which Workflow?                                 │
├──────────────────────────────────────────────────────────────────────┤
│                                                                      │
│  Code review?  ──────────────► /council review                      │
│        │                        + concern modes (security, bugs...)  │
│        │                        + auto-escalation + scoring          │
│        │                                                             │
│  Quick validation?  ─────────► Parallel Triage (Gemini + Claude)    │
│        │                              Calls: 2+ (escalates if needed)│
│        │                                                             │
│  Need trade-offs? ───────────► Adversarial                          │
│        │                              Calls: 4 (parallel)           │
│        │                                                             │
│  Need confidence? ───────────► Multi-round Consensus                │
│        │                              Calls: 4-12 (rounds)          │
│        │                                                             │
│  Default ────────────────────► Parallel (all 4)                     │
│                                       Calls: 4 (parallel)           │
│                                                                      │
└──────────────────────────────────────────────────────────────────────┘
```

### Quick Mode Agent Boundary
Quick mode (`/council quick`) runs **up to 2 agents** — gated by your configuration:

1. **External Slot**: Resolved by `council-config.sh get-quick`, using `settings.quick_consultant`. Set it with `/council:config quick <auto|gemini|codex|glm|kimi>`. Falls back to `council:claude-deep-review` (if enabled in `$ENABLED_SUBAGENTS`) when no external consultant is available.
2. **Codebase Depth Slot**: `council:claude-codebase-context` (sonnet) with native tool access, launched only if enabled in `$ENABLED_SUBAGENTS`.

`auto` chooses the first enabled and CLI-available consultant in priority order (`gemini` → `codex` → `glm` → `kimi`). An unavailable explicit choice falls back to `auto`; if none are available, use `council:claude-deep-review` (if enabled).

**Skipped in quick mode** (only run if escalating to full council):
- Remaining external consultants
- `council:claude-deep-review` (unless used as external slot substitute)
- `council:review-scorer` (not needed unless escalating)

Escalation to full council launches **all enabled** external consultants + enabled Claude subagents + scorer (if enabled).
## Review Workflow Flow

```
/council review [concern?]
        │
        ▼
┌─────────────────┐     ┌──────────────────┐
│ Concern given?  │──Y──► Focus all 4 on   │
│ (security, etc) │     │ that concern      │
└────────┬────────┘     └────────┬─────────┘
         │ N                     │
         ▼                       │
┌─────────────────┐              │
│ Auto-detect     │              │
│ from diff       │              │
└────────┬────────┘              │
         ▼                       │
┌─────────────────┐              │
│ User confirms   │              │
│ concern(s)      │              │
└────────┬────────┘              │
         │                       │
    ┌────┴────┐                  │
    │         │                  │
  General   Specific             │
    │         │                  │
    ▼         ▼                  │
┌────────┐ ┌──────────┐         │
│ Broad  │ │ Run each │         │
│ pass   │ │ concern  │         │
│ all 4  │ │ mode     │         │
└───┬────┘ └────┬─────┘         │
    │           │               │
    ▼           │               │
┌────────┐      │               │
│ Auto-  │      │               │
│escalate│      │               │
│if high │      │               │
└───┬────┘      │               │
    │           │               │
    └─────┬─────┘───────────────┘
          ▼
  ┌───────────────┐
  │ Sonnet scorer │
  │ 0-100 each    │
  │ filter >= 80  │
  └───────┬───────┘
          ▼
  ┌───────────────┐
  │ Weighted      │
  │ synthesis     │
  │ + report      │
  └───────────────┘
```

## Partial Success Modes

Evaluated dynamically against `N_available`:

| Condition | Action |
|-----------|--------|
| N_available == 0 | External layer skipped (or no external tools available). Proceed with Layer 2 (Claude subagents) only |
| k == N_available (k > 0) | Full synthesis |
| k == 1 (N_available > 1) | Proceed in single-consultant mode with strong warning |
| k / N_available >= 0.66 (k > 1) | Proceed + note |
| k / N_available >= 0.50 (k > 1) | Proceed + warning |
| k == 0 (N_available > 0) | Abort with error (or Layer 2 fallback if available) |
## Structured Response Schema

```json
{
  "consultant": "gemini|codex|glm|kimi|claude-deep-review|claude-codebase-context",
  "success": true,
  "confidence": 0.85,
  "severity": "high",
  "findings": [
    {
      "type": "security",
      "severity": "high",
      "description": "SQL injection risk",
      "location": "src/api.ts:42",
      "recommendation": "Use parameterized queries"
    }
  ],
  "summary": "Found 2 high-severity security issues"
}
```

**`location`**: MANDATORY for `/council review` findings. Format: `file:line`. Optional for plan/adversarial/consensus.

## Confidence Scoring (Review Workflows)

After consultants return findings, a Sonnet scoring agent evaluates each one:

```
Score  Meaning
─────  ───────────────────────────────────────────────────────
  0    False positive. Doesn't hold up to scrutiny.
 25    Might be real, but unverified. Could be false positive.
 50    Real but minor. Unlikely to occur in practice.
 75    Verified real. Will impact functionality. Important.
100    Confirmed. Frequent in practice. Evidence conclusive.
─────  ───────────────────────────────────────────────────────
```

**Threshold**: Only findings scoring >= 80 appear in the final report (configurable).

**Consensus informs score**: 4/4 flagged → higher baseline. 1/4 flagged → more scrutiny. But consensus does NOT override scorer judgment.

## Synthesis Formula

```
Weighted Score = Σ(Opinion × Expertise × Confidence) / Σ(Expertise × Confidence)
```

Example:
```
Security finding:
  Gemini (exp=0.9, conf=0.85): CRITICAL → 0.9 × 0.85 = 0.765
  Codex  (exp=0.8, conf=0.90): HIGH     → 0.8 × 0.90 = 0.720
  GLM    (exp=0.75, conf=0.80): HIGH    → 0.75 × 0.80 = 0.600
  Kimi   (exp=0.7, conf=0.75): HIGH    → 0.7 × 0.75 = 0.525

Weighted → CRITICAL (Gemini's expertise dominates)
```

## Output Template (General)

```markdown
## Council Review Summary

### Pre-Flight Status
- Gemini: ✓ | Codex: ✓ | GLM: ✗ (timeout) | Kimi: ✓

### 🚨 Critical (Any consultant)
- [Block-level issues]

### ✅ Consensus (All agree)
- [High-confidence findings]

### ⚠️ Majority (Weighted > 0.7)
- [Strong agreement findings]

### 🔀 Divergent
| Issue | Gemini | Codex | GLM | Kimi | Weighted |
|-------|--------|-------|-----|------|----------|

### Confidence: High/Medium/Low
### Rate Limits: None / Retried: 1 / Skipped: GLM
```

## Output Template (Review Workflows)

```markdown
## Council Code Review

### Pre-Flight Status
- Gemini: ✓ | Codex: ✓ | GLM: ✓ | Kimi: ✓
### Concern Mode: security (user-selected)
### Escalation: None

### 🚨 Block Merge (Critical, score >= 80)
- SQL injection in user input handler at `src/api.ts:42` (score: 94, flagged by: Gemini, Codex)

### ⚠️ Should Fix (High, score >= 80, 2+ agree)
- Missing auth check on admin endpoint at `src/routes/admin.ts:18` (score: 87, flagged by: Gemini, GLM)

### 💡 Consider (Medium, score >= 80)
- Broad exception catch at `src/services/user.ts:92` (score: 82, flagged by: GLM)

### ✅ Approved Aspects
- Token validation logic is sound
- Rate limiting correctly implemented

### Filtered Out (score < 80): 2 findings
### Rate Limits: None encountered
```

## CLI Commands

```bash
# Codex — reads piped content directly, no mktemp/@path sandbox needed (its own --sandbox flag is unrelated: that's Codex's filesystem-access mode, not tool-discovery isolation)
cat file | codex exec --sandbox read-only -c approval_policy=never "prompt"
git diff | codex exec --sandbox read-only -c approval_policy=never "review changes"

# Gemini (agy) — agy does NOT read piped stdin, and print mode auto-approves every
# tool unless the deny rules are passed. Always pass AGY_DENY, put -p "<prompt>" last,
# run from a throwaway sandbox and attach content by absolute @path — see
# gemini-consultant.md "Report-Only Sandbox".
(
  set -e
  sandbox=$(mktemp -d)
  trap 'rm -rf "$sandbox"' EXIT
  git diff main...HEAD > "$sandbox/changes.diff"   # capture before cd
  cd "$sandbox"
  AGY_DENY='{"permissions":{"deny":["write_file(*)","command(*)","read_url(*)","mcp(*)"]}}'
  agy --settings "${AGY_DENY:?}" --model gemini-4-neon-high --print-timeout 300s -p "prompt. Use only the material given here. Do not search the web. @\"$sandbox/changes.diff\""
)

# GLM, Kimi (omp-backed) — omp does NOT read piped stdin, and --no-tools
# does NOT block .omp/tools/.claude/tools discovery. Always run from a throwaway
# sandbox and attach content by absolute @path — see the consultant's own doc
# (glm-consultant.md / kimi-consultant.md) "Report-Only Sandbox".
(
  sandbox=$(mktemp -d)
  trap 'rm -rf "$sandbox"' EXIT
  git diff main...HEAD > "$sandbox/changes.diff"   # capture before cd
  cd "$sandbox"

  "${CLAUDE_PLUGIN_ROOT}/scripts/ask-omp.sh" zai/glm-5.3:max "prompt @\"$sandbox/changes.diff\""
  "${CLAUDE_PLUGIN_ROOT}/scripts/ask-omp.sh" kimi-code/k3 "prompt @\"$sandbox/changes.diff\""
)
```

## Pre-Launch Checklist

Before sending to external AIs:

- [ ] Pre-flight CLI check passed
- [ ] Secret Scanning Gate passed (gitleaks clean, or user-approved `--allow-unscanned`)
- [ ] Content wrapped in XML delimiters
- [ ] Timeout set (300s default)
- [ ] Rate limit strategy selected (parallel vs staggered)
- [ ] False positive taxonomy included in prompt (review workflows)
- [ ] Git history context gathered (review workflows)
- [ ] Concern mode determined (review workflows)

## Anti-Pattern Quick Check

| ❌ Don't | ✅ Do |
|----------|-------|
| Serial consultation | Parallel within rounds |
| "Don't you think X?" | "Compare X vs Y" |
| Ignore disagreement | Examine trade-offs |
| Dump 4 reports | Synthesize insights |
| Full council for trivial | Match workflow to need |
| Trust consensus blindly | Consider shared blind spots |
| Endless rounds | Max 3 rounds, then human |
| Hammer rate-limited CLI | Backoff, stagger, or skip |
