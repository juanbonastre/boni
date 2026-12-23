---
name: release-prep
description: Prepare the release of a batch for Boni (versions, the CHANGELOG entry, the packages and the desktop e2e) as one PR. Never the deploy, never anything on the owner's machines. Use only when the owner asks for a release.
disable-model-invocation: true
---

# Preparing a release

A release per batch, at the end of a day or when the owner asks: `AGENTS.md`, «How a change is made», items 5 and 6.
What an entry says and where each app's version lives is the head of `CHANGELOG.md`; the versions rule is I-05 in
`docs/principios.md`. This skill prepares the PR; the deploy and anything on the owner's machines are not in it.

## Order

1. Read the batch's fragments (`node scripts/changelog.mjs --report` lists them, in the order their PRs merged) and the
   PRs merged since the last release (`git log` from its commit): a PR with something to say and no fragment gets
   its line by hand in step 3.
2. Versions: the server's image tag (named in the entry's heading) goes up by one; a desktop version goes up only
   if its web app changed in the batch, and the batch's first PR that touched it already bumped it (`apps/boni-desktop/package.json`,
   `apps/calendar-desktop/package.json`): check, never bump twice. The Android version is the CI run's number.
3. `node scripts/changelog.mjs collect "<heading>"` (the heading as `2026-12-05 (fifty-third) — server 0.8.129 ·
   Boni desktop 0.4.94`, the apps that go out and their versions) writes the entry with the fragments, and «Not
   released yet» if the file still has it, and removes them (T-20: the release's branch fails while one is left,
   one merged meanwhile included). Then by hand: under «Needs:» what each app needs and in what order (a store
   migration, a backup by hand before it, going back), and «What it brings:» read as the owner will: what he can try,
   what was not verified. A list for him to try only for what changes his data or whose shape is in doubt (item 4).
   `collect` ends by saying whether there is a newer Node image: if so, `node scripts/node-image.mjs --write` puts it in
   the release (T-24); build both images once with it where Docker is, or say that they were not built.
4. `make package-boni` (and `make package` if Boni Calendar changed), then `make e2e-boni-desktop` (and
   `make e2e-calendar-desktop`): packages land in the worktree's ignored `release/`.
5. The cycle as any change (the `change-cycle` skill): `make check`, the PR with the versions table and the runs with
   their exit codes, auto-merge and Auto-fix.

## Mistakes already made

- A day of five desktop versions and six deploys (2026-11-03): one release per batch, nothing in between.
- Merges reported «en main» from each PR's checks while `main` was red (2026-11-12): before the release, read
  `main`'s own `ci` run on its last commit (`gh run list --branch main --workflow ci`).
- No fragment names an app's version (T-20 refuses it): the release writes the versions, once, in the heading, where
  I-05 reads them.
