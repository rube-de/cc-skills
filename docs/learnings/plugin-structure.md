## Plugin Structure

> Source: [Claude Code — Plugins](https://code.claude.com/docs/en/plugins) — official plugin architecture, `marketplace.json` schema, hook lifecycle, and distribution model

### Validation catches drift early

Always run `bun scripts/validate-plugins.mjs` after any file move or rename. It catches:
- Orphaned plugin directories not registered in `marketplace.json`
- Missing `SKILL.md` files or invalid frontmatter
- Source path mismatches
- A per-plugin `.claude-plugin/plugin.json` that pins `version`: at install time it overrides the marketplace entry, and semantic-release only bumps the entry. ci-review's manifest kept `1.59.1` through every 2.x release, so installs never saw a new version. Leave `version` out and let the marketplace entry carry it.

> Source: [`scripts/validate-plugins.mjs`](../../scripts/validate-plugins.mjs) — see also CI config in [`.github/workflows/`](../../.github/workflows/)

### Marketplace is the single source of truth

A plugin's catalog metadata (name, description, version, author, category, keywords) lives in `.claude-plugin/marketplace.json`. Fields the marketplace schema rejects, such as `license` and `types`, stay in the plugin's own `plugin.json`. Don't duplicate version numbers or tool lists elsewhere — they'll drift. The one copy to keep is a `plugin.json`'s `description`, word for word the same as the marketplace entry ([why](mods-toolbox.md)).

> Source: [`.claude-plugin/marketplace.json`](../../.claude-plugin/marketplace.json) — validated against [`marketplace.schema.json`](../../scripts/marketplace.schema.json)

### Function-hook plugins: read your tool names back, and fail open

A plugin's own tools are listed as `mcp__<plugin>__<name>`, but the name the engine actually assigned comes back from `$.tool.register`. Hardcoding it breaks a gate that whitelists the tool: if the installed name differs, the gate refuses the very tool it tells the model to call, and the session is locked. Store the returned names and route on them; set the gate only after registration succeeded.

```ts
// BAD — a renamed install denies its own plan tool
const PLAN = 'mcp__mods-toolbox__plan_steps'
// GOOD
tools = { plan: (await $.tool.register(spec)).tool, ... }
```

In `claude plugin test`, the test `$` has no `state` or `store` noun to read back. Spy on writes with an `on('state.set', ...)` hook beneath the plugin, and answer `store.get`/`store.set` yourself: combining `mock.store(on)` with your own `store.set` hook fails the load with `on("store.set") registered twice`.

> Source: [`plugins/mods-toolbox/hooks/clean-view.tsx`](../../plugins/mods-toolbox/hooks/clean-view.tsx), [`plugins/mods-toolbox/tests/clean-view.test.tsx`](../../plugins/mods-toolbox/tests/clean-view.test.tsx)

### Function-hook plugins: share render sites, honour your own off switch

Three review findings on the first function-hook plugin, each a pattern to check at authoring time:

- **Shared sites wrap, they don't replace.** `AbovePrompt` is one band for every mod. A hook that returns only its own tree hides every hook beneath it, even while it is "off". Draw yours and include `await next(e)` in it (`<Box flexDirection="column">{mine}{below}</Box>`); pass `next(e)` alone when you have nothing to add.
- **Off means off for side effects too.** Hiding the UI is not enough: a `turn.start` hook that still schedules a `$.model.complete` call spends the person's money while the feature is disabled. Check the setting before starting background work.
- **The handler enforces the schema.** Don't assume `inputSchema` (`minItems`, `maximum`) is validated before your `tool.call` hook runs; repeat the constraint in the handler, and make it match the deny message.

> Source: [PR #275](https://github.com/rube-de/cc-skills/pull/275) review (coderabbit, codex)
