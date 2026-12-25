---
name: conformance-review
description: Start the independent review of a phase or task against its design, before it is called finished (its PR, the design's phase table, the CHANGELOG). Use when a builder's change is ready and its PR needs the point-by-point table.
---

# The conformance review

What the reviewer gets, what it answers and what the builder does with the table are in
`docs/agents/conformance.md`; the reviewer itself is `.claude/agents/conformance-reviewer.md` (Opus 5.6, medium effort).
Read the first before briefing the second. This skill only says how to start it right.

## Order

1. Find the design's section the change builds (in `docs/automatizaciones.md`, `docs/sistema.md`, …: grep its
   heading, read only that range) and its «Decisiones» that apply. A design with numbered rules: `make rules` lists
   what is left.
2. Start the `conformance-reviewer` agent with only: the section quoted whole with its file and heading, with its
   «Cuando falla» (or a note that it has none: each missing entry is a row `missing`), how to get the diff
   (`git diff origin/main...HEAD`), the task's criterion of done, and, when the change touches a screen, the PR's
   table «What can go wrong» as the builder wrote it (or a note that it has none: its eight rows are `missing`;
   T-27). Nothing of what was built. It also
   holds the change's tests to `docs/agents/tests.md`: the rules it gives to review are its to check (T-23).
3. One round. Fix and test what the table finds; a second round only for the rows changed, with those rows and
   their diff.
4. The table goes in the PR's body; every row not «done» is done in the same PR or goes into the queue, the design's
   phase table and the PR's changelog fragment (`changelog/`, T-20).

## What makes it worth doing

- Give the whole section, never the row of the phase table: judged by the row, phases were called done with points missing.
- Leave the builder's summary out: with it, the review starts from the builder's account.
- One review per task. A task with no design section is judged against its criterion of done; a change of documents, or
  one a test already proves whole, needs none.
