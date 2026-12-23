# The omp catalog lists only plugins that support omp

omp reads `.omp-plugin/marketplace.json` when it exists and then ignores `.claude-plugin/marketplace.json`. We ship a hand-written `.omp-plugin/marketplace.json` that lists only the plugins with Host support on omp, so omp users never install a plugin that loads and then does nothing (hooks, the Workflow engine and Claude Code UI mods don't run on omp). Being listed in the omp catalog is the record of omp support. `scripts/validate-plugins.mjs` fails when an omp entry is missing from the Claude catalog or differs from it in any shared field, and semantic-release bumps `version` in both catalogs, so nobody edits a version by hand.

## Considered Options

- **Claude catalog only**: omp falls back to it. Rejected because every plugin, including the Claude Code only ones, would show up on omp.
- **Generate the omp catalog from a host field in the Claude catalog**: rejected because `scripts/marketplace.schema.json` forbids extra fields and Claude Code may reject unknown entry fields.
- **A separate `hosts.json` feeding a generator**: rejected as a third file recording what the omp catalog already records.
