# Datos: cómo guarda Boni lo que sabe

**Propuesta del 2026-12-01, con las decisiones tomadas ese mismo día (§9). Construidas las fases D1 (ficheros), D2
(historial), D3 (varios escritores) y D4 (actores y permisos); D5 a D7 están pendientes** (§6), y ninguna empieza sin su tarea en la cola. Sale de la tarea 177 (el análisis) y de sus dos
medidas: la 176 (qué pesa el almacén real) y la 178 (dónde guardar observaciones; `docs/rendimiento.md`, «Dónde
guardar las observaciones»).

Extiende `docs/nucleo.md` §5 («Almacén») y §7.7 («Registro y deshacer»), `docs/clases.md` §6 («Interfaces») y lo que
ven los modelos (`ai_access`, `zones`, `ai_rules`). No cambia el motor del agente ni el de políticas (`docs/nucleo.md`
§7): el modelo sigue sin ser de fiar y toda escritura la sigue decidiendo el código (A-01).

Los puntos van numerados (DT-nn) con su fase y su estado, y `make check` los compara con las pruebas (T-10,
`make rules`).

## 0. Resumen

- Boni va a guardar **cuatro clases de datos** con necesidades distintas: registros (se editan), observaciones (solo
  se añaden, millones al año), ficheros y audio (pesan, no cambian) y derivados (se pueden borrar y rehacer). Hoy las
  cuatro van en un solo fichero SQLite, y por eso pesa 787 MB con 14 MB de registros.
- **Un espacio es una carpeta**: los registros en SQLite, las observaciones por meses (el abierto en SQLite, los
  cerrados en Parquet), los ficheros en disco por su huella, lo derivado aparte. El almacén de hoy es el espacio
  personal; un equipo es un espacio con miembros.
- **El historial pasa a ser hechos por campo** (registro, campo, valor, cuándo, quién, ejecución), con el texto como
  diferencias. De ahí salen, sin mecanismos nuevos: la procedencia por campo, Deshacer por ejecución, por actor y por
  campo, la mezcla de lo que editan a la vez una persona y un agente, y «los cambios desde N», que es lo que piden
  las apps, el buscador, los disparadores y la copia.
- **Personas, asistentes, automatizaciones y conexiones son actores** de una misma tabla, con un solo sistema de
  permisos; lo que hoy ven los modelos es su primera parte.
- **Las interfaces** («Fechable» y dos nuevas) las declaran igual las colecciones y las series de observaciones: una
  vista de un día enseña juntas las dos cosas.
- **El motor: SQLite por espacio** (decidido el 2026-12-01, §9), después de pesarlo otra vez contra Postgres en
  igualdad de condiciones (§4.9). Lo reabriría que Boni pasara a ser un servicio alojado para muchos equipos.
- **La memoria no es la restricción** (§5): el tope del servidor es de 2 GiB desde el 2026-12-01; el documento
  recomienda un cuarto de la máquina cuando llegue D5.
- Siete fases, cada una se puede publicar sola. Las dos primeras ya tienen números: los ficheros fuera de la base de
  datos (787 → unos 375 MB) y el historial como hechos (→ unos 120–150 MB, estimado).

## 1. Lo que se pidió (2026-11-30)

No edita solo una persona: también agentes, automatizaciones y conexiones. Boni debería llegar a recoger todo lo
posible sobre él (conversaciones de varias fuentes, ubicaciones, estado de dispositivos, incluso audio). Más adelante,
equipos: colaborar, compartir colecciones. Qué fue de las colecciones con interfaces («Fechable»). Un análisis no
condicionado por lo que hay. Tras las medidas: «Diseñarlo», usando más recursos del servidor si se puede.

## 2. Lo que hay hoy (T-05)

- **Un fichero SQLite por cuenta** (`users/<cuenta>.db`) y `system.db` para cuentas, dispositivos, sesiones y claves
  (D-02). `node:sqlite` síncrono, WAL, un escritor por cuenta, el volcado del WAL en un hilo aparte. No se fija
  `cache_size` ni `mmap_size`.
- **Registros**: una tabla `entities` para todas las colecciones (valores en JSON, el texto en `body`), `types`,
  `links`. 14 MB.
- **Historial**: `ops` (cuándo, actor, dispositivo, ejecución, antes y después). Un cambio guarda solo los campos
  escritos, pero el texto entero dos veces aunque cambie una letra, y campos que se escriben sin cambiar (4,2
  escritos por edición, 0,8 cambian). 250 MB; una nota de 13 KB deja 168 KB por edición. Deshacer: una operación o
  una ejecución entera (`undo`, `undoRun`), nunca por actor ni por campo.
- **Procedencia por campo**: `field_prov` (registro, campo, etiqueta, operación). 35 MB, dos veces y media los
  registros.
- **Ficheros**: dentro de SQLite (`files`, y `file_parts` en trozos de 1 MiB), ya con su huella sha256 como clave.
  413 MB en 867 ficheros. `docs/nucleo.md` §5.1 dice que van en disco (`users/<id>/files/<sha256>`): está atrasado, y
  la fase D1 lo hace verdad. La exportación ya los escribe así.
- **Actores**: `user`, `agent`, `import`, `connector`, `system`, como un texto en cada operación.
- **Permisos**: solo lo que ven los modelos: un nivel por colección (`ai_access`), zonas (`zones`) y reglas con filtro
  (`ai_rules`). Aparte, cada automatización declara sus conexiones con colecciones (`docs/automatizaciones.md` §5.5)
  y cada extensión lo que lee y escribe. Entre personas no hay nada: ni diseño ni código.
- **Interfaces**: diseñadas en `docs/clases.md` §6 y hechas como «roles» (`packages/entities/src/roles.ts`: con fecha,
  se marca hecha, dinero). Es la respuesta a «qué fue de Fechable»: existe, la colección dice sus papeles (en la app,
  las etiquetas Calendario, Tareas y Dinero) y el servidor lee por papel y no por nombre de colección (`rolesOf`).
  Lo que falta es lo que añade este diseño: que también las declare lo que no es una colección.
- **Apps**: leen y escriben en el servidor; guardan la última respuesta y una cola de capturas (`queue.json`). No hay
  copia local ni protocolo de sincronía.
- **Copias**: `VACUUM INTO` diario del almacén entero, 14 copias por defecto: cada una repite los 413 MB de ficheros.
- **No hay**: observaciones de mucho volumen, vectores, ni manera de rehacer el índice de búsqueda desde los
  registros.

## 3. Lo que se toma de fuera, y sus trampas

Ideas, no código. Las referencias vienen del informe de búsqueda del 30-11 (tarea 177), de lo que buscó la medida
178 (`docs/rendimiento.md`) y de lo que añade este documento; **ninguna se releyó al escribirlo**. La sesión que abra
cada fase relee las de su fila y lo dice en su PR (`AGENTS.md`, punto 9).

| Pieza | De dónde | Qué se toma | Trampas |
|---|---|---|---|
| Hechos por campo | Datomic y XTDB (entidad, atributo, valor, transacción); el registro de sucesos | El historial como lista de hechos con su transacción | Rehacer el presente recorriendo hechos es lento: el estado actual se queda en su tabla. Los hechos viejos tienen que sobrevivir a los cambios de esquema |
| Texto como diferencias | Git (cadenas de deltas con tope), Myers | Guardar lo quitado y lo puesto | Una cadena larga es lenta y un eslabón roto la pierde: texto entero cada tanto y huella del resultado. Las posiciones en JavaScript son UTF-16: no partir un emoji |
| Mezcla con el servidor como autoridad | Figma (gana el último por propiedad), Linear y Replicache (el cliente rehace lo suyo sobre lo que dice el servidor), CouchDB (`_changes?since=N`) | Mezcla por campo, orden del servidor, «desde N» | El orden nunca sale del reloj de un dispositivo. La lista «desde N» hay que filtrarla por permisos, y perder un permiso tiene que llegar a la copia local |
| CRDT (Automerge, Yjs) | — | No se toma | Están hechos para cuando no hay servidor. Aquí siempre lo hay, y es él quien decide permisos y políticas en cada escritura; un CRDT las decide tarde o no las decide |
| Ficheros por su huella | Git, restic, el artículo de SQLite sobre blobs dentro y fuera | La huella como nombre; fuera de la base a partir de unos 100 KB | Escribir en un temporal, sincronizar y renombrar. Que base y ficheros no se desacompasen en la copia. Borrar con plazo, no al momento |
| Observaciones | Parquet por mes con DuckDB (medida 178); Home Assistant (lo crudo se purga, las estadísticas quedan); la cronología de Google (puntos → estancias y trayectos); HealthKit (muestras con tipo, instante y origen) | Meses cerrados inmutables, niveles de retención, segmentos derivados | Lo que llega tarde a un mes cerrado. Borrar en ficheros inmutables. El límite de memoria de DuckDB no cubre todo lo que reserva. Su binario para la imagen del servidor (Alpine, musl): sin comprobar |
| Espacios | Una base por inquilino (Durable Objects, Turso), los espacios de Notion y Anytype | Un espacio = una carpeta | Consultas entre bases, y una migración por cada fichero |
| Permisos | Los niveles de Notion; Zanzibar (relaciones) como lo que no hace falta | Una escalera de niveles por actor y ámbito | Lo derivado (búsqueda, resúmenes, sumas) enseña lo que el permiso tapa si no hereda el permiso |

## 4. El modelo

### 4.1 Cuatro clases de datos

| Clase | Ejemplos | Qué necesita | Dónde |
|---|---|---|---|
| **Registros** | notas, tareas, movimientos, personas | editarse, Deshacer, saber quién, relaciones, permisos por campo | SQLite del espacio |
| **Observaciones** | ubicación, estado de un dispositivo, mensajes de otra fuente, transcripciones | añadirse muy deprisa, leerse por tiempo, caducar por niveles | por meses: el abierto en SQLite, los cerrados en Parquet |
| **Ficheros y audio** | adjuntos, fotos, grabaciones | no cambiar nunca, servirse por tramos, copiarse una sola vez | disco, por su huella |
| **Derivados** | índice de búsqueda, vectores, resúmenes, estancias | poder borrarse y rehacerse | un fichero aparte, fuera de la copia |

La frontera entre registro y observación: una observación no la edita nadie y nada apunta a ella por dentro; cuando
importa (se quiere corregir, enlazar, marcar hecha) **se promueve** a registro (§4.7).

### 4.2 Un espacio es una carpeta

```
users/<cuenta>.db          registros, historial, permisos (lo de hoy)
users/<cuenta>/files/ab/<sha256>
users/<cuenta>/obs/abierto.db, obs/<serie>/2026-11.parquet
users/<cuenta>/derivado.db
spaces/<id>.db, spaces/<id>/…    un espacio compartido, igual por dentro (fase D6)
```

La base de hoy no se mueve: la carpeta nace a su lado. Copiar, exportar o borrar un espacio es copiar, exportar o
borrar su base y su carpeta.

- **DT-30** (D6, pendiente) · Un espacio es una base y una carpeta. Una colección vive en un solo espacio, y
  compartirla es moverla a un espacio compartido: con ensayo antes, en una sola ejecución que se deshace entera
  (D-16).
- **DT-31** (D6, pendiente) · Un espacio compartido tiene miembros (cuentas del mismo servidor), cada uno con su nivel
  (§4.5). El asistente o la automatización de un miembro actúa ahí con el menor de los dos niveles: el suyo y el de su
  dueño.
- **DT-32** (D6, pendiente) · Un enlace se guarda en el espacio de su origen. Del espacio personal a uno compartido,
  sí (una nota mía sobre un proyecto del equipo: solo la veo yo); de uno compartido al personal, nunca: enseñaría a
  los demás que el registro existe.
- **DT-33** (D6, pendiente) · Una serie marcada «de otras personas» (mensajes ajenos, audio con otras voces) y lo que
  se derive de ella no salen del espacio personal (decisión 7).

### 4.3 Registros: el historial como hechos

El estado actual se queda como está, entero, en `entities`. Cambia cómo se guarda lo que pasó:

```sql
-- la cabecera de cada escritura: `ops`, la de siempre (nº, cuándo, quién, ejecución, dispositivo, qué fue, qué deshace)
CREATE TABLE changes (seq INTEGER PRIMARY KEY, version INTEGER, label INTEGER, gone INTEGER NOT NULL,
                      digest TEXT, hash TEXT);                         -- lo que la cabecera no decía, y la cadena
CREATE TABLE facts   (record TEXT NOT NULL, field TEXT NOT NULL, change INTEGER NOT NULL, kind INTEGER NOT NULL,
                      label INTEGER, value TEXT,                       -- label: número en `fact_labels`; vacía en su colección
                      PRIMARY KEY (record, field, change)) WITHOUT ROWID;
CREATE TABLE facts_base (record, field, change, label, value);         -- lo de antes que ningún hecho anterior dice
CREATE TABLE prov    (entity, field, change, label);                   -- la última escritura de cada campo
CREATE VIEW  field_prov AS …;                                          -- lo que todo el código lee, sobre `prov`
```

`kind`: valor nuevo; texto entero; empalmes de un texto; solo cambió la etiqueta; lo encontrado al migrar (§6.2). El
valor anterior de un campo es el de su hecho anterior (una búsqueda por la clave).

**Dónde se aparta de lo que se propuso** (tarea 255): la cabecera es `ops`, que ya lo era, y no una tabla nueva: por
ella buscan Deshacer, la actividad, los avisos y las ejecuciones, y rehacerlo todo no ahorraba un byte. Lo que se
vacía son sus valores de antes y de después. El alta, el borrado y la vuelta de un registro se quedan como lo que son,
el `kind` de su cabecera. Los cambios de una colección (sus columnas) y las notas de «Borrar para siempre» siguen
enteros en `ops`: son pocos y pequeños. Las etiquetas de un registro se leen de una vista con el nombre de siempre.

- **DT-08** (D2, hecho) · Cada escritura es una cabecera (número de orden, cuándo, quién, ejecución, dispositivo)
  y un hecho por cada campo que cambia de verdad. Un campo escrito con el valor que ya tenía no deja hecho.
- **DT-09** (D2, hecho) · Un cambio en un texto largo se guarda como empalmes (dónde, lo quitado, lo puesto): se
  puede aplicar hacia delante y hacia atrás sin leer nada más. Cada tantos empalmes, o cuando suman más que el texto,
  se guarda el texto entero. Cada hecho de texto lleva la huella del resultado. Las posiciones cuentan como cuenta
  JavaScript y nunca parten un carácter (un emoji). Largo es desde 256 caracteres, y «tantos» son 24.
- **DT-10** (D2, hecho) · Leer un registro no recorre hechos: el estado actual está entero en `entities`. Rehacer
  cualquier registro desde sus hechos da exactamente lo que hay en `entities`; lo comprueba una prueba y, con los
  datos reales, `diagnose`.
- **DT-11** (D2, hecho) · La etiqueta de procedencia va en el hecho. `field_prov` deja de ser otra copia: es «el
  último hecho de cada campo» (registro, campo, cambio). El cambio de una columna no escribe etiquetas, así que no la
  mueve; escribir en un campo lo que ya tenía sí, aunque no deje un hecho.
- **DT-12** (D2, hecho) · Deshacer escribe hechos nuevos que devuelven el valor anterior; la historia no se
  reescribe. Deshacer una ejecución hace lo mismo que hoy, también con las ejecuciones anteriores a la migración.
- **DT-13** (D2, hecho) · La migración del historial sigue los pasos del §6.2: copia antes, conversión por
  tramos, comprobación registro a registro, las dos formas escritas a la vez durante un plazo y vuelta atrás probada.
- **DT-14** (D2, hecho) · La historia de un registro se lee por su índice, nunca recorriendo la tabla (A-47), y
  se mide con el volumen del dueño antes de publicarse (A-15).

**De dónde sale la forma de los textos.** Es la de los programas que guardan versiones (un texto entero y, detrás, una
cadena de diferencias con tope): Mercurial midió que limitar la cadena a 15 cuesta un 6 % más de sitio y a 10 un 15 %,
a cambio de que leer una versión tenga un coste fijo. La trampa es una cadena sin tope o sin huella: un eslabón malo
estropea en silencio todo lo que viene detrás. Aquí cada eslabón dice la huella de su resultado, y el que no la da no
se lee.

Con los números de la tarea 176, 235 MB serían unos 21 MB, y `field_prov`, de 35 a unos 5 (estimado). Con un almacén
inventado de su tamaño, 238 MB quedan en 17,5 (§6.2, «Medido»).

### 4.4 Varios escritores: mezcla, Deshacer y «los cambios desde N»

Hasta la D3 una escritura que no partía de la última `version` del registro se rechazaba entera. Con hechos, la
pregunta se hace campo a campo. Cómo está hecho, y lo que se decidió al hacerlo, en §6.3.

- **DT-15** (D3, hecho) · Toda escritura dice el número de orden que vio de ese registro. El servidor la mezcla
  por campo: si desde entonces otro cambió campos distintos, entran las dos. El orden es el del servidor, nunca el
  reloj de un dispositivo.
- **DT-16** (D3, hecho) · Si chocan en el mismo campo una persona y un actor que no lo es, se queda lo de la
  persona y lo otro va a la Bandeja como propuesta (decisión 5), llegue quien llegue primero. Entre dos personas el
  almacén guarda la última y la otra queda en la historia; las apps preguntan antes, como hasta ahora (§6.3). En un
  texto, dos empalmes que no se pisan entran los dos.
- **DT-17** (D3, hecho) · Se deshace una ejecución, lo que hizo un actor desde un momento, o un campo. Un campo
  que después cambió otro no se pisa: se dice cuál y se salta. Una ejecución sigue siendo todo o nada (A-40), y un
  campo se deshace con «Recuperar», en el historial de su fila.
- **DT-18** (D3, hecho) · «Los cambios desde N» es una sola lista, el registro de operaciones por su número, filtrada
  por lo que puede leer quien la pide. De ella leen las apps (el aviso de cambios), el calendario y los asistentes
  conectados (`recent_changes` con `since`). El índice de búsqueda no la necesita: se escribe en la misma transacción
  que el registro. Los disparadores («Cuando cambia una colección», AU-113) la leen desde la F18
  (`packages/store/src/changes.ts`), y la copia del dispositivo (DT-34), cuando se construya, en D7.
- **DT-34** (D7, pendiente) · Un dispositivo guarda una copia de las colecciones que se elijan, pide «los cambios
  desde N» y manda sus escrituras pendientes con el número que vio; lo que contesta el servidor manda, y lo pendiente
  se rehace encima. La cola de capturas de hoy es su primera forma. Observaciones y ficheros no van por ahí: se piden
  por tramo de tiempo y por huella.
- **DT-35** (D7, pendiente) · Cuando un actor pierde un permiso, el servidor le dice a su copia que olvide ese
  ámbito, y la lista «desde N» deja de dárselo.

### 4.5 Actores y permisos

- **DT-19** (D4, hecho) · Persona, asistente, automatización, conexión y sistema son filas de una tabla de
  actores, cada una con su nombre y su dueño; cada cambio cita la suya. Los cinco textos de hoy se convierten.
- **DT-20** (D4, en parte) · Un permiso es (actor, ámbito, nivel). El ámbito es un espacio, una colección, un campo,
  una serie o un filtro; los niveles van en orden: nada, sabe que existe, lee, propone, escribe, administra. Lo que
  hoy ven los modelos (`ai_access`, `zones`, `ai_rules`) se traduce a estas filas sin cambiar lo que ve cada uno: una
  prueba compara antes y después, colección por colección. Falta el nivel de cada actor en un campo o en una parte con
  filtro (los modelos ya tienen el suyo por partes), y el de espacios (D6) y series (D5), que aún no existen.
- **DT-21** (D4, hecho) · Lo que declara una automatización o una extensión se recorta por su permiso: vale el
  menor de los dos. El motor de políticas sigue decidiendo cada llamada (A-01); el permiso es el suelo, no lo
  sustituye.
- **DT-22** (D4, hecho) · Lo derivado hereda el permiso más estricto de aquello de lo que sale: ni la búsqueda ni
  un resumen ni una suma enseñan lo que el actor no puede leer.

«Propone» ya existe (la Bandeja); para una persona de un equipo es «comenta». La escalera es la misma para todos.

### 4.6 Observaciones

Una **serie** es un flujo de observaciones de un origen: «ubicación del móvil», «batería del portátil», «mensajes de
tal fuente». Se llama serie y no flujo porque «flujo» ya es otra cosa en Boni.

- **DT-23** (D5, pendiente) · Una serie se define como datos, igual que una colección: sus columnas, su origen (un
  actor), sus interfaces, su etiqueta y su retención. Sus filas solo se añaden; cada una lleva su instante y un
  número, y subir dos veces la misma no la duplica.
- **DT-24** (D5, pendiente) · El mes abierto vive en un SQLite propio del espacio y los cerrados en un Parquet por
  serie y mes, ordenado por instante. Un mes se cierra unos días después de acabar; lo que llegue más tarde va a un
  fichero aparte de ese mes y se junta al compactar.
- **DT-25** (D5, pendiente) · Las preguntas sobre meses cerrados corren en un proceso aparte con su propio tope de
  memoria, que arranca cuando hace falta y se va cuando no; si se cae, el servidor sigue. Lo reciente lo lee el
  servidor de su SQLite.
- **DT-26** (D5, pendiente) · Las observaciones se borran por serie y tramo de tiempo: primero a la papelera (30
  días, se deshace), después se rehace el fichero del mes sin ellas. La retención por niveles la aplica el sistema al
  compactar, y cada vez queda dicho como un cambio (qué serie, qué tramo, qué regla).

Medido (tarea 178, cinco años inventados): Parquet ocupa un tercio (503 MB frente a 1.650), las preguntas de cinco
años tardan 0,1–0,2 s sin parar el servidor (en SQLite, 0,5–2 s parándolo) y lo reciente es diez veces más rápido en
SQLite. Añadir retrasa una lectura 6–16 ms como mucho.

### 4.7 Interfaces: el puente

- **DT-27** (D5, pendiente) · Una serie declara interfaces como una colección (un papel, una columna). A las tres de
  hoy se suman «Lugar» (latitud, longitud, precisión) y «Personas» (quién). Una pregunta por interfaz («todo lo
  fechable entre A y B») devuelve juntos registros y observaciones, solo lo que quien pregunta puede leer.
- **DT-28** (D5, pendiente) · Promover una observación, o un tramo, crea un registro que dice de dónde viene («¿De
  dónde viene?») y se lleva lo que necesita: sigue valiendo cuando lo crudo caduque.
- **DT-29** (D5, pendiente) · Lo derivado vive en su propio fichero, no entra en la copia y nunca es la única copia de
  nada: se borra y se rehace desde registros y observaciones, y una prueba lo hace.

Una vista no enseña 8.640 puntos de un día: enseña lo derivado de ellos (estancias y trayectos), y de ahí se promueve
(«estuve en tal sitio de 17:10 a 18:40» pasa a ser un evento si importa).

### 4.8 Ficheros y audio

- **DT-01** (D1, hecho) · Un fichero se guarda en disco, en la carpeta de su espacio, con su huella sha256 como
  nombre. La base guarda solo su ficha (huella, tipo, tamaño, fecha). Ningún fichero nuevo entra en SQLite.
- **DT-02** (D1, hecho) · Un fichero se escribe en un temporal de la misma carpeta calculando su huella, se
  sincroniza y se renombra; la ficha se guarda después. Nunca hay una ficha sin su fichero, y se lee y se sirve por
  tramos, nunca entero en memoria.
- **DT-03** (D1, hecho) · Borrar un registro no borra su fichero: un barrido quita los ficheros que ninguna ficha
  cita pasados 30 días, y Deshacer dentro del plazo lo devuelve. La misma huella no se comparte entre espacios.
- **DT-04** (D1, hecho) · La copia diaria copia la base y solo los ficheros que la copia anterior no tiene;
  restaurar una copia da el almacén entero. La exportación no cambia.
- **DT-05** (D1, hecho) · La migración de los ficheros sigue los pasos del §6.1: copia antes, sacarlos por tramos
  sin parar el servidor comprobando cada huella, vaciar la base solo cuando todos están comprobados, y vuelta atrás
  probada.
- **DT-06** (D1, hecho) · `diagnose` y «Mis datos» dicen lo que pesan los ficheros, y sus líneas suman el almacén
  entero (hoy dicen 0,0 MB de 413).

El audio no tiene fase aquí: cómo se graba y dónde se transcribe es un diseño propio. Este fija solo su forma: la
grabación es un fichero por su huella, la transcripción es una serie (texto, instante, quién habla) y la retención va
por niveles (lo crudo unos meses; después, transcripción y resumen). Cuenta, no medida: voz a 16–24 kbit/s son 7–11 MB
por hora, 40–60 GB al año si se guardan dieciséis horas al día.

### 4.9 El motor: SQLite por espacio, y no Postgres como centro

**Decidido (2026-12-01): SQLite por espacio.** La elección dependía de para quién va a ser Boni, y se decidió: una persona
y pocos equipos (§9, decisión 1). Postgres como centro no se toma. La comparación se queda aquí, porque dice por qué
y qué lo reabriría.

Con la memoria real de la máquina (§5), lo que más pesaba contra Postgres en el análisis (unos 2 GB de suelo frente a
un tope de 512 MB) ya no vale. En igualdad de condiciones:

| | SQLite por espacio (una carpeta) | Postgres como centro |
|---|---|---|
| Varios escritores | Un escritor por espacio con transacciones cortas: sobra para una persona, sus agentes y un equipo (su historia entera son 24.637 operaciones) | Muchos a la vez sin turnarse; se nota con muchas personas en el mismo espacio |
| Lecturas largas | Paran el servidor si van en su hilo (tareas 173 y 174): las largas van en hilos de solo lectura (DT-36) | Fuera del hilo del servidor por construcción |
| Corrección | Una transacción síncrona no se entrelaza con nada | Cada espera dentro de una transacción es un punto donde entra otra petición: una clase de errores nueva en todo el código que hoy da eso por hecho |
| Permisos | En el código (DT-20 a DT-22); entre espacios aísla el fichero | Los mismos en el código, más reglas por fila como segunda barrera; un filtro mal puesto cruza espacios |
| Observaciones, vectores, lugar, texto | SQLite más Parquet con DuckDB (medido); vectores y cercanía, sin medir | Extensiones maduras (series, vectores, geografía, búsqueda en español) en un solo motor; para sumar años enteros, Parquet con DuckDB sigue siendo más rápido |
| Sincronía (D7) | Hay que construirla (DT-34, DT-35) | Hay motores hechos que parten de Postgres (ElectricSQL, PowerSync, Zero; sin releer, y cada uno con su modelo de permisos) |
| Los datos | Un fichero y una carpeta: se copian, se entregan o se borran enteros; una clave por espacio | Un servicio: se copia con sus herramientas, y entregar unos datos es una exportación |
| Instalar y operar | Un contenedor | Dos, y un servicio que actualizar y vigilar |
| Pruebas | En memoria, sin nada más | Un Postgres por tanda de pruebas (o uno dentro del proceso; sin comprobar) |
| Coste de llegar | D1 y D2, acotados y con números | Reescribir `packages/store` y hacer asíncrono todo lo que lo llama, antes de ganar nada |

**Por qué SQLite por espacio.** Lo que pide el dueño lo da el modelo (hechos, actores, permisos, series, interfaces), que
es el mismo con los dos. Lo que duele hoy (el peso, el hilo parado) se arregla con D1, D2, hilos de lectura y más
memoria, por mucho menos. Y un espacio que es una carpeta da aislamiento, copia y borrado sin construir nada. Lo que
Postgres da y SQLite no (sincronía ya hecha, muchos equipos en un solo servicio) llega en D7 y en un Boni alojado, no
antes.

**Qué lo reabriría:**
- Que Boni pase a ser un servicio que el dueño aloja para muchos equipos (lo contrario de lo que decidió): ahí un
  Postgres se opera mejor que miles de ficheros. Cuanto más tarde, más caro: D2 a D4 se habrán hecho sobre SQLite.
- Que al diseñar D7 un prototipo con uno de esos motores de sincronía ahorre la fase entera: se mide entonces.
- Que haya contención real al escribir (muchas personas a la vez en un espacio).

Para que cambiar siga siendo barato: cada clase de dato se usa detrás de una interfaz de `packages/store`, el núcleo
no depende de ninguna app (A-02), y los hechos de D2 son filas que solo se añaden con un número de orden, justo lo que
esos motores replican. El modelo no cambia con el motor: hechos en una tabla, permisos como reglas de fila,
observaciones en tablas partidas o en Parquet, ficheros en disco o en un almacén de objetos.

- **DT-36** (D3, en parte) · Las lecturas largas (una colección entera, la búsqueda, la exportación, `diagnose`, la
  copia diaria) corren en hilos de solo lectura con su propia conexión; el hilo del servidor se queda con las
  escrituras y con leer un registro. Es lo que piden las tareas 173 y 174, que trajeron este punto antes que el resto
  de D3 (2026-12-24, A-59; cómo y cuánto, en `docs/servidor.md`, «Lecturas largas»). Van así la copia diaria, la
  exportación, «Comprobar registro», las filas de una colección que pide la app, y `query`, `search` y `read` por título
  de un asistente de fuera; también las medidas del servidor (A-56), y `diagnose` es un proceso aparte. Se quedan en el
  hilo del servidor, porque la medida dice que lo paran poco (con el almacén inventado de su tamaño, de 8 a 42 ms cada
  una): Ctrl+K, las cifras y tablas de una página, y las colecciones que leen el planificador, el agente de Boni y las automatizaciones; y
  la copia de antes de una mudanza, que se hace una vez.

## 5. Recursos del servidor

La memoria no es la restricción. La máquina tiene unos 16 GiB y cuatro núcleos, compartidos con otros servicios; el
servidor de Boni usaba 163 MiB de un tope de 512 MiB. El tope es solo un ajuste del despliegue (el repo no fija
ninguno), y desde el 2026-12-01 es de 2 GiB. Lo que sigue es lo que quiere cada pieza, no lo que cabe.

| Pieza | Qué quiere de memoria | Disco | Qué gana con más |
|---|---|---|---|
| Servidor (Node) | hoy 163 MiB en total; un montón con límite de 1 GiB | — | margen para peticiones grandes; poco más |
| SQLite de registros | una caché del tamaño de la base (hoy la de por defecto, unos 2 MB); las conexiones de lectura, con el fichero mapeado, para compartir la caché del sistema y no tener una cada una | 787 MB hoy; 120–150 tras D1 y D2 | **mucho**: nada de lo que se lee a menudo toca el disco |
| SQLite del mes abierto | unos 16 MB | decenas de MB | nada |
| Proceso de análisis (DuckDB) | un límite de 1 GiB y dos de los cuatro núcleos; 0 cuando no corre (midió 296 MB de máximo) | 100 MB por año de observaciones (medida 178) | más hilos, y agrupar sin volcar a disco |
| Ficheros | nada (por tramos) | su tamaño, una vez | nada |
| Derivados | el índice de búsqueda, como hoy; los vectores, sin medir | sin medir | sin medir |
| Caché del sistema | lo que quede libre | — | las lecturas en frío de Parquet y de SQLite |

- **DT-07** (D1, hecho) · Ningún tope va escrito en el código: al arrancar, el servidor lee el límite de memoria
  que ve y de él saca el montón de Node y la caché de SQLite, y lo dice en su log.

**El tope, en función de la máquina.** `M` es su memoria, `O` lo que necesita lo demás que corre en ella y `p` la
parte que se le da a Boni. El presupuesto es `B = p × (M − O)`:

- servidor: `0,5 × B`, entre 512 MiB y 2 GiB; el montón de Node, la mitad; la caché de SQLite, el tamaño de la base
  hasta un quinto del tope;
- análisis: límite de DuckDB `0,25 × B`, entre 256 MiB y 4 GiB, y el tope de su proceso una vez y media ese límite
  (su límite no cubre todo lo que reserva);
- el resto, un octavo de `B` como mínimo, sin asignar: es la caché del sistema.

| B | Servidor | Análisis (límite / tope) | Libre |
|---|---|---|---|
| 512 MiB (hasta el 2026-12-01) | 512 MiB | no cabe | 0 |
| 1 GiB | 512 MiB | 256 / 384 MiB | 128 MiB |
| 2 GiB | 1 GiB | 512 / 768 MiB | 256 MiB |
| **4 GiB** (un cuarto de la suya) | 2 GiB | 1 / 1,5 GiB | 512 MiB |
| 8 GiB | 2 GiB | 2 / 3 GiB | 3 GiB |

**Recomendación para su máquina: un cuarto.** El servidor, a 2 GiB: su almacén entero cabe en caché, hoy y más aún
tras D1 y D2. Con D5, el análisis suma hasta 1,5 GiB solo mientras corre. En el peor momento son 4 de 16 GiB; lo
normal, menos de 1. Por encima de eso, con su volumen, no se gana nada que se vea. D1 a D4 funcionan también con 512
MiB; D5 no.

**Lo que hay** (decisión 4): el servidor ya tiene su tope en 2 GiB, la primera mitad de esa recomendación. El cuarto
entero (lo del análisis) no está decidido y no hace falta hasta D5. El tope por sí solo no agranda la caché de
SQLite: eso lo trae DT-07.

**DuckDB va siempre en su proceso**, aunque ahora quepa de sobra dentro del servidor: es código nativo (un fallo suyo
tiraría el servidor, que hoy no carga ninguno), una pregunta desbocada se corta matando el proceso, su memoria y sus
núcleos se acotan aparte, y puede necesitar otra imagen (la del servidor es Alpine).

Servir y copiar por tramos, nunca un fichero entero en memoria, no cambia con el tope.

## 6. Fases

Cada fase es una tarea de la cola. Su primer PR trae una prueba pendiente por cada punto suyo, y antes de darla por
hecha un agente que no la construyó compara su sección con el cambio (`docs/agents/conformance.md`).

| Fase | Qué | Criterio de hecho (lo que verá el dueño) | Estado |
|---|---|---|---|
| **D1** Ficheros | Los ficheros, fuera de la base de datos; la copia diaria, solo lo nuevo; los topes calculados | Su almacén pasa de 787 a unos 375 MB; «Mis datos» dice lo que pesan sus ficheros; la copia diaria y la exportación tardan menos; sus adjuntos abren como siempre | en main |
| **D2** Historial | El historial como hechos, el texto como diferencias, la procedencia dentro | Su almacén queda en unos 120–150 MB; editar una nota larga ya no lo engorda; el historial de un registro dice qué campo cambió, quién y cuándo; Deshacer hace lo mismo que hoy | en main |
| **D3** Varios escritores | Mezcla por campo, Deshacer por actor y por campo, «los cambios desde N», las lecturas largas fuera del hilo del servidor (estas, en la tarea 174) | Cambia el título de una tarea mientras una automatización le cambia la fecha: quedan los dos. «Deshacer lo que hizo este asistente desde ayer» | en main |
| **D4** Actores y permisos | Una tabla de actores y un sistema de permisos; lo que ven los modelos, traducido | En Privacidad, una lista por colección: quién (asistentes, automatizaciones, conexiones) y con qué nivel; cada modelo ve lo mismo que veía | en main |
| **D5** Observaciones | Series, meses, el proceso de análisis, interfaces en las series, retención, promover; lo derivado aparte | Una primera serie (la elige él al abrir la fase) sale en el día junto a sus eventos; en Privacidad, cuánto se guarda de ella y un «borrar este tramo» | pendiente |
| **D6** Espacios | Espacios con miembros; compartir una colección | Crea un espacio, entra una segunda cuenta y los dos editan la misma colección; lo demás suyo no lo ve la otra | pendiente |
| **D7** Copia en el dispositivo | La copia local y su sincronía | Abre la app sin red, busca y edita; al volver, lo suyo entra mezclado por campo | pendiente |

D3 necesita D2; D4, D3; D7, D3 y D4. D5 y D6 no dependen una de otra: van en este orden porque pidió antes recoger que
compartir.

### 6.1 D1: cómo se migra su almacén

Ya está medio hecho: cada fichero tiene su huella como clave y la exportación ya los escribe como `files/<sha256>`.

1. **Antes**: se comprueba que hay disco libre para dos veces el almacén, y se hace una copia entera (`VACUUM INTO`),
   marcada para que la rotación de las 14 no la borre, abierta y contada.
2. **Sacar**, con el servidor en marcha y por tramos (A-47): cada fichero se escribe en disco (DT-02), se compara su
   huella y se marca. Mientras dura, lo nuevo se escribe en los dos sitios y se lee del disco si está marcado. Se puede
   cortar y repetir: lo ya sacado se salta.
3. **Comprobar**: una segunda pasada lee cada fichero del disco y compara huella y tamaño con su ficha.
4. **Vaciar**: se quitan los blobs por tandas y, en el siguiente arranque, antes de atender, se compacta la base. Lo
   que tarda se mide antes con una copia de su tamaño.

**Vuelta atrás**: hasta el paso 3, apagar un ajuste (los blobs siguen dentro). Después del 4, la migración inversa
(meterlos), que es el mismo código al revés y tiene su prueba. La copia del paso 1 es el último recurso. El paso 4 se
da en cuanto el 3 pasa, sin esperar a que el dueño lo diga, y la copia se guarda 30 días (decisión 2).

**Cómo quedó (tarea 180).** El estado de la migración es una fila de la base (`file_store`: `blobs`, `moving`,
`checking`, `emptying`, `compact`, `disk`), y cada fichero lleva dos marcas (`disk`: 0 sin sacar, 1 escrito y su huella
comparada, 2 leído otra vez del disco, −1 dañado; `inside`: sus bytes siguen en la base). El servidor
(`apps/server/src/fileMoves.ts`) lo hace solo al arrancar y cada hora, un tramo de 16 MB cada vez, devolviendo el
bucle entre tramos: el paso 1 deja `user-<id>-before-d1-<día>.db.sealed` junto a las copias diarias (sellada con la
clave de la cuenta, abierta y contada otra vez; la rotación de las 14 no la ve y se borra a los 30 días); los pasos 2
a 4 siguen hasta `compact`, y el siguiente arranque compacta (`VACUUM INTO` a una copia que sustituye a la base: hace
falta disco para la base pequeña, no para dos veces la grande) antes de abrir ningún almacén. Un fichero cuyos bytes no
dan su huella se queda dentro y la migración espera a que alguien lo mire (el log lo nombra). La vuelta atrás es
`BONI_FILES=db`: hasta el paso 3 lee los blobs que siguen dentro; después, la migración inversa los mete otra vez
comparando cada huella, y deja las marcas a 0 para que una nueva salida empiece de cero.

**Medido** (tarea 180, `packages/store/src/files.volume.test.ts`, en CI con cada `make check`: 800 ficheros
inventados, 400 MB, 4.800 registros con historial, cada paso en su proceso con el montón a 256 MB): copia del paso 1,
0,6 s; sacar, 3,0 s (tras un corte a medias con SIGKILL, lo que quedaba); comprobar, 1,5 s; vaciar, 0,15 s; compactar,
0,1 s (416 → 15 MB); la vuelta atrás, por debajo de su cota de 30 s. Ningún paso pasó de 301 MB de memoria, y el orden
de los registros de un mismo instante (A-48) es el mismo antes, después de compactar y después de volver.

**Para desplegarlo**: nada que hacer a mano. La imagen arranca Node con el montón que da `heap.ts` (la mitad del límite
del contenedor) y el log dice `memory: limit … heap … sqlite cache …`; la primera hora hace la copia y saca los
ficheros (`files 1: …` en el log, una línea por paso con lo que tardó); el siguiente reinicio compacta
(`store 1: compacted … MB -> … MB`). Si falta disco para dos veces el almacén, no empieza y lo dice; si la
compactación falla (disco, una copia que no se comprueba), el servidor arranca igual con el almacén sin compactar,
lo dice (`store 1: not compacted …`) y lo intenta en el siguiente arranque. Volver atrás: `BONI_FILES=db` y reiniciar.

**Lo que falta** (revisión de conformidad de la tarea 180): `getFile` y `fileInline` (adjuntos que se leen para un
modelo o se ven en línea) aún leen el fichero entero, hasta 50 MB, como antes de D1, frente al «nunca entero» de DT-02;
el paso 1 (la copia, sellarla y contarla) es síncrono y no devuelve el bucle, y no se ha medido con un almacén de su
tamaño; el tope de 512 MB de la prueba de volumen es un montón de 256 MB más una comprobación de la memoria residente,
no un tope del sistema; los 30 días de DT-03 cuentan desde el primer barrido que ve el fichero sin citar (hasta 31
días); ni la copia diaria ni la exportación se han cronometrado («tardan menos» está por medir).

### 6.2 D2: cómo se migra su historial

1. **Antes**: la misma copia marcada.
2. **Convertir**, por tramos y fuera de las peticiones: cada operación de `ops` da una cabecera y un hecho por campo
   que cambió; los textos, sus empalmes. La medida 176, que hizo un trabajo parecido, tardó 134 s en su servidor.
3. **Comprobar**: rehacer cada registro desde sus hechos tiene que dar su fila de `entities`. Al que no (su alta es
   anterior al registro, o vino de una importación) se le pone un hecho «estado al migrar» y se cuenta cuántos son.
4. **Plazo**: durante 7 días se escriben las dos formas y se lee de los hechos. Una ejecución anterior a la
   migración se tiene que poder deshacer: es una prueba y una comprobación con sus datos.
5. **Vaciar**: se quitan de `ops` los valores de antes y de después, `field_prov` pasa a su forma nueva y se compacta.

**Vuelta atrás**: hasta el paso 5, un ajuste (`ops` sigue completo). Después, la copia marcada, perdiendo lo escrito
desde entonces: por eso el plazo. El paso 5 se da cuando el plazo acaba con todo comprobado, sin esperar a que el dueño
lo diga, y la copia marcada se guarda 30 días (decisión 2).

**Cómo quedó (tarea 255).** Es el camino conocido de una migración sin parada: escribir las dos formas, rellenar lo de
antes, comprobar, cambiar la lectura y solo entonces quitar la vieja. Sus trampas son leer de la nueva antes de
compararla y dejar de escribir la vieja mientras aún puede hacer falta volver; por eso cada paso tiene su estado y su
prueba. El estado es una fila de la base (`history_store`: `ops`, `converting`, `checking`, `both`, `emptying`,
`compact`, `facts`), y un almacén nuevo empieza en el último. Lo hace solo el mismo bucle que movió los ficheros
(`apps/server/src/fileMoves.ts`; el almacén, en `packages/store/src/history.ts`), en tramos de 25 ms:

- el paso 1 deja `user-<id>-before-d2-<día>.db.sealed`, y otra igual justo antes del paso 5, con lo escrito en los
  7 días; las dos se borran a los 30 días. Se hacen como las diarias (`backupTo`): con la base van los
  ficheros del disco, sellados en `user-<id>-files` y nombrados en `<copia>.files`, y no se borra de ahí lo que una de
  ellas nombra. Cada vez que el paso 5 empieza o sigue, la última se abre y se cuenta: si no está o no abre se hace
  otra, y sin ella no se vacía nada. Lo que dejó a medias una copia cortada se quita al hacer la siguiente;
- los 7 días, y los 30 de cada copia (`before-copies.json`, a su lado), son tiempo visto pasar, no una fecha: cada vuelta
  suma lo que pasó desde la anterior, un día como mucho, y nada si el reloj fue hacia atrás. Un reloj que salta, o que se
  corrige, no adelanta el vaciado ni borra una copia; un servidor parado los alarga, y
  mientras ese fichero no se pueda escribir no se borra ninguna copia, y lo dice el log;
- el paso 2 compara además **cada cambio** con lo que `ops` dice de él, campo a campo, y el paso 5 lo compara otra vez
  justo antes de vaciarlo. Lo que no cuadra para la migración donde está sin perder nada (ese cambio, y los que le
  siguen, conservan su forma antigua): lo dicen el log, `diagnose` y `server_measures`, y se mira otra vez en el
  siguiente arranque, o a la hora si aún estaba comparando. También para, dicho por su número y nunca por lo que
  contiene, el cambio que no se puede leer y el que dice algo que ningún hecho guarda. El que ya no daba su hash antes
  de vaciarse se vacía, pero su número queda apuntado y la comprobación de la cadena sigue fallando en él;
- mientras se convierte, lo que se escribe va solo a `ops` y entra en su turno; desde `checking`, a las dos formas en
  la misma transacción;
- si un servidor anterior escribió entre medias, se nota (hay cambios sin su fila en `changes`) al abrir, o en la
  siguiente escritura si los dos lo tenían abierto a la vez, y se convierten esos antes de seguir. Lo que él borró para
  siempre pierde también sus hechos entonces, no antes; mientras `field_prov` es una tabla manda ella, así que una
  etiqueta que él quitó no vuelve;
- lo que `ops` ya no dice se lee siempre de los hechos, también si un servidor anterior escribió con parte vaciada y la
  migración vuelve a convertir;
- el paso 5 empieza entre las 2 y las 6 de la madrugada (o a cualquier hora, si lleva dos días de retraso), porque la
  copia de antes para el servidor unos segundos;
- la cadena de hashes de `ops` no se rehace: la de un cambio vaciado se da por buena si su cadena nueva (`changes`:
  la cabecera, su hash de antes y el resumen de sus hechos) se comprueba.

**Medido** (`packages/store/src/history.volume.test.ts`, en CI: 25.000 cambios inventados con la forma de los suyos,
4.000 de ellos en notas de 18 a 95 KB; cada paso en su proceso con el montón a 256 MB, como el contenedor):

| | antes | con las dos | al acabar |
|---|---|---|---|
| La base | 246 MB | 260 MB | 24 MB |
| El historial | 238 MB | 252 MB | 17,5 MB |
| El historial de una fila | 0,2 ms | 0,6 ms | 0,6 ms |
| El de una nota de 95 KB con 400 ediciones | 450 ms | 130 ms | 130 ms |

Convertir y comprobar, unos 25 s (con un corte a medias con SIGKILL, y sigue donde iba); vaciar, 5 s; compactar,
0,2 s. Ningún tramo retuvo el bucle más de 50 ms ni pasó de 370 MB de memoria. Una escritura cuesta unos 0,3 ms más que
antes: un guardado suelto sigue por debajo de su cota (`store.test.ts`, A-15).

**Para desplegarlo**: nada que hacer a mano. El log lo cuenta (`history 1: …`, una línea por paso con lo que tardó). El
almacén crece un poco los 7 días y adelgaza en el primer reinicio después de vaciar (`store 1: compacted …`). Volver
atrás antes de vaciar: `BONI_HISTORY=ops` y reiniciar (lee la forma de antes y no mueve nada), o un servidor anterior,
que encuentra `ops` y `field_prov` como los dejó (la versión 63 lo lee y lo escribe todo, menos `server_measures`, que ahí da
error: su lector no abre un almacén de una versión posterior). Después de vaciar, un servidor anterior no puede escribir en ese
almacén (sí borrar y restaurar, y al volver este servidor lo convierte) ni deshacer un cambio vaciado: solo queda la copia de antes de vaciar,
perdiendo lo escrito desde entonces. Una cuenta que se crea ya con
este servidor nace con la forma nueva y no tiene esa vuelta atrás.

**Cuando falla (D2):**

- **Límites**: la historia no tiene tope (decisión 3). Entre dos textos enteros hay como mucho 24 diferencias, así que
  leer cualquier versión aplica 24. Sin disco libre para dos veces el almacén no empieza, ni vacía: lo dice el log y
  lo intenta cada hora.
- **Errores**: un corte a medias sigue donde iba, porque cada tramo es una transacción; con el disco lleno también, sin
  reiniciar, en cuanto hay sitio. Lo que no cuadra para la
  migración sin borrar nada (arriba); mientras tanto el historial se lee de la forma de antes. Un texto cuyas
  diferencias no dan su huella no se enseña como si fuera bueno: se lee de `ops` si aún está, y si no, ese historial
  da error; el registro se sigue leyendo y editando, porque no depende de sus hechos.
- **Conflicto**: lo que se escribe durante la migración entra en ella (arriba), también «Borrar para siempre», que
  quita los hechos de lo borrado en cualquier paso (D-73).
- **Vacío**: un almacén sin cambios nace en la forma nueva, sin nada que migrar. Un registro sin historia que contar
  (anterior a él) se completa con lo que tiene, no aparece ningún cambio que nadie hizo, y se cuenta.
- **Móvil**: no cambia ninguna pantalla; «Recuperar» y Deshacer hacen lo mismo que antes, y el historial de una fila
  también, salvo que ya no nombra un campo que se escribió con lo que ya tenía.

**Puesto a prueba (tarea 260)** contra el código de las versiones 55, 60 y 63: unas 300 vidas al azar, con vueltas a la 63
y a `BONI_HISTORY=ops` por medio, y un servidor entero con 25.000 cambios y 265 MB, matado 46 veces por el camino, con el
disco lleno y con el reloj movido. Lo que contesta (1.572 preguntas y la exportación) es lo mismo con las dos formas, al
acabar (33 MB) y desde las copias restauradas, salvo: los campos escritos con lo que ya tenían, y de quién es una línea
con medio emoji, que ahora conserva su autor. De lo borrado para siempre no queda nada en ninguna tabla, en ninguna fase.

**Lo que falta**: medirlo con sus datos y en su servidor (§8), y comprobar allí que Deshacer una ejecución antigua hace lo
mismo; la copia de los pasos 1 y 5 sigue siendo síncrona, como la
de D1; y el espacio que ocupan los índices de `ops` no se ha tocado.

### 6.3 D3: cómo se mezcla y cómo se deshace

**Mezclar** (`packages/store/src/merge.ts`). `store.merge` recibe lo que se escribe y lo que quien escribe había leído:
la versión del registro o el número de la última operación. Mira en los hechos quién cambió cada campo desde entonces:

| Desde que leyó | Entra | Lo otro |
|---|---|---|
| Nadie tocó ese campo, o lo dejó igual | Lo que escribe | — |
| Lo cambió una persona, y escribe quien no lo es | Lo de la persona | A la Bandeja |
| Lo cambió quien no es persona, y escribe una persona | Lo de la persona | A la Bandeja, lo que había |
| Lo cambiaron dos personas | Lo último | En la historia |
| Lo cambiaron dos que no son personas | Nada: se rechaza entera | Quien escribe lo dice, o vuelve a leer |
| Un texto (la nota o un campo de texto largo), en sitios distintos | Los dos cambios | — |
| Un texto donde hay algo de una persona y algo de quien no lo es | Lo de quien escribe, si es persona | A la Bandeja, lo que había |
| La fila en la papelera o movida; la columna, de otro tipo o sin una opción que tenía | Nada: se rechaza entera | Se dice |

«Persona» es la mano de alguien en su dispositivo: no un asistente, una automatización, una conexión, una importación ni
Boni. Lo aceptado en la Bandeja cuenta como de quien lo propuso, porque nadie lo escribió a mano.

**Quién escribe así:** las filas desde las apps (`updateRow`), las automatizaciones, los turnos del asistente, los
asistentes conectados y el calendario. Un asistente conectado que no dice versión parte de la última que leyó ese
dispositivo (haber visto solo el título no cuenta), y si algo no entró se lo dice la respuesta (`not_written`). Mientras
quede algo de otros que no ha visto, su versión sigue siendo la que leyó, y lo mismo la de una fila entre dos pasos de una
automatización: lo segundo que escribe tampoco pisa a la persona. Las apps dicen el valor que tenían, y el servidor busca en
la historia quién escribió desde ese valor. Quien no dice qué leyó escribe sobre lo que hay, como antes: una app
anterior, marcar algo en «Hoy» y un turno que nombra un registro sin haberlo leído en él. No escriben así, y siguen como estaban: una
página, que ya se mezcla por bloques, y la propuesta de una ejecución, que se acepta entera o caduca; caduca solo si cambió
un campo de los que toca, no la fila (AU-193).

**Elegido al construirlo** (fácil de cambiar):

- Entre dos personas, o dos dispositivos de la misma, las apps siguen avisando del choque en vez de quedarse con lo
  último. La regla del almacén vale para quien no tiene a quién preguntar, como la copia sin red (D7).
- Un campo de texto largo escrito desde una fila no se junta con lo de otro: queda entero lo de la persona y lo otro va a
  la Bandeja. La nota de una fila sí se junta, por bloques, como desde la tarea 245.
- En el calendario, dos ventanas que cambian propiedades distintas de un evento se juntan; la misma, o medio «cuándo» cada
  una, sigue siendo un conflicto que se dice. Un evento nunca queda con el día de una y la hora de otra (D-75).

**De qué copia es un cambio del calendario** (tarea 264). Una ventana manda el evento entero, así que el servidor tiene que
saber qué había leído. No basta el número que dice: si cambia un evento dos veces antes de leer con qué se juntó lo primero,
el segundo cambio está hecho sobre la copia de antes aunque su número sea nuevo, y tomarlo al pie de la letra deshacía en
silencio lo de los demás. La ventana manda el número de la copia que enseña, sin juntar en un envío cambios de números
distintos, y el servidor recuerda qué ventana sigue detrás en cada evento, también para las apps anteriores. Qué escribió
cada ventana, y en qué valores coincidió con otro, se guarda (ajuste `calendar/joins`): tras un reinicio, volver atrás en lo
suyo sigue siendo suyo. Una nota que entró junto a palabras de otro no se vuelve a decir con el siguiente cambio del evento. Lo que una persona escribió antes de que se guardara es un conflicto que se dice.

**La tarjeta** (`clashes.ts`, «Dos valores a la vez»): quién escribió, y por campo lo que hay y lo que no entró. «Poner lo
suyo» lo escribe, si nadie lo cambió desde que se ofreció y el valor aún cabe en su columna; «Dejar lo mío» la quita. La hace el código, nunca un modelo, y
sale también con los modelos apagados; aceptarla desde la conversación pide el «Sí» de la persona, como las demás. Otra
del mismo autor sobre los mismos campos ocupa el sitio de la que esperaba. Con varios campos se acepta entera o nada.

**Deshacer lo que hizo alguien** (`packages/store/src/undoBy.ts`; en Auditoría, «Deshacer lo que hizo…»): desde cuándo y
quién, entre los que hicieron algo desde entonces. Antes de tocar nada dice cuántos cambios y en cuántos registros, y qué se
queda porque otro lo cambió después. Vuelve cada campo a lo que tenía antes de lo suyo, en una transacción que se deshace a
su vez. Lo de una automatización es de ella, no del dispositivo donde se inició. Lo que hizo fuera del registro de cambios
(guardar un ajuste, enviar un correo) no vuelve, salvo lo que ya sabe deshacer una ejecución, y solo si se deshace entera:
no lo está si hizo algo antes de ese momento. Un registro que recuperó de la papelera y otro cambió después se queda, y un
valor que ya no cabe en la colección a la que otro lo movió también; las dos cosas se dicen. También se queda, y se dice,
una columna o una colección que hizo si otro puso algo en ella, aunque esté en la papelera, y las palabras suyas de un texto
que otro siguió escribiendo (tarea 264). Lo que cambió antes en esa colección se queda debajo, y se dice.

**Cuando falla (D3):**

- **Límites**: «Deshacer lo que hizo…» llega a 2.000 cambios de una vez; con más se rechaza sin escribir nada y el diálogo
  dice cuántos caben y que se elija un momento más cercano. `recent_changes` da 100 por llamada, y dice si hay más.
- **Errores**: mezclar y ofrecer van en la misma transacción que la escritura: o entra todo, también la tarjeta, o nada.
  Sin red, el diálogo lo dice; «Deshacer todo» se puede pulsar otra vez y nada queda a medias en los registros. Una app anterior enseña la tarjeta como una propuesta
  cualquiera.
- **Conflicto**: es la fase entera (arriba). Lo que se ofrece vale para lo que había al ofrecerlo: si el campo cambió
  después, la tarjeta dice que ya no vale. Entre leer lo que se va a deshacer y pulsar, el servidor vuelve a mirar qué
  cambió otro, y lo que contesta es lo que hizo.
- **Vacío**: si nadie hizo nada desde ese momento, el diálogo lo dice y no hay nada que pulsar. Una escritura que no
  cambia nada no choca. Un campo vaciado es un valor como otro: si chocó, la tarjeta dice «Vacío».
- **Móvil**: la tarjeta está en la pestaña Bandeja, con los dos valores uno bajo otro; Auditoría y su diálogo, en el cajón
  de conversaciones, con las listas del sistema.

**Lo que falta**: de las lecturas largas (DT-36, tarea 174), las que se quedan en el hilo del servidor porque lo paran
poco.

### 6.4 D4: quién llega a cada colección, y hasta dónde

**Los actores** (`packages/store/src/access.ts`, tabla `actors`). Cada uno es una fila con su nombre y su dueño: la
persona y cada dispositivo suyo, cada asistente conectado, el asistente de Boni con los modelos que usa, cada
automatización, cada extensión, el correo, y Boni (`system`, `import`). Qué actor es el de un cambio se calcula de lo que el
registro ya guardaba (actor, dispositivo, quién llamó y la ejecución), así que ninguna operación se reescribe, la cadena de
hashes no cambia, y lo que escriba un servidor anterior sobre el mismo almacén también tiene su actor. Lo que cambia una
automatización es de ella, no del dispositivo donde se inició.

**Los permisos** (tabla `grants`, y la vista `permissions` con todos). Lo que ven los modelos sigue guardado donde estaba
(`ai_access`, `zones`, `ai_rules`), para que se pueda volver a un servidor anterior sin perder nada, y la vista lo da
traducido en la misma lista, como el actor `models`: `visible` es «administra», `opaque` «sabe que existe», lo demás
«nada». Una fila de otro actor solo puede quitar: sin ella llega a lo de siempre. El nivel de una colección vale también
en las que tiene dentro, y gana el más cerrado (A-06).

| Nivel | Un asistente conectado | Una automatización |
|---|---|---|
| Nada | Como si no existiera; una automatización que la usa se le nombra, sin su contenido | El paso que la usa falla y lo dice |
| Sabe que existe | Su nombre y sus columnas; ni registros, ni títulos, ni cuántos hay, y ni una búsqueda ni un filtro encuentran nada | Lo mismo que «nada» |
| Lee | Todo, sin cambiar nada | Sus pasos de lectura |
| Propone | Cada cambio espera en la Bandeja, con «Lo propone…»; lo que no tiene tarjeta (mover, subir un archivo, la conciliación) se rechaza | Sus «Sí» se leen como «Preguntar» |
| Escribe | Sus registros y las opciones de sus listas | Lo que declara |
| Administra | También sus columnas y su descripción: lo de antes | No aplica |

**Dónde se decide.** Tres sitios, del que explica al que no se puede saltar: la herramienta o el paso, que lo dice con sus
palabras; el motor de políticas, que sigue juzgando lo que el permiso deja pasar (A-01); y el almacén, que rechaza la
escritura de un actor sin permiso venga de donde venga (`forbidden`). Para leer, el asistente recibe el almacén con sus
niveles (`access.as`), y todo lo que ya preguntaba «¿puede verlo un modelo?» contesta por él: la búsqueda, una lista, el
título de una fila relacionada, una suma. Una regla que abre una parte a los modelos no se la abre a quien él ha cerrado la
colección; a los demás asistentes esa colección les existe, aunque el resto de ella siga cerrado.

**Varios a la vez.** Vale el menor (la regla de la intersección, la que recomiendan quienes han estudiado la delegación en
agentes: [NHI Mgmt Group](https://nhimg.org/articles/delegated-access-for-ai-agents-why-the-intersection-rule-matters/),
[WorkOS](https://workos.com/blog/ai-agent-delegation-multi-agent-security); la trampa es que un actor con menos use a otro
con más). Una automatización que llama a otra le pone su techo, y también el asistente que prueba una o que ejecuta una
extensión. Para un asistente conectado, lo que ven los modelos es el suyo.

**Elegido al construirlo** (fácil de cambiar):

- Todos empiezan como estaban. Nada se cierra al actualizar.
- El asistente de Boni no sale en la lista: lo suyo es el nivel de la colección, el de siempre. Tampoco las
  automatizaciones de Boni, que tienen su interruptor.
- Una extensión no tiene «propone»: lo que devuelve ya se enseña antes de guardarlo. El correo solo tiene «escribe» o
  «nada»; con «nada» no se mira el buzón, así que al volver a dejarlo no se ha perdido ningún correo.
- Añadir una opción a una lista es escribir un registro, no cambiar la colección. Quien solo propone no la añade.
- Lo que una persona acepta en la Bandeja se escribe aunque después haya bajado el nivel de quien lo propuso: el «Sí» es
  suyo.
- Una automatización que no puede leer una colección no empieza por sus cambios ni por sus correos, y al dejarla otra vez
  oye desde entonces, no lo de antes. De una fila relacionada que no puede leer le llega solo el id.
- Mover registros a otra colección con una reorganización baja el nivel de cada actor en la de llegada, si era más abierto.
- La conciliación del banco pide a un asistente leer todo lo que usa (movimientos, deudas, categorías, reglas y extractos) y,
  para guardar, escribir en movimientos y deudas. Lo que guarda es suyo en el registro, no del banco.
- En Privacidad sale todo lo que una automatización alcanza: sus pasos, lo que la inicia (un cambio, un correo), lo que
  trae «Incluir relacionadas» y las cifras de la página en la que contesta.
- La automatización de un paquete instalado (AU-145) es una más: sale en la lista desde que se instala, aún sin publicar, y
  conserva su nivel si el paquete se quita y se trae de vuelta. Instalado de nuevo, es otra, sin nivel puesto. La copia que
  hace «Duplicar» nace con los niveles de la original: no es un modo de saltárselos.
- «Acción de Boni» y «Función» llegan a lo que llega su automatización, y a lo que llegan quienes la llaman o la prueban. Lo
  que es de todas las colecciones a la vez (la Bandeja, las ejecuciones, de dónde viene un registro) no lo hace quien tiene
  algún nivel puesto: nada dice de cuál es cada parte. En la lista de Privacidad, una acción que solo sabe su registro al
  ejecutarse, o una búsqueda sin colección, sale en todas.
- Volver a ejecutar una automatización que inició un cambio o un correo, o probarla con uno, no le da esa fila si ya no puede
  leerla: contesta que ya no está.
- Un asistente deshace lo que hizo solo mientras su nivel le dejaría hacerlo.
- La lista contesta aunque los modelos de Boni estén apagados: un asistente conectado no los usa.
- Lo que cambia para quien no tiene ningún nivel puesto, y cierra algo: la Bandeja que ve un asistente ya no lleva las
  propuestas sobre un registro que una regla cierra a los modelos. Y al reescribir un texto, un modelo ya no estropea
  las imágenes de las líneas que deja igual; las que añade o cambia siguen quedando en texto (P17).
- Una colección que no existe para un asistente («nada», o «No la ve» para los modelos) se le contesta como una que no hay, en
  todas las herramientas, y las que cuentan qué automatizaciones y extensiones hay no la nombran. Queda una excepción: el
  nombre de una colección se usa una vez, así que renombrar otra con el suyo contesta que está cogido.
- Sin cambiar: en una colección que **los modelos** solo saben que existe, una búsqueda o un filtro del asistente de Boni aún
  dicen qué registros casan, sin su contenido. Está en la cola. A un asistente conectado ya no se le dice.
- La exportación lleva los niveles, y al volver a importarla no cambian uno ya elegido.

**Cuando falla (D4):**

- **Límites**: un nivel por actor y colección. Quien solo propone manda a la papelera como mucho 20 registros por llamada, uno
  por tarjeta; con más se rechaza entera y se le dice. Los demás topes de cada herramienta no cambian.
- **Errores**: si el servidor no guarda el nivel, o no hay red, la lista vuelve a lo que había y lo dice. Una automatización
  que choca con su permiso falla en ese paso con «No tiene permiso en esa colección. Se cambia en Ajustes → Privacidad», sin
  escribir ese paso; lo que guardó antes se deshace como siempre. A un asistente se le dice qué le deja el dueño ahí. Con un
  servidor anterior la lista no aparece y lo demás de Privacidad funciona.
- **Conflicto**: el nivel se lee en cada llamada y en cada paso: bajarlo a mitad de una ejecución vale desde el paso
  siguiente. Cambiado en dos dispositivos, vale el último, y cada uno lo ve al abrir Privacidad. Volver a un servidor
  anterior conserva lo que ven los modelos, pero ese servidor no sabe de los niveles de los demás: mientras corra, llegan a lo
  de antes.
- **Vacío**: una colección a la que nadie más llega no enseña la lista. Un asistente sale en ella desde su primera llamada.
  Uno al que se le quitó el acceso deja de salir, salvo que tenga un nivel elegido.
- **Móvil**: la lista se abre tocando «Quién llega», y cada nivel se elige en la lista del sistema.

## 7. Lo que se queda como está, y por qué

- **`entities`, `types`, `links`**: 14 MB; lo lento ahí se arregla con índices (A-47), no con otra forma. No hay caso
  para tablas por colección.
- **SQLite, un escritor por espacio, WAL**: con una persona y sus agentes sobra. Lo que para el servidor son las
  lecturas y las copias largas (tareas 173 y 174), y esas se van al proceso de análisis, a índices o a D1.
- **`system.db`** (D-02): en D6 gana qué cuentas abren qué espacio; nada de lo que hay dentro.
- **El motor de políticas y las etiquetas** (A-01): los permisos van por debajo, no en su lugar.
- **La Bandeja, y la ejecución como unidad de Deshacer**: el diseño se apoya en las dos.
- **Las interfaces en la colección, una madre por colección** (`docs/clases.md`).
- **El índice de búsqueda dentro de la base de registros**: se actualiza en la misma transacción. Lo derivado nuevo
  nace fuera.
- **«Correos» como colección**: 540 filas. Una colección de solo lectura que crezca mucho es candidata a serie; hoy
  no.
- **Una cuenta por persona, el servidor como única autoridad**: ni federación entre servidores ni dispositivos que se
  sincronicen entre sí.

## 8. Lo que no está medido

- Cuánto mejora el servidor con 2 GiB (el tope ya está) y con la caché grande (DT-07), y si un despliegue conserva
  ese tope: ninguna de las dos cosas está comprobada.
- Cuántos sitios del código escriben SQL fuera de la capa del almacén (lo que costaría cambiar de motor).
- D1: el disco libre de su servidor y servir ficheros desde su disco (lo demás, medido con su tamaño en otra máquina:
  §6.1).
- D2, con sus datos y en su servidor (lo demás, medido con su tamaño en otra máquina: §6.2): lo que pesan sus
  diferencias, cuánto tarda la conversión y cuántos registros hubo que completar. Lo dicen `diagnose` y
  `server_measures` en cuanto acabe.
- D5: DuckDB en el procesador y el disco de su servidor, y si tiene binario para su imagen; el servidor real y DuckDB
  a la vez; buscar texto y cercanía con índices; días civiles en su zona (se midió con días UTC).
- Vectores (memoria y disco), audio (volumen real, dónde se transcribe), el tamaño de una copia local en el móvil.
- Candidato sin diseñar: lo que Boni anota de sí mismo (llamadas a modelos, accesos de la auditoría, pasos de las
  ejecuciones) solo se añade y crece con el uso: encaja como series. Se decide al abrir D5.

## 9. Decisiones (tomadas el 2026-12-01)

Se tomaron el 2026-12-01 en el chat de la sesión que coordina, a partir de un resumen de este apartado. La 1, a las
00:20. La 2, la 3, la 5, la 6, la 7 y la 8, juntas a las 00:22: se aceptaron las recomendadas de las seis que quedaban.
La 4 no tuvo respuesta expresa. De lo que no se tomó queda una línea, con lo que lo reabriría.

1. **Para quién va a ser Boni** (el motor, §4.9). **Decidido: una persona y pocos equipos.** Él y unos pocos equipos, y
   otras personas en sus propias máquinas: SQLite por espacio. *Qué ve*: nada en la app; es cómo se instala y qué son
   «sus datos». Ejemplo: una persona con un equipo de cinco instala Boni en su propia máquina pequeña, o el dueño le crea
   un espacio en la suya; ese espacio es una carpeta que se copia, se le entrega o se borra entera.
   *No se tomó*: Boni como servicio que el dueño aloja para muchos equipos, con Postgres como centro (su equipo serían
   filas junto a las de todos, y entregarle sus datos, una exportación). Se reabre si Boni pasa a ser eso (§4.9).
2. **Cuándo se vacía lo viejo tras una migración** (D1 y D2). **Decidido: la recomendada.** Se vacía en cuanto todo
   está comprobado, y la copia de antes se guarda 30 días. Para D2 se volvió a preguntar antes de construirla
   (2026-12-24): solo, a los 7 días de tener las dos formas, con una copia hecha justo antes. *Cuándo*: una vez por migración. Ejemplo, D1: esa noche su
   almacén pasa de 787 a 375 MB, y en disco hay además una copia de 787 MB durante un mes.
   *No se tomó*: vaciar solo cuando él lo diga. Se reabre si una comprobación deja dudas: entonces se le pregunta.
3. **Cuánto historial se guarda** (D2). **Decidido: la recomendada.** Todo, para siempre. Ejemplo, el plan de Boni,
   editado cuarenta veces hoy: en 2028 ve y deshace cada una de las cuarenta (su historial entero son hoy unos 20 MB,
   estimado). **Salvo lo que él borra para siempre** (2026-12-24, tarea 238; D-73): de lo que quita de la papelera se
   van también los valores de sus cambios, y queda solo que ocurrieron, cuándo y de quién.
   *No se tomó*: pasado un año, una versión por día. Se reabre si el historial medido pesa mucho más que lo estimado.
4. **Qué parte de la máquina es para Boni** (§5). **Sin contestar; lo que hay: el tope del servidor es de 2 GiB desde
   el 2026-12-01**, en su despliegue. «Un cuarto de la máquina» sigue siendo la recomendación del documento, no una
   decisión suya: lo que falta (hasta 1,5 GiB para el análisis, solo mientras corre) se le pregunta al abrir D5. Sin
   verificar: que un despliegue conserve el tope, y que con él algo vaya más rápido (§8).
   *La otra salida*: quedarse en 512 MiB, con lo que D1 a D4 funcionan igual y D5 no cabe.
5. **Qué pasa cuando él y un agente cambian el mismo campo a la vez** (D3). **Decidido: la recomendada.** Queda lo
   suyo y lo otro va a la Bandeja. *Cuándo*: en cada choque, sin preguntarle. Ejemplo: corrige el título de una tarea
   en el móvil mientras una automatización lo reescribe; queda su título y en la Bandeja hay una propuesta con el
   otro.
   *No se tomó*: que gane el último (su título desaparecería y solo el historial lo diría). Se reabre si la Bandeja se
   llena de propuestas que él descarta siempre.
6. **Cuánto se guarda de lo crudo de cada serie** (D5). **Decidido: la recomendada.** Todo para las series pequeñas;
   por niveles para el audio (lo crudo un tiempo y después lo resumido). *Cuándo*: una vez por serie, al encenderla;
   después actúa cada mes. Ejemplo, la ubicación de hoy vista en 2028: ve el camino exacto del paseo de esta tarde
   (cinco años de todo fueron 503 MB en la medida).
   *No se tomó*: lo crudo un año y después solo las estancias, para todas las series. Se reabre serie a serie si una
   pesa más de lo previsto.
7. **Lo que se graba de otras personas** (D5 y D6). **Decidido: la recomendada.** Nunca sale del espacio personal
   (DT-33). Ejemplo, un grupo de mensajería y un compañero que busca «presupuesto» en un espacio compartido: no
   encuentra el mensaje de otra persona.
   *No se tomó*: permitirlo serie a serie. Se reabre si él quiere compartir una serie así con un equipo.
8. **Qué ve la otra persona al compartir una colección** (D6). **Decidido: la recomendada.** Desde ese momento, sin el
   historial. *Cuándo*: cada vez que comparte una. Ejemplo, comparte «Proyecto»: la otra persona ve cada registro
   como está y lo que cambie después.
   *No se tomó*: compartir también el historial (vería que en octubre un título era otro y quién lo cambió). Se
   reabre si al compartir hace falta: sería una opción en ese diálogo.

## 10. Dónde se aparta de la dirección que vio el dueño

- **La procedencia por campo entra en los hechos** (DT-11): un concepto y 30 MB menos.
- **«Los cambios desde N» no es solo la sincronía**: es la misma lista para las apps, la búsqueda, los disparadores y
  la copia (DT-18). Por eso va en D3, antes que la copia en el dispositivo.
- **El texto guarda también lo quitado** (DT-09): 0,9 MB más, a cambio de deshacer sin recorrer la cadena.
- **DuckDB, siempre en su proceso** (DT-25), también ahora que la memoria sobra (§5); la dirección lo dejaba abierto.
- **Postgres, pesado otra vez sin el argumento de la memoria** (§4.9): dejó de ser «solo si» y pasó a ser la primera
  decisión, que eligió SQLite por espacio (2026-12-01).
- **«Solo se añade» no es «no se borra»**: las observaciones se borran por tramo, con papelera (DT-26).
- **Las vistas enseñan segmentos derivados**, no las observaciones crudas, y se promueve desde ellos (§4.7).
- **Los enlaces entre espacios van en un solo sentido** (DT-32).
- **El audio no tiene fase**: su forma está aquí, su diseño no.
