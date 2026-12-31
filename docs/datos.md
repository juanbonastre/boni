# Datos: cómo guarda Boni lo que sabe

## Índice

Una línea por apartado, para abrir solo el que hace falta y no el documento entero. Cada línea empieza por el título
del apartado tal como está escrito: se busca (`grep -n '^### 4\.4 ' docs/datos.md`) y se lee desde ahí hasta el
título siguiente. Tras el título van los puntos DT que el apartado define; un punto se busca por su número
(`grep -n '^- \*\*DT-18\*\*' docs/datos.md`). Quien añade, quita o renombra un apartado cambia su línea aquí.

- **Antes del 0** (lo que sigue a este índice): las fases construidas, de qué análisis y medidas sale el documento y qué otros amplía.
- **0. Resumen**: el diseño en ocho puntos: cuatro clases de datos, un espacio es una carpeta, el historial como hechos, los actores, las interfaces, SQLite, la memoria y las fases.
- **1. Lo que se pidió (2026-11-30)**: que escriban también agentes y automatizaciones, recoger todo lo posible, equipos más adelante, y un análisis sin partir de lo que hay.
- **2. Lo que hay hoy (T-05)**: cómo se guardaba todo antes de este diseño, con lo que pesaba cada parte: registros, historial, procedencia, ficheros, permisos, copias.
- **3. Lo que se toma de fuera, y sus trampas**: tabla de ideas (hechos por campo, diferencias de texto, mezcla, CRDT, Parquet, permisos), de dónde sale cada una y su trampa.
- **4. El modelo**: solo sus nueve apartados, 4.1 a 4.9.
  - **4.1 Cuatro clases de datos**: tabla de registros, observaciones, ficheros y derivados: qué necesita cada clase y dónde va; cuándo una observación pasa a registro.
  - **4.2 Un espacio es una carpeta** (DT-30 a DT-33): las carpetas y ficheros de una cuenta, y las reglas de lo compartido: el nivel, los enlaces hacia fuera y las series de otras personas.
  - **4.3 Registros: el historial como hechos** (DT-08 a DT-14): las tablas `changes`, `facts` y `prov`, los textos como empalmes, la procedencia en el hecho, deshacer con hechos nuevos y leer la historia por su índice.
  - **4.4 Varios escritores: mezcla, Deshacer y «los cambios desde N»** (DT-15 a DT-18, DT-34, DT-35): la mezcla por campo, quién gana un choque, qué se puede deshacer, la lista de cambios por su número y la copia de un dispositivo.
  - **4.5 Actores y permisos** (DT-19 a DT-22): la tabla de actores, el permiso como actor, ámbito y nivel, el menor de los dos, y lo derivado con el permiso más estricto.
  - **4.6 Observaciones** (DT-23 a DT-26): qué es una serie, el mes abierto en SQLite y los cerrados en Parquet, el proceso de análisis, borrar un tramo y la retención.
  - **4.7 Interfaces: el puente** (DT-27 a DT-29): las interfaces de una serie, promover una observación a registro y lo derivado en su propio fichero.
  - **4.8 Ficheros y audio** (DT-01 a DT-06): los ficheros en disco por su huella, cómo se escriben, cuándo se borran, la copia diaria, y la forma que tendría el audio.
  - **4.9 El motor: SQLite por espacio, y no Postgres como centro** (DT-36): la comparación de los dos, por qué SQLite, qué lo reabriría, y las lecturas largas en hilos de solo lectura.
- **5. Recursos del servidor** (DT-07): cuánta memoria y disco quiere cada pieza, la fórmula de los topes según la máquina, y por qué DuckDB va en su proceso.
- **6. Fases**: la tabla de fases, D1 a D7, con su criterio de hecho y su estado, y su orden; en sus apartados, cómo se construyó de D1 a D5.
  - **6.1 D1: cómo se migra su almacén**: los pasos para sacar los ficheros de la base, la vuelta atrás, cómo quedó, lo medido, el despliegue y lo que falta.
  - **6.2 D2: cómo se migra su historial**: los pasos para pasar `ops` a hechos, el plazo con las dos formas, la vuelta atrás, cómo quedó, lo medido, «Cuando falla» y lo que falta.
  - **6.3 D3: cómo se mezcla y cómo se deshace**: la tabla de quién gana cada choque, quién escribe así, la tarjeta «Dos valores a la vez», «Deshacer lo que hizo…» y «Cuando falla».
  - **6.4 D4: quién llega a cada colección, y hasta dónde**: las tablas de actores y permisos, qué puede cada uno en cada nivel, dónde se decide, varios actores a la vez y «Cuando falla».
  - **6.5 D5: lo que Boni recoge solo**: la serie «Dónde has estado», sus filas y sus meses, el proceso de análisis, las estancias, quién la lee, la app, «Cuando falla» y lo medido.
  - **6.6 Un campo, o una parte con filtro (tarea 283)**: limitar a un actor un campo o los registros de un filtro: los niveles, lo oculto como si no existiera, lo que aún se puede saber y «Cuando falla».
- **7. Lo que se queda como está, y por qué**: lo que el diseño no toca: las tablas de registros, `system.db`, las políticas, la Bandeja, el índice de búsqueda, «Correos».
- **8. Lo que no está medido**: lo que falta por medir de D1, D2 y D5 en el servidor real, los vectores y el audio, y una idea sin diseñar.
- **9. Decisiones (tomadas el 2026-12-01)**: las ocho decisiones, con lo que se eligió, un ejemplo y lo que no se tomó: el motor, las migraciones, el historial, la memoria, los choques, la retención, lo grabado de otros y qué ve otra persona.
- **10. Dónde se aparta de la dirección que vio el dueño**: los cambios frente a la primera dirección, cada uno con su punto DT o su apartado.
- **11. D7: la copia en el dispositivo (diseño del 2026-12-24, tarea 282)**: qué partes están construidas; el diseño va en sus apartados, 11.1 a 11.10.
  - **11.1 Lo que hay hoy (T-05)**: lo que las apps guardaban sin conexión antes de D7.
  - **11.2 Qué verá**: tabla de lo que pasa sin conexión, antes y con D7, lo que se dice al volver la red, y Ajustes → «Disponible sin conexión».
  - **11.3 Qué guarda cada dispositivo, y cuánto ocupa** (DT-41, DT-42): qué entra en la copia y qué no, en qué dispositivos, dónde se guarda, lo medido, el tope y quién puede leerla.
  - **11.4 Cómo se mantiene al día** (DT-43, DT-44): la ruta `GET /api/data/copy`, lo que pide y contesta, cuándo se pide, y cómo se olvida lo que ya no se puede leer.
  - **11.5 Leer y buscar sin red** (DT-45, DT-46): lo pendiente encima de la copia, decir lo que no está guardado, y cómo van «Buscar», las tablas y las cifras.
  - **11.6 Escribir sin red, y cómo se junta** (DT-47 a DT-49): `unsent.json` y `made-offline.json`, las filas nuevas y borradas, los choques, lo rechazado, el orden de envío y cómo se construyó.
  - **11.7 Trampas para quien lo construya**: lo que rompería los ficheros pendientes, los tres lectores que tienen, IndexedDB al cerrar y los hilos de Android.
  - **11.8 Volver a una versión anterior** (DT-50): qué pasa si vuelve atrás la app, el servidor, sus datos o la forma de la copia.
  - **11.9 Las partes, en orden** (DT-51, DT-52): las tres partes con sus pruebas, la copia al día con la app cerrada, lo guardado mientras llega lo del servidor, y «Cuando falla (D7)».
  - **11.10 Lo que queda fuera, y lo que no se sabe**: lo que no funciona sin red, lo que se pesó y no se tomó, y lo que falta por medir.
- **12. D6: compartir (diseño del 2026-12-30, tarea 372)**: por qué se separa en dar una respuesta, dar una colección y tener un aparato compartido, y su orden.
  - **12.1 Lo que se decidió después, y qué cambia en D6**: tabla de lo decidido desde el 2026-12-01 (permisos, historial, chat, automatizaciones, copia, claves) y su efecto en D6.
  - **12.2 Cómo lo hacen otros** (DT-55): Google Calendar, Notion, Immich y 1Password; y D6b, «Cuándo estás libre», con su «Cuando falla».
  - **12.3 D6c: una colección con alguien** (DT-56, DT-57): la colección se queda en el almacén de su dueño, el nivel con que la abre otra cuenta y cómo queda lo que esa persona escribe.
  - **12.4 Cómo entra otra persona, y D6a** (DT-53, DT-54): la cuenta y la red privada que necesita, lo que otra cuenta no encuentra, lo que es solo de quien lleva el servidor, y «Cuando falla (D6a)».
  - **12.5 D6d: los dispositivos de la cuenta, y uno compartido** (DT-58, DT-59): los niveles de confianza de un aparato, y por qué no se construye uno que miren varios.
  - **12.6 Sin comprobar**: lo que falta por probar de D6: el modelo, compartir una máquina de la red, lo leído de otras aplicaciones y la zona horaria.

**Propuesta del 2026-12-01, con las decisiones tomadas ese mismo día (§9). Construidas las fases D1 (ficheros), D2
(historial), D3 (varios escritores), D4 (actores y permisos), D5 (observaciones), D6 (compartir)
y D7 (la copia en el dispositivo); un dispositivo que miren varios no se construye (§12.5)** (§6). Ninguna empieza sin
su tarea en la cola. Sale de la tarea 177 (el análisis) y de sus dos medidas: la 176 (qué pesa el almacén real) y la 178
(dónde guardar observaciones; `docs/rendimiento.md`, «Dónde guardar las observaciones»).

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
cada fase relee las de su fila y lo dice en su PR (skill `change-cycle`, paso 3).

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

- **DT-30** (sin fase) · Un equipo cuyos datos no son de nadie en particular es un espacio aparte, con su base y su
  carpeta. Compartir una colección con alguien no lo necesita: se queda donde está (DT-56, §12.3).
- **DT-31** (D6c, hecho) · Con quien se comparte tiene un nivel por colección (§4.5). Su asistente y sus
  automatizaciones no llegan a ella. Cuando lleguen, será con el menor de los dos niveles, el suyo y el de su dueño, y sin
  leer lo que el dueño de la colección tiene cerrado a la IA.
- **DT-32** (D6c, hecho) · Un enlace se guarda con su origen. Lo que un registro compartido señala fuera de lo
  compartido no se enseña ni se nota. En esta versión ningún campo que enlace o lleve un fichero se comparte.
- **DT-33** (D6c, hecho) · Una serie marcada «de otras personas» (mensajes ajenos, audio con otras voces) y lo que
  se derive de ella no se comparten (decisión 7). Hoy no se comparte ninguna serie, marcada o no.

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
  se mide con el volumen del dueño antes de publicarse (A-15). Los cambios se leen de uno en uno, y ninguno se queda
  dos veces en memoria, como está en `ops` y ya leído: la historia de un texto de 95 KB cambiado 400 veces pedía más
  de 200 MB de los 256 del servidor y ahora pide unos 110 (tarea 382).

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
- **DT-34** (D7, hecho) · Un dispositivo guarda una copia de las colecciones que se elijan, pide «los cambios
  desde N» y manda sus escrituras pendientes con el número que vio; lo que contesta el servidor manda, y lo pendiente
  se rehace encima. La cola de capturas de hoy es su primera forma. Observaciones y ficheros no van por ahí: se piden
  por tramo de tiempo y por huella. Su diseño, en §11.
- **DT-35** (D7, hecho) · Cuando un actor pierde un permiso, el servidor le dice a su copia que olvide ese
  ámbito, y la lista «desde N» deja de dárselo (DT-44); lo pendiente de enviar se queda con su motivo (DT-49).

### 4.5 Actores y permisos

- **DT-19** (D4, hecho) · Persona, asistente, automatización, conexión y sistema son filas de una tabla de
  actores, cada una con su nombre y su dueño; cada cambio cita la suya. Los cinco textos de hoy se convierten.
- **DT-20** (D4, en parte) · Un permiso es (actor, ámbito, nivel). El ámbito es un espacio, una colección, un campo,
  una serie o un filtro (un campo o un filtro, desde la tarea 283: §6.6); los niveles van en orden: nada, sabe que existe, lee, propone, escribe, administra. Lo que
  hoy ven los modelos (`ai_access`, `zones`, `ai_rules`) se traduce a estas filas sin cambiar lo que ve cada uno: una
  prueba compara antes y después, colección por colección. Falta el nivel de espacios (D6), que aún no existen. El de las
  series, §6.5; el de un campo o de una parte con filtro, §6.6.
- **DT-21** (D4, hecho) · Lo que declara una automatización o una extensión se recorta por su permiso: vale el
  menor de los dos. El motor de políticas sigue decidiendo cada llamada (A-01); el permiso es el suelo, no lo
  sustituye.
- **DT-22** (D4, hecho) · Lo derivado hereda el permiso más estricto de aquello de lo que sale: ni la búsqueda ni
  un resumen ni una suma enseñan lo que el actor no puede leer.

«Propone» ya existe (la Bandeja); para una persona de un equipo es «comenta». La escalera es la misma para todos.

### 4.6 Observaciones

Una **serie** es un flujo de observaciones de un origen: «ubicación del móvil», «batería del portátil», «mensajes de
tal fuente». Se llama serie y no flujo porque «flujo» ya es otra cosa en Boni.

- **DT-23** (D5, hecho) · Una serie se define como datos, igual que una colección: sus columnas, su origen (un
  actor), sus interfaces, su etiqueta y su retención. Sus filas solo se añaden; cada una lleva su instante y un
  número, y subir dos veces la misma no la duplica.
- **DT-24** (D5, hecho) · El mes abierto vive en el SQLite del espacio y los cerrados en un Parquet por serie y mes,
  ordenado por instante. Un mes se cierra tres días después de acabar; lo que llegue más tarde espera en el SQLite y el
  mes se vuelve a cerrar con ello (§6.5: por qué no un fichero aparte).
- **DT-25** (D5, hecho) · Las preguntas sobre meses cerrados corren en un proceso aparte con su propio tope de
  memoria, que arranca cuando hace falta y se va cuando no; si se cae, el servidor sigue. Lo reciente lo lee el
  servidor de su SQLite.
- **DT-26** (D5, hecho) · Las observaciones se borran por serie y tramo de tiempo: primero a la papelera (30
  días, se deshace), después se rehace el fichero del mes sin ellas. Los sitios con nombre se olvidan aparte, y se pregunta (§6.5). La retención por niveles la aplica el sistema al
  compactar, y cada vez queda dicho como un cambio (qué serie, qué tramo, qué regla).

Medido (tarea 178, cinco años inventados): Parquet ocupa un tercio (503 MB frente a 1.650), las preguntas de cinco
años tardan 0,1–0,2 s sin parar el servidor (en SQLite, 0,5–2 s parándolo) y lo reciente es diez veces más rápido en
SQLite. Añadir retrasa una lectura 6–16 ms como mucho.

### 4.7 Interfaces: el puente

- **DT-27** (D5, hecho) · Una serie declara interfaces como una colección (un papel, una columna). A las tres de
  hoy se suman «Lugar» (latitud, longitud, precisión) y «Personas» (quién). Una pregunta por interfaz («todo lo
  fechable entre A y B») devuelve juntos registros y observaciones, solo lo que quien pregunta puede leer.
- **DT-28** (D5, hecho) · Promover una observación, o un tramo, crea un registro que dice de dónde viene («¿De
  dónde viene?») y se lleva lo que necesita: sigue valiendo cuando lo crudo caduque.
- **DT-29** (D5, hecho) · Lo derivado vive en su propio fichero, no entra en la copia y nunca es la única copia de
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
- análisis: límite de DuckDB, un octavo del tope del servidor, entre 256 MiB y 1 GiB, y el tope de su proceso una vez y
  media ese límite (su límite no cubre todo lo que reserva);
- el resto, un octavo de `B` como mínimo, sin asignar: es la caché del sistema.

| B | Servidor | Análisis (límite / tope) | Libre |
|---|---|---|---|
| 512 MiB (hasta el 2026-12-01) | 512 MiB | no cabe | 0 |
| 1 GiB | 512 MiB | 256 / 384 MiB | 128 MiB |
| 2 GiB | 1 GiB | 256 / 384 MiB | 640 MiB |
| **4 GiB** (un cuarto de la suya) | 2 GiB | 256 / 384 MiB | 1,6 GiB |
| 8 GiB | 2 GiB | 256 / 384 MiB | 5,6 GiB |

**Recomendación para su máquina: un cuarto.** El servidor, a 2 GiB: su almacén entero cabe en caché, hoy y más aún
tras D1 y D2. Con D5, el análisis suma hasta 384 MiB solo mientras corre. En el peor momento son 2,4 de 16 GiB;
lo normal, menos de 1. Por encima de eso, con su volumen, no se gana nada que se vea. Construida, D5 cabe en los 2 GiB de
hoy (§6.5): el análisis toma 256 MiB, y su proceso se corta a los 384.

**Lo que hay** (decisión 4): el servidor ya tiene su tope en 2 GiB, la primera mitad de esa recomendación. El cuarto
entero no está decidido, y D5 no lo ha necesitado. El tope por sí solo no agranda la caché de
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
| **D5** Observaciones | Series, meses, el proceso de análisis, interfaces en las series, retención, promover; lo derivado aparte | Una primera serie (la elige él al abrir la fase) sale en el día junto a sus eventos; en Privacidad, cuánto se guarda de ella y un «borrar este tramo» | en main |
| **D6a** Otra cuenta en el servidor | Lo que es de una cuenta y lo que es de la máquina (§12.4) | Otra cuenta no encuentra nada suyo, no gasta sus claves de IA y no ve ni puede empezar la actualización del servidor | en main |
| **D6b** Cuándo está libre | Una respuesta sobre su tiempo, sin dar sus datos (§12.2) | Pide cuándo puede quedar la semana que viene, ve el texto tal como saldrá y lo envía él | en main |
| **D6c** Una colección con alguien | Un nivel para otra persona, y quitárselo (§12.3) | Comparte una colección con una segunda cuenta y los dos la cambian; lo demás suyo no lo ve la otra | en main |
| **D6d** Los dispositivos de la cuenta | Verlos y cerrar la sesión de uno; el que miran varios no se construye (§12.5) | Pierde el móvil y cierra su sesión desde el ordenador | en main |
| **D7** Copia en el dispositivo | La copia local y su sincronía | Abre la app sin red, busca y edita; al volver, lo suyo entra mezclado por campo (diseño: §11) | en main |

D3 necesita D2; D4, D3; D7, D3 y D4. D5, D6 y D7 no dependen una de otra. Van D5, D7 y D6 (2026-12-24; D6 en cuatro partes desde
el 2026-12-30, §12): pidió antes
recoger que compartir, y mientras haya una sola cuenta la copia sin red le sirve cada día y compartir no.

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
0,2 s. Ningún tramo retuvo el bucle más de 50 ms (aparte, el primero tras cada vuelco del WAL espera además al disco,
A-60: en el CI, hasta 0,2 s; tarea 321) ni pasó de 370 MB de memoria. Una escritura cuesta unos 0,3 ms más que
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
  conserva su nivel si el paquete se quita y se trae de vuelta. Instalado de nuevo, es otra, y nace con los niveles que
  tenía la de antes del mismo nombre, en un paquete del mismo nombre (tarea 283). La copia que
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
  todas las herramientas, y las que cuentan qué automatizaciones y extensiones hay no la nombran. Ni al crear o renombrar
  otra con su nombre se le dice que está cogido: quedan dos con el mismo (tarea 283).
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

### 6.5 D5: lo que Boni recoge solo

**La primera serie**: «Dónde has estado», la ubicación del móvil. Es la recomendada al abrir la fase, y la forma no depende
de ella: otra serie es otra entrada de datos en `KNOWN` (`apps/server/src/observations/service.ts`), quien la recoja y, si
no dice dónde, cómo se dibuja: la franja y `timeline` solo enseñan series con «Lugar».

**Las filas** (`packages/store/src/observations.ts`; tablas `obs_series`, `obs`, `obs_months`, `obs_cuts`). Una serie es una
fila con sus columnas, su origen, sus papeles, su etiqueta (propia, sensible) y su retención. Cada observación lleva su
instante y un número; el par no se repite, así que un móvil que reenvía lo que no supo si había llegado no duplica nada.

**Los meses.** A los tres días de acabar un mes, el proceso de análisis lo escribe en un Parquet ordenado por instante, que
entra como un fichero más del almacén (D1): por su contenido, en la copia diaria y en la recuperación. Después se quitan las
filas del SQLite, por tandas. Lo que llega tarde (un móvil sin red) espera en el SQLite, se lee igual, y el mes se cierra otra
vez con ello.

**El proceso de análisis** (`observations/analysis.ts` y `analysisProcess.ts`). DuckDB corre fuera del servidor, arranca con la
primera pregunta sobre un mes cerrado y se va al minuto sin ninguna. Su límite sale del tope del servidor (DT-07): un octavo,
entre 256 MiB y 1 GiB; el proceso se corta a una vez y media, y también la pregunta que tarda demasiado. Si se cae, esa
pregunta falla, el servidor sigue y la siguiente arranca otro.

**Lo derivado** (`segments.ts`, `derived.ts`). De los puntos salen estancias (a menos de 150 m durante diez minutos o más) y
trayectos entre ellas, en `users/<id>/derived.db`. No entra en la copia; `restore` lo quita y el servidor lo rehace. Si no se
sabe nada durante doce horas, la estancia acaba ahí y ningún trayecto cruza el hueco. Si se borran los puntos de un tramo,
sus estancias se van con él, y los sitios que él marque al borrarlo.

**Los sitios con nombre** (D-179, tarea 425) no son de ninguna serie: son una lista de la cuenta (tabla `places`), que las
estancias leen para llamarse así y que las situaciones usan (`situaciones.md` §4.1). Hay sitios aunque «Dónde has estado»
no se haya encendido nunca.

- **Al borrar un tramo**, la app enseña en qué sitios con nombre estuvo entonces y pregunta cuáles olvida también; ninguno
  viene marcado. Los que no marca se quedan para siempre, haya o no
  estancias allí. Los marcados dejan de verse al momento, esperan en la papelera con el tramo, vuelven con «Recuperar» y se
  van con él a los 30 días. Una app de antes no pregunta, y entonces vale la regla de antes: pasados los 30 días se va el
  nombre del sitio donde ya no queda ninguna estancia. Uno que él añadió estando allí, sin estancia, no se va por esa regla. Al exportar no van los que esperan en la papelera: en otra cuenta, el tramo se recupera sin ellos.
- **La mudanza** (`placesMigration`) saca los nombres de la serie la primera vez que se abre el almacén. No quita nada de
  donde estaban: la serie sigue llevando una copia de la lista, que el servidor nuevo mantiene al día y no lee.
- **Volver a un servidor anterior** funciona por esa copia: conserva los sitios y sus nombres, y no sabe de situaciones. Lo que él
  cambie allí (un nombre, uno nuevo, uno olvidado) entra en la lista al volver al servidor nuevo. Hay una excepción: si ya
  hay un tramo borrado para siempre, aquel servidor también olvida por su cuenta los sitios sin estancias, y no se puede
  saber quién fue; los que él añadió estando allí, o dijo que se quedaban, vuelven. Si nunca hubo una
  serie, el servidor anterior no enseña los sitios, y siguen ahí a la vuelta. Un tramo borrado con sus sitios sigue borrado; si
  allí se recupera, los sitios vuelven con el servidor nuevo.

**Quién lo lee.** Cada serie tiene lo que ven los modelos, como una colección, y cada asistente su nivel en ella (DT-20). La
herramienta `timeline` del MCP contesta por interfaz: lo que hay entre dos días, de los calendarios, de las colecciones con
día y de las series, solo lo que ese asistente puede leer. Las rutas de la app solo las usa un dispositivo personal de su
cuenta, y ninguna está en la entrada pública.

**En la app.** En Ajustes → Privacidad, «Lo que Boni recoge solo»: encender y apagar, cuántos apuntes hay y desde cuándo, qué
ve la IA, cuánto se guarda, «Borrar un tramo» y los tramos borrados con «Recuperar». En Boni Calendar, una franja a la
izquierda de cada día, junto a los eventos: un bloque por estancia y una línea por trayecto. Al tocar uno se le pone nombre al
sitio o se convierte en un evento.

**Elegido al construirlo** (fácil de cambiar):

- **El mes abierto va en el almacén de la cuenta, no en un SQLite suyo.** Añadir, cerrar y borrar son así una transacción, y
  la copia y la recuperación llevan las filas y los registros del mismo momento. Lo que llega tarde tampoco va a un fichero
  aparte: sería una tercera forma de leer un mes para lo que son unas horas de un móvil sin red.
- **Para la IA, una serie no existe hasta que él lo diga** («Restringida»). El nivel es de toda la serie: la ve o no la ve.
  A un asistente solo se le puede quitar.
- **Se guarda todo** (decisión 6) hasta que él elija menos meses. Elegir menos borra los puntos de los meses que sobran y deja
  sus estancias y trayectos; no se deshace, así que se pregunta dos veces.
- **Se enciende solo desde el móvil que recoge** y se apaga desde cualquier sitio (sus ajustes, en el servidor, no encienden: contestan un no). Recoge uno: encenderlo en otro móvil para el
  primero.
- **Las estancias no son eventos.** No se arrastran, no avisan, no se buscan ni ocupan sitio: la franja se oculta en cada
  dispositivo, y ninguno la guarda en disco. La semana del móvil (una lista) y el mes no la llevan.
- **Los sitios no se buscan en ningún servicio de mapas**: se llaman como él los llame, y hasta entonces «Estancia». Preguntar
  fuera diría a otro dónde está.
- **Un evento hecho de una estancia es un registro normal**: «¿De dónde viene?» dice la serie y el tramo, hereda su etiqueta
  sensible y sigue ahí cuando los puntos se borran. En su «Lugar» va el nombre del sitio y nunca sus coordenadas, porque el
  evento lo puede leer quien no puede leer la serie; a los modelos no se les dice de qué serie sale.
- **Un punto cada cinco minutos**: es lo que se pide al sistema, y nunca se guardan dos a menos de dos minutos, con la mezcla de señales que el sistema ya tiene. Con la app cerrada Android los
  da más separados: lo que hace falta para una estancia de diez minutos, no para dibujar un camino.
- **La exportación** lleva la carpeta `observaciones/`: `series.json`, cada mes y lo que aún está abierto. Un tramo borrado
  hace menos de 30 días puede seguir dentro de su mes; `series.json` lo dice y al importar se borra otra vez. Una serie
  importada llega apagada, y una que ya está no se toca.

**De fuera** (T-05). Estancias por distancia y tiempo (*stay points*, Li y otros, 2008), con
su trampa conocida: un punto malo parte una estancia, así que hacen falta tres seguidos, o cinco
minutos, para salir de ella. Parquet por mes y no por día, porque muchos ficheros pequeños son la trampa de los lagos de datos.

**Cuando falla (D5):**

- **Límites**: 5.000 filas por envío, 40 columnas y 500 sitios con nombre por cuenta. La app pide como mucho 400 días de una
  vez. En el móvil esperan hasta 20.000 puntos (más de dos meses); después se pierden los más viejos.
  Con 500 sitios con nombre, el siguiente no se guarda y se dice; hay que vaciar otro.
- **Errores**: sin memoria para el análisis, o con un fichero dañado, el mes se queda sin cerrar y se intenta más tarde: las
  filas no se quitan hasta que el Parquet está entero. Privacidad dice «Ahora no se ha podido leer lo guardado». Una fila que
  el servidor no acepta se descarta sola, sin parar a las demás. Un mes que falla no para a los otros, y mientras se exporta
  la cuenta no se cierra ninguno.
- **Reloj**: con el del servidor atrasado, los puntos del móvil que aún no han llegado para él esperan en el móvil (425), sin
  parar a los de antes; se quitan solo si también el reloj del móvil dice que están por venir. Un móvil cuyo reloj vuelve a su
  primer día no pierde lo que esperaba, y no apunta nada con esa fecha. La retención sigue al reloj como la papelera, un día por mirada como mucho.
- **Conflicto**: dos móviles no recogen a la vez: al que ya no recoge se le dice y se para. Un tramo borrado sigue borrado
  aunque el móvil reenvíe sus puntos; mientras está en la papelera, los que llegan tarde
  se guardan sin verse, y vuelven si se recupera. La papelera cuenta tiempo visto pasar, como mucho un día por mirada: un reloj adelantado
  no la vacía.
- **Vacío**: sin ninguna serie no hay franja ni fila en el calendario, y Privacidad dice desde dónde se enciende. Con un
  servidor anterior no sale nada de esto.
- **Móvil**: sin permiso, no se enciende y se ofrece abrir los permisos. Si solo se permite mientras se usa Boni, se recoge
  solo entonces y se dice. Sin red, los puntos esperan en el móvil. Al cerrar sesión, o al apagarlo desde otro sitio, el móvil
  deja de recoger y borra lo que esperaba. Si al volver a entrar el móvil tiene otro nombre, se lo dice al servidor, que lo
  acepta solo si seguía encendido y era ese móvil. Apagado sin red desde el móvil que recoge, para igual, y se dice que
  falta decírselo al servidor. Con su sesión cerrada desde el servidor no apunta nada hasta que se vuelve a entrar. Si se le
  quita la ubicación exacta, tampoco. Nada de antes de encenderlo se guarda.
- **Lo que no se deshace**: un tramo borrado se recupera durante 30 días. Pasados, se rehace el mes sin él; las copias diarias
  hechas antes lo conservan hasta que caducan, y la app lo dice. Poner nombre a un sitio o crear un evento de una estancia no
  llevan «Deshacer»: el nombre se cambia o se vacía donde se puso, y el evento se borra como cualquier otro.
- **Lo que se cuenta de más**: un punto repetido que llega con su mes ya cerrado suma en «apuntes» hasta que el mes se cierra
  otra vez; en las estancias no se nota.

**Medido** (contenedor de pruebas, 300.000 filas en el mes abierto, tres años de puntos cada cinco minutos): añadir 5 filas,
0,4 ms; leer 5.000, 9 ms; saber qué ha cambiado, 12 ms; contar lo que ocupa, 134 ms, que solo se pide al abrir Privacidad.
DuckDB arranca en la imagen del servidor (Alpine).

### 6.6 Un campo, o una parte con filtro (tarea 283)

**Qué es.** Una fila más de permisos, de un actor en una **parte** de una colección (`packages/store/src/parts.ts`, tabla
`grant_parts`, en la misma vista `permissions`): un campo (o el texto de la página), o los registros que cumplen un filtro,
el mismo de las vistas y de «Partes con otro nivel». Tres niveles: «nada», «lee» y «propone». Una parte solo quita: vale el
menor de ella y del nivel de la colección, y entre varias, el menor (D-100). Vale también en las colecciones que tiene
dentro. Nadie tiene ninguna hasta que el dueño la pone.

| Nivel de la parte | Un campo | Los registros de un filtro |
|---|---|---|
| Nada | Para quien la tiene, la columna no existe | Esos registros no existen |
| Lee | Lo lee; escribir en él se rechaza | Los lee; cambiarlos, crearlos así o dejarlos así se rechaza |
| Propone | Un cambio suyo espera en la Bandeja | Cambiarlos, crearlos así o dejarlos así espera en la Bandeja |

**Lo oculto no está.** En vez de repasar cada herramienta, quien tiene algo oculto recibe el almacén sin ello (`access.as`,
`seenBy`): sin la columna en el esquema, sin el valor en el registro, sin el registro en las listas, y una relación que lo
nombraba, sin él. Lo que se hace con ese almacén (una búsqueda, un filtro, una suma, una gráfica, una función, un error)
no puede contarlo. Cada manera de leer el almacén está en una lista (`WAYS`) que dice si es sin lo oculto, si no dice nada
de lo guardado o si está cerrada: una nueva no compila hasta que alguien lo elige. Lo que mira el almacén entero (el
diario de las ejecuciones, la Bandeja, los cambios recientes, las páginas) se compara aparte, y lo que no se puede separar no se
da: una cifra de una página que usa un campo oculto no se le dice, en vez de decirle otra.

**Los registros de Boni** (`ownRecords.ts`) cuentan de lo oculto y el dueño no puede limitarlos uno a uno: una respuesta de
Boni dice lo que leyó con los niveles del dueño, el manifiesto de una extensión nombra los campos que lee, y un bloque de
una página, sus campos y las condiciones de su filtro. Para quien tiene algo oculto, un campo, unos registros o una
colección entera, las conversaciones, los turnos y las extensiones no están al leer ni al buscar, y de una página los
bloques que nombran algo oculto se quedan en su tipo. Las herramientas de extensiones y de páginas siguen como estaban.

**Cómo se prueba.** Dos copias del mismo almacén que solo se distinguen en lo oculto (el valor de un campo, que el campo
exista, el texto, unos registros) contestan lo mismo, palabra por palabra, a unas 90 llamadas de un asistente; y un registro
oculto contesta lo mismo que uno que nunca existió (`apps/server/src/accessParts.test.ts`). Lo mismo en el almacén, con sus
lecturas (`parts.test.ts`). Es la prueba que hay que ampliar con cada herramienta nueva.

**Para cada uno:**

- **Asistente conectado**: «nada», «lee» o «propone». Con alguna parte limitada no cambia las columnas de la colección
  («escribe» como mucho): añadir, quitar o convertir una diría de la que no ve. La lista de Privacidad lo dice: «Ahora:
  Escribe, porque tiene partes limitadas».
- **Automatización**: lo mismo. Un paso que nombra un campo oculto falla con el mensaje de siempre («No tiene permiso en esa
  colección»), porque es del dueño y debe saberlo; a un asistente que la prueba se le dice que ese campo no existe. No
  empieza por un cambio de un registro o de un campo ocultos.
- **Extensión**: «nada» o «lee». Una función que declara un campo oculto no se ejecuta; un registro oculto no le llega.
- **Correo**: «nada». Un campo oculto se queda sin escribir; un correo que cumple el filtro no se guarda, se queda en el
  buzón y no se vuelve a mirar. Lo que identifica al mensaje no se puede ocultar: sin ello llegaría dos veces.
- **El asistente de Boni** no está aquí: lo suyo es lo que ven los modelos, que ya va por partes.

**Quien tiene límites no se los quita.** La clave de un asistente solo sirve para el MCP, donde ninguna herramienta cambia un
permiso: la ruta de Privacidad le contesta 403, también a una clave creada sin alcance en cuanto la usa un asistente
(A-10).

**Lo que se mueve lleva sus límites.** Duplicar una columna, convertirla, reorganizar una colección, sacar una de dentro de
otra limitada, duplicar una automatización o instalar otra vez un paquete no abren nada: la parte va con lo copiado. La
exportación las lleva y la importación las repone. También las reglas de los modelos («Partes con otro nivel», tarea
303). Al importar sobre una cuenta que ya tenía algo elegido, manda lo elegido allí: una regla que cierra se añade; una
que abriría una parte de lo que allí se había cerrado, no. Todo límite que la exportación tenía y la cuenta no tiene
después se dice al final, uno a uno («NOT LIMITED HERE»), y de una exportación de antes de la 303 se dice que no trae
las reglas de los modelos.

**Elegido al construirlo** (fácil de cambiar):

- El título no puede estar en «nada»: un registro sin título no es nada que enseñar. Para eso está el nivel de la colección.
- No hay «sabe que existe» para una parte: diría cuántos registros hay y qué filtros cumplen.
- Si se borra la columna de un filtro, se convierte en otro tipo o pierde la opción por la que pregunta, la parte vale para
  todos los registros hasta que el dueño cambie esa condición o la quite: cierra de más, nunca de menos. Para saberlo, cada parte guarda
  el tipo que tenían sus columnas cuando se puso. La lista lo dice («Una columna suya ha cambiado: limita todos los
  registros…»). Una columna en la papelera cuenta como borrada: un registro nuevo ya no puede decir lo que el filtro
  pregunta. Si sale de la papelera, o se deshace el cambio, la parte vuelve a ser la que era. Convertirla otra vez a mano,
  o volver a crear la opción con el mismo nombre, no basta: los registros ya no guardan lo que guardaban. Por eso, un
  cambio de la columna que cambió algún valor deja su marca en el tipo guardado, y solo la quitan su «Deshacer» o cambiar
  esa condición. Así tampoco se abre un filtro como «no está vacía» al quitar una opción que no nombra.
- Las reglas de los modelos («Partes con otro nivel», `docs/nucleo.md` §7) hacen lo mismo desde la tarea 298. Una regla que
  cierra más que la colección vale entonces para todos sus elementos; una que abre una parte de una colección cerrada no
  abre ninguno, y si limitaba lo que otra regla abre, lo sigue limitando. La ventana de las reglas lo dice debajo de cada
  una. Cambiar su nivel u otra de sus condiciones no la arregla: hay que cambiar esa condición o quitar la regla. A las reglas de antes se les apunta el
  tipo de sus columnas al abrir el almacén; si preguntan por una opción en una columna que ya no es una lista, o por un
  registro en una que ya no enlaza, se dan por cambiadas. Lo mismo si piden algo que su columna no puede responder
  (`ruleFits`, tarea 303): «contiene» en un número, «mayor que» en un texto, un número comparado con una palabra, una
  fecha que no lo es, una casilla «sin marcar» en un texto. **Lo que no se puede distinguir:** una regla de antes de la
  298 cuya condición se lee bien en los dos tipos, «está vacía» o «no está vacía», o «es 7» en un texto que fue número.
  Esa sigue valiendo como se lee hoy; quien convirtió una columna antes de esa versión tiene que mirar sus reglas.
- Cambiar la condición de una regla privada pide desbloquear, como bajarle el nivel o quitarla (tarea 303): lo que deja
  de cumplirla pasa al nivel de la colección.
- Un filtro en «lee» o «propone» que pregunta por un campo oculto para el mismo actor, o por una relación con una
  colección donde tiene registros ocultos, vale también para todos los registros: si no, qué registros rechazan un cambio
  diría lo que guarda ese campo, o cuáles enlazan con lo oculto. La lista lo dice.
- De una automatización que usa una colección con registros ocultos, un asistente no ve cuántos cambios hizo ni su
  tarjeta en la Bandeja: puede haber una por cada registro.
- En la respuesta por días del MCP (`timeline`), a quien no ve algún campo de una colección del calendario sus registros se
  le dicen por el día y la hora que sí ve, sin sus repeticiones: dónde los pone el calendario del dueño diría lo oculto.
  El día y la hora son los de aquí, como en el calendario: los de la zona del evento, si puede leerla, o la de su calendario
  (tarea 414). Lo que ningún calendario tiene, porque su condición lo deja fuera o porque está en una colección dentro de otra
  cuyo calendario no se reparte, se dice por sus propios campos, a quien sea. La condición se mira con lo que puede leer
  quien pregunta: un enlace a un registro oculto es, para él, uno vacío.
- Un calendario separado por una relación tiene uno por cada registro de la otra colección, con su título. A un asistente, y a
  los modelos del chat, solo se le nombran los de registros que lee enteros: ni los ocultos, ni los de una colección
  o una regla cerradas a la IA, tampoco si la conversación los nombró antes de cerrarla (tarea 414). Si no queda ninguno que
  nombrar, sale el calendario sin separar, para que el dueño pueda pedir que se junte o se quite. El color de uno nuevo se
  elige entre los libres de los que se le nombran: saltarse uno diría que hay más. El dueño los tiene todos en Boni Calendar.
- De un registro que estuvo oculto y ya no lo está, su historial no enseña lo que tenía entonces.
- Una propuesta de un asistente sobre lo que ya no puede ver deja de salir en su Bandeja; en la del dueño sigue.
- Una propuesta que espera se lee con las reglas del registro que sería (D-175, `wouldBe.ts`): si al aceptarla quedaría
  uno que una regla cierra a los modelos, o lo es ya el que cambia, no se le dice a otro asistente, ni a los lectores de
  correo ni a la «Revisora»; la conversación sabe a lo sumo que espera una, sin su título. El asistente que la hizo la
  sigue viendo, salvo la que cambia un registro que ya no puede leer (el punto de antes). La que nombra un registro, una
  colección, una columna o una opción que ya no se encuentra cuenta como cerrada donde haya algo cerrado; de una ya
  decidida cuentan también lo que se corrigió al aceptarla y lo que se guardó. De una tarjeta que pide varios registros solo se dice cuántos, como hasta ahora.

**Lo que aún se puede saber**, y por qué se deja:

- Que **algo** ha cambiado en la cuenta: el número de la última operación y los totales de `server_measures` suben con cada
  escritura, de quien sea. Quitarlo rompería «los cambios desde N».
- Que un registro visible cambió, y cuándo, aunque lo cambiado sea un campo oculto: su versión es la que impide pisar a otro.
- Que algo está limitado, y a veces en qué colección: un cambio suyo se rechaza, la conciliación del banco se le niega, no
  puede cambiar las columnas, una extensión no se ejecuta o faltan los números de una ejecución. Al crear una colección,
  que hay alguna que no conoce (su clave lleva letras al azar). Nunca lo que guarda.
- Qué condición tiene un filtro en «nada», probando a escribir: un cambio que dejaría el registro dentro se rechaza. Se
  aprende la condición, que es del dueño, y no qué registros hay en ella ni cuántos. Si la condición misma es delicada, es
  mejor ocultar el campo, o la colección.
- Lo que el dueño escribe en un sitio visible: una nota que cuenta lo que hay en un registro oculto sigue contándolo, y
  un recuerdo de «Lo que sé de ti» también.
- Qué registros cierra una regla de los modelos («Partes con otro nivel») que pregunta por un campo oculto: la regla mira
  el registro entero, porque es del dueño y vale para todos. No se dice cuál es la regla ni qué pregunta.
- Cuánto tarda una búsqueda: los registros ocultos que tienen esas palabras se miran antes de dejarlos fuera, unas
  cincuenta millonésimas de segundo cada uno. Solo con miles se nota, y dice que hay muchos, no cuáles.

**Cuando falla:**

- **Límites**: como mucho 20 condiciones por filtro, las de las vistas; con más no se puede guardar y se dice. Con miles de registros, buscar con algo oculto mira
  otra vez los que encuentra, sin lo oculto.
- **Errores**: si el servidor no guarda una parte, o no hay red, la lista sigue como estaba, lo dice, y lo que se estaba
  eligiendo sigue en el formulario. Cerrarlo a medias no guarda nada. Un filtro que ya
  no se entiende cierra todos los registros. Uno que esta versión de la app no sabe pintar se dice así, y solo se puede quitar o
  cambiar de nivel.
- **Conflicto**: se lee en cada llamada y en cada paso, como el nivel de la colección. Cambiada en dos dispositivos, vale la
  última, y cada uno lo ve al cambiar algo o al abrir Privacidad. No es un cambio de los datos, así que no se deshace
  con «Deshacer»: se quita o se cambia ahí mismo. Volver a un servidor anterior a este conserva los niveles de las colecciones pero no sabe de las partes: mientras
  corra, no limitan, y las reglas de los modelos vuelven a leerse sin mirar si su columna cambió. Al volver a este siguen donde estaban; lo que el anterior haya copiado mientras tanto (una columna o una
  automatización duplicada) no lleva los suyos.
- **Vacío**: sin ninguna parte, el botón dice «Partes…» y nada cambia para nadie; tampoco lo que tarda.
- **Móvil**: el mismo diálogo a pantalla completa, con cada parte sobre sus controles.

## 7. Lo que se queda como está, y por qué

- **`entities`, `types`, `links`**: 14 MB; lo lento ahí se arregla con índices (A-47), no con otra forma. No hay caso
  para tablas por colección.
- **SQLite, un escritor por espacio, WAL**: con una persona y sus agentes sobra. Lo que para el servidor son las
  lecturas y las copias largas (tareas 173 y 174), y esas se van al proceso de análisis, a índices o a D1.
- **`system.db`** (D-02): desde D6c dice con quién comparte cada cuenta (`shares`); nada de lo que hay dentro.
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
- D5: DuckDB en el procesador y el disco de su servidor (en su imagen arranca: §6.5); el servidor real y DuckDB a la vez;
  buscar texto y cercanía con índices. Cuántos puntos da de verdad su móvil con la app cerrada, y cuánta batería gasta.
- Vectores (memoria y disco), audio (volumen real, dónde se transcribe), el tamaño de una copia local en el móvil.
- Candidato sin diseñar: lo que Boni anota de sí mismo (llamadas a modelos, accesos de la auditoría, pasos de las
  ejecuciones) solo se añade y crece con el uso: encaja como series. No entra en D5: es otra tarea.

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
   decisión suya, y D5 no la ha necesitado: su análisis cabe en lo que hay (§6.5). Sin
   verificar: que un despliegue conserve el tope, y que con él algo vaya más rápido (§8).
   *La otra salida*: quedarse en 512 MiB, con lo que D1 a D4 funcionan igual y el análisis de D5 no cabe holgado.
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

## 11. D7: la copia en el dispositivo (diseño del 2026-12-24, tarea 282)

Están construidas las tres partes (§11.9): leer y buscar (tarea 284, D-104), crear, borrar y juntar (tarea 305,
D-106) y al día sin abrirla (tarea 322, D-110; en un móvil de verdad, sin probar). Se apoya en la mezcla de D3 (§6.3) y en los niveles de D4 (§6.4), los dos en main. Va al final
y no en §6 porque se escribió mientras se construían otras fases. Desarrolla DT-34 y DT-35 (§4.4).

### 11.1 Lo que hay hoy (T-05)

Sin conexión, Boni ya guarda lo que se **escribe**, pero casi nada de lo que se **lee**:

- Se queda en el equipo y se envía solo lo escrito en una página, una nota o una propiedad (`unsent.json`; D-65, D-68,
  D-76, D-77, D-83), una página nueva (D-70) y las capturas (`queue.json`).
- Se abren la última página y los últimos datos de las gráficas. Una colección, una fila, otra página o «Buscar» dicen
  «Sin conexión». Crear o borrar una fila dice «Sin conexión: no se ha hecho nada».
- Los filtros, los grupos y el orden de una tabla ya se calculan en la app (`matchesFilters`). Las tablas y las cifras
  de una página las calcula el servidor con código puro de `packages/views`, que la app también puede usar.
- El servidor ya sabe decir qué cambió desde N (`changedRows`, `GET /api/data/changes`): sin los textos, hasta 2.000
  cambios, y «léelo todo otra vez» si cambió una columna de cualquier colección.
- Boni Calendar tiene su propia copia y su propia cola (`apps/calendar-web/src/remote.ts`, `serverWriter.ts`).

D7 añade la mitad que falta, leer, y completa la de escribir (crear y borrar). No cambia cómo viaja lo que ya viaja.

### 11.2 Qué verá

En Boni para el ordenador y en Boni Android, sin tener que activar nada:

| Sin conexión | Hoy | Con D7 |
|---|---|---|
| Abre una colección, una fila o una página que no había abierto | «Sin conexión» | Se abre, con lo del último momento con red |
| Busca «dentista» con Ctrl+K | «Sin conexión» | Encuentra títulos y textos |
| Cambia la fecha de una tarea desde su tabla | «Sin conexión» al abrir la tabla | Se cambia, y la barra dice «Sin conexión · 1 cambio por enviar» |
| Pulsa «Nuevo» en Libros y escribe | No se hace nada | La fila queda en la tabla y se puede seguir editando |
| Borra una fila | No se hace nada | Desaparece, con «Deshacer» |
| Abre una foto de una nota que no está en el equipo | No se ve | Igual, con «Sin conexión» en su sitio |
| Pide algo a Boni, abre la Bandeja, ejecuta una automatización | «Sin conexión» | Igual: necesitan el servidor |

Al volver la red no hay que hacer nada. Lo pendiente se envía y un aviso lo resume: «Enviados 12 cambios», o «Enviados
12 cambios · 2 en la Bandeja» si alguno chocó. Cada caso:

| Mientras estaba sin red cambió en el móvil… | …y entretanto | Al volver |
|---|---|---|
| La fecha de una tarea | En el ordenador le cambió el título | Quedan los dos |
| El título de una tarea | En el ordenador le cambió el título, antes o después | Queda el del ordenador. En la Bandeja, «Dos valores a la vez» con el del móvil: «Poner el otro» o «Dejar el que hay» |
| El título de una tarea | Una automatización se lo cambió | Queda el del móvil, y el de la automatización va a la Bandeja (DT-16) |
| El texto de una nota | En el ordenador escribió en otro párrafo | Quedan los dos párrafos |
| El mismo párrafo de una nota | En el ordenador también | Quedan los dos, uno tras otro (D-76) |
| Borró una fila | Nadie la tocó | Va a la papelera |
| Borró una fila | En el ordenador escribió en ella | No se borra. En la Bandeja: «La borraste sin conexión en portátil y después cambió», con «Borrar» o «Dejar» |
| Cambió una fila | En el ordenador la borró | «Fila borrada», con «Restaurar», como ahora |
| Cambió una columna | En el ordenador borró la columna | «Columna borrada», con «Restaurar», como ahora |
| Cambió una fila | Borró la colección entera | «No enviado: la colección está en la papelera», con «Restaurar» y «Copiar lo escrito» |
| Cambió dos columnas de una fila | La movió a otra colección que solo tiene una de ellas | Entran el texto y la columna que sigue; la otra, «No enviado: la fila está ahora en Evento», con «Copiar» |
| Eligió un valor de una lista | La columna pasó a ser un texto, o la fila a otra colección con esa lista | Entra lo que eligió, por su nombre |
| Eligió un valor de una lista | Quitó ese valor de la lista | «No enviado», con el nombre de lo que eligió y «Copiar» |
| Creó una fila | — | Se crea una vez, aunque la respuesta se pierda |

La barra «Sin conexión · 3 cambios por enviar» se pulsa y abre la lista de lo pendiente: qué fila o página, qué cambió,
y si algo se rechazó, por qué, con «Copiar» y «Descartar». En el móvil es una hoja.

**Ajustes → Tus datos → «Disponible sin conexión»**, en cada equipo: el interruptor, «Actualizado hoy, 18:40 · 13 MB», y
la lista de colecciones con una casilla y lo que ocupa cada una. Se llama así, y no «copia», porque «Copia en este
equipo» ya es la copia de seguridad diaria del escritorio.

### 11.3 Qué guarda cada dispositivo, y cuánto ocupa

- **DT-41** (D7, hecho) · La copia del dispositivo es derivada: se puede tirar en cualquier momento y se baja otra
  vez. Lo que él escribió y no ha llegado nunca está solo en ella: vive en ficheros aparte (`unsent.json`, `queue.json`
  y el nuevo de §11.6).
- **DT-42** (D7, hecho) · Solo guardan copia las apps instaladas (escritorio y Android) y en un dispositivo
  personal. Un navegador, o un dispositivo compartido, no, y ahí tampoco se crea ni se borra sin red, como hoy: puede
  ser de otro, y sin red ni siquiera abre la app. Se guardan todas las colecciones suyas y sus páginas, salvo las que él
  quite en ese equipo; quitar una la borra de ahí al momento.

| Dentro | Fuera |
|---|---|
| Las filas de sus colecciones, con su texto | Los ficheros y las fotos (se piden por su huella) |
| Las columnas, las vistas, el árbol y los títulos de lo relacionado | La papelera, el historial y Auditoría |
| Las páginas, siempre todas: viajan y se guardan como una colección más, `page` | La Bandeja, las conversaciones, «Memoria» |
| De cada colección, su marca (§11.4) y si está entera | Las automatizaciones y sus ejecuciones; las series (D5) |

**Dónde.** En IndexedDB, desde la página, igual que ya hace Boni Calendar: un solo código para las dos apps, sin nada
nativo nuevo. Dos almacenes, porque una tabla no necesita los textos: `rows` (valores) y `texts`; y uno pequeño con el
esquema, el número y las marcas. La clave empieza por servidor, cuenta y **espacio**: hoy siempre el personal, y así D6
no obliga a rehacerla. No va en los ficheros JSON de la app: se reescriben enteros en cada cambio. Android puede vaciar
IndexedDB si le falta sitio, y un WebView no puede pedirle que no lo haga
([Chromium](https://groups.google.com/a/chromium.org/g/chromium-discuss/c/AWMgYFD_gJs)); por eso DT-41.

**Medido** (2026-12-24, datos inventados en un Chrome de escritorio; «móvil» es el mismo con el procesador frenado seis
veces, que no frena el disco):

| | 6.000 registros, 15 MB (como el suyo: §2) | 18.000 registros, 45 MB, «móvil» |
|---|---|---|
| Lo que viaja la primera vez | 15 MB; 4,5 comprimido | 45 MB; 14 comprimido |
| Lo que ocupa en el equipo | 13 MB | 71 MB |
| Guardarla la primera vez | 0,6 s; «móvil», 1,2 s | 3,4 s, en tramos de 0,1 s como mucho |
| Leer todas las filas, sin textos | 0,2 s; «móvil», 0,3 s | 1 s |
| Abrir una nota de 95 KB | 1 ms; «móvil», 3 ms | 4 ms |
| Guardar 20 filas cambiadas | 2 ms; «móvil», 6 ms | 5 ms |
| Preparar todos los textos para buscar (sin acentos) | 0,2 s; «móvil», 1,4 s | 4,3 s |
| Buscar dos palabras en todo, ya preparado | 9 ms; «móvil», 90 ms | 260 ms |

De ahí salen dos cosas. No hace falta un índice de búsqueda: basta recorrer los textos. Y prepararlos no puede ir de una
vez: va en tramos de 8 ms como mucho, primero los títulos, y los resultados del texto se añaden según llegan.

**El tope** es de 20.000 registros o 50 MB de texto por equipo: lo medido, redondeado (en el disco pueden ser unos 80
MB). Si no caben, entran por orden de última vez abiertas y Ajustes dice cuáles se han quedado fuera. Se sube cuando se
mida en su móvil (§11.10).

**Quién puede leerla.** La copia no va cifrada por Boni: la protegen la cuenta del ordenador y el bloqueo del móvil,
igual que la última página o la copia diaria. En Android está en la carpeta privada de la app y no entra en la copia de
Google (`allowBackup` está en `false`).

### 11.4 Cómo se mantiene al día

Una ruta nueva, `GET /api/data/copy`, de la tailnet, que extiende `changedRows` y corre en el hilo de lectura (DT-36).
También va en `paths.cjs` y en `Net.kt`.

```
pide      since: hasta qué número tiene · mark: la huella de ese cambio · look: la que tiene
          types: las colecciones que tiene · whole: una colección que quiere entera · after: por dónde seguir
contesta  version, mark: hasta dónde llega esta respuesta · reset: ese número no es de esta historia
          scope: { colección: su marca } · look: la marca de nombres, columnas, árbol y vistas, y todo ello si cambió
          can: lo que este servidor sabe hacer con lo pendiente (id, offer, seen; §11.6): parte 2
          size: cuántos registros y cuánto ocupa la que se pide entera, con su primera parte, para ver si cabe
          rows: [registro entero, con su texto] · titles · gone: [ids] · next: hay más
```

- **DT-43** (D7, hecho) · El dispositivo pide lo que cambió desde su número y dice la huella de ese cambio
  (`ops.hash`). Si el servidor no tiene ese número con esa huella, es que volvió a una copia de seguridad: contesta
  `reset` y la copia se baja entera. Cada respuesta se guarda con su número en una sola transacción: cortarla no deja
  nada a medias.
- **Va por registros, no por cambios.** De lo cambiado desde N se da cada registro una vez, como está ahora (`ops`
  agrupado por `target`, por su número): un mes sin conexión pide como mucho lo que hay, y no tiene el límite de 2.000.
  En `gone` van los que se borraron, los borrados para siempre (la lista de `changes.ts` no los da: aquí hacen falta,
  D-73) y los que se movieron a una colección que este equipo no guarda.
- **Lo que no pasa por el registro de cambios.** Las vistas, los anchos y qué notas salen en el árbol son ajustes:
  cambian sin que suba el número. Por eso `look` se compara siempre, también cuando no hay cambios. Es una huella de
  esos ajustes y del último cambio de esquema, no de los registros.
- **Los títulos de lo relacionado** que está en una colección que este equipo no guarda: con cada respuesta van el id y
  el título de los registros de esas colecciones que cambiaron, y el equipo pone al día los que usa.
- **La primera vez** se baja colección a colección, en respuestas de 500 registros o 1 MB, comprimidas (hoy el servidor
  solo comprime los ficheros de la app). `version` es la del principio, y al acabar se pide lo cambiado desde ella. Una
  colección solo cuenta como guardada cuando está entera.
- **Cuándo se pide**: al abrir, al volver a la ventana, cuando el servidor avisa de un cambio (`changed`, que ya llega a
  las dos apps), esperando 2 s por si hay más, y cada 5 minutos. Sin cambios cuesta una consulta por clave (A-15).
- **Con varias ventanas** la actualiza una sola, la que tiene el cerrojo (`navigator.locks`, como `held-cells`); las
  demás leen. Lo que él quitó de este equipo se lee del fichero al empezar cada vez, y el orden de lo que cabe está en la
  copia: con cada ventana por su cuenta, una traería lo que otra quitó, o las dos por turnos lo que no cabe. Lo que se
  manda sin una página que guarde copia (el escritorio al cerrarse, Android con la app cerrada, la ventana pequeña de
  una nota) lo apunta la app en `made-offline.json` (`sent`), y la página lo pone encima de su copia antes de pedir.
- **Una respuesta en varias partes** no quita lo enviado que se enseña encima, ni dice que la copia es de ahora, hasta
  la última: un registro cambiado dos veces viene con su último cambio, que puede ir en otra parte.
- **Con Boni solo en la bandeja del sistema**, si la sesión se cerró desde otro sitio la copia se borra entonces, sin
  esperar a que alguien abra la ventana.
- **En Auditoría**, bajar la copia es una línea propia («Copia para usar sin conexión») y no una lectura de cada
  registro: no los ha mirado. Lo que se lee sin red no se anota. Una colección pedida desde la mitad sin haberla
  empezado se anota también: desde dónde sigue lo dice el dispositivo.

**DT-35 por estado y no por aviso.** Decirle a un dispositivo «olvida esto» falla si no lo oye. Aquí cada respuesta dice
**todo** lo que ese dispositivo puede tener:

- **DT-44** (D7, hecho) · `scope` nombra cada colección que el dispositivo puede leer, con una marca hecha de su
  nivel y del último cambio de columnas que cambió lo escrito en sus filas (con D6, también de su filtro). Lo que no
  está en `scope` se borra de la copia; si la marca cambió, esa colección se tira y se pide entera. El nivel es el del actor del dispositivo (`user:<dispositivo>`) y sale de
  `access.granted`, aunque hoy a una persona no se le pueda bajar. Nunca de `access.as`, `access.level` ni `aiAccess`:
  esos dicen lo que ven los modelos, y una colección cerrada a la IA faltaría en la copia de su dueño.
  - **Vaciar no es borrar.** Un IndexedDB vaciado, o borrado con `deleteDatabase`, deja los textos legibles en sus
    ficheros (LevelDB los quita cuando le toca). Al cerrar la sesión, apagarla, terminar la sesión desde otro sitio o
    dejar el equipo de ser personal, la app vacía la copia y después quita los ficheros: `clearStorageData` en el
    escritorio, `WebStorage.deleteOrigin` en Android, donde también lo hace la app cerrada si se entera ella. Una
    colección que solo se desmarca sale de la copia al momento, pero sus textos pueden quedar un tiempo en esos ficheros,
    en un equipo donde la cuenta sigue abierta.
  - `deleted` nombra las colecciones borradas que el dispositivo podría leer: de ellas solo queda cómo se llama cada fila,
    para que lo que la señala no diga «borrada para siempre» cuando está en la papelera.

Es lo que hace Linear al salir alguien de un equipo: quita sus registros de la copia ([estudio de su
motor](https://github.com/wzhudev/reverse-linear-sync-engine)).

| Cambia mientras está sin red | Al volver a hablar con el servidor |
|---|---|
| Una columna nueva, renombrada, quitada o recuperada | Llega con `look`; ninguna fila se baja otra vez |
| Una columna de otro tipo, o sin una opción que tenía, si eso cambió lo escrito | La colección se baja otra vez entera, y hasta entonces «No está en este equipo»: con las columnas nuevas y lo escrito de antes, las cuentas saldrían mal. Lo que la señala sigue diciendo cómo se llama cada fila |
| Una colección renombrada o movida en el árbol, una vista | Llega con `look`; ninguna fila se baja otra vez |
| La colección se borró | Sale de la copia; lo escrito en ella, como en §11.2 |
| Pierde el permiso de leerla (con D6) | Sale de la copia. Lo pendiente se envía antes y el servidor lo rechaza: queda en «por enviar» con su motivo y «Copiar» |
| Le queda «propone» (con D6) | Lo pendiente entra en la Bandeja |
| La sesión se cerró desde otro sitio, o el equipo pasó a compartido | Se borra la copia entera. Lo pendiente se queda, sin verse, hasta que entre la misma cuenta |
| Cierra la sesión en ese equipo | Se borra la copia. Si queda algo por enviar, antes lo dice: «Quedan 3 cambios por enviar», con «Cerrar sesión» y «Cancelar». Cerrándola se quedan en el equipo, sin verse, hasta que entre la misma cuenta |

Hasta que el equipo vuelve a hablar con el servidor sigue enseñando lo que tenía. No hay manera de evitarlo sin red, y
con un móvil perdido lo que protege es su bloqueo.

### 11.5 Leer y buscar sin red

- **DT-45** (D7, hecho) · Lo que se ve sin red es la copia con lo suyo encima: lo pendiente, y también **lo ya
  enviado hasta que la copia llega a ese número**. Cada respuesta a una escritura dice su número (`seq`), y la entrada
  enviada se queda, solo para enseñarla, hasta que la copia lo alcanza. Sin esto, si Android envía con la app cerrada y
  él la abre en modo avión, su cambio no estaría en ningún sitio y su fila borrada habría vuelto. Se enseña solo en los
  campos que tocó, como ya hacen `overRow` y `overPage`; también las filas nuevas, las duplicadas (con su texto), las
  borradas y las que vuelven de la papelera. Al volver la red, el aviso se queda hasta que lo del servidor lo sustituye.
- **DT-46** (D7, hecho) · Lo que no está guardado se dice, y nunca se confunde con «no hay». Una colección que no
  está en el equipo dice «No está en este equipo»; «Buscar» añade «Sin Correos: no está en este equipo»; una tabla a
  medio bajar no sale vacía ni con una cuenta falsa, y de una que nunca se bajó no se dice cuántas filas tiene. Los
  eventos de los calendarios externos solo los tiene el servidor: la copia lleva los nombres de esos calendarios, y
  «Buscar» los dice igual (tarea 386).
- **Buscar** encuentra lo mismo que con red, con la misma regla y el mismo código (D-93: `searchText` y `matching`, en
  `packages/entities`; la copia no guarda índice, así que una hecha antes de una regla nueva ya se busca con ella): todas las palabras, cada una por su principio, sin acentos ni mayúsculas, en el título o en el
  texto. El orden puede variar (el servidor puntúa; aquí van primero los títulos y luego lo más
  reciente). Los textos preparados se sueltan de la memoria un minuto después de cerrar «Buscar».
- **Tablas, relaciones y páginas**: con el código que ya hay. Una madre enseña las filas de sus hijas y el título de
  cada una: la parte pura de `asShown` pasa a `packages/views` y la usan los dos lados, para que no haya dos versiones.
- **Las cifras y gráficas de una página** se calculan en el equipo con `computeBlock` si todas las colecciones que leen
  están enteras; si no, los últimos datos guardados, como ahora. Las gráficas de dinero de Inicio siguen con sus últimos
  datos.
- **Con red manda el servidor**, como hoy. La copia solo se enseña si no contesta, y mientras
  contesta (DT-52).

### 11.6 Escribir sin red, y cómo se junta

Lo pendiente sigue en `unsent.json`, y lo nuevo va en **un fichero aparte**, `made-offline.json`, escrito igual de
pronto (D-65):

| Fichero | Clase | Lleva | Se envía como |
|---|---|---|---|
| `unsent.json` | `page`, `row`, `new-page` | Lo de hoy, y `late` si alguna vez no llegó | Lo de hoy, y con `late`, `offer: true` |
| `made-offline.json` | `new-row` | Id, colección, valores y texto, **todo dentro**; lo que ya se envió de ello | `POST …/rows` con `id` y el texto |
| `made-offline.json` | `drop-row` | Id, y el número y la huella de la copia al borrarla | `DELETE …/rows/:id?seen=N&mark=…` |
| `made-offline.json` | `sent` | Lo que se envió sin página que lo viera, y su `seq` (DT-45; hecho en la parte 1) | No se envía |

`late` lo pone la app cuando algo se escribe sin red o su petición se queda sin respuesta, también cortada a medias; al
juntar dos escrituras se queda si lo tiene cualquiera. El servidor de antes de D7 no conoce nada de esto: la app usa
cada cosa solo si `can` la nombró en la última respuesta de `/copy`, que se guarda. Sin `id` o `seen`, una fila nueva o
borrada **espera** (nunca se envía sin ellos: perdería el texto, se crearía dos veces o borraría a ciegas).

- **DT-47** (D7, hecho) · Una fila creada sin red nace con su id, en el equipo (como una página, D-70), y se crea
  una sola vez. Lo que decide es si ese id tuvo ya su alta en el registro de cambios, no si la fila está: si está,
  aunque la hayan movido a otra colección, se contesta esa; si está en la papelera, «Fila borrada»; si se borró para
  siempre, no vuelve (D-73) y queda en «por enviar» para copiarla. Un id que es de otra cosa, o de algo que este
  dispositivo no puede leer, contesta «cogido» y nada más: la app le da otro. Borrarla antes de enviarla quita la
  entrada; si se envió alguna vez, aunque nadie contestara, pasa a ser un `drop-row`.
- **DT-48** (D7, hecho) · Lo escrito sin red nunca pisa en silencio algo que otro escribió después de lo que este
  equipo había leído, ni se pierde. Entra campo a campo lo que no choca. Lo que choca con otra persona, u otro
  dispositivo suyo, deja lo que hay en el servidor y va a la Bandeja; con quien no es persona, vale DT-16. Ningún reloj
  decide.
- **DT-49** (D7, hecho) · Un cambio que el servidor rechaza no desaparece: sigue en «por enviar» con su motivo hasta
  que él lo copie, lo corrija o lo descarte. También si la fila ya no existe (404): se dice, y lo escrito se puede
  copiar. Solo un `drop-row` de algo ya borrado se da por hecho.

**Se aparta de §6.3**, que preveía para la copia sin red «gana lo último». «Lo último» es lo último en **llegar**: un
título escrito el lunes en el móvil, que se conecta el miércoles, pisaría el que escribió el martes en el ordenador. Y
comparar horas no vale, porque el reloj de un dispositivo miente (DT-15).

**La Bandeja, y no el aviso de la app.** Con red, dos dispositivos que chocan lo dicen al momento («Cambiado en otro
sitio», con «Sobrescribir»): hay alguien delante. Sin red pueden ser doce de golpe, o enviarlos el móvil con la app
cerrada. Por eso lo que lleva `offer`, en vez de un 409, guarda lo que no choca y hace la tarjeta con lo que choca
(`offerClashes`, D3), en la misma transacción. Desde ahí ya no depende de ese equipo: se decide en cualquiera.

`offerClashes` está hecha para una automatización contra una persona, y entre dispositivos necesita tres cambios. Quién
lo escribió es `user:<dispositivo>` (hoy todos son `user`, y la tarjeta de la tableta caducaría la del móvil). Una
tarjeta de una persona no la sustituye otra ni la calla un «Dejar lo mío» anterior. Y la misma escritura enviada dos
veces no hace dos tarjetas: la tarjeta guarda de qué entrada salió.

**El texto de una nota** que choca lo junta la app, por bloques (D-76). Hoy, si el texto choca, el servidor no guarda
tampoco las celdas que iban con él. Con `offer` las celdas entran y contesta que el texto no, con el que hay: en la
entrada queda solo el texto, hasta que la app se abra y lo junte.

**Borrar**: si alguien que no es este dispositivo la cambió después de `seen`, o si el servidor no reconoce la huella
porque volvió a una copia de seguridad, no se borra y se pregunta en la Bandeja. Si ya estaba borrada, está hecho.

**El orden de envío**: primero las filas y páginas nuevas, en el orden en que se hicieron; luego los cambios; por último
lo borrado. Si dos filas nuevas se señalan una a otra, la relación que apunta a la que aún no existe va después, como un
cambio. Con todo enviado se pide la copia.

**Las automatizaciones** que empiezan por un cambio lo oyen cuando llega, no cuando se escribió, con el tope de siempre
(D-90). En el historial sale la hora de llegada.

**Deshacer sin red**: Ctrl+Z y «Deshacer» quitan o cambian lo pendiente. Lo que ya había llegado se deshace como otro
cambio.

**Como se construyó** (parte 2, tarea 305), donde el diseño no lo decía o cambió:

- **El fichero lo cambia la app, no la página.** La página pide un cambio (`madeWith` en `made.cjs`, `MadeLogic.kt` en
  Android) y recibe la lista como queda: dos ventanas, o una respuesta sin ventana, no se pisan. Si no se pudo
  escribir en el disco, no se ha hecho nada y se dice.
- **Quién cambió la fila se sabe por números, no por nombres**: dos apps del mismo ordenador se llaman igual. Cada
  respuesta a una escritura dice sus cambios (`own`), y un `drop-row` lleva los suyos: solo los demás hacen preguntar.
- **`seen` es hasta donde la copia tiene todo.** Una fila cambiada en otro equipo en los dos segundos antes de perder la
  red puede estar en la pantalla y no en la copia: al borrarla se pregunta, aunque se hubiera visto. Se queda del lado
  que no borra a ciegas.
- **Cada escritura lleva su `entry`**, la misma mientras espera algo de ella: enviada dos veces no hace dos tarjetas, ni
  vuelve a preguntar lo que él ya decidió.
- **Lo que no cabe** vuelve en `not`: los campos, con su nombre y su tipo (así una columna borrada se puede restaurar
  aunque la app ya no la tenga), y en qué colección está ahora la fila. El texto que choca vuelve en `text`.
- **Android pregunta antes de enviar** (`GET /api/data/copy?can=1`) qué sabe hacer ese servidor: con la app cerrada, la
  última respuesta guardada puede ser de antes de volver atrás.
- **La tarjeta de lo borrado** es una acción propia, `records.drop_anyway`, y no el `entities.delete` de los modelos:
  aquella solo la hace esta pregunta, y sirve también en una colección cerrada a la IA.
- **Un «crear» repetido** aplica él mismo lo que cambió desde el primero, sin pasar por una entrada `row`. La entrada
  recuerda cada versión que envió sin respuesta (`sent`, ocho como mucho) y las manda con la siguiente: el servidor puede
  tener cualquiera, y ninguna es de otro. Sin eso chocaba consigo misma, o volver al primer valor no se guardaba.
- **`offer` se envía sin mirar `can`**: un servidor anterior no lo lee y contesta como hoy (409 si chocó). `seq` no está
  en `can`: lo dice cada respuesta desde la parte 1.
- **Una fila hecha aquí, enviada, cambiada y borrada** se envía con su último cambio y después va a la papelera: lo
  escrito queda en ella. Si la fila se queda (otro la cambió) y su texto no entró, se junta como el de cualquiera.
- **Lo que escribió en una fila que después borró él mismo** y que otro equipo ya había borrado no se dice: la fila está en
  la papelera como la dejó el otro.
- **Una red lenta no es una cortada**: el servidor puede recibir mucho después, y en otro orden, lo que la app dio por
  perdido. Una petición vieja no pasa por encima de lo que escribió otra más nueva: lo que no está entre lo que ella
  misma dice haber enviado se trata como de otro.
- **«Crear» lleva también `copy` con el mismo id**: un servidor de los de antes no lee `id` y haría una fila suya, y otra
  al repetirlo. Con `copy` cree que le piden duplicar una que no tiene, y la rechaza (404).
- **Lo escrito se lee con las columnas que se veían al escribirlo** (tarea 327). Cada campo lleva `seen`, «colección~número»:
  en qué tabla estaba y de qué cambio del registro eran sus columnas (`seq` en `GET /api/data/types`, también en la
  copia). El servidor sabe qué columnas y opciones había entonces (`columnsThen`) y pasa cada valor a lo que es hoy por
  su nombre (`asNow`), nunca por su id, que en otra colección o tras cambiar el tipo es otra cosa. Lo que no tiene sitio
  vuelve en `not`, con el nombre de la columna y el de las opciones (`said`). Con red pasa igual en una ventana que aún
  no ha visto el cambio: el servidor contesta `columns-changed` (409) y la app lo manda a juntar, como lo escrito sin
  red. Sin `seen` (una app de antes) se lee con las de hoy. Conocido y dejado así: una fila *creada* no lo lleva, y si
  entretanto su colección entró en otra donde ese id de opción se llama distinto, queda la de allí.
- **Lo rechazado porque su columna ya no está sigue en el equipo hasta que el aviso lo tiene guardado** (D-131, tarea
  377). Antes salía de `unsent.json` al llegar el rechazo, y solo después se volvían a leer las colecciones y se escribía
  `held-cells.json`: cerrar la app en ese momento lo perdía sin decirlo. Si se cierra entretanto, la siguiente lo envía
  otra vez, y o se rechaza igual y queda en el aviso, o se escribe si la columna ha vuelto. Con lo que se escribe
  entretanto en la misma fila va en una sola entrada, porque Android no junta dos. Si la cuenta se va en ese momento, no
  se le enseña a la que entra: espera a la suya. El límite es el de D-65: si un cierre de golpe pilla el rechazo antes de
  que la página lo lea, está lo guardado hasta entonces.
- **Un número de `own` vale solo si ese cambio es del dispositivo**: al volver el servidor a una copia de seguridad los
  números se repiten, y el mismo puede ser de otro.
- **Un id cogido se cambia también en lo que espera en `unsent.json`**: una fila del servidor cambiada aquí puede
  nombrar la nueva.
- **Lo que llega tarde no gana a lo que se hizo después** (D-119, tarea 368). Volver a un valor de antes deja en la fila lo
  mismo que la petición vieja dice que había (`was`), así que ni `was` ni el registro la distinguen. Cada escritura lleva
  por eso un nombre por campo (`ids`): el suyo y, detrás, los de aquellas a las que sustituye. El servidor recuerda
  noventa días los nombres de las que ya hizo y de las sustituidas (`settled_writes`, solo nombres): lo que llega con uno de
  esos no se escribe, y se contesta con la fila como está. Es la clave de idempotencia de siempre más la lista de lo que
  se sustituye; un número de orden por dispositivo pediría un contador que sobreviva a dos ventanas, a Android con la app
  cerrada y a un reloj atrasado. El nombre acaba en la huella de lo que se escribió: si no casa con lo que viene (una app
  de antes que juntó algo encima), no cuenta como hecho. Una fila creada aquí usa como nombre el instante de cada versión;
  un borrado, su `entry`, que «Deshacer» manda al restaurar (`over`) y retira ese borrado una sola vez; uno por el que la
  Bandeja preguntó tampoco se hace cuando llega el primero. Un gasto deshecho o corregido antes de llegar deja su
  `client_id` apuntado como deshecho. Sin `ids` (una app de antes) todo sigue como estaba, y un servidor de antes no los
  lee. Conocido y dejado así: «Descartar» algo que espera no retira la petición que ya salió, así que si llega después se
  hace; y un «Deshacer» que llega el último devuelve la fila aunque otro dispositivo la recuperara y la borrara de nuevo
  entretanto (vuelve a la vista, no se pierde nada).
- **«Cerrar sesión» cuenta lo que espera en todas las ventanas** (tarea 320), cada página o fila una vez: se van todas
  con la cuenta. Se lee de la lista de cada una en el equipo (`everyUnsent`).
- **Lo que el servidor rechaza está en el equipo antes de volver a enviarse** (D-65, tarea 320): entre un choque y la
  respuesta de lo ya juntado, un cierre de golpe lo perdía. Lo que aún no tiene ninguna respuesta se guarda a los dos
  segundos, como antes.
- **La respuesta que llega con otra cuenta dentro** no se pone en esa cuenta; lo que esperaba sigue siendo de la suya.
- **Un fichero que esta vez no se pudo leer** se deja como está y no se empieza de cero.
- **Una fila nueva rechazada** se dice en la lista de lo pendiente, y no en el aviso de arriba, con «Restaurar» si lo que
  estorba está en la papelera. Un id cogido (409) recibe otro.
- **Lo que dos cambios suyos del mismo equipo se pisan** antes de enviarse no se guarda: queda el último, como al escribir
  con red.
- Siguen necesitando la red duplicar una fila y todo lo de §11.10. En una colección de Boni («Mis datos») y en un
  navegador no se crea ni se borra sin red.
- **Un día de una serie, sin red** (D-143, tarea 390). Con red la app manda una sola petición
  (`POST /api/data/series`) y el servidor lo hace todo de una vez. Sin ella hace aquí la misma cuenta (`changeRecords`, de
  `packages/calendar`) sobre las filas de su copia, y cada fila cambiada, borrada o creada espera como cualquier otra,
  con las reglas de DT-47 y DT-48; por eso el aviso puede decir que hay cien cambios por enviar. Los eventos que el
  servidor añadió sin que este equipo los viera cambian o se van también: el nombre de lo escrito en el último evento
  conocido acaba en `+`, y al llegar ese el servidor hace lo mismo en los posteriores (`changeUnseen`), o quita los
  que nadie ha tocado (`dropUnseen`). Si otro movió la serie entretanto, su regla va con sus días: no queda una regla
  de viernes en unos jueves. La respuesta de una serie, y la de su «Deshacer» (`rows: true`), dice cómo queda cada
  fila y con qué cambios: así la copia no se queda atrás (DT-45) ni toma por ajeno lo que hizo ella. Conocido y dejado
  así: un cambio de valor hecho sin red, deshecho, y cuya petición llega después de darse por perdida, puede volver a
  escribirse.

### 11.7 Trampas para quien lo construya

- **Una fila sin crear no puede tener una entrada `row` en `unsent.json`.** Una app anterior la enviaría, y con el 404
  diría que se borró para siempre y no la enviaría más. Por eso todo va dentro de `new-row`.
- **`made-offline.json` no puede ser una clase más de `unsent.json`**: en Android la app reescribe esa lista entera
  (`Shell.keepUnsent`) y la página tira lo que no conoce, así que volver a la versión de antes borraría las filas
  nuevas. Tampoco puede llamarse `unsent-….json`: el escritorio lo tomaría por lo que dejó una ventana (`OWN` en
  `unsent.cjs`).
- **Se perdió la respuesta de un «crear» y él siguió escribiendo**: la entrada recuerda lo que envió; si el servidor
  contesta que ya existe, lo que cambió desde entonces va como un `row` normal, con lo enviado como valor de antes
  (`was`).
- **«Cuándo» es uno** (D-75): si choca el día, la hora no entra sola. Los campos de un mismo papel van a la tarjeta
  juntos.
- **Los dos ficheros tienen tres lectores**: la app, `unsent.cjs` y `UnsentLogic.kt`, con las mismas reglas. Lo nuevo va
  a los tres, con las mismas pruebas.
- **Escribir en una colección borrada** contesta hoy el mismo 404 que una fila que no existe, y la app diría «borrada
  para siempre». Hace falta una respuesta propia.
- **Mover una fila** le cambia las columnas, y una que ya no está da hoy `bad-field` para toda la escritura. Con `offer`
  entra lo que cabe y se dice lo que no.
- **Escribir en IndexedDB con la ventana cerrándose no está garantizado.** Nada que no se pueda volver a bajar va ahí.
- **En Android, leer la copia no puede esperar detrás de la red.** La página pide sus ficheros por el mismo puente que
  las peticiones: con todo en los mismos cuatro hilos, cuatro peticiones colgadas dejaban la app sin poder abrir ni lo
  que tenía guardado. Cada cosa va en los suyos (`AndroidBridge.lane`), y `e2e-boni/phone-shell.ts` los repite.
- **Chromium puede no contestar nunca a lo que tenía la copia abierta cuando se le quitan los ficheros**
  (`clearStorageData`): una transacción acaba sin más aviso que el `close` de su conexión, y una apertura, sin ninguno.
  Nada espera a la copia sin límite (`tables.ts`), y al cerrar sesión o apagarla sus ficheros se quitan conteste o no
  (DT-44; tarea 318). Peor es una apertura pillada en medio: esa página puede quedarse sin respuesta a ninguna otra hasta
  que se recarga, y al entrar otra vez no guardaría copia. Por eso abrirla y quitarle los ficheros van con el mismo
  cerrojo en todas las ventanas (`boni-copy-files`), también en las pruebas que la miran.

### 11.8 Volver a una versión anterior

- **DT-50** (D7, hecho) · Se puede volver atrás en la app o en el servidor sin perder nada escrito y sin tocar el
  almacén: D7 no cambia ninguna tabla (la tarea 368 añadió después `settled_writes`, §11.6).

| Vuelve atrás | Qué pasa |
|---|---|
| La app | No conoce la copia ni `made-offline.json`, y no los toca. Las filas creadas o borradas sin red que no se enviaron no se ven, y se envían al volver a la versión nueva. Los cambios de `unsent.json` se envían, con el aviso de siempre si chocan |
| El servidor | No tiene la ruta (404): la copia se queda como estaba y Ajustes dice de cuándo es. Crear y borrar sin red dejan de ofrecerse, y lo que ya esperaba sigue esperando, a la vista en «por enviar» |
| El servidor, a una copia de seguridad | La huella no coincide: lo pendiente se envía (lo borrado, preguntando) y la copia se baja entera |
| La forma de la copia cambia en otra versión | Se tira y se baja otra vez, sin migrarla (DT-41) |

La app nueva con un servidor anterior se comporta como hoy. Es lo normal unos días: el APK se publica solo, antes que el
servidor.

### 11.9 Las partes, en orden

Tres PR, cada uno se puede publicar solo. El primero trae la prueba pendiente de cada punto (T-10).

**Parte 1 · Leer y buscar**, construida (DT-41 a DT-46, DT-34 y DT-35 en su mitad de lectura; DT-50 en la suya). *Hecho cuando*: con
el servidor apagado, abre una colección que no había abierto, una de sus filas y otra página, y Ctrl+K encuentra una
palabra de un texto.

- Servidor: `GET /api/data/copy`, en el hilo de lectura y comprimida. App: la copia, leer de ella, «Buscar», Ajustes.
- Pruebas: `packages/store` y `apps/server` (cada registro una vez; una vista o un nombre cambiados, sin más; un título
  relacionado de fuera; borrado, borrado para siempre, movido; `reset` tras restaurar una copia y seguir escribiendo
  hasta el mismo número; `scope` con un nivel bajado; cortada en cada respuesta); de volumen, 6.000 registros con su
  forma, y que sin cambios no lee ninguno (A-15). La copia, con el IndexedDB de un navegador real. `e2e-boni-desktop`:
  abrir sin servidor, sin sitio en disco, cerrar sesión, dos ventanas. Móvil e inglés.
- Medido con la app de verdad y 6.000 notas inventadas de 2,5 KB en un contenedor: 4 s la primera copia, 0,3 s abrir una
  colección sin red, 0,3 s la primera búsqueda y 0,07 s las siguientes, y ninguna tarea larga al llegar un cambio.

**Parte 2 · Crear, borrar y juntar**, construida (DT-47 a DT-49, y el resto de DT-34, DT-35 y DT-50). *Hecho cuando*: sin red cambia
una fecha, crea una fila y borra otra; en otro equipo cambia el título de la primera; al volver la red está todo, y un
choque está en la Bandeja con los dos valores.

- Servidor: `id` y texto al crear, `offer`, `seen` y `seq`, que `can` empieza a nombrar; los cambios de `offerClashes`;
  la respuesta de una colección borrada; la tarjeta de lo borrado. App:
  `made-offline.json`, la lista de lo pendiente, el aviso. `unsent.cjs` y `UnsentLogic.kt`: Android envía también con la
  app cerrada, como hoy.
- Pruebas: una por cada fila de las tablas de §11.2 y §11.4, con dos dispositivos de verdad contra el servidor. **Vidas
  al azar**, porque en D3 lo que se leyó no encontró lo que encontraron ellas: tres dispositivos y una automatización,
  la red que se corta en cualquier petición, respuestas perdidas, borrar, mover, cambiar columnas, bajar niveles y
  restaurar el servidor. Al final, con todo enviado: cada copia es igual a lo que el servidor da a ese dispositivo, y
  cada valor escrito está en su registro, en su historial, en la Bandeja o en «por enviar». Con palabras repetidas en
  parte de ellas: las distintas no ven lo que se duplica. Y los dos ficheros, pasados por la app de la versión anterior
  y otra vez por la nueva. Están en `apps/boni-web/src/offline/devices.test.ts` (un caso por fila), `lives.test.ts` (las
  vidas; `BONI_LIVES` hace más; sin bajar niveles, que a una persona hoy no se le pueden bajar, ni restaurar el
  servidor, que tiene su prueba aparte) y `apps/server/src/offlineWrites.test.ts`; con la app de verdad, en
  `e2e-boni-desktop/offline-copy.spec.ts`.
- Otro hilo intenta romperla antes de entrar en main, como con D2, D3 y D4.

**Parte 3 · Al día sin abrirla, y abrir al momento**, construida (DT-51, DT-52). *Hecho cuando*: con el móvil toda la noche sin
abrir Boni, por la mañana en modo avión sale lo que cambió ayer por la noche en el ordenador; y con red, una colección
ya guardada se pinta sin esperar al servidor.

- **DT-51** (D7, hecho) · En Android la copia se pone al día con la app cerrada, unas pocas veces al día, con red
  sin límite de datos y la batería no baja: el trabajo abre la página sin enseñarla, como hace ya el widget de una
  gráfica (`WidgetRenderer`). En el escritorio lo hace la app en la bandeja del sistema.
- **DT-52** (D7, hecho) · Con red, lo guardado se enseña mientras llega lo del servidor y lo sustituye sin que nada
  salte ni se pierda lo que se está escribiendo. Se mide antes y después; si no se nota, no se hace.
- Pruebas: `CopyWorkerTest.kt`, una prueba en un teléfono (`phone-test/unsent.mjs`, a mano; escrita y **sin
  pasar todavía**), `offline/unseen.test.ts`, `offline/meanwhile.test.ts` y las vidas de `lives.test.ts` con respuestas
  que llegan pasos después o con el móvil en segundo plano. El servidor lento, con la app de escritorio de verdad y no en `make e2e-boni`: el navegador
  no guarda copia (`e2e-boni-desktop/slow-copy.spec.ts`).

**Como se construyó** (parte 3, tarea 322), donde el diseño no lo decía:

- **Una página que solo hace eso** (`?copy=1`, `offline/unseen.ts`): sin pantalla ni el estado de la app. Lee lo que
  cambió, lo guarda, dice cómo acabó y la app la cierra. No envía nada: lo pendiente ya tiene quien lo envíe.
- **Android** (`CopyWorker`): cada 6 horas, así que cualquier noche tiene una vez. Con Boni delante no hace nada, y si
  se abre a mitad lo deja: la copia la lleva entonces la app. Ocho minutos como mucho (el sistema corta a los diez); lo
  que no dé tiempo sigue la vez siguiente. Al cerrar la sesión se quita.
- **Escritorio** (`copying.cjs`): con solo la bandeja, al minuto de que el servidor diga que algo cambió y como mucho
  cada 15 minutos; sin cambios no se abre nada. Cinco minutos como mucho. Un equipo que se apaga puede perderse, pues,
  el último cuarto de hora.
- **La sesión que se cierra a mitad** (DT-44) cierra primero esa página y luego vacía la copia, para que no la escriba
  detrás.
- **Lo guardado sale a los 40 ms sin respuesta**, y solo donde no había nada: una colección, una nota, una página, sus
  tablas y sus cifras, las relaciones, la lista de páginas. No lleva «Guardado en este equipo»: el servidor está
  contestando. Nunca se enseña algo más viejo que lo que esa ventana ya había visto.
- **Lo del servidor entra por el mismo sitio que un cambio hecho en otro equipo**: lo que se está escribiendo se queda y
  se junta (D-76); lo cambiado, creado o borrado aquí mientras tanto manda sobre una respuesta leída antes; una celda
  abierta no se mueve hasta salir de ella. Si el servidor ya no la tiene, se cierra como hasta ahora, y con algo escrito
  se queda bajo su aviso. Si contesta con un error, lo guardado se quita y se dice el error, y con algo escrito se queda
  y se dice por qué: con el servidor ahí no se hace pasar por lo que hay. Solo las listas de la barra se quedan, y se
  piden otra vez al minuto. De una colección grande cuyas partes no llegan todas, lo guardado que el servidor no ha dado
  cuenta como lo que falta («Cargar el resto»).
- **Probado por otro hilo** (2026-12-26), que encontró siete fallos, arreglados con su prueba:
  - Boni Android en segundo plano, sin cerrar, seguía enseñando por la mañana lo de anoche: al volver delante, si el
    trabajo llevó la copia más allá, lo que está en la pantalla se lee otra vez.
  - Y borrar ahí una fila que cambió por la noche la borraba sin preguntar: `seen` (DT-48) es hasta donde llega la
    pantalla, no la copia, mientras aquella no se haya leído otra vez.
  - Lo que se escribía justo al volver delante, mientras la app miraba qué se había enviado, no se enviaba nunca.
  - Una fila borrada y recuperada antes de que contestara el servidor faltaba en la tabla cuando contestaba.
  - Con una celda abierta al cerrarse la sesión, las filas de esa cuenta volvían a la memoria de la app.
  - Una nota ya vista más nueva que la copia salía vieja un momento al abrirla otra vez.
  - Abrir la copia justo mientras se le quitaban los ficheros podía dejar la ventana sin copia hasta recargarla (§11.7).
- **Con las respuestas retrasadas al azar** (tarea 340, 2026-12-26) las vidas de `lives.test.ts` dieron otros dos, arreglados
  con su prueba en `devices.test.ts`:
  - Una fila hecha aquí que ya estaba en el servidor, con su respuesta perdida, se leía otra vez al volver a la ventana, y
    lo escrito en su texto salía de la pantalla y no se enviaba. Mientras espera en `made-offline.json`, lo que hay en la
    pantalla es de este dispositivo, y lo del servidor se junta al llegar.
  - Un cambio enviado dos veces a la vez a una fila movida a otra colección se enviaba sin fin (`columns-changed`).
- **Medido** en la app de escritorio, 2.800 filas, en un contenedor, desde el clic (la mitad de tres):

  | La red tarda | Colección: antes, ahora | Página: antes, ahora | Cifra: antes, ahora |
  |---|---|---|---|
  | 0 ms | 0,18 s, 0,12 s | 0,01 s, 0,01 s | 0,18 s, 0,19 s |
  | 150 ms | 0,33 s, 0,12 s | 0,16 s, 0,06 s | 0,49 s, 0,29 s |
  | 400 ms | 0,59 s, 0,13 s | 0,42 s, 0,06 s | 0,99 s, 0,31 s |

  Se nota, así que se queda. Se repite con `BONI_MEASURE=1 make e2e-boni-desktop ARGS="slow-copy"`.

**Elegido en la parte 3, y fácil de cambiar**: las 6 horas y la red sin límite en Android, los 15 minutos del
escritorio, los 40 ms, y que lo guardado no diga que lo es mientras el servidor contesta.

**Cuando falla (D7):**

- **Límites**: 20.000 registros o 50 MB de texto por equipo; lo que no cabe se queda fuera entero, por colecciones, y
  Ajustes lo dice por su nombre. Una respuesta lleva 500 registros o 1 MB; una nota más larga va sola. Lo pendiente no
  tiene tope nuevo: el de cada texto. Con la app cerrada, una vez dura como mucho cinco minutos en el escritorio y
  ocho en Android, y lo que falte sigue la vez siguiente.
- **Errores**: sin sitio en el disco, la copia se queda como estaba, Ajustes dice «Sin espacio en este equipo ·
  actualizado el 24 dic», y se intenta otra vez a la hora. Si el sistema la vacía o está dañada, se baja otra vez; sin
  red dice «No está en este equipo». Una bajada cortada sigue por donde iba. Lo pendiente no depende de nada de esto.
  Con el servidor ahí y dando un error, lo guardado que se enseñaba mientras tanto se quita y se dice el error (DT-52).
- **Una red que no contesta** (tarea 353, I-51): con una VPN puesta, el modo avión y la falta de cobertura no rechazan
  nada, dejan cada petición esperando hasta su límite (antes 15 s por conexión; ahora 1,5 s sin red ninguna y 10 s con una que
  no lleva a nada). La app del móvil no la espera: al segundo pregunta si el servidor está, y si no, deja las lecturas y
  enseña la copia. Una escritura no se deja, porque podría llegar después de otra más nueva; está ya en el equipo, y si
  llegó sin respuesta, el servidor reconoce la fila por su id y no hace otra (DT-47). En el escritorio esa pregunta
  acaba a los 30 s, y hasta entonces no dice «Sin conexión».
- **Conflicto**: las tablas de §11.2 y §11.4. Lo pendiente en dos ventanas del mismo equipo, como hoy (D-77, D-83).
- **Vacío**: recién instalada y sin red no hay nada que abrir: cada sitio dice «No está en este equipo», y Ajustes,
  «Boni necesita conexión la primera vez». Una
  colección guardada y sin filas sale vacía, como con red. Mientras se baja, Ajustes dice «Guardando · 3 de 20
  colecciones».
- **Móvil**: la lista de lo pendiente es una hoja que se abre desde la barra. En Ajustes, las casillas se tocan en toda
  su línea.

### 11.10 Lo que queda fuera, y lo que no se sabe

**Fuera de esta fase**, con lo que lo haría entrar:

- Los ficheros y fotos sin red, y adjuntar uno: que los eche en falta. Encajaría guardar los que abre, con un tope.
- Boni en el navegador; Boni Calendar, que ya funciona sin red con lo suyo (juntar las dos copias sería otro trabajo);
  «Hoy» en Inicio, que sigue con su última lista; una casilla que se marca en ella se guarda y se envía después (tarea 325).
- La Bandeja, conversaciones, automatizaciones, Auditoría y el historial de una fila. También mover una fila de
  colección, borrar o mover una página, y crear o cambiar colecciones, columnas y vistas: siguen diciendo «Sin
  conexión».
- Elegir filas sueltas o «solo lo reciente» de una colección: con 13 MB no hace falta.
- Recuperar el servidor desde la copia de un dispositivo, si el servidor vuelve a una copia más vieja.
- Que dos dispositivos se pasen cambios sin el servidor (§7).

**Lo que se pesó y no se toma:**

- *SQLite en el dispositivo*, nativo o en WebAssembly: buscaría mejor y permitiría usar `packages/store`. Son dos o tres
  motores que mantener, o un binario más y un almacén que en un WebView habría que probar, y el volumen no lo pide. Se
  reabre si la copia pasa de unos 100 MB.
- *Un motor de sincronía hecho* (ElectricSQL, PowerSync, Zero), lo que §4.9 dejó por medir aquí. **No se ha hecho el
  prototipo**: parten de Postgres u otra base de servidor, no de un SQLite por cuenta, y resuelven la bajada
  ([PowerSync](https://docs.powersync.com/usage): sus reglas no se aplican a lo que se sube). Lo difícil aquí es lo
  otro, juntar y decidir, y ya está hecho en D3. Se ahorraría la ruta de §11.4, a cambio de mover el almacén. No reabre
  §4.9.
- *Elegir a mano qué se guarda, como en Notion* (página a página, y las 50 primeras filas de una base:
  [ayuda](https://www.notion.com/help/guides/working-offline-in-notion-everything-you-need-to-know), leída por un
  buscador). Con este volumen cabe todo, y lo que hace falta sin red suele ser lo que no se pensó en marcar.

**Elegido aquí, y fácil de cambiar** (nada de D7 es difícil de deshacer): que se guarde todo sin preguntar, los topes,
la Bandeja para los choques, no borrar lo que otro cambió, que no haya copia en el navegador, y el orden de las fases
(D7 antes que D6).

**Sin medir**: todo en un móvil de verdad (los números de §11.3 son de un ordenador), y con sus datos; cuánto tarda la
primera bajada desde su servidor; cuándo vacía Android el IndexedDB de un WebView; la batería de DT-51, y si el sistema
da su turno a ese trabajo cada noche (con Tailscale, si toma la red por una sin límite). Lo
primero y lo segundo se miran cuando él la use: ningún hilo llega a su servidor ni a su móvil.

## 12. D6: compartir (diseño del 2026-12-30, tarea 372)

Hasta aquí D6 era una sola cosa, espacios con miembros. Al volver a ella se separan tres que piden cosas distintas:
dar **una respuesta** (cuándo está libre), dar **una colección** a alguien, y tener **un aparato** que miran otros.
Primero va D6b, como un texto que envía él (decidido el 2026-12-30), y después D6c. D6a sirve para las dos.

### 12.1 Lo que se decidió después, y qué cambia en D6

| Después de D6 (2026-12-01) | Qué cambia |
|---|---|
| Niveles por actor, y partes de una colección (D4, D-92, D-100) | Ya se puede dejar a uno leer una colección, un campo o los registros de un filtro sin que note el resto. Otra persona es un actor más: no hace falta mover nada a otra base |
| Los cambios por campo y «Deshacer lo que hizo…» (D3) | Dos personas en la misma colección ya se mezclan, y lo que hizo una se deshace entero |
| El chat general lo ve todo (D-113) | En su primera versión, lo compartido no entra en el chat de quien lo recibe. Lo que escribe otra persona **no es del dueño**: hoy todo cambio de una persona lleva la etiqueta `user`, que da autoridad. El de otra cuenta lleva `external`, o un texto suyo mandaría en el asistente del dueño (A-01, P2) |
| Las automatizaciones que se inician al cambiar una colección (F18) | Un cambio de otra persona las inicia como cualquier otro, con lo escrito como `external`: nunca corren con más de lo que el dueño les dio |
| La copia sin conexión (D7) | `scope` ya sabe olvidar una colección (DT-44). En su primera versión, lo compartido no se guarda en el equipo de quien lo recibe |
| Lo creado sin red lleva el id que le pone el equipo (D-106) | Dos cuentas pueden tener el mismo id. Nombrar algo de otra cuenta lleva siempre la cuenta, nunca el id solo |
| El historial (D2) y la decisión 8 | Se mantiene: la otra persona no ve el historial. El dueño ve quién cambió qué |
| Los avisos por la conexión de Boni | Un aviso va solo a los dispositivos de su cuenta; compartir no manda ninguno en su primera versión |
| Las claves y el gasto (D-109) | Las claves del servidor las paga quien lo lleva: otra cuenta pone la suya (DT-54) |

### 12.2 Cómo lo hacen otros

- **Una respuesta y no los datos**: Google Calendar tiene un nivel aparte, «solo libre u ocupado», que no da ni el nombre
  de los eventos ([ayuda](https://support.google.com/calendar/answer/37082)). Su trampa: si el calendario está abierto
  a más gente con más detalle, vale lo más abierto. Aquí vale siempre el menor (D-92).
- **Una cosa que sigue siendo de su dueño, con un nivel para cada uno**: Google Calendar, Notion y los álbumes de
  [Immich](https://docs.immich.app/features/sharing/) (ver o editar). Quitar a alguien es quitar una línea.
- **Una cosa que se muda a un sitio común**: las cajas compartidas de 1Password. Mover quita la cosa de donde estaba, y lo
  que la señalaba se queda sin ella. Es lo que decía DT-30.
- **Un aparato compartido**: las pantallas de Google separan los «resultados personales» del resto, con un interruptor por
  aparato, y avisan de que quien esté cerca puede verlos
  ([ayuda](https://support.google.com/googlenest/answer/16687976)). 1Password, en un ordenador marcado como compartido, no
  recuerda nada al cerrar.

**D6b, por tanto**: el código, no el modelo, calcula los huecos con el calendario, las tareas con hora y los
calendarios externos. Está en «Hoy», en el botón «Cuándo estás libre», y en la conversación («dile a Marta cuándo puedo
quedar la semana que viene»). El texto es una línea por día con sus horas, y se puede cambiar antes de copiarlo.

- **DT-55** (D6b, hecho) · Lo que se comparte de su tiempo son tramos libres, entre las horas que él diga. Ni el
  texto ni cómo se llega a él dice qué hay en los ocupados, de qué calendario son o que hay algo cerrado a la IA. Lo ve
  entero antes, y lo envía él: Boni no manda nada.

Cuentan todos sus calendarios, también los cerrados a la IA, porque si no el texto diría libre donde no lo está. Por eso
las horas no las lee ningún modelo, tampoco el que las pidió: las recibe cerradas y solo las coloca, enteras, en un texto de la respuesta. Un plan que las ponga
en una condición, en una función, en una pregunta o en otra herramienta se rechaza antes de empezar, porque lo que hiciera
o dejara de hacer las diría. El turno guardado tampoco lo lee un asistente. Lo que el
texto calla se le dice a él aparte, en «Solo lo ves tú». Lo de todo el día no quita horas, como en cualquier calendario,
y sale ahí con su nombre; tampoco las quita una tarea hecha, ni un evento que su calendario marca como disponible. Una invitación rechazada de un
calendario externo sí las quita: el fichero no dice cuál de los invitados es él. Las
horas del día, los días de la semana, el rato más corto y los calendarios que no cuentan se eligen en la misma ventana y
quedan para la vez siguiente y para la conversación.

**Un asistente conectado** también puede preguntarlo (`free_time` del MCP), y se le contestan otras horas: las que salen de
lo que él ya puede leer, los mismos registros que le da `timeline`, con las horas, los días, el rato más corto y los calendarios
que el dueño eligió. Ni lo cerrado ni los calendarios externos entran, así que una hora puede salir libre sin estarlo. Por eso cada respuesta lo
avisa, dice qué colecciones contó y manda a mirar «Cuándo estás libre»; el aviso es siempre el mismo, haya algo cerrado o no,
porque decirlo solo cuando lo hay sería decir que lo hay. De los eventos no da nada. Con un campo de la colección oculto para él,
cada registro cuenta por las horas que sí lee, sin sus repeticiones (§6.6), y si no lee cuándo acaba, el resto de
ese día no se da por libre; si no lee a qué hora empieza, para él es de todo el día y no quita horas. Qué colecciones cuentan
sale de los calendarios como están definidos, nunca de sus registros: un valor oculto no cambia la respuesta.

**Cuando falla (D6b)**

- **Límites**: 31 días de una vez, y ninguno pasado; los ratos empiezan y acaban en cuartos de hora. De lo que dura todo el
  día salen diez, y cuántos más hay.
- **Errores**: un calendario externo que aún no se ha podido leer no cuenta, y se dice cuál a él y no en el texto. Un cambio
  de horas que no se guarda vuelve a como estaba y lo dice. Con un servidor anterior, la ventana dice que hace falta
  actualizarlo.
- **Conflicto**: las horas, los días, el rato más corto y los calendarios se guardan cada uno por su cuenta: dos dispositivos
  que cambian cosas distintas no se pisan, y de la misma vale la última. Si se cambian los días o las horas mientras se escribe en el texto, el texto se hace de nuevo.
- **Vacío**: sin ningún rato libre lo dice, entre qué días; sin ningún calendario se lo dice a él.
- **Móvil**: la ventana ocupa la pantalla y el botón queda abajo. En Android hay además «Compartir», que abre la lista de
  aplicaciones del teléfono. Sin red no calcula nada: lo dice y ofrece reintentar.

Que otro Boni, o una empresa, pregunte por su cuenta pide una entrada abierta a internet. No entra (§12.4).

### 12.3 D6c: una colección con alguien

- **DT-56** (D6c, hecho) · Una colección compartida sigue en el almacén de su dueño, con sus páginas, gráficas y
  automatizaciones intactas. La otra cuenta la abre a través del servidor con un nivel (lee, propone o escribe) y con sus
  partes ocultas (§6.6), y no puede cambiar sus columnas ni compartirla. Quitarle el permiso la cierra en la llamada
  siguiente.
- **DT-57** (D6c, hecho) · Lo que escribe otra persona lleva la etiqueta `external` y su actor es su cuenta. El dueño
  ve quién fue, y lo deshace como lo de cualquier otro (DT-17).

**Se aparta de lo propuesto el 2026-12-01**, que era mover la colección a otra base: rompería las relaciones, las
páginas y las automatizaciones que la usan, y con los niveles de D4 ya no aporta nada para compartir con una persona. Un
espacio aparte queda para un equipo (DT-30).

**Qué se abre, y qué no** (tarea 385). El fallo que importa aquí es enseñar de más, así que todo empieza cerrado, al revés
que con los asistentes y las automatizaciones, que ven lo que no se les quita:

- **Esa colección y ninguna otra**: ni las que tiene dentro, ni aquella de la que cuelga.
- **Las columnas marcadas, y no «todas menos»**: una que se añade después no se ve hasta marcarla. Se cierra sola la que
  cambia a enlace o a fichero, la que se quita y la que pasa a ser de una madre. Lo que va a la papelera, la columna o la
  colección entera, deja de compartirse: recuperarlo, quizá meses después, no lo vuelve a enseñar hasta compartirlo otra vez. Los identificadores salen de los nombres,
  así que una colección o una columna rehecha con el mismo nombre es otra, y empieza cerrada. El nombre de la ficha va
  siempre. El texto de la ficha no va si no se marca.
- **Los textos van como están escritos**: si uno menciona una nota (`[[Título]]`) o lleva un archivo, se lee su nombre, y no
  se abre. «Compartir» lo dice al marcar el texto.
- **Nada que lleve a otra parte**: ni los enlaces a otras colecciones, ni los ficheros, ni las series.
- **Ninguna señal del resto**: ni cuándo se cambió una ficha, ni cuántos cambios lleva el almacén, ni el historial, ni las
  columnas que no ve. Un cambio en lo que no ve no cambia ninguna de sus respuestas. Queda una señal: lo que tarda la
  respuesta puede decir que algo cambió en el almacén, no qué. Se acepta: es una persona de confianza y evitarlo costaría
  leer la lista entera en cada pregunta.
- **Dos llaves con el mismo número**: la fila de `shares` en `system.db` y el permiso en el almacén del dueño llevan un
  valor que cambia cada vez que se comparte o se cambia lo compartido. Con una sola, o si no coinciden, no se abre nada,
  así que restaurar una copia vieja de uno de los dos no devuelve ni una colección, ni una columna, ni un nivel que ya se
  había quitado. Restaurar los dos a la vez sí deja lo compartido como estaba ese día.
- **No llega** al chat, los asistentes, las automatizaciones, el buscador ni la copia sin conexión de quien la recibe.
  Tampoco le avisa de nada.
- **Solo quien lleva el servidor** ve qué otras cuentas hay y empieza a compartir con una. Otra cuenta no.

Los niveles son «Ver», «Proponer» (llega a la Bandeja del dueño a nombre de esa persona, y no pasa nada hasta su «Sí») y
«Cambiar». Se comparte desde el menú de la colección (en el teléfono, su «…»), y quien la recibe la tiene en «Compartido
contigo».

**Cuando falla (D6c)**

- **Límites**: 2.000 fichas en cada respuesta, y la app pide las que faltan; 100 propuestas de una persona esperando, o 4
  millones de caracteres entre todas, y a partir de ahí se le dice que espere. Los de un nombre y un texto son los de
  siempre, también al proponer.
- **Errores**: lo escrito se queda en su sitio y se dice por qué no se guardó. Una ficha nueva pedida dos veces, porque la
  respuesta se perdió, se crea una sola vez; una propuesta aceptada entre las dos llega otra vez a la Bandeja. Con un servidor anterior no sale nada compartido, y «Compartir» lo dice.
- **Conflicto**: si el dueño u otra persona cambió un campo o el texto mientras se escribía, no se pisa: se enseña lo que hay
  ahora al lado de lo escrito, y guardar otra vez pone lo suyo. Un «Deshacer» de algo cambiado después no se hace, y lo dice.
  Si otro dispositivo del dueño cambió lo compartido mientras elegía, no se guarda: ve cómo está y elige otra vez.
  Lo que cambian otros aparece solo, en 15 segundos como mucho.
- **Vacío**: sin otra cuenta en el servidor, «Compartir» dice qué hace falta antes. Si se deja de compartir con la colección
  abierta, lo dice y sale de la lista; lo que estaba a medio escribir se queda ahí para copiarlo, y la colección sigue en
  «Compartido contigo» hasta que se descarta.
- **Móvil**: «Compartido contigo» va en «Páginas», cada ficha con su casilla, su nombre y el resto debajo. Sin conexión no se
  abre.

### 12.4 Cómo entra otra persona, y D6a

El servidor no se abre a internet por esto (A-03). Lo único público sigue siendo la entrada del calendario, si está
puesta, con su lista de rutas. Quien reciba una colección necesita:

1. una cuenta en el servidor, que hace quien lo lleva con su orden (`add-user`): nadie se apunta solo;
2. que el dueño de la red privada le comparta **esa máquina y ninguna otra**. Tailscale lo permite con cualquier cuenta
   suya, por invitación; la otra persona instala Tailscale, y una máquina compartida recibe conexiones de su red pero no
   las inicia ([ayuda](https://tailscale.com/docs/features/sharing)). Las reglas de la red tienen que dejarle solo el
   puerto de Boni.

Quien lleva el servidor tiene la llave de todos los almacenes: a quien entre hay que decírselo.

- **DT-53** (D6a, hecho) · Otra cuenta del servidor no encuentra nada de la primera por ninguna ruta ni herramienta, ni
  con sus ids en la mano: se le contesta como de algo que no existe, y no cambia nada. La prueba recorre la lista de
  rutas entera, así que una nueva entra sola.
- **DT-54** (D6a, hecho) · Lo de la máquina es de quien lleva el servidor: su actualización, lo que tardó el trabajo de
  todos y las claves de modelos de su entorno. La primera cuenta lo lleva y las que se hacen después no; lo cambia solo la
  orden `keeps-server`, y siempre queda una. La copia sellada de `system.db` tampoco la baja otra cuenta. Las que ya había al llegar esta versión siguen como estaban.

**Cuando falla (D6a)**

- **Límites**: no pone ninguno. Cuántas cuentas caben lo dice la máquina, y no está medido con dos a la vez.
- **Errores**: sin clave propia, la otra cuenta tiene sus datos y no tiene asistente: la conversación contesta
  `agent-off`, como en un servidor sin claves. Pedir la actualización contesta `update-off`.
- **Conflicto**: se lee en cada petición y en cada llamada a un modelo. Una cuenta que deja de llevar el servidor a mitad
  de una ejecución no hace la llamada siguiente con su clave.
- **Vacío**: con una sola cuenta no cambia nada de lo que se ve.
- **Móvil**: no aplica, porque no hay pantalla nueva. En «Servidor», la otra cuenta lee que se actualiza a mano; las
  palabras propias van con D6c, que es cuando habrá otra cuenta.

### 12.5 D6d: los dispositivos de la cuenta, y uno compartido

**Un dispositivo compartido no se construye (decidido el 2026-12-31): no hay ni se espera una tableta o una tele con Boni
que usen varios.** Si un día la hay, se empieza por lo que sigue, mirando antes cómo lo resuelven otras aplicaciones.

Está a medias: hay tres niveles de confianza y el servidor ya no deja confirmar ni abrir colecciones desde uno que no
sea personal, pero ninguna app dice qué clase de aparato es al entrar y nada llama a `setTrust`. Todos quedan como
personales, también un navegador por la entrada pública (decidido: se queda así).

- **DT-58** (D6d, hecho) · En Ajustes › Cuenta se ven los dispositivos con la sesión abierta y se cierra la de uno, solo desde
  un dispositivo personal (tarea 383, D-137). Marcar uno como compartido iría sobre esa misma lista: bajarlo sería inmediato
  y vaciaría su copia, y volver a hacerlo personal se haría desde otro que lo sea.
- **DT-59** (D6d, descartado) · Un dispositivo compartido enseñaría solo las páginas elegidas para él, empezaría sin ninguna,
  no confirmaría nada y su chat no leería lo demás: no hay ninguno.

Es de su cuenta y para su casa: no sustituye a D6c, y D6c no lo necesita.

### 12.6 Sin comprobar

- Qué modelo de verdad elige bien `calendar.free` y separa el texto de lo que es solo para él: no se ha medido. El
  «Compartir» de Android está sin probar en un teléfono.
- Compartir una máquina de Tailscale que lleva etiqueta, y las reglas que hacen falta: se prueba con el dueño al invitar a
  la primera persona. D6c está probado con cuentas inventadas en un mismo servidor, no con otra persona de verdad.
- Lo de otras aplicaciones se ha leído en sus páginas de ayuda a través de un buscador, sin probarlas.
- Todas las cuentas usan la zona horaria del servidor.
