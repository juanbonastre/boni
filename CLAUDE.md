@AGENTS.md

## Threads of a Claude project

A thread of the Claude project is a session in `AGENTS.md`'s terms. Read `docs/agents/project.md` before the first command.

- A cloud thread does not load the hook of `.claude/settings.json`. What it refuses is still forbidden there: Playwright
  outside `make` (T-18), `--no-verify`, a changed hooksPath, a stamp made by hand (T-14, T-15).
- In the cloud, put Node 24 first on PATH before `make setup`. Installing what the checks need in the thread's own
  container needs no go-ahead.
- Every thread reads and writes its task's note through Boni's MCP: a local one with its tools, a cloud one the way the
  project's instructions say. Where that fails, its report says so and carries what the note needs.
