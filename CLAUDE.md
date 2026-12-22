@AGENTS.md

## Threads of a Claude project

A thread of the Claude project is a session in `AGENTS.md`'s terms: one task, one branch, one PR. What the project is
told, where each kind of thread runs and its cloud environment are in `docs/agents/project.md`: read it before the
first command.

- A cloud thread loads this file, `.claude/skills` and `.claude/agents`, but not the hook of `.claude/settings.json`.
  What that hook refuses is still forbidden there: Playwright outside `make` (T-18), `--no-verify`, a changed
  hooksPath, a stamp made by hand (T-14, T-15).
- First command in a fresh clone or worktree: `make setup` (it installs the git hooks). Where it fails, nothing is
  committed.
- The cloud is the default for any task, code included (decided 2026-12-22); a local thread is only for work that needs
  the owner's machines. A cloud thread puts Node 24 first on PATH before `make setup`.
- Every thread reads and writes the owner's notes through Boni's MCP: a local one with its tools, a cloud one the way
  the project's instructions say. Where that fails, its report says so and carries what the task's note needs.
