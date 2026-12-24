# Changelog fragments

A pull request does not edit `CHANGELOG.md`: it leaves its line for the next release here, in a file of its own, and
the release collects every fragment into its entry and removes them (`docs/principios.md`, T-20;
`scripts/changelog.mjs`). So two branches never conflict on the changelog, and `main` is merged into a branch only on
a real conflict.

**Name:** `<task>-<words>.md`, in lowercase with hyphens, as `198-changelog-fragments.md`. Two pull requests of one
task use different words. A change with no task drops the number (`ci-electron-cache.md`).

**Text:** what the release entry will say, in its language (English), for the owner: what he can try, or that nothing
in the apps changes. Only these lines:

- bullets (`- `), each with its lines indented under it (nested bullets too);
- at most one line `Needs:`, after which only bullets of what an app needs for this change (a store migration, a
  backup before it, a server and a desktop app that go together).

A bullet under `Needs:` does not end its first line in a colon: the server's updater stops reading there, and
«Ajustes → Servidor» would show the rest of it to nobody. The release's own `Needs:` is held to the same.

No headings, and no app's version (`Boni desktop 0.4.N`): the release writes the versions, once (I-05 reads the
first one in `CHANGELOG.md`). A pull request with nothing to say leaves no fragment.

**At the release** (the `/release-prep` skill): `node scripts/changelog.mjs collect "<heading>"`, the heading as
`2026-12-05 (fifty-third) — server 0.8.129 · Boni desktop 0.4.94`, writes the entry with «Needs:» and «What it
brings:» (the fragments in the order their pull requests merged) and removes the fragments; then the release writes
under «Needs:» what each app needs. `node scripts/changelog.mjs --report` lists what is waiting.
