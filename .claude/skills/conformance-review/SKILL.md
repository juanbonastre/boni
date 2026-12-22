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

## Mistakes already made

- Phases F1–F6 called done with points of their design missing (2026-11-05): they were judged against the phase
  table's row and one example, by the agent that built them. Give the whole section, never the row.
- A brief that carries the builder's summary makes the review start from the builder's account: leave it out.
- «En main» is not «hecha»: merged with CI green is «en main»; «hecha» is the owner's word (`AGENTS.md`, item 4).
