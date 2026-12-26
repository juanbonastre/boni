- Changing a collection's shape no longer mixes up or loses values:
  - A collection put inside another keeps what each row says: the values of a list go by their names, and one that does
    not fit there stays where it is, with a notice that says which column, why and what to do. The collections inside it
    are looked at too. A deleted column is no longer in the way.
  - Taken back with «Deshacer», it is as it was; what was written or changed since stays.
  - A row moved with «Mover a…» keeps what the other collection has a column for, by its name, and the notice says what
    has no place there. «Deshacer» brings it back, never over something newer.
  - In «Diagrama», «Deshacer» after leaving a collection on another puts it back in the one it was in.
  - «Historial» shows the names of a list's values also after the column became a text or the row was moved.
  - What was chosen without connection, or in a window that had not seen the change yet, arrives as what was chosen, also
    when the column became a text, or the row or its collection was moved meanwhile; when there is no place for it, the
    notice names it.
  - What a field's limit hid from an assistant stays hidden in the row's history after the row is moved to another
    collection.
  - Left as it is: a saved view that filters by a value of the moved collection's list has to be given that value again
    when the other collection's list calls it by another id.
Needs:
- The server and the apps together for what is written before seeing a change: with only one of them it goes on as before.
