- The eight critical problems of the test campaign's report, each with its regression test:
  - Boni Calendar: changing a repeated event with «Todos los eventos» or «Este y los siguientes» changes only the
    events of that series, never another series or a loose event.
  - Boni Calendar: a change the server refuses no longer takes the other waiting changes with it: only the refused
    one is dropped and said, the rest are sent in order. Removing an event another device already removed is no
    longer a conflict, a deletion undone never ends in the trash, and a later change of the same event never writes
    over what another device changed.
  - Boni Calendar: a title or a place over 10,000 characters is not saved and the field says «Máximo 10.000
    caracteres»; Esc, the phone's back or a click elsewhere keep the text there until it is shortened (the cross
    leaves it). The palette and «Duplicar» keep to the limit too. The server answers such a request as refused with
    its reason, not as an error. A new event without a title but with something else written in it is kept.
  - Boni Calendar: «Cerrar sesión» removes the external calendars and their copies from the device, and the next
    account that signs in starts with its own. Another open tab never brings them back, the device's own calendars
    that no account got stay, and a device that signed out with an earlier version forgets them when the app opens.
  - Boni, pages: a page over a limit (a text, a heading, a code block, a button, the name, the number of blocks)
    keeps what was typed, says «Sin guardar» with the limit it passes, and is saved once it is back within it; the
    saved copy is never opened over text that is not saved.
  - Boni, pages: the same page changed in two tabs or devices keeps both changes: the page is saved with the version
    it started from, and when the server has a newer one both are joined block by block («Página combinada con otros
    cambios»). Ctrl+Z after that never takes out what was written in the other one.
  - Boni, tables: changing a column's type to one that would empty values says first how many («¿Vaciar N valores?
    Pulsa otra vez»), says afterwards how many it emptied with «Deshacer» (refused if a value of
    the column was written since, also for what Boni or an assistant did), and the table shows the values as they are.
    Boni's assistant and an assistant by the MCP are refused such a change with how many, and do it only with
    that number.
  - Boni, tables: a date with an hour opens in its cell with the hour the cell shows, and saving it keeps that hour; one
    left half written keeps the date it had.
- Left for the queue: after a failure of the network, Boni Calendar's waiting changes are sent again only at the next
  change or sync, with no retry of their own; a column's change of type whose answer never came is said without
  «Deshacer»; two browsers of one account are one device for the calendar's conflicts; dates in a table are written in
  Spanish with the app in English.
Needs:
- The server and both desktop apps of this release go together: a page is saved with the version it started from,
  and a column's type change that empties values is sent with its confirmation.
- Boni Android needs the new APK, through Obtainium: until then the phone, sending with the app closed what was left
  unsaved, writes over a page changed meanwhile on another device, and drops a page's save the server refuses.
