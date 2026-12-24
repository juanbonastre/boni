- **«Parar» stops a turn that goes on after a card.** Once a card was answered, or a «Sí» given, the turn went on and
  «Parar» did nothing.
- **«Guardar» on a rehearsal that classifies or summarises a list and also creates or deletes rows of it** no longer
  stops halfway: each row keeps what the rehearsal showed, and only the new ones are read.
- **Automations: small faults** (task 251):
  - When the text an AI step gives has a link or HTML, which is not let through, the model is told once and may write it
    again; if it does it again, the step says that was the reason.
  - A value such as `{{ $('Paso').first().json.campo }}` gave nothing without a word: now the editor warns that the step
    gives no field `json`.
  - The «Conexiones» table of an «Agente» or a «Código» shows all its columns beside «Entrada» and «Salida»: each
    collection takes two lines where it does not fit.
- A quote in a note whose text starts with «[!note]» stays a quote when the note is opened again.

Needs:
- The server of this release for «Parar», «Guardar» and the AI steps; the desktop app for the table and the reason in
  words. No store migration.
