# CLAUDE.md

@AGENTS.md

## Plugins (Claude Code skills)

| Plugin | Category | Skill Triggers |
|--------|----------|----------------|
| council | Code Review | `/council`, `/council:config`, `/council:review-plan` |
| cdt | Development | `/cdt` |
| pm | Productivity | `/pm`, `/pm:brainstorm`, `/pm:next`, `/pm:update`, `/pm:review` |
| plugin-dev | Development | `/plugin-dev`, `/plugin-dev:create`, `/plugin-dev:develop` |
| temporal | Development | `/temporal` |
| doppler | DevOps | `/doppler` |
| oasis-dev | Development | `/oasis-dev` |
| ci-review | Code Review | `/ci-review` |
| jules-review | Code Review | `/jules-review` |
| dlc | Quality | `/dlc`, `/dlc:security`, `/dlc:quality`, `/dlc:perf`, `/dlc:test`, `/dlc:pr-check`, `/dlc:pr-validity`, `/dlc:git-ops`, `/dlc:babysit` |
| feature-discovery | Productivity | `/feature-discovery` |
| mods-toolbox | Productivity | `/simple`, `/dock`, `/status-dock`, `/toolbox` (function-hook mods) |
| jev-guard | DevOps | none (PreToolUse hook on every gated tool call) |

## Navigation

| Topic | Document |
|-------|----------|
| Installation | README.md |
| Marketplace Registry | .claude-plugin/marketplace.json |
| Plugin Authoring | docs/PLUGIN-AUTHORING.md |
| Review standards | CODING_STANDARDS.md |
| Learnings (index) | docs/learnings.md |

## Claude Code Specifics

- Skills activate via slash commands (see table above)
- `plugins/*/skills/*/SKILL.md` — skill activation definitions (YAML frontmatter + instructions)
- `plugins/*/hooks/hooks.json` — hook definitions (PreToolUse, PostToolUse, SessionStart)
- `plugins/*/agents/*.md` — agent/subagent definitions with YAML frontmatter
- Validate with: `bun scripts/validate-plugins.mjs`
