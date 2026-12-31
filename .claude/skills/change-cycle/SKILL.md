---
name: change-cycle
description: Take one task of Boni's queue from a branch to an open PR with auto-merge and Auto-fix. Use when a change is ready to check, commit, push or open as a PR, or when starting to build a task.
---

# The cycle of one change, up to its merged PR

This is the one place with the steps. What holds for every change, whatever the step, is in `AGENTS.md`. A rule cited by
id is in `docs/principios.md`: grep it.

## Before building

1. The task is in the queue with its criterion of done, in the owner's terms. What the owner asks while trying things
   goes into the queue, not into one PR per sentence.
2. A branch from `main` (T-14). In a fresh clone or worktree, `make setup` first: it installs the git hooks.
3. Find what already does something like it (`make map`, a search) and extend it (T-05). For a known hard part, look up
   how it is solved elsewhere and say in the PR what you took. A design, or a phase of one, has a «Cuando falla» section
   before its first PR (`docs/agents/conformance.md`, T-27).

## While building

4. Tests as `docs/agents/tests.md` says (T-23), run once each as you change what they cover. After failing twice on the
   same thing, look up how others solve it before a third try.
5. In the same PR: the docs; the principle with its test, if code can check the decision; `docs/design-guide.md`, if
   the look or the behaviour changed; and the next release's line in `changelog/<task>-<words>.md` (`changelog/README.md`),
   never in `CHANGELOG.md` (T-20). Nothing to say, no fragment.
6. A design with numbered rules (`docs/automatizaciones.md`): a phase's first PR brings one pending test per rule, the
   rule's id in its name; a rule is «hecho» only with a test that runs (T-10, `make rules`).
7. A change to `apps/boni-web` or `apps/calendar-web` needs a desktop version newer than the last release's
   (`apps/boni-desktop/package.json`, `apps/calendar-desktop/package.json`; I-05). Bump it once per batch: look first
   whether another PR did.
8. A mockup only when the shape of a screen or a flow is in doubt (I-13). The main screens' reference captures come from
   the «screens» workflow (I-07).

## Checking

9. `pnpm format`, then `make check && git commit && git push`, joined with `&&` so that a failure stops the chain. Read the
   exit code of the command itself: a line run in the background gives its last command's.
10. Touching `apps/boni-web`: before the PR, the specs of `make e2e-boni` and `make e2e-boni-desktop` it touches, with
    `ARGS`. After a rename or a move, every spec that names the old name. A test marked `TIMED` or `alone`, or the code
    one bounds: `make timed` too. An unstable test is quarantined with its task, never rerun until it passes.
    On the owner's screen, capture only the app's window and delete the captures afterwards.

## The PR

11. Its body says what it extends, what was verified and what was not. Then, without asking, auto-merge
    (`gh pr merge --auto --squash`) and the app's Auto-fix. Do not poll CI: a failure wakes the session. Read why it
    failed before running anything again.
12. Merge `origin/main` into the branch only when GitHub reports a conflict, or when a new repo-wide check, or a change
    that rewrites what the branch builds on, has landed: each merge costs a whole `make check` (T-15), and without it two
    PRs green on their own can leave `main` red. A change that many open PRs build on goes in first, alone, and the rest
    wait for it.
13. The independent review: the `conformance-review` skill. Its table goes in the PR.
14. A PR that changes what a person sees or does on a screen (`apps/boni-web/src`, `apps/calendar-web/src`, a desktop
    app's windows, notices and menus, an Android app's UI) carries «What can go wrong», with these eight rows in this
    order (T-27; what each asks: `docs/agents/conformance.md`). Any other PR leaves it out. A row names, for each
    screen, the test that makes that failure happen and checks what the person sees or keeps (one that runs in CI), or
    «does not apply» and what in the diff makes it impossible. A case with no test: write it, or `missing` and the task
    that adds it.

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
15. Delete a branch only once GitHub says its PR is merged: deleting it earlier closes the PR.

## After the merge

Merged with `main`'s CI green (T-13), the task is «en main». Mark it «hecha», or leave it open with what it waits for in
its first line (`AGENTS.md`, «How a change is made»). Anything else left goes into the queue as its own task. The owner
gets no list of things to try; name only what changes his data or whose shape is in doubt.

## In a thread of the Claude project

- Before the first push, `git log -1 --format='%ae %ce'`: both GitHub noreply addresses (T-17), or stop and say so.
- A cloud thread has no session hook: what it refuses (T-14, T-15, T-18) is not run there either. Its `make check` does
  not look for the private kinds of `scripts/counts.mjs`, so read your own diff for anything personal before the push.
- Where `gh pr …` is refused, do the same through `gh api`. If auto-merge is refused too, say so; merge nothing by hand.
  Once the PR is merged or closed, stop watching it.
