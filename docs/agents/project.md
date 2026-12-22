# Working from a Claude project (read before starting or briefing a thread)

Decided 2026-12-09 (task 205): the work is coordinated from a Claude project, one coordinator and one thread per
task, instead of a hand-kept coordinating session with its briefs and its written handoffs (the cost measured on
2026-11-11 was re-reading, `AGENTS.md`, «Sessions and models»). It extends what exists and replaces none of it: a
thread is a session of `AGENTS.md`, the cycle is the `change-cycle` skill, a brief is the `brief-session` skill.
This page is the versioned source of everything that is typed into the project's settings: change it here first,
then paste it there.

## Where each kind of thread runs

The cloud is the default for any task, code included (decided 2026-12-22, task 212; until then a cloud thread changed
documents only). A local thread is only for work that needs the owner's machines. The two do not load the same things, and this repository is public: what CI catches after a push is already published.

| | Local thread (the owner's computer, a worktree each) | Cloud thread |
|---|---|---|
| Loads | `CLAUDE.md`, the skills and agents, the hook of `.claude/settings.json`, the owner's MCP servers | `CLAUDE.md`, the skills and agents; no hook, no permission rules, no `.mcp.json`, no owner's MCP server |
| Git hooks (T-14, T-15, T-17) | after `make setup` | after `make setup`; the image's own git identity is not a noreply one, and the hook refuses the commit until the clone's is set as the refusal says |
| Private kinds of `scripts/counts.mjs` (T-17) | looked for (their hashes are in the clone's git folder, shared by its worktrees) | not looked for: the check says so in one line |
| Test queue (T-08) | the one queue of the computer | its own machine, no queue to wait in |
| The task's note and the owner's instructions | read and written through Boni's MCP tools | the same, if Boni's tools are in the thread's tool list; if not, the brief carries what it needs and the report says so |
| Does | only work that needs the owner's machines, his local tools or his signed-in accounts | any other task: building, running the suites, pushing code, research, design, the conformance review |

In the cloud a thread sets the clone's commit address to a GitHub noreply one and puts Node 24 first on PATH before
`make setup` («State» below).

## The project's instructions

Pasted into the project's settings (its instructions, at most 16,000 characters). A change reaches new threads only.

```markdown
# Boni

Boni is a self-hosted personal system in one public monorepo, the repository attached to this project. Its rules
live in the repository: CLAUDE.md (which loads AGENTS.md), docs/principios.md and docs/agents/project.md. Follow
them; this text only adds what a thread cannot read there.

## Where work happens
- One repository, the attached one, base branch main. Never clone, read or push any other repository of the
  owner's account.
- One thread per task of the owner's queue. Branch tNNN-short-words from main. One pull request per task, titled
  "Task NNN: <what changed, in one sentence>", opened when the local check passes, with auto-merge (squash).
  Nothing is pushed to main.
- The repository is public. Nothing personal goes into code, commits, branch names or pull request text: no names,
  addresses, hostnames or paths of anyone's machines, no quoted words of the owner. Before the first push run
  `git log -1 --format='%ae %ce'`: both must be GitHub noreply addresses. If not, stop and say so.

## Which thread runs where
- Cloud threads (the default): any task, including building, running the suites and pushing code. In the cloud
  container, set the clone's commit address to the GitHub noreply one and put Node 24 first on PATH before
  `make setup`.
- Local threads (the owner's computer, one worktree each): only work that needs his machines, local tools or
  signed-in accounts.
- A thread with Boni's tools in its tool list reads the task's note there first, and writes there what was done. If
  they are not in the list, it says so in its report; it does not work around it.
- Propose threads before starting them. At most four at a time. A thread stops watching its pull request once it is
  merged or closed.

## How a thread checks its own work
- `make setup` once in a fresh clone or worktree, then `make check` before every commit; read its exit code. A
  change to apps/boni-web also runs the specs it touches (`make e2e-boni ARGS="..."`, `make e2e-boni-desktop
  ARGS="..."`); CI runs the whole suites and the timed tests, and both are required to merge (T-25). Heavy tools
  only through make.
- Never go round a hook (`--no-verify`, a changed hooksPath). Never rerun a failed check without reading why.
- A report starts with "Question for the coordinator: ..." or "No questions", then says what was verified and what
  was not.

## When something is missing
Stop and say exactly what is missing: an access, a tool, a file, a network host. Do not simulate it, do not invent
a result, do not work around it. A cloud thread cannot reach the owner's server or machines, except his notes as said
above: if a task needs more, say it must run as a local thread.

## What needs the owner's go-ahead
Merging by hand or around the required checks; a force-push; deleting branches, releases or data; any change to CI,
repository settings, hooks or this way of working; a release; anything on the owner's machines; installing
software; an evaluation with a real model; calling a task done (merged is "in main"; "done" is the owner's word).

## Memory
Save only working preferences and traps met in this project. Decisions and rules belong in the repository
(docs/principios.md, with their test). Nothing personal and nothing about the owner's machines.
```

## The project's settings

- **Repositories:** this one only. No other repository of the account is attached or added by a thread.
- **Models:** the coordinator on Opus (it is always on; its setting has no effort). Threads on Opus, medium effort,
  as `AGENTS.md` says for routine changes; a thread is raised to high, or to the largest model for a design or a
  hard bug, one by one. The repository's agents keep their own (`explorer` on Haiku, `conformance-reviewer` on
  Sonnet). At most four threads at a time: the project has no hard cap, the limit is the instruction above.
- **Connectors, plugins and skills of the account:** none is needed; the skills and agents of `.claude/` load from
  the repository.

## The cloud environment

- **Network access:** «Limited», with package managers allowed. No allowed domain is added: the tests use
  `127.0.0.1`, `localhost` and names reserved for tests.
- **Environment variables and network secrets:** none. Variables are readable by whoever uses the environment, and
  nothing a thread does here needs a secret (the Android signing secrets are CI's, a model key is the owner's).
- **Node:** the whole check passes there with Node 24, CI's. With the image's default, 22, the tests of
  `packages/store` fail (`db.enableDefensive is not a function`). A thread selects 24 before `make setup`.
- **Setup script** (the repository asks for this pnpm in `package.json`. Without the script a thread installs it
  itself and says so):

```bash
#!/bin/bash
set -euo pipefail
npm install -g pnpm@12.8.1
```

## The owner's computer

Local threads need Claude Code 2.1.302 or later and one of: the desktop app's setting that lets claude.ai start
sessions on the computer, with this folder in its list and «Worktree» on; or `claude remote-control --spawn worktree`
left running in this folder. A thread's worktree shares the clone's git folder, so the stamps of
`scripts/commit-rules.mjs` and the private hashes of `scripts/counts.mjs` are its too; it needs its own `make setup`.
It runs only while the computer is awake.

## State

First batch, cloud thread (2026-12-09, a change of documents only, on the account's default environment with no
setup script):

- Its commit reached GitHub with a noreply author and committer, because the git hook refused the image's identity
  first (T-17): in a clone without `make setup` it would not have been refused.
- `make setup` and `make check` ran there: the check passed with Node 24 in 290 seconds and failed with the image's
  default Node 22. `package.json` still says `>=22`.
- It turned on auto-merge (squash) by itself.
- Its commit carried a `Claude-Session` line with the session's address. `attribution.sessionUrl` is now `false` in
  `.claude/settings.json` (T-17). UNVERIFIED: that a cloud thread of a project reads that setting.

First batch, local thread (2026-12-09, task 203, a change of tests; it was started in the folder that holds the clone,
not in the clone, and made its own worktree beside it):

- It reached the owner's notes through his MCP server: it read the task's note before anything else, and wrote there
  and in this task's note what was done, verified and not.
- The session hook of `.claude/settings.json` did not load: a bare `playwright --version` in its worktree reached the
  shell instead of T-18's refusal. What that hook refuses is still forbidden in such a thread, as in a cloud one.
- The git hooks ran in its worktree after its own `make setup`: git's trace shows `pre-commit` at the commit and
  `pre-push` at the push, and the commit went in on the stamp of `make check` (T-15). Its author and committer were
  noreply ones with nothing set by the thread.
- `make check` and `make e2e-boni` went through the one test queue (T-08), which said the machine's load. Neither
  waited: no other worktree was running tests.
- It turned on auto-merge (squash) by itself. The app's Auto-fix could not be turned on: the app did not match the pull
  request's repository to the thread's folders. So nothing woke the thread when the pull request merged, and the
  coordinator, with no access to the repository on GitHub, asked it to read the pull request once. CI was not polled.

Cloud thread that builds code (2026-12-22, task 212, on the image's default setup): `make setup` and `make check` passed
there with Node 24 first on PATH, on a change of `scripts/`, and it committed with a noreply address set in its clone.
UNVERIFIED there: the e2e suites, which that change did not touch.

Still open:

- UNVERIFIED: that the worktrees of two local threads wait in the one test queue (T-08) as two sessions do: only one
  local thread has run.
- UNVERIFIED: that a local thread started in the clone itself loads the session hook and can turn on Auto-fix.
- A cloud thread has no session hook, and its check does not look for the private kinds: it reads its own diff for
  anything personal before the push.
- Not tried on purpose: the desktop suites in the cloud (xvfb, Electron), and the owner's MCP server as a
  connector of his account (it reaches all his data, and `apps/server/src/routes.ts` keeps it tailnet-only, A-03).
