# AGENTS.md — Boni

Boni is a personal system: one server, one account per person, the person's data as collections, an assistant whose
model plans while code decides what is allowed, and the apps over it (Boni and Boni Calendar, on the desktop and on
Android). This monorepo holds all of it. **The repo is public:** everything in it is invented.

Before a big step read `docs/principios.md`: the rules that must not break, each with the test that guards it.
Design, in Spanish: `docs/nucleo.md` (the core: data, store, agent, security), `docs/clases.md` (collections as
classes), `docs/contexto.md` (what is written and what is computed for agents), `docs/extensiones.md` (extensions),
`docs/conversacion.md` (the conversation: chats, cards, surfaces, assistants, voice), `docs/correo.md` (mail: how it is
read, tested and improved), `docs/preferencias.md` (what Boni knows and learns of the user, and where each thing lives),
`docs/fiabilidad.md` (decisions by confidence and cost: do, ask or nothing), `docs/flujos.md` (flows as data, F1–F6),
`docs/sistema.md` (Boni as a system of flows: the map, one list of actions for the app, the AI and the MCP, extensions
as packages, pages with values, Boni over the screen; F7–F13), `docs/automatizaciones.md` (decided 2026-11-15, built by
phases: flows remade as «Automatizaciones», a graph of steps that pass rows, with expressions, code and connections to
collections, in the editor and inside pages; F14–F19), `docs/datos.md` (decided 2026-12-01, nothing built: how Boni
keeps its data; D1–D7), `docs/design-guide.md` (every UI). Code, comments, commits and AI-facing text are in English.

## Where things are

- `make map` lists every package and app with its description; `make map P=<path>` lists its files, each with the first
  sentence of the comment it starts with. Nothing here lists folders by hand (T-02): a new package gets a
  `description` in its `package.json`, a new source file starts with a comment saying what it is for.
- Procedures as skills (`.claude/skills/`, `/` in the message box): the cycle up to the PR, the review, the release, a brief.
- Working on Boni Calendar's UI or its engine (`apps/calendar-web`, `packages/calendar`): read `docs/agents/calendar.md` first.
- Writing, moving or marking a test: read `docs/agents/tests.md` first (its kind, its pass, what checks it; T-23).
- The owner's data, his instructions for assistants, the project's state and its queue live in **Boni**, through Boni's MCP
  (`guide` first). So does everything about his machines (NAS, deploy, ssh, agent-sudo): never in this repo.

## Commands (Makefile)

- `make setup` installs (git hooks too) · `make check` lints, holds counts that only go down (T-16, T-17, T-26),
  type-checks and runs the unit tests that run at once (T-25: the timed ones, `make timed`, and the whole e2e suites are CI's, and a branch of documents only gets a short check. Git refuses a commit on `main` or of a tree it did not pass, T-14, T-15; with `ANTHROPIC_BASE_URL` set: `env -u … make check`) · `make map`
- `make e2e` (Playwright on the system Chrome) · `make e2e-boni` (Boni's only) · `make e2e-boni-desktop` and
  `make e2e-calendar-desktop` (the real desktop apps, on a virtual screen; `E2E_SCREEN=real` on this one). The e2e
  targets and `make check`'s tests wait in one queue shared by every worktree, in arrival order, saying who holds it
  (T-08, T-09): a hook refuses `playwright` run by hand (T-18); `ARGS` passes spec files to a single-suite target
- `make package-boni` (Boni's desktop `.deb`) · `make package` (Boni Calendar's `.deb` and AppImage) · `make server`
- `make bench-chrome` / `make bench-electron`: the calendar grid's smoothness (`docs/rendimiento.md`)

## How a change is made

One cycle per task, one release per batch (decided 2026-11-03, after a day of ten PRs, five desktop versions and six
deploys in which the same click was fixed twice):

1. **A task first.** Every piece of work is a task of the queue (in Boni, the project's tasks: its first line says the
   state and the criterion of done, what the owner will see). At most one task «Ahora». What the owner asks while trying things
   goes into the queue and is prioritised, never answered with one PR per sentence.
2. A branch from `main`; nothing is pushed to `main` directly. One PR per task, with its tests, docs and principle. A
   phase's plan splits it into as few PRs as can each be reviewed whole, never more only to keep one small: every PR
   pays the whole cycle (check, suites, CI, review, the coordinator's check); the conformance review (item 4) stays once
   per phase or task (decided 2026-11-17: development had become slow, error-prone and costly; F14d went out in 13 PRs).
3. `make check && git commit && git push` (a failure stops the chain), then a PR. The moment it is opened, turn on
   auto-merge (`gh pr merge --auto --squash`) and the app's Auto-fix, without asking (decided 2026-11-11: nobody
   waits on this): it merges when CI is green (with Android changes, also the APK build), and a failing CI
   wakes the session to fix it on its branch; never poll CI. While CI runs, go on with the next thing. Before saying a
   check passed, read the exit code of the command that ran it (a line in the background ends with its last
   command's: on 2026-11-05 a failed `make check` was reported as passing). Its lint (format included) and typecheck
   run before its tests wait in the queue (T-08); still, run `pnpm format` and the package's `typecheck` first, so no
   queue turn goes to them (2026-11-17: one session lost two turns of `make check` to formatting). A PR never edits
   `CHANGELOG.md`: its line for the next release goes in a fragment of its own, `changelog/<task>-<words>.md` (its
   shape: `changelog/README.md`; a PR with nothing to say leaves none), and `make check` refuses the branch otherwise
   (T-20). **`main` is merged into a branch only when GitHub reports the PR as conflicting**, or when the coordinating
   session says a new repo-wide check has landed that the branch must pass (2026-11-15: two green PRs left `main` red
   that way): `main`'s protection does not ask for an up-to-date branch, and each merge costs a whole `make check`
   (T-15; task 197: 14 merges of `main` in 11 PRs, the usual conflict `CHANGELOG.md`).
4. **«En main» is not «hecha»** (decided 2026-11-05, task 64, measures C and D, after phases F1–F6 were called done
   with points of their design missing):
   - Before a phase or task is called finished (its PR, the design's phase table, the CHANGELOG), an agent that did
     not build it compares the design's section with the change, point by point: done, partly, missing. Its table
     goes in the PR; what is missing goes in the PR's changelog fragment and into the queue. How: `docs/agents/conformance.md`.
   - A PR that changes a screen carries the table «What can go wrong» (T-27): eight rows, each a test that runs or why
     not (decided 2026-12-22, task 212, after a testing campaign found 553 problems, 345 against a written rule).
   - A design with numbered rules (`docs/automatizaciones.md`) says each rule's phase and state and each phase's
     «Estado», and `make check` holds them to the tests (T-10; `make rules` lists what is left): a phase's first PR
     brings one pending test per rule, the rule's id in its name, and a rule is «hecho» only with a test that runs.
   - Merged with CI green (T-13: «passed on this exact tree, here or on the PR»), a phase or task is «en main». The owner
     gets no list of things to try (2026-11-11: he tries the whole app when ready): a task whose only thing left is his
     trial leaves the queue as hecha, its state «en main; el dueño la prueba con la app entera». Only something important
     (it changes his data, or its shape is in doubt) is named for him to try, in its task and its changelog fragment.
5. Every change to `apps/boni-web` ships in a new desktop version: `apps/boni-desktop/package.json` must be newer
   than the last release's version in `CHANGELOG.md` (CI refuses the change otherwise, I-05); the same for
   `apps/calendar-web` and `apps/calendar-desktop/package.json`. **Bump once per batch**: the first PR of the batch
   that touches a web app bumps it, the rest leave it. `make package-boni` / `make package` and
   `make e2e-boni-desktop` at the release.
6. **A release per batch**: versions, packages and the deploy go out together, at the end of a day or when the owner asks;
   `CHANGELOG.md` gets one entry per release saying what he can try and what each app needs (server, desktop, APK):
   `node scripts/changelog.mjs collect "<heading>"` writes the batch's fragments into it and removes them (T-20).
7. A visual or behavioural change updates `docs/design-guide.md` in the same PR. Build it directly and let the owner try it
   in his app; a mockup with the real app only when the shape of a screen or a flow is in doubt (I-13). The main
   screens have reference captures, made by the «screens» workflow (I-07).
8. A decision of the owner's that code can check enters `docs/principios.md` with its test, in the same PR.
9. Before designing something new, find what already does something like it (`docs/preferencias.md`, `docs/contexto.md`,
   `make map`, a search) and extend it: a proposal starts with what exists and says what it extends (T-05). A design,
   and a brief for a piece with a known hard part (tests tied to the clock, a sandbox, an editor engine, a scheduler,
   a migration), also first looks up how that problem is solved elsewhere and names the approach it takes and its
   pitfalls, in the design doc or in the PR's «What each builder must know». A builder that fails twice on the same
   thing searches before a third try and says in its PR what it took from it. Ideas only: nobody else's code or texts
   are copied (decided 2026-11-17: many of these problems are already solved elsewhere, and better planning and
   research avoids fighting the code over avoidable errors; two whole tasks, 134 and 143, went to tests tied to
   the clock). Every design, and each phase's section, says «Cuando falla» (`docs/agents/conformance.md`, T-27).
10. Test it the way the owner uses it before asking him: the real desktop app (`make e2e-boni-desktop`), the server locally with
   the built web app, phone-sized viewports, typing at a person's pace where timing matters, and **data shaped like
   his** (generated ids, his collections' keys and names: `e2e/server-data.ts`, `seed.test-util.ts`), never only the
   stubs, **and his volume** (thousands of records, a year of runs): anything the apps ask every second or on every
   request is timed with it before it ships (A-15; 2026-11-03, «Separar por» was tested with three records and read
   all 2,805 of his every second). On his screen, capture only the app window and delete the captures afterwards. Say what you verified and
   what you could not. Nothing that does not run in CI counts as tested: a test outside CI rots (the calendar
   desktop's peek test did, 2026-10-23 to 2026-11-03); an unstable test is quarantined with its task, never rerun
   and forgotten. **Before a PR that touches `apps/boni-web`, run here the specs of `e2e-boni` and `e2e-boni-desktop`
   it touches** (`ARGS`; after a rename or a move, every spec that names the old name: four CI rounds were lost to that
   on 2026-11-04). CI runs both suites whole, in parts, and the timed tests, all required (T-21, T-25; 2026-12-09, task 206).

## Sessions and models

Decided 2026-11-11, after one session building one task, on the largest model, spent 40 % of the week's quota in a
day (533 calls for five messages, context near a million; the cost was re-reading, not test output).

- **One session per task**: a new session in its own worktree, never a big one resumed after more than an hour's pause.
  A session that coordinates others never reads code: it briefs them and checks their results.
- **At most two sessions build at the same time** (decided 2026-11-17, with the rules of items 2, 3 and 9 above: five
  sessions at once took the five-hour usage window from 21 % to 62 % in twenty-five minutes and to 78 % in
  thirty-eight). The test queue is one (T-08), so a third builder mostly waits and pays for each wake-up; a design
  session on the largest model counts as one. Before starting a session, the coordinating one reads the plan's usage.
- **Model and effort per role**: Opus high to build, medium for routine changes; Haiku low to explore (the `explorer`
  agent); Sonnet high to review (the `conformance-reviewer` agent, one round); Fable only to design a phase or for a
  hard bug. Every subagent call names its model; every file in `.claude/agents/` declares `model` and `effort` (T-06).
- Context compacts at 250k tokens (`autoCompactWindow`, a user setting). Don't rerun a suite whose output you have.
- A session's report starts with «Question for the coordinator: …» or «No questions» (the method's M-34); the rule
  whole, with when the coordinator answers it itself, lives in the owner's instructions (Boni's MCP, `guide`).

## The method

The owner's way of working, written as a method in its own repository (`../metodo` from the main checkout), is
recorded here in `docs/method.md`: its commit, the way-of-working files, the «Changes» log and the last audit. A branch
that changes one of those files adds its line under «Changes» (`make check` refuses it otherwise, T-19). At a release
say «Audit this project against the method», then «Run the method's release pass» (the method's `procedures/audit.md`
and `procedures/sync.md`): the release's PR does not pass `make check` until «Last audit:» names it.

## Hard rules

- No personal data, ever: invented samples (`ejemplo.*@example.*`), no hostnames, tokens or paths of the owner's machines,
  no secrets.
- A decision's reason is written in a neutral voice (rule, date, ids, cause), never the owner's words quoted or a
  decision dated in his name: his words stay in Boni (decided 2026-12-04, task 190; T-17).
- Nothing of the user's domain in code or prompts (names of collections, areas, categories): the data explains itself
  (D-14). Boni's money code still names its collections; that is the transition, not a pattern to copy.
- UI strings only through each app's `i18n.ts`, Spanish first and English second, with real accents (I-02).
- Time: instants (epoch ms) plus an IANA timezone; all-day items are civil days; wall-clock math only through
  `packages/calendar/src/time.ts` (elsewhere a count that only goes down, T-26); no `Date` local getters in UI code.
- The model is untrusted: it writes plans that code interprets, and every call goes through the policy engine (A-01).
  Text from a model or from outside is painted as plain text, never as HTML, Markdown or links.
- The core (`packages/entities`, `store`, `agent`, `views`, `automations`) depends on no app (A-02).
- Server: every route is listed in `apps/server/src/routes.ts` and is tailnet-only unless made public on purpose
  (A-03). Node only strips types there, so no parameter properties or enums in the files it loads (`write.test.ts`).
  Files and copies are streamed, never read whole into memory (the container's memory is capped). Every download made on
  someone's behalf goes through `@boni/net`.
- The user's data lives in the user's store, with the operation log and Undo; `system.db` keeps only accounts,
  devices, sessions and keys (D-02).
- Names that devices depend on stay as they are: the desktop package `boni-calendar-desktop` (its userData folder and
  the `.deb`), the Android `applicationId`, the workflow `android.yml` (its run number plus a repository variable is the versionCode, A-50), the
  IndexedDB stores `boni-calendar-server*`, the server's start log line and the Docker image tag.
- Boni Android's `Net.kt` (`Paths.apiRequest`) and Boni desktop's `paths.cjs` allow the same paths: a new API the app
  uses goes into both.
- A test that bounds time reads its clock from `@boni/pace` (`clock()`, `cpu()`) and checks it with `under(ms, bound,
  kind)`, widened by the machine's load right then; over it, it fails only in CI (or with `BONI_PACE_STRICT=1`) and is
  said and counted elsewhere (T-11). A package's vitest limits come from `timeouts()` and fail everywhere.
- Evaluations with real models (`packages/agent/eval`) are run by hand with a budget, never in CI.
- Biome lints and formats; React's hook-dependency lint is off on purpose (the calendar grid is an imperative engine).
