- **An automation can start when a collection changes.** «Cuando cambia una colección» hears a row made, modified (any field,
  or only those chosen) or deleted, among «Solo estas filas», and gives it with what it held before. A notice for each
  expense over 100 €, or a repeated task that makes the next one when it is marked done.
- **An automation can start when a file is uploaded.** «Al subir un archivo», in a collection and for a kind of file if
  wanted. What is read of a file counts as from outside.
- **Once per row, and never in a circle.** The changes of a row are joined until it has been still for some seconds. Nothing
  starts by its own writes, by «Deshacer», by an import or by what comes from outside by itself; three automations in a
  chain at most, ten starts a minute, and past a hundred rows waiting one line of «Ejecuciones» says how many were left out.
  A server that restarts neither loses a start nor repeats it.
- «Publicar» says which automations its writes can start, the Mapa draws it, and a run has «Ver la fila».

Needs:
- The server first, then the desktop app: an older server offers neither of the two.
- An older app shows an automation that has them and cannot edit that step, so update the desktop app before using them.
- Before going back to an older server, turn off the automations that start this way: it does not start them, and what
  changes meanwhile is read when the newer one is back.
