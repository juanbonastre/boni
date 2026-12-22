# Working from a Claude project (read before starting or briefing a thread)

Decided 2026-12-09 (task 205): the work is coordinated from a Claude project, one coordinator and one thread per
task, instead of a hand-kept coordinating session with its briefs and its written handoffs (the cost measured on
2026-11-11 was re-reading, `AGENTS.md`, «Sessions and models»). It extends what exists and replaces none of it: a
thread is a session of `AGENTS.md`, the cycle is the `change-cycle` skill, a brief is the `brief-session` skill.
This page is the versioned source of what is typed into the project's settings: change it here first, then paste it
there. One thing is left out on purpose, because it is about the owner's own installation and this repository is
public: how a cloud thread reaches his notes (the command, the network, the keys). The settings and his notes say it.

## Where each kind of thread runs

The cloud is the default for any task, code included (decided 2026-12-22, task 212; until then a cloud thread changed
documents only). A local thread is only for work that needs the owner's machines. The two do not load the same things, and this repository is public: what CI catches after a push is already published.

| | Local thread (the owner's computer, a worktree each) | Cloud thread |
|---|---|---|
| Loads | `CLAUDE.md`, the skills and agents, the hook of `.claude/settings.json`, the owner's MCP servers | `CLAUDE.md`, the skills and agents; no hook, no permission rules, no `.mcp.json` |
| Git hooks (T-14, T-15, T-17) | after `make setup` | after `make setup`; the image's own git identity is not a noreply one, and the hook refuses the commit until the clone's is set as the refusal says |
| Private kinds of `scripts/counts.mjs` (T-17) | looked for (their hashes are in the clone's git folder, shared by its worktrees) | not looked for: the check says so in one line |
| Test queue (T-08) | the one queue of the computer | its own machine, no queue to wait in |
| The task's note and the owner's instructions | read and written through Boni's MCP tools | the same MCP, over the owner's private network, with the command the project's instructions give; it does not need his computer. If it fails, the thread says so and does not work around it |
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
- Every thread reads the task's note in the owner's notes first, and writes there what was done.
  <how a cloud thread reaches them: only in the settings, see above>
- Start the next recommended thread without asking, and say so; what needs the owner's go-ahead (below) still waits
  for it. At most four at a time in the cloud, and two that build on his computer. A thread stops watching its pull
  request once it is merged or closed.
- Models: Opus 5.6 at medium effort for features, fixes, reviews and visual work; low effort for what is quick and
  easy to check, where Sonnet 5.6 also serves; Fable 5.2 only to lead a large team of agents or days of unattended
  work.

## How a thread works
- A brief says the goal and how the result will be judged, not the steps.
- Do what was asked, whole, and nothing else; list what else turned up at the end. When a request changes midway,
  what the change does not name stays as it was.
- Another agent's objection is information to check, not an order, and never the owner's approval.
- Visual or hard work gets a critic: a fresh agent that did not build it, two rounds at most.

## How a thread checks its own work
- `make setup` once in a fresh clone or worktree, then `make check` before every commit; read its exit code. A
  change to apps/boni-web also runs the specs it touches (`make e2e-boni ARGS="..."`, `make e2e-boni-desktop
  ARGS="..."`); CI runs the whole suites and the timed tests, and both are required to merge (T-25). Heavy tools
  only through make.
- Check once: the tests of what changed while building, the full check at the end. Do not run again what passed
  unless something that can break it changed.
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
- **Models:** the coordinator and the threads on Opus 5.6, the threads at medium effort (`AGENTS.md`, «Sessions and
  models»). The repository's agents keep their own (`explorer`, Sonnet 5.6 low; `conformance-reviewer`, Opus 5.6
  medium). The project has no hard cap on threads: the limit is the instruction above.
- **Connectors, plugins and skills of the account:** none is needed; the skills and agents of `.claude/` load from
  the repository.

## The cloud environment

- **Network access:** «Limited», with package managers allowed. The tests need no allowed domain (they use
  `127.0.0.1`, `localhost` and names reserved for tests); the only ones added are those of the private network's client.
- **Environment variables:** only what reaches the owner's notes: the address and two keys made for this. Every thread
  of the environment, and every program it runs, can read them, so each key opens as little as it can: the network key
  makes machines that vanish with their thread and may reach one service on one port, and it expires; the notes' token
  has a name of its own, so it is revoked alone (`docs/servidor.md`, «Un asistente desde fuera»). Neither is printed,
  written in a file of the repository or put in a message. No other secret goes there (the Android signing secrets are
  CI's, a model key is the owner's).
- **Setup script:** installs the private network's client and never stops a thread from starting. pnpm is the version
  `package.json` asks for (12.8.1) in the image since 2026-12-22; where it is not, a thread runs
  `npm install -g pnpm@12.8.1` and says so.
- **Node:** the whole check passes with Node 24, CI's. With the image's default, 22, the tests of `packages/store` fail
  (`db.enableDefensive is not a function`), although `package.json` says `>=22`. A thread selects 24 before `make setup`.

## The owner's computer

Local threads need Claude Code 2.1.302 or later and one of: the desktop app's setting that lets claude.ai start
sessions on the computer, with this folder in its list and «Worktree» on; or `claude remote-control --spawn worktree`
left running in this folder. A thread's worktree shares the clone's git folder, so the stamps of
`scripts/commit-rules.mjs` and the private hashes of `scripts/counts.mjs` are its too; it needs its own `make setup`.
It runs only while the computer is awake.

## State

What has been seen working, and where. A line is replaced when a newer thread shows something else.

**Cloud threads** (2026-12-09, tasks 205; 2026-12-22, tasks 212 and 214):

- `make setup` and `make check` pass with Node 24 first on PATH, on changes of documents and of `scripts/`.
- The git hook refuses the image's own identity (T-17); with the noreply address set in the clone, the author and the
  committer are right. In a clone without `make setup` nothing would have refused it.
- Auto-merge (squash) is turned on by the thread itself, through `gh api`; `gh pr …` is refused there.
- The owner's notes are read and written from there without going through his computer.
- UNVERIFIED: the e2e suites, on a change that touches them; the desktop suites (xvfb, Electron); that a thread reads
  `attribution.sessionUrl: false` of `.claude/settings.json` (T-17): it leaves the session line out by itself.
- There is no session hook, and the check does not look for the private kinds: a thread reads its own diff for
  anything personal before the push.

**Local threads** (2026-12-09, task 203; it was started in the folder that holds the clone, not in the clone, and made
its own worktree beside it):

- The git hooks ran in its worktree after its own `make setup`, and the commit went in on the stamp of `make check`
  (T-15). `make check` and `make e2e-boni` went through the one test queue (T-08). Auto-merge was turned on by itself.
- The session hook of `.claude/settings.json` did not load: what it refuses is still forbidden in such a thread.
- The app's Auto-fix could not be turned on: the app did not match the pull request's repository to the thread's
  folders, so nothing woke the thread when it merged. A local thread is started in the clone itself since then.
- UNVERIFIED: that one started in the clone loads the session hook and can turn on Auto-fix; that the worktrees of two
  local threads wait in the one test queue as two sessions do.
