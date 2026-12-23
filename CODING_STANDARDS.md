# Coding Standards

Rules every review of this repo applies. Each one is a judgement call no automated check covers; the lesson behind it is in the linked file under `docs/learnings/`. Mechanical rules live in `scripts/validate-plugins.mjs` and the test suites instead.

## Agent prompts (SKILL.md, `agents/*.md`, `references/*.md`, workflow prompts)

- **Preambles are attitude only.** Actions and fenced bash blocks sit inside the numbered steps, so nothing runs before Step 1's gate. [common-pitfalls](docs/learnings/common-pitfalls.md)
- **One numbering scheme per prompt.** Phases get names, steps get one continuous count. [common-pitfalls](docs/learnings/common-pitfalls.md)
- **One term per concept** across every step ("plan" stays "plan"). [common-pitfalls](docs/learnings/common-pitfalls.md)
- **Imperatives, not aphorisms.** A companion file is reached by "Read X now" at the step that needs it. [skill-authoring](docs/learnings/skill-authoring.md)
- **Positive framing.** State the target behaviour; a prohibition earns its place only as a hard guardrail, paired with the positive. [skills-and-workflows](docs/learnings/skills-and-workflows.md)
- **A rule needed across steps lives in SKILL.md**, not only in a progressively disclosed reference. [common-pitfalls](docs/learnings/common-pitfalls.md)
- **Namespaced agent names** (`plugin:agent`) in every Task/Agent call. A plugin in the omp catalog also gives omp's bare name. [omp](docs/learnings/omp.md), [skills-and-workflows](docs/learnings/skills-and-workflows.md)
- **`AskUserQuestion` is gated by `UNATTENDED`** wherever a skill can run in a loop. [skills-and-workflows](docs/learnings/skills-and-workflows.md)
- **A shared reference names only tools every consumer's `allowed-tools` grants.** [skills-and-workflows](docs/learnings/skills-and-workflows.md)

## Shell in skills and docs

- **Every bash block is self-contained.** Each tool call is a fresh shell, so a block defines every variable it uses; a guard variable expands as `"${VAR:?}"` so an unset one stops the command instead of disabling the guard. [skills-and-workflows](docs/learnings/skills-and-workflows.md), [council](docs/learnings/council.md)
- **Text posted to GitHub goes through a file** (`Write` tool, then `--body-file` / `-F body=@file`), never a heredoc or an interpolated string. [common-pitfalls](docs/learnings/common-pitfalls.md)
- **Bundled scripts are referenced with `${CLAUDE_PLUGIN_ROOT}/…`** from a SKILL.md body. A plugin in the omp catalog also says what to do when it isn't expanded; a skill of any other plugin may use `${CLAUDE_SKILL_DIR}`. [shell-code](docs/learnings/shell-code.md), [omp](docs/learnings/omp.md)
- **Detect before act:** a state-changing command runs only after a check shows it's needed. [skills-and-workflows](docs/learnings/skills-and-workflows.md)

## External CLIs and security claims

- **CLI flags, model ids and sandbox behaviour are verified against the installed version**, and the doc names that version. [skills-and-workflows](docs/learnings/skills-and-workflows.md), [council](docs/learnings/council.md)
- **A safety claim says exactly what it blocks and what it doesn't.** Known gaps are named next to the claim; "advisory" instructions are labelled advisory. [council](docs/learnings/council.md)
