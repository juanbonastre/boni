# The method this project follows

Method: metodo at fa27492 (set up 2026-12-04)
Last audit: 2026-12-30 · method fa27492 · release 2026-12-30 (seventy-fourth) · 30 done, 10 partly, 0 missing, 0 does not apply

The method is the owner's way of working written as text: numbered practices (M-01 to M-45), each with its rule, its
why, the layer that imposes it and the fact that checks it, plus the audit and the procedures to start a project and
keep it current. It is a private repository of the owner's account, `metodo` (a working name), cloned beside this
repository's main checkout; a cloud thread attaches it and clones it there. Its history starts on 2026-12-30: its first
commit, `4de8c22`, is the tree that this file calls `fa27492`, and the earlier commits named here are not in it. Nothing
in `make check` or CI reads it: they read this file, through `scripts/method.mjs` (`docs/principios.md`, T-19).
`node scripts/method.mjs --report` prints what the check looks at.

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
- 2026-12-04 · method · .github/workflows/, .github/actions/, scripts/ci.test.mjs · every action a workflow uses is pinned to a full commit SHA with its version in a comment, every workflow's token reads only the code by default, a job adds only the scopes it uses, and the one that publishes a release is its own job, the only one that may write, with no build and no secret; a tag can be moved to other code without the repository changing, and a token that can write, in a job that runs a build's third-party code, can be taken by it · sent 30656e9
- 2026-12-09 · method · CLAUDE.md, docs/agents/project.md, .claude/skills/change-cycle/SKILL.md, .claude/skills/brief-session/SKILL.md, docs/method.md · the work is coordinated from a Claude project whose threads are the sessions of the instruction file: threads on the owner's computer build and push, cloud threads read and change documents only until a first batch shows the whole check runs there, and the project's instructions, settings and environment are versioned in the repository and pasted from it; a cloud thread loads neither the session hook nor the owner's notes and the repository is public, and a hand-kept coordinating session paid for re-reading its own handoffs · sent 30656e9
- 2026-12-09 · method · .claude/settings.json, docs/agents/project.md · a commit made by a session carries no link to that session, and the page of the Claude project says what its first cloud thread showed (the image's git identity is refused by the git hook until it is a noreply one, and the whole check passes there only with CI's Node); the history is public and the link opens only for the owner · sent 30656e9
- 2026-12-09 · project · docs/agents/project.md · the page of the Claude project says what its first local thread showed: started in the folder that holds the clone, it did not load the session hook and could not turn on Auto-fix, while the git hooks, the noreply identity, the one test queue and auto-merge held
- 2026-12-09 · project · packages/pace/src/suite.test.ts · the parallel pass runs every package's tests at once, in no order of dependencies (`pnpm -r --no-sort`): in order, the longest package waited for all the others and then ran alone (117 s against 85 s measured, task 206)
- 2026-12-09 · method · Makefile, .github/workflows/ci.yml, scripts/ci-plan.mjs, packages/pace/src/suite.test.ts, AGENTS.md, docs/agents/project.md, docs/agents/tests.md, .claude/skills/change-cycle/SKILL.md · the local check runs only what answers in a couple of minutes (lint, types, the tests that run at once), the tests that bound a time and the whole e2e suites run in CI on machines of their own and the required check reads them, and a change of documents only runs the lint and the tests that read documents; a pull request waited for the serial pass inside the longest job and every session paid it again before each commit, with the whole suites before each pull request (T-25, task 206) · sent 30656e9
- 2026-12-09 · method · .github/workflows/ci.yml · the calendar's e2e suite runs in two parts in CI, as Boni's do, and Boni's longest spec file is two: no job of a run is bound by one long suite or one long file (T-21, task 206) · sent 30656e9
- 2026-12-22 · method · docs/agents/conformance.md, .claude/agents/conformance-reviewer.md, .claude/skills/, AGENTS.md · every design, and each phase of one, carries «Cuando falla» with five entries (limits, errors, conflict, empty, mobile: what the person sees and what happens to the data), every pull request that changes a screen carries a table of eight fixed rows of what can go wrong, each a test that makes the failure happen and checks what the person sees or why the diff makes it impossible, and the conformance review checks both row by row, quoting the test's lines (T-27, task 212); a testing campaign found 553 problems, 345 of them against a written rule, because each agent tested against its own design and the rules of the interface were checked by eye · sent 30656e9
- 2026-12-22 · method · scripts/counts.mjs, AGENTS.md · the accessibility rules the linter keeps off and hand-made date arithmetic outside the one time module are counts per file that only go down, and a silencing comment counts as a finding (T-26, task 212); rules checked by eye were broken hundreds of times in one testing campaign, and a count catches each new break where it is written · sent 30656e9
- 2026-12-22 · method · CLAUDE.md, docs/agents/project.md, .claude/skills/change-cycle/SKILL.md, .claude/skills/brief-session/SKILL.md · a thread runs in the cloud by default, code included, up to four at a time, one on the owner's computer only for work that needs it, and a thread uses the notes if their tools are in its list and says so if not; the whole check passes there, and the documents still limited the cloud to documents (task 212) · sent 30656e9
- 2026-12-22 · method · AGENTS.md, .claude/agents/, .claude/skills/, docs/agents/ · the model and effort of each role follow the vendor's guide to the current model (one model at medium effort for nearly everything, low effort for what is quick to check, the largest only to lead a large team), and an agent names its model by its full id (T-06, task 214); an alias can resolve to the earlier version, and the old table spread the work over models that no longer fitted · sent 30656e9
- 2026-12-22 · method · AGENTS.md, .claude/skills/brief-session/SKILL.md, .claude/skills/change-cycle/SKILL.md, docs/agents/project.md · a session checks once (the tests of what changed while building, the whole check at the end), does what was asked and lists the rest, treats another agent's objection as information and never as the owner's word, gets a critic of two rounds for visual or hard work, and is briefed with the goal and how it will be judged, not the steps (task 214); the current model over-checks by default and plans its own steps better than a brief does · sent 30656e9
- 2026-12-22 · project · AGENTS.md, CLAUDE.md, docs/agents/project.md, .claude/skills/brief-session/SKILL.md · up to four sessions at a time in the cloud and two builders on one computer, the next recommended thread starts without asking, and a cloud thread reaches the owner's notes by itself, over his private network, in a way only the project's settings and his notes describe (task 214)
- 2026-12-22 · project · docs/agents/calendar.md · the calendar's rules name the route that saves a calendar's name and properties, and say that «Descripción» shows only where the mapping has a place for it; what the page said had become incomplete with task 210
- 2026-12-22 · project · docs/agents/calendar.md · what the calendar's queue does when the server refuses one of several waiting changes, what a logout takes off the device, and that a write that changes the schema is told to every open device
- 2026-12-22 · project · docs/agents/calendar.md · two times on a clock become an event through `timedSpan`, a toast's «Deshacer» goes with its step, and an event deleted elsewhere while it is open is kept in `lost` (task 216)
- 2026-12-23 · project · .github/workflows/desktop.yml, scripts/ci.test.mjs · each release publishes the two desktop packages as GitHub releases by itself, once per version, from a build job that only reads and a publishing job that runs no code (T-24); the desktop apps update themselves from there with one button (A-52), and a package built by hand reached only the computer it was copied to
- 2026-12-23 · project · docs/agents/calendar.md · what waits after a cut is sent by itself and once, a value left out is told, the question of a repeated event outlives the window, and a column follows its field when Boni renames it (task 215)
- 2026-12-23 · method · scripts/changelog.mjs, .claude/skills/release-prep/SKILL.md · each release looks whether the base image of the server's containers has a newer build, and takes it in by its exact version and digest; a tag the machine already had was never fetched again, so security fixes did not arrive with an update · sent 30656e9
- 2026-12-24 · project · scripts/changelog.mjs, changelog/README.md · the changelog's check refuses a release whose «Needs:» the server's updater would show cut (a line at the margin that ends in a colon, or over 6,000 characters), and a fragment that would cause it (task 242); release 58's was shown empty in «Ajustes → Servidor»
- 2026-12-24 · project · docs/agents/calendar.md · a rule kept in another time zone says how many days apart the two are, and an hour October says twice is the first of the two (task 245)
- 2026-12-24 · project · docs/agents/calendar.md · each window of Boni Calendar keeps a queue of its own on the device, and one that is gone leaves it to another (task 246, D-77)
- 2026-12-24 · project · docs/agents/calendar.md · how a series goes on after a change made midway or without a connection (task 254)
- 2026-12-24 · project · AGENTS.md · the map of the designs says that the first two phases of `docs/datos.md` are built (task 255)
- 2026-12-24 · project · docs/agents/calendar.md · says that an event's note opens in Boni or in the calendar's own peek, never in Boni's (I-48)
- 2026-12-24 · project · docs/agents/calendar.md · the calendar never sends two batches made on different versions in one request (task 264)
- 2026-12-24 · project · docs/agents/calendar.md · where late reminders and the last copy of an external calendar are kept (task 278)
- 2026-12-25 · project · packages/pace/src/pace.test.ts · the measured half of the test takes one round and three by turns, so a load that comes or goes between them does not fail it (task 304)
- 2026-12-25 · project · docs/agents/calendar.md · a repetition is moved with `moveRule`, and a new kind of rule goes up in `RULES_READ` and is guarded from older apps in `olderApps.ts` (D-107).
- 2026-12-30 · project · .github/workflows/android.yml, .github/workflows/boni-android.yml, scripts/ci.test.mjs · the Android apps are signed in a job of main that runs nobody else's code, and Gradle refuses a library whose hash is not written down (task 376); because the key was on the machine that runs every dependency, and whoever takes it can publish an update that a phone installs over the real app
- 2026-12-30 · method · AGENTS.md, CLAUDE.md, .claude/skills/change-cycle/SKILL.md, .claude/skills/brief-session/SKILL.md, .claude/skills/conformance-review/SKILL.md, .claude/skills/release-prep/SKILL.md, .claude/rules/server.md, .claude/rules/devices.md, .claude/rules/calendar.md, .claude/rules/tests.md, docs/agents/project.md, docs/agents/conformance.md, docs/agents/tests.md · the instructions follow the vendor's guides for its current models: each rule in one place with its reason and no history, the steps in the skill, a part's rules loaded with its files, high effort where a mistake is easy to miss (task 289) · sent 30656e9
- 2026-12-30 · method · AGENTS.md, .claude/skills/change-cycle/SKILL.md, docs/agents/project.md · the session that finishes a task marks it done once it is in main, its criterion is met and nothing is left, and one that needs an installation, a real phone or a decision stays open and says what for; when only the owner could call a task done, about 150 finished ones had piled up among the few that needed him · sent 30656e9
- 2026-12-30 · method · packages/pace/src/rule.test.ts · a check refuses a fixed limit of 5 s or less in a unit test, in its package's configuration or written in it, and asks for one that follows the machine's load; because such a limit fails on a loaded machine with the code right, and holds back a change that has nothing to do with it. · sent 30656e9
- 2026-12-30 · project · Makefile, docs/agents/calendar.md · the calendar's two benches build with the invented calendar they measure, and the guide says how to ask for it; because a published build no longer has it (A-64)
- 2026-12-30 · project · docs/agents/calendar.md · where the reminders for all the calendars are kept, and that a calendar keeps only its own (task 380)
- 2026-12-30 · method · docs/agents/outside-review.md, docs/agents/usability-review.md, AGENTS.md · two reviews of the whole have a written procedure, run once each: what comes from outside, checked door by door against its first source, and what a person would not understand, found by agents that only see the screen and refuted by others with planted false claims; without it the next one starts from nothing, and a result with no count and no attempt to refute it looks the same whether it is right or not · sent 30656e9
- 2026-12-30 · method · AGENTS.md, .claude/skills/brief-session/SKILL.md, .claude/skills/change-cycle/SKILL.md · at most eight sessions build at once in the cloud, the coordinator gives out the numbers of tasks and rules, and a change that many open pull requests build on goes in first, alone; twelve and fourteen at once emptied the plan's usage, sessions started together took the same number, and nineteen pull requests were open over an engine that one of them removed · sent 30656e9
- 2026-12-30 · project · docs/agents/project.md · a thread may attach the method's repository, and no other; the way of working could not go back to it from the cloud
- 2026-12-30 · project · docs/agents/project.md · the page no longer repeats the number of pnpm, which `package.json` says and pnpm fetches by itself
- 2026-12-31 · method · docs/agents/usability-review.md · the usability review has two more ways of looking, a menu of words alone and people using the app for a purpose, with what each costs, and every brief forbids the `mcp__` tools by name; the words show where a proposal is worse for a third of the cost, only the running app finds the faults, and an evaluator with one of those tools wrote to the owner
- 2026-12-31 · project · docs/agents/calendar.md · which records of a calendar are tasks when the box is empty (D-140), and how Boni opens an external event there (task 386)
- 2026-12-31 · project · docs/agents/calendar.md · an event can have its own time zone (D-141): which functions tell it and change it

## Last audit

The audit of the seventy-fourth release, on this repository's commit `1aaf0aa`, against the method's `fa27492`: the method has
not moved. The full one, since more than ten rows were reopened (two lines under «Changes», the nine that were partly done
and the figures that moved): an agent that built none of it answered the table on `bd0db07`, with the script's facts, and
the session that prepared the release read the queue and brought the figures to `1aaf0aa`. The method was read from a private
copy, so the release pass was not run: the fourteen `method` lines above without `sent` still wait for a session that may
write where the original is.

Against the last audit (31 done, 9 partly), one row changed state. M-14 is partly: since 2026-12-30 the session that finishes
a task marks it done, by a decision written here, and the practice still says that it is the owner's word. M-36 found that
Boni Calendar's desktop app had changed without a new version: this release gives it one. All ten are task 226 of the queue.

| Id | State | Fact | What is missing |
|---|---|---|---|
| M-01 | done | `AGENTS.md` 105 lines (103 before); `CLAUDE.md` imports it with `@AGENTS.md`; test «AGENTS.md stays short»; the numbered steps are in the `change-cycle` skill | |
| M-02 | done | `make map` and its 2 tests; 9 lines in `map-pending.json` (the same) | |
| M-03 | done | 253 rules with a row (250 before; new: D-112, D-113 and I-51); test «principles name files that exist» | |
| M-04 | done | `AGENTS.md`, «Where things are», names Boni's MCP for the owner's data, the queue and his machines; hosts and home paths 0; machine names not looked for in this clone (M-25) | |
| M-05 | done | «Where things are» of `AGENTS.md` names the 4 guides of `docs/agents/` and when to read each, without the folder, so the practice's literal search does not find them; 4 files in `.claude/rules/` with `paths:` | |
| M-06 | partly | the rule in step 1 of `change-cycle` and in `AGENTS.md` («One task of the queue, one branch»); since 2026-12-30 `AGENTS.md` also asks that the first line of a task left open says what it waits for; eight tasks of the batch read (89, 351 to 354, 356, 362, and 230, which waits for it): the first line of each agreed with what happened, but 351, which still says its pull request is waiting to merge | the clause «at most one task «now»», still left out, and the first line saying the state of every task, not only of one that waits; or the owner's word that they are not needed |
| M-07 | done | hooks path `scripts/git-hooks`; 14 T-14 tests; protection with administrators, no force push, no deletion; required `check` and `e2e` | |
| M-08 | done | `make -n check`: lint, typecheck, tests behind the queue; CI runs the same. By decision (T-25) the timed tests run in CI's `timed` job, required through `e2e`, and a branch of documents gets a short check | |
| M-09 | done | `commit-rules` 4 times in the Makefile; three hooks; 19 T-15 tests | |
| M-10 | partly | probes: `--no-verify` → 2, `-c core.hooksPath=` → 2, `git status` → 0; cloud threads, the default, do not load the session hook: there the rule is only written | the refusal acting in cloud threads, or that limit accepted in the practice's text |
| M-11 | partly | probes: `pnpm exec playwright test` → 2, `make e2e` → 0, an `echo` → 0; 8 T-18 tests; the same hook, so not enforced in cloud threads | the same as M-10 |
| M-12 | done | test «crash lets the action through»; one session hook | |
| M-13 | done | auto-merge allowed; the last 20 merged had it (squash); the rule is step 11 of `change-cycle` | |
| M-14 | partly | `AGENTS.md`: merged with main's `ci` green is «en main», and a red main is fixed first. Since 2026-12-30 the session that finishes a task marks it «hecha», by a decision logged in `docs/method.md`; the practice still says «Done» is the owner's word. `change-cycle` says again when a task is done; `docs/agents/conformance.md` still speaks of «the owner's own trial» | the practice's text brought to that decision (its `method` line is not sent, M-40), and the last point of `docs/agents/conformance.md` worded as `AGENTS.md` |
| M-15 | done | both desktop suites in CI; seed `e2e/server-data.ts`; the server's `runs.test.ts` bounds requests over a year of hourly runs; guide `docs/agents/tests.md` | |
| M-16 | done | 28 tests that do not run (30 before: AU-39 and AU-141 are built), all listed; 15 T-16 tests; `counts` exits 0 | |
| M-17 | done | `ci-plan.mjs`; 14 tests | |
| M-18 | done | required checks `check,e2e`; 10 of 10 jobs of `ci.yml` with a time limit, and every job of the other 4 workflows; only pull requests' runs are cancelled | |
| M-19 | done | the queue in the Makefile; 2 tests of the order | |
| M-20 | done | `packages/pace`; T-11 in 2 test files; no test with its own clock; new since the last audit: a fixed limit of 5 s or less in a vitest test, or a package without `timeouts()`, is refused; Playwright's specs are not covered | |
| M-21 | done | `screens.yml`; 19 captures | |
| M-22 | done | no evaluation in the workflows; the cap rows A-33, A-38 and D-53 name their tests; the batch's new callers (AU-141, AU-39) run only when asked for, through one function that looks at the month's budget first (test AU-141) | |
| M-23 | done | `counts` exits 0; tests alone 2, accessibility 67, date arithmetic 104 (all the same) (T-26) | |
| M-24 | done | 253 rules: 161 named by a running test (157 before), 92 held by the baseline (93 before) | |
| M-25 | done | personal data, secrets and quotes 0; 14 T-17 tests; mail addresses and machine names not looked for in this clone, which lacks the private file. 6 of the 14 commits since the last release carry a session's link, which the change of 2026-12-09 leaves out and no check refuses | |
| M-26 | done | the rule in `AGENTS.md` and in steps 3 and 4 of `change-cycle`; 15 of the last 20 pull requests say what they extend (8 before) | |
| M-27 | done | `make rules` exits 0 | |
| M-28 | partly | of the last 20 pull requests, 11 carry the table of what can go wrong (12 before) and 9 a table by points (7 before), 5 of these with only the points found wrong; 6 tell their review without it and 5 name none: 2 say why (211, 212), 3 do not (201, 202 and the release, 208) | the point table in every reviewed pull request and, in one that has no review, the exemption that applies |
| M-29 | done | the 7 ids cited under «Hard rules» are outside the baseline of unnamed rules | |
| M-30 | partly | rule in `AGENTS.md`; the worktree in `brief-session` and `docs/agents/project.md`; a cloud thread has its own machine | the clause on the coordinating session (it reads no code and checks results), still left out; or the owner's word that it is not needed |
| M-31 | partly | `AGENTS.md`: in the cloud as many sessions as have work that does not touch the same files, while the plan's usage lasts; two that build on one computer; the practice asks for two in all | the practice's text adapted, or the difference accepted in writing |
| M-32 | partly | `conformance-reviewer` Opus 5.6 medium, `explorer` Sonnet 5.6 low; test «every agent names its model and effort». By decision (T-06) not the practice's roles | «every subagent call names its model», still left out; or the owner's word that it is not needed |
| M-33 | partly | 5 of the 6 documents over 100,000 characters open with an index; `docs/datos.md` (139,633 characters, 138,601 before) has none; `explorer` on Sonnet 5.6 low, by decision (T-06), where the check asks for the cheapest model | an index at the head of `docs/datos.md`, and the practice's text brought to T-06 |
| M-34 | done | `AGENTS.md`, «How a session works»: the report's first line; the brief's points in `brief-session` | |
| M-35 | done | `scripts/changelog.mjs` from `lint`; T-20 tests; this release collects the 12 fragments and leaves none | |
| M-36 | done | version step in `ci.yml`, for both web apps; Boni desktop went up once in the batch, to 0.4.115. Boni Calendar's web app did not change, but its desktop's `main.cjs` did (task 348) and no one had raised it: this release does, to 0.8.43. CI looks only at the web apps | |
| M-37 | done | `docs/method.md` with its 2 lines and 4 headings | |
| M-38 | done | `scripts/method.mjs` from `lint`; the way-of-working files changed since the last release are in its 2 new lines; 44 «Changes» lines (42 before) | |
| M-39 | done | «Last audit:» names this release; M-39 tests | |
| M-40 | partly | `AGENTS.md` «The method» points to the pass; 14 `method` lines not sent (12 before) | those lines taken to the method from a session that may write there, each marked `sent <commit>` |
