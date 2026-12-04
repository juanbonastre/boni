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
4. `pnpm format` and the touched package's `typecheck` first, then
   `make check && git commit && git push`, one `&&` chain (`Makefile`, target `check`; T-15 refuses a commit of a
   tree it did not pass). With `ANTHROPIC_BASE_URL` set: `env -u ANTHROPIC_BASE_URL make check`.
5. Touching `apps/boni-web`: the whole `make e2e-boni` and `make e2e-boni-desktop` before the PR (item 10). Playwright
   only through `make` (T-18).
6. Merge `origin/main` into the branch only when GitHub reports the PR as conflicting (`gh pr view --json mergeable`
   says `CONFLICTING`), or when the coordinating session says a new repo-wide check has landed that the branch must
   pass. Never only to be up to date: `main`'s protection does not ask for it, and every merge costs a whole
   `make check` (T-15).
7. Open the PR with its whole body (what it extends, what was verified and what not), then at once
   `gh pr merge --auto --squash` and the app's Auto-fix, without asking. Never poll CI; never rerun a failed run.
8. Before calling the task finished: the conformance review (the `conformance-review` skill).

## Mistakes already made

- A failed `make check` reported as passing (2026-11-05): read the exit code of the command itself; in the
  background, a line's exit code is its last command's.
- Four CI rounds lost to e2e specs not updated after a rename (2026-11-04): run the whole suites, not only the specs
  touched.
- Two queue turns of `make check` lost to formatting (2026-11-17): format and typecheck before asking for the queue.
- Ten PRs and five desktop versions in a day (2026-11-03): bump a desktop version once per batch, never per PR.
- 14 merges of `main` inside 11 PRs, each a whole `make check` again, most for a conflict on `CHANGELOG.md` (task
  197, 2026-12-04): changelog fragments, and `main` merged only on a real conflict.
