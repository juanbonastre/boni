- **«Funciones».** Code with a name, its inputs and its tests, written once in the «⋯» of «Automatizaciones» (or of an
  automation's editor) and called from a «Código», an expression or an «Agente»'s code as `$fn('iva', { importe: 100 })`.
  «Probar» runs its tests in the box without saving anything. An «Agente» can also have one as a code tool («Añadir de
  «Funciones»»).
  - A function calculates and reads, with the connections of the step that calls it. It does not save, and it does not
    call another function.
  - Changing one changes nothing that already runs: each published version carries its own copy. The screen says which
    automations go on with the earlier one, and publishing them again brings it up to date.
- **Templates in «Nueva».** The empty canvas offers five, under the triggers: a daily notice about some rows, a summary of
  the week, sorting rows with AI, asking before saving, and a notice when an automation fails. Choosing one copies its
  steps to a draft; it names none of the collections, and marks what is left to choose.
- Still to come of this phase: packages with automations, «Pedir a Boni» and «Escribir con IA».

Needs:
- The server first, then the desktop app: with an older server «Funciones» says that it needs a newer one, and templates
  work except the one that starts when an automation fails.
- A migration of the user's store (a table for the functions), made by the server as it starts.
- Before going back to an older server, publish without functions the automations that call one: it does not run them.
