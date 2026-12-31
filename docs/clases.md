# Colecciones como clases

**Decidido el 2026-10-27** (lo marcado «Propuesto» espera su OK). Amplía el modelo de entidades de
`docs/nucleo.md` (§4) y deja como historia su §9 (importación del vault y espejo): ya no hay vault. Las reglas que se
pueden comprobar con código están en `docs/principios.md` (A-06, D-10 a D-15) con la prueba que las vigila.

## 1. La idea

En Notion todo es una página; en Boni todo es un registro. Cada registro pertenece a una colección, y las colecciones
forman un árbol, como las clases de un lenguaje orientado a objetos:

- Una **colección raíz** tiene los campos nativos de todo registro: título, nota (el texto de su página), creado,
  editado y quién lo creó o lo editó. En la interfaz van ocultos por defecto.
- Cada colección **hereda los campos de su madre** y puede añadir los suyos. Un campo que se añade a una colección
  aparece en todas sus descendientes.
- Las hijas de una colección son **registros o subcolecciones**. Un registro no tiene hijos.
- Una colección sin campos propios (ni heredados, salvo los nativos) es una **carpeta de notas sueltas**.

Comparables: Tana («Extend» en sus supertags), Logseq DB (etiquetas como clases con «Extends» y una etiqueta raíz),
ServiceNow (tablas que extienden `Task`) y Fibery (todo es una base de datos; el documento es un campo del registro).
La diferencia: allí las clases clasifican; aquí el árbol de clases es también la navegación, y cada registro tiene una
sola clase.

## 2. Reglas

1. **Herencia simple.** Una colección tiene una sola madre. Lo transversal (salir en el calendario, poder completarse)
   se hará con interfaces (§6), no con varias madres: en Logseq, que las permite, un segundo «Extends» pisa al primero.
2. **Campos.** Los valores se guardan por id de campo, y un campo definido en una antecesora tiene el mismo id en todas
   sus descendientes. No puede haber dos campos con el mismo nombre en una misma rama.
3. **Polimorfismo.** La tabla de una colección incluye los registros de sus descendientes. La colección de cada registro
   es una columna nativa («Colección») que se filtra y se agrupa como cualquier otra. Lo mismo para las consultas, las
   gráficas y las vistas sobre una colección.
4. **Cambiar una madre afecta a toda su rama.** Quitar un campo enseña antes cuántos valores se pierden; los valores
   quedan en el registro de operaciones y el cambio se deshace.
5. **Mover sin perder.** Un registro que cambia de colección (de Tarea a Evento) conserva su id, su historia y los
   valores de los campos que comparten; los que su nueva colección no tiene se archivan, nunca se pierden. Lo mismo al
   mover una colección de rama. (Hoy, mover un evento a otro calendario crea otra entidad y manda la vieja a la
   papelera: se acaba con esto.)

   Qué es «el mismo campo» (tarea 327). El id de un campo sale del nombre con que se creó, y el de una opción igual:
   entre dos colecciones hechas aparte, un mismo id puede ser dos cosas y dos ids la misma. Por eso:
   - **Un registro** lleva cada valor al campo que viene de la misma colección, si no al que se llama igual (el título, al
     título), y una opción a la que se llama igual; lo de una columna borrada nunca quita el sitio a lo de una en uso. Lo
     que no tiene sitio, o solo en parte, se dice al moverlo, sigue en su historia y vuelve con «Deshacer», salvo donde
     ya se escribió algo después. Un cambio cuyo valor ya no cabe donde está la fila no se deshace, y se dice. Moverla la
     abre a quien ve la colección a la que va; lo que la primera le ocultaba de su historia sigue oculto (D-100).
   - **Una colección** solo entra en otra si sus columnas en uso, y las de las que lleva dentro, caben allí. No cabe, y se
     dice cuál y por qué: si son de otro tipo, si comparten id y se llaman distinto, si se llaman igual con otro id, o si a
     la lista de allí le falta un valor que aquí se usa. Una columna borrada no estorba: se guarda aparte con sus valores,
     o vuelve a verse si es la misma que una de allí. Conocido y dejado así: las vistas guardadas que filtran por un valor
     de esa lista siguen pidiéndolo por su id, y hay que volver a elegirlo si allí se llama distinto.
   - **Deshacer el movimiento** la deja como estaba si nada cambió desde entonces; si algo cambió, sale conservando lo de
     ahora, y cada colección de dentro recupera las columnas que eran suyas.
   - Entre un día y un instante manda lo más propio, si su columna sigue en uso: una colección con su papel `fecha`
     dentro de otra con `inicio` sigue yendo por su día.
6. **Notas.** Cualquier registro puede tener nota, su página. La mayoría no la tendrá (un gasto suele ser solo sus
   campos); si la tiene, es una página más con su información. Un cuerpo que solo es una plantilla vacía no cuenta.
7. **El árbol.** Enseña las colecciones y, dentro, los registros con nota. Cada colección decide si sus notas salen en
   el árbol y el usuario lo cambia; por defecto no salen en las que tienen campos propios, para que no haya ruido. Un
   registro sin nota se ve en la tabla de su colección y en las vistas que lo incluyen. «Colecciones» y «Todas las
   páginas» pasan a ser este único árbol.
8. **Privacidad heredada.** Una colección es al menos tan cerrada a la IA como su madre. Una consulta de un modelo sobre
   una madre nunca devuelve ni cuenta los registros de una hija cerrada para él. Bajar el nivel de algo privado sigue
   pidiendo desbloquearlo en su página. Sustituye a las «zonas» por carpeta del vault.
   Una hija sin nivel propio va por su madre; una colección suelta sin él, por el de todas (`docs/nucleo.md` §9.3, D-134).
9. **Descripción.** Cada colección tiene una descripción corta: qué va en ella. Sustituye a los README de las carpetas;
   la ve el usuario al abrir la colección y el MCP se la da a las IA, así que el índice nunca hay que mantenerlo a mano.
10. **Nada del dominio del usuario en el código.** Cualquier colección con un campo de fecha puede ser un calendario, y
    el usuario elige si se separa o se colorea por alguno de sus campos. «Área», «Docencia» o «Tarea» son datos del
    usuario, nunca nombres que el código conozca.

## 3. Páginas (propuesto)

Una página (un panel de cifras y gráficas, como el que vino del primer Boni) es un registro con nota de una colección;
por ejemplo, un panel de gastos dentro de una colección «Finanzas» sin campos propios. No hay páginas dentro de páginas:
lo que se anida son colecciones. Las plantillas de Boni viven en la rama de sistema («Boni»), de solo lectura.

## 4. Lo que se va con el vault

- La ruta de la nota como identidad (`f_vault_path`): un registro se identifica por su id, también en Boni Calendar, en
  los enlaces `boni://` y en el MCP.
- El espejo, la importación del vault, `_system/`, las notas README e índices, las zonas por carpeta y Boni Calendar
  sin servidor (leyendo una carpeta del disco).
- Las convenciones de Obsidian en los datos: `type` y `summary` en las propiedades, incrustaciones `![[…base]]`,
  enlaces escritos como texto (`"[[…]]"`), cuerpos que solo son la plantilla.

## 5. Un ejemplo

```
Registro            raíz: título, nota, creado, editado, quién (ocultos)
├── Agenda          fecha, horas, todo el día, zona horaria, lugar, proyecto → Proyectos
│   ├── Evento
│   │   └── Cita    privada
│   └── Tarea       + hecha, estimación
├── Proyectos · Personas
├── Finanzas        sin campos: aquí vive su panel
│   └── Movimientos · Deudas · Categorías · Reglas
├── Conocimiento    sin campos: notas sueltas
└── Boni            de sistema, solo lectura: llamadas a modelos, actividad, ejecuciones, plantillas
```

La tabla de Agenda tiene tareas y eventos (la columna «Colección» dice cuál es cada uno); el calendario puede enseñar
Agenda entera, separada por el campo que elija el usuario; una cita es privada aunque Agenda no lo sea.

## 6. Interfaces (2026-11-01; tareas 4 y 5)

La herencia dice lo que algo **es** (una madre); una interfaz dice lo que **sabe hacer** (puede tener varias): un
nombre y unos papeles que la colección cumple con sus campos. Boni ya tiene el embrión: el mapeo de papeles de un
calendario (`packages/calendar/src/mappingRoles.ts`, en la definición de cada calendario) y los perfiles de las
gráficas (`moneyProfile`, que nombra las colecciones del dinero en el código, y `entityProfile`).

**El resultado.** Cada colección dice qué sabe hacer y las apps la usan por eso, nunca por su nombre:
- Agenda (y con ella Tarea y Evento) «sale en el calendario» y «se marca hecha»; Movimiento «cuenta como dinero».
- Boni Calendar enseña cada colección fechable como calendarios, **separados por el campo que el dueño elija** (tarea 5):
  Agenda por «área» da los calendarios de hoy (Docencia, Gestiones, Planes…); por «proyecto» daría uno por proyecto.
- La casilla de las listas del móvil, «Hoy» en Inicio y lo que la conversación marca hecho salen de *Completable*;
  hoy salen de la columna de tareas de un calendario (`taskDoneField`). Cuál de sus registros es una tarea lo dice una
  sola regla (`onlyTasks`, D-140): el que tiene un valor en la casilla y, donde no hay eventos, todos.
- Las gráficas y la conciliación trabajan sobre *Importe*: otra colección con importe, fecha y categoría (los gastos de
  un viaje, por ejemplo) entra en ellas sin código nuevo.

**Las tres interfaces y sus papeles** (un campo por papel; la colección los guarda y sus hijas los heredan, como los
campos):

| Interfaz | En la app | Papeles | Se usa en |
|---|---|---|---|
| *Fechable* | Calendario | `fecha` (o `inicio`), y si los tiene `hora`, `fin`, `zona` | el calendario, «Hoy» (con *Completable*, también sin estar en el calendario, D-167), los avisos |
| *Completable* | Tareas | `hecha` (una casilla), con cuáles son tareas y cómo se ven hechas | las listas, «Hoy», las tareas del calendario |
| *Importe* | Dinero | `importe`, `fecha` y `categoría` | las gráficas de dinero, la conciliación |

Desde D5 (`docs/datos.md` DT-27, 2026-12-24) hay dos más, que también declara una serie de observaciones:

| Interfaz | En la app | Papeles | Se usa en |
|---|---|---|---|
| *Lugar* | Lugar | `lat` y `lon`, juntos, y si la tiene `accuracy` | lo que Boni recoge solo: estancias y trayectos |
| *Personas* | Personas | `who`: una relación, un texto, un correo o un teléfono | lo que un asistente lee de una serie o colección |

Se ofrecen solo donde encajan: Lugar, con dos campos de número libres; Personas, con una relación, un correo o un teléfono.

**Lo que cambiaría:**
- Los papeles pasan de la definición de cada calendario y del código del dinero a la colección. La definición del
  calendario se queda con lo suyo: el color, los avisos y por qué campo se separa.
- Una reestructuración pasa a las colecciones del dueño los papeles de sus calendarios y del dinero, con ensayo antes y
  aplicada por él, como las anteriores (D-16).
- En la app, la página de una colección enseña lo que sabe hacer como etiquetas (Calendario, Tareas, Dinero), cada una
  con un control por papel (como hoy «Fecha» y «Hecha» en los ajustes de un calendario); en Boni Calendar, «Separar por»
  y «Colorear por» en los ajustes de un calendario.

**Ejemplos:**
- Una colección nueva «Viajes» con un campo de fecha: con su papel `fecha`, sale en Boni Calendar sin tocar nada más.
- Separar Agenda por «área»: un calendario por cada área (los que hay hoy); un valor nuevo de «área» trae su
  calendario; lo que no tiene área va a «Sin área».
- «Libros» con una casilla «Leído» como `hecha`: el móvil la tacha al deslizar, como una tarea.

**Decidido (2026-11-01):**
1. **Los papeles van en la colección,** y sus hijas los heredan.
2. **Separar por un campo** crea un calendario por cada valor, también para los valores nuevos, y uno «Sin …» para los
   vacíos.
3. **En la app, nombres cortos.** Se descartaron «Sale en el calendario», «Se marca hecha» y «Cuenta como dinero»: las
   frases largas suenan raras y parecen generadas por IA. Cada interfaz se llama por su sitio, con una
   palabra: **Calendario**, **Tareas** y **Dinero**. La página de una colección las enseña como etiquetas, y cada una
   abre sus papeles (Fecha, Hora, Hecha, Importe…).

Con eso, el orden: la interfaz en el núcleo (papeles, herencia, API y MCP, con sus principios y
pruebas); la reestructuración de sus datos; Boni Calendar y el móvil sobre ellas; «Separar por» en Boni Calendar, con
maqueta antes (I-09).

**Hecho, paso 1 (2026-11-01): los papeles en el núcleo.**
- **Cada colección tiene `roles`:** qué campo hace de día (`date`) o de inicio (`start`), hora (`time`), hora y día de
  fin (`endTime`, `endDate`), fin (`end`), hecha (`done`), importe (`amount`) y categoría (`category`).
  - Cada papel acepta sus tipos de campo: el día, una fecha; hecha, una casilla; el importe, un número o dinero.
  - Las hijas los heredan: sus campos son copias con los mismos ids.
  - Las interfaces salen de ellos: Calendario con un día o un inicio, Tareas con hecha, Dinero con importe y día
    (`packages/entities/src/roles.ts`).
- **Cómo se cambian:** con la operación `set_roles`, que se deshace como cualquier otra. Rechaza lo que no encaja en
  toda la rama: un campo que no tiene, un tipo que el papel no acepta, un día y un inicio a la vez, o un campo en dos
  papeles. Un papel cuyo campo se archiva deja de valer.
- **Quién los usa ya:**
  - la casilla de las tareas (`taskDoneField`: Inicio, las listas del móvil y «Ya lo hice») mira primero el papel
    `done`: es el único sitio que dice qué columna significa «hecho», y una vista de lista lo sigue (D-168);
  - si una colección guarda eventos además de tareas (`allTasks`, D-140, tarea 386): los guarda si tiene un papel de fin
    (`end`, `endTime` o `endDate`), salvo la hija cuya casilla es suya y cuyo fin es heredado de su madre;
  - lo que se elige de esa casilla (`ticks`, D-173, tarea 421; `ticksOf`): `all`, si todo es algo por hacer, que manda
    sobre la regla anterior, y `look`, cómo se ve lo hecho (`strike`, `dim`, `plain`). Lo guarda la colección, sus hijas
    lo heredan y cada una puede decir otra cosa. Se cambia con la operación `set_ticks`. Sin elegir, todo es como antes;
  - `GET /api/data/types` da los papeles de cada colección;
  - la herramienta `collections` del MCP dice qué sabe hacer cada colección («Calendario», «Tareas», «Dinero») y qué
    papel tiene cada propiedad que el modelo puede ver.
- **Cuando falla** lo que se elige de la casilla (D-173):
  - **Límites**: no se escribe nada; la casilla nueva se llama «Hecha», con un número si ya hay una. El servidor rechaza un
    nombre de más de 80 caracteres y un aspecto que no conoce.
  - **Errores**: sin red o con un «no» del servidor se dice en un aviso, y lo elegido vuelve a ser lo que había.
  - **Conflicto**: cada elección envía solo lo suyo, así que lo que cambia otro dispositivo se queda; de lo mismo, vale lo
    último. «Deshacer» de la página de la colección pone lo que había al elegir.
  - **Vacío**: sin casilla no se enseña lo demás, y las entradas son eventos. Un calendario marcado por una lista de
    estados (de antes de los papeles) no enseña esta parte y sigue igual.
  - **Móvil**: en Boni Calendar está entero en las propiedades del calendario; Boni no tiene en el móvil la página de una
    colección.
- **El paso 2, la reestructuración, preparado:** `cli.ts roles <cuenta>` deduce los papeles de la definición de cada
  calendario y de los movimientos del dinero. Sin `--apply` solo los lista. Con `--apply` los pone en una sola
  ejecución, y `--undo <run>` la deshace entera.
- **Quedó para después:** que las gráficas v1 del dinero y la conciliación lean los papeles en vez de su código (paso 3c,
  hecho el 2026-12-31, abajo), y «Separar por» y la página de una colección con sus papeles (paso 4).

**Hecho, paso 2 (2026-11-02):** el dueño pasó `roles <usuario> --apply` en su cuenta: Agenda tiene día, hora, hora de fin y
día de fin de su calendario; Movimiento, importe, día y categoría del código del dinero.

**Hecho, paso 3a (2026-11-02): Boni Calendar lee los papeles.** El día, las horas, el fin y la casilla de cada
calendario salen de los papeles de su colección (`withRoles` en `apps/server/src/calendarStore.ts`): la definición
del calendario (`calendar/defs`) se queda con lo suyo, el título, el lugar, el color, los avisos y por qué campo se
separa la rama. Una colección sin papeles sigue leyéndose por su definición, papel a papel, mientras no los tenga. El
campo de un papel se lee por la columna que se llama como él o, si la definición no la tiene, por el nombre del campo
(así llevan las filas lo que no está en la definición). La casilla es el papel `hecha` de la colección donde se hacen
las tareas (`make.task` en un calendario sobre una rama), y `cli.ts roles` la pone ahí. Un calendario sigue siendo una
colección con definición: una colección fechable sin definición no sale sola todavía (lo decide el paso 4, con la
página de la colección), porque Movimiento también es fechable y no es para el calendario. La app de Boni Calendar no
escribe el mapeo en el servidor (solo lo lee), así que no hay escritura que redirigir.

**Hecho, paso 3b (2026-11-02): los bloques de una página leen los papeles.** En el catálogo de bloques
(`packages/views/src/catalogue.ts`, `blockData.ts`), los papeles de la colección van primero (D-20): el día que
coloca las filas es su papel `día` (o `inicio`), heredado de su madre si lo tiene ella, salvo que el bloque nombre
otra fecha en «Fecha que cuenta»; un bloque nuevo sobre una colección con `importe` suma ese campo en vez de contar
filas, y una lista de barras va por su `categoría`; las listas del panel («De», «Agrupar», «Fecha que cuenta») ponen
esos campos primero. Así una colección con importe, fecha y categoría (los gastos de un viaje) entra en las gráficas
de una página sin código nuevo. Las gráficas v1 del dinero (`moneyProfile`, con su idea de gasto por el tipo de
categoría, deudas y personas) y la conciliación siguieron nombrando los movimientos hasta el paso 3c.

**Hecho, paso 4 (2026-11-02): «Calendarios» y «+ Añadir calendario» (D-23).** el dueño decidió que todo lo fechable es
candidato a calendario y que cuáles se ven lo elige él desde Boni Calendar. El servidor ofrece las colecciones con
día que aún no son calendario (`GET /api/collections/candidates`: no archivadas, con papel `fecha` o `inicio`, fuera
las que ya enseña un calendario o la rama de uno separado por campo) y añade una como calendario
(`POST /api/collections/add`: una definición con su título y su día, el primer color libre de la paleta, bajo la
cuenta de los demás; sus papeles ponen las horas, el fin y la casilla al leerla, `withRoles`), o quita un calendario
(`POST /api/collections/remove`: solo la vista; los registros se quedan). En Boni Calendar, la barra lateral agrupa
los calendarios de Boni en una sección «Calendarios» (antes, la cuenta de cada definición: «Agenda») con el botón
«+ Añadir calendario», que abre el menú de candidatas (nombre y número de registros), y las propiedades de un
calendario tienen «Quitar calendario».

**Hecho, paso 5 (2026-11-02): «Separar por» (D-24).** Con maqueta en la conversación y aprobado por el dueño tal cual:
una sola definición por colección con el campo que la separa (`split: { field }` en `calendar/defs`), que el
servidor expande al leerla (`calendarDefs`; las guardadas, `storedCalendarDefs`) en un calendario por valor (cada
opción de la lista, o cada registro al que apunta la relación: un valor nuevo trae su calendario), más «Sin …»
mientras haya registros sin valor; cada uno con el color guardado para su valor (`colors` en la definición) o el
de la paleta por su orden, y el id `<definición>--<valor>`. Un registro nuevo en uno de ellos nace con ese valor
(el servidor lo escribe, como en los calendarios elegidos por campo). En Boni Calendar, «Separar por» en las
propiedades de un calendario (Ninguno, o las listas y relaciones simples de la colección); la barra lateral enseña
la definición separada como grupo plegable («Agenda · por área») con sus calendarios dentro: la fila del grupo
hace de carpeta, con su propio engranaje (las propiedades de la definición) y su ojo (todos a la vez), y cada
calendario de dentro tiene las suyas (su color, su propio «Separar por» y el paso a «Ajustes de Agenda»; decidido el
2026-11-02, tras probarlo: el engranaje de uno abría las de todos, y los de dentro también se separan, en tantos
subcalendarios como se quiera). Un valor separado otra vez (`by` en la definición, por la clave del valor) es un
nodo más: debajo, un calendario por cada valor del segundo campo que haya entre sus registros (no todos los
valores: un proyecto de otra área no es un calendario aquí), «Sin …» si alguno no lo tiene, el id
`<definición>--<valor>--<valor>` y el color por la ruta de valores; cada calendario lleva `path` (los nodos de
encima, la definición primero) y un campo ya usado arriba no se ofrece abajo. Las de la definición: nombre, «Separar por» y los calendarios por valor con su color, que
ahora el servidor guarda también para un calendario entero (`POST /api/collections/split`, `/color`). «Quitar
calendario» en uno se lleva la definición entera. Los calendarios del dueño elegidos a mano (Docencia, Gestiones,
Planes: una definición cada uno con `where`) se juntan con `cli.ts split-check <usuario>` (ensayo) y `split <usuario>
--apply` (`--undo` los devuelve), conservando colores; los ojos de la barra se guardan por id de calendario, así
que tras juntarlos salen todos visibles. «Colorear por» se hizo el 2026-11-03 y el dueño lo quitó ese mismo día: un
calendario se separa por un campo y cada calendario toma su color de la matriz; no hay otra forma de colorear.

**Hecho, la página de una colección con sus papeles (2026-11-13, tarea 4; D-64).** Extiende los papeles del paso 1
(`set_roles`, `rolesOf`) y la píldora de la IA de la página de una colección: al lado salen las etiquetas de lo que
sabe hacer, **Calendario**, **Tareas** y **Dinero**, llena la que tiene y tenue la que podría tener (tiene un campo
de fecha, una casilla, o un número y una fecha). Cada una abre sus papeles, uno por fila con su campo a la derecha
(Día, Hora, Hora de fin, Día de fin o Fin; Hecha; Importe y Categoría, y Día si aún no lo tiene), y cada fila abre los
campos que lo pueden hacer (los del tipo que el papel acepta, sin los que ya hacen otro; «Ninguno» en los que no son
obligatorios). «Quitar» deja la colección sin esa interfaz, y si eso la esconde de Boni Calendar lo dice debajo en una
línea antes de hacerlo. Un papel que da su madre sale con su nombre y no se cambia aquí. Todo es una sola acción,
`schema.set_roles` (la página, `PUT /api/data/types/:type/roles`, y la herramienta `set_roles` del MCP), con su
«Deshacer» en el aviso.
- **Por papeles y nada más (D-64):** hasta ahora una colección sin papeles se leía por la definición de su
  calendario, así que quitar el día no habría quitado nada. En cuanto la cuenta tiene un papel (o el dueño da o quita uno,
  que lo deja escrito en `calendar/byRoles`), un calendario sin día no sale y una rama sin `hecha` no tiene tareas; la
  definición se queda con su id y su color, y devolver el día lo trae igual. El primer papel de una cuenta que aún iba
  por definiciones convierte antes en papeles lo que dicen las de sus calendarios (`rolesToSet`, lo mismo que
  `cli.ts roles --apply`), así que no se esconde ninguno. La cuenta del dueño ya va por papeles (paso 2), así que para él
  solo cambia que ahora los puede tocar.
- **Lo que se dice antes:** quitar Calendario o Tareas de una colección que sale en Boni Calendar lo dice debajo de
  «Quitar»; elegir otro campo para uno de sus papeles, en la lista de campos («Cambia cómo salen sus registros en Boni
  Calendar.»). Quitar Dinero no esconde nada y no dice nada.
- **Deshacer:** el aviso vuelve a poner los papeles que la colección tenía suyos. El `undo` de la ejecución (el del
  MCP) deshace también los papeles sacados de las definiciones y `calendar/byRoles`; el del aviso los deja, y eso no
  cambia lo que se ve.

**Hecho, paso 3c (2026-12-31, tarea 417; D-169): el dinero va en la colección que diga «Dinero».** El formulario de un
gasto, las gráficas de dinero, el banco y cerrar un mes ya no buscan una colección por su nombre. Todo lo pregunta
`apps/server/src/money/places.ts`:
- **Los movimientos** son la colección con papel de día (`date`) e importe (`amount`), se llame como se llame. Si hay
  varias, la primera que se hizo, y desde que se apunta algo, esa, hasta que el dueño elija otra en Ajustes → Bancos
  («Dónde va tu dinero»). Las del primer Boni, reconocidas por sus columnas, van antes que cualquier otra. «Banco» y la
  colección de las deudas nunca lo son.
- **Cada columna, por su papel;** las que no tienen papel (cuenta, comercio, personas), por su nombre, y solo si es de un
  tipo que lo acepta. Una suya que se llama igual y es otra cosa ni se lee ni se escribe.
- **Lo que cuelga de ella** se encuentra por cómo está unido: las categorías, donde apunta su papel `category` (o las
  opciones, si es una lista); las deudas, la que apunta a los movimientos y dice importe y dirección; las reglas, la que
  apunta a esas categorías.
- **El formulario pide lo que la colección puede guardar:** sin columna para la cuenta, el comercio o las personas, no
  sale. Apuntar un gasto no le añade columnas. Las cuentas son las opciones de esa columna o, si es de texto, las que ya
  se han escrito.
- **Gasto o ingreso:** lo dice la categoría si las categorías dicen de qué tipo son; si no, el signo.
- **El banco** sí necesita columnas propias (cuenta, conciliación, referencia y texto, y la moneda si no es el euro): las
  crea con un nombre legible la primera vez que apunta algo, y deshacer lo apuntado no las quita.
- **Cerrar un mes** solo pide lo que esa colección puede decir: sin categoría no pregunta por ella, y sin una colección de
  deudas no pregunta por lo compartido.
- **Elegir otra** vale desde ese momento: lo ya apuntado se queda en la suya y el banco no lo vuelve a apuntar. No tiene
  «Deshacer»: volver a elegir la de antes la deja como estaba.
- **Fuera:** una colección cuyo día es un instante (`start`) no entra. Las deudas y las reglas solo se reconocen con las
  columnas del primer Boni (`movement`, `amount` y `direction`; el texto, el comercio y la categoría): nadie las crea aún
  desde la app. Traer extractos por archivo (`finanzas_import`) sigue pensado para Revolut e ING.

**Cuando falla (3c).**
- **Límites:** ninguno nuevo. De las cuentas ya escritas, el formulario ofrece las veinte más usadas, y admite otra.
- **Errores:** un valor para una columna que ya no está se rechaza diciéndolo («Ese campo ya no está en el formulario»), y
  lo escrito se queda. Si elegir otra colección falla o no hay red, se dice y sigue la de antes.
- **Conflicto:** si a la elegida se le quita «Dinero» o va a la papelera en otro sitio, no se puede elegir y la pantalla
  enseña lo que queda; si era la que se usaba, pasa a la siguiente.
- **Vacío:** sin ninguna colección con «Dinero» no hay formulario, y Ajustes → Bancos dice cómo tener una. Con una sola no
  hay nada que elegir y la fila no sale.
- **Móvil:** la misma fila, en una columna.

**Hecho, paso 3d (2026-12-31, tarea 417; D-177): el formulario rápido es de cualquier colección.** «Apuntar gasto» estaba en
el «+» de todas las cuentas, tuvieran o no dónde apuntarlo. Ahora es una opción de cada colección
(`apps/server/src/quickForm.ts`):
- **Dónde se pone:** en la página de la colección, la píldora «Formulario rápido», junto a sus papeles: «Mostrar en el
  «+»», cómo se llama allí y qué columnas pregunta. En el móvil, «Poner en el «+»» en «…» de la colección. Un asistente lo
  hace con `quick_form`, con su Deshacer.
- **Por defecto, apagado.** Una cuenta nueva no tiene ninguno. Los movimientos del primer Boni ya lo tenían y siguen
  con él, sin migrar nada, hasta que se apague; si el dinero pasa a otra colección, su botón va con él.
- **Dónde sale el encendido:** en «Apuntar» del «+», en el icono de la bandeja del escritorio (un submenú si hay
  varios) y en los atajos. Apagarlo solo lo quita de ahí: un atajo o un botón de una página hechos con él siguen
  abriendo su formulario.
- **El botón de una página** elige entre los formularios de todas las colecciones, primero los del «+». Uno que nadie ha
  elegido lo dice al pulsarlo; uno que ya no se ofrece se queda como estaba, nunca se cambia por otro.
- **Qué pregunta:** sus columnas, el título primero y luego en su orden, cada una con el control de su tipo. Mientras no
  se elija, las que sus filas no esconden; una columna nueva entra sola. Los archivos y las listas de días no se
  preguntan. El día es hoy solo en la columna que hace de día; en otra, ninguno. Una app de antes pone hoy en todo día
  del que no se dice nada, así que a ella esas columnas le llegan como un texto.
- **Lo que se guarda** es una fila de la colección. Una casilla sin marcar no dice nada (D-140) y no se envía.
- **La del dinero** sigue preguntando lo que el dinero necesita (D-144, D-169), también desde un atajo hecho antes de que
  lo guardara: ahí solo se elige el nombre.
- **Desde un aparato que no es solo suyo** se apunta un gasto, como hasta ahora, y en ninguna otra colección.
- **Fuera:** «Banco» y el correo, que los llena Boni. Que el dueño componga un formulario que no salga de una colección.

**Cuando falla (3d).**
- **Límites:** un nombre de 60 letras como mucho; el campo no admite más y el servidor lo rechaza. Una lista de más de ocho
  opciones se busca en vez de enseñarse entera.
- **Errores:** si encenderlo o cambiarlo falla o no hay red, se dice y vuelve a como estaba. Lo que no encaja se dice en su
  campo y lo escrito se queda. Sin conexión, lo apuntado espera y se guarda con el día en que se apuntó.
- **Conflicto:** si la columna ya no está cuando llega lo que esperaba, se rechaza diciéndolo, nunca se guarda sin ella en
  silencio; si es la colección la que ya no está, también. Con «Corregir» se abre con lo que queda, o dice que ya no hay
  dónde. Dos cambios seguidos de sus casillas van uno detrás de otro; si dos aparatos eligen columnas a la vez, queda lo
  que eligió el último.
- **Vacío:** sin ninguno encendido, «Apuntar» dice cómo poner uno y «Nuevo atajo» no sale. Un formulario pregunta al menos
  una columna.
- **Móvil:** el formulario ocupa la pantalla con sus botones abajo; el nombre y las columnas se eligen en el ordenador.

**Hecho, paso 3e (2026-12-31, tarea 417; D-178): una gráfica guardada es de cualquier colección.** Las de Inicio, las que se
ponen en varias páginas y las de los widgets solo contaban movimientos, y una cuenta nueva nacía con tres del dinero. Ahora:
- **«Nueva gráfica» pregunta primero la colección** y ofrece lo que sus columnas permiten: se agrupa y se separa por opciones,
  listas, casillas, relaciones, textos o su día; se mide cuántas filas hay, o la suma o la media de una columna de número,
  importe o duración; se filtra por cualquiera de ellas (`core/anyChart.ts` en la app, `collectionChart.ts` en el motor).
- **El día** es el de la colección; si tiene varias columnas de día, se elige cuál cuenta. Sin ninguna no hay periodo ni
  comparación: cuenta todo.
- **«Gastos e ingresos»** está en la misma lista mientras haya una colección del dinero (D-169). Es la gráfica de siempre, que
  sabe qué es un gasto, un traspaso o un reembolso. Las que ya había siguen iguales, sin migrar nada.
- **Una cuenta nueva empieza sin gráficas.**
- **Cuenta con el motor de los bloques de una página**, así que las dos dan el mismo número, y con las hijas de la colección.
  Tocar un punto abre las filas que cuenta. Que un número suba no es bueno ni malo: solo el dinero lleva verde o rojo.
- **Dónde se guardan:** en el almacén del dueño (el ajuste `ui/charts`), no en `system.db` (D-02). El orden es uno solo
  para todas.
- **Al cambiar lo que cuenta,** la gráfica abierta y los widgets se actualizan solos (A-63).
- **Los modelos** leen de ella lo que podrían leer de su colección (A-22).
- **Desde un aparato que no es solo suyo** se ven las del dinero, como hasta ahora, y ninguna de otra colección.
- **Una app de antes** las dibuja; si cambia su título o su color, la gráfica sigue siendo de su colección.
- **Fuera:** una gráfica que junte dos colecciones, y los registros de Boni.

**Cuando falla (3e).**
- **Límites:** los del editor (título de 80 letras, 60 meses, 731 días). Solo se guarda cuando se ha elegido colección.
- **Errores:** si la colección, una columna o la única opción por la que filtra ya no están, la tarjeta lo dice y no enseña los
  últimos números. En el editor, lo que falta pone «Ya no está» y se elige otra cosa; también se puede renombrar, quitar de
  Inicio o borrar tal como está. Si vuelve la columna, vuelve la gráfica: nada de lo que nombraba se cambia solo, tampoco su
  día. Si le falta su día y queda otro, se elige en «Fecha que cuenta»; si no queda ninguno, el editor pide «Todo».
- **Sin conexión:** los últimos números, diciendo de cuándo son, como las demás.
- **Conflicto:** dos aparatos que cambian la misma gráfica: queda el último, como hasta ahora.
- **Vacío:** «Todavía no tienes ninguna gráfica»; una sin filas en su periodo lo dice.
- **Móvil:** el mismo editor en una hoja, con la gráfica encima.

**Hecho, paso 3f (2026-12-31, tarea 427; D-181): tablas de ejemplo para empezar.** Una cuenta nueva solo traía las páginas de
Boni, sin nada que dijera por dónde empezar. Ahora se le ofrecen tres:

| Tabla | Columnas | Con qué viene |
|---|---|---|
| Tareas | Tarea, Hecha, Para el, Prioridad | los papeles «hecha» y «día»; una vista «Lista» con su casilla y otra «Tabla» |
| Gastos | Concepto, Importe, Fecha, Categoría | los papeles del dinero; una tabla, lo último primero |
| Libros | Título, Autor, Estado, Terminado el | ningún papel; una tabla y un tablero por estado |

- **Ninguna se crea sola.** Se añaden con un toque, llegan vacías y con su formulario en el «+» (3d).
- **Una vez añadida es una colección cualquiera:** se renombra, se le cambian las columnas o los papeles y se borra. No guarda de
  dónde salió, y ningún otro código la conoce (D-14). Todo lo que trae se puede poner a mano en otra; la excepción es el tipo
  de «Importe», una columna de dinero, que hoy a mano solo se hace como número.
- **Dónde se ofrecen:** mientras no hay ninguna tabla suya, en Inicio y en «Páginas» del móvil, y en la barra lateral y «Mis
  datos» del ordenador. Después, siempre, en «Crear» del móvil y tras el botón «Añadir una tabla de ejemplo» de «Mis datos».
- **Qué trae cada una** está en un solo sitio, en los dos idiomas (`sampleTables.ts`), y lo da el servidor
  (`GET /api/data/samples`). Se añade con la misma ruta que crea una colección, entera o nada.
- **Gastos es la del dinero** solo si la cuenta no tenía otra: nunca quita el sitio a la que ya usa (D-169). Con otra, es una
  tabla más: su formulario es el de cualquier colección y guarda el importe como se escribe, con su signo.
- **Fuera:** filas de ejemplo dentro, una tabla de eventos y que cada persona guarde las suyas como plantilla.

**Cuando falla (3f).**
- **Límites:** no se escribe nada al añadirla, así que no hay ninguno propio; una cuenta puede tener las colecciones que quiera.
- **Errores:** si ya hay una que se llama igual, lo pone y no se puede tocar; no se crea una segunda. Si el servidor la rechaza, se
  dice y se puede volver a tocar. Si la respuesta se pierde, las listas se leen otra vez: si se creó, se ve. «Deshacer» la lleva a
  la papelera, y si ya tiene algo dentro no la borra y lo dice.
- **Sin conexión:** añadir una lo dice y no la crea.
- **Conflicto:** dos aparatos que añaden la misma a la vez: el segundo recibe que ese nombre ya está.
- **Vacío:** un servidor de antes no las tiene, y en su sitio lo dice y pide actualizarlo.
- **Móvil:** la misma lista, en filas para el dedo.

## 7. Orden

Cada paso es un PR con sus pruebas, y se despliega al cerrarse:

1. Forma de trabajar: `AGENTS.md` corto, `make map`, el `guide` calculado del MCP y la descripción de cada colección
   (`docs/contexto.md`).
2. Fuera el vault: espejo, importación, la lectura del vault en el servidor, Boni Calendar sin servidor, `legacy/`.
3. Clases en el núcleo: madre de cada colección, raíz con los campos nativos, campos heredados, consultas que incluyen a
   las hijas, mover sin perder, privacidad heredada y la API del árbol. **Hecho (2026-10-28):** `TypeDef.parent`, los
   campos heredados como copias marcadas `from` que las operaciones mantienen al día, `set_parent` (lo que la nueva madre
   no da queda archivado y se deshace exacto), `store.retype` (mover un registro conservando su id) y las listas de una
   rama (`deep`); el nivel de la IA se hereda y las reglas de una madre alcanzan a sus hijas; la API de datos y el MCP
   dan la madre de cada colección y las filas de las hijas; Boni Calendar mueve un evento sin crear otro. La raíz es
   implícita: sus campos nativos son los de toda entidad (título, nota, creado, editado; quién, en la auditoría).
4. Un solo árbol en la interfaz, en lugar de «Colecciones» y «Todas las páginas». **Hecho (2026-10-28):** la barra
   lateral tiene arriba Buscar, Conversación y «Todas las páginas» (el árbol entero para gestionarlo: buscar, filtrar
   por lo que ve la IA, el ojo, crear, mover y eliminar), y debajo «Recientes» y «Páginas» (para abrir, añadir y
   eliminar, con el ojo), plegables. Las páginas de antes siguen arriba de «Páginas» hasta el paso 5.
5. Migrar los datos de cada cuenta a su árbol (ensayo antes y una sola ejecución que se deshace entera). **Hecho el
   código (2026-10-28):** `cli.ts reshape <cuenta> --plan-note <id>` lee el plan de una nota de la cuenta (datos, con sus
   nombres: nada del dominio en el código) y crea colecciones, mueve registros conservando su id (lo que el destino no
   tiene viaja archivado), pone colecciones dentro de otras, apunta los calendarios a una rama separada por un campo
   (`where`, `make`) y archiva lo que queda vacío; el ensayo trabaja sobre una copia y solo da cuentas, y lo aplicado es
   una transacción que `--undo` deshace entera. Una hija con título propio lo conserva (no hereda el de su madre).
   **Retirado (2026-12-30, tarea 349):** acabada la mudanza, `cli.ts reshape` y `cli.ts embeds` ya no existen; los
   datos se quedan como están, y aquellas ejecuciones ya no se deshacen desde `cli.ts`.
6. Sin rutas: fuera `f_vault_path`. **Hecho (2026-10-29):** un registro se conoce por su id en Boni Calendar (sus
   filas), en los enlaces `boni://note?id=`, en el MCP (ni lee ni enseña rutas) y en el dinero: la conciliación, las
   gráficas y «Apuntar gasto» trabajan con ids, y las personas de un movimiento, lo que salda y la madre de un proyecto
   son relaciones (una relación con una madre acepta toda su rama, D-18). Lo que dejó el vault lo limpió la
   reestructuración (la del paso 5, ya retirada), en la misma ejecución: los enlaces por nombre de fichero pasaron a
   relaciones, un registro sin título tomó el encabezado de su texto o el nombre de su fichero, una rama se repartió por
   el prefijo de su ruta (la wiki en colecciones), los campos de Obsidian se archivaron, las incrustaciones `![[…]]`
   salieron del texto y, al final, se archivó la ruta. Desde ahí nada la lee (`paths.test.ts`).
7. Interfaces.
