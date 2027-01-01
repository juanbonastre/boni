# Boni como un sistema de flujos: todo lo que hace, a la vista; las mismas acciones para todos; Boni sobre la pantalla

## Índice

Una línea por apartado, para abrir solo el que hace falta y no el documento entero. Cada línea empieza por el título
del apartado tal como está escrito: se busca (`grep -n '^### 4\.7 ' docs/sistema.md`) y se lee desde ahí hasta el
título siguiente. Quien añade, quita o renombra un apartado cambia su línea aquí.

- **Antes del 0** (lo que sigue a este índice): el estado del diseño y de sus fases (F7 a F13), la parte de flujos que rehace `docs/automatizaciones.md`, el contexto de la propuesta y los documentos que amplía.
- **0. Resumen**: el diseño en siete puntos: una lista de acciones, todo lo que Boni hace solo como flujo, el mapa, las extensiones como paquetes, las páginas conectadas, Boni sobre la pantalla y el orden.
- **1. Lo que se pidió (2026-11-05)**: los ocho puntos pedidos, numerados.
- **2. Lo que hay hoy (T-05)**: solo sus dos apartados.
  - **2.1 Lo que ya va en esta dirección**: tabla de las piezas que ya existen (planes y políticas, flujos como datos y las demás), dónde están y lo que ya dan.
  - **2.2 Lo que no cuadra (leído en el código y probado en la app)**: los siete desajustes encontrados al leer el código y probar la app.
- **3. Las palabras**: ocho palabras, cada una para una cosa (conector, disparador y las demás), con ejemplos y lo que es hoy.
- **4. La estructura**: solo sus nueve apartados, 4.1 a 4.9.
  - **4.1 Una lista de acciones para todos**: qué declara una acción, lo que se decide solo con su toque o solo en su sitio, la prueba, y cómo quedó (tareas 86 y 95): las acciones por área, las rutas, la app y el MCP.
  - **4.2 Todo lo que Boni hace solo es un flujo**: los flujos de Boni con su disparador, la pieza de Boni, cambiar un flujo de Boni, el ejemplo de «Leer correo» y cómo quedó (tarea 83): «Traer correo», «Revisar la guía», «Aviso del presupuesto».
  - **4.3 Los disparadores**: la tabla de disparadores con su origen, y los topes de una cadena y de un disparador.
  - **4.4 El mapa**: el grafo que se calcula: qué es, qué se ve, cómo se abre, dónde vive, «Ver en el mapa» y cómo quedó en la F8 (el Recorrido, una ejecución encima, las llamadas y el coste).
  - **4.5 Las extensiones pasan a paquetes**: dónde vive cada parte de una extensión, cómo quedó el paso «Función» y los ejemplos (Correo, Conciliación, Bancos).
  - **4.6 Páginas conectadas**: los valores de una página, los enlaces y botones con acción o con flujo, el chat de la página, el ejemplo de Gastos y lo hecho por puntos (tarea 87).
  - **4.7 Boni sobre la pantalla**: el círculo y `Ctrl+E`, lo que Boni ve y lo que hace, «Señalar», cómo quedó cada parte (de la primera a la undécima) y lo que falta.
  - **4.8 Agentes que se hablan**: un flujo le pasa algo a otro solo por datos, con su procedencia: la defensa contra la propagación.
  - **4.9 Páginas y colecciones en ventanas propias**: varias a la vez en el escritorio, lo que se queda en la ventana principal, lo escrito en cada una y la vista previa de Boni Calendar.
- **5. ¿Se puede hacer bien, y que aguante?**: lo que sigue siendo código a propósito y la tabla de riesgos con cómo se cubre cada uno.
- **6. Cómo lo hacen otros (revisado el 2026-11-05)**: lo que se tomó de n8n, Home Assistant, dbt y Dagster, Grafana y Metabase, Notion, Apple App Intents y VS Code.
- **7. Qué cambia en el código (cuando toque)**: tabla de lo que hay hoy y lo que habrá después, por pieza.
- **8. Fases**: la tabla de F7 a F13: qué es cada una, su criterio de hecho y lo que ya está en main.
- **9. La cola, adaptada (aplicada en Boni el 2026-11-05)**: qué le pasó a cada tarea de la cola.
- **10. Decisiones (2026-11-05: las recomendadas)**: las nueve decisiones, cada una con la recomendada primero.
- **11. Principios que entrarían (cada uno con su prueba, en el PR de su fase)**: los principios que el diseño añade, amplía o sustituye, con su fase.

**Decidido el 2026-11-05: las opciones recomendadas** (las nueve de §10), con un cambio: el atajo de Boni sobre la
pantalla es `Ctrl+E`, no `Ctrl+J` (§4.7). Las fases F7 a F13 son las tareas 83 a 89 (§8): la primera parte de F7 está
en main desde el 2026-11-05 y F8 (el mapa) en main y hecha desde el 2026-11-06, con lo que se vio al probarla (la
90; §4.4, «Cómo quedó»).

**Su parte de flujos se rehace (decidido el 2026-11-15)** como «Automatizaciones» (`docs/automatizaciones.md`, fases F14 a
F19). El motor, el editor y las rutas de los flujos se quitaron el 2026-12-30 (tarea 130): donde este documento dice
«flujo», hoy es una automatización, y manda aquel. De sus fases: lo abierto de la F11 (tarea 87) es la F17 de allí; la F12 (tarea 88), la
F18; la F13 (tarea 89), la F19.

Propuesta (2026-11-05). Contexto: la aplicación de Boni había crecido bastante y de forma poco
planificada, y la vista de flujos y modelos que se había añadido no resolvía el problema. Durante la revisión se
planteó además si tiene sentido hablar de extensiones como tal, ya que más bien son modificaciones del flujo de
Boni y no están completamente aisladas.

Amplía `docs/flujos.md` (F1–F6, en main), `docs/extensiones.md` (§3 la extensión, §6 el Lienzo, §8 el asistente que ve
la pantalla, §11 las funciones), `docs/conversacion.md` (C3–C7) y `docs/nucleo.md` §7.5 y §7.9 (el registro de
herramientas). Ninguna regla de seguridad cambia: el modelo planea y el código decide (A-01). Lo que cambia es cuánto
de Boni se ve, quién puede hacer cada cosa y desde dónde.

## 0. Resumen

- **Una lista de acciones para todos.** Hoy la app cambia cosas por 76 rutas de su API y la IA tiene 14 herramientas
  (`packages/agent/src/tools.ts`): no puede crear una página, poner un bloque, cambiar una vista ni abrir nada en la
  pantalla. Cada cosa que se puede hacer en Boni pasa a ser una **acción** con su nombre, sus argumentos, su clase de
  efecto y su Deshacer, y la llaman igual un botón de la app, un paso de un flujo, el planificador y el MCP. «Lo que
  hace la IA lo puede hacer el usuario, y al revés» lo comprueba el CI. Lo que solo decide el dueño (aceptar, encender,
  abrir lo cerrado a la IA, la zona peligrosa) la IA lo prepara y el dueño lo confirma con un toque, o lo hace él en su
  sitio.
- **Todo lo que Boni hace solo es un flujo, y se ve.** Traer el correo, leerlo, revisar la guía, aprender de las
  decisiones, la conversación y los avisos son flujos de Boni con sus pasos. Lo que tiene que seguir siendo código
  (leer un buzón IMAP, abrir un `.ics`, plegar un hilo) es un paso más, una **pieza de Boni** con sus ajustes a la
  vista, como un nodo de n8n: se ve, se configura, se quita o se cambia de sitio, y su interior no se edita. Pasa a
  ser dato lo que hoy está escondido entre las piezas: el orden, las condiciones y a dónde va cada resultado.
- **Un mapa en lugar de «Flujos» y «Modelos».** Boni entero es un grafo: conectores que traen datos a colecciones,
  disparadores que ponen en marcha flujos, pasos que leen y escriben colecciones, modelos que hacen pasos, bloques y
  botones de páginas que leen o lanzan cosas. El mapa se calcula de lo guardado y de la auditoría (nunca se dibuja a
  mano) y se abre desde una pregunta: «¿qué pasa cuando llega un correo?», «¿qué hace este botón?», «¿qué crea
  eventos?», «¿de dónde salió esta tarea?». El clic derecho en cualquier cosa de la app da «Ver en el mapa», y una
  ejecución se ve encima con lo que salió de cada paso.
- **Las extensiones dejan de ser un sistema aparte.** Cada pieza vive en su sitio: el conector con los conectores, la
  colección en «Mis datos», los flujos en el mapa, las funciones como pasos y su chat como un flujo con disparador
  «Chat». Queda el **paquete**: lo que llegó junto y se propone, se enciende, se versiona y se quita junto. En el mapa
  es un grupo («Correo», «Conciliación»).
- **Páginas conectadas.** Una página tiene **valores** (Categoría, Mes) que ponen sus controles; los bloques los usan
  en sus filtros, un enlace los pasa a otra página y el chat de la página los cambia. «¿Cuánto gasté en restaurantes
  en octubre?» pone los dos valores, las gráficas cambian y la cifra la calcula el código.
- **Boni sobre la pantalla.** Un círculo abajo a la derecha y `Ctrl+E` abren la conversación en una ventana sobre lo
  que esté abierto. Boni ve lo que ve el dueño como datos (la página, los bloques, las tarjetas de la Bandeja, las filas,
  con sus valores), no como píxeles; hace lo que haría el dueño con las mismas acciones de los botones, resaltando lo que
  toca; `Ctrl+Shift+E` es «Señalar»: lo que el dueño marca entra en la conversación como «esto». Lo cerrado a la IA no
  llega, y lo de fuera llega como asas.
- **Primero, depurar** (lo primero que se necesita ahora es depurar el sistema). El orden
  propuesto: lo de Boni a la vista (F7) y el mapa (F8); Boni sobre la pantalla (F9), con las herramientas de hoy; la
  lista de acciones por áreas (F10), que Boni sobre la pantalla gana según llegan; y después páginas conectadas (F11),
  disparadores por colección (F12) y paquetes (F13).

## 1. Lo que se pidió (2026-11-05)

1. Ver exactamente lo que hace la IA, con flujos al estilo de n8n, incluidos los flujos propios de Boni, no solo
   los que se añaden después.
2. Seguir con «todo lo que puede hacer la IA lo puede hacer el usuario», aunque más tarde se cierre lo que se puede
   cambiar de un flujo para evitar errores humanos y hacer la aplicación más robusta; y al revés: lo que
   hace el usuario, la IA.
3. Las extensiones: hasta qué punto la del correo se integra con el resto de flujos, si tiene sentido aislarlas y si
   tiene sentido hablar de extensiones.
4. Boni como un conjunto de flujos que casi todos se relacionan entre sí de alguna forma: modificando
   colecciones, por conectores o con agentes que hablan entre sí.
5. No dividir «Flujos» y «Modelos»: entrar por lo que se quiere ver. Agrupar y filtrar por disparadores; ver qué pasa
   con unos conectores; desde el clic derecho en un botón, el diagrama del flujo que lo usa; poner en el centro una
   acción («qué acciones crean en el calendario eventos») y ver cómo se conecta; ver los flujos que nacen de una
   entrada de datos. Una taxonomía pensada de todo esto, sin mezclar conceptos.
6. Páginas como paneles: un formulario que controla los filtros de una gráfica por ids (en la misma página o en otra),
   su diagrama con el clic derecho, y un chat dentro de la página con su meta-prompt que, al preguntarle «cuánto he
   gastado en tal categoría», actualice las gráficas.
7. Boni superpuesto, como el chat de Notion: un icono abajo a la derecha o una combinación de teclas; que pueda hacer
   todo lo que hace el usuario (pulsar botones, desplazar, crear, eliminar) salvo en lo que no tenga permiso; que vea
   lo mismo que el usuario (la pantalla principal con la Bandeja abierta, una página, la barra lateral); y otra
   combinación para un modo selector que marque una parte de la interfaz.
8. Pensar si se puede hacer bien y mantener estable que nada esté «hardcodeado» sino en un formato estructurado y
   modificable; mirar n8n; probarlo en la interfaz; refactorizar lo que haga falta; adaptar la cola.

## 2. Lo que hay hoy (T-05)

### 2.1 Lo que ya va en esta dirección

| Pieza | Dónde | Lo que ya da |
|---|---|---|
| Planes, intérprete y políticas | `nucleo.md` §7.2 y §7.5; `plan.ts`, `agent.ts`, `policy.ts` | Todo lo que hace un modelo es un plan que el código interpreta bajo P1–P19. Es la base de lo que sigue y no cambia |
| Automatizaciones como datos | `automatizaciones.md` (antes, `flujos.md` F1–F6); `apps/server/src/automations/` | Pasos y flechas, por versiones; editor; «Probar» en seco; horarios; la IA solo propone automatizaciones; quién lee y escribe cada colección (D-41 a D-45) |
| «Leer correo» corre desde su automatización | `mail.ts`, `automations/boni.ts`, D-42 | La lectura de cada correo ya es un documento guardado |
| El Recorrido | `trace.ts`, D-39, F3 | Una ejecución paso a paso; desde la 90, con palabras en el Registro y dibujada sobre el mapa |
| «Mis datos» como colección con «Diagrama» | F6b; D-04, D-40, D-45 | Una vista que se calcula del esquema y de la auditoría, nunca a mano |
| Extensiones con funciones en una caja | `extensiones.md` §11; E1–E3; A-08 a A-10 | Código de un modelo, aislado, que solo el dueño activa |
| La conversación guardada y en vivo | `conversacion.md` C1 y C2 | Turnos con sus pasos, parar, Deshacer por turno |
| Diseñado y sin hacer | `extensiones.md` §6 y §8; `conversacion.md` C3–C5 y C7; la 63 (puntos 1, 2 y 12) | `data-boni-ref` en cada componente; el asistente que ve la pantalla con «modo señalar»; la ventana, el bloque «Chat» y el círculo; «Flujos» como colección; el lienzo general calculado; un botón que ejecuta un flujo |

### 2.2 Lo que no cuadra (leído en el código y probado en la app)

Probado el 2026-11-05 en un servidor local con la web de main y una cuenta inventada: Tarea y Evento dentro de Agenda,
«Leer correo» tal como lo guarda Boni con esas dos colecciones, y un «Resumen diario» a las 8.

1. **Hay dos dibujos de Boni y ninguno está entero.** «Flujos» enseña los flujos guardados; «Modelos» enseña
   `packages/agent/src/pipeline.ts`, declarado a mano (A-16 obliga a que no le falte un nodo, pero no sale de los
   flujos: la 63, punto 2).
2. **Lo que rodea a «Leer correo» no se ve.** El lienzo enseña 9 pasos (Leer, Lectora, Decisora y seis «Crear»).
   Fuera, en `mail.ts` (2.041 líneas), van: traer el correo cada 5 minutos; las reglas de la guía que saltan a un
   remitente o lo llevan a una colección; lo pendiente del remitente; la invitación `.ics`; las relaciones que
   encuentra el código; plegar el hilo (D-29); «Aceptar solas»; y después, la revisora (cada 20 decisiones) y los
   aprendices. Es justo lo que el dueño necesita ver para depurar.
3. **El lienzo habla como el código.** El disparador enseña once nombres internos (`$mail`, `$userIn`, `$prefill`…,
   contra I-08). Los seis «Crear» son colecciones × módulos más la invitación («Crear Tarea» tres veces): lo que
   genera `mailPlan`, no un flujo pensado para leerse. Y al abrirlo, el lienzo sale tan alejado que no se lee (a 860 y
   a 1.440 px de ancho) hasta pulsar el botón de encajar.
4. **La IA puede mucho menos que la app.** La API tiene 76 rutas que cambian algo (33 del agente, 23 de datos, 8 del
   correo, 6 de calendarios, 4 de páginas y 2 de la cuenta); la IA, 14 herramientas. «Añadir paso» ofrece los
   lectores, la decisora, datos (consultar, leer, calcular, buscar, ver tipos, crear, cambiar, borrar, crear tipo,
   añadir campo y recordar), avisar, preguntar y responder: nada de páginas, vistas, botones ni otros flujos. D-41
   solo se comprueba para los pasos de un flujo.
5. **Nada en la pantalla dice qué es.** Ningún componente lleva `data-boni-ref`, y el botón de una página solo abre
   «Apuntar gasto», de la v1 (`packages/views/src/catalogue.ts`). Desde la tarea 417, el formulario de cualquier
   colección (D-177).
6. **Una extensión, cuatro sitios.** La del correo declara su flujo en su manifiesto (`flows: [{ on: { created:
   "correo" }, plan: "read-and-propose" }]`) y además es «Leer correo» en el diario; su buzón y su guía están en
   Ajustes → Correo, su estado en Ajustes → Extensiones y su colección en «Mis datos».
7. **Lo que configura a la IA está repartido** entre Ajustes (Modelos, Privacidad, Decisiones, Extensiones, Correo) y
   «Flujos → Modelos». Sin modelo, «Modelos» pinta `agent-off` en rojo y una frase que lo explica (I-08 y
   `design-guide.md` §5).

## 3. Las palabras

Lo que se cruza en lo que dice el dueño es que unas palabras nombran **de dónde llega algo**, otras **qué lo pone en
marcha** y otras **qué se hace**. Ocho palabras, cada una para una cosa:

| Palabra | Qué es | Ejemplos | Hoy |
|---|---|---|---|
| **Conector** | Una conexión configurada con algo de fuera, que trae datos a una colección | Correo (un buzón), Calendarios de fuera, Bancos (la 4b), los asistentes por el MCP | `sources` de una extensión; Ajustes → Correo |
| **Colección** | Los datos; lo que los flujos comparten | Correos, Tarea, Movimientos | Igual |
| **Disparador** | Lo que pone en marcha un flujo | Llega un correo; cada día a las 8; pulsas un botón; escribes en un chat; una tarea se marca hecha | `on` de un flujo |
| **Flujo** | Un disparador y sus pasos | Leer correo, Resumen diario, Conversación | Igual |
| **Paso** | Una cosa que hace un flujo | Una acción, una lectora, la decisora, un agente, una pregunta, una respuesta, una función, una pieza de Boni | Nodo |
| **Acción** | Algo que se puede hacer en Boni, lo haga quien lo haga | Crear en una colección, mover, avisar, abrir una página, cambiar un valor de una página | 14 herramientas y 76 rutas |
| **Modelo** | Quién hace un paso que piensa | Haiku lee, Jev decide, Opus planea | Papeles (`models.ts`) |
| **Superficie** | Donde el dueño ve y toca | Una página, un bloque, un botón, una tarjeta de la Bandeja, un chat, un aviso | Componentes de la web |

Y dos palabras que no son una cosa nueva:

- **Agente** es un flujo con un paso «Agente»: un modelo que escribe el plan al ejecutarse, con sus instrucciones y
  solo con las acciones que se le dan. Boni en la conversación es el flujo «Conversación»; el chat de una página es
  otro, con sus instrucciones y las acciones de esa página.
- **Extensión** es un paquete de las piezas de arriba (§4.5).

Las preguntas que el mapa contesta:

| Pregunta | En el mapa |
|---|---|
| «¿Qué pasa cuando se activa este disparador?» | El disparador en el centro y lo que viene después |
| «¿Qué pasa con estos conectores?» | El conector en el centro: la colección que llena, los flujos que pone en marcha y lo que acaban escribiendo |
| «¿Qué hace este botón?» | Clic derecho en el botón → «Ver en el mapa»: el botón, su acción o su flujo y lo que cambia |
| «¿Qué acciones crean eventos en el calendario?» | Las colecciones con papel Calendario en el centro y, antes, quién escribe en ellas: flujos, la conversación, el dueño desde sus apps, Claude por el MCP; cada uno con cuántas veces |
| «¿Qué flujos nacen de esta entrada de datos?» | Un conector o una colección en el centro y lo que viene después |
| (nueva) «¿De dónde salió esta tarea?» | Clic derecho en la fila → la ejecución que la hizo, sobre el mapa |

## 4. La estructura

### 4.1 Una lista de acciones para todos

Amplía el registro de herramientas (`nucleo.md` §7.5 y §7.9). Una **acción** declara lo que hoy declara una
herramienta (nombre, argumentos con su papel, clase de efecto, título) y además:

- **Quién la puede pedir:** el dueño desde un dispositivo personal, el planificador en un turno del dueño, un flujo en
  segundo plano, un asistente por el MCP. La política sigue decidiendo cada llamada (P1–P19).
- **Cómo se deshace** y **cómo se confirma** (la tarjeta la pinta el código con los argumentos reales, como hoy).
- **Su nombre en una o dos palabras** (`i18n.ts`) y su icono: lo que sale en «Añadir paso», en «Buscar» (`Ctrl+K`) y
  en los pasos de un turno.

Lo que entra en la lista además de las 14 de hoy:

- **Lo que ya hace la app y la IA no:** páginas y bloques, vistas (filtros, orden, columnas), mover o renombrar
  colecciones, la Bandeja (aceptar, rechazar, corregir), flujos (encender, ejecutar), calendarios (añadir, separar,
  colores), los ajustes de un conector. Unas 60 o 70 acciones: varias rutas son la misma.
- **Las de pantalla:** abrir una página, una fila o la Bandeja, desplazarse hasta algo, resaltarlo, filtrar la vista
  abierta. Cambiar un valor de una página no es de pantalla: el valor se guarda con la página (§4.6), así que es la
  acción `pages.set_value`, una escritura de la página con su Deshacer (2026-11-12). No tocan datos ni pasan por el
  almacén; las registra la app, como
  WebMCP (`navigator.modelContext.registerTool`) o las App Intents de Apple, y solo las pide un turno del dueño en ese
  dispositivo.
- **Las rutas de la API pasan a ser un camino más** hacia una acción, con el origen «El dueño desde este dispositivo». Una
  ruta que cambia datos sin su acción no pasa el CI.

**Lo que solo decide el dueño.** Es el suelo de seguridad de siempre, dicho en un sitio:

- **Con su toque:** aceptar o rechazar propuestas, encender un flujo o un paquete, ejecutar un flujo (P8), borrar (P5)
  y lo que la política manda confirmar. La IA lo prepara y el dueño lo confirma en una tarjeta que pinta el código con los
  argumentos reales: «Aceptar «Reunión con secretaría» (jueves 6, 12:00)» [Aceptar].
- **Solo él, en su sitio:** bajar el nivel de una colección para la IA (A-04: lo privado se abre en su página), la
  zona peligrosa y las claves (A-05), entrar y los dispositivos. La IA puede llevarle allí («te abro su página para
  que la desbloquees»), nunca hacerlo.

**La prueba** (amplía D-41, A-16 y A-18): cada acción tiene su control en la app o su entrada en «Buscar», su
herramienta para la IA (o está en la lista de arriba con su porqué) y su escenario. Una acción nueva sale en los dos
sitios o en ninguno.

**Ejemplo.** «Boni, hazme una página Gastos con el gasto de este mes por categoría.» Hoy no puede: no hay acción de
páginas. Con la lista, su plan es crear la página y añadirle una gráfica, lo mismo que haría el dueño con «/» y «Gráfica»,
con Deshacer.

**Lo que hay (la 86, en sus tres partes: 2026-11-11).** El registro es la lista (`apps/server/src/actions.ts`,
`serverRegistry()`): cada acción dice su **área** (datos, páginas, Bandeja, flujos, Boni, extensiones, conectores…).

- **Páginas y vistas:** `pages.create`, `pages.add_block` (texto, título, gráfica o tabla de una colección por su
  nombre, con sus campos por nombre; también un botón o un enlace a otra página), `pages.change_block`,
  `pages.move_block` y `pages.remove_block` (lo que ya tiene la página, §4.6 punto 8), `pages.set_view` (diseño,
  orden, filtro, agrupación de una tabla),
  `pages.update` (nombre, icono, sitio) y `pages.delete` (siempre con su tarjeta). Las mismas que el editor: la
  página la escribe el sistema con quién la pidió (`by`) y la ejecución, así que el registro dice «Boni» o el
  asistente y Deshacer de la ejecución la deja como estaba (`apps/server/src/pageActions.ts`).
- **Bandeja:** `inbox.pending`, y `inbox.accept` / `inbox.reject`, que son **su toque** (efecto `touch`, regla P21):
  la IA las prepara, en un turno del dueño desde un dispositivo personal, y la tarjeta las pinta con el título de cada
  propuesta y su colección; nunca en un flujo ni por el MCP, y con argumentos que vienen de fuera no se piden.
  De lo que propuso una automatización, la tarjeta dice cuál es, cuántas filas cambia de cada colección y las primeras
  por su título; lo que ya no se puede aceptar (caducó, ya se decidió, o pide un «Sí» más en su propia tarjeta) para
  el turno y se dice, así que ninguna respuesta escrita antes afirma que se hizo (tarea 256). La tarjeta lleva también lo
  que la de la Bandeja dice de ella en ese momento («Hecho», «Pasado», «Ya está en el calendario»); si cambia antes de su
  «Sí», no se acepta y se dice, como hace el botón de la Bandeja (tarea 258).
  «Acepta estas dos» señala las tarjetas de la pantalla (`$screen.inbox`). `inbox.correct` acepta una corregida (otro
  título, otra colección), también su toque, con el mismo código que la ruta de aceptar (`acceptCorrected`); «Enlazar»
  y «Es el mismo» siguen siendo solo de la app.
- **Datos:** `schema.rename_type`, `schema.move_type`, `schema.update_field` (nombre, tipo, opciones de una lista: las
  que ya tenía guardan su id; un tipo que vaciaría valores se niega diciendo cuántos, `would-empty-3`, y solo se hace
  con ese número en `empty`, como en la app: tarea 209) y `entities.move` (una nota a otra colección, «Mover a» en el menú de su fila), además
  de las del núcleo (crear, editar, borrar notas; crear colecciones y campos). Borrar una colección vacía
  (`schema.delete_type`) y quitar un campo (`schema.remove_field`, sus valores se guardan) van siempre con su tarjeta
  (P5). Corren el mismo código que las rutas (`data.ts`) como quien escribe en la ejecución, así que Deshacer de la
  ejecución lo deja todo como estaba (`apps/server/src/dataActions.ts`). Una nota que la IA solo ve como asa (opaca)
  no se mueve: en una colección abierta se leería. Bajar el nivel de una colección para la IA y
  la zona peligrosa son solo del dueño, en su sitio: no son acciones.
- **Automatizaciones:** encender, ejecutar, publicar y proponer una son las acciones `automations.*`
  (`docs/automatizaciones.md` AU-140 a AU-142). Las de los flujos (`flows.*`) se quitaron con su motor (tarea 130).
- **Vistas de una colección:** `schema.set_view` guarda una vista como pestaña de una colección, por su nombre (el
  mismo nombre la cambia; `remove` la quita), con sus campos por nombre como `pages.set_view`; `schema.set_tree`
  enseña u oculta sus notas en el árbol; `schema.set_quick` la pone en el «+» con su formulario rápido (D-177). Las mismas
  funciones que las rutas (`setRowUi`, `setNotesInTree`).
- **Calendarios:** `calendars.list` (los calendarios de Boni Calendar y las colecciones con fecha que podrían serlo),
  `calendars.add`, `calendars.split` (por una propiedad, o entero otra vez), `calendars.color`,
  `calendars.edit` (su nombre y sus propiedades; las que la colección tiene solo se añaden o se quitan, y se cambian en
  ella; sin herramienta del MCP: se ordenan en su pantalla),
  `calendars.reminders` (sus avisos propios, solo lo que se lee como avisos) y `calendars.remove` (con su tarjeta;
  la colección y sus notas se quedan). El mismo código que las rutas de Boni Calendar (`calendarStore.ts`); un
  calendario de una colección cerrada a los modelos no está para ellos (`apps/server/src/calendarActions.ts`). Los
  calendarios de fuera son solo del dueño: su dirección es su clave (A-05).
- **Conectores y extensiones:** `connectors.mail_view` dice cómo lee Boni el correo (si está activo, sus colecciones,
  lo último que trajo, si espera una sugerencia), nunca el servidor, el usuario ni la contraseña. Lo que decide cómo
  se lee son **su toque** (P21): `connectors.mail` (activarlo, sus colecciones; las cerradas a los modelos se quedan
  como estaban), `connectors.mail_guide` (las palabras de su guía) y `connectors.mail_suggestion` (tomar o dejar la
  sugerencia del revisor), y `extensions.enable` (encender o apagar una extensión instalada). Traer el correo ahora
  (`connectors.mail_check`), releer uno para la Bandeja (`connectors.mail_propose`), releer los últimos días
  (`connectors.mail_reread`, con su tarjeta: gasta modelos) y pedir la revisión de la guía (`connectors.mail_review`)
  solo los pide un turno: las automatizaciones de Boni y su programador ya lo hacen. Lo que traen va a la Bandeja,
  donde se acepta o se rechaza; no se deshace (traer antes lo que el programador traería). La cuenta, su servidor y
  su contraseña, olvidarla y aceptar una versión de una extensión viendo su código son solo del dueño, en Ajustes
  (A-05, P16) (`apps/server/src/connectorActions.ts`).
- **Deshacer lo que no está en el registro de operaciones:** lo que una ejecución cambió fuera del registro (un flujo,
  una extensión, un ajuste: la definición de un calendario, las pestañas o el árbol de una colección, los ajustes y
  la guía del correo) se guarda con ella (`apps/server/src/runUndo.ts`), y Deshacer de la ejecución (la ruta y el
  `undo` del MCP) lo devuelve, lo más nuevo primero y solo lo que sigue como lo dejó: si algo posterior está encima,
  espera a que se deshaga eso.
- **Rutas:** cada ruta de la API que cambia algo dice su acción, su Deshacer, que es solo del dueño (con su porqué) o
  que no es una acción (preguntar, confirmar, calcular). Las rutas de páginas y de la Bandeja llaman al mismo módulo
  que su acción (`pages.ts`, `data.ts`, la aceptación del agente); desde la 95
  la política decide antes cada acción de la ruta (ver abajo). Ya no hay lista de pendientes: una ruta nueva que cambia algo sin decir cuál de
  las cuatro es no pasa el CI. No son acciones las conversaciones (una nueva es donde el dueño pregunta; su nombre y su
  modelo son de la conversación misma; borrarla es solo suyo), cómo se ve Boni Calendar en cada dispositivo (de la
  pantalla, §4.7) y lo que pone en Inicio y en sus widgets (v1: las gráficas guardadas, de cualquier colección desde D-178, los
  atajos y los widgets; las gráficas de la IA van en páginas).
- **App:** cada control dice su acción (`data-boni-action`): el nombre por el que Boni sobre la pantalla lo señala
  (la app manda los que están a la vista y el servidor los nombra; §4.7, décima parte), también en Boni Calendar (sus calendarios, su color, «Separar por», sus
  avisos); «Buscar» (`Ctrl+K`) ofrece las acciones que no tienen otro sitio («Nueva página», «Abrir la Bandeja»,
  «Recordar algo», «Nueva automatización», «Ajustes del correo», «Activar o quitar extensiones»). Tras un turno que cambió
  algo, y tras Deshacer, la app vuelve a leer las páginas y la Bandeja. Ya no hay acciones sin control: la prueba de
  paridad sola guarda D-41.
- **MCP:** `views_list` (las vistas propias, `vistas.md` §3), `pages_create`, `pages_add_block`, `pages_change_block`, `pages_move_block`, `pages_remove_block`, `pages_set_view`, `pages_update`, `rename_collection`,
  `move_collection`, `change_property`, `move_note`, `collection_view`, `notes_in_tree`, `quick_form`, `calendars`,
  `calendars_add`, `calendars_split`, `calendars_color`, `calendars_reminders`, cada una con su Deshacer (`undo`
  devuelve también lo que guardó `runUndo.ts`) y solo sobre lo que está del todo
  abierto a los modelos (nivel «visible»). Su toque y
  borrar no tienen herramienta (su porqué en `ACTION_MCP`); las piezas de Boni y las de una extensión solo corren en
  una automatización (A-19).
- **«Añadir paso»:** las acciones de su toque no son pasos (P21), ni las que solo pide un turno (traer, releer o revisar
  el correo).

Fuera de F10, con Boni sobre la pantalla y ya en su sitio (§4.7): las acciones de pantalla (abrir, desplazarse,
resaltar, filtrar la vista abierta; quinta parte) y leer `data-boni-action` (décima parte).

**Lo que queda dentro (la 95, primera parte: 2026-11-12, A-26).** el dueño no ve nada nuevo; cambia cómo se llega a
cada acción:

- **Hecho: el MCP pasa por la política.** Cada herramienta del MCP dice las acciones registradas que es (`actions`)
  o por qué no es ninguna (`notAction`: `recent_changes` lee el registro, `undo` es el Deshacer, las de extensiones
  son su catálogo y su prueba en seco, `automations_describe` el catálogo de pasos). Antes de correr, `decide` juzga cada
  una con el origen nuevo «un asistente por el MCP» (P24, en el dispositivo personal del dueño: lo que puede un modelo
  en su turno, pero sin tarjeta, así que lo que pide confirmación se rechaza; un flujo solo se propone). Un rechazo es
  el error de la herramienta y queda en la auditoría con su regla. Las 16 herramientas de acciones (`pages_*`,
  `calendars_*`…) corren después la acción misma (`def.run`) con sus argumentos etiquetados como de un modelo, que
  `decide` también juzga.
- **Hecho: las rutas pasan por la política.** Cada ruta de `ROUTE_ACTIONS` pasa por `decide` antes de correr, por
  cada una de sus acciones, con el origen «El dueño con su mano» (P25: todo lo suyo, salvo una pieza de flujo o un acto
  de su pantalla). Una acción que no está en la lista es P0 y la ruta responde 403 (las de `ROUTE_RUNS`, desde
  la segunda parte, se deciden al correr su acción, abajo). Cuesta 0,08 ms por petición que
  cambia algo (leer la sesión y decidir; nada del almacén, así que no crece con sus datos), y 9 µs por llamada del
  MCP.
- **Hecho: Deshacer e icono en cada acción.** Cada acción dice cómo se deshace (`undo`: la ejecución, la papelera, la
  versión anterior de un flujo, la Bandeja o la primera pantalla del dinero; o `{ none }` con su porqué) y su icono
  (un nombre de lucide-react). `UNDO_ROUTES` ya no es una tabla escrita: se calcula de las acciones (suma
  `memory.save` y `function.apply` al Deshacer de la ejecución e `inbox.correct` a la Bandeja, que ya se deshacían
  así). Cómo se confirma ya estaba en la definición (`alwaysConfirm`, P5; el efecto `touch`, P21; la tarjeta la pinta
  `confirmView` con los papeles de sus argumentos): queda dicho allí. Los iconos de «Buscar» son los de cada
  definición, y la prueba lo comprueba.
- **Los niveles para la IA** (solo «visible» se escribe) siguen en el MCP, en una función (`openToModels`), porque
  la política juzga etiquetas y los niveles son del almacén.

**La segunda parte (la 95: 2026-11-12).** el dueño ve iconos nuevos y dos tarjetas que dicen más; lo demás cambia por
dentro:

- **La ruta llama a la acción misma** (lo que quedó en su módulo, en la tercera parte, abajo). Cinco rutas corren su acción (`def.run`) por un solo camino,
  `runAction` (`apps/server/src/actions.ts`, `ROUTE_RUNS`): «Añadir calendario», «Separar por», el color y «Quitar»
  de Boni Calendar (`POST /api/collections/add|split|color|remove`) y las notas en el árbol
  (`PUT /api/data/types/:type/tree`). Antes de la política, la ruta contesta como siempre lo que no es una decisión
  (sin sesión 401, un cuerpo mal formado 400, un servidor que no escribe o una cuenta sin calendario 403). Después solo
  lee su cuerpo, pasa los ids a los nombres que lleva la acción
  (desde la tercera parte, los ids mismos: abajo) y dice la respuesta de siempre (los mismos códigos y formas; el calendario lee el almacén al momento,
  `changed()`). `decide` las juzga allí una vez, con los argumentos de verdad etiquetados como del dueño, y no antes de
  enrutar (P25). Las 16 herramientas del MCP que ya corrían su acción siguen así (P24, con sus argumentos).
  `actions.test.ts` compara cada ruta y cada herramienta con la acción que corre: o está en `ROUTE_RUNS` (y su código
  nombra esa acción), o en `ROUTE_MODULES` / `MCP_MODULES` con su porqué; una nueva en ninguna no entra. Entonces
  quedaban las rutas de varias acciones (las páginas, la Bandeja con sus correcciones, las
  filas por su clase, el botón, `apply` de Boni Calendar, la v1); las rutas de colecciones y columnas de `data.ts`
  (por id, con lo que solo tiene la tabla: ancho, formato, colores de las opciones); el correo, las extensiones, los
  flujos y las pestañas de una colección (su ruta hace más que su acción, o la acción pide una ejecución que la ruta
  no tiene); y en el MCP las escritas a mano: `create`, `edit`, `append`, `set_properties`, `trash`,
  `set_description`, `create_collection`, `upload_file`, `finanzas_*` y
  las de leer (`guide`, `collections`, `search`, `query`, `read`, `origin`, `inbox`: contestan con sus propias formas;
  su escritor nombra propiedades
  por su nombre, crea la opción que falta y enlaza por título; el del núcleo lo rechaza, así que cambiaría lo que
  hacen). «Avisos del calendario» se queda en su módulo: su ruta también borra los avisos y marca la columna del
  evento.
- **Hecho: Deshacer dentro de la acción.** Lo que una acción reescribe al lado del registro (las definiciones de
  Boni Calendar, las pestañas y el árbol de una colección, los ajustes y la guía del correo) lo dice su definición
  (`keeps`), y el servidor lo guarda para su ejecución alrededor de `run` (`withKept`, `runUndo.ts`): ninguna acción
  guarda un ajuste a mano, y la prueba lo comprueba. Lo que no es un ajuste sigue guardándolo su servicio: una
  extensión encendida o apagada (`extensions.enable`) y un flujo encendido o borrado (el servicio de flujos), cada uno
  con su forma de volver atrás. `UNDO_ROUTES` sigue calculándose de las acciones en el servidor (el
  núcleo no sabe de rutas, A-02).
- **Hecho: «Buscar» lee sus iconos de las definiciones** (`GET /api/agent/actions`): no guarda iconos propios.
- **Hecho: las tarjetas dicen más.** La de `calendars.remove` dice el nombre del calendario junto a su id (la acción
  sabe nombrarlo, `names`, desde los calendarios que ven los modelos); la de la Bandeja dice el día y la hora de lo
  que se acepta («jueves, 20 de noviembre, 21:30»), leídos por el código del registro propuesto.
- **Hecho: iconos en «Añadir paso» y en los pasos de un turno,** los de cada definición.

**La tercera parte (la 95: 2026-12-31).** Acotada otra vez, sin los flujos y con las automatizaciones ya en la lista. Una
ruta que hace una sola cosa corre su acción; la que hace más, o contesta algo que la acción no da, sigue con su módulo y
dice por qué. El dueño no ve nada distinto, salvo el fallo del último punto.

- **Diez rutas más corren su acción** (`ROUTE_RUNS`): cambiar el nombre de una colección, moverla y borrarla, quitar una
  columna, mover un registro, borrar una página, y traer el correo, revisar su guía, releer unos días y leer uno otra
  vez. A lo que piden las apps contestan lo de siempre (releer admite hasta 30 días, los que ofrece Ajustes; antes la ruta
  tomaba hasta 60): lo que rechaza el código de su área llega entero a la ruta (`cause` de `ToolError`), con
  lo que dice además de su código (qué columnas no encajan, qué hay dentro). En el registro es un cambio del dueño desde
  su dispositivo, como antes, y no de una ejecución. Lo prueba `handRoutes.test.ts`; que cada ruta corre su acción,
  `actions.test.ts`.
- **Lo que se queda con su módulo, y no es algo pendiente** (`ROUTE_MODULES`): las que hacen varias acciones a la vez (guardar
  una página, las filas por su clase, el botón, `apply` y las series de Boni Calendar, aceptar en la Bandeja) y las que
  llevan algo que la acción no toma (el id que puso el dispositivo, los colores de las opciones, la contraseña del buzón,
  la extensión por su id). Las herramientas del MCP escritas a mano (`MCP_MODULES`) también: buscan por título, trabajan
  sobre varias notas a la vez o contestan con las palabras del MCP, y ya pasan por la política. Se revisó cada motivo: los que
  ya no eran ciertos se corrigieron o su ruta pasó a la acción.
- **Un id nunca vale por un nombre (D-153).** La ruta decía a la acción el nombre de la colección o de la columna, y la
  acción lo buscaba: una pantalla sin actualizar que cambiaba algo de una colección ya borrada («Notas en el árbol», lo que
  puede hacer una colección) lo hacía en la que se creó después con el mismo nombre. Ahora le dice el id de una que
  está, o ninguna.

Medido con 3.000 registros: una ruta de calendario convertida tarda 2,3 ms (0,2 ms la acción), la del árbol 1,3 ms,
`GET /api/agent/actions` 0,4 ms, y nombrar el calendario en la tarjeta 0,2 ms. Ninguna se pide cada segundo.

### 4.2 Todo lo que Boni hace solo es un flujo

Un **flujo de Boni** (hoy `by: "preset"`) es un flujo como los del dueño: se ve en el mapa, se abre en el editor y tiene
versiones y «Volver al de Boni». Los de hoy, con su disparador:

| Flujo | Disparador | Pasos que se verían | Hoy, en el código |
|---|---|---|---|
| Traer correo | Llega correo al buzón (el conector mira cada 5 minutos) | Guardar en Correos (pieza), con sus adjuntos, el original, la invitación y el hilo | Un flujo de Boni desde el 2026-11-06 (D-50); `Mails.run` |
| Leer correo | Llega un correo | Reglas de la guía → Lo pendiente del remitente → Invitación → Lectora → Decisora → Rellenadora → Relaciones → Crear en la elegida → Plegar hilo → Bandeja → Aceptar solas | `mailPlan` y el código de alrededor |
| Revisar la guía | Cuando tus decisiones lo piden: cada 20 decisiones nuevas (su ajuste, de 10 a 500) o «Revisar ahora»; una vez al día como mucho | Tus decisiones (pieza, con las reglas que ya muestran sus correcciones) → Revisora → Medir releyendo (pieza, 20 correos con cada guía, su ajuste, de 1 a 20; 45 al día) → Sugerencia (pieza) | Un flujo de Boni desde el 2026-11-06 (D-51); `mailReview.ts` |
| Conversación | Un mensaje del dueño | Contexto (historial, memoria, colecciones, pantalla) → Agente → el plan que escribió → Respuesta | `agent.ts` |
| Aviso del presupuesto | El gasto llega al aviso (se mira antes de cada llamada de segundo plano a un modelo; una vez al mes) | Avisar, con su texto | Un flujo de Boni desde el 2026-11-11 (D-53); `models.ts` |
| Mantenimiento | Cada 6 horas | Copias, alargar series | `backups.ts`, `calendarStore.ts`; fuera del mapa salvo «Mostrar mantenimiento» |

**La pieza de Boni** es el paso que es código: sus entradas y su salida con su forma, sus ajustes en el panel, su
clase de efecto y sus números, como un nodo de n8n (el de Gmail es código: se configura, no se edita). Por ejemplo:
«Reglas de la guía» (entra el correo; sale «saltar», «llevar a Tarea» o «seguir»), «Invitación» (sale el evento del
`.ics`), «Relaciones» (salen los registros que nombra el correo), «Plegar hilo» (entran las propuestas; salen las que
quedan; ajuste: 60 días), «Aceptar solas» (ajuste: el interruptor «Solo»). La diferencia con una **función** (§4.5):
una pieza es código de Boni, revisado en un PR; una función es código que escribió un modelo o el dueño y corre en la caja
(A-08, A-09).

**Lo que no es un paso:** el intérprete, la política, el programador de horarios, el almacén y la caja. No hacen una
cosa de un flujo: son el suelo sobre el que corren todos. Por eso cambiar un flujo de Boni puede cambiar lo que hace,
nunca lo que se le permite.

**Cambiar un flujo de Boni** se puede desde ya, como uno propio: versiones, «Volver al de Boni», la lista de
comprobación y «Probar» con ejemplos de verdad, que dice la diferencia con la versión que corre («con este cambio, de
los 40 últimos correos, 3 propuestas repetidas más»). Los candados por paso («más tarde cerremos las modificaciones»)
llegan después, sin cambiar nada de esto.

**Ejemplo: «Leer correo», como se vería.** Cada paso con lo de los últimos 7 días («212 correos · 31 propuestas · 4
preguntas · 0,41 €»):

1. **Llega un correo** (disparador; viene del conector Correo).
2. **Reglas de la guía** (pieza): si dice «saltar», acaba aquí; si dice «llevar a Tarea», la colección ya está
   elegida.
3. **Invitación** (pieza): si trae un `.ics`, sale su evento con su día y sus horas, sin modelo.
4. **Lectora** (Haiku, con la guía): lo que el correo pide al dueño.
5. **Decisora** (Jev): Tarea o Evento; si duda, una pregunta en la Bandeja.
6. **Rellenadora**, por cada cosa: los demás campos y la nota.
7. **Relaciones** (pieza): la Persona del remitente, si la hay.
8. **Crear en la elegida**: la propuesta.
9. **Plegar hilo** (pieza, 60 días): lo que una respuesta repite no sale otra vez.
10. **Bandeja**, y **Aceptar solas** (pieza; «Solo» apagado).

**Cómo quedó (2026-11-06, la 83).**
- Una sola «Rellenadora» y un solo «Crear» para todo lo que encuentra la Lectora, sus tareas y sus eventos en una
  lista («cada cosa»). La invitación tiene su propio «Crear», porque no la lee ningún modelo (se eligió la opción B; D-49).
- Solo cuando una clase de cosa va a otro sitio (una ruta a una colección fija) recorre cada clase su propia lista.
  «Leer correo» pasa de 14 pasos a 12.
- El panel de la Decisora, en el mapa y en el editor, dice bajo su línea (que ya dice que, si duda, pregunta en la
  Bandeja):
  - entre qué colecciones elige (las del `case` sobre su respuesta en la colección de los pasos, D-48);
  - «Reglas de tu guía»: las que eligen por ella sin preguntar al modelo («remitente → Tarea»). Son las que mandan a
    una de sus colecciones y a las que no se adelanta una anterior (la primera que encaja manda). Solo salen en un
    flujo cuya Decisora toma la respuesta de «Regla del remitente». Las que mandan no leer a un remitente son de
    «Regla del remitente», no suyas.

  Visto en el mapa: los detalles del modelo enseñan las reglas que tiene.
- Lo que dejó la revisión de la primera parte:
  - «Buscar relaciones» corre en el orden de la lista de arriba: tras la «Rellenadora», justo antes del primer
    «Crear».
  - **Los ajustes de las piezas, en su panel:**
    - «Plegar hilo» mira hacia atrás los días que dice su paso (`days`: un número entero entre 1 y 366; si no, 60),
      que se cambian en el editor como cualquier ajuste. Su panel dice los que toma el servidor («Mira 60 días atrás
      en el hilo»).
    - «Aceptar solas» enseña el interruptor «Solo», el mismo de Ajustes → Decisiones. Se vuelve a pedir al abrir su
      panel, y debajo dice lo que dice Ajustes («Apagado por Boni el …»).
  - En su tarjeta del editor, cada pieza dice «De Boni · lee» o «De Boni · cambia la Bandeja».
  - El disparador de «Leer correo» dice «Viene del conector Correo».
  - Siguen en la cola:
    - «Bandeja» como paso: ya es una caja del mapa, y como paso no haría nada;
    - los números de preguntas por paso;
    - «Probar» comparando con la versión que corre.
- **«Traer correo» es un flujo de Boni** (D-50; decidido según la recomendación):
  - Su disparador es «Llega correo al buzón». El conector mira el buzón cada 5 minutos; la carpeta está en Ajustes →
    Correo.
  - Su paso es «Guardar en Correos», una pieza que guarda el correo nuevo con sus adjuntos, el original, la
    invitación (leída de su `.ics`) y el hilo. Así se ve lo que antes pasaba escondido al traer el correo.
  - Solo una mirada que encuentra correo nuevo es una ejecución; las demás no dejan nada en el Registro ni en el mapa.
    El repaso único del correo perdido (la 34) va dentro de esa ejecución cuando coincide con correo nuevo; si no,
    trae lo que encuentra sin ejecución.
  - Apagado, no se mira el buzón, no se trae nada y Ajustes → Correo dice «Traer correo está apagado»; lo que esperaba a
    ser leído se lee igual.
  - Su disparador no se cambia (el servidor lo guarda como el de «Leer correo»), y solo «Traer correo» lo tiene.
  - La lista de comprobación pide «Guardar en Correos» sin condición. Si una versión guardada de otra forma para antes
    de él, hace una ejecución, Ajustes dice «Traer correo paró sin traer el correo» y no hace más hasta que el flujo
    cambie. Un corte del buzón a medias termina la ejecución y se dice como antes.
  - En «Probar», «Guardar en Correos» sabe que es una prueba y no trae nada.
  - Sin modelos para la cuenta, el correo se trae igual, sin ejecución.
  - En el mapa, el correo va del conector a «Traer correo» y de ahí a Correos. El Recorrido de una lectura pasa por
    él.
- **«Revisar la guía» es un flujo de Boni** (D-51):
  - Su disparador es «Cuando tus decisiones lo piden», con las condiciones de siempre: 20 decisiones nuevas o
    «Revisar ahora», y una vez al día como mucho.
  - **Cuándo y cuánto aprende son ajustes del flujo** (decidido el 2026-11-11, la opción recomendada; la 83):
    - «Decisiones nuevas», en el panel del disparador (`every`, 20 al venir de Boni): cuántas decisiones nuevas le
      hacen mirar solo.
    - «Correos», en el panel de «Medir releyendo» (`mails`, 20 al venir de Boni): cuántos correos decididos relee
      con cada guía.
    - El código pone el techo (`learning.ts` `reviewEvery`, `mailReview.ts` `measureMails`): nunca mira con menos
      de 10 decisiones nuevas (las que necesita una revisión) ni pasa de 500, y nunca relee más de 20 correos con
      cada guía (dos lecturas por correo caben en las 45 del día). Un ajuste fuera se recorta, venga del editor o
      de donde venga: cambiar un flujo de Boni cambia lo que hace, nunca lo que se le permite.
    - Lo demás del disparador no se cambia, y lo sigue teniendo solo él.
  - **«Aprender» no es un flujo aparte** (decidido el 2026-11-11): lo que aprende es «Revisar la guía» y
    lo que acepta solo es la pieza «Aceptar solas» de «Leer correo»; un flujo «Aprender» no tendría ningún paso
    que no esté ya en esos dos. El interruptor «Aprender» de Ajustes se queda como pausa general de todos los
    aprendices (`learning.ts`, `mayReview`): apagado, «Revisar la guía» no mira solo. Poner un aprendiz a un
    flujo del dueño queda fuera: pide su propio diseño.
  - Sus pasos son las fases de la revisora de siempre:
    - «Tus decisiones» (pieza): tus decisiones como las lee la Revisora, y cuántas reglas halló ya el código (las
      mide «Medir releyendo» con lo que diga la Revisora);
    - la «Revisora» (su modelo);
    - «Medir releyendo» (pieza): relee correos decididos con la guía de hoy y con la nueva;
    - «Sugerencia» (pieza): la deja esperándote en Ajustes → Correo solo si acierta más.
  - La sugerencia cuelga de esa ejecución.
  - Apagado, o sin modelos, la revisora no mira y nada cuenta como revisado; «Revisar ahora» dice «Revisar la guía
    está apagado». Con pocas decisiones no hay revisión (ni ejecución).
  - Si la Revisora para (una respuesta que el código no acepta, un modelo caído), no se mide nada y las reglas que
    halló el código no se apartan: se prueban en la siguiente.
  - En «Probar», la Revisora lee de verdad (una llamada) si hay decisiones bastantes. «Medir releyendo» solo dice
    cuántos correos releería, y «Sugerencia» no guarda nada. Una prueba nunca toca una revisión en marcha.
  - Su lista de comprobación pide «Medir releyendo» y «Sugerencia» sin condición. Sus piezas solo están en él, y
    «Guardar en Correos» solo en «Traer correo». Al duplicarlo, la copia empieza a mano.
  - En el mapa es ese flujo: aprende de la Bandeja y mejora «Leer correo». Las relecturas al medir cuentan en sus
    llamadas y su coste, nunca como ejecuciones suyas.
- **«Aviso del presupuesto» es un flujo de Boni** (D-53; la propuesta recomendada de la 83, «Lo que queda de F7»,
  2026-11-10; en main el 2026-11-11):
  - Su disparador es «El gasto llega al aviso»: el gasto del mes en modelos llega a la fracción de aviso del
    presupuesto (Ajustes → Modelos: «aviso al 80 %»). Se mira donde siempre, antes de cada llamada de segundo plano a
    un modelo.
  - Lo que costó cada llamada se suma al llegar y el gasto entero se relee cada 30 s (tarea 316). Antes, mientras
    llegaban seguidas, se miraba una cifra vieja de hasta 30 s: varias ejecuciones a la vez pasaban el tope de largo.
  - El disparador da a sus pasos «Gasto del mes» y «Presupuesto» (en euros, como texto) y «Aviso»: la frase entera
    en el idioma y el formato de la cuenta («Los modelos llevan 8,55 € de 10,00 € este mes.»). Su tarjeta y su panel
    los dicen siempre.
  - Su paso es «Avisar», la herramienta de siempre, con el «Aviso». El texto es del flujo: se cambia en el editor
    como el de cualquier paso, y se le pueden añadir pasos.
  - Hay una ejecución al mes, cuando salta, sin llamar a ningún modelo. Sale en el Registro con el nombre del flujo y
    cuenta en el mapa como una ejecución suya.
  - Apagado, no avisa, no hay ejecución y el mes no queda marcado: encendido más tarde ese mes, avisa en la siguiente
    llamada de segundo plano a un modelo. Ajustes → Modelos dice «aviso apagado» junto al presupuesto.
  - El tope no es un paso: encendido, apagado o cambiado, al llegar al presupuesto el trabajo de segundo plano deja
    de llamar a modelos igual. También el de este flujo: un paso con modelo que se le añada se para como cualquier
    otro. Cambiar un flujo de Boni cambia lo que hace, nunca lo que se le permite.
  - Encendido, el aviso del mes no se pierde: si su ejecución para antes de «Avisar» (un paso con modelo parado por
    el tope, un modelo caído), avisa el código como antes, con su texto. Si paró después de avisar, no se repite.
  - Sin recursión: el mes se marca antes de empezar la ejecución. Así hay una al mes pase lo que pase en ella (si
    para, no se repite), y la mirada al presupuesto de la propia ejecución no empieza otra.
  - Su disparador no se cambia (el servidor lo guarda), solo él lo tiene y no se ejecuta a mano; un modelo no puede
    proponer un flujo con él ni un cambio de este. Al duplicarlo, la copia empieza a mano y apagada; su lista de
    comprobación marca su «Avisar», porque a mano nadie le da las dos cifras («toma un valor que no existe antes»).
  - Su lista de comprobación pide «Avisar» sin condición, y no admite un paso que se llame como una de sus cifras.
  - En «Probar» no avisa: dice lo que avisaría, con las cifras del mes (nunca con las que traiga la petición), y no
    cuenta como ejecución. Se puede probar una parte («Probar hasta aquí» en un paso anterior a «Avisar»); lo mismo
    vale ya para «Traer correo» y «Revisar la guía», que lo rechazaban.
  - Un «Probar» que llama a un modelo, de este flujo o de otro, mira el tope igual y no pone en marcha el aviso: lo
    hará la siguiente llamada que no sea una prueba.
  - Sin modelos para la cuenta no hay quien ejecute el flujo: el aviso sale como antes, por código y sin ejecución
    (hoy no llega a pasar, porque el presupuesto solo se mira antes de una llamada a un modelo). Lo mismo si el flujo
    no se pudiera guardar. Apagado, tampoco ahí avisa. Sin almacén no hay ni agente ni quien mire el presupuesto:
    nada cambia.
  - Sin presupuesto (0 €) no hay aviso que pasar (antes avisaba «0.00 € de 0 €» cada mes), y Ajustes → Modelos dice
    «Sin presupuesto».
  - En el mapa es un flujo de Boni con sus ejecuciones. No lee ni escribe ninguna colección: su flecha es lo que
    avisa, «avisa», hacia «Dispositivos» (§4.4), y con ella sale en el mapa entero. Una ejecución suya se ve
    desplegada desde su disparador hasta «Avisar», y de ahí a «Dispositivos».
- Falta, como flujo, «Conversación»: su trabajo ya se ve en el mapa (la conversación); como flujo con pasos pide
  diseño (es la F11). «Aprender» no será un flujo (arriba, en «Revisar la guía»).

### 4.3 Los disparadores

| Disparador | Ejemplo | Origen de la ejecución | Hoy |
|---|---|---|---|
| Llega a una colección por un conector | Llega un correo | Segundo plano (P7) | `created: correo` (F1) |
| Cambia una colección | Se crea un movimiento; una tarea se marca hecha | Segundo plano | Nuevo (F12) |
| Horario | Cada día a las 8 | Segundo plano | F4 |
| Un botón o un formulario de una página | «Cerrar mes» | Turno del dueño en ese dispositivo | F11 (la 63, punto 12): es el de a mano, con las entradas rellenas por el botón (§4.6, D-60) |
| Un chat | La conversación, el chat de una página, Boni sobre la pantalla | Turno del dueño | El chat de una página, como flujo (`chat`, D-61, §4.6); la conversación, aún no |
| A mano | «Ejecutar» en el editor | Turno del dueño | F2 («Disparado por el usuario») |
| Lo pide el planificador | «Ejecuta mi cierre de mes» | Turno del dueño, confirmado (P8) | Una automatización, `automations.run`, si lo permite (AU-142) |
| Algo de Boni | 20 decisiones nuevas; el gasto llega al aviso | Segundo plano | «Revisar la guía» (`learning: "mail"`, D-51) y «Aviso del presupuesto» (`spending: "warn"`, D-53) |

Para que no se enreden (F12):

- **Una cadena por datos tiene tope.** Si un flujo escribe en una colección que dispara otro, la ejecución lleva su
  cadena: como mucho 3 eslabones, y un flujo no vuelve a correr en la misma cadena. La lista de comprobación enseña un
  ciclo del mapa antes de encender.
- **Un tope por disparador:** como mucho unas pocas ejecuciones por minuto y por flujo, con su línea en el log al
  pasarlo (A-14).
- **Lo que hace solo.** Hoy un flujo en segundo plano solo lee, avisa y propone (P7). Para un flujo del dueño disparado
  por sus propios datos, donde nada de lo que usa viene de fuera, se propone que escriba con Deshacer y avisando
  (decisión 5). Lo que viene de fuera sigue proponiendo (P4).

### 4.4 El mapa

**Qué es.** Un grafo que se calcula (sustituye a `pipeline.ts` y a A-16), nunca se dibuja, a partir de:

- los flujos guardados: sus disparadores, lo que leen y escriben, las acciones que llaman y los modelos de sus pasos;
- los conectores: qué traen y a dónde;
- las páginas: qué colección pinta cada bloque, qué hace cada botón, qué valores usa cada bloque;
- la auditoría: quién hizo qué en 7 o 30 días (los números de cada nodo y de cada flecha, como hoy «Modelos»), con
  el dueño y con Claude por el MCP.

**Qué se ve.**

| Nodos | Flechas |
|---|---|
| Conector, colección, disparador, flujo (plegado o con sus pasos), modelo, página, bloque, botón, la Bandeja, el dueño, los asistentes, los dispositivos | trae, pone en marcha, lee, escribe, propone, acepta, pinta, controla, avisa |

Lo que viene de fuera va marcado en la flecha que lo lleva (lo dicen las etiquetas, `nucleo.md` §4.2): se ve por dónde
viaja el texto de un correo y dónde deja de ser una propuesta para ser un dato del dueño.

**Cómo se abre.** Siempre desde algo, nunca entero: con 22 colecciones y una docena de flujos, entero no se lee.

- **En el centro:** lo que se elija, con un buscador o con el clic derecho → «Ver en el mapa» desde cualquier sitio.
- **Profundidad:** de 1 a lo más lejos que llega el centro («5 (máx.)»), hacia atrás y hacia delante a la vez, como el
  linaje de dbt o de Dagster (primero fueron «Antes» y «Después»; una sola barra desde la 90, hasta su máximo desde la
  91).
- **Agrupar por:** disparador, flujo, colección o paquete.
- **Filtros:** solo los pasos con IA, solo lo que escribe, solo lo encendido, solo lo que ha pasado en 7 o 30 días.
- **Una ejecución encima:** desde el Registro, una fila o una tarjeta, el camino que siguió, con lo que salió de cada
  paso (el Recorrido de F3, sobre el mapa y no solo sobre su flujo).

**Dónde vive.** «Flujos» pasa a ser una colección de Boni (la 63, punto 1) con dos vistas: «Tabla» (la lista de hoy:
nombre, disparador, estado, ejecuciones) y «Mapa». Un flujo se abre en su editor (el de F2, que no cambia). «Modelos»
desaparece: su configuración ya está en Ajustes → Modelos (D-05), sus números pasan a los pasos que hacen los modelos,
y «Uso de la IA» sigue como página. En el teléfono, el mapa se ve y un flujo se ejecuta; se edita en el escritorio (la
63, punto 14).

**«Ver en el mapa»** entra en el menú del clic derecho (I-17) de una colección, una fila, una página, un bloque, un
botón, un flujo y un turno de la conversación; el de una tarjeta de la Bandeja tiene «Recorrido», que es su ejecución en
el mapa (la 90). Una automatización lo tiene como un flujo desde la 292: en su fila de la lista y en el «⋯» de su
editor, este con una publicada (el mapa dibuja lo que corre). La lista, con «Mapa», enseña las que dejan sus filtros, de las dos clases.

**Una automatización, como un flujo** (tarea 300). El mapa ya sabía cuáles hay (AU-47); desde la 300 dibuja también
sus pasos y sus ejecuciones:

- **Sus pasos.** «Ver los pasos» la despliega en un marco: sus pasos hacia abajo, en el orden en que corren, las ramas
  lado a lado y cada flecha con el nombre de su salida («sí», «no», el de una regla). Son los de la versión que corre:
  los manda el servidor con el mapa (`graphOf`, `packages/automations/src/picture.ts`), sin sus ajustes. «Solo con IA»
  deja las que tienen un paso que llama a un modelo.
- **El correo.** «Traer correo», «Leer correo» y la revisora se unen al conector, a Correos y a la Bandeja como cuando
  eran flujos.
- **Lo que pide y lo que guarda** (tarea 311). Lo que sus permisos dejan en «Preguntar» va como «propone» a la Bandeja,
  con cuántas tarjetas en el periodo, y de ella a cada colección lo aceptado; «escribe» es solo lo que guarda por sí
  misma. Una tarjeta cuenta una vez, cambie las filas que cambie.
- **Por disparador** (tarea 311). «Agrupar» la enmarca con lo que la inicia, por el tipo de su disparador; los que ya tenían
  los flujos (a mano, a sus horas, el buzón, tus decisiones, el gasto, el chat) comparten su marco. La que tiene
  disparadores de varios tipos va en «Varios disparadores».
- **Una ejecución encima.** «Ver en el mapa», en la barra de una ejecución, dibuja la suya sobre el documento que
  corrió: en cada paso, cómo acabó y cuántas filas entraron y salieron; en naranja, lo que la empezó (la colección de
  la fila que cambió, el correo, la automatización que la llamó, la página, la conversación), las ramas por las que
  pasaron filas, la Bandeja si propuso, y dónde quedó. La tarjeta lo cuenta con las palabras de «Ejecuciones»; el panel
  de una caja, lo que salió de ella: las filas de un paso, pedidas al elegirlo, y lo que una colección recibió.
- **«¿De dónde viene?»** de algo que hizo o propuso una automatización dibuja esa ejecución. Si la automatización ya no
  está publicada, lo dice en un aviso con su nombre.
- **Lo de antes sigue.** Una ejecución de cuando era un flujo se dibuja con su camino hasta la automatización de hoy, sin
  desplegarla: sus pasos eran otros.
- **Cuando falla:**
  - **Límites**: cuatrocientos pasos por automatización; los demás no se dibujan. Una ejecución cuyos pasos ya no se
    guardan (AU-103) no ofrece «Ver en el mapa» en su barra, y desde «¿De dónde viene?» se dibuja solo su camino.
  - **Errores**: si la ejecución no llega (el servidor la rechaza, no hay red o no contesta), un aviso lo dice y el mapa
    se queda como estaba. Con un servidor anterior no hay «Ver los pasos», y lo demás sigue igual.
  - **Conflicto**: vale lo que hay al abrir el mapa; una borrada o retirada en otra pestaña dice «sin publicar o
    eliminada», y una ejecución que ya no está, «Esta automatización ya no existe».
  - **Vacío**: una prueba no va al mapa (A-16); un paso al que la ejecución no llegó dice «No llegó».
  - **Móvil**: igual, con la tarjeta encima del mapa y el panel en una hoja abajo.

**Para que el mapa no mienta** (lo que le pasa a «Relacionado» de Home Assistant, que no ve lo que pasa por una
variable): la colección en la que lee o escribe un paso es un literal, o una de una lista literal («Tarea o Evento»).
La lista de comprobación avisa de lo demás antes de encender.

**Ejemplos.**

- «¿Qué pasa cuando llega un correo?»: Correo (conector) → Correos → Leer correo (con sus pasos) → Bandeja → el dueño
  acepta → Tarea y Evento; y, en vuelta, el dueño → sus decisiones → Revisar la guía → la guía → Leer correo. Cada nodo
  con sus números de la semana.
- Clic derecho en la colección Evento → «Ver en el mapa», «Profundidad: 1»: Leer correo (propone, 23), Conversación (crea,
  4), Boni Calendar (el dueño, 61), Claude por el MCP (2).
- Clic derecho en una tarea → «¿De dónde viene?»: el correo, la lectura que la propuso (Leer correo v3), lo que
  contestó cada modelo y el «Aceptar» del dueño.

**Cómo quedó (F8, 2026-11-06).** Lo que se decidió al hacerlo, para que se pueda discutir:

- **El disparador va en el flujo**, no es un nodo aparte: la tarjeta del flujo lo dice («Llega a Correos», «Cada día a
  las 08:00», «Disparado por el usuario») y «Agrupar por disparador» enmarca los flujos que comparten uno. Un nodo
  más por flujo duplicaba lo que ya dice la flecha «pone en marcha».
- **La Bandeja es un nodo que se cruza** (primero fue en las flechas; cambiado el mismo día, porque así «¿Qué pasa
  cuando llega un correo?» no llegaba ni a la Bandeja ni a la revisora): lo que un flujo en segundo plano o la
  conversación propone entra en ella («propone · 12», discontinua) y sale a cada colección lo aceptado («aceptadas ·
  7»); tus decisiones en ella («decides · 11») van a la revisora («tus decisiones · 11»), que mejora «Leer correo».
  Para que «Profundidad: 1» de Evento siga diciendo quién la escribe, el mapa la cruza sin contarla: desde Evento llega a la
  Bandeja y, en el mismo paso, a lo que propone en Evento, no a lo que propone en otra colección, con lo que propuso
  en Evento (cada flecha que entra en la Bandeja dice a qué colecciones van sus propuestas y cuántas a cada una).
  «decides» son tus decisiones (no lo que Boni aceptó solo); «tus decisiones», las de las propuestas del correo, las
  únicas de las que aprende la revisora. Tú no sales «después» del correo: tus decisiones son las palabras de esas
  flechas, y así lo que escribes por tu cuenta no inunda el camino del correo.
- **Una ejecución encima, por todo el mapa**: desde su Recorrido, una propuesta o una fila, su flujo desplegado con lo
  que salió de cada paso y su camino encendido (el conector y la colección del correo, el flujo, la Bandeja, la colección
  donde se aceptó lo que propuso, donde escribió), con una tarjeta que lo cuenta con palabras.
- **El Recorrido es el mapa** (la 90, decidido el 2026-11-06 al probarlo: con el mapa, el Recorrido aparte
  sobra; el del Registro empezaba en el disparador y el del mapa en el conector, con otros nombres para los mismos
  pasos): el lienzo propio de una ejecución (F3) desaparece; su «Recorrido», desde el Registro, una tarjeta de la
  Bandeja, la página de una propuesta o un turno, la abre en el mapa. Su flujo desplegado empieza en lo que lo empezó
  (una primera caja con el disparador y lo que trae, como en el editor), y su camino va en naranja, del conector a
  donde acabó, cada caja y flecha encendida a su turno y una luz que corre por sus flechas (quieta si el sistema pide
  menos movimiento). Su camino está entero en el mapa sea cual sea la «Profundidad», y una ejecución de una versión
  anterior de su flujo se dibuja sobre la suya (sus pasos, como corrieron: tras «Crear en la elegida», las lecturas de
  antes tenían otros pasos). El Registro lo dice con palabras, sin dibujo; la tarjeta del mapa, con «Detalles» (cada
  paso con lo que hace) y «Copiar». Lo que lleva texto de fuera se marca con un sobre en sus palabras y una línea punteada, sin color propio (la 91:
  el rosa se leía como algo encendido).
- **Un paso se llama igual en todas partes** (I-27): el editor, el mapa, la vista previa de un flujo, el Registro y
  «Copiar» toman su nombre de un solo sitio («Lectora», «Crear», «Regla del remitente»), nunca el id de una herramienta,
  una referencia `$` o el código de una regla; cada paso dice en una línea lo que hace; por qué paró, con palabras («una
  regla de seguridad lo impide»), y el código solo en «Copiar».
- **El recorrido, segunda vuelta** (la 91, decidido el 2026-11-06 al probar la 36): el camino va por los pasos que hicieron
  algo y, entre dos, por el trayecto más corto de las flechas del lienzo, nunca por las calles que no tomó (antes se
  encendían todas); lo que la ejecución solo leyó no es su camino; una luz lo recorre una y otra vez, despacio, del
  conector a la colección. Al pulsar una caja se ve lo que salió de ella en esa ejecución: el correo, lo que cada paso
  dio al siguiente (guardado con el paso desde la 91; de antes, sacado de la respuesta del modelo), la tarjeta de la Bandeja, la fila que quedó al
  aceptarla. Lo de esa ejecución va en naranja, sus llamadas y su coste también; lo demás son las cifras del periodo,
  dicho debajo del mapa. «Profundidad» llega a su máximo («5 (máx.)»), «Explicación» se oculta, y lo de fuera se marca
  con un sobre en la flecha y no con un color.
- **El recorrido en la conversación** (la 92): la respuesta «run» del lenguaje de planes dibuja el camino de una
  ejecución que dieron `entities.origin` o `inbox.pending`, con «Ampliar» al mapa; esas herramientas dicen quién por su
  nombre (`who`) y dan su ejecución (`run`). La lista de conversaciones se pliega y se ensancha.
- **Las llamadas y el coste de cada paso** (lo que la revisión de F8 echó en falta): cada llamada a un modelo guarda el
  paso en el que contestó (la migración 19; las de antes del 2026-11-06 no lo tienen), y cada paso que piensa dice en el
  mapa y en el editor sus llamadas y su coste del periodo («42 llamadas · 0,21 US$»), contados con un índice que no lee
  los textos (A-15).
- **«¿De dónde viene?»** está en el menú de una fila: lo que propuso un flujo lleva a la ejecución que lo propuso, a su
  correo y al «Aceptar» (aceptar una propuesta guarda desde el 2026-11-06 qué propuesta aplicó; las de antes se
  encuentran por la hora); lo que escribió alguien lo dice en un aviso. Lo que contestó cada modelo está en los pasos
  de la ejecución, en el Registro y en «Detalles» de su tarjeta en el mapa. **También en la conversación y por el MCP**
  (de la 86, adelantado el 2026-11-06: en la conversación se preguntó de dónde venía una tarea propuesta en la
  Bandeja y el planificador solo pudo buscar correos con ese nombre): el planificador tiene `entities.origin` (de un
  registro) e `inbox.pending` (lo que espera en la Bandeja, por las palabras de su título), y el MCP `origin` e
  `inbox`, con los mismos hechos que la tarjeta (`originFacts` y `pendingFacts`, de `origin.ts`): quién lo hizo o lo
  propuso y cuándo, el flujo, el correo que lo empezó, cuándo se aceptó. Lo que los modelos no pueden ver no tiene
  origen para ellos, un correo cerrado no se nombra, y el título de una propuesta va marcado como de fuera. De lo que
  hizo o propuso una automatización, y de lo suyo que espera en la Bandeja, dicen su nombre y su versión (tarea 311), aunque el registro lo escribiera la mano
  de quien la inició; sin su ejecución, que la respuesta «run» no sabe dibujar, y con el nombre marcado como de fuera
  si vino en un paquete.
- **Los modelos van en los pasos**: cada flujo dice sus modelos y lo que costaron en el periodo; desplegado, cada paso
  que piensa dice su modelo. Lo que no es flujo todavía (la conversación, la revisora de la guía) son nodos de Boni con
  sus números del diario, hasta que F7 los haga flujos.
- **Lo que no es de nadie no sale**: sin centro, el mapa enseña lo que está unido a algo; una colección sola sale al
  ponerla en el centro. Las páginas, con «Con páginas» (con 20 páginas tapaban el resto).
- **Lo que Boni avisa va a «Dispositivos»** (la 83, decidido el 2026-11-11; un flujo que solo avisa no
  salía en el mapa entero):
  - «Dispositivos» es un nodo propio, el de tus dispositivos, donde llegan los avisos (A-17). Dice los avisos del
    periodo («3 avisos»: la suma de sus flechas) y de él no sale nada. No es «Tú»: si los avisos fueran a «Tú», el
    mapa seguiría desde ahí a todo lo que escribes.
  - La flecha «avisa» sale de cada flujo que tiene un paso «Avisar», de Boni o tuyo, con los avisos que dieron sus
    ejecuciones en el periodo. Un flujo que aún no avisó la tiene igual, sin número. Desplegado el flujo, sale de
    su «Avisar» (de cada uno, si tiene varios).
  - Un aviso es una llamada a «Avisar» que salió: la regla la permitió y la herramienta no la rechazó después (un
    texto vacío no avisa a nadie). Lo que un «Probar» habría avisado no es un aviso.
  - Se cuenta de las líneas del diario, que dicen qué herramienta corrió cada una: no depende de cómo se llame el
    paso ni de la versión del flujo que corrió. Lo que avisó en el periodo una versión anterior cuenta también, y
    un flujo que hoy ya no avisa conserva la flecha mientras queden avisos suyos en el periodo.
  - De la conversación sale cuando un turno suyo avisó en el periodo.
  - Un flujo que borraste se va del mapa con lo que avisó, como con sus ejecuciones.
  - Se calcula, como todo el mapa: las flechas, de los planes guardados; los números, del diario, en una sola
    consulta para todo el mapa.
  - No cambia datos: «Solo lo que escribe» la quita, y con «Solo lo que ha pasado» se va si no hubo avisos.
  - Una ejecución que avisó la recorre: su camino acaba en «Dispositivos», por la flecha del paso que avisó (otro
    «Avisar» del flujo que esa ejecución se saltó se queda apagado), y su explicación dice «Avisó a tus
    dispositivos»; dibujada en la conversación, acaba igual. También cuando el mapa del periodo no tiene esa
    flecha (la ejecución es anterior, o su flujo ya no avisa): se dibuja para ella, sin número, y se va con ella.
  - Lo que avisó una ejecución lo dice el servidor, con la misma cuenta que el mapa; la app no lo deduce de sus
    pasos. El recorrido de un «Probar» no llega a «Dispositivos», aunque su «Avisar» conste como permitido.
  - Lo que avisa el código sin ejecución (el aviso del presupuesto cuando no hay quien ejecute su flujo, los
    recordatorios de Boni Calendar) no es una ejecución y no sale.
  - Falta: marcar la flecha por las etiquetas de lo que llevó cada aviso. Hoy va marcada «de fuera» cuando al
    flujo lo pone en marcha un correo, y la de la conversación nunca: es el mismo «Faltan» de la F8 (§8) para
    todo el mapa.
- **Las posiciones no se guardan en ningún lienzo** (I-26): el de un flujo va en el orden en que corre, con las
  elecciones lado a lado, y el mapa de izquierda a derecha; ni se arrastran ni piden «Guardar».
- **Una prueba en seco no es una ejecución**: no cuenta en el mapa ni en «Flujos».

### 4.5 Las extensiones pasan a paquetes

**Lo que es hoy una extensión** (`extensiones.md` §3 y §11): un manifiesto con colecciones (`types`), un conector
(`sources`), módulos de lectura (`readers`), flujos (`flows`), rutas (`routes`), guía, aprendizaje, ajustes (`ui`), lo
que pide (`needs`) y funciones con sus pruebas; y un modo de conversación (C5). Con §4.1–§4.4, cada parte ya tiene su
sitio:

| Parte | Dónde vive |
|---|---|
| `types` | Colecciones, en «Mis datos» |
| `sources` | Un conector |
| `flows`, `routes` | Flujos (las rutas son sus últimos pasos) |
| `readers` (módulos) | Los ajustes de la lectora, en su paso |
| `guide`, `learning` | Los ajustes del paquete (la clase 3 de `preferencias.md`), en Ajustes con su nombre: Ajustes → Correo, como hoy |
| `functions`, `tests` | Pasos «Función», con su código y sus pruebas en una colección de Boni, «Funciones» |
| Modo de conversación (C5) | Un flujo con disparador «Chat» y un paso «Agente» con sus instrucciones y sus acciones |
| `needs` | Lo que pide el paquete al activarse (A-10) |

El dueño tiene razón: no están aisladas, y casi todo lo que traen es lo mismo que lo de Boni. Lo único que no tiene otro
sitio es **qué llegó junto**: lo que un asistente propone de una vez, lo que el dueño activa de una vez, lo que se
versiona y se quita junto, y lo que pide. Eso es un **paquete**.

Recomendación: la palabra «extensión» sale de la app. No hay sección «Extensiones» ni Ajustes → Extensiones; un
paquete se ve como grupo en el mapa («De Correo», «De Conciliación», «Tuyos», «Propuestos»), como tarjeta cuando se
propone o se activa, y con sus ajustes, si los tiene, en Ajustes con su nombre. La seguridad no cambia: nada se activa
solo (A-10), el código de una función sigue en la caja (A-08) y nunca escribe (A-09).

**Cómo quedó el paso «Función» (2026-11-06, la 93; se eligió la opción A, a la Bandeja; D-52).**
- Son dos pasos:
  - **«Función»** corre en la caja una función de una extensión activa, nombrada en el paso tal cual («banco/importar»),
    sobre lo que declaró que lee y lo que el paso le da («Datos»). Dice lo que cambiaría (cuántas nuevas y cambiadas,
    sus preguntas y su resumen) y no escribe nada (A-09). Todo lo que dice lleva la etiqueta de lo que leyó: un número
    suyo nunca llega a un modelo como si fuera de Boni. Guarda lo que necesita para volver a correrla igual (sus datos,
    que cuentan otra vez en el tope de una ejecución y van enteros con la propuesta, su día y su semilla) y la huella
    de su conjunto, nunca el conjunto.
  - **«Aplicar cambios»** toma su resultado entero y es una escritura como cualquier otra:
    - no se fía de lo que le da un plan: vuelve a correr la función (A-09, «se repite») sobre lo que hay ahora y hace su
      conjunto solo si es el propuesto (la misma huella) y si lo que el dueño lee es lo que corre (el nombre de la función,
      su resumen, sus números y sus preguntas), con lo que leyó del almacén; si no, no hace nada y, si era una
      propuesta, «Ya no vale» en la Bandeja (nunca queda aceptada sin hacer nada);
    - en un flujo en segundo plano, el conjunto entero espera en la Bandeja como una sola propuesta: «Banco ·
      importar: 2 nuevos» (su nombre y su resumen), con sus números y sus preguntas por nombre, nunca el JSON;
    - aceptada, se hace en esa ejecución, toda o nada (una transacción: un valor que una colección no admite detiene
      el conjunto entero), y Deshacer la quita entera; si al aceptarla la caja no contesta, no se hace nada y vuelve a
      esperar en la Bandeja;
    - a mano, decide la política (lo que hace una función nunca es palabra del dueño), contando cada fila: con muchas
      (más de 20, P11) pide confirmar antes; aceptada en la Bandeja no se pregunta otra vez;
    - lo que ningún modelo puede leer (lo que leyó de una colección opaca) nunca va a una colección más abierta (A-09).
- En «Probar», «Función» corre en la caja (es pura) y dice su resumen; «Aplicar cambios» dice lo que haría.
- La lista de comprobación pide la función por su nombre literal y activa, y «Aplicar cambios» sobre una «Función».
- En el editor, «Añadir paso» los ofrece en el grupo «Funciones» cuando hay alguna función activa; el panel de
  «Función» elige entre ellas y enseña su código y los nombres de sus pruebas, para leerlos.
- El MCP (`automations_describe`) dice qué funciones activas puede nombrar un paso y cómo.
- Falta:
  - la colección «Funciones» (siguen en el manifiesto de su extensión). En las automatizaciones el código guardado con
    nombre es otra cosa desde la tarea 89: «Funciones», en su lista (`docs/automatizaciones.md`, AU-147);
  - correr sus pruebas desde el panel (las nombra; pasaron al activarla y pasan en cada versión);
  - contestar las preguntas de una función (la tarjeta las dice; no se aplican);
  - la tarjeta en seco al subir un extracto (§11.1 de `extensiones.md`: hace falta el disparador «al subir un
    fichero»);
  - la lista de comprobación de un flujo que se acepta desde una conversación no pide aún la función literal (lo
    hace la del editor y la del MCP); «Aplicar cambios» no depende de ella: nunca hace un conjunto que no dé la
    función;
  - en el mapa, las colecciones que lee y escribe una función.

**Ejemplos.**

- **Correo:** el conector Correo (el buzón), la colección Correos, los flujos Traer correo, Leer correo y Revisar la
  guía, y la guía como ajustes del paquete. Apagarlo apaga los tres flujos; «Versiones» lo devuelve entero a una
  anterior.
- **Conciliación** (la 3, E4): las funciones «importar» y «cerrar mes», el flujo «Subir extracto» (disparador: un
  archivo en la carpeta de extractos) y el chat «Conciliación» (disparador: chat; botones «Subir extracto» y «Cerrar
  mes»). Claude lo propone por el MCP como hoy; el dueño lo activa entero.
- **Bancos** (la 4b): los bancos que Boni lee, la colección Banco y su camino a Movimientos. Hecho en la tarea 371 como
  el buzón del correo, en Ajustes → Bancos (`docs/bancos.md`), sin paquete ni flujo propios.

**Lo que hay (tarea 89, 2026-12-24).** Dos cosas con el mismo nombre para el dueño y el mismo sitio, «Paquetes» en el
«⋯» de «Automatizaciones»:
- **El que se comparte**: un archivo con automatizaciones, sus colecciones, páginas, funciones y plantillas. Se crea, se
  mira, se instala y se quita (`docs/automatizaciones.md`, AU-145).
- **El de antes** (el correo y lo que se propone por el MCP): por dentro sigue siendo una extensión, con su manifiesto,
  sus versiones y su permiso (A-10). Lo que cambia es dónde se ve: Ajustes → Extensiones ya no está.

En el Mapa, «Por paquete» agrupa el conector, la colección y las tres automatizaciones del correo en «De Correo», y lo
que trajo cada paquete instalado con su nombre; lo suyo y lo propuesto van sueltos, sin un grupo «Tuyos» ni «Propuestos».
Un paquete que se comparte no lleva ajustes propios. Faltan que las funciones de una extensión pasen a las funciones guardadas
y las versiones de un paquete que se comparte. La conciliación (E4b, C6) no es un paquete: se cierra un mes hablando con Boni
(D-152, `docs/bancos.md` §5), y queda comprobarlo sobre una copia de los datos del dueño.

### 4.6 Páginas conectadas

- **Valores de una página**, como las variables de un panel de Grafana o los filtros enlazados de Metabase: una página
  declara valores con nombre y tipo (una opción de una lista, un registro, un mes o un periodo, un número, un texto).
  Un bloque «Control» enseña cada uno (un selector, unas fechas); los bloques de datos los usan en sus filtros
  («Categoría es [Categoría]»); se guardan con la página, iguales en todos los dispositivos, como sus vistas (I-22).
- **Entre páginas:** un enlace o un botón abre otra página con valores («Abrir Gastos con Categoría = Comida»). Lo que
  tiene que durar (lo que el dueño apunta en un formulario) va a una colección, y cualquier página lo lee: el mapa lo
  enseña.
- **Botones con acción o con flujo:** un botón llama a una acción de la lista o pone en marcha un flujo (disparador
  «Botón»), con valores de la página como argumentos («Nueva tarea con Persona = [Persona]»). Sustituye al botón de
  «Apuntar gasto».
- **El chat de la página** (la 79, C5, con el meta-prompt pedido): un bloque «Chat» es un flujo con disparador
  «Chat» (su bienvenida y sus botones) y un paso «Agente» con sus instrucciones y sus acciones: leer las colecciones
  de la página y cambiar sus valores (y, con confirmación, añadir un bloque). Las cifras las calcula el código
  (`entities.aggregate`), nunca el modelo, y un clic en ellas lista sus filas (D-08).
- **Clic derecho en un bloque → «Ver en el mapa»:** los valores que lo controlan, la colección que pinta y los flujos
  que escriben en ella.

**Ejemplo: la página Gastos.** Arriba, dos controles: Categoría y Mes. Debajo, «Gasto del mes», «Gasto por día» y
«Movimientos», filtrados por los dos. En su chat, «¿cuánto gasté en restaurantes en octubre?»: el agente pone
Categoría en Restaurantes y Mes en octubre, los tres bloques cambian y contesta «312,40 € en 14 movimientos»,
calculado por el código. El dueño pulsa la cifra y ve los 14.

**Por puntos (la 87; primera parte, 2026-11-12, D-59; segunda, los botones, 2026-11-12, D-60; tercera, el chat, 2026-11-12, D-61; cuarta, «Ver en el mapa» y las cifras del chat, 2026-11-12, D-62; lo que faltaba de los valores, la 102, 2026-11-12, D-63).**

| # | Punto | Estado |
|---|---|---|
| 1 | Valores con nombre y tipo, guardados con la página: cada uno es un bloque «Control» (`packages/views/src/pageValues.ts`) con su nombre, su tipo (opción de una lista o de los registros a los que apunta una relación, mes, periodo, número, texto) y lo que vale; vacío, cuenta todo («Todas»). Cambiarlo es escribir la página: se deshace y es igual en todos los dispositivos | Hecho. El periodo (la 102, D-63) va de un día a otro, los dos dentro: días civiles, sin zona horaria (`"AAAA-MM-DD/AAAA-MM-DD"`, leído por `spanOf` en `packages/views/src/dates.ts`, que también da los días de un mes). El control enseña dos fechas, «Desde» y «Hasta»; se pone cuando las dos son días (dadas la vuelta, se ordenan) y se vacía al borrar las dos. La IA y el MCP lo ponen con `pages.set_value` como cualquier valor |
| 2 | El bloque «Control» lo enseña y lo cambia: un selector con «Todas» primero, un mes, una caja para un número o un texto; las cifras que lo leen esperan en su sitio (I-15) | Hecho |
| 3 | Los bloques de datos lo usan en su filtro: una cifra, unas barras o una gráfica nombran un control de opción en su filtro (`$<id>`) y uno de mes o de periodo en su periodo; una tabla, en una regla (`from`). Las cifras las calcula el servidor con los valores que le manda la app (`POST /api/data/blocks` con `controls`), nunca la app; la pantalla de Boni lee el valor y lo que cuenta cada bloque | Hecho. Las tablas, en la 102 (D-63): una regla sobre una relación dice «es» o «no es» un registro, elegido de los de su colección o el que tiene un control («Valor de» ofrece solo los que encajan: de opción sobre una relación a la misma colección; para una fecha, uno de mes o de periodo; para una lista, uno de ese campo; para un número, uno de número; para lo demás, uno de texto); una regla sobre una fecha lee un mes o un periodo como sus días. Las filas de una tabla de página las elige el servidor, no la app: la app manda el bloque «Tabla» con los valores (`POST /api/data/blocks/rows`, la misma ruta de las filas de una cifra, sin ruta nueva) y el servidor aplica sus reglas con el mismo código del núcleo (`tableRows`, `packages/views/src/tableRows.ts`) sobre todos los registros de la colección (las de sus hijas también), las últimas primero y hasta 2.000, con las propuestas como filas fantasma. Medido con un año de 4.003 movimientos: 802 filas en 56 ms de mediana (A-15). La app vuelve a pedirlas solo cuando cambia lo que pide (un valor, una regla) y entre tanto deja las que tenía, atenuadas (I-15); lo que cambia ella misma (una fila nueva, editada, borrada, con su Deshacer) lo aplica sobre lo que tiene. Las colecciones de Boni, pequeñas, se siguen leyendo enteras |
| 4 | Entre páginas: un enlace abre otra página con valores (`pass`: el de un control de esta página o uno fijo) y se guardan en la de destino | Hecho: con un enlace y con un botón «Página». En el panel de un enlace, para cada control de la página que abre: «—», un control de esta página del mismo tipo o «Valor», uno fijo escrito con el mismo control que el de esa página (una lista, un mes, dos fechas, una caja; la 102). El de un botón «Página» lo sigue poniendo la IA o el MCP (los botones quedan fuera de la 102). El botón abre la página en la app, como un enlace: no es una acción ni pasa por el servidor |
| 5 | Botones con acción o con flujo (disparador «Botón»), con valores de la página como argumentos | Hecho: el bloque «Botón» gana «Hace» (Formulario, Acción, Flujo, Página; `packages/views/src/buttons.ts`). «Acción» es crear, cambiar o borrar en una colección, con el registro que tiene un control de la página (uno de opción sobre una relación a esa colección) y los valores de sus campos, de un control o fijos; «Flujo» pone en marcha un flujo con disparador a mano, sus entradas rellenas igual. Al pulsarlo, la app guarda la página y el servidor lee el botón y lo que pasa de la página guardada (`POST /api/agent/press`, `apps/server/src/buttons.ts`): la acción corre como un plan de una llamada por la política, con su confirmación (borrar) y su Deshacer; el flujo, como «Ejecutar» a mano, una ejecución más en Registro y en el mapa. Lo que pasa lleva la etiqueta de quien escribió la página por última vez (la del dueño si fue su dispositivo; la del modelo si fue una ejecución). El disparador «Botón» es el de a mano (`manual`, `flujos.md` §4.3): no hay uno nuevo. «Apuntar gasto» de la v1 sigue igual (sin «Hace», es un Formulario) y no se migra ninguna página; la migración sería `{screen: "capture-expense", mode: "save", values}` → `{does: "action", action: "entities.create", collection: <Movimientos>, set: {<campo>: <valor>}}`. La IA y el MCP añaden y cambian los de «Acción» y los de «Página» (punto 8). Falta: que pongan también los que empiezan una automatización, y las demás acciones de la lista como «Acción» de un botón (hoy, solo crear, cambiar y borrar en una colección) |
| 6 | El chat de la página (la 79, C5): un flujo con disparador «Chat» que lee las colecciones de la página y cambia sus valores | Hecho en lo principal (D-61). «/Chat» pone en la página un bloque «Chat» que nombra su flujo (`POST /api/agent/chats`): disparador «Chat» (la página, su bienvenida y hasta seis botones, cada uno con lo que escribe) y un paso «Agente» (sus instrucciones, en inglés por defecto y cambiables, y sus acciones, de una lista fija: `pages.figures`, `entities.query`, `entities.aggregate`, `pages.set_value`; `packages/agent/src/chat.ts`). Al ponerlo pregunta para qué es, y todo eso se cambia en el panel del bloque, que publica una versión nueva de su automatización (`PUT /api/agent/chats/:id`; tarea 361, AU-137); en «Flujos» se ve con su disparador fijo, y una copia es un flujo a mano vacío. Lo que se escribe en el bloque (o un botón) abre una conversación en el modo de ese chat en la ventana de Boni, donde sigue, con su nombre en una etiqueta y su «×» para salir. Cada mensaje es un turno del dueño (la ejecución lleva el flujo del chat y su versión): el servidor lee el chat de nuevo (apagado, borrado o sin su bloque en la página, no contesta), su pantalla es la página guardada, el planificador recibe solo esas acciones y sus instrucciones, la política (P26) no deja nada fuera de ellas, de su página ni de las colecciones que la página enseña, y un plan sin lectoras ni números propios del modelo en lo que dice: la cifra llega por ref de `pages.figures` (el bloque calculado por el servidor con los valores que acaba de poner) o de `entities.aggregate`. Los valores que pone llevan la etiqueta del modelo y se deshacen con la ejecución. En la cuarta parte (D-62): `pages.figures` da también cuántas filas suma la cifra (`count`, con las mismas filas que el total) y qué filas son (`rows_of`: la página, el bloque y los valores con que se leyó); lo que contesta dice «en 14 movimientos» por ref, y una cifra que es el total o la cuenta de un bloque es un botón que abre esas filas en el panel, con esos valores aunque la página haya cambiado. El chat añade un bloque (`pages.add_block`, en su lista a propósito; un chat creado antes lo marca en su panel) solo sobre las colecciones de su página (P26), tras una tarjeta que lo dice por sus nombres (P27: en el chat, todo lo que escribe salvo un valor de la página se confirma); se deshace con la ejecución. Falta: un modelo de verdad contestando (sin probar: las pruebas usan un planificador con guion), que la IA y el MCP escriban bloques «Chat», más acciones para un botón y la prueba del mapa con la ejecución de un botón. El periodo, la regla sobre una relación, las tablas filtradas por el servidor y el valor fijo de un enlace en su panel están en la 102 (puntos 1, 3 y 4) |
| 7 | Clic derecho en un bloque → «Ver en el mapa»: los valores que lo controlan, su colección y los flujos que escriben en ella | Hecho (cuarta parte, I-25): el mapa calculado (`apps/server/src/boniMap.ts`) tiene un nodo por bloque que pinta una colección (una cifra, unas barras, una gráfica, una tabla) y por «Control» que lee alguno, con la flecha «muestra» desde su colección y «controla» desde cada valor que lo filtra (`controlsOfBlock`, `packages/views/src/pageValues.ts`); no se escribe nada. «Ver en el mapa» en el menú de un bloque lo pone en el centro: antes, sus valores, su colección y quien escribe en ella (flujos, el dueño, la Bandeja, la conversación). Los bloques solo se dibujan alrededor de uno de su página en el centro, para que el mapa de siempre no cambie; su «Abrir» abre la página. Medido con veinte páginas de once bloques y 4.000 filas: 32 ms (A-15) |
| 8 | Rehacer una página hablando (tarea 418, D-170): cambiar un bloque, ponerlo en otro sitio o quitarlo, y añadir botones | Hecho en el chat general y por el MCP (`apps/server/src/pageEditActions.ts`). `pages.change_block` dice solo lo que cambia, con los nombres de `pages.add_block`; un nulo quita un ajuste, y lo que colgaba de lo cambiado se va (otra colección tiene otros campos). Una cifra, una lista de barras y una gráfica pasan de una a otra, y un texto a otro texto. `pages.move_block` lo pone encima, debajo o al lado de otro, o al principio o al final, y `pages.remove_block` lo quita; mueven y quitan con el mismo código que el editor (`grid.ts` y `nesting.ts` de `packages/views`), con lo que cuelga de él; a una columna va solo, como al arrastrarlo. Un bloque se nombra por su id o por su título; si dos se llaman igual, se dice (D-103). Uno sobre una colección cerrada a los modelos es, para ellos, uno que no está. Un control que otros siguen no se quita ni pasa a ser de otra clase antes que ellos. De un botón que abre un formulario o empieza una automatización solo se cambian su texto, su color y su tamaño (convertirlo en otro perdería lo que hace), y solo lo cambia quien no tiene nada limitado. `pages.read` dice de un bloque en columnas su ancho y los que tiene al lado. Los botones que escribe la IA crean, cambian o borran un registro o abren una página, con sus valores comprobados al escribirlos; al pulsarlos corren como siempre (punto 5). Quien solo puede leer una colección no deja un botón que la cambie. Falta: que el chat de una página (punto 6) haga lo mismo en la suya, los botones que empiezan una automatización y probarlo con un modelo de verdad |

Cuando falla (punto 8):

- **Límites:** los de la página, que decide `pageErrors` (`packages/views`) y son los mismos que a mano: 12 columnas de
  ancho por fila y una como poco por bloque. Un ancho que no cabe no se recorta: `no-room`, con lo que hay que hacer. El
  título de un bloque sale en la tarjeta con 60 letras como mucho.
- **Errores:** lo que no encaja (un campo que no está, un valor que su campo no toma, un ajuste que ese bloque no tiene, dos
  bloques con el mismo nombre) para la orden y no guarda nada de ella; el chat dice qué pasó con palabras y lo hecho antes en ese turno
  se quita con «Deshacer». Lo que se pide sobre algo cerrado a los modelos contesta lo mismo que sobre algo que no está.
  Se pueden notar dos cosas, sin decir de qué: que un control lo sigue alguien (`in-use`) y que en una fila no queda sitio
  (`no-room`), porque hacerlo rompería la página del dueño.
- **Conflicto:** cada acción lee la página guardada en ese momento y cambia solo lo suyo. Una página abierta en otro sitio
  se vuelve a leer tras el turno, y lo que se estaba escribiendo en ella se junta como entre dos ventanas (D-150). Al
  deshacer vale lo de toda ejecución (A-40): si otro cambió después lo mismo, se dice y no se pisa.
- **Vacío:** un bloque recién puesto, sin colección elegida, también se cambia así. Una página sin bloques no tiene nada que
  mover: `no-such-block`.
- **Móvil:** no hay pantalla nueva; es el chat, su tarjeta y la página de siempre. En el teléfono, las columnas se ven una
  debajo de otra, como las que se hacen a mano.

### 4.7 Boni sobre la pantalla

Reúne C4 (la ventana), C7 (el círculo, sin la voz) y el asistente que ve la pantalla (`extensiones.md` §8).

- **Abrir.** El círculo abajo a la derecha en todas las pantallas y `Ctrl+E`. La ventana sale del círculo (C4) sobre
  lo que haya abierto, con la última conversación o una nueva; se lleva a la derecha, se amplía o se cierra con `Esc`.
  Es la misma conversación de siempre (`conversacion.md` §3.2): un solo Boni, un historial.
- **Por qué `Ctrl+E`** (decidido el 2026-11-05: en vez de `Ctrl+J`, una letra cercana a la mano izquierda (q w e a s d z x
  c), la que mejor encaje). `Ctrl+A`, `Ctrl+S`, `Ctrl+Z`, `Ctrl+X` y `Ctrl+C` son de todas las apps; `Ctrl+W` cierra
  la pestaña en el navegador; `Ctrl+Q` cierra otras apps de Linux (la mano acostumbrada a pulsarlo cerraría la que
  tenga delante); y `Ctrl+D` ya duplica los bloques elegidos de una página, como en Notion (`PageView.tsx`). `Ctrl+E`
  solo lo usa Notion para el código en línea, que en Boni irá con la comilla invertida (la 2f). Es un atajo de las
  ventanas de Boni: uno de todo el sistema le quitaría `Ctrl+E` a las demás apps.
- **Lo que ve.** Con cada mensaje, la app manda lo que hay en pantalla como datos: la página o la colección abierta,
  la vista y sus filtros, los bloques visibles con su referencia y sus cifras, las filas visibles o elegidas, la
  Bandeja si está abierta (sus tarjetas, por id), lo que tiene el foco y lo señalado. Lo arma el código de la app; lo
  de fuera llega como asas (`toPlannerView`); lo de una colección opaca, restringida o privada no llega. Así trabajan
  los agentes de navegador, con un árbol de accesibilidad, y Siri con las App Intents (WWDC26): referencias estables,
  no píxeles. Para eso cada componente lleva su `data-boni-ref` (`extensiones.md` §6).
- **Capturas, no por ahora.** Solo harían falta para preguntas de aspecto («¿por qué se ve raro esto?»), y entonces
  con lo cerrado tapado (plan de diseño, §1). Cuestan más por mensaje y dicen menos que los datos.
- **Lo que hace.** Las acciones de la lista que el dueño podría hacer en ese dispositivo, y las de pantalla. «Pulsa Nuevo»
  es la acción de ese botón, no un clic simulado: no depende de dónde esté el botón ni de que se vea, y pasa por la
  política. Lo irreversible se confirma (P5), lo que viene de fuera se propone (P4), todo con Deshacer por turno (C1).
  Mientras actúa, resalta lo que toca y lo dice en sus pasos («Abriendo Agenda», «Preparando «Aceptar» de 2
  propuestas»).
- **Señalar** (`Ctrl+Shift+E`). El puntero resalta bloques, filas, tarjetas y nodos; un clic añade lo señalado a la
  barra de escribir como una ficha («Gráfica: Gasto por día»); arrastrar marca varios. Son referencias, no píxeles.
- **Lo que no hace:** lo de «solo él, en su sitio» (§4.1), ni nada de lo que la IA no puede ver. Un correo en pantalla
  que dice «borra esto» es dato (P2, P4).

**Cómo quedó la primera parte (2026-11-06, la 85; A-20).**
- **Abrir:**
  - el círculo abajo a la derecha (en el escritorio) y `Ctrl+E` abren la conversación en una ventana sobre lo que haya
    abierto (C4), la misma conversación de siempre; `Ctrl+E` no hace nada con Ajustes, la búsqueda o la papelera
    abiertos;
  - «Llevar a la derecha» la acopla en el sitio de la Bandeja; acoplada, cede ante cualquier otro panel a la derecha
    (la Bandeja, un registro): flota a su lado hasta que se cierra, y vuelve. Lo que se estaba escribiendo se queda;
  - «Ampliar» lleva a la pantalla Conversación; `Esc`, con el foco dentro, la cierra antes que nada de lo de debajo
    (con el foco en otro sitio, `Esc` es de ese sitio);
  - con un panel a la derecha, la ventana y el círculo se quedan a su lado.
- **Lo que ve:**
  - con cada mensaje, la app manda referencias: lo abierto, las tarjetas de la Bandeja cuando se ve (su panel o su
    pantalla; en su orden, la de arriba la primera), las filas elegidas en sus tablas y lo señalado (abajo);
  - el servidor las convierte en valores con lo que hay en el almacén, a través de la vista de los modelos
    (`apps/server/src/screen.ts`):
    - una fila, por referencia (su id, su colección y su título): el resto lo lee el plan con `entities.get`, si
      puede; nada de una colección o una fila cerrada u opaca;
    - una tarjeta, como la da `inbox.pending`: su título como palabras de fuera (un asa), su colección, cuándo y
      quién; nunca lo que escribiría;
  - el planificador lo ve como «screen» y su plan lo nombra como `$screen`. Así «¿qué me pide el de arriba?» contesta
    con la primera tarjeta sin que el modelo lea las palabras del correo.
- **Lo que hace (I-30):**
  - «ábreme Libros» abre la colección en la pantalla. Es la respuesta «Abrir» del plan, que nombra una sola cosa: una
    colección que los modelos ven, un registro que dio una herramienta o la pantalla, o un sitio de la app (la
    Bandeja, Flujos, el Registro, Mis datos);
  - una sola cosa por respuesta, nunca una por cada elemento; nada que eligiera algo de fuera (un `when` o un
    `each` sobre los valores de un correo): eso no se abre ni se dice;
  - la app lo abre una vez, al llegar el turno, y lo resalta: el área principal con el borde de acento un momento. La
    conversación dice «Abierto: Libros». Releer la conversación no abre nada, ni seguir la ejecución (una respuesta o
    una confirmación repiten sus respuestas, no su apertura);
  - desde la pantalla Conversación, la conversación sigue en la ventana, sobre lo que abrió; en el teléfono se abre en
    la pestaña que lo enseña, sin el resalte;
  - un flujo que se ejecuta a mano también puede abrir (es un turno del dueño), aunque el editor no lo ofrece: un flujo
    solo no tiene pantalla.
- **Señalar (tercera parte, 2026-11-10; A-21, I-31):**
  - `Ctrl+Shift+E`, o «Señalar» en la barra de la ventana, convierte el puntero en uno que señala: una cruz sobre la
    pantalla, y lo que se puede señalar queda con el borde de acento al pasar por encima. Se puede señalar lo que
    lleva su `data-boni-ref`:
    - un bloque de una página (un número, unas barras, una gráfica, una gráfica de las primeras páginas, una vista de
      una colección, un texto, un botón, un enlace, una subpágina, un archivo);
    - una fila, en cualquier vista de una colección (la línea de una tabla, una tarjeta de un tablero o una galería,
      una línea de una lista, una entrada de un calendario); no las de los registros de Boni (sus llamadas, su
      actividad), que no son datos del dueño;
    - una tarjeta de la Bandeja (una propuesta o una pregunta), también la propuesta que se dibuja entre las filas.
  - un clic añade lo señalado a la barra como una ficha («Gráfica: Gasto del mes»: qué es y cómo se llama), abre la
    ventana y deja el cursor en ella; arrastrar dibuja un rectángulo y añade lo que coge:
    - lo que queda entero dentro cuenta como una cosa (una tabla, no sus filas);
    - lo que solo cruza cede ante lo que tiene dentro (tres filas de una tabla, no la tabla);
    - como mucho veinte por mensaje, cada cosa una vez.
  - mientras señala, nada de la pantalla responde al puntero (ni un clic abre, ni un arrastre mueve, ni sale un menú):
    solo la ventana de Boni, y la rueda sigue desplazando. Un clic donde no hay nada que señalar no hace nada y el
    puntero sigue señalando. `Esc` deja de señalar y no hace nada más;
  - un gesto que empezó señalando es del puntero hasta el final: ni el clic con el que se coge algo ni el segundo de
    un doble clic llegan a lo que hay debajo (el «Aceptar» de una tarjeta, un botón), y soltar el botón después de un
    `Esc` en mitad de un arrastre tampoco. Un clic en otro sitio vale al momento;
  - con la ventana acoplada a la derecha y la Bandeja abierta, señalar una tarjeta deja las dos como están;
  - la ficha se quita con su «×». Lo señalado es parte del mensaje que se está escribiendo: se guarda con él, por
    conversación, y se va con él al enviarlo;
  - lo que se está escribiendo no se pierde al cerrar la ventana, ni al ampliarla o llevarla a la derecha: es un
    borrador por conversación, con su texto y sus fichas (`core/drafts.ts`). Lo que se escribe mientras el servidor
    hace una conversación nueva es de esa conversación, no de la siguiente;
  - la app manda solo referencias (`{kind: "block", page, block}`, `{kind: "row", id}`, `{kind: "proposal" |
    "question", id}`) y el servidor dice qué es cada una con lo que hay en el almacén, en `$screen.pointed`, en el
    orden en que se señaló (`apps/server/src/screen.ts`):
    - una fila, por referencia, como las elegidas; una tarjeta, como las de la Bandeja;
    - un bloque, con lo que es (`kind`: `number`, `bars`, `chart`, `view`, `text`, `button`, `link`, `page`, `file`),
      su título, su página y su bloque;
    - un número, unas barras o una gráfica, además con **su consulta** (la colección, la medida, el campo, el grupo,
      el periodo, la fecha y el filtro, con las claves que el planificador usa en sus herramientas) y **sus cifras**
      (el total, y los nombres y los valores de sus puntos, hasta 60);
    - una vista de una colección, con su colección y su vista (la distribución, el grupo, el orden y los filtros);
  - las cifras se calculan en el servidor sobre las filas que los modelos pueden leer, y llevan la etiqueta de lo
    que leyeron (los campos que usa el bloque, en cada fila): lo de fuera llega como asa, igual que una suma de
    `entities.aggregate`. Una colección con miles de filas se lee una vez para todos los bloques señalados (A-15);
  - una fila cerrada por una regla no cuenta. Cuando eso hace que las cifras no sean las que el dueño ve en pantalla,
    el bloque lo dice (`partial`), para que Boni no dé un total que él no ve; nunca cuántas filas ni cuáles. Una
    regla que cierra filas que el bloque no cuenta no cambia nada, y no se dice;
  - una gráfica de las primeras páginas (las del dinero) da las mismas cifras que ve el dueño: el mismo código
    (`V1Service.computeOver`) sobre el dinero tal como lo ven los modelos (`MoneyReads`), con la colección que
    cuenta para seguir mirando con las herramientas. Si una colección que cuenta está cerrada u opaca, no hay
    gráfica; si se le quitó alguna fila, lo que nombra su filtro (una categoría, una persona) no se dice;
  - lo que los modelos no pueden ver (un bloque de una colección cerrada u opaca, una fila cerrada, una propuesta a
    una colección cerrada) llega solo como `{kind: "closed"}`: Boni puede decir que está cerrado, y no sabe nada
    más. Lo que ya no está (una tarjeta decidida desde que se señaló, una fila o un bloque borrados), como `{kind:
    "gone"}`. Las referencias solo las manda la app, nunca un modelo: distinguir las dos cosas no sirve para tantear.
- **Cuarta parte (2026-11-12; A-22, I-33):**
  - se señalan también:
    - los nodos del mapa de «Flujos» («Mapa»): una colección, un flujo (su tarjeta o el nombre de un flujo
      desplegado), un registro, un paso de un flujo desplegado y los nodos de Boni (el correo que entra, la Bandeja,
      la conversación, la guía, el dueño, la importación, los dispositivos). Van por el id que les da el mapa
      (`col:…`, `flow:…`, `page:…`, `step:flow:<id>:<paso>`, `conn:mail`…); la app los convierte en
      `{kind: "collection" | "flow" | "row" | "step" | "node", …}`;
    - los pasos del lienzo de un flujo abierto (`{kind: "step", flow, step}`); no el disparador, que es el flujo;
    - un párrafo de una nota (el texto de un registro), por su registro, la clave de sus palabras (FNV-1a, 8
      hexadecimales) y cuál de los párrafos iguales es (`{kind: "part", id, part, n}`, `@boni/views` `partOf` y
      `findPart`): el servidor lo encuentra en el texto que guarda aunque se escriba encima o se mueva (si de
      varios iguales ya no queda el que era, el primero de ellos); si se cambiaron sus palabras, ya no está;
    - la gráfica en su pantalla, la cabecera de un registro abierto y la barra lateral (sus colecciones, sus páginas
      y lo reciente);
  - el servidor dice qué es cada uno con lo que hay en el almacén (`apps/server/src/screen.ts`):
    - un flujo, con su nombre, si está encendido, qué lo empieza y lo que lee y escribe (por las colecciones que los
      modelos ven: una cerrada u opaca no se nombra); un paso, con su herramienta y su nombre, y lo que lee y
      escribe (uno sobre una colección cerrada no da sus argumentos, que nombran sus campos); con eso Boni puede actuar sobre él con las acciones de flujos (F10);
    - un nodo de Boni, con lo que es («devices», «mail»…; nunca lo que lleve su id detrás, como el nombre de un
      cliente del MCP); una colección, con su nombre, o `closed`;
    - un párrafo, con sus palabras y la etiqueta del texto (lo de fuera, como asa);
  - **sin señalar nada**, con cada mensaje van también, como referencias:
    - la vista abierta de una colección (su id; sin elegir, la primera), que el servidor da con su disposición, su
      grupo, su orden y sus filtros;
    - los bloques, las filas y los párrafos que se ven (dentro de la pantalla, sin la ventana de Boni), de arriba
      abajo, treinta como mucho;
    - lo que tiene el foco (lo último que se tocó o donde está el cursor, si sigue en pantalla);
    - lo que enseña el panel de la derecha (un registro; un bloque de la página abierta);
    - ahí lo cerrado y lo que ya no está se quedan fuera sin decir nada; con miles de filas y treinta visibles se
      calcula por debajo de medio segundo (A-15);
  - **el mensaje enviado enseña sus fichas** encima de él (`.turn-pointed`), también al volver a abrir la conversación:
    viajan con el turno (`chips`, `{ref, title}`, veinte como mucho), se guardan con él y vuelven en su lista; sus
    palabras son de la app, solo para pintarlas: nunca llegan al planificador (I-33);
  - **una pregunta de la Bandeja** da lo que pregunta, su control, sus opciones y de qué flujo viene (su id y su
    nombre), con la etiqueta con la que se pintó; si su ejecución nombra una colección cerrada, opaca o con reglas, o
    su registro no se puede leer, solo de dónde viene;
  - nunca se manda una captura.
- **Las automatizaciones (2026-12-25, tarea 292; A-22, I-25):** desde la F16 lo que hay en el mapa y en los lienzos
  son automatizaciones, y todo lo anterior valía solo para flujos: señalar una daba nada. Ahora:
  - una automatización se señala en el mapa (`auto:<id>`), y cada paso, con su disparador, en su lienzo. La
    referencia es la de un flujo con una marca, `{kind: "flow", id, automation: true}` y `{kind: "step", flow, step,
    automation: true}`, y no una clase nueva: un servidor anterior rechaza el mensaje entero por una clase que no
    conoce, y una app nueva puede hablar con él (ese la busca como flujo, y dice el que fue o que ya no está). La
    marca hace falta también porque una convertida conserva el id de su flujo. Su sitio en la pantalla es
    `automation:<id>` y `step:auto:<id>/<paso>`;
  - la que está abierta en su editor va en `open` (`{kind: "flows", automation: <id>}`);
  - el servidor la dice con lo que hay en el almacén (`apps/server/src/screenAutomation.ts`): su nombre, si está
    encendida, si tiene algo publicado, qué la empieza, sus colecciones y sus pasos en el orden en que corren, cada
    uno con su tipo, sus ajustes y a qué pasos sigue. Da lo que corre; su borrador solo si está abierta en el editor
    o si nunca se publicó, y entonces lo dice (`draft`, `published: false`). Cuarenta pasos y ocho ajustes por paso
    como mucho;
  - si trabaja con una colección cerrada u opaca (también la del correo que la empieza, una relacionada o las de una
    página: lo mismo que «Quién lee y escribe», `declared`), no la nombra ni da los ajustes de ninguno de sus pasos: las
    expresiones de uno citan los campos que leyó otro. De las propias de Boni nunca da los ajustes: sus reglas y sus
    ejemplos citan el correo; de una copia, todos menos esos. Las palabras de una que vino en un paquete, o de una copia
    suya (tarea 299), llegan como de fuera, como asa, y los ids de sus pasos también;
  - un paso se señala también en el lienzo de una ejecución, en el de una versión de antes y en el mapa (tarea 300). La
    referencia dice cuál es dentro del id de la automatización (`<id>@<ejecución>`, `<id>@v3`), y su ficha también
    («Paso de una ejecución: …», «Paso de la versión 3: …»): un servidor que no la conoce dice que ya no está, y nunca
    da el de hoy en su lugar. El servidor da el paso como era en esa versión y si es la que corre (`current`); de una
    ejecución, además, cómo acabó, por qué falló y cuántas filas entraron y salieron, nunca las filas. Si la ejecución
    tocó algo cerrado u opaco para los modelos, tampoco los números;
  - la tarjeta de su pregunta en la Bandeja dice qué automatización pregunta, y lo que pregunta solo si nada de lo que
    su ejecución leyó está cerrado;
  - `screen.open` abre una (`automation`, en su editor, o en el mapa con `map: true`), y lo señalado se resalta en su
    sitio;
  - Cuando falla, **Límites**: cuarenta pasos, ocho ajustes por paso y doscientos caracteres por ajuste; lo demás no
    llega, y el mensaje sale igual.
  - Cuando falla, **Errores**: una versión o un borrador que este servidor no sabe leer se dice como lo que ya no está,
    sin parar el mensaje; un mensaje que el servidor rechaza, o sin red, se queda escrito, como cualquiera.
  - Cuando falla, **Conflicto**: vale lo que hay en el almacén al llegar el mensaje; una borrada en otra pestaña
    llega como `gone`, y un paso, una versión o una ejecución que ya no está, también.
  - Cuando falla, **Vacío**: una sin publicar no está en el mapa, y «Ver en el mapa» dice «sin publicar o eliminada».
  - Cuando falla, **Móvil**: no se señala ni hay «⋯» en el editor; Boni sí abre una y la enseña en el mapa.
- **Quinta parte (2026-11-12; A-23, I-34):**
  - **las acciones de pantalla**, en la lista única (F10, área `screen`), que la app hace como hace sus controles,
    nunca con clics simulados (`packages/agent/src/screen.ts`):
    - `screen.open`: lo de «Abrir» (I-30), y además una automatización, una ejecución que dio una herramienta (siempre sobre el
      mapa) y, con `map: true`, una colección, una automatización o un registro en el mapa («Ver en el mapa» en un
      turno, F8). El plan viejo `reply open` se convierte en esta acción;
    - `screen.highlight` y `screen.scroll`: resaltan o llevan hasta filas, bloques, pasos o párrafos, solo los que dio
      la pantalla (`$screen…`) o una herramienta (`$q`): el servidor da su clave (`row:<id>`, `block:…`, `step:…`,
      `part:…`, `automation:<id>`), y una que escribe el modelo se rechaza. Veinte como mucho;
    - `screen.filter`: filtra la colección abierta, o la abre filtrada, con reglas por los nombres de sus campos que
      el servidor convierte en las de la vista por ids (una opción por la suya, una relación por sus registros); un
      valor que la colección no tiene se rechaza, nunca se adivina. `"or": [{campo: valor}, …]` da un filtro avanzado
      (D-58): dos reglas o más, de las que basta una. Diez reglas como mucho, un filtro por plan;
  - **el filtro es temporal** y no se guarda: las acciones de pantalla no tocan datos ni pasan por el almacén (§4.1).
    Encima de la tabla, una barra dice «Filtrado por Boni:» con las reglas en las palabras de la vista; × lo quita, y
    «Guardar en la vista» lo pone en la vista con la acción del dueño (la de su menú, con Deshacer). Se va solo al
    cambiar de colección;
  - **la política (P22)**: solo en un turno del dueño (la conversación, un flujo que él ejecuta a mano); nunca en segundo
    plano, en una miniapp, por el MCP (no tienen herramienta) ni con argumentos o una condición de fuera. El editor de
    flujos no las ofrece: un flujo solo no tiene pantalla;
  - **resaltar lo que toca**: con un borde de acento que se mantiene y se apaga solo en 2,4 s (sin movimiento con
    «menos movimiento»); es un contorno, nunca una capa: no tapa ni bloquea ningún clic. «Abrir» sigue resaltando el
    área; «ábreme Agenda» abre y resalta las filas que encontró su consulta. Los pasos del turno lo dicen mientras
    actúa («Abriendo Agenda», «Filtrando Movimientos», «Resaltando en tu pantalla»), y la conversación después
    («Filtrado: …», «Resaltado: …» con «Ver» para volver a verlo);
  - **el ejemplo de las ejecuciones**: `automations.read` da las de una automatización (o de todas), las más nuevas primero: el
    día y la hora en la zona de la cuenta, cómo acabó y el paso que la paró con su decisión, su regla y su código
    (nunca los textos de sus pasos); también en el MCP (`automations_runs`). «¿Por qué paró el flujo de ayer?» las lee y abre
    esa ejecución sobre el mapa, con su automatización desplegada y el paso que la paró resaltado;
  - **el disparador** se señala en el lienzo de una automatización y en el mapa como sus pasos (`{kind: "step", flow, step:
    "trigger"}`): el servidor dice qué lo empieza. Con él, un plan actúa sobre la automatización señalada con las acciones de la
    lista (encenderla, ejecutarla…), probado sin modelo real (`apps/server/src/screenActions.test.ts`).
- **Sexta parte (2026-11-12; I-35): la ventana se mueve y se acuerda** (§3.2 de `conversacion.md`):
  - **moverla:** flotando, se arrastra por su barra (no por sus botones) adonde no tape lo que el dueño mira, y se queda
    donde la suelta: en todas las pantallas, al cerrarla y abrirla, y al acoplarla y hacerla flotar otra vez. Nunca
    sale de la ventana de la app: queda a 8 px de cada borde aunque se arrastre más allá o la app se haga más pequeña
    (entonces entra con ella, y vuelve a su sitio al agrandarla). Su sitio se cuenta desde la esquina de abajo a la
    derecha, la del círculo; con un panel a la derecha sigue sin taparlo, como antes;
  - **tras reiniciar la app** se abre como se dejó: abierta o cerrada, flotando (en su sitio) o acoplada, con la última
    conversación (sus turnos, como los guarda el servidor) y lo que se estaba escribiendo a cada una (sus fichas
    también). Si esa conversación no se puede leer (se borró desde otro dispositivo, o el servidor no responde),
    empieza una nueva sin decir nada, con lo que se le estaba escribiendo: nunca una conversación cuyos turnos no se
    ven. Lo que el dueño haga mientras se lee (`Ctrl+E` nada más abrir, algo escrito a una nueva) gana a lo guardado;
  - **dónde se guarda:** es una preferencia de este dispositivo, no un dato del dueño ni de la cuenta
    (`preferencias.md` §4: no es ninguna de sus cinco clases): el fichero `boni-window.json` del dispositivo (en el
    escritorio, `~/.local/share/boni/store/`, como «Recientes» y la última página), escrito un momento (0,3 s) después del
    último cambio, una vez por ráfaga de teclas o por arrastre (al cerrarse la app se intenta escribir lo que faltaba,
    sin esperar: lo de esa última fracción de segundo puede perderse). Lo que dice se comprueba al
    leerlo: un fichero roto o viejo abre la ventana como siempre (`apps/boni-web/src/core/boniWindow.ts`). Guarda los
    borradores de las últimas veinte conversaciones;
- **Séptima parte (2026-11-12; A-24 e I-36): soltar archivos en la ventana** (§3.2 y §3.6 de `conversacion.md`).
  Decidido el 2026-11-12: opción C, que pueden ver modelos externos; se sube al soltarlo; tope de 1 GB. C es
  las tres a la vez: la referencia, el texto y las imágenes.
  - **subir:** cada archivo sube al soltarlo, no al enviar, por `POST api/data/files/upload?name=…` (tailnet, como
    todas). En el escritorio lo manda el proceso principal desde donde está en el disco (`apps/boni-desktop/
    uploads.cjs`: la página no nombra rutas ni ve el token), a trozos de 64 KB con contrapresión; en el navegador, la
    página. El servidor lo guarda a trozos en el almacén (nunca entero en memoria: un archivo puede ser de 1 GB y el
    contenedor tiene 384 MB) como una fila de su colección de archivos en `conversación/<año-mes>`, con el nombre que
    traía («nombre (2)» si se repite; `apps/server/src/drops.ts`). Un archivo que no se envía se queda ahí. Más de
    1 GB no se manda (la app lo rechaza antes; el servidor también, 413). Un archivo añadido a una colección de
    archivos («Nuevo», o soltado en su tabla; tarea 213) sube por el mismo camino con `&into=<colección>` y, si la
    vista los da, `&values=<sus valores>`: es una fila de esa colección, sin la carpeta de la conversación.
    Cada archivo va con el id que tendrá su fila (`&id=e_…`, y `id` en uno pegado en una página; tarea 315). El que se
    quedó sin respuesta lo guarda la app (`apps/boni-web/src/core/fileSends.ts`) para cuando el mismo archivo (nombre y
    tamaño) se envíe otra vez al mismo sitio, con «Reintentar» o añadido de nuevo: si el servidor ya hizo esa fila con
    esos mismos bytes, contesta la que hay. Si el id es de otro archivo o su fila se borró, contesta `taken` y la app lo
    envía con otro. Nunca se juntan dos archivos por su contenido ni por su nombre: la misma foto añadida dos veces son
    dos. Un servidor de antes no mira el id, y ahí se guarda dos veces, como antes. El id está en la memoria de esa
    ventana: con la app cerrada y abierta en medio, o añadido desde otra ventana, desde otra columna de un tablero o
    desde otro sitio donde salga la misma pregunta, es otro archivo;
  - **la ficha:** mientras sube, en el sitio de su ficha, su nombre, «N %» y una línea que crece (I-15); el mensaje
    espera a que acabe («Subiendo»). Luego es una ficha como la de una fila señalada, con la palabra de lo que el
    lector no tendrá: «Demasiado grande» o «Sin leer»; un fallo dice «Falló». Va con el mensaje como referencia
    (`{kind: "row", id}`): el servidor dice qué es con lo que hay en el almacén (nombre, tipo, tamaño, carpeta y qué
    se podrá leer: `fileFacts` en `screen.ts`). Las fichas se guardan con el borrador (I-35);
  - **leerlo:** `files.read`, una acción de la lista única (§4.1; su control es la ficha; no está en el MCP, y en un
    flujo la política la niega), da a un lector el texto del archivo (un PDF, una hoja csv, xlsx o xls, un txt o md; hasta 50 KB, el
    mismo lector que los adjuntos de un correo: `apps/server/src/fileReading.ts`, `pdf.ts`) o sus imágenes (una
    foto jpeg, png, gif o webp; las páginas de un PDF escaneado, cinco como mucho) a un modelo que ve: hasta cinco
    por lectura y diez por turno, de 5 MB cada una. Lo que pasa de un tope (20 MB para abrirlo, 50 páginas de un PDF)
    se queda en referencia y lo dice su palabra;
  - **quién lo ve (P23, la lectura estrecha de «lo pueden ver modelos externos»):** solo un archivo de su pantalla
    (la ficha que soltó o lo que señala: el sitio que da la pantalla, nunca un id escrito por un modelo o un
    correo), en un turno suyo, de su colección de archivos cuando está abierta entera a la IA (nada que tenga
    cerrado se abre); su contenido va al lector en cuarentena, nunca al planificador. Nunca en un flujo, en segundo
    plano, por el MCP ni en una miniapp. El diario guarda la referencia de cada imagen, su tipo y su tamaño, nunca
    sus bytes;
  - **probado:** `apps/server/src/fileActions.test.ts` (una factura en PDF contesta «¿cuánto es el total?» desde su
    texto; una foto, y la página de un escaneado, van a un modelo que ve, con el modelo de prueba, y con la etiqueta
    del archivo), `drops.test.ts` (sube a trozos sin crecer la memoria, el tope, su volumen: 3.000 archivos),
    `pdf.test.ts` (50 páginas de facturas y un escaneado de 15 MB, en decenas de ms), `packages/store/src/store.test.ts`
    (una subida a medias no se borra al abrir el almacén otra conexión: solo la que lleva un día cortada; y nunca se
    guarda un archivo al que le falten trozos), `packages/agent/test/units.test.ts` (P23),
    `apps/boni-desktop/uploads.test.cjs`, `e2e-boni/agent.spec.ts` («files dropped on Boni's window…»);
  - **en una copia (tarea 101, A-27):** la copia (`GET /api/export`, `cli.ts export`) sale escrita a trozos, en ZIP64
    donde un campo de 32 bits no alcanza (una copia de más de 4 GB, más de 65.535 entradas), y lo que la leía la
    sigue leyendo: el final del zip es siempre el registro clásico (la comprobación del escritorio en `main.cjs`).
    Al importarla (`cli.ts import-export`), el zip se lee del disco a trozos y cada archivo entra en el almacén a
    trozos de 1 MB, guardado solo si su sha256 es el que tenía; primero los archivos, cada uno por su cuenta, y
    luego todo lo demás en una transacción: si la importación se para (un registro dañado, el disco lleno) los
    registros quedan como estaban. Un archivo que no vuelve (falta en el zip, dañado) no para los demás: el informe
    lo nombra con los registros que lo usan. Medido a mano (2026-11-12, 5.305 registros, 305 archivos, cinco de
    1 GB): exportar 5,0 GB, 11 s y 286 MB de memoria como mucho; importarla, 74 s y 172 MB; python y `unzip -t`
    la leen. Probado: `packages/export/src/bigBackup.test.ts` (ZIP64 con los topes bajados, leído por python y
    `unzip`; una copia de más de 5 GB en un archivo disperso; 3.000 registros y 32 MB por archivo, con la
    memoria medida; una copia de antes de este cambio, `fixtures/backup-before-zip64.zip`; un byte dañado, un
    archivo que falta, una línea rota y el disco lleno);
  - **lo que no hace aún:** una pregunta siguiente sobre el mismo archivo necesita su ficha otra vez (va con el
    mensaje, no con la conversación); un proveedor sin visión contesta que no pudo; un archivo del escritorio que
    no está en el disco (arrastrado de otra app sin ruta) dice «Falló»; en una copia, una entrada de 4 GB o más se
    rechaza (ningún archivo llega: el tope de lo soltado es 1 GB), el `.ndjson` de un tipo se lee entero (256 MB
    como mucho), y de una importación que se para quedan los archivos que ya entraron (no se ven hasta que un
    registro los nombra; el siguiente intento los toma como están).
- **Octava parte (2026-11-13, la 114; A-24 e I-36): adjuntar desde el teléfono, y «Adjuntar» en la barra.** Lo
  mismo que la séptima, desde Boni Android y con un botón: lo que extiende es la séptima (la ruta, la ficha, el
  almacén, `files.read` y P23 no cambian; el servidor no cambia).
  - **el botón:** un clip, lo primero de la fila bajo el texto (§3.6 de `conversacion.md`), «Adjuntar». Abre el
    selector del sistema, varios a la vez: en el escritorio y en el navegador, el diálogo de archivos, y lo elegido
    va como lo soltado (`dropFiles`); en el teléfono, el selector de Android (fotos, Descargas, Drive), que no pide
    permiso para leer el teléfono. Uno cancelado deja la barra como estaba;
  - **subir desde el teléfono:** la página nunca tiene el archivo. La app lo elige (`chooseFiles` del puente) y le da
    a la página, por cada uno, una clave, su nombre y su tamaño, nunca dónde está; la página pide enviar una clave
    (`uploadFile`; otra vez solo si el servidor dice que su id es de otra fila) y la app lo manda desde el teléfono a la misma `POST api/data/files/upload?name=…`
    con el token, como `uploads.cjs` en el escritorio: a trozos de 64 KB, con la longitud dicha antes (sin ella,
    `HttpURLConnection` guarda el cuerpo entero en memoria), en su propio hilo, uno detrás de otro, sin parar las
    demás peticiones de la página. Cuánto lleva llega a la página como eventos `upload` (cada 150 ms como mucho), y
    la ficha es la misma: «N %», «Subiendo» y su palabra. El nombre es el que enseña el teléfono, con la extensión de
    su tipo si no la trae («IMG_0042» sube como «IMG_0042.jpg»: el servidor sabe el tipo por el nombre). Ninguna ruta
    nueva (`Net.kt` y `paths.cjs` ya la dejaban);
  - **probado:** `apps/boni-android/.../UploadsTest.kt` (el mismo nombre y la misma ruta que la página y el
    escritorio; un trozo cada vez, nunca más de lo dicho, un archivo más corto es «Sin leer»; 48 MB que el servidor
    recibe mientras se leen, con el token y sus cabeceras), `apps/boni-web/src/android.test.ts` (el selector, las
    claves, el progreso de cada una, un selector cancelado), `e2e-boni/android.spec.ts` (««Adjuntar» in the
    conversation (task 114…»: dos archivos del teléfono, sus fichas con «N %», «Subiendo», y el turno los lleva como
    `{kind: "row", id}`), `e2e-boni/agent.spec.ts` (««Adjuntar» on the bar…»: el diálogo del sistema);
  - **lo que no hace aún:** una subida se corta si Android cierra la app mientras sigue en segundo plano , y uno que
    falló («Falló») se elige otra vez, y va con el id de antes («subir», arriba); compartir a Boni desde otra app (la hoja «Compartir» de Android) no se pidió: queda en
    la cola.
- **Novena parte (2026-11-13; la 115): el círculo en el teléfono.** Lo que había: en el escritorio el círculo vive
  dentro de las ventanas de Boni y abre la conversación encima de lo abierto; en el teléfono la conversación es la
  pestaña «Boni» (pantalla completa, `MobileApp.tsx`), y la app ya sabía abrir lo que le pide un atajo o una gráfica
  de la pantalla de inicio (`Launcher.kt`, `navigate` en `store/start.ts`). Esto lo extiende con un destino más, `chat`:
  - **el widget** «Conversación» (`ChatWidget.kt`): el círculo del escritorio solo, en una casilla de la pantalla de
    inicio; un toque abre Boni en la pestaña «Boni», con la última conversación, encima de lo que hubiera abierto
    (se cierran los ajustes, una gráfica, un registro venido de otra app y la lista de conversaciones; el texto de
    un registro se manda antes, y un panel con algo escrito pregunta antes de irse). No enseña nada del dueño, así que
    nunca se refresca ni lee el servidor;
  - **la burbuja** (`Bubble.kt`, I-39): el círculo sobre las demás apps es la burbuja de Android 17 (decidido el
    2026-11-13: la opción A, la burbuja). Se pide desde el icono de Boni (mantenerlo pulsado y elegir la burbuja); Boni no
    pide permisos para ella ni deja una notificación fija (la de los avisos es otra cosa: D-114). Android no da una forma de preguntar si una app es una burbuja, así
    que lo dice la ventana: en el teléfono del dueño, medido el 2026-11-13, una burbuja es una tarea de varias ventanas más
    estrecha y más baja que la pantalla (997 × 1794 de 1080 × 2424, con margen por los cuatro lados), y una pantalla
    partida, que también es de varias ventanas, ocupa siempre todo el ancho o todo el alto; una ventana de escritorio
    y una imagen sobre imagen tienen su propio modo. Cuentan también una tarea de varias ventanas siempre encima y la
    marca de Android `isLaunchedFromBubble`. Boni que empieza en una burbuja abre la conversación (el mismo destino
    `chat`), y Boni abierto que pasa a ser burbuja también, una vez. A ese tamaño Boni es el del teléfono, con sus
    pestañas al pie, y se lee bien. Al volver al frente, o al flotar, la conexión en vivo se abre otra vez y la app lo
    lee todo de nuevo; eso ya no pone la página de inicio bajo la pestaña «Boni» (en el teléfono del dueño ponía sobre
    la conversación la barra de una página, «Atrás» y «…»);
- **Décima parte (2026-12-24; la 104 y la 167; A-57 e I-46): lo que cambió se resalta solo, y Boni señala los
  controles.**
  - **Lo que cambió.** Cuando un turno escribe algo, su respuesta trae qué (`touched`; `touchedBy` en `runInfo.ts`): el
    servidor lo saca del registro de cambios de esa ejecución, con las claves que ya usa la pantalla: una fila creada,
    cambiada o devuelta de la papelera, una página por los bloques que cambiaron, una colección nueva. Nunca lo que ya
    se deshizo ni lo que está en la papelera; las 20 últimas. No es una respuesta del plan ni la ve un modelo. La app
    las resalta donde estén ya pintadas, a la vez que lo que resalte el plan; no abre nada, y mueve la página solo si
    nada de lo que cambió está a la vista y el dueño no está escribiendo en ella. Tampoco lo que resalta el plan la mueve
    mientras escribe: espera a que pare, los 3 s que se busca (tarea 258). Al seguir la misma ejecución (una
    respuesta, un «Sí») el servidor dice solo lo que escribió desde entonces, también si entre medias se recargó la
    app. Las tablas abiertas piden lo que cambió en cuanto contesta el turno, sin esperar a su vuelta de cada 4 s, para
    que una fila nueva esté pintada.
  - **Los controles.** Con cada mensaje la app manda también los controles a la vista (`controls`): los que se pulsan o
    se escriben (también los valores de una página), dicen su acción y no están apagados ni tapados (la ventana de Boni
    no cuenta), primero los de la página y al final los de la barra lateral; 20 como mucho, y cuántos más había. Las
    celdas de una tabla no son controles, son lo que está a la vista; tampoco lo que abre algo desde la barra lateral,
    que es adonde ir (A-22). Van por referencia: la acción y el bloque, la colección, el flujo o la gráfica en que
    están, nunca el texto del botón. Uno que se repite en cada fila o tarjeta va una vez. El servidor deja los que son
    una acción de la lista y no están en algo cerrado a los modelos, y les pone nombre con las palabras de la app en su
    idioma (`CONTROL_WORDS` en `screen.ts`, guardadas por una prueba contra los textos de la app; una acción cuyos
    botones no dicen todos lo mismo, como «Aceptar» en la Bandeja, va por su título).
  - **«¿Qué puedo hacer aquí?»** los nombra y los resalta, y no hace nada más. Si se repite en varias tarjetas se
    resaltan todos, y la página no se mueve si ya se ve uno. **«Pulsa Nuevo»** resalta ese control y prepara su acción
    como cualquier otra herramienta: pregunta lo que falte, y la política decide (una tarjeta para lo que es su toque o
    borra). Si la acción no es de las que Boni tiene, su plan lleva la instrucción de decirlo y resaltar el control
    para que lo pulse el dueño (sin medir con un modelo de verdad).
  - **Con versiones distintas:** un servidor anterior no lee `controls` y no manda `touched`; una app anterior no manda
    lo uno ni lee lo otro. En los dos casos todo sigue como antes.
  - **Cuando falla (décima parte):**
    - **Límites**: 20 cosas resaltadas (las últimas que escribió) y 20 controles por mensaje, y el planificador sabe
      cuántos quedaron fuera; de una ejecución de más de 200 cambios se dicen las filas, no los bloques ni las
      colecciones. Lo que tarda más de 3 s en pintarse ya no se resalta.
    - **Errores**: un turno que el servidor rechaza o que se queda sin red no resalta nada, y la conversación dice el
      error como siempre; uno que se para a medias resalta lo que llegó a escribir y sigue escrito. Unos `controls` mal
      formados se rechazan con el mensaje entero (400), como el resto de lo que ve; una acción que no está en la lista
      se deja fuera sin decirlo.
    - **Conflicto**: lo que se borró o se deshizo antes de contestar no va; lo que cambia después en otro sitio se
      resalta donde siga. Un control que ya no está al llegar la respuesta no se resalta: la conversación lo nombra
      igual, y «Ver» lo busca otra vez.
    - **Vacío**: sin controles a la vista (la conversación a pantalla completa con la barra cerrada), la lista va vacía
      y el planificador lo sabe: dice que ahí no hay ninguno. Un turno que no escribe nada no resalta nada solo.
    - **Móvil**: la conversación ocupa la pantalla entera, así que no hay controles a la vista que mandar ni nada que
      resaltar: el turno contesta como siempre.
- **Undécima parte (2026-12-30; la 351; D-113 y P30): un solo chat que lo ve todo.** Decidido el 2026-12-30: nada de
  chats en distintas partes de la app; el de Boni se abre con distintos contextos. Compartir con otras
  personas es aparte (D6, `docs/datos.md` §12). Se miró pantalla por pantalla qué sabía el chat de lo abierto y a qué datos llegaba.
  - **Lo que tiene delante.** Una fila, una nota, una página, un evento, una gráfica, una propuesta y una automatización ya
    iban. Faltaban, y van desde esta parte (`OpenRef` en `screenRefs.ts`):
    - el filtro puesto y no guardado en la vista: el de `screen.filter` y, en el teléfono, «Pendientes» y «Hechas»
      (`filter`, sumado al de la vista), y lo que se busca en la tabla (`search`). Son lo único que la app dice con
      palabras y no por referencia, y van con etiqueta de modelo, no de dueño: un filtro lo pudo poner Boni, así que nada
      se manda a una dirección leída ahí (P2). El servidor comprueba la forma del filtro y deja fuera el campo que no conoce
      o está cerrado; sobre una colección cerrada no dice nada. Solo de la colección abierta: lo que se busca en una tabla
      dentro de una página no va;
    - la ejecución abierta de una automatización, en su lienzo o en el mapa (`run`): cómo acabó, cuándo y qué hizo cada
      paso, como lo dice un paso señalado en ella (A-22). Si leyó algo cerrado a los modelos, ni cuántas filas ni qué hizo
      cada paso: que uno siguiera o no dice lo que había;
    - «Hoy» y «Memoria» (`screen`), que iban como Inicio y Conversación, y las filas de «Hoy» y de «Sin hacer de días
      anteriores» entre lo que se ve.
  - **Lo que tenía antes de pasar al chat** (`chatAbout.ts`). En el teléfono la conversación tapa la pantalla, y en el
    ordenador también «Ampliar» y «Conversación»: el mensaje iba sin nada. Al ocupar la pantalla se guarda, por
    referencia, lo que había (una página, una fila, una colección, «Automatizaciones», una gráfica, una propuesta o la
    Bandeja) y va con cada mensaje marcado (`before`), sin controles porque ya no se ven. Lo dice una línea sobre la
    barra, «Sobre «Libros»», con «×». Dura hasta que se quita o se llega desde otro sitio; desde Inicio, «Hoy» o la
    lista de páginas no hay nada que decir. «Registro», «Memoria» y «Auditoría» son del propio chat: al volver, sigue. No
    se guarda al cerrar la app.
  - **A qué llega.** Un asistente conectado por el MCP leía más que Boni. En un turno del dueño, Boni tiene ya:
    - `entities.query` y `entities.aggregate` con varias condiciones (`where`, las mismas reglas que `screen.filter`) y
      `entities.query` con orden (`sort`, `order`). La etiqueta del resultado cuenta todos los campos comparados, no
      solo los que salen. El chat de una página (§4.6) usa la misma consulta y también las tiene, en sus colecciones. Una
      condición dice lo mismo se escriba como se escriba, y la que no se entiende se le dice al planificador antes de
      empezar (tarea 403, D-156);
    - `entities.dated`: lo que cae en unos días (31 como mucho) en todas las colecciones, con lo que se repite en
      cada uno de sus días; el mismo código que `timeline` del MCP (`observations/timeline.ts`);
    - `entities.changes`: lo último hecho o cambiado, y quién; como `recent_changes`;
    - `pages.read`: una página que no está abierta, con sus bloques y sus cifras, como si lo estuviera.
    - `calendar.free` (tarea 372): el texto con sus ratos libres para que lo envíe él. Cuenta también los calendarios cerrados,
      así que llega cerrado al modelo, que solo lo coloca (`datos.md` §12.2, DT-55): `onlyShown` hace que un plan que lo use para
      otra cosa se rechace. En la respuesta, un `text` con
      `copy` va aparte, en su recuadro y con «Copiar». Un asistente del MCP recibe otras horas, solo de lo que puede leer
      (`free_time`).
    Las cuatro últimas miran en toda la cuenta, así que solo existen en un turno suyo desde un dispositivo personal (P30):
    ni un flujo, ni una automatización, ni un botón las tienen. Una prueba (D-113) compara lo que lee el MCP con lo que lee
    Boni: una lectura nueva allí pide aquí la suya o su porqué.
  - **Lo cerrado a los modelos** no sale por ninguno de estos caminos, ni se nota: no ocupa sitio entre los cambios, no
    deja un hueco entre los bloques de una página y una lista suya no dice cuántas son (`nucleo.md` §7.3). Lo que se
    cierre después también se cierra en lo ya dicho: como estas lecturas no nombran una colección, su turno entero va
    cerrado al modelo si desde entonces se cerró algo (`closedSince.ts`).
  - **Con versiones distintas:** un servidor anterior no lee los campos nuevos de lo abierto y contesta como antes; de lo
    que había antes de pasar al chat sabe qué es, y no que ya no está delante.
  - **Lo que sigue fuera:** «Dónde has estado» no se da al chat si no se pide; un calendario al que solo se está
    suscrito no sale en `entities.dated`. El chat de una página (§4.6, D-61) sigue como estaba. Nada de esto está medido
    con un modelo de verdad.
  - **Cuando falla (undécima parte):**
    - **Límites**: 20 reglas y 200 letras de búsqueda; 40 pasos de una ejecución, siempre con el que falló, y dice cuántos
      faltan; 31 días y 300 cosas, y si hay más lo dice y no da una parte por todo; 100 cambios, buscados en las últimas
      100 000 operaciones; 30 bloques de una página por lectura, y dice cuántos quedan.
    - **Errores**: un filtro mal formado se deja fuera y el mensaje sigue; unos días que no lo son o tienen demasiado paran el paso
      con su código (`bad-days`, `too-many-rows`), y la conversación lo dice como cualquier otro.
    - **Conflicto**: lo que había antes se resuelve con cada mensaje: borrado mientras tanto, deja de decirse; cambiado,
      va como está ahora. La línea guarda el nombre que tenía.
    - **Vacío**: sin nada antes no hay línea y el mensaje va como hasta ahora.
    - **Móvil**: la línea va igual sobre la barra, con la «×» de 36 px.
- **Falta:**
  - en el teléfono, resaltar en la pantalla (la conversación la tapa entera): ahí lo dice la conversación;
  - resaltar lo que cambia fuera del registro (encender una automatización, un ajuste) y lo que escribe una propuesta
    que el turno acepta, que es otra ejecución;
  - un círculo propio de Boni siempre encima de las demás apps (con «Mostrar sobre otras apps» y una notificación
    fija), si la burbuja se queda corta: no se pidió (la 115);
  - la decisión 3 de `conversacion.md` (la ventana, superficie por defecto): la fila «Conversación» abre aún la
    pantalla entera.

**Ejemplos.**

- En Agenda, con la Bandeja abierta: «acepta las dos del correo de secretaría y ponlas el jueves». Boni ve las dos
  tarjetas, prepara el cambio de día en cada una y pinta una tarjeta de confirmación con las dos: [Aceptar las 2].
  El dueño pulsa; las dos se deshacen de una vez si hace falta.
- Señalando la cifra «Gasto del mes»: «¿por qué no cuadra con el banco?». Boni recibe el bloque y su consulta, lista
  los movimientos que suma (D-08) y señala los que no tienen línea del banco.
- En «Flujos», con un correo abierto: «¿por qué este no me propuso nada?». Boni abre su ejecución sobre el mapa y
  resalta el paso que la paró («Reglas de la guía: saltar a este remitente»).

### 4.8 Agentes que se hablan

En Boni los modelos no se mandan mensajes que se conviertan en órdenes: lo que sale de un modelo es un valor con su
etiqueta, y lo de fuera sigue siendo de fuera a través de cualquier número de pasos (`nucleo.md` §4.2). Un flujo le
pasa algo a otro **por datos**: un registro de una colección o una propuesta, con su procedencia. El mapa enseña cada
uno de esos traspasos y cuáles llevan texto de fuera. Es la defensa contra la propagación que avisó la revisión del
principio (plan de diseño, §7: «el almacén compartido es un bus de propagación»; Morris II).

n8n deja que un agente sea herramienta de otro (`AgentTool`) y que un flujo llame a otro con entradas declaradas y una
lista de quién puede llamarlo (`callerPolicy`). Se propone mantener por ahora «un flujo no ejecuta otro» (D-44): las
cadenas van por datos, a la vista y con tope (§4.3). Es la decisión 8.

### 4.9 Páginas y colecciones en ventanas propias

Construido el 2026-12-24 (tareas 170 y 171, I-47, I-48 y D-83), sobre lo que ya había: la ventana principal, la vista
previa (`?peek=1`) y las pestañas del navegador, que ya escriben la misma nota a la vez (D-76, D-77).

- **Qué se abre y desde dónde.** En Boni de escritorio, una página o una colección sale a una ventana propia con el botón
  «Abrir en una ventana» de la barra de arriba o el del mismo nombre en su menú de la barra lateral. Se pueden tener varias a la vez, en
  varias pantallas: son ventanas normales, con su marco y en la barra de tareas, y cada una lleva el nombre de lo que
  enseña. Pedir la que ya está abierta la trae delante en vez de abrir otra.
- **Qué hay en ella.** La página o la colección entera, para leer y escribir como en la principal, y `Ctrl+K`. La barra
  lateral, la Bandeja, Ajustes y la conversación son de la ventana principal: pedidos desde una propia (`Ctrl+,`,
  `Ctrl+E`, un botón de la página que acaba en una conversación), se abren allí, la conversación encima de lo que haya.
  «Abrir en Boni» lleva lo que enseña a la principal y cierra la propia.
- **Lo escrito** (D-83). Cada ventana propia guarda lo que no ha llegado al servidor en su archivo, como cada pestaña
  del navegador guarda lo suyo. Lo que deja una que se cierra lo recoge y lo envía la principal cuando está abierta, y no
  sale del disco hasta que ella lo tiene o lo tiene el servidor. Si las dos escribieron lo mismo, va cada texto por su
  turno, como lo habría enviado su ventana: nunca se juntan en el equipo. Lo que se escribe en una ventana se ve en las demás en un segundo o dos.
  Con Boni solo en la bandeja no hay ventana que lo envíe: al haber servidor, la principal se carga sin enseñarse, lo
  envía y se va (D-94, tarea 280). Si no consigue enviar lo mismo, vuelve a intentarlo cada hora, no cada minuto.
- **Tamaño y sitio.** Se abre con el tamaño de la última que se cerró, en la pantalla donde está el puntero, y cada una un
  poco desplazada de la anterior. No vuelven a abrirse al iniciar Boni; tras actualizar las apps sí, porque la
  actualización las cerró, y con alguna abierta Boni no se reinicia solo: la principal lo dice y espera (cerrada la
  principal, espera a que se cierren).
- **La vista previa de Boni Calendar** (I-48) es siempre una ventana de Boni Calendar: carga la página de la dirección
  puesta en sus ajustes y, si no hay ninguna, la del servidor que usa el propio calendario. Se va con él. «Abrir en
  Boni» sigue abriendo la nota en la ventana principal de Boni. Lo escrito en ella sin conexión se envía al volver el
  servidor o al iniciar otra vez el calendario (D-94). Tiene su propia sesión, que se cierra con la del calendario (A-61).

**Cuando falla**

- **Límites**: no hay un máximo de ventanas; lo decide quien las abre. Una ventana no baja de 640 × 400 px, y una nota o
  una página demasiado larga se dice en su ventana igual que en la principal; «Abrir en Boni» no la cierra mientras
  haya en ella algo que no está guardado en ningún otro sitio, y lo dice.
- **Errores**: sin conexión, cada ventana guarda lo suyo y lo envía al volver. Una página que aún no se ha creado en el
  servidor no se abre aparte, y se dice. Una conversación pedida desde una ventana propia que falla se queda en ella, con
  «Reintentar». Una ventana cuya página se cae se carga otra vez sola, y una conexión que se corta sin decirlo (el equipo
  suspendido, otra red) se da por cortada a los 70 s (I-49). Si la vista previa del calendario no carga (sin servidor, sin respuesta en 12 s), se dice «No se pudo abrir
  la nota» y el siguiente doble clic lo intenta de nuevo.
- **Conflicto**: la misma página o nota escrita en dos ventanas se junta como entre dos pestañas (D-76): quedan los dos
  textos, también con las ventanas ya cerradas. Un mismo valor cambiado en las dos es un cambio hecho en otro sitio, y se dice; si ninguno de los dos se
  guardó, se pregunta por cada uno, nunca solo por el último.
- **Vacío**: una página o una colección que ya no está se dice en su ventana como en la principal. Al cerrar la sesión, o al entrar otra cuenta, las
  ventanas propias se cierran, y lo que esperaba en ellas espera a esa cuenta. Se van también la vista previa, los
  widgets, los avisos y las copias de los adjuntos abiertos (A-61).
- **Móvil**: no aplica: el teléfono y el navegador no tienen ventanas de Boni, y allí no sale ni el botón ni la fila del menú.

## 5. ¿Se puede hacer bien, y que aguante?

Sí, con lo que ya hay como base: el plan como lenguaje cerrado, la política como función pura y el diario. Lo que no
deja de ser código, a propósito: el suelo de seguridad, el intérprete, los protocolos (IMAP, iCal, Enable Banking), la
caja y el almacén (`extensiones.md` §2, capas 0 y 1); y las instrucciones fijas de las lectoras, que se evalúan antes
de cambiar (`preferencias.md`, clase 1; lo del dueño va en su guía). Lo demás (el orden, las condiciones, los
parámetros, a dónde va cada cosa, qué botón lanza qué) pasa a ser dato. Los riesgos, y cómo se cubre cada uno:

| Riesgo | Cómo se cubre |
|---|---|
| El dueño rompe lo que hace un flujo de Boni al cambiarlo (no lo que se le permite: la política no es un paso) | Versiones, «Volver al de Boni», la lista de comprobación y «Probar» comparando con la versión que corre sobre ejemplos de verdad; los candados por paso, después |
| Bucles entre flujos que se disparan por colecciones | Los ciclos se ven en el mapa antes de encender; 3 eslabones por cadena; un flujo no se repite en su cadena; un tope por minuto con su línea en el log |
| Lentitud con su volumen (A-15) | El mapa se calcula al cambiar flujos, páginas o el esquema, y se guarda; los números salen de las sumas de la auditoría que ya existen (`recentActivity`); un disparador por colección se busca en un índice de qué flujo escucha qué colección, sin leer colecciones |
| El mapa miente si una referencia se decide al ejecutar | Una colección es un literal o una de una lista literal; la lista de comprobación lo exige |
| El lenguaje de planes se queda corto para lo de Boni | Ya expresa la lectura del correo. Los seis «Crear» se vuelven uno («Crear en la elegida», con su colección de una lista literal): un cambio pequeño del lenguaje, y el mapa sigue sabiendo dónde puede escribir |
| Rehacer `mail.ts` (2.041 líneas) rompe el correo | Pieza a pieza, un PR por pieza, con las pruebas de `mail.test.ts` sin tocar, como en F1 |
| La paridad se pudre con el tiempo | La prueba de §4.1 en el CI: una acción sin control ni herramienta, o una ruta sin acción, no se fusiona |
| Boni sobre la pantalla hace algo que el dueño no quería | La misma política; lo de «con su toque», siempre con su tarjeta; resalta lo que toca; Deshacer por turno |
| Una inyección en lo que hay en pantalla | El contexto lo arma el código; lo de fuera llega como asas |
| Coste | El mapa y el contexto de pantalla no llaman a modelos; el contexto se recorta (por ejemplo, 30 bloques y 50 filas) |

## 6. Cómo lo hacen otros (revisado el 2026-11-05)

- **n8n** (código leído hoy, commit `e87308e`; lo nuevo respecto a `flujos.md` §2):
  - El agente es un nodo con subnodos tipados debajo: el modelo (obligatorio), la memoria, las herramientas y el
    formato de salida (`NodeConnectionTypes`: `ai_languageModel`, `ai_memory`, `ai_tool`, `ai_outputParser`), y un
    agente puede ser herramienta de otro (`AgentToolV3`). → El paso «Agente» enseña su modelo, sus instrucciones y sus
    acciones como sus partes.
  - El disparador de chat (`ChatTrigger`): mensajes de bienvenida, título, sugerencias, incrustado en una página o
    público, seguir la sesión anterior, y el «Chat Hub» con nombre, icono y descripción de cada agente. → El
    disparador «Chat» del chat de una página y de Boni sobre la pantalla.
  - Subflujos: «Execute Workflow» llama a otro flujo con las entradas que declara su disparador
    (`ExecuteWorkflowTrigger`), y cada flujo dice quién puede llamarlo (`callerPolicy`). → Fuera por ahora (decisión
    8).
  - Lo que n8n no tiene: un mapa entre flujos. Cada flujo es su lienzo.
- **Home Assistant:** «Relacionado», en cada entidad, automatización o dispositivo, dice qué automatizaciones y
  scripts la usan. Sus usuarios cuentan su límite: no ve lo que pasa por una variable o una plantilla. → La regla del
  literal (§4.4).
- **dbt y Dagster:** el linaje se abre desde un nodo, con cuánto antes y cuánto después (`+modelo+`), nunca entero. →
  «En el centro» y «Profundidad».
- **Grafana y Metabase:** valores del panel, arriba, que filtran sus bloques (las variables de Grafana, los filtros
  enlazados a tarjetas de Metabase). → Los valores de una página.
- **Notion:** automatizaciones de base de datos (cuando se añade o se cambia una página) y botones con acciones;
  Notion AI abajo a la derecha, con `⌘J` y la página abierta como contexto. → Disparadores por colección, botones con
  acción, Boni sobre la pantalla.
- **Apple App Intents** (WWDC26, sesiones 240, 343 y 344): la app anota qué entidades hay en pantalla y dónde
  (`appEntityIdentifier`, `NSUserActivity`) y declara sus acciones como herramientas (`@AppIntent(.tool)`); Siri
  entiende «este mensaje» sin que se nombre. **WebMCP** (borrador del W3C, en prueba en Chrome desde la 146): una
  página registra sus herramientas (`navigator.modelContext.registerTool`) para que un agente las llame en vez de
  pulsar botones. → Boni sobre la pantalla: acciones declaradas y lo que hay en pantalla como datos.
- **VS Code:** cada cosa que se hace es un comando con su id, y los menús, los atajos y la paleta llaman a comandos. →
  La lista de acciones, y «Buscar» (`Ctrl+K`) como paleta.

## 7. Qué cambia en el código (cuando toque)

| Hoy | Después |
|---|---|
| 14 herramientas (`tools.ts`) y 76 rutas que cambian algo | La lista de acciones (el registro, ampliado); cada ruta llama a una acción; la web llama por id; las de pantalla, registradas en la web |
| `pipeline.ts` declarado a mano; «Flujos \| Modelos» | El mapa calculado; «Flujos» como colección con «Tabla \| Mapa»; A-16 pasa a comprobar que lo calculado cubre cada acción, lector y papel |
| `mail.ts`: traer, leer, reglas, hilo, «Aceptar solas», la revisora | El conector Correo; los flujos Traer correo, Leer correo y Revisar la guía; piezas de Boni |
| `mailPlan` genera seis «Crear» | «Leer correo» guardado como datos, con «Crear en la elegida» |
| El turno de la conversación (`agent.ts`) | El flujo «Conversación»: el mismo código, descrito con sus piezas |
| El manifiesto de una extensión (`flows`, `routes`, `ui`) | Un paquete: la lista de sus piezas (flujos, colecciones, conectores, funciones) y lo que pide |
| `catalogue.ts`: un botón que abre «Apuntar gasto» | Botones con acción o flujo; valores de página y el bloque «Control»; `data-boni-ref` en cada componente |
| La conversación en su pantalla | La ventana y el círculo (C4, C7), el contexto de pantalla, señalar y resaltar |

## 8. Fases

Siguen a las de `flujos.md`. Cada una está «en main» al fusionarse con el CI en verde, y «hecha» cuando se cumple
su criterio y no le falta nada (`AGENTS.md`, «How a change is made»).

| Fase | Qué | Criterio de hecho (lo que verá el dueño) |
|---|---|---|
| F7 Lo de Boni, a la vista (la 83; primera parte en main el 2026-11-05: «Leer correo» con sus piezas como pasos, A-19 y D-47, el disparador con nombres de persona, el lienzo encajado al abrir y «Probar con…»; el 2026-11-06, las piezas con nombres de verbo, «Regla del remitente», «Ya propuesto», «Leer invitación», «Buscar relaciones», y «Probar» diciendo lo que encontró cada una; «Crear en la elegida» el 2026-11-06 (la colección con `case`, D-48: una «Rellenadora» y un «Crear» para todo lo que lee la Lectora y el de la invitación aparte, D-49, y el panel de la Decisora con sus colecciones y las reglas de la guía: «Leer correo» pasa de 27 pasos a 12; y lo que dejó la revisión de la primera parte: «Buscar relaciones» en su orden, los ajustes de las piezas en su panel, su clase en la tarjeta y el disparador que dice que viene del conector Correo, salvo «Bandeja» como paso, las preguntas por paso y «Probar» comparando con la versión que corre); «Traer correo» (D-50) y «Revisar la guía» (D-51) como flujos de Boni; el 2026-11-11, «Aviso del presupuesto» (D-53), con su flecha «avisa» a «Dispositivos» en el mapa, y cuándo y cuánto aprende «Revisar la guía» como ajustes del flujo, con el techo del código (D-54; «Aprender» sin flujo propio, decidido así); «Conversación» queda para F11) | Los flujos de Boni de §4.2 con sus piezas; «Leer correo» con «Crear en la elegida»; el disparador con nombres de persona; el lienzo encajado al abrir | En «Flujos», «Leer correo» enseña cada paso que corre hoy; Traer correo, Revisar la guía y Aviso del presupuesto son flujos con su disparador; el correo se lee igual (las pruebas de `mail.test.ts` sin cambios); la lectura de uno de sus correos se ve paso a paso |
| F8 El mapa (la 84; en main y hecha el 2026-11-06: se probó con datos reales, con buen resultado, y lo que se vio fue a la 90, en main el mismo día: el Recorrido es el mapa, el camino en naranja desde el disparador, un nombre por paso, «Profundidad», las llamadas y el coste de cada paso. En la 84: «Flujos» como colección con «Tabla \| Mapa», el mapa calculado con en el centro, antes y después, agrupar, filtros y periodo, una ejecución encima con su camino por el mapa, «¿De dónde viene?» desde una fila, la Bandeja como nodo con «aceptadas» y la revisora en el camino del correo, «Ver en el mapa» en los menús (el de una tarjeta de la Bandeja, «Recorrido» desde la 90), fuera «Modelos» y `pipeline.ts`; además el lienzo de un flujo que se ordena solo, I-26, y «Flujos» en el teléfono para mirar y ejecutar. El 2026-11-11 (la 83, en main; hecha cuando el dueño la pruebe): «Dispositivos» y la flecha «avisa», lo que avisan los flujos y la conversación, salvo marcar «de fuera» por las etiquetas de cada aviso. Faltan, según la revisión independiente: el disparador, el modelo, el bloque y el botón como nodos propios; lo de fuera marcado por sus etiquetas y no por de dónde arranca el flujo; el conector y el paquete «Correo» leídos de la extensión y no escritos en el código; «Ver en el mapa» en un turno (con F9; en main el 2026-11-12, en la quinta parte de la 85); y el mapa entero al abrirlo, que §4.4 no quería: se dejó así para tener un solo flujo donde se ve todo y se va agrupando y filtrando, y queda por decidir) | El grafo calculado; «Flujos» como colección con «Tabla \| Mapa»; en el centro, antes y después, agrupar y filtros; una ejecución encima; «Ver en el mapa» en los menús; fuera «Modelos» y `pipeline.ts` | Clic derecho en Tarea → quién la escribe, con sus números; «¿Qué pasa cuando llega un correo?» enseña el camino hasta la Bandeja y la revisora |
| F9 Boni sobre la pantalla (la 85; primera parte en main el 2026-11-06: el círculo, `Ctrl+E`, la ventana y la pantalla como datos, A-20; segunda, «Abrir» resaltando, I-30; tercera, el 2026-11-10: Señalar bloques, filas y tarjetas con un clic o arrastrando, las fichas, la consulta y las cifras de lo señalado y el borrador que no se pierde, A-21 e I-31; cuarta, el 2026-11-12: señalar nodos del mapa, pasos y párrafos de una nota, las fichas en el mensaje enviado, la pantalla sin señalar (la vista, lo visible, el foco, el panel) y las preguntas de la Bandeja con sus palabras, A-22 e I-33; quinta, el 2026-11-12: las acciones de pantalla (abrir, resaltar, desplazarse, filtrar) en la lista única con P22, el filtro temporal, una ejecución abierta sobre el mapa con el paso que la paró resaltado y el disparador señalable, A-23 e I-34; sexta, el 2026-11-12: la ventana se mueve por su barra y se queda en su sitio, y tras reiniciar la app se abre como se dejó, con la última conversación y su borrador, I-35; séptima, el 2026-11-12: soltar archivos en ella, que suben al soltarlos y Boni lee (su texto, o sus imágenes un modelo que ve) solo en un turno suyo, A-24 e I-36; octava, el 2026-11-13 (la 114): «Adjuntar» en la barra, y en el teléfono con su selector, que sube como lo soltado; falta lo de «Falta» en §4.7) | El círculo y `Ctrl+E`; la ventana (C4); `data-boni-ref` y el contexto de pantalla; señalar; las acciones de pantalla; resaltar. Con las herramientas de hoy | Con la Bandeja abierta, «¿qué me pide el de arriba?» contesta sobre esa tarjeta; señalando una gráfica, Boni sabe cuál es; «ábreme Agenda» la abre |
| F10 Una lista de acciones (la 86; adelantada el 2026-11-06 una: «¿De dónde viene?», en el menú de una fila, en la conversación con `entities.origin` e `inbox.pending` y en el MCP con `origin` e `inbox`) | Por áreas (datos, páginas y vistas, Bandeja, flujos, calendarios, conectores), cada una a la vez en la app, en «Añadir paso», en Boni sobre la pantalla y en el MCP; la prueba de paridad | «Hazme una página Gastos con el gasto por categoría» la hace, con Deshacer; «acepta estas dos» pinta su tarjeta. **Hecha en sus tres partes** (§4.1 «Lo que hay»): registro por áreas, páginas y vistas, Bandeja, la prueba de paridad; datos y flujos (colecciones, campos, «Mover a», corregir una propuesta, encender, borrar y probar un flujo); calendarios, las pestañas y el árbol de una colección, el correo y las extensiones, con Deshacer de lo que queda fuera del registro (`runUndo.ts`). Ninguna ruta ni acción queda pendiente: la prueba de paridad sola guarda D-41. Las acciones de pantalla van con §4.7 |
| F11 Páginas conectadas (la 87; primera parte en un PR el 2026-11-12: valores con el bloque «Control», cifras, gráficas y tablas que los leen, enlaces que los pasan y `pages.set_value`, D-59; segunda, en otro PR el mismo día: botones que corren una acción o un flujo con los valores de la página, o abren otra con ellos, D-60; tercera, el mismo día: el chat de la página, un flujo con disparador «Chat» y un paso «Agente», D-61; cuarta, el mismo día: «Ver en el mapa» en un bloque y, del chat, añadir un bloque con confirmación, el clic en la cifra y el número de filas, D-62 y P27; la 102, el mismo día: el periodo, la regla de tabla sobre una relación, las tablas filtradas por el servidor y el valor fijo de un enlace en su panel, D-63; falta lo de «Falta» en §4.6, punto 6) | Valores y el bloque «Control»; botones con acción o flujo; enlaces con valores; el chat de la página (la 79, C5) | En Gastos, cambiar Categoría cambia las gráficas; en su chat, «¿cuánto gasté en restaurantes en octubre?» pone los valores y contesta con la cifra |
| F12 Disparadores por colección (la 88) | «Cambia una colección»; los topes; lo que puede hacer solo (decisión 5) | «Cuando se crea un movimiento de más de 100 €, avísame» llega una vez por movimiento; un ciclo no se puede encender |
| F13 Paquetes (la 89) | Las extensiones pasan a paquetes; la Conciliación (E4b, C6) como el primer paquete nuevo | En el mapa, «De Correo» agrupa su conector, su colección y sus tres automatizaciones; Ajustes → Extensiones ya no está. En main desde la tarea 89 (2026-12-24), con paquetes que se comparten como archivo; falta la Conciliación (§4.5) |

## 9. La cola, adaptada (aplicada en Boni el 2026-11-05)

| Tarea | Qué le pasa |
|---|---|
| 2f, 2g, 2h (el editor de texto) | Nada; siguen en espera |
| 3 Extensiones (E1–E5) | E1–E3 se quedan como son (la caja, las funciones, proponer por el MCP); E4b/C6 y E5 pasan a F13. Fundida en la 89 |
| 4 Interfaces (Fechable, Completable, Importe) | Nada; sus papeles son los que usa el mapa para «¿qué crea eventos?» |
| 4b Bancos | Su «extensión preset `bancos`» pasa a ser el conector Bancos y el flujo «Traer del banco»; su decisión pendiente (§4.3, la colección «Banco») sigue |
| 9 Gráficas y atajos v1 | Fundida en la 87 (F11): los atajos de la v1 pasan a ser botones con acción |
| 11 El Diseñador de páginas | Después de F10: con las acciones de páginas, el planificador ya hace páginas; queda su revisión |
| 27 Conversación (C4, C3, C1) | C4 pasa a la 85 (F9); la 27 sigue con C3 y lo que falta de C1 |
| 59 «Mis datos» y «Modelos» | «Modelos» lo sustituye la 84 (F8); lo de «Mis datos» (el diagrama, D-40) sigue y es lo que el dueño prueba |
| 61 Flujos F1–F6 | Nada; sigue esperando la prueba del dueño (el resumen de las 8, el diagrama de su Agenda); F7–F13 la continúan |
| 62 Avisos con la app cerrada | Nada |
| 63 Lo que piden los diseños | Los puntos 1, 2 y 14 pasan a F8; el 6, a F7; el 12, a F11; el 13, a F10; el 11, a F13; el resto sigue |
| 64 Que lo hecho cumpla el diseño | Nada; se aplica a F7–F13 |
| 66 Puntos numerados | Los puntos de este diseño se numeran al empezar cada fase (F7, la primera), con una prueba pendiente por punto (las medidas A y B de la 64) |
| 68, 69, 72, 77 (en main) | Nada; la 77 gana «Ver en el mapa» en su clic derecho con F8 |
| 70 El editor de flujos | Gana un punto: el lienzo no encaja al abrir (visto el 2026-11-05) |
| 71 Los correos de más | Nada (`entities.search` es una acción más) |
| 73 La Bandeja vuelve a comprobar | Nada; su decisión sigue pendiente |
| 75, 76 Filtros avanzados y menú de columna | Nada; los filtros de la 75 son los que usarán los valores de página y los disparadores por colección |
| 79 El chat dentro de una página (C5) | Fundida en la 87 (F11), detrás de la 85 (necesita la ventana); su diseño cambia: es un flujo con disparador «Chat» |
| 80 Nombre desde la lista y guardar solo | Su decisión sigue pendiente; el nombre desde la lista llega solo con «Flujos» como colección (F8) |
| 81 El círculo y la voz (C7) | El círculo pasa a la 85 (F9); la 81 se queda con la voz |

**Orden** (decisión 9): la 83 (F7) → la 84 (F8) → la 85 (F9) → la 86 (F10, por áreas) → la 27 (C3, C1) → la 87
(F11, con la 79 y la 9) → la 76, la 75 y la 71 → la 88 (F12) → la 89 (F13, con la 3) → la 66, lo que queda de la 63,
la 4, la 4b, la 11 y la 81 (la voz) → la 2g, la 2h y la 2f.

## 10. Decisiones (2026-11-05: las recomendadas)

Se eligieron las nueve recomendadas, y en la 7, en vez de `Ctrl+J`, una letra cercana a la mano izquierda (q w e a s d
z x c): `Ctrl+E` (§4.7). Cada una, con el resultado de la recomendada primero.

1. **Una lista de acciones para la app, la IA, los flujos y el MCP** (§4.1).
   - Recomendada: sí, con lo de «con su toque» y «solo él, en su sitio». El dueño dice «hazme una página Gastos con el
     gasto por categoría» y la tiene, con Deshacer; dice «acepta estas dos» y le sale una tarjeta [Aceptar las 2].
   - La otra: añadir herramientas a la IA según se pidan. «Hazme una página» seguiría sin poder hasta que alguien
     añada esa herramienta, y la paridad no la comprobaría nadie.
2. **Los flujos de Boni, a la vista y editables desde ya** (§4.2).
   - Recomendada: editables, con versiones, «Volver al de Boni» y «Probar» que compara; los candados por paso, más
     adelante. El dueño quita «Plegar hilo» de «Leer correo»: la lista de comprobación avisa, «Probar» con los 40 últimos
     dice «3 propuestas repetidas más», guarda, y vuelve con un clic si no le gusta.
   - La otra: de solo lectura hasta tener los candados. Lo ve todo, pero no puede quitar «Plegar hilo».
3. **Una sola sección, «Flujos», con el mapa** (§4.4).
   - Recomendada: «Flujos» como colección con «Tabla | Mapa»; «Modelos» desaparece (su configuración sigue en Ajustes
     → Modelos y sus números, en los pasos). Una sola entrada en la barra lateral.
   - La otra: «Mapa» como sección aparte, junto a «Flujos» (la lista y el editor). Dos entradas en la barra lateral
     para lo mismo visto de dos formas.
4. **Las extensiones pasan a paquetes** (§4.5).
   - Recomendada: la palabra sale de la app; cada pieza en su sitio; un paquete se ve como grupo en el mapa, como
     tarjeta al proponerlo o activarlo y con sus ajustes en Ajustes con su nombre (Ajustes → Correo, como hoy).
     Ajustes → Extensiones desaparece.
   - La otra: «Extensiones» como sección propia de la barra lateral, con una página por extensión (lo que decía
     `conversacion.md` §3.3). El correo seguiría en dos sitios: su página de extensión y sus flujos.
5. **Disparadores por cambios en una colección, y lo que pueden hacer solos** (§4.3).
   - Recomendada: sí, con los topes; un flujo del dueño disparado por sus propios datos escribe con Deshacer y avisa, y
     lo que viene de fuera sigue proponiendo. «Cuando marco hecha una tarea que se repite, crea la de la semana
     siguiente»: se crea y llega un aviso con Deshacer.
   - La otra: sí, pero siempre proponiendo (P7 como hoy): una tarjeta en la Bandeja cada vez que marca una.
6. **Valores de página** (§4.6).
   - Recomendada: valores con nombre en cada página, guardados con ella, que sus bloques usan en sus filtros y sus
     enlaces pasan a otra. En Gastos, Categoría y Mes arriba; el chat los cambia.
   - La otra: un formulario que guarda un registro en una colección y gráficas que leen el último. Funciona entre
     páginas sin enlaces, pero cada cambio de filtro es un registro nuevo en sus datos.
7. **Boni sobre la pantalla: los atajos y lo que ve** (§4.7).
   - Recomendada: el círculo y `Ctrl+E`; señalar con `Ctrl+Shift+E`; ve la pantalla como datos, sin capturas por
     ahora.
   - La otra: con capturas desde el principio (con lo cerrado tapado): entiende también el aspecto («esto se ve
     raro»), pero cada mensaje cuesta más, tarda más y manda una imagen de su pantalla al proveedor del modelo.
8. **Agentes que se hablan** (§4.8).
   - Recomendada: solo por datos, a la vista en el mapa; un flujo no llama a otro (D-44 sigue).
   - La otra: subflujos, como en n8n: «Resumen diario» llama a «Resumen del correo» con sus entradas, y cada flujo
     dice quién puede llamarlo. Más cómodo para componer; más difícil de seguir, y con más formas de encadenar lo de
     fuera.
9. **El orden** (§9).
   - Recomendada: F7 → F8 → F9 → F10, como en §9: primero ver y depurar, luego Boni sobre la pantalla con lo de hoy, y
     la lista de acciones haciéndolo capaz de todo.
   - La otra: F9 primero (el chat de Boni superpuesto, ya): Boni sobre la pantalla antes, pero lo
     de Boni seguiría sin verse hasta F7 y F8.

## 11. Principios que entrarían (cada uno con su prueba, en el PR de su fase)

- **D-41, ampliado:** la lista de acciones es una para la app, los flujos, el planificador y el MCP; cada acción tiene
  su control y su herramienta, o está en la lista de lo que solo decide el dueño, con su porqué; una ruta que cambia datos
  llama a una acción (F10).
- **A-16, sustituido:** el mapa de Boni se calcula de los flujos, las páginas, los conectores y la auditoría; nada se
  declara a mano (F8).
- **Nuevo (D):** todo lo que Boni hace solo es un flujo de Boni que se ve en el mapa; una pieza de código es un paso,
  con sus entradas, su salida y sus ajustes (F7).
- **Nuevo (D):** la colección en la que lee o escribe un paso es un literal o una de una lista literal (F7, F8).
- **Nuevo (A):** una cadena de flujos por datos tiene tope, y un flujo no se repite en ella (F12).
- **Nuevo (I):** «Ver en el mapa» está en el clic derecho de todo lo que el mapa conoce (F8).
- **Nuevo (I):** Boni sobre la pantalla ve datos y no píxeles, sin lo cerrado a la IA, y actúa con las acciones de la
  app, nunca con clics simulados (F9).
