# Boni

A personal system, self-hosted and shaped around one person's data. Everything is a record of a collection, and the
collections form a tree, like classes. An assistant helps: its model writes plans, and Boni's code decides what each
step may do. Two kinds of app use the same server and the same account:

- **Boni**: pages, databases, charts, a conversation with the assistant, and quick captures (desktop and Android).
- **Boni Calendar**: a fluid day, week, month and N-day calendar over any collection with dates (desktop and Android).

How it is built and why: `docs/nucleo.md` (the core: data, store, agent, security), `docs/clases.md` (collections as
classes), `docs/extensiones.md` (extensions) and `docs/design-guide.md` (the interfaces). The rules that must not
break, each with the test that guards it: `docs/principios.md`. Where each part lives: `make map`.

```bash
make setup    # install the dependencies (pnpm)
make check    # lint, types and unit tests
make map      # every package and app, with what it is for
make server   # the server locally (environment: apps/server/src/main.ts)
make e2e      # end-to-end tests on the system Chrome
```

Everything in this repository is invented: the sample data, the accounts and the notes in the tests.

## License, contributions and what is not promised

Boni is free software under the GNU Affero General Public License, version 3 or (at your option) any later version:
see [`LICENSE`](LICENSE). Every package says so with its SPDX id, `AGPL-3.0-or-later`. Whoever runs a changed Boni
as a service for others has to offer those users its source, under the same license.

The license covers the code, not the names «Boni» and «Boni Calendar» nor their logos: `apps/*/icon.png`,
`apps/boni-desktop/tray.png`, `apps/*/public/favicon.png` and
`apps/*/app/src/main/res/drawable-nodpi/ic_launcher_foreground.png`. A modified version distributed to others goes
under its own name and icons.

- **Contributions:** issues and pull requests are not accepted for now. Forks are welcome under the license.
- **Security:** how to report a vulnerability privately is in [`SECURITY.md`](SECURITY.md).
- **What is not promised:** Boni is a personal project kept by one person for their own use. There is no support, no
  roadmap and no schedule. A new version may change the data's shape or the APIs when the project needs it, and
  nothing here is offered as a hosted service. It comes as is, without warranty (sections 15 and 16 of the license).
- **How it is written:** most of the code, the tests and the documents are written by an AI assistant (Claude, by
  Anthropic), directed by the person who keeps the project and held by the tests and the rules in
  `docs/principios.md`.
