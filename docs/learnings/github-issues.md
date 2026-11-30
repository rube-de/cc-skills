## GitHub Issue Integration in Agent Teams

### Bridging hooks and prompts with state files

Hooks receive only the tool_input JSON (e.g., `team_name`), not the user's original `$ARGUMENTS`. When a workflow needs data from arguments at hook time, the prompt-level workflow must write a state file **before** the hook fires.

**Pattern**: Prompt writes `.dev/cdt/<branch-slug>/.cdt-issue` → TeamCreate hook reads it → triggers `sync-github-issue.sh`

All CDT state is branch-scoped under `.dev/cdt/<branch-slug>/` (where `<branch-slug>` = branch name with `/` → `-`). This prevents cross-branch contamination — running `/cdt:plan-task` on a new branch won't find stale state from a previous issue's branch.

**Key decisions**:
- Branch-scoped directory (`.dev/cdt/<branch-slug>/`) holds all 3 state files: `.cdt-issue`, `.cdt-team-active`, `.cdt-scripts-path`
- `.cdt-team-active` is cleaned on TeamDelete; `.cdt-issue` and `.cdt-scripts-path` persist for Wrap Up
- `/full-task` and `/auto-task` Wrap Up cleans up the entire branch directory: `rm -rf ".dev/cdt/<branch-slug>"`
- `sync-github-issue.sh` runs in background (`&`) on `start` to avoid blocking team creation
- All GitHub API calls are best-effort (`|| exit 0`) — never block the main workflow

> Source: [PR #41](https://github.com/rube-de/cc-skills/pull/41) — CDT GitHub issue integration via `sync-github-issue.sh` + `track-team-state.sh` bridge

### GitHub Projects v2 requires GraphQL

REST API doesn't support project board operations. The `sync-github-issue.sh` script uses three GraphQL queries:
1. Find issue's project items (issue → projectItems)
2. Get the Status field and its options (project → field → options)
3. Update the field value (mutation)

The script uses jq regex patterns (`in.progress`, `in.review`) for case-insensitive matching against common project column naming conventions ("In Progress", "in-progress", "In progress").

> Source: [GitHub Projects v2 API docs](https://docs.github.com/en/graphql/guides/managing-project-items)
