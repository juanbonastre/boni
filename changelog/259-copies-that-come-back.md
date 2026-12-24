- **The daily copies are opened as soon as they are made, the way a recovery would** (task 259). Nothing changes in the
  apps. Until now a copy cut half way by a restart or a full disk kept the day's name and was taken as good, without a word.
  - A copy that does not come back whole is made again, and if that one fails too a notice says so. No older copy is deleted
    until a new one has opened.
  - From nothing: the folder of copies and `secret.key` are enough to have the whole of Boni on an empty server. The steps
    are in `docs/servidor.md`, «Recuperar Boni desde sus copias», and were followed as written with copies of releases 55, 60 and 63.
  - «Ajustes → Servidor → Medidas» says how many copies there are and whether each would come back whole, and so does
    `server_measures` to an assistant.
  - A new command, `check-backups`, opens every copy the server keeps, with each of its files, and says which would not come back.
  - Recovering a copy no longer stops at the first damaged file: the rest comes back and what is missing is named.
