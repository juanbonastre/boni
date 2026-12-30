# Rendimiento y eleccion del contenedor

Medido el 2026-10-15 en el portatil del dueño (Linux Mint Cinnamon, X11, i5-10300H, GTX 1650 Optimus + Intel UHD, 60 Hz,
ventana de 1600x900) con el banco integrado (`?bench=auto`): reproduce rueda, Ctrl+rueda y Shift+rueda sobre la rejilla
real y mide el tiempo entre fotogramas. "jank" = fotogramas de mas de 25 ms (un fotograma perdido a 60 Hz). Cada
escenario dura 3 s con la rueda girando sin parar (mas duro que el uso real). Datos completos en
`docs/medidas/2026-10-15-contenedor.json`. Desde la tarea 360 el banco pide además `?sample` y una compilación con
`BONI_TEST_PAGES=1`: la publicada no lleva el calendario inventado (A-64).

| Escenario | Chrome (ventana) | Electron 44 | Tauri 2 (WebKitGTK) |
|---|---|---|---|
| Fotograma en reposo | 16,7 ms | 16,7 ms | **32 ms** (30 Hz) |
| Rueda, saltos de 100 px | 0 perdidos de 194 | 0 de 194 | 65-72 de 66-74 |
| Rueda, flujo tipo touchpad | 0 de 195 | 0 de 194 | 61-87 de 61-88 |
| Ctrl+rueda (zoom) | 2-4 de ~190 | 8-11 de ~185 | 68-82 de 68-82 |
| Shift+rueda (dias) | 0 de 195 | 1-2 de ~194 | 70-80 de 88-107 |
| 14 dias, scroll + zoom | 0-2 de ~190 | 1-2 de ~194 | 65-95 de 70-96 |
| Mes, rueda | 2 de 192 | 1-5 de ~192 | 61-75 de 105-120 |

Tauri se probo con las variables habituales de WebKitGTK (`WEBKIT_DISABLE_DMABUF_RENDERER`,
`WEBKIT_DISABLE_COMPOSITING_MODE`, offload a NVIDIA) y no mejoro: el motor limita a 30 fotogramas y cada fotograma
tarda 30-90 ms con la misma pagina que en Chromium va a 60.

**Decision: Electron.** Mismo motor que Chrome (las pruebas headless y de ventana valen para el escritorio), mismo
rendimiento en el portatil, mas pesado en disco y memoria pero irrelevante frente a la fluidez. Tauri queda descartado
mientras WebKitGTK siga asi; si se revisa, el banco ya esta hecho (`bench/`).

## Que hizo falta para llegar a 60 fps (leccion que se queda)
- Mover la rejilla solo con `transform` escrito directamente al DOM en cada fotograma; nada de estado de React ni de
  variables CSS en cascada.
- Posiciones de eventos y etiquetas en porcentaje de la altura de la columna (no `calc(var(--hh) * ...)` por elemento):
  cambiar la altura de la hora cambia el estilo de unos pocos elementos, no de cientos.
- Renderizar solo unos dias alrededor de lo visible.
- Zoom: mientras dura la animacion la rejilla se escala en el compositor (`scaleY`) y se recalcula el diseno real una
  vez al terminar (o si el estiramiento pasa del 50 %). Recalcular el diseno en cada fotograma costaba 27-35 fotogramas
  perdidos por escenario; con el escalado, 2-4.
- El texto no se estira durante el zoom: el cuerpo de cada evento y las etiquetas de hora se contraescalan (`--inv`) y
  tienen capa propia (`will-change: transform`). Sin capa propia (o activandola solo durante el zoom) costaba 20-23
  fotogramas perdidos por escenario y un pico de 233 ms al crear las capas; con capa permanente, 8-9 (igual que antes).
- Vista mes: las filas se colocan respecto a una "epoca" que solo cambia cada 26 semanas y su `top` no depende de la
  posicion en la lista; si una fila cambia de posicion, el navegador repinta toda la capa en cada paso y las filas
  vuelven a renderizarse todas. Con eso el desplazamiento constante de la rueda paso de 16-19 a 6-7 fotogramas perdidos
  de ~190 (con filas llenas de eventos: las series continuan para siempre, antes las filas lejanas estaban vacias).
- Repeticiones: los objetos de ocurrencia se cachean por serie y dia (`OccurrenceCache`) para no recalcular segmentos, y
  el desfase horario de cada zona se cachea por tramos de 15 minutos (`Intl` es lo mas lento de toda la expansion).

## Texto nitido (2026-10-15)
El dueño noto el texto algo difuminado. Causa: los contenedores con capa de GPU (`will-change: transform`) se movian a posiciones
con fracciones de pixel (desplazamiento horizontal con el ancho de columna `ancho/7`, altura de hora fraccionaria,
`translateY(-50%)` sobre una caja de altura impar) y la capa se remuestrea. Ademas, el texto de cada evento tenia su propia
capa permanente. Cambios: desplazamientos en pixeles enteros, ancho de columna y alto de fila del mes en pixeles de
dispositivo enteros, altura de hora multiplo de 4 px, cajas de etiqueta con altura par y capas de texto solo mientras dura
el zoom. Medido (gradiente maximo del borde del texto, mayor = mas nitido): cabecera de dias 108 a 166, tarjetas 112 a 132,
etiquetas de hora 107 a 112. Coste: con la rueda y Ctrl pulsado el zoom queda igual (8-11 fotogramas perdidos de ~185); con el
gesto de pellizco del touchpad (que no pulsa Ctrl) las capas se crean en el primer fotograma y hay un tiron de ~100 ms al empezar.

## Plugin de Obsidian (2026-10-16)
Medido con `make e2e-obsidian` y `make bench-obsidian`: el Obsidian 1.14.4 instalado, con un perfil y un vault temporales e
inventados (2.800 notas de agenda repartidas en cinco anos, como la agenda real), ventana de 1600x900, pantalla a 144 Hz.
Resultados en `bench/results/obsidian-open.json` y `bench/results/obsidian.json` (no se suben al repo).

| Que | Tiempo |
|---|---|
| Arranque de Obsidian hasta el diseno listo, con el plugin activo | 1,2-1,8 s |
| Cargar el plugin (solo registra pestana, icono y comando; no lee nada) | 9-15 ms |
| Abrir el calendario la primera vez (lee y analiza las 2.800 notas) | ~0,9 s |
| Abrirlo otra vez (indice en IndexedDB) | ~0,04 s |

Fluidez dentro de Obsidian (fotogramas de mas de 25 ms): rueda 0 de ~467; Ctrl+rueda 1-6 de ~300; Shift+rueda 8 de 320;
14 dias 1 de 341; mes 3-6 de ~170. Del orden de Chrome con los datos de ejemplo (`make bench-chrome`): la app no pierde
fluidez por vivir dentro de Obsidian ni de un shadow DOM. Ojo: con un vault mucho mas denso (2.800 notas en un solo ano,
unos 8 eventos por dia) el zoom y "14 dias" pierden bastantes mas fotogramas (21-45), igual en Obsidian que fuera; si la
agenda real llegara a esa densidad habria que revisarlo.

## Android: la app web en un WebView (2026-10-16)
Antes de construir la app de Android se midio si el WebView del movil mueve la rejilla con fluidez (decision del dueño: un
cascaron Kotlin con la misma app web, `apps/calendar-android`). Pixel 9a, GrapheneOS (Android 17), WebView Vanadium 155 (Chromium),
pantalla a 60 Hz, 411x923 dp, datos de ejemplo, el mismo banco integrado (`?bench=auto`, lanzado por adb):

| Escenario | Perdidos |
|---|---|
| Fotograma en reposo | 16,7 ms |
| Rueda, saltos y flujo continuo | 0 de ~194 |
| Ctrl+rueda (zoom) | 1-5 de ~185 (un tiron de 167 ms al empezar el pellizco sin Ctrl, el coste conocido de crear las capas) |
| Shift+rueda (dias) | 0 de 194 |
| 14 dias, scroll + zoom | 2 de 191 |
| Mes | 0-1 de 194 |

Igual que Chrome y Electron en el portatil: el WebView no es un limite. Falta medir los gestos tactiles cuando existan
(arrastrar con el dedo, pellizcar), que usan el mismo motor de la rejilla.

## Tarea 168 (2026-11-30): el servidor con el volumen del dueño

El dueño: Boni tardaba hasta 30 s en abrirse, una página tardaba y «Mis datos» se quedaba sin cargar. El registro de su
servidor (contenedor de 512 MiB, disco del NAS) y su `diagnose` lo explicaron: un almacén de 819 MB con solo 5.746
registros y 1.129 ejecuciones, y «Ejecuciones» hecha en 12,6 s. No pesa el número de filas sino lo que ocupa cada una.
En el portátil, con datos inventados de su número, no se reproduce: el disco rápido y la caché esconden una tabla leída
entera. Por eso las pruebas cuentan los bytes que lee una petición (`rchar` de `/proc/self/io`, que cuenta también lo
que sale de la caché: lo que un disco lento tendría que dar), no solo milisegundos.

- **El plan de cada ejecución estaba en medio de su fila.** SQLite lee las columnas de una fila en orden: para llegar a
  `started`, `finished` o `input` recorre las páginas de desbordamiento de un valor largo anterior. El plan iba antes
  que ellas, así que cualquier lectura de esas columnas leía el plan. La migración 37 rehace `runs` con el plan al
  final y, antes de él, su resumen (`gist`: el lector del primer paso, si crea registros y el correo que lee), que
  `finishRun` y `setPlan` mantienen. Con planes de 8.600 caracteres, «Ejecuciones» hecha entera lee 14,9 MB de
  103,8 MB de planes (antes, 474,6 MB); con planes de 40 KB, 43,8 MB y 274 ms de 416 MB. La migración lee y escribe
  cada plan una vez, al arrancar: 1,8 s con esos 416 MB en este disco.
- **La huella de las ejecuciones** (`journal.lastRun`), que se pide en cada petición sobre los registros de Boni (la
  lista de colecciones al abrir y en «Mis datos», los bloques de sus páginas): `max(rowid) + max(finished)` en una sola
  consulta lee la tabla `runs` entera (SQLite solo resuelve un `max` suelto por el final de un índice). En su servidor,
  17,6 s de los 17,9 s de `GET /api/data/types`. Ahora, dos subconsultas y un índice sobre `finished`: dos páginas de
  índice (antes, 435 MB leídos con planes de 40 KB).
- **Los registros de Boni hechos otra vez** cada vez que se registra algo (en su servidor, cada pocos minutos): leían el
  año de ejecuciones con sus planes. Ahora se guardan las ejecuciones leídas, ligeras (`leanRun`, del resumen y sin
  plan), y se leen solo las que empezaron o terminaron desde la última vez y las que siguen abiertas (`runsSince`, por
  índice); lo que fue y cambió una ejecución terminada se hace una vez. El título de una ejecución que lee un correo
  lee solo los valores del correo, no su cuerpo (2,3 MB en lugar de 84,7 MB con correos inventados de 150 KB). Con su
  volumen inventado: 802 ms de CPU hecha entera, 58 ms tras una ejecución nueva.
- **«Mis datos»**: las lecturas de modelos del periodo se cuentan del índice `actions(tool, at, by)` sin leer las
  acciones (8,6 s en su servidor), y las propuestas por estado y por fecha tienen índice. Lo que más tardó de
  `audit/summary` (39,3 s, en `audit.ts count` ← `storageCatchUp`: medir lo que ocupa cada registro) no cambia aquí:
  es lo primero de la lista que vuelve a la cola.
- **`diagnose` dice qué pesa**: una línea «lo que más ocupa» con los registros, el historial y los ficheros de cada
  colección, las llamadas a modelos, la auditoría y los planes de las ejecuciones, en MB.

Cómo se vigila: `apps/server/src/storageVolume.test.ts` anota cada sentencia que preparan esas peticiones y falla si su
plan lee entera una tabla que crece con el uso, también bajo un alias (A-47); y hace «Ejecuciones» entera con planes
de su peso y falla si lee más de una quinta parte de lo que ocupan los planes (con el plan otra vez entre las columnas
leídas, leyó 233 MB y falló). Lo que su registro también mostró y queda fuera de esta tarea (leer una colección entera
para los efectos, al guardar un correo, para la visibilidad; los datos de una gráfica de dinero; la copia y la
exportación; los guardados de un segundo en ese disco; los cambios, `ops`, que tienen el mismo desbordamiento con
`undoes` tras `before`/`after`) vuelve a la cola, cada cosa con su línea. Tras desplegarlo, en su registro: el primer
arranque (la migración 37 rehace `runs`), el tiempo de `GET /api/data/types` y de `audit/summary`, y la línea «lo que
más ocupa» de `diagnose`.

## Leer los valores sin el texto (2026-12-02, tarea 173)

Su registro mostró lecturas que paraban el hilo segundos: la búsqueda de una automatización sobre el correo (27,5 s),
guardar un correo (12,8 s), los datos de un gráfico de dinero (10,7 s), «Qué ve la IA» (6,0 s), el calendario de la
Bandeja y la búsqueda (1–2 s). Todas leían colecciones enteras con sus textos para usar solo sus valores.

- **El texto al final de la fila** (migración 39): `entities` y `ops` se rehacen con el texto (`body`) y los valores de
  antes y de después como últimas columnas, como se hizo con el plan de `runs` (tarea 168). Cada fila conserva su rowid
  (A-48) y cada cambio su número; el contador de `ops` sigue donde iba. La huella de cada cambio se calcula sobre
  campos con nombre, no sobre el orden de las columnas, así que la cadena de la auditoría no cambia.
- **Pedir los valores sin el texto**: `get`, `list` y `entities` aceptan `body: false` y leen `NULL AS body`; las
  etiquetas de un tipo se leen por los ids ya leídos (`json_each`), no uniendo otra vez `entities` (eso volvía a leer
  la página de cada registro). El índice `entities_type` es ahora (tipo, papelera, instante): contar una colección no
  lee ninguna fila y la lista sale en orden del índice.
- **Lo que sigue costando**: SQLite deja en la página de la tabla una parte de cada fila larga (entre 489 y 4.061
  bytes en páginas de 4 KB, según su largo) aunque no se pida, así que leer los valores cuesta unos 2–4 KB por
  registro, sea cual sea el texto. La cota de las pruebas es 5.000 bytes por registro leído. Llevar los textos a una
  tabla aparte lo dejaría en lo que ocupan los valores, pero cambia la superficie SQL que leen los modelos
  (`READABLE`), la exportación y la búsqueda: es una decisión de diseño, no de esta tarea.
- **El mapa de Boni** usa las ejecuciones que Boni ya guarda por cuenta (`runsOf`, de la tarea 168) y tras la primera
  vez lee solo las nuevas; las ejecuciones de un periodo y sus ids salen del índice `runs_started` (que ahora incluye
  el id) y las propuestas decididas tienen índice (`proposals_decided`). El diagnóstico lee el resumen de cada
  ejecución (`gistsIn`), nunca su plan, y el lector de una ejecución es el de su primer paso. «Llamadas a modelos» se
  rehace leyendo solo las llamadas nuevas (`modelCallsAfter`).
- **Un gráfico de dinero** leía la categoría de cada movimiento una vez por movimiento: ahora una vez por lectura.

Con su volumen inventado (`storageVolume.test.ts`: 1.000 correos de 8 a 48 KB, 1.000 notas de calendario de 1 a
20 KB, 2.000 movimientos y el año de la tarea 168), en bytes leídos (`rchar`) antes → después:

| Lectura | Antes | Después |
| --- | --- | --- |
| Búsqueda de una automatización en el correo | 64,8 MB | 3,6 MB |
| Lo que un correo guardado puede rellenar | 151,4 MB | 9,4 MB |
| «Qué ve la IA» | 95,8 MB | 0,2 MB |
| Calendario de la Bandeja | 28,6 MB | 3,4 MB |
| Gráfico de dinero (lecturas de una en una) | 2.001 | 21 |
| Mapa de un año, la primera vez / tras una ejecución | 163,0 / 121,2 MB | 25,4 / 2,7 MB |
| Búsqueda que encuentra todos los correos | 1,7 MB | 1,4 MB |

La migración copia una vez, al arrancar, cada registro con su texto y cada cambio, en una transacción: necesita libre en el disco lo que ocupan esas dos tablas (las viejas se borran al final). El diagnóstico (`cli diagnose`)
sigue leyendo todo lo que mide para decir qué ocupa: lo pide el dueño a mano, no la app. Tras desplegarlo, en su registro:
un día sin «event loop held» de más de 2 s por estas lecturas.

## Dónde guardar las observaciones (2026-11-30, tarea 178)

Boni va a guardar observaciones (ubicación, estado de dispositivos, mensajes de otras fuentes) que solo se añaden y se
leen por tiempo. `make bench-observations` (`bench/observations/`, a mano, nunca en CI; tiene cogida la cola de pruebas
mientras corre) genera cinco años inventados con semilla fija (15,8 millones de puntos de ubicación cada 10 s con
paradas y trayectos, 7,9 millones de muestras de tres dispositivos, 2 millones de mensajes de 20 a 2.000 caracteres),
los guarda de tres formas y mide cada fase en su propio proceso con un tope real de 512 MB
(`systemd-run --scope -p MemoryMax=512M -p MemorySwapMax=0`). «En frío»: la conexión recién abierta y las páginas de
los ficheros sacadas de la caché (`posix_fadvise`); «en caliente»: la mediana de tres repeticiones. «Nota retrasada»:
lo más que espera, durante la consulta, la lectura de una nota de 5 KB de otro SQLite del mismo proceso (una cada 5 ms).
Las cinco consultas dan la misma respuesta en las tres opciones, y la de «cerca de un punto» coincide con la contada
desde el generador. Portátil de 8 núcleos y SSD; DuckDB con 4 hilos y `memory_limit` de 200 MB.

| | Un SQLite | Un SQLite por mes | Parquet por mes (DuckDB) |
|---|---|---|---|
| Disco | 1.655 MB | 1.650 MB | 503 MB |
| Escribir los cinco años (más generarlos) | 30 s (+8) | 28 s (+8) | 25 s (+8) |
| Memoria máxima del proceso al consultar | 105 MB | 223 MB | 296 MB |
| Todo un día (8.640 puntos, 4.320 muestras, ~1.100 mensajes): frío / caliente (nota retrasada) | 14 / 10 ms (10) | 14 / 9 ms (14) | 140 / 43 ms (56) |
| Dónde estaba en el instante T | 1 / 0 ms (1) | 1 / 0 ms (0) | 23 / 4 ms (0) |
| Días a menos de 200 m de un punto, cinco años | 925 / 713 ms (921) | 891 / 866 ms (891) | 217 / 128 ms (0) |
| Cuentas por mes de los tres flujos, cinco años | 2.000 / 2.358 ms (2.001) | 2.232 / 2.294 ms (2.232) | 31 / 12 ms (0) |
| Una palabra en los mensajes de un año | 466 / 396 ms (460) | 458 / 393 ms (459) | 190 / 122 ms (0) |

| Añadir puntos | Filas por segundo | Nota retrasada p50 / p99 / máx |
|---|---|---|
| Un SQLite, una fila por transacción | 55.665 | 0 / 6 / 16 ms |
| Un SQLite, 1.000 por transacción | 1.150.572 | 0 / 10 / 18 ms |
| SQLite del mes, una por transacción | 37.296 | 0 / 79 / 94 ms |
| SQLite del mes, 1.000 por transacción | 526.864 | 0 / 132 / 164 ms |

Lo que dicen:

- **SQLite bloquea el servidor mientras consulta; DuckDB no.** `node:sqlite` es síncrono: un recorrido de los cinco
  años retrasa la nota lo mismo que dura (0,9 s; 2 s las cuentas). DuckDB ejecuta en sus propios hilos y la nota no
  espera (0,4 ms). Para lecturas pequeñas (un día, un instante) SQLite es de tres a diez veces más rápido.
- **Un fichero por mes no cambia nada por sí solo** frente a un solo SQLite: mismo disco, mismos tiempos. Gana lo que
  permite: un mes cerrado no cambia, así que sus cuentas se pueden guardar una vez, y se puede convertir a Parquet.
- **Parquet con zstd ocupa un tercio** y responde las preguntas de los cinco años en 0,1–0,2 s (las cuentas salen de
  los metadatos del fichero). Convertir un mes cuesta unos 0,4 s.
- **Añadir no es el problema:** lo que llega de verdad (un punto cada 10 s y tres muestras por minuto, 0,15 filas/s)
  es cien mil veces menos de lo que cabe. Los retrasos de la tabla son a máxima velocidad, con el bucle de eventos
  lleno; el fichero del mes, recién creado, crece y vuelca su WAL más a menudo.
- **Memoria:** la consulta con DuckDB llega a 296 MB de proceso con un límite propio de 200 MB, lo que deja poco al
  resto del servidor en 512 MB; un mes por fichero con 60 conexiones abiertas, 223 MB (la caché de cada una). Al
  escribir, el pico (430–580 MB de RSS) es sobre todo el generador; el RSS cuenta las páginas de las bibliotecas, que
  el tope no carga a este proceso, y la caché de páginas llena el tope sin que el proceso muera.

Sin medir: el disco y la CPU del servidor (todo es del portátil), FTS5 para buscar palabras, un índice R*Tree para
«cerca de un punto», días civiles en una zona horaria (aquí días UTC), DuckDB con la instancia ya abierta en frío (aquí
«frío» incluye crearla) y el servidor real a la vez que DuckDB dentro del mismo tope.
