# The method this project follows

Method: metodo at fa27492 (set up 2026-12-04)
Last audit: 2026-12-04 · method fa27492 · release 2026-12-04 (fifty-fourth) · 37 done, 3 partly, 0 missing, 0 does not apply

The method is the owner's way of working written as text: numbered practices (M-01 to M-40), each with its rule, its
why, the layer that imposes it and the fact that checks it, plus the audit and the procedures to start a project and
keep it current. It is a git repository cloned beside this repository's main checkout (`../metodo` from there; its
name is a working name). Nothing in `make check` or CI reads it: they read this file, through `scripts/method.mjs`
(`docs/principios.md`, T-19). `node scripts/method.mjs --report` prints what the check looks at.

Its procedures are asked for with a sentence, not a command:

- «Audit this project against the method»: the session reads the method's `procedures/audit.md` and `PRACTICES.md`.
- «Run the method's release pass»: at a release, after the audit, the session follows its `procedures/sync.md`.

## Does not apply

None.

## Way-of-working files

A branch that changes one of these adds a line under «Changes»; `make check` refuses it otherwise (M-38).

- `AGENTS.md`, `CLAUDE.md`
- `.claude/**`
- `docs/agents/**`
- `Makefile`
- `scripts/git-hooks/**`
- `scripts/commit-rules.mjs`, `scripts/claude-hook.mjs`, `scripts/queue.mjs`, `scripts/counts.mjs`,
  `scripts/map.mjs`, `scripts/design-rules.mjs`, `scripts/ci-plan.mjs`, `scripts/method.mjs`,
  `scripts/changelog.mjs`
- `changelog/README.md`
- `.github/workflows/**`
- `packages/pace/**`

## Changes

Newest last, one line per change: `- YYYY-MM-DD · project|method · <files, comma-separated> · <one sentence>`.
`project`: it only makes sense here. `method`: the next project should have it too; the sentence says the rule and,
after a semicolon, why. When in doubt, `method`. A folder ending in `/` covers every file under it. A `method` line gets
` · sent <method commit>` at the release that takes it to the method (`procedures/sync.md`).

- 2026-12-04 · method · scripts/method.mjs, .github/workflows/ci.yml · `make check` refuses a branch that changes a way-of-working file without its line here, and a branch that adds a release whose audit «Last audit:» does not name, judging a branch against its merge-base with main (CI's `check` fetches main's history for it); the method's M-37 to M-39 had no code, and checks that run in CI cannot read the method's folder · sent 2ba7d18
- 2026-12-04 · method · AGENTS.md · the section «The method» points to this file and to the sentences that ask for the procedures, and a line says where the report's rule lives (M-34, M-40); a written practice has to be where the audit looks for it · sent 2ba7d18
- 2026-12-04 · method · scripts/changelog.mjs, changelog/README.md, AGENTS.md, .claude/skills/, docs/agents/conformance.md · a pull request leaves its changelog line in a fragment of its own that the release collects, `make check` refuses a branch that writes the changelog without a release, a release that leaves fragments and a malformed fragment, and `main` is merged into a branch only on a conflict GitHub reports or a new repo-wide check; 14 merges of `main` in 11 pull requests each repeated the whole check, most for a conflict on the changelog alone · sent 56a82ae
- 2026-12-04 · project · scripts/ci-plan.mjs · main's CI counts the changelog fragments as documents, so a merge of documents and fragments alone runs no browser suite
- 2026-12-04 · method · .github/workflows/ci.yml, scripts/ci-plan.mjs, scripts/e2e-shards.mjs · a long e2e suite runs split across several CI machines, one worker each, its spec files balanced by their measured minutes, and the required gate is green only when every part of every suite asked for passed, naming the failed specs and parts; one machine per suite made every pull request wait 19 minutes for Boni's suite while `check` took 8 · sent fa27492
- 2026-12-04 · method · scripts/commit-rules.mjs, scripts/counts.mjs · a commit is made and pushed only with a GitHub «noreply» author and committer and nothing personal or secret in its message, and a pull request's title and body are checked in CI like a tracked file (T-17); a pushed commit and a pull request body stay public for good, and rewriting git's history does not clean them · sent fa27492
- 2026-12-04 · project · .github/workflows/android.yml, .github/workflows/boni-android.yml, AGENTS.md · each Android build is numbered by its run number plus a repository variable (A-50), so the phone keeps updating from a new repository whose runs start at 1
- 2026-12-04 · method · packages/pace/, scripts/counts.mjs · a test runs in the serial lane only when it is marked one by one, for a reason code can check (it bounds a time, and fails if it checked none) or a reason written beside it, whose number only goes down; the rest of its file runs in parallel, and no runner retries a test; marking whole files had put most of the check's time into the serial lane, for tests that bounded nothing · sent fa27492
- 2026-12-04 · method · docs/agents/tests.md, AGENTS.md, .claude/skills/ · a written criterion for designing a test (the cheapest kind that would fail, parallel by default, independent of order and lane, data of the user's shape and volume, time through one module, how long it may take, quarantine with its task, nothing outside CI counts), each rule with its reason and the fact that checks it, the rest named as review; without it each session wrote and placed its tests its own way, and the slow lane grew with them · sent fa27492
- 2026-12-04 · method · AGENTS.md, scripts/counts.mjs, docs/agents/, packages/pace/src/index.ts, .github/workflows/boni-android.yml · the reason of a decision is written in a neutral voice (its rule, date, ids and the fact that caused it) without quoting the owner or dating a decision in his name, and `make check` counts such a quote at 0 in the tree, the commit messages and a pull request's text; a public repository should not carry a person's words, and a record that states the reason reads the same to anyone · sent fa27492
- 2026-12-04 · project · packages/pace/package.json · every package of the repository carries the license's SPDX id, `AGPL-3.0-or-later`, the one in `LICENSE`, so a package read alone says under which terms it may be used
- 2026-12-04 · project · CHANGELOG.md, docs/method.md · the pull-request numbers (`#NNN`) cited in this repository's documents, up to and including the fifty-fourth release (2026-12-04), belong to the repository's earlier history, kept as a private archive, and do not resolve in the public repository, which starts from this release's tree in one commit
- 2026-12-04 · method · .github/workflows/, .github/actions/, scripts/ci.test.mjs · every action a workflow uses is pinned to a full commit SHA with its version in a comment, every workflow's token reads only the code by default, a job adds only the scopes it uses, and the one that publishes a release is its own job, the only one that may write, with no build and no secret; a tag can be moved to other code without the repository changing, and a token that can write, in a job that runs a build's third-party code, can be taken by it
- 2026-12-09 · method · CLAUDE.md, docs/agents/project.md, .claude/skills/change-cycle/SKILL.md, .claude/skills/brief-session/SKILL.md, docs/method.md · the work is coordinated from a Claude project whose threads are the sessions of the instruction file: threads on the owner's computer build and push, cloud threads read and change documents only until a first batch shows the whole check runs there, and the project's instructions, settings and environment are versioned in the repository and pasted from it; a cloud thread loads neither the session hook nor the owner's notes and the repository is public, and a hand-kept coordinating session paid for re-reading its own handoffs
- 2026-12-09 · method · .claude/settings.json, docs/agents/project.md · a commit made by a session carries no link to that session, and the page of the Claude project says what its first cloud thread showed (the image's git identity is refused by the git hook until it is a noreply one, and the whole check passes there only with CI's Node); the history is public and the link opens only for the owner
- 2026-12-09 · project · docs/agents/project.md · the page of the Claude project says what its first local thread showed: started in the folder that holds the clone, it did not load the session hook and could not turn on Auto-fix, while the git hooks, the noreply identity, the one test queue and auto-merge held
- 2026-12-09 · project · packages/pace/src/suite.test.ts · the parallel pass runs every package's tests at once, in no order of dependencies (`pnpm -r --no-sort`): in order, the longest package waited for all the others and then ran alone (117 s against 85 s measured, task 206)
- 2026-12-09 · method · Makefile, .github/workflows/ci.yml, scripts/ci-plan.mjs, packages/pace/src/suite.test.ts, AGENTS.md, docs/agents/project.md, docs/agents/tests.md, .claude/skills/change-cycle/SKILL.md · the local check runs only what answers in a couple of minutes (lint, types, the tests that run at once), the tests that bound a time and the whole e2e suites run in CI on machines of their own and the required check reads them, and a change of documents only runs the lint and the tests that read documents; a pull request waited for the serial pass inside the longest job and every session paid it again before each commit, with the whole suites before each pull request (T-25, task 206)
- 2026-12-09 · method · .github/workflows/ci.yml · the calendar's e2e suite runs in two parts in CI, as Boni's do, and Boni's longest spec file is two: no job of a run is bound by one long suite or one long file (T-21, task 206)
- 2026-12-22 · method · docs/agents/conformance.md, .claude/agents/conformance-reviewer.md, .claude/skills/, AGENTS.md · every design, and each phase of one, carries «Cuando falla» with five entries (limits, errors, conflict, empty, mobile: what the person sees and what happens to the data), every pull request that changes a screen carries a table of eight fixed rows of what can go wrong, each a test that makes the failure happen and checks what the person sees or why the diff makes it impossible, and the conformance review checks both row by row, quoting the test's lines (T-27, task 212); a testing campaign found 553 problems, 345 of them against a written rule, because each agent tested against its own design and the rules of the interface were checked by eye
- 2026-12-22 · method · scripts/counts.mjs, AGENTS.md · the accessibility rules the linter keeps off and hand-made date arithmetic outside the one time module are counts per file that only go down, and a silencing comment counts as a finding (T-26, task 212); rules checked by eye were broken hundreds of times in one testing campaign, and a count catches each new break where it is written
- 2026-12-22 · method · CLAUDE.md, docs/agents/project.md, .claude/skills/change-cycle/SKILL.md, .claude/skills/brief-session/SKILL.md · a thread runs in the cloud by default, code included, up to four at a time, one on the owner's computer only for work that needs it, and a thread uses the notes if their tools are in its list and says so if not; the whole check passes there, and the documents still limited the cloud to documents (task 212)
- 2026-12-22 · method · AGENTS.md, .claude/agents/, .claude/skills/, docs/agents/ · the model and effort of each role follow the vendor's guide to the current model (one model at medium effort for nearly everything, low effort for what is quick to check, the largest only to lead a large team), and an agent names its model by its full id (T-06, task 214); an alias can resolve to the earlier version, and the old table spread the work over models that no longer fitted
- 2026-12-22 · method · AGENTS.md, .claude/skills/brief-session/SKILL.md, .claude/skills/change-cycle/SKILL.md, docs/agents/project.md · a session checks once (the tests of what changed while building, the whole check at the end), does what was asked and lists the rest, treats another agent's objection as information and never as the owner's word, gets a critic of two rounds for visual or hard work, and is briefed with the goal and how it will be judged, not the steps (task 214); the current model over-checks by default and plans its own steps better than a brief does
- 2026-12-22 · project · AGENTS.md, CLAUDE.md, docs/agents/project.md, .claude/skills/brief-session/SKILL.md · up to four sessions at a time in the cloud and two builders on one computer, the next recommended thread starts without asking, and a cloud thread reaches the owner's notes by itself, over his private network, in a way only the project's settings and his notes describe (task 214)
- 2026-12-22 · project · docs/agents/calendar.md · the calendar's rules name the route that saves a calendar's name and properties, and say that «Descripción» shows only where the mapping has a place for it; what the page said had become incomplete with task 210
- 2026-12-22 · project · docs/agents/calendar.md · what the calendar's queue does when the server refuses one of several waiting changes, what a logout takes off the device, and that a write that changes the schema is told to every open device
- 2026-12-22 · project · docs/agents/calendar.md · two times on a clock become an event through `timedSpan`, a toast's «Deshacer» goes with its step, and an event deleted elsewhere while it is open is kept in `lost` (task 216)

## Last audit

The audit of the fifty-fourth release, in full, by the `conformance-reviewer` agent (one round) on this repository's
commit `44e0364b` (#607, CI green on it), against the method's `0ecbb75`. Full and not the release audit: more than ten
rows were reopened (`AGENTS.md` and `scripts/counts.mjs` are named by «Changes» lines since the last audit), and the
method had moved since `5fcff06` (`0ecbb75`: a procedure for publishing a repository as open source, which task 190
runs; nothing else to adopt). The queue (M-06) was read through the owner's system by the release session. The release
pass then sent the five `method` lines above to the method (`fa27492`: M-15, M-18, M-20, M-25, and the reference files
brought to `44e0364b`); that commit only writes what this repository already does, so the audit stands for `fa27492`.

Against the last audit: M-06 is closer (one «Ahora», two of 42 open tasks disagree with their latest entry, against
three and seven). Still open, each for the queue: M-06 (tasks 130 and 192 rewritten: the coordinator's), M-28 (the
table in the pull request that closes each task; 6 of the last 20 close one without it), M-33 (an index in the five
documents over 100,000 characters). Several tasks read «en main» and are not marked done (147, 149, 154, 182, 186, 195,
196, 199, 200): the owner's word, not a row of this audit.

| Id | State | Fact | What is missing |
|---|---|---|---|
| M-01 | done | `AGENTS.md` 169 lines, no `CLAUDE.md`; test «AGENTS.md stays short» | |
| M-02 | done | `make map` and its test; 11 lines in `map-pending.json` | |
| M-03 | done | 188 rules with a row; test «principles name files that exist» | |
| M-04 | done | `AGENTS.md` names the owner's system through its MCP; personal data and secrets 0 | |
| M-05 | done | `docs/agents/` calendar, conformance and tests (new) named in `AGENTS.md` | |
| M-06 | partly | 42 open tasks read: 1 first line says «Ahora» (184); 2 disagree with their latest entry (130, 192) | the title and first line of 130 and 192 rewritten to their latest entry |
| M-07 | done | hooks path `scripts/git-hooks`; 14 T-14 tests; protection with administrators; CI `check` green on `44e0364b` | |
| M-08 | done | `make -n check`: lint, typecheck, tests behind the queue; CI the same | |
| M-09 | done | `commit-rules` 4 times in the Makefile; three hooks; 19 T-15 tests | |
| M-10 | done | probes: `--no-verify` → 2, `-c core.hooksPath=` → 2, `git status` → 0 | |
| M-11 | done | probes: `pnpm exec playwright test` → 2, `make e2e` → 0, an `echo` → 0; 8 T-18 tests | |
| M-12 | done | test «crash lets the action through»; one session hook | |
| M-13 | done | auto-merge allowed; no open pull request without it | |
| M-14 | done | rule in `AGENTS.md`; main's last 5 runs and the 3 workflows on `44e0364b` green | |
| M-15 | done | desktop suites in CI; seed `e2e/server-data.ts`; A-15 | |
| M-16 | done | 38 tests listed that do not run; 15 T-16 tests; `counts` exits 0 | |
| M-17 | done | `ci-plan.mjs`; 14 tests; e2e suites split in parts (#603, T-21) | |
| M-18 | done | required checks `check,e2e`; 9 of 9 jobs with a time limit | |
| M-19 | done | the queue in the Makefile; test «in the order they arrived» | |
| M-20 | done | `packages/pace`; T-11 tests; no test with its own clock | |
| M-21 | done | `screens.yml`; 19 captures | |
| M-22 | done | no evaluation in the workflows; cap rows A-33, A-38, D-53 | |
| M-23 | done | `counts` exits 0; tests alone (T-23) 2; personal data, secrets and quotes 0 (quotes 0 on the release's tree) | |
| M-24 | done | 188 rules: 88 named by a running test, 100 held by the baseline | |
| M-25 | done | hashes outside git; 14 T-17 tests | |
| M-26 | done | 4 of the last 20 pull requests carry the sections | |
| M-27 | done | `make rules` exits 0 | |
| M-28 | partly | 10 of the last 20 bodies carry the table, 3 more in a comment; 6 that close a task or phase carry none | the table in the pull request that closes each task or phase, or a line saying which kinds need none |
| M-29 | done | A-01, A-02, A-03, D-02, D-14, I-02, T-11 named in `docs/principios.md` | |
| M-30 | done | rule in `AGENTS.md` | |
| M-31 | done | rule in `AGENTS.md` | |
| M-32 | done | `conformance-reviewer` sonnet/high, `explorer` haiku/low | |
| M-33 | partly | 5 documents over 100,000 characters, none with an index | an index, or split by phase |
| M-34 | done | `AGENTS.md`: the report's first line and where the rule lives | |
| M-35 | done | `scripts/changelog.mjs` from `lint`; the release collects 5 fragments, none left | |
| M-36 | done | version step in `ci.yml` | |
| M-37 | done | `docs/method.md` with its lines and headings | |
| M-38 | done | `scripts/method.mjs` from `lint`; 11 «Changes» lines since the first audit | |
| M-39 | done | «Last audit:» names this release | |
| M-40 | done | `AGENTS.md` «The method»; the five unsent `method` lines sent here | |
