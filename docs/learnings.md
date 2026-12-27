# Learnings from Developing Skills & Plugins

Hard-won lessons from building and debugging Claude Code skills and plugins, one file per topic. Read the file for the area you're changing. Rules that every review applies live in [`CODING_STANDARDS.md`](../CODING_STANDARDS.md).

| File | Covers |
|------|--------|
| [skill-authoring](learnings/skill-authoring.md) | SKILL.md structure, frontmatter, descriptions, templates |
| [skills-and-workflows](learnings/skills-and-workflows.md) | Router skills, `AskUserQuestion` gates, dlc / pr-check / babysit / ci-review workflow lessons, loop agents, multi-agent review |
| [agent-teams](learnings/agent-teams.md) | Agent teams, subagents, teammate prompts |
| [github-issues](learnings/github-issues.md) | GitHub issue integration in agent teams |
| [plugin-structure](learnings/plugin-structure.md) | Plugin layout, marketplace, manifests |
| [shell-code](learnings/shell-code.md) | Bash in skills and scripts, `jq`, `gh` |
| [hooks](learnings/hooks.md) | Hook definitions and hook scripts |
| [common-pitfalls](learnings/common-pitfalls.md) | Short cross-cutting pitfalls |
| [ci-review](learnings/ci-review.md) | Wiring a skill plugin into claude-code-action |
| [mods-toolbox](learnings/mods-toolbox.md) | Function-hook mods: Agent Dock, Toolbox, Status Line Dock |
| [jev-guard](learnings/jev-guard.md) | The PreToolUse guard hook |
| [council](learnings/council.md) | Council consultants and their CLIs (agy, omp, codex) |
| [omp](learnings/omp.md) | Writing plugins that also run on omp |

## Adding a learning

Append it to the topic file it belongs to; add a new file (and a row above) for a new plugin or topic. Write the generalizable mistake with a bad/good pattern and a `> Source:` line linking the file, PR or doc. When the lesson is a rule every review should apply, put a one-line rule in `CODING_STANDARDS.md` too, pointing back here.
