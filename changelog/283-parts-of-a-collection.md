- **A level for one field, or for some records, of a collection** (task 283, the rest of the fourth part of «Datos»). In Ajustes →
  Privacidad, «Quién llega» has a button «Partes…» for each assistant, automation, extension and the mail. There you choose
  a field, or the records that match a filter, and give it «Nada», «Lee» or «Propone». Nobody has any until you add one.
  - With «Nada», for that one the field or the records do not exist: not in a search, a filter, a sum, a chart, a
    function, an error or the Bandeja. Nor does it read your conversations with Boni or the extensions' own records,
    which may tell of it, and a page's block that uses it says only its kind.
  - An assistant with a part limited can no longer change that collection's columns. The list says so.
  - For the mail, a field at «Nada» is left empty, and a mail that matches the filter is not saved: it stays in your mailbox.
  - If the column of a filter is deleted, or made another kind, or loses the option the filter asks for, that part limits
    every record until you edit it or remove it, and the list says so.
  - The limits go with what you duplicate, reorganise, export or install again.
- An assistant is no longer told that a name is taken when the collection that has it is hidden from it.
- A package removed and installed again keeps the levels you had given its automations.
- An image whose address a model hides under a name elsewhere in a note becomes a link, as the other images a model adds.
- The key of an assistant made without a scope opened every route of the server, the one that sets these limits among them.
  From the first time an assistant uses it, it is good for its tools alone. All its tools go on working.

Needs:
- If a script of yours uses the same key as an assistant for anything else, it stops with «mcp-only». Give it its own, made
  with `node src/cli.ts token <name> <device> --app`.
- The server first. The apps from before it go on working and do not show «Partes…».
- Going back to an earlier server keeps the levels of whole collections, but that server knows nothing of their parts: while
  it runs, what you hid by parts can be read again. Back in this one they hold as before, except for a column or an
  automation duplicated meanwhile: look at its levels.
