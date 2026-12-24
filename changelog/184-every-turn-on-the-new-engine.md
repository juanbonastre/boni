- **The assistant's turns run on the new engine, all but a rehearsal.** Turns that kept the old engine (an answer that
  names the row just created, a list without a title, a count, a condition on the second row found, a list a search
  gave, a question by a property or with computed options) now run on the new one step by step, and give the same
  rows, proposals, cards and answers. Nothing in the apps changes. «Parar» also stops, before its next step, a turn
  that calls no model.
- `server_measures` and `diagnose` say how many turns run step by step, and why, apart from those still on the old
  engine.
