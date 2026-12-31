# Lo que Boni sabe del dueño y cómo lo aprende

Propuesta del 2026-11-01, aprobada el mismo día (§7). Surgió al leer `docs/correo.md`: el sistema ya tenía alguna lógica
para ir aprendiendo de las preferencias del usuario, y lo propuesto tenía que encajar con ella, bien estructurado y
sin solaparse.

Ordena lo que ya hay (Memoria, la guía del correo, la revisora, la pseudoaceptación, las descripciones de colección) y
lo propuesto (los ajustes del chat de la maqueta 3b, aprender del chat de `docs/correo.md`). Ninguna regla de
`docs/principios.md` cambia: lo de fuera no escribe en la memoria (P9) y lo que escribe un modelo no se usa hasta que
el dueño lo acepta (A11).

## 0. Resumen

- **Hoy hay diez sitios** donde Boni guarda o aprende algo del dueño (§1), más el aprendizaje inferido planeado (la
  tarea 13), y se solapan en cinco puntos (§2). Por ejemplo, la
  guía del correo y los ajustes de chat de la maqueta 3b serían dos sitios para lo mismo, y «aprender del chat» y la
  herramienta `memory.save` son lo mismo con dos nombres.
- **Lo que hacen ChatGPT, Claude, Gemini y Notion** (§3): separan cómo quieres que te hablen, lo que saben de ti y cómo
  se hace cada cosa. Lo de un proyecto manda sobre lo general y no se mezcla con otros. Todo se ve y se edita, y se
  puede parar.
- **Propuesta** (§4): cinco clases, cada una con un solo sitio.
  1. **El saber de Boni**: fijo, en el código.
  2. **Sobre ti**: cómo quiere el dueño que le hable Boni.
  3. **Los ajustes de cada extensión**: correo, conciliación… Valen para todo lo que hace la extensión, en segundo plano
     y en su chat.
  4. **Hechos**: lo que Boni sabe de él.
  5. **Sugerencias**: nada de lo aprendido entra en 2, 3 o 4 sin su «sí».
- **Qué cambia** (§5): la guía del correo pasa a ser los ajustes de Correo; `memory.save` propone con una tarjeta en
  vez de guardar en silencio; las sugerencias se presentan todas igual; el planificador y el decisor leen las
  descripciones de las colecciones.

## 1. Lo que hay hoy

| | Qué guarda | Quién lo escribe | Quién lo lee | Dónde lo ve el dueño |
|---|---|---|---|---|
| **Prompts del producto** | Cómo planear, cómo leer un correo, sus módulos | El código | Los modelos | El repo |
| **Memoria** (colección de sistema) | Cualquier texto, hechos e instrucciones mezclados | El dueño, Boni, lo importado; el planificador con `memory.save` | El planificador, en cada turno; lo que quiere guardar un modelo, solo con el «sí» del dueño (A11); de un recuerdo con una dirección, el código saca además la web que abre la tarjeta de un correo, y el lector del correo recibe lo dicho de ella sin la dirección (D-142; `docs/correo.md` §9) | «Memoria», desde la conversación y «Buscar»: cada recuerdo en su parte, con de dónde viene; lo que espera su «sí», en el turno y en la Bandeja |
| **Guía del correo** | Sus indicaciones (hasta 2.000 caracteres), reglas de un catálogo cerrado y ejemplos de correos que decidió | El dueño; la revisora, con su visto bueno | El lector de correos en segundo plano y, desde el 2026-11-03, los lectores de correo de la conversación | Ajustes → Correo |
| **La revisora** | Sugerencias de reglas y ejemplos a partir de lo que el dueño acepta, corrige o rechaza; un «no» no se repite | El código (las reglas que muestran sus correcciones repetidas) y un modelo, sobre sus decisiones; como mucho una al día que él no pida (`docs/fiabilidad.md` F4) | — | Ajustes → Correo; su acierto en Ajustes → Decisiones |
| **Pseudoaceptación** | Si Boni acertaría al aceptar solo: mismo remitente y colección, 3 decisiones, las 5 últimas sin corregir. Solo se mide | El código | — | La Bandeja y el Registro |
| **Correcciones** | Lo que el dueño cambió al aceptar una propuesta | El dueño | La revisora, como error de lectura | La propuesta |
| **Descripción de cada colección** | Qué va en ella | El dueño o una IA (`set_description`) | Solo los asistentes de fuera, por el `guide` del MCP: **ni el planificador ni el decisor** | La colección |
| **Instrucciones para asistentes** (una nota de Boni) | Cómo trabajar con el dueño | El dueño | Los asistentes de fuera (Claude Code…) | La nota |
| **Historial** | Los últimos 10 turnos | — | El planificador | La conversación |
| **Privacidad** | Lo que puede ver cada modelo | El dueño | El código | Ajustes → Privacidad |

Y lo planeado o propuesto:
- **El aprendizaje inferido** (tarea 13 de la Cola, «1e», planeado el 2026-10-24 y sin hacer). El código calcula, desde
  la auditoría, las señales de que algo no estaba bien: deshacer, cambiarlo al poco o repetir el mismo cambio. Un
  «aprendiz» por área (cada extensión declara el suyo en su manifiesto, `learning`) ajusta solo cosas acotadas:
  parámetros, filas de una colección como Reglas, ejemplos y preferencias; nunca código ni permisos. Comprueba antes de
  quedarse con un cambio, como la revisora. Si lo tenía claro avisaba y si dudaba preguntaba, como mucho una vez al día.
  Primero el del correo (la revisora pasaría a este mecanismo) y el de interfaces. Las preferencias de interfaz, en
  Memoria, a la vista y editables.
- Los ajustes del chat (maqueta 3b: instrucciones, bienvenida, archivos), la guía también en la conversación y aprender
  de lo que el dueño dice en el chat (`docs/correo.md`).

**Lo que recibe el planificador en cada turno**, y nada más: `request` (la petición), `today` (el día), `tools` (las
herramientas que puede usar), `schema` (las colecciones con sus campos y, desde el 2026-11-01, la descripción de las que
escribió el dueño), `history` (los últimos 10 turnos) y `memories` (Memoria, sin lo que escribió un modelo y el dueño no
confirmó). Si él lo abre en Ajustes → Privacidad, también `doing` (D-180): el nombre de las situaciones en curso y desde
cuándo, solo en un turno que él inicia desde un dispositivo personal; nunca la señal, el aparato ni el sitio
(`docs/situaciones.md` §7). Una fuente nueva rompe una prueba hasta que se apunta aquí (A-12).

## 2. Dónde se solapan

1. **Memoria mezcla dos cosas:** hechos («Ana es mi hermana») e instrucciones («contéstame corto»). (Resuelto el
   2026-12-24 con sus dos partes, §8.)
2. **Lo que escribe el planificador se pierde:** queda guardado y sin usar, con un aviso en el turno, pero no hay dónde
   confirmarlo de un toque. (Resuelto el 2026-12-23 con «¿Lo recuerdo?», §8.)
3. **Dos sitios para lo mismo:** la guía del correo y los ajustes de chat de la maqueta 3b dicen ambos cómo quiere
   el dueño que Boni lea su correo y hable de él. Y «aprender del chat» repetiría `memory.save`.
4. **Sugerencias en tres sitios y con tres formas:** la revisora en Ajustes → Correo, la pseudoaceptación en la
   Bandeja y el Registro, y la tarjeta del chat propuesta.

5. **El aprendizaje inferido no estaba en la primera versión de este documento**, aunque era la tarea 13 de la Cola
   (se vio el 2026-11-01 que el diseño se estaba enredando; de ahí T-05). Encaja así: las señales y los aprendices producen
   sugerencias (clase 5), y lo aceptado va a los ajustes de su extensión (clase 3) o, si es de la interfaz, a «Sobre
   ti» (clase 2). **Un punto choca** con la decisión 2 de §7: en el plan de 1e, lo que un aprendiz tenía claro se
   quedaba solo con un aviso; con la decisión 2, siempre hace falta el «sí» del dueño (§7, pendiente).

Y un hueco: las descripciones de colección dicen qué va en cada una, pero el decisor elige la colección de una tarea
solo por los nombres.

## 3. Cómo lo hacen otros (revisado el 2026-11-01)

| | Cómo quieres que te hable | Lo que sabe de ti | Un ámbito | Cómo se hace cada cosa | Control |
|---|---|---|---|---|---|
| **ChatGPT** | Instrucciones propias: entran enteras en cada chat | Memoria: la aprende y la guarda sola, con el aviso «memoria actualizada»; se ve y se borra | Proyectos: sus instrucciones mandan sobre las generales, y su memoria puede quedarse dentro | — | Apagar la memoria; chats temporales |
| **Claude** | Preferencias del perfil | Memoria con un resumen que se ve y se edita | Proyectos: cada uno con su memoria, que nunca pasa a otro | **Skills**: se carga su nombre, y el resto cuando hace falta | Pausar o borrar; chats de incógnito |
| **Gemini** | Instrucciones de Workspace, las mismas en todas sus apps | — | Gems | Skills de Workspace Studio, que se llaman con `@` | Activarlas o no |
| **Notion** | La página de instrucciones del agente | La misma página: el agente propone añadir lo que aprende, a la vista | Varias páginas, una activa | — | Editarla |

Lo que tienen en común:
1. **Tres cosas distintas:** cómo quieres que te hable, lo que sabe de ti y cómo se hace cada cosa.
2. **Ámbitos:** lo de un proyecto manda sobre lo general y no se mezcla con otros.
3. **Todo a la vista y editable**, y el aprendizaje se puede parar.
4. **La memoria es un blanco.** OWASP la pone en su lista de riesgos de los agentes (ASI06, «envenenamiento de memoria
   y contexto»): texto de fuera que se guarda como si fuera de confianza, o un agente que guarda como cierto lo que él
   mismo dijo. Aconseja separar las clases de memoria, guardar de dónde viene cada cosa y poder volver atrás. Boni ya lo
   hace (P9, A11, el registro con Deshacer). ChatGPT guarda solo y avisa; Boni pide el «sí», y sigue así.

## 4. Propuesta: cinco clases, un sitio cada una

| Clase | Qué es | Dónde vive | Quién la escribe | Quién la lee | Ejemplo |
|---|---|---|---|---|---|
| **1. El saber de Boni** | Cómo funciona Boni y cómo se hace cada cosa | El código: los prompts, los módulos de lectura y las instrucciones de cada extensión en su manifiesto | Un PR con su evaluación | Los modelos; lo de una extensión, solo cuando su ámbito aplica, como las Skills | «Un correo por línea, agrupados por lo que piden» |
| **2. Sobre ti** | Cómo quiere el dueño que Boni le hable, en general | Memoria, apartado «Sobre ti» | El dueño; Boni lo propone | El planificador, en cada turno | «Contéstame corto, y con una gráfica cuando haya cifras» |
| **3. Ajustes de cada extensión** | Lo que el dueño quiere en un ámbito: indicaciones, reglas que aplica el código y ejemplos | La página de la extensión | El dueño; la revisora y el chat lo proponen | Todo lo que hace la extensión: en segundo plano y en su chat | Correo: «lo de la secretaría, primero»; la regla «de boletines@…, nunca». Conciliación: «pregúntame el comercio antes que la categoría» |
| **4. Hechos** | Lo que Boni sabe del dueño y su mundo | Memoria, apartado «Hechos», o mejor en sus colecciones (una persona va en Personas) | El dueño; Boni lo propone | El planificador | «Ana es mi hermana» |
| **5. Sugerencias** | Lo que Boni ha notado y quiere guardar en 2, 3 o 4 | Una tarjeta donde nace (el chat, la Bandeja) y la lista en Ajustes | La revisora, el planificador (`memory.save`) y la pseudoaceptación | El dueño, que dice sí o no | «Has rechazado 4 de boletines@…: ¿no te propongo más?» |

Y dos cosas que no son preferencias pero se leen con ellas: **la descripción de cada colección** (qué va en cada una;
la leerán también el planificador y el decisor) y **Privacidad** (lo que puede ver cada modelo, como hoy).

**Qué manda sobre qué:**
1. Las reglas de seguridad del código, siempre.
2. Lo que el dueño pide en ese turno.
3. Los ajustes de la extensión.
4. «Sobre ti».
5. El estilo por defecto del producto.

## 5. Qué cambia, para que nada se solape

- **Un sitio por extensión.** La guía del correo pasa a ser los ajustes de la extensión Correo (el mismo contenido y el
  mismo cifrado), y vale también cuando la conversación lee correos. Los ajustes del chat de la maqueta 3b son los de
  la extensión Conciliación. No hay unos ajustes del chat aparte.
- **`memory.save` propone en vez de guardar en silencio.** Una tarjeta en el turno: «¿Lo recuerdo?» [Sí] [No]
  [Cambiarlo…]. Al decir sí va a «Sobre ti», a los ajustes de una extensión o a «Hechos», según de qué hable. Es el
  «aprender del chat» de `docs/correo.md` §4.3: no hay otro mecanismo.
- **Todas las sugerencias iguales:** qué propone, por qué (las decisiones que lo muestran) y [Sí] [No] [Cambiarlo…].
  Un «no» no se vuelve a proponer, y lo aceptado se deshace como cualquier cambio.
- **Siempre se puede contestar con sus palabras** (decidido el 2026-11-01, como en la conciliación de
  gastos). «Cambiarlo…» abre un texto con la sugerencia, para escribirla como él quiera, y escribir en la barra mientras
  la tarjeta espera también la contesta: «sí, pero solo los de la uni». Lo que se guarda son sus palabras (integridad
  `user`), no las del modelo.
- **Memoria ordenada** en «Sobre ti» y «Hechos», cada cosa con de dónde viene.
- **Las descripciones de colección** llegan al planificador (hecho el 2026-11-01): solo las que escribió el dueño; la que
  escribió un modelo (un asistente por el MCP, por ejemplo) espera, como un recuerdo (A-11). Al decisor, más adelante y
  con su propia decisión: hoy, a un lector de contenido de fuera solo le llegan la guía y las opciones (`docs/nucleo.md`
  §7.4b), aunque su respuesta sea solo una de esas opciones y no pueda contar lo que lee.
- **El aprendizaje inferido es la fuente de las sugerencias, no un sitio más:** las señales de la auditoría y el
  aprendiz de cada extensión (`learning` en su manifiesto) producen sugerencias; la revisora del correo es el primero.
  Como mucho, una sugerencia al día que no nazca del chat, para no agobiar (del plan de 1e).
- **Un interruptor «Aprender»** para pausar las sugerencias; más adelante, conversaciones que no dejan recuerdos.
- **Las instrucciones para asistentes** siguen siendo para los asistentes de fuera. Lo general de «Sobre ti» (el
  idioma, cómo contestar) puede ir también en el `guide` del MCP, para no escribirlo dos veces.

## 6. Seguridad: lo que no cambia

- Nada de fuera escribe en 2, 3 o 4 (P9). Lo que escribe un modelo es una sugerencia hasta que el dueño dice sí (A11).
- Las reglas de un ámbito son de un catálogo cerrado y las aplica el código; unas indicaciones nunca amplían lo que Boni
  puede hacer.
- Lo de una extensión solo se lee en su ámbito.
- Todo queda en el registro con su origen, y se deshace.

## 7. Decidido (2026-11-01)

1. **Las cinco clases, un sitio cada una.** Tu «no me interesan los boletines» va a los ajustes de Correo y vale en
   segundo plano y en el chat; tu «contéstame corto» va a «Sobre ti» y vale en todo.
2. **Aprender siempre con su «sí», y también con sus palabras.** Nada aprendido se guarda sin que el dueño lo acepte, y en
   cada tarjeta puede escribir cómo quiere que quede, como en las tarjetas de la conciliación (§5).
3. **«Sobre ti» también para los asistentes de fuera** por el MCP: lo general sí; lo de cada extensión, no.

**El choque con la tarea 13, resuelto por fiabilidad** (decidido el 2026-11-01: según la fiabilidad de la
predicción, se pide comprobación o se hace de forma automática). El plan del aprendizaje inferido (2026-10-24)
dejaba que un aprendiz se quedara solo con un cambio claro y acotado, avisando con Deshacer; la decisión 2 pedía
siempre su «sí». `docs/fiabilidad.md` lo une: lo aprendido se guarda con su «sí», salvo lo que se deshace sin más (clase
A) en un ámbito donde Boni ha demostrado que acierta y el dueño ha encendido «Solo»; entonces se hace y se avisa, con
Deshacer. Pendiente de las decisiones de ese documento (§6).

## 8. Fases

| Fase | Qué |
|---|---|
| P1 | La tarjeta «¿Lo recuerdo?» para `memory.save`; Memoria en «Sobre ti» y «Hechos»; las descripciones para el planificador y el decisor |
| P2 | Los ajustes de cada extensión (Correo, con la guía de hoy; Conciliación), también en su chat. Es la M2 de `docs/correo.md` |
| P3 | Las sugerencias con una sola forma (revisora, chat, pseudoaceptación) y el interruptor «Aprender», con maqueta antes |

**Hecho, P3 (2026-11-03, en código directo, I-13; con F4 de `docs/fiabilidad.md`):** la sugerencia de la revisora se
contesta con [Descartar] [Cambiarlo…] [Añadir a la guía]; «Cambiarlo…» la pone dicha como una persona al final de
«Tus indicaciones», para escribirla como él quiera y guardarla (sus palabras), y nada se añade a las reglas. El
interruptor **«Aprender»** abre Ajustes › Decisiones: apagado, ningún aprendiz sugiere nada por su cuenta («Revisar
ahora» sigue). Como mucho una sugerencia al día que no nazca del chat. La de la pseudoaceptación es la fila de
«Aceptar propuestas» con su interruptor (F3). La tarjeta «¿Lo recuerdo?» de `memory.save` (P1) tomó la
misma forma.

**Hecho, de P1: «¿Lo recuerdo?» (2026-12-23, tarea 157).** Lo que el modelo quiere recordar con palabras suyas ya no se
guarda en silencio: pregunta, en el turno del que sale y en la Bandeja, con lo que recordaría entero y [Sí] [No]
[Cambiarlo…]. «Sí» lo guarda con integridad `user`, «Cambiarlo…» guarda lo escrito en la tarjeta, y «No» no guarda nada. Las palabras del
dueño citadas de su petición se guardan sin preguntar, como antes: ya son suyas (A-11); con una dirección web dentro
preguntan también, desde la tarea 389 (D-142). Dónde se decide: P9 de `docs/nucleo.md` §7.5.

**Hecho, de P1: Memoria en dos partes (2026-12-24, tarea 241).** «Memoria» es una pantalla: «Sobre ti» y «Hechos», cada
recuerdo entero, con cómo se guardó, cuándo, si se cambió después y qué se había dicho, que abre su conversación. En ella
se corrige, se pasa a la otra parte o se quita, siempre con «Deshacer». La parte la elige el dueño en «¿Lo recuerdo?», y
es «Hechos» si no dice otra; lo que ya había está en «Hechos». Lo que un modelo guardó antes de que Boni preguntara
espera arriba su «Sí», sin usarse, y no se ha borrado; un «No» ahí vale como el de la tarjeta: esas palabras no se vuelven
a preguntar. Lo que viene de una colección cerrada a los modelos se ve con esa
nota (A-11). Solo desde un dispositivo personal, y ni un modelo ni un asistente de fuera la cambia.

Queda de P1: que el modelo proponga la parte, y que el «sí» lleve lo aceptado a los ajustes de una extensión cuando habla
de ella (hoy va siempre a Memoria): las dos cambian lo que se le dice al modelo y piden su evaluación; contestar la
tarjeta escribiendo en la barra: hoy un «sí» escrito pasa por un turno que confirma la propuesta, y «sí, pero…» no cambia
sus palabras (para eso está «Cambiarlo…»); y las descripciones para el decisor.

**Cuando falla («¿Lo recuerdo?»):**
- **Límites**: un recuerdo escrito por el dueño tiene como mucho 2.000 caracteres; al pasarse, la tarjeta dice cuántos
  lleva y «Sí» no envía nada ni corta el texto. Sin texto tampoco se envía.
- **Errores**: si el servidor lo rechaza o no hay red, la tarjeta se queda con lo que el dueño escribió y dice por qué;
  nada se ha guardado. Un servidor anterior rechaza el texto cambiado en vez de guardar el del modelo.
- **Conflicto**: aceptada en otro dispositivo, al contestarla aquí con «Sí» o con «No» la tarjeta dice «Decidida», con
  «Quitar», y nunca que se recuerda ni que no. Si la Bandeja se vuelve a leer antes, la tarjeta se va, también con lo
  que se estaba escribiendo en ella, como al corregir cualquier propuesta. Si el modelo quiere recordar lo mismo
  mientras espera, es la misma tarjeta, también en el turno nuevo. Tras un «No» a esas palabras (sin mirar
  mayúsculas ni espacios), no se pregunta y el turno lo dice.
- **Vacío**: sin nada que preguntar no hay tarjeta; Memoria vacía es que no se recuerda nada.
- **Móvil**: la pregunta y sus tres respuestas caben en una fila, en la Bandeja y en la conversación.
- **Servidor anterior**: sin partes, la tarjeta no las ofrece y queda como era.

**Cuando falla («Memoria»):**
- **Límites**: los mismos 2.000 caracteres, contados bajo la caja; pasarse o dejarla vacía no envía nada.
- **Errores**: lo que el servidor rechaza o no llega se dice en ese recuerdo, que queda como estaba; lo que se estaba
  escribiendo sigue en su caja, también al salir de la pantalla y volver, y recargar pregunta antes.
- **Conflicto**: cada cambio dice la versión que se veía. Si cambió en otro sitio, no se pisa: se lee otra vez y, si se
  estaba escribiendo, dice lo que pone ahora antes de guardar encima. Quitado en otro sitio, se va de la lista y lo dice
  si se le estaba haciendo algo; si se estaba escribiendo en él, lo escrito se queda para copiarlo.
- **Vacío**: cada parte dice que no hay nada; arriba, cómo hacer que Boni recuerde algo.
- **Móvil**: la misma lista a todo el ancho, con los botones de 44 px o más y las opciones en una hoja desde abajo.
- **Servidor anterior**: dice que el servidor es anterior a esta función.
- **Volumen**: 500 recuerdos se leen en torno a una décima de segundo, al abrir y cuando algo cambia, no cada segundo.

**Un aviso al día de lo que quedó sin hacer** (tarea 331, 2026-12-26; A-17). Es un ajuste de la cuenta (Ajustes ›
Avisos, `leftNotice.ts`), apagado hasta que se enciende, y no una automatización: la plantilla «Avisarme cada día de unas
filas» pide una colección y sus condiciones, y contaría de otra manera lo que «Hoy» ya sabe contar. A la hora elegida, en la
zona del servidor, un aviso dice cuántas son y los tres primeros nombres, con la lista de «Hoy» y su mismo código; al
tocarlo se abre «Hoy», que la vuelve a pedir. Uno al día en total y a un solo dispositivo: el móvil que se registró el
último, si no lo recibe el siguiente, y si no el ordenador. Tras cambiar la hora o el reloj tampoco hay un segundo; el de las 23:50 que
llega pasada la medianoche es el del día anterior, y no quita el de ese día.

**Cuando falla (el aviso de lo que quedó sin hacer):**
- **Límites**: tres nombres de 60 caracteres como mucho y «y 4 más»; cuenta en el tope de diez avisos por hora de A-17.
- **Errores**: con el servidor apagado a esa hora, sin ningún dispositivo a mano o con la sesión cerrada, llega en
  cuanto se puede ese mismo día (hasta tres horas después si ya es medianoche); si ningún dispositivo lo recoge se intenta
  otra vez a los diez minutos. Un móvil apagado lo enseña al encenderlo ese mismo día, y al siguiente ya no. Si el
  servidor se para justo al mandarlo, ese día no llega: antes ninguno que dos. El servidor no sabe si el móvil tiene
  quitado el permiso de avisos de Boni, ni si el ordenador acaba de suspenderse: cuentan como avisados. Un ajuste que el
  servidor rechaza vuelve a como estaba y lo dice.
- **Conflicto**: encenderlo en un dispositivo y cambiar la hora en otro valen los dos. Lo marcado como hecho después del
  aviso no sale al abrirlo.
- **Vacío**: un día sin nada pendiente no avisa, y no se vuelve a mirar hasta el siguiente.
- **Móvil**: la misma fila en Ajustes, y el aviso del sistema de siempre. Una app anterior lo enseña y al tocarlo abre
  Boni donde estaba.

Fuentes: [memoria e instrucciones de ChatGPT](https://iceberglakehouse.com/posts/2026-03-context-chatgpt/) (resumen de
un tercero), [memoria de Claude](https://claude.com/blog/memory),
[Agent Skills](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/overview),
[instrucciones de Gemini en Workspace](https://workspaceupdates.googleblog.com/2026/09/custom-instructions-for-gemini-in-Workspace-now-available-in-more-apps.html),
[el agente de Notion](https://www.notion.com/help/notion-agent),
[OWASP: amenazas de los agentes](https://witness.ai/blog/owasp-agentic-ai-threats-and-mitigations/) (resumen de un
tercero) y [la prueba de envenenamiento de memoria de promptfoo](https://www.promptfoo.dev/docs/red-team/plugins/memory-poisoning).
