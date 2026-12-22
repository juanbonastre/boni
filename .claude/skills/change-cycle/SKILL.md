---
name: change-cycle
description: Take one task of Boni's queue from a branch to an open PR with auto-merge and Auto-fix. Use when a change is ready to check, commit, push or open as a PR, or when starting to build a task.
---

# The cycle of one change, up to its PR

The steps are `AGENTS.md`, «How a change is made» (items 1–10): read them there, this only puts them in order and
names the mistakes already made. The rules each step must keep are in `docs/principios.md` (grep it by id, never read
it whole).

## Order

1. The task is in the queue (Boni, the project's tasks) with its criterion of done; one PR per task.
2. A branch from `main`, never a commit on `main` (T-14: git refuses it). Before designing, find what already does
   something like it (`make map`, a search) and say what the change extends (T-05, item 9).
3. Build with the tests, the docs and the principle the change needs (items 7 and 8); each test as
   `docs/agents/tests.md` says (its kind, parallel unless it bounds a time with `TIMED`, T-23). A change to `apps/boni-web` or
   `apps/calendar-web` needs a desktop version newer than the CHANGELOG's last release, once per batch (item 5, I-05).
   The line for the next release goes in a fragment, `changelog/<task>-<words>.md` (its shape: `changelog/README.md`),
   never in `CHANGELOG.md` (T-20); a PR with nothing to say leaves none.
4. While building, the tests of what changed, once (`AGENTS.md`, «Check once»). At the end, `pnpm format` and the
   touched package's `typecheck` first, then
   `make check && git commit && git push`, one `&&` chain (`Makefile`, target `check`; T-15 refuses a commit of a
   tree it did not pass). With `ANTHROPIC_BASE_URL` set: `env -u ANTHROPIC_BASE_URL make check`.
5. Touching `apps/boni-web`: the specs of `make e2e-boni` and `make e2e-boni-desktop` the change touches, with
   `ARGS`, before the PR (item 10); CI runs both suites whole, and the timed tests, on every PR (T-25). A change to a
   test marked `TIMED` or `alone`, or to the code one bounds: `make timed` too. Playwright only through `make` (T-18).
6. Merge `origin/main` into the branch only when GitHub reports the PR as conflicting (`gh pr view --json mergeable`
   says `CONFLICTING`), or when the coordinating session says a new repo-wide check has landed that the branch must
   pass. Never only to be up to date: `main`'s protection does not ask for it, and every merge costs a whole
   `make check` (T-15).
7. Open the PR with its whole body (what it extends, what was verified and what not), then at once
   `gh pr merge --auto --squash` and the app's Auto-fix, without asking. Never poll CI; never rerun a failed run.
   A PR that changes a screen (what a person sees or does: `apps/boni-web/src`, `apps/calendar-web/src`, a desktop
   app's own windows, notices and menus, an Android app's UI) carries the section «What can go wrong» with these eight rows, in this order (T-27; what each row asks:
   `docs/agents/conformance.md`). Each row answers for each screen by name: the test that makes that failure happen
   and checks what the person sees or keeps (file and title; one that runs in CI), or «does not apply» and what in
   the diff makes it impossible («unchanged» is no reason: name the existing test). A case that applies with no test:
   write it; if it cannot go in this PR, `missing` and the task that adds it, never a test stretched to fit.

   ```markdown
   ## What can go wrong

   | What can go wrong | Test, or «does not apply» and why (each screen by name) |
   |---|---|
   | The server refuses it | an error to what the app sent: what the person sees; nothing is lost |
   | Over a limit | each limit the change adds or shows, in the field and in the server |
   | No network | offline, and a request that never answers: which one each test does |
   | Another tab changed it | another tab or device changed it meanwhile: what each one ends up seeing |
   | Reloaded halfway | a reload or close with something typed or sent and not yet saved |
   | Esc and Tab | what Esc does with what was typed (`docs/design-guide.md`); Tab order; where focus returns |
   | Undo | undoes it whole, also when something changed since; or the design says it cannot |
   | Mobile and English | a phone-sized viewport, and the English strings on screen (not the type-check) |
   ```
8. Before calling the task finished: the conformance review (the `conformance-review` skill).

## In a thread of the Claude project

The same order (`docs/agents/project.md` says where each kind of thread runs and what it loads).

- A fresh clone or worktree runs `make setup` before anything else: without the git hooks nothing is committed.
- Before the first push, `git log -1 --format='%ae %ce'`: both noreply (T-17), or stop and say so.
- Step 7: a thread watches its own PR with auto-fix already on. It still turns on auto-merge; in a cloud thread
  `gh pr …` is refused and the same is done through `gh api`, as its own instructions say. If that is refused too, it
  says so in its report and merges nothing by hand. Once the PR is merged or closed it stops watching it.
- A cloud thread has no session hook: the commands it refuses (T-14, T-15, T-18) are not run there either. Its
  `make check` does not look for the private kinds of `scripts/counts.mjs`: it reads its
  own diff for anything personal before the push.

## Mistakes already made

- A failed `make check` reported as passing (2026-11-05): read the exit code of the command itself; in the
  background, a line's exit code is its last command's.
- Four CI rounds lost to e2e specs not updated after a rename (2026-11-04): after a rename or a move, search both
  suites for the old name and run every spec that names it, not only the ones edited.
- Two queue turns of `make check` lost to formatting (2026-11-17): format and typecheck before asking for the queue.
- Ten PRs and five desktop versions in a day (2026-11-03): bump a desktop version once per batch, never per PR.
- A commit landed on `main` because a semicolon let the chain go on after a failed step (2026-11-04): one `&&`
  chain, the branch first.
- `biome check --write` on a file that did not parse mangled its template literals: make the file parse, then format.
- A branch deleted before its PR merged closed the PR: delete a branch only once GitHub says it is merged.
- 14 merges of `main` inside 11 PRs, each a whole `make check` again, most for a conflict on `CHANGELOG.md` (task
  197, 2026-12-04): changelog fragments, and `main` merged only on a real conflict.
