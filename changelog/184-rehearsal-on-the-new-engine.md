- **A rehearsal runs on the new engine too, so no turn of the assistant uses the old one.** What it shows, its card and
  what «Guardar» does are the same as before. A reader (a summary, a classification) inside a rehearsal is not asked
  again when «Guardar» checks the card, so the card no longer comes back only because the model answered with other
  words. A rehearsal now has the ten minutes of work of any turn on the new engine.
- **An answer that says a date shows it as a date again** («24 dic 2026», not «2026-12-24»), and one that says something
  come from outside marks it again. Since most turns moved to the new engine, some of those answers reached the app as
  one text already written.
- A turn the new engine refuses stops with `engine-invalid` and nothing done, where it used to go on in the old one. The
  old engine is still there: `BONI_TURN_ENGINE=before` goes back to it.
- What the old engine leaves after each plan of the comparison is kept in the repository, so the comparison outlives it.
