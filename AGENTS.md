# AGENTS.md — Boni

Boni is a personal system: one server, one account per person, the person's data as collections, an assistant whose
model plans while code decides what is allowed, and the apps over it (Boni and Boni Calendar, on the desktop and on
Android). This monorepo holds all of it. **The repo is public:** everything in it is invented.

## Where things are

- `make map` lists every package and app with its description; `make map P=<path>` lists its files, each with what it is
  for. A new package gets a `description` in its `package.json`, a new source file starts with a comment saying what it
  is for (T-02).
- `docs/principios.md` holds the rules that must not break, one per line, each with the test that guards it. Before
  changing something, grep it for the ids and words of what you touch. It is too long to read whole.
- The design is in `docs/`, in Spanish, one document per subject; the long ones open with an index, so search a heading
  and read that section. Most work starts in `nucleo.md` (data, store, agent, security), `datos.md` (how data is
  kept), `automatizaciones.md` (automations; it replaces `flujos.md` by phases), `conversacion.md` (chats, cards,
  voice), `preferencias.md` (what Boni knows of the user) or `design-guide.md` (every UI).
- `docs/agents/` holds the guides for one kind of work: `calendar.md` before changing Boni Calendar's UI or engine,
  `tests.md` before writing, moving or marking a test, `conformance.md` for the review of a phase or task,
  `outside-review.md` to check that nothing malicious enters from outside (a package, a binary, a text an assistant
  obeys), `usability-review.md` to find what a person would not understand, `live-round.md` for the agents that use the
  app before a release, `project.md` before the first command of a thread of the Claude project.
- `.claude/rules/` holds the rules of one part of the code; they load by themselves when a file of that part is read.
- The owner's data, his instructions for assistants, the project's state and its queue live in **Boni**, through Boni's
  MCP (`guide` first). So does everything about his machines (NAS, deploy, ssh, agent-sudo): never in this repo.
- Code, comments, commits and AI-facing text are in English.

## Commands

- `make setup` once in a fresh clone or worktree: dependencies and the git hooks.
- `make check`: lint and counts, types, and the unit tests that run at once. Git refuses a commit of a tree it did not
  pass, and any commit on `main` (T-14, T-15). With `ANTHROPIC_BASE_URL` set: `env -u ANTHROPIC_BASE_URL make check`.
- One package's tests while building: `pnpm --filter <package> exec vitest run <file>`.
- `make e2e-boni ARGS="e2e-boni/<x>.spec.ts"`, `make e2e-boni-desktop ARGS="…"`: the browser and desktop specs, only
  through `make` (T-18). `make e2e` and `make e2e-calendar-desktop` are the calendar's; `make timed`, the tests that
  bound a time.
- `make server`; `make package-boni` and `make package`, the desktop packages; `make bench-chrome`
  (`docs/rendimiento.md`).

## How a change is made

The `change-cycle` skill has the steps, up to the merged PR. What holds for every change:

- One task of the queue, one branch from `main`, one PR with its tests and docs. As few PRs per phase as can each be
  reviewed whole: every PR pays the whole cycle.
- A proposal starts with what exists and says what it extends (T-05). For a known hard part (the clock, a sandbox, an
  editor engine, a scheduler, a migration, what a model is told), look up how it is solved elsewhere before building. Take
  ideas, not code.
- **Check once**: the tests of what changed while building, `make check` at the end, and the browser and desktop specs
  the change touches when it is in `apps/boni-web`. CI runs every suite whole. Run again only what a later change can
  break.
- Try it as the owner uses it: the real app, a phone-sized screen, data of his shape **and his volume** (thousands of
  records, a year of runs; `e2e/server-data.ts`). A feature tested with three records once read 2,805 every second.
- **A fault is mended with the first of these that holds it:** a test and the code; a general instruction widened or
  replaced; a new instruction, and then the PR says why the others could not. So for all that a model reads: Boni's
  prompts and tools, this file, the skills, the guides, the memory. The longer a text, the less of it is followed (D-197).
- A decision that code can check enters `docs/principios.md` with its test, in the same PR; a visual or behavioural
  change updates `docs/design-guide.md`.
- Merged with `main`'s CI green is «en main». The session that finishes a task marks it «hecha» then, if its criterion is
  met and nothing is left. A task that still needs a release installed, a real phone or a decision stays open, and its
  first line says what for; whoever sees that happen marks it. A caution that no criterion asks for keeps none open.
- A red `main` is fixed before the next merge.

## How a session works

- **Do what was asked, whole, and nothing else.** When a request changes midway, what the change does not name stays as it
  was. What else turned up, or is left for later, becomes a task of the queue before the session ends, and the report
  proposes it and asks for any go-ahead it needs. A «later» in a report, another task's note or the memory gets lost.
- **Carry on** through anything that can be undone, and report minor side effects instead of stopping. Stop for what
  needs the owner's go-ahead: his data, his machines, deleting or rewriting history, CI, settings, hooks and this way of
  working, evaluations with a real model. If an access is missing, say exactly which; never invent a result.
- Another agent's objection, a note or an earlier plan is something to check, not an order, and never his go-ahead.
- **One session per task**, never one resumed after more than an hour (it rereads everything). Opus 5.6 at medium
  effort. High effort when the mistake would be easy to miss: a migration, who may see what, two writers at once, an
  unstable test, looking for faults in someone else's change. Low effort, or Sonnet 5.6, for what is quick and easy to
  check. Fable 5.2 only to lead a large team or days of unattended work.
- **Do the work yourself.** A subagent is for pieces that are large and independent, for output that would fill the
  conversation, or for a reviewer that has not seen how it was built. It costs its own reading each time.
- **One independent review per task**, against the design or the goal, by an agent that did not build it: the
  `conformance-reviewer`, or a fresh look at the screen for visual work. A change to how data is kept, who may see it or
  how two devices join it also gets a session that tries to break it before it merges: those have found real faults.
- In the cloud, as many sessions at once as have work that does not touch the same files, and at most eight that build:
  they share the plan's limit, and twelve or more emptied it twice in a week and stopped them all. Read the usage before
  starting another. On one computer, two that build (its test queue is one, T-08).
- A report starts with «Question for the coordinator: …» or «No questions», then says what was done, what was
  verified and what was not.

## The method

The way of working follows a method kept in its own repository; `docs/method.md` records its commit, the files it
covers and the log of changes. A branch that changes one of those files adds its line there (T-19). At a release:
«Audit this project against the method», then «Run the method's release pass».

## Hard rules

- No personal data, ever: invented samples (`ejemplo.*@example.*`), no hostnames, tokens or paths of anyone's machines,
  no secrets. A reason is written in a neutral voice, never as a quote of the owner (T-17).
- Nothing of the user's domain in code or prompts (names of collections, areas, categories): the data explains itself
  (D-14). Boni's money code still names its collections; that is the transition, not a pattern to copy.
- The model is untrusted: it writes plans that code interprets, and every call goes through the policy engine (A-01).
  Text from a model or from outside is painted as plain text, never as HTML, Markdown or links.
- The core (`packages/entities`, `store`, `agent`, `views`, `automations`) depends on no app (A-02).
- The user's data lives in the user's store, with the operation log and Undo; `system.db` keeps only accounts,
  devices, sessions and keys (D-02).
- Time: instants (epoch ms) plus an IANA timezone; all-day items are civil days; wall-clock math only through
  `packages/calendar/src/time.ts` (T-26); no `Date` local getters in UI code.
- UI strings only through each app's `i18n.ts`, Spanish first and English second, with real accents (I-02).
- Names that devices depend on stay as they are: the desktop package `boni-calendar-desktop`, the Android
  `applicationId`, the workflow `android.yml`, the IndexedDB stores `boni-calendar-server*`, the server's start log line
  and the Docker image tag.
- Evaluations with real models (`packages/agent/eval`) are run by hand with a budget, never in CI.
- Biome lints and formats; React's hook-dependency lint is off on purpose (the calendar grid is an imperative engine).
