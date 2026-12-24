- The history of your records takes far less space: each change keeps only the fields that changed, and a long text only
  the words that did. With an invented store of your size, 25,000 changes go from 238 to 18 MB. A row's history,
  «Recuperar» and Undo do the same as before, with the changes made before this too, and nothing in the apps changes.
  The one difference: a row's history no longer names a field that was written with what it already had.
- The server moves it by itself while it answers: a sealed copy first, then the conversion with each change compared
  with what it said, seven days with both forms, another copy and, at night, the old form emptied; the next restart
  packs the file. If anything does not agree it stops with nothing lost, and says so in its log, in
  `diagnose` and in `server_measures`.

Needs:
- The server alone, with free disk for twice the store; the apps of any version work with it. The store grows a little
  for the first seven days.
- Going back in those seven days: the earlier server, or `BONI_HISTORY=ops` with this one. Once the old form is emptied
  an earlier server cannot write in that store: only the copy made just before is left, kept for 30 days.
