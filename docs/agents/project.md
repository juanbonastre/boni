# Working from a Claude project (read before starting or briefing a thread)

The work is coordinated from a Claude project: one coordinator, and one thread per task. A thread is a session of
`AGENTS.md`, the cycle is the `change-cycle` skill, a brief is the `brief-session` skill.
This page is the versioned source of what is typed into the project's settings: change it here first, then paste it
there. One thing is left out on purpose, because it is about the owner's own installation and this repository is
public: how a cloud thread reaches his notes (the command, the network, the keys). The settings and his notes say it.

## Where each kind of thread runs

The cloud is the default for any task, code included. A local thread is only for work that needs the owner's machines.
The two do not load the same things, and this repository is public: what CI catches after a push is already published.

| | Local thread (the owner's computer, a worktree each) | Cloud thread |
|---|---|---|
| Loads | `CLAUDE.md`, the skills and agents, the hook of `.claude/settings.json`, the owner's MCP servers | `CLAUDE.md`, the skills, agents and rules; no hook, no permission rules, no `.mcp.json` |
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

Boni is a self-hosted personal system in one public monorepo, the repository attached to this project, base branch
main. Its rules live in the repository: CLAUDE.md loads AGENTS.md, and docs/agents/project.md says how a thread runs.
Follow them. This text only adds what a thread cannot read there.

## Before the first command
- Attach the repository. Never clone, read or push any other repository of the owner's account, except the one of the
  way of working, for a change to it or a release's pass.
- In the cloud container, set the clone's commit address to the GitHub noreply one, put Node 24 first on PATH, then
  run `make setup`.
- Read the task's note in the owner's notes, and write there what was done.
  <how a cloud thread reaches them: only in the settings, see above>

## The repository is public
No names, addresses, hostnames or paths of anyone's machines, and no quoted words of the owner, in code, commits, branch
names or pull request text. Before the first push run `git log -1 --format='%ae %ce'`: both must be GitHub noreply
addresses. If not, stop and say so.

## Threads
- One thread per task of the owner's queue, on branch tNNN-short-words, with one pull request titled "Task NNN: <what
  changed, in one sentence>" and auto-merge (squash) on. A thread stops watching it once it is merged or closed.
- A thread marks its task done once it is in main and nothing is left. One that needs a real phone, an installation or a
  decision stays open and says what for.
- The cloud is the default for any task. A local thread is only for work that needs the owner's machines, local tools or
  signed-in accounts.
- Start the next recommended thread without asking, and say so. How many at once, and which model and effort: AGENTS.md,
  "How a session works".

## What needs the owner's go-ahead
- Merging by hand or around the required checks, and a force-push.
- Deleting branches, releases or data.
- Changing CI, repository settings, hooks or this way of working.
- Anything on the owner's machines, installing a release there included. A thread installs what it needs in its own
  container without asking.
- An evaluation with a real model.

Anything else that can be undone does not wait: finish it, and report minor side effects instead of stopping. Publishing a
release with its checks green does not wait either; tell him. For a product choice that is easy to change later, take
the recommended option and say which.

If an access, a tool, a file or a network host is missing, say exactly which and go on with what does not need it. Never
simulate it or invent a result.

## Memory
Working preferences and traps met in this project, one file per subject. Decisions and rules belong in the repository
(docs/principios.md, with their test). Nothing personal and nothing about the owner's machines.
```

## The project's settings

- **Repositories:** this one only. A thread that changes the way of working, or runs the method's pass, attaches the
  method's too («The method», `docs/method.md`); no other of the account is attached or added.
- **Models:** the coordinator and the threads on Opus 5.6, the threads at medium effort (`AGENTS.md`, «How a session
  works»). The repository's agents keep their own (`explorer`, Sonnet 5.6 low; `conformance-reviewer`, Opus 5.6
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
- **Setup script:** installs the private network's client and never stops a thread from starting. pnpm is in the
  image since 2026-12-22, and fetches by itself the exact version `package.json` asks for; where it is not, a thread
  runs `npm install -g` with that version and says so.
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
