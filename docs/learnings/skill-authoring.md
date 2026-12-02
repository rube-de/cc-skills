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

> Source: Learned from [`jules-review` fix](../../plugins/jules-review/skills/jules-review/SKILL.md) — model skipped `WORKFLOW.md` and invented its own format, producing wrong `@jules` tags

### Directive placement matters

Place read directives at **two points**:
1. **Top of the skill** (after the intro) — sets expectations early
2. **At the step that needs it** — triggers loading at the right moment

A single directive at the bottom of a long skill is easily lost in context.

> Source: Observed in [`jules-review` SKILL.md](../../plugins/jules-review/skills/jules-review/SKILL.md) — a single passive reference near the end of the file was consistently skipped; adding a second directive near the top fixed it. Pattern also used in the setup section of the [`cdt` skill](../../plugins/cdt/skills/cdt/SKILL.md).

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

> Source: [`dlc` plugin](../../plugins/dlc/) — first multi-skill plugin with shared references across 5 domain-specific skills. Pattern modeled on `council` (multi-skill) + `jules-review` (reference file directives).

### Defense-in-depth applies to data classification, not just output format

The defense-in-depth pattern (inline critical rules as reinforcement) isn't limited to output templates. It also applies to **severity mappings** and **data classification rules**. Each DLC check skill inlines its own severity mapping table even though `REPORT-FORMAT.md` defines the canonical structure — because the model may not load the reference at classification time.

> Source: [`dlc` check skills](../../plugins/dlc/skills/) — each skill has a "Severity mapping (reinforced here for defense-in-depth)" section with domain-specific severity criteria inlined.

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
