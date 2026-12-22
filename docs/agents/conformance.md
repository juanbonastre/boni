# Does the change do what its design says? (the review before «hecha»)

Decided 2026-11-05 (task 64, measure C), because phases F1–F6 of `docs/flujos.md` were called done while points of their design
were missing. «Mis datos» was not the collection page that §4.7 said, and the audit (task 63) found nine more. The
reason: the phase was judged against its row in the phase table and the single example in its criterion, not against
each point of the design. The same agent had designed it, built it and judged it.

So before a phase or a task is called finished (its PR, the design's phase table, the CHANGELOG), an agent that did not
build it reviews it. In Claude Code that is the `conformance-reviewer` agent (`.claude/agents/conformance-reviewer.md`,
Opus 5.6 at medium effort), started for this alone with only what is below; another assistant does the same in a fresh
conversation.

One round (decided 2026-11-11, after a day of building one task spent 40 % of the week's quota): the builder fixes what the table
finds and tests it. A second round only for the rows the builder changed, with those rows and their diff, never the
whole change again. The reviewer runs no `make check` and no e2e, reads each file of the diff at most once, and greps
`docs/principios.md` instead of reading it whole.

## What the reviewer gets

- The design's section the phase builds: the paragraphs and bullets, quoted whole, with the file and the heading. Give
  the whole section, not the row of the phase table; also give the design's decisions (§ «Decisiones») that apply,
  and its «Cuando falla» (below).
- The change: `git diff origin/main...HEAD`, or the PR's diff.
- The criterion of done of the task (its first line in the queue).
- When the change touches a screen: the PR's table «What can go wrong» (below), as the builder wrote it.

Nothing else: no summary of what was built, no conversation. The review is only worth something if it does not start
from the builder's account.

## What the reviewer answers

A table with one row per point of the design. A point is a sentence or a bullet that says something can be seen or
done. Each row has:

| Point (quoted, short) | State | Evidence | What is missing |
|---|---|---|---|
| «Un flujo inválido se guarda como borrador, nunca encendido» | missing | `apps/server/src/flows.ts` `saveUserFlow` refuses an invalid one | saving a draft |

- **State:**
  - **done** when the change does it and a test shows it (name the test);
  - **partly** when something of the point is missing;
  - **missing** when nothing of it is there;
  - **out of the phase** when the design gives it to another phase (quote where).
- **Evidence**: a file and a function or a line, and the test that shows it. «It seems to» is not evidence: read the
  code.
- The reviewer judges only against the design's words. Where the code does something else on purpose, it is «partly»
  or «missing» until the design says so. A good reason in the PR is for the owner to accept, not for the reviewer.
- The design's «Cuando falla» and the PR's table «What can go wrong» get rows of their own (next section).

## What fails: «Cuando falla» in the design, «What can go wrong» in the PR

Decided 2026-12-22 (task 212, `docs/principios.md` T-27), after a testing campaign found 553 problems, 345 of them
against a written rule: each agent had tested against its own design, and the rules of the interface were checked by
eye. The two are the two ends of one thing: «Cuando falla» says at design time what the table proves at PR time.

### «Cuando falla», in every design

A design (the Spanish design docs under `docs/`) carries a section «Cuando falla» of five entries, in Spanish like
the design, one bullet each (`- **Límites**: …`), one to three sentences, never five sub-headings. Each says what the
person sees and what happens to their data:

- `Límites`: the maximum length, quantity or size, and what happens beyond it. A number, or who decides it and when;
  «unos» or «muchos» counts as missing.
- `Errores`: the server refuses, no network, a step fails halfway, a step is cut and starts again.
- `Conflicto`: two tabs or devices, the thing changed underneath; with a migration, what is written while it runs.
- `Vacío`: no data, first use, no results, a result that becomes empty after having had something.
- `Móvil`: a phone-sized screen, touch, no hover.

How it is written:

- **Where.** A design built in phases carries one per phase, at the end of the phase's section («Cuando falla (D2)»),
  or under the phase table when the phase has no section; what holds for every phase is said once and cited. A design
  without phases carries one.
- **No duplication.** What a numbered rule or another section already says is cited, not repeated: the section adds
  what is not said elsewhere. In a design with numbered rules, a new behaviour is a rule with its id and its phase, and
  the entry cites it (T-10: a plain bullet asks for no test). A bullet never starts with a rule's id:
  `scripts/design-rules.mjs` would read it as a rule.
- **A phase with no screen** answers the same five: what the person sees is where they find out (a notice, the log,
  nothing). «Móvil: no aplica» holds only when the phase's criterion of done names nothing the person sees.
- **Does not apply.** An entry that does not apply says so, with its reason.
- **From when.** A design or a phase's section written from 2026-12-22 on, and a phase of an earlier design built from
  then on: its section gets «Cuando falla» before the phase's first PR, and the brief names it. Earlier designs are not
  rewritten whole.

The reviewer: a design section handed to it without «Cuando falla», or lacking one of the five entries, gets a row
`missing` for each entry lacking; so does an entry that says «no aplica» with no reason, or with one the phase's own
criterion of done contradicts. What the section says is compared with the change like any other point of the design.
Such a `missing` is a fault of the design: the builder writes the entry in the same PR, and a decision that is the
owner's goes to the queue.

### «What can go wrong», in every PR that changes a screen

A PR that changes a screen (what a person sees or does: `apps/boni-web/src`, `apps/calendar-web/src`, a desktop
app's own windows, notices and menus, an Android app's UI) carries in its body a section «What can go wrong» with this table: exactly these eight rows, in this order,
with these labels.

| What can go wrong | Test, or «does not apply» and why |
|---|---|
| The server refuses it | |
| Over a limit | |
| No network | |
| Another tab changed it | |
| Reloaded halfway | |
| Esc and Tab | |
| Undo | |
| Mobile and English | |

- `The server refuses it`: the server answers with an error to something the app did send: what the person sees, and
  that nothing is lost (a refusal because something changed elsewhere is `Another tab changed it`).
- `Over a limit`: each limit the change adds or shows, in the field and in the server.
- `No network`: offline, and a request that never answers; say which of the two each test does.
- `Another tab changed it`: another tab or device changed the same thing meanwhile; what each one ends up seeing.
- `Reloaded halfway`: a reload or a close with something typed or sent and not yet saved; a reload after saving does
  not count.
- `Esc and Tab`: what Esc does with what was typed, as `docs/design-guide.md` says for that control (some keep it: do
  not write «Esc cancels»); the Tab order; where the focus returns.
- `Undo`: it undoes the action whole, also when something changed since; or the design says it cannot be undone.
- `Mobile and English`: both by name: a phone-sized viewport, and the English strings on screen; the type-check or a
  text compared with `t()` is no evidence.

How it is filled:

- Each row carries the test that covers that case for this change (its file and its title; a test that runs in CI: a
  skipped or quarantined one does not count), or «does not apply» and why.
- **Several screens in one PR:** each row answers for each screen by name; a screen left out of a row is `missing`.
- **Does not apply:** the reason names what in the diff makes the case impossible (no free text, nothing is sent, no
  new control). «Unchanged» or «as before» is not a reason: name the existing test.
- **Honest gaps:** when a case applies and no test covers it, the builder writes the test; if it cannot go in this PR,
  the row says `missing` and names the task that adds it, never a test stretched to fit. It stays `missing` for the
  reviewer and goes where every `missing` goes (next section): it is not a third way to pass.
- Eight rows and no more: a long checklist gets skipped, so the list does not grow without a decision.

The reviewer gets the table with the diff, and answers one row per label and per screen in its own table, with the
usual states (done / partly / missing). For each, it opens the named test and quotes two lines: the one that makes
the failure happen (the refusal, the cut network, the second tab, the reload before the save, the key, the viewport or
the language) and the one that checks what the person sees or keeps. If either is not there, the row is `missing`,
whatever the title says. A simulated server that refuses proves the screen, not that the real server refuses. A
reason for «does not apply» holds only if the diff shows it. A PR that changes a screen and carries no table: the
eight rows are `missing`.

## What the builder does with it

- The table goes in the PR's description.
- Every row that is not «done» either gets done in the same PR, or goes into the queue (the task of the phase or a
  new one), the design's phase table («salvo …») and the PR's changelog fragment (`changelog/`, T-20), which the
  release collects into its entry.
- Merged with CI green (T-13: «passed on this exact tree, here or on the PR»), the phase is «en main»; with nothing
  left but the owner's own trial, it leaves the queue as hecha (`AGENTS.md`, «How a change is made»).
