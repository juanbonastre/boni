- **Automations: the rest of the AI steps** (task 129):
  - An «Agente» made in the editor could not write any field, although its permissions said «Decidido por un modelo»:
    the engine refused every value. A permission taken out of «No» now starts with every field of the collection, and
    says how many («5 campos · hasta 20»). An «Agente» made before says «ningún campo»: open its limits and choose
    «Decidido por un modelo» in the fields it may write.
  - Under «Crear» and «Modificar», a field may be an «Expresión», with its value at the tested row under it, and one
    the model decides has a line, «Para qué es», that the model reads.
  - «Las hace este código» and «Herramientas de código» (in «Añadir opción») of an «Agente» are written in the editor
    of a «Código»: errors underlined, names completed, and the button that connects a collection.
  - «Extraer datos», «Clasificar», «Resumir» and «Escribir texto» can be added, under «Usar IA». The options of a field
    of «Respuesta» are a list; before, what was typed there was always refused.
  - A «Sugerencia» asks in plain words: «Has aceptado 19 de 20 propuestas de «Analista» en Tareas. ¿Quieres que guarde
    sin preguntar?». A run's proposal, and «Permiso» of a «Colección», say how many of its last ones were accepted.
  - A run shows the whole answer of its «Responder», not only its first 200 characters.
  - «Llega un correo» no longer says «500 en cola» in an automation that is not Boni's.
  - A list of fields stops offering «Añadir» at its most (12); a read a connection does not allow says «su conexión no
    lo deja».
  - Still missing: the time a real model takes per batch of texts, which is measured by hand, and a test that paints
    the phone's notice of a question.

Needs:
- The server of this release for JavaScript in a fixed value, the count on a run's proposal and the whole answer of a
  run. With the server before it the rest works; the last two show nothing
  new, and a step with JavaScript in a fixed value fails when it runs, without saving. No store migration.
