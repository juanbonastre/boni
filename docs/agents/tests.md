# Designing a test (read before writing or moving one)

Task 199 (2026-12-04): the serial pass of `make check` was 9.7 of its 11.7 minutes on the laptop, most of it tests
that bounded no time but shared a file with one that did. This page is the criterion a session follows when it writes
a test. It extends what exists, and cites it instead of restating it: `AGENTS.md` item 10 (the owner's use, shape and
volume; nothing outside CI counts), T-08 and T-09 (one test queue), T-11 (`@boni/pace`), T-12 (the two passes), T-15
(every commit passed the whole check), T-16 (counts that only go down), T-18 (Playwright only through `make`), A-15
(time what is asked often with his volume), and the method's M-15, M-16, M-19 and M-20. Each rule says why, and what
checks it: a test in `make check`, or the review (`docs/agents/conformance.md`).

1. **The cheapest kind of test that would fail if the claim were false.** A function's result: a unit test beside its
   file (`x.test.ts`), with no disk, network, process or sleep. A package's parts together (the store's SQLite, files,
   workers, the box, the server's routes): the package's own test, on localhost and in its own temp folder. What the
   owner sees or does in Boni's web app: `e2e-boni/` (`make e2e-boni`). What only the desktop shell does (windows,
   menus, closing, its profile, IPC): `e2e-boni-desktop/`. A claim needs no new test when one that runs already fails
   without the change (name it in the PR), or when nothing behaves differently (text, docs). *Why:* a browser test
   costs a hundred unit tests of time and of flakiness, and a unit test cannot see what the owner sees. *Checks:* the
   review.
2. **Parallel by default; the serial pass only for a declared reason.** A test runs in the serial pass (alone, after
   all others, T-12) only when it is marked, from `@boni/pace`: `TIMED` when it bounds a time with `under` (T-11), or
   `alone("why")` when it bounds none but needs the machine to itself (a limit of the code under test that is a time,
   whose outcome a loaded machine changes). The mark is on the test (`it("…", TIMED, fn)`) or its `describe`, never
   the whole file: the rest of the file runs in parallel. Slow is not a reason. *Why:* each test in the serial pass
   costs its whole time in every run of CI, where that pass has machines of its own (the job `timed`, T-25), and it
   is not in `make check`: who writes or changes one runs `make timed` before the PR. *Checks:* T-23 (`under` throws in the parallel pass; a
   `TIMED` test that checks no bound fails in the serial one; the `alone` tests are a count that only goes down).
3. **Any test file runs alone, in any order, in parallel with any other, and in a shard.** Its own temp folder
   (`mkdtemp`), its own store or database, port 0 or a port of its suite, no fixed path under `/tmp`, nothing left in
   module state for another file, and no test that needs another test of the file to have run first: the two passes
   split a file's tests (rule 2), and CI splits suites across runners (task 200). *Why:* a test that passes only in one
   order or one lane fails the day the lanes change, as the shards will. *Checks:* the passes themselves (a test that
   leans on a neighbour of the other pass fails); the rest is review.
4. **Data shaped like the owner's, and of his volume where the code runs often.** Generated ids, his collections' keys
   and names, invented values (`ejemplo.*@example.*`); thousands of records and a year of runs for anything the apps ask
   every second or on every request (A-15, `AGENTS.md` item 10). From `apps/server/src/seed.test-util.ts` and
   `e2e/server-data.ts`, extended there, never a private copy in one test. *Why:* a feature tested with three records
   read all 2,805 of his every second. *Checks:* A-15's tests for what is asked often; the rest is review.
5. **Time only through `@boni/pace` (T-11), and no waiting by the clock.** A time bound reads `clock()` or `cpu()` and
   checks `under`; a test that waits polls its condition under vitest's or Playwright's own limit, never a fixed
   `sleep`; a result that depends on the day uses a fixed instant (`vi.setSystemTime`, or a `now` the code takes as an
   argument). *Why:* fixed sleeps are either slow or flaky, and two whole tasks (134, 143) went to tests tied to the
   clock. *Checks:* T-11's rule test (no clock read outside `@boni/pace`); the waits are review.
6. **How long.** A unit test well under a second; a file under about ten seconds in the parallel pass; vitest's own
   limits (T-11's `timeouts()`, four to six times 5 s) only catch hangs. Over that, make it smaller (less data, the
   setup once in `beforeAll`, a narrower claim) or split the file; never move it to the serial pass for being slow
   (rule 2). *Why:* the parallel pass is as long as its slowest file. *Checks:* the review, with vitest's report of
   slow tests: a hard budget would fail on a loaded laptop for the machine and not for the test (T-11's lesson).
7. **An unstable test is quarantined with its task, never rerun until green.** Unstable: it passed and failed on the
   same tree. The session that sees it fixes its cause (isolation, rule 3; time, rule 5), or marks it `skip` with its
   line in `scripts/skipped-tests.json` naming a task of the queue (T-16) and opens that task; a failed CI run is not
   rerun (`AGENTS.md`). No runner retries a test. *Why:* a rerun hides the one failure in six that is a real bug, and a
   skip with no task is never fixed. *Checks:* T-16 (a skip without its line fails); T-23 (no `retry` in any config).
8. **What does not run in CI is not a test** (`AGENTS.md` item 10, M-16): a script run by hand, a spec only some
   machine runs, an evaluation with real models (run by hand with a budget, never in CI). Say what you verified that
   way as verified by hand, not as tested. *Checks:* T-16 and the review.
