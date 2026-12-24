- **Automations: faults found by using the AI steps** (task 249):
  - An «Agente» with every field «Fijo» or «Expresión» could never create or modify a row. Now it does.
  - A «Fijo» left blank in a day, a number or an option was proposed and could not be accepted: the card said that the
    data had changed. Now it leaves the field empty, and under «Modificar» the step says so («Deja «Día» vacío»).
    A proposal that waits from before is still not accepted: discard it.
  - A «Fijo» in a field of several options, of money or of a day and hour was never saved. Now it is; an amount is in
    euros.
  - An automation published with such a blank under «Modificar» failed; with this release it runs and empties the field.
  - «Crear o modificar» by an amount of money could modify another row that had an amount; now only the one with that
    amount in that currency. A table's filter «es» finds an amount too.
  - A value a field does not take is no longer proposed: the step fails and says the field and its collection. When a
    model gave it, it is told and may give another.
  - In the Bandeja, «Corregir» showed a proposed box as not ticked and its options empty, and the card said `true` or
    `["o_…"]`. Now each shows as it is.
  - With the Bandeja open beside a step, its controls were too narrow to read. Now each takes the column's width.
  - On the phone, the number on «Bandeja» left out the suggestions that Inicio counted.
- «Medidas» called «Ejecuciones» the plans of the assistant's turns: now «Planes de los turnos»; the automations' runs
  are in «Índices, búsqueda y ejecuciones».
- What an assistant adds at the end of a note whose last code block was never closed is no longer more of that code.

Needs:
- The server of this release for what an «Agente» or a «Colección» writes and for the notes; the apps' own changes work
  with the server before it. No store migration.
