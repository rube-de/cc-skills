# omp

Lessons for plugins in the omp catalog (`.omp-plugin/marketplace.json`). Checked on omp 19.8.12 by recording what omp sent to a stand-in model server.

### Names and paths that differ between Claude Code and omp

A skill written only for Claude Code installs on omp without an error and then fails while it runs.

| In a skill body | Claude Code | omp |
|---|---|---|
| `${CLAUDE_PLUGIN_ROOT}` | expanded | expanded for `/skill:<name>`, commands and agent files. Left as is when the model reads the skill (`skill://<name>`) or a linked file |
| `${CLAUDE_SKILL_DIR}` | expanded | never expanded |
| Launching a plugin's agent | `council:glm-consultant` | `glm-consultant`. The prefixed name fails with `Unknown agent` |
| Skill for the user | `/dlc:pr-check` | `/skill:pr-check` |
| Skill for the model | `Skill` tool | no such tool, read `skill://pr-check` |
| Asking the user | `AskUserQuestion` | `ask` |
| `hooks/hooks.json` | runs | never runs |

**Bad** — on omp the shell expands the unknown variable to nothing, the test fails quietly, and the user's config is ignored:
```bash
CONFIG_SCRIPT="${CLAUDE_SKILL_DIR}/../../scripts/council-config.sh"
if [ -x "$CONFIG_SCRIPT" ]; then …
```

**Good** — `${CLAUDE_PLUGIN_ROOT}/scripts/council-config.sh`, plus a line in the skill that says what to put there when it isn't expanded. In that line write `CLAUDE_PLUGIN_ROOT` without `${…}`: with it, the sentence itself gets expanded and stops making sense.

Give both names where they differ ("`council:glm-consultant` / `glm-consultant`"). Replacing one with the other breaks the other app.

> Source: [Issue #304](https://github.com/rube-de/cc-skills/issues/304)

### A skill can hand off to a plugin that omp doesn't have

pm's `brainstorm` offered "Plan implementation (`/cdt:plan-task`)" on omp, where cdt isn't in the catalog. When a plugin joins the omp catalog, search its skills for other plugins' commands and say what omp should offer instead. Search for every question and handoff too: translating only the first one in a skill leaves the later steps on Claude Code's tool names.

> Source: [PR #308 review](https://github.com/rube-de/cc-skills/pull/308)

### omp's `task` has no deadline by default

`task.maxRuntimeMs` is `0`, so dropping a Claude-style `timeout=` also drops the limit. Put the time limit in the agent's prompt.

> Source: [PR #308 review](https://github.com/rube-de/cc-skills/pull/308)

### A `.claude-plugin/plugin.json` makes omp drop the agents' `model:`

omp keeps `model:` on a plugin's agents when the plugin has no manifest or an `.omp-plugin/plugin.json`. With only a `.claude-plugin/plugin.json` it drops the field, and every agent runs on the session's model. council has no manifest; keep it that way unless you also check this.

> Source: [Issue #306](https://github.com/rube-de/cc-skills/issues/306)

### `get_state` doesn't show every skill

omp's rpc `get_state` returns the system prompt, which leaves out skills with `disable-model-invocation`. `get_available_commands` lists all skills and commands, so `scripts/check-omp-install.mjs` uses that.

> Source: [`scripts/check-omp-install.mjs`](../../scripts/check-omp-install.mjs)
