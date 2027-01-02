# Automatizaciones: los flujos, rehechos como en n8n

## Índice

Una línea por apartado, para abrir solo el que hace falta y no el documento entero. Cada línea empieza por el título
del apartado tal como está escrito: se busca (`grep -n '^### 5\.8 ' docs/automatizaciones.md`) y se lee desde ahí
hasta el título siguiente. Tras el título van los puntos AU que el apartado define; un punto se busca por su número
(`grep -n '^- \*\*AU-93\*\*' docs/automatizaciones.md`). Quien añade, quita o renombra un apartado cambia su línea aquí.

- **Antes del 0** (lo que sigue a este índice): el estado del diseño y de sus tareas, qué sustituye de `docs/flujos.md` y `docs/sistema.md`, el boceto de las pantallas y cómo se numeran los puntos AU.
- **0. Resumen**: el diseño en diez puntos: el grafo de pasos y flechas, la vista del paso, el JavaScript, el «Agente», el nombre, lo que se toma de n8n, el motor, las fases, «Modelos» y lo que queda fuera.
- **1. Lo que se pidió (2026-11-15)**: las once condiciones, C1 a C11, contra las que se comprueba el diseño.
- **2. Lo que hay hoy (T-05)**: lo que se queda (la política, las etiquetas, la caja, el diario, borrador y versiones, el mapa), lo que se rehace (el formato, los valores, el editor) y lo que se va.
- **3. n8n: lo que se toma, lo que se mejora y lo que no**: qué se leyó de n8n y por qué de ahí salen ideas y no código.
  - **3.1 Se toma**: tabla de lo que se hace como en n8n, con el apartado de este diseño que lo recoge.
  - **3.2 Se mejora**: tabla de los tropiezos de n8n y lo que Boni hace en su lugar.
  - **3.3 No se toma**: lo que no entra: datos fuera de las colecciones, nodos de servicios, salir a la red, el bucle clásico del agente, que probar escriba.
- **4. Las palabras**: el vocabulario, una palabra por cosa (automatización, paso, disparador, flecha, fila, conexión, expresión, probar, publicar, ejecución, bloque), con la de antes.
- **5. La estructura**: el ejemplo que acompaña al capítulo, «Resumen semanal de gastos»; el diseño está en sus apartados, 5.1 a 5.18.
  - **5.1 Una automatización es un grafo** (AU-01 a AU-08): el formato guardado: pasos con identificador y nombre, flechas, filas, varios disparadores, sin ciclos, y el sitio de las cajas aparte.
  - **5.2 Cómo se ejecuta** (AU-10 a AU-19): el motor: cuándo se decide un paso, cómo se juntan las filas, el orden, «por fila» o «con todas», lo que se guarda de cada ejecución, los fallos, los límites y deshacer.
  - **5.3 Los valores: fijo o expresión** (AU-20 a AU-28): «Fijo» o «Expresión», citar un campo arrastrándolo, JavaScript entre `{{ }}`, lo que se puede citar, la vista previa y las fechas.
  - **5.4 El paso «Código»** (AU-30 a AU-39, AU-172 a AU-175): JavaScript en la caja: sus dos modos, leer con `$col`, la «Consola», los topes, y el código que pide guardar (lo pide él y lo guarda el motor).
  - **5.5 Conexiones con colecciones y sus límites** (AU-40 a AU-48, AU-176 a AU-179, AU-196): lo que un paso puede hacer en cada colección: la tabla de permisos («No», «Preguntar», «Sí»), sus filtros y topes, y los permisos de guardar de un «Código».
  - **5.6 El paso «Agente»** (AU-50 a AU-59, AU-197 a AU-200): la IA conectada a colecciones: sus parámetros, las lecturas, la respuesta, las rondas, los otros pasos de IA y lo que recibe el modelo.
  - **5.7 La pantalla** (AU-60 a AU-87, AU-180): la lista, el editor y su lienzo, añadir un paso, la vista del paso en tres columnas y las reglas contra el mar de opciones.
  - **5.8 Probar, publicar y ejecuciones** (AU-90 a AU-103, AU-181, AU-182, AU-188 a AU-192, AU-194): «Probar» y «Probar paso», «Fijar», «Publicar» y «Versiones», «Ejecutar», la pestaña «Ejecuciones», el registro, el aviso de un fallo y lo que se guarda de cada ejecución.
  - **5.9 Cómo empieza: los disparadores** (AU-110 a AU-119, AU-220): la tabla de disparadores con su fase, quién puede iniciar una automatización, «Programada», «Cuando cambia una colección» y «Esperar».
  - **5.10 El catálogo de pasos** (AU-120 a AU-128, AU-187, AU-201 a AU-203, AU-221, AU-246 a AU-248): los pasos por categoría: «Colección», «Si», «Elegir rama», «Combinar», «Preguntar», «Avisar», «Responder», las piezas y las automatizaciones de Boni.
  - **5.11 Páginas y toda la app** (AU-130 a AU-139, AU-222): los bloques con nombre y sus eventos, los pasos de «Página», los bloques con datos de una automatización, el chat de una página y el menú de una fila.
  - **5.12 La conversación, la IA que propone, el MCP y los paquetes** (AU-140 a AU-147, AU-231): un modelo solo propone un borrador, «Pedir a Boni», el turno de la conversación, las herramientas del MCP, paquetes, plantillas y funciones guardadas.
  - **5.13 Migración** (AU-150 a AU-152, AU-223 a AU-229): la conversión de los flujos a automatizaciones: la tabla de traducción, cuándo pasa y cómo se vuelve, la convivencia de los dos motores y lo que se quita al terminar.
  - **5.14 Dónde se cumple cada condición**: tabla de las condiciones del §1 con los puntos que cumplen cada una.
  - **5.15 Lo que Boni aprende de sus respuestas** (AU-207 a AU-212): las señales y la cuenta de cada celda, la sugerencia de pasar a «Sí», volver a preguntar cuando falla y los límites de aprender.
  - **5.16 Modelos sin usos** (AU-232 a AU-245): «Modelos» como una lista de modelos cargados, «De la cuenta», las etiquetas, una evaluación por modelo, el «Modelo» de un paso y el cambio desde los cuatro usos.
  - **5.17 El correo, rehecho como una automatización** (AU-249 a AU-255): «Leer correo» en diez pasos que su panel explica, qué decide lo que guarda, la duda de la «Decisora» y la conversión del correo.
  - **5.18 El turno, entero en el motor nuevo** (AU-256 a AU-267): lo que aún corre en el motor de antes, las reglas para moverlo, la prueba diferencial, lo que no se hace y el plan de sus PR.
- **6. Seguridad: qué aguanta y qué cambia** (AU-160 a AU-171, AU-183 a AU-186, AU-193, AU-195, AU-204 a AU-206, AU-230): dónde corre el código, qué puede tocar y quién decide las escrituras: la caja, las etiquetas, la política como suelo, lo que no pregunta y, en «¿Aguanta?», lo que puede salir mal.
- **7. Qué cambia en el código (cuando toque)**: por paquete y por app: `packages/automations`, la caja, el servidor, el agente, las vistas, la web y lo que sale en la F16.
- **8. Fases**: la tabla de fases (Antes, F14a a F19 y FM) con su criterio de hecho y su «Estado», que `make check` compara con las pruebas, y su orden.
- **9. La cola, adaptada**: qué le pasó a cada tarea de la cola al decidirse este diseño.
- **10. Decisiones**: las decisiones numeradas, de la 1 a la 33: en cada una, la recomendada, la que se descartó y lo que se vería al final.
- **11. Principios que entran o cambian (cada uno con su prueba, en el PR de su fase)**: tabla de principios con su prueba y su fase.

**Decidido el 2026-11-15: las opciones recomendadas** (las nueve del §10). Nada construido todavía. El arreglo
de «Antes» es la tarea 124 y las fases son las tareas 125 a 130 (F14a a F16), la 87 (F17), la 88 (F18) y la 89
(F19) (§8); la cola quedó adaptada ese día como dice el §9.

Propuesta (2026-11-15). Lo pedido: algo muy similar a n8n, tanto en funcionalidad como en manera de interactuar,
que dé mucho control al usuario y a la vez sea usable, no un mar de opciones y desplegables
arbitrarios; la interfaz es lo más importante. Lo decidido está en el §10.

Sustituye el editor y el motor de `docs/flujos.md` (F1–F6) y rehace la parte de flujos de `docs/sistema.md` (F7–F13);
lo que se queda de los dos está en el §2. Cinco decisiones anteriores cambian, y cada una está en el §10: el
JavaScript libre, el sitio de las cajas en el lienzo, que un flujo llame a otro, la forma de «Función» y lo que un
flujo escribe solo en segundo plano. El resto de la seguridad del núcleo (`docs/nucleo.md` §7) no cambia: el modelo
sigue sin ser de fiar y toda escritura la sigue decidiendo el código (§6).

Las diez pantallas están dibujadas en `docs/maquetas/automatizaciones.html`: un boceto en HTML con datos inventados,
no la app (se abre en un navegador, en una ventana ancha). Se borra cuando la fase F14 tenga sus capturas de
referencia (I-07).

Los puntos del §5 van numerados (AU-nn) con su estado y su fase, como pide la tarea 66: una fase solo está hecha
cuando cada punto suyo tiene su prueba.

## 0. Resumen

- **Una automatización es un dibujo de pasos unidos por flechas, como en n8n.** Un paso que la inicia (el
  disparador), pasos que leen, transforman, deciden y escriben, y ramas. Por las flechas pasan filas. Se arrastra, se
  conecta, se prueba paso a paso y se ve lo que entra y lo que sale de cada uno.
- **Abrir un paso enseña tres columnas y pocas cosas**: lo que le entra, sus parámetros y lo que sale. Como mucho
  siete parámetros a la vista; lo opcional está detrás de «Añadir opción»; lo que vale para todos los pasos (qué
  hacer si falla, reintentar, una nota) está en una pestaña «Ajustes» igual en todos. Una prueba cuenta los
  parámetros de cada paso del catálogo: el «mar de opciones» no puede volver sin que falle.
- **JavaScript donde haga falta.** Cualquier valor puede ser una expresión `{{ }}`, y hay un paso «Código». El código
  recorre listas, consulta colecciones con filtros y cruza unas con otras. Corre en la caja, sin red; guarda en una
  colección solo si su conexión lo permite, y lo que puede cambiar se ve en su tarjeta antes de ejecutarlo (decidido el
  2026-11-16). Quien guarda es siempre el motor, con la política, como en los pasos «Colección».
- **El paso «Agente» es una IA conectada a las colecciones que tú digas, con límites.** Por cada colección: si puede
  leer, crear, modificar o eliminar («No», «Preguntar» o «Sí»), en qué filas y en qué campos. Cómo lee lo decide la
  IA o lo dice tu código. Una frase resume siempre lo que puede hacer. Esto n8n no lo tiene: allí el límite es la
  forma de cada nodo y hay que abrirlos uno a uno para saber qué puede hacer un agente.
- **La sección se llama «Automatizaciones» y el concepto llega a toda la app.** Un botón, un control o una página
  inician una automatización y le pasan sus valores; una automatización pone valores y enseña datos en los bloques
  de una página. Cada bloque tiene un nombre y un identificador por debajo, como cada paso.
- **Se copia de n8n la manera de trabajar, no sus tropiezos.** Lienzo, vista del paso con entrada y salida,
  arrastrar un campo para citarlo, probar un paso, fijar datos, publicar aparte de guardar, la pestaña de
  ejecuciones. No se copia: la misma acción en ocho sitios con nombres distintos, opciones que cambian el resultado
  escondidas en un desplegable, tres lenguajes que se parecen, que el orden dependa de dónde está dibujada cada caja.
- **El motor se rehace.** Hoy un flujo es una lista de pasos con una sola pieza de datos por paso; pasa a ser un
  grafo por el que corren filas. Se queda todo lo que protege: la política, las etiquetas, la caja, los lectores en
  cuarentena, el diario con Deshacer, la Bandeja, las versiones y el mapa calculado.
- **Seis fases (F14–F19)**, cada una con algo que el dueño ve: el motor, el lienzo, el JavaScript y publicar (la F14, en
  cuatro partes); la IA con conexiones; lo de Boni y lo suyo, migrado, con el MCP nuevo y sin el editor viejo; las
  páginas; más disparadores y automatizaciones que llaman a otras; paquetes y la IA que propone. Antes, un arreglo
  pequeño: el resumen de la mañana que falla (§8).
- **«Modelos» deja de tener usos (decidido el 2026-11-18, §5.16).** Una lista de modelos cargados; el chat elige
  uno; un paso de IA elige uno o una etiqueta que el dueño puso a varios; la evaluación pasa a ser una marca del modelo,
  una por modelo. Fase FM, sin construir; sus decisiones, en el §10 (22 a 25).
- **Salir fuera no está en estas fases** (peticiones HTTP, webhooks, credenciales, enviar un correo). Es mucho de lo
  que se hace con n8n y aquí queda para después, en una fase propia (F20) con su diseño (decisión 9 del §10).

## 1. Lo que se pidió (2026-11-15)

Las condiciones, numeradas para poder comprobar el diseño contra ellas (la tabla del final del §5 dice dónde se
cumple cada una):

| | Condición | Detalle |
|---|---|---|
| C1 | Muy parecido a n8n, en lo que hace y en cómo se maneja | Tanto en lo que hace como en la manera de interactuar y de gestionar flujos |
| C2 | Sin muchas opciones de golpe, ni en el flujo ni al abrir un paso | Hoy hay muchas opciones a la vez, poco estructuradas, también al hacer clic en un paso |
| C3 | JavaScript embebido | Para recorrer listas de datos o consultar colecciones con filtros |
| C4 | Un paso de IA conectado a colecciones, con código o decidiendo ella | Una IA conectada a varias colecciones, con JavaScript que dice cómo hacer esas peticiones y las referencias cruzadas, o que decide ella cómo gestionar las lecturas |
| C5 | Límites en esas conexiones | Poder impedir eliminar, crear o modificar, o poner filtros a ciertas acciones |
| C6 | La sección se llama «Automatizaciones» | Se entiende mejor que «Flujos» |
| C7 | Lo mismo dentro de una página y en toda la app: un botón que actúa sobre otros bloques; valores de un formulario que van a una IA, o que ajustan una búsqueda que calcula una gráfica | Un botón se relaciona con otros elementos de la página (por sus ids), como gráficas; toma valores de un formulario y se los pasa a una IA, o ajusta con ellos una búsqueda en colecciones que calcula gráficas. El concepto de automatización vale para todos los elementos de la aplicación |
| C8 | Mucho control, pero usable; la interfaz es lo más importante | Una interfaz usable en la que el usuario tiene el control |
| C9 | Lo pendiente de flujos e IA se concilia con esto o se desecha | Lo que está en tareas se concilia con esto o se desecha |
| C10 | Se puede rehacer el código y los datos | No se fuerza a encajar en el código de hoy |
| C11 | Estudiar n8n a fondo, documentación y código, y sacar de él lo que valga | Ver todo lo que hace y cómo lo hace, y qué sacar de él para Boni (probablemente mucho) |

Con esto queda decidida la decisión 1 de la tarea 103 (ni A ni B ni C tal cual: un editor libre como el de n8n, con
«Agente» como un paso más de cualquier automatización) y se reabren cinco decisiones anteriores (§10).

## 2. Lo que hay hoy (T-05)

**Lo que se queda, porque es lo que hace que Boni sea de fiar y n8n no lo tiene:**

- La política (`packages/agent/src/policy.ts`, `docs/nucleo.md` §7.5): cada llamada pasa por `decide`, que permite,
  niega, pide confirmar o propone. Un dato de fuera nunca es un destino (P2, P14), una escritura con datos de fuera
  se propone (P4), eliminar se confirma (P5). En una automatización publicada, mandar a la papelera con el «Sí» del dueño para esa colección no pregunta (AU-186, 2026-11-16), y lo que un paso suyo escribe con ese «Sí» se guarda
  también si viene de fuera, con su etiqueta (decisión 11 del §10); borrar para siempre no existe en ella (AU-122).
- Las etiquetas: cada valor sabe de dónde viene (del dueño, propio, importado, de un modelo, de fuera) y cómo de
  sensible es, y al mezclarse gana lo peor. Lo privado no llega a un modelo.
- La caja (A-08): QuickJS en un contenedor sin red ni disco, un intérprete nuevo por llamada.
- Los lectores en cuarentena: el texto de fuera (un correo, una web) lo lee un modelo que solo puede devolver una
  forma cerrada. El modelo que planifica no lo ve nunca.
- El diario de operaciones con Deshacer, la Bandeja de propuestas y la fiabilidad por clases (A-13).
- Borrador y versiones (D-55): un borrador se guarda solo y nunca se ejecuta; lo que corre es una versión.
- «Probar» no escribe, no avisa y no propone (D-43).
- El mapa calculado de qué lee y qué escribe cada flujo (A-16, D-48), que al dueño le gustó (tarea 84).
- Las páginas conectadas (tarea 87): valores de página («Control»), botones que hacen algo (`/api/agent/press`),
  el chat de una página.
- Los filtros avanzados de las vistas (tarea 75, `FilterItem` en `packages/views/src/page.ts`): reglas por campo con
  catorce operadores (dos, «hasta» y «desde», de la tarea 220) y grupos «y»/«o» de un nivel, con el valor fijo o tomado de un control de la página.
- Las piezas de Boni dentro de «Leer correo» (A-19) y lo que hace Boni como flujos a la vista (tarea 83).

**Lo que se rehace:**

- El formato. Un flujo es `{version, steps[]}`: una lista en orden, sin grafo; las «flechas» del editor se deducen
  de las referencias `$paso.campo`. Cada paso da un solo valor. Repetir es `each` (hasta 50), condicionar es `when`.
  No hay ramas de verdad, ni filas que pasen, ni salidas con nombre.
- Los valores. Un parámetro es un literal, una referencia o una de unas 25 funciones puras anidadas hasta tres
  niveles. No hay JavaScript: se decidió así el 2026-11-05 (`docs/flujos.md` §6, decisión 3).
- El editor (`FlowEditor.tsx`, 2.064 líneas; `FlowStepPanel.tsx`, 692): la barra tiene diez controles y hasta tres
  barras más debajo; el panel de un paso enseña a la vez entre 19 y 22 controles para un «Crear» corriente («Entra»,
  el cuerpo, «Solo si», «Para cada», «Junto con», «Sale»), con el identificador del paso y referencias `$…` a la
  vista. El panel del disparador solo ofrece dos de los ocho que existen. El editor no tiene la lista de sus propias
  ejecuciones.
- El lienzo se ordena solo y no se puede colocar (I-26).
- El «Agente» solo existe como chat de una página, con cinco acciones fijas; no es un paso de cualquier flujo.
- «Función» + «Aplicar cambios» (tarea 93, D-52) es la única forma de meter código, y solo como extensión.
- En segundo plano un flujo nunca escribe: todo va a la Bandeja (P7).

**Lo que se va:** el lenguaje de planes como formato de lo que el usuario guarda (se queda como lo que escribe un
modelo en un turno, §5.12), `flowLayout.ts`, `flowEdit.ts`, `FlowEditor.tsx`, `FlowStepPanel.tsx`, `ExprField.tsx` y
los pasos «Solo si», «Para cada» y «Junto con» como campos de todos los pasos.

## 3. n8n: lo que se toma, lo que se mejora y lo que no

Leído: su documentación y su código (el editor, la vista del nodo, el motor actual y el nuevo que están haciendo, los
nodos de IA, las expresiones y el nodo de código, el catálogo). Su licencia (Sustainable Use) no deja copiar código,
textos ni iconos: de aquí salen ideas y maneras de trabajar, escritas de nuevo.

### 3.1 Se toma

| De n8n | En Boni |
|---|---|
| El lienzo: cajas, flechas que se arrastran, «+» en una flecha para meter un paso, menú de clic derecho, ordenar, deshacer | Igual (§5.7). Lo de I-24 se queda |
| Los datos son filas que pasan por las flechas, y cada flecha dice cuántas pasaron | Igual (§5.1, §5.2) |
| Abrir un nodo: entrada a la izquierda, parámetros en el centro, salida a la derecha | Igual: es lo que más ordena (§5.7) |
| Cada valor es fijo o una expresión, y debajo se ve lo que vale con la fila actual | Igual (§5.3) |
| Arrastrar un campo de la entrada a un parámetro para citarlo | Igual |
| Pocos parámetros a la vista, lo opcional detrás de «Añadir opción», lo común en «Ajustes» | Igual, y con una prueba que lo guarda |
| Ejecutar un solo paso reutilizando lo ya calculado; fijar la salida de un paso para no repetirlo | «Probar paso» y «Fijar» (§5.8) |
| Guardado solo; «Publicar» aparte hace la versión que corre | Es lo que ya dice D-55, con la palabra de n8n |
| La pestaña de ejecuciones: la lista y el lienzo de cada una con sus datos | Igual, más «Deshacer lo que hizo» |
| El panel para añadir un nodo: buscar y elegir por lo que quieres hacer | Igual, con categorías que no se pisan |
| El nodo de código con dos modos (todas las filas, cada fila) | Igual (§5.4) |
| Una IA con herramientas colgando por debajo, cada parámetro fijo o «lo decide la IA» | El «Agente» y sus conexiones (§5.5, §5.6) |
| Aprobar antes de que la IA use una herramienta: permitir, preguntar, bloquear | Los estados de cada permiso de una conexión: «No», «Preguntar», «Sí» |
| Un disparador «lo llama otra automatización» que declara qué campos pide | «Disparado por el usuario» con sus campos (§5.9) |
| «Simular» en las escrituras de sus tablas: devuelve el antes y el después | «Probar» lo hace en todas |
| Su motor nuevo: el estado de cada paso en su fila, y un paso se decide cuando todo lo que le llega ha acabado | El motor (§5.2) |
| Sus apps: una pantalla enlazada a automatizaciones y tablas con permisos | Las páginas de Boni (§5.11) |

### 3.2 Se mejora

| En n8n | En Boni |
|---|---|
| No hay un objeto de permisos: lo que una IA puede hacer es la suma de sus nodos, uno por operación | Una conexión por colección, con sus permisos y una frase que los resume |
| El modo «rellenar todas las columnas» deja a la IA escribir cualquiera | Al conectar solo se lee; cada permiso se da a mano |
| Tres lenguajes parecidos (expresiones, código, ayudas que solo valen en uno) y dos motores (vista previa y ejecución) | Un lenguaje, las mismas ayudas y un solo motor: la caja |
| `console.log` sale en la consola del navegador | Sale en la «Consola» del propio paso, debajo de su salida |
| El nombre del nodo es su identidad: renombrar reescribe todo y a veces se deja algo | Identificador fijo por debajo y nombre encima |
| Qué rama corre antes depende de dónde está dibujada | El orden nunca depende del dibujo |
| Para volver a juntar ramas hace falta un nodo, y una salida sin conectar pierde filas en silencio | Las filas que llegan a un paso se juntan solas; una salida sin conectar enseña cuántas filas se quedaron ahí |
| Opciones que cambian el resultado escondidas en el desplegable de opciones (la rama por defecto, que corran todas las que coincidan) | Lo que cambia el resultado siempre está a la vista |
| El filtro de borrar une las condiciones con «o» por defecto: añadir una condición borra más | «Todas» por defecto; modificar y eliminar piden al menos una condición |
| Cinco maneras de filtrar según el nodo | Un filtro: el de las vistas |
| La misma acción con dos nombres (ejecutar el paso, probar el nodo) y en ocho sitios | Una palabra por acción, en toda la app |
| Un nodo guardado se queda en su versión para siempre; para pasar a la nueva hay que borrarlo y ponerlo otra vez | Boni migra las automatizaciones al desplegar |
| Saber que una fila cambió es cosa del usuario (elegir un campo de fecha, sondear cada minuto) | El diario de Boni sabe qué campo cambió, de qué a qué |
| Ajustes del flujo en un diálogo de 17 filas con su «Guardar» dentro de un editor que guarda solo | Pocos ajustes, guardados solos |

### 3.3 No se toma

- **Los datos fuera de las colecciones** (variables, datos estáticos del flujo, tablas propias): en Boni el almacén
  son las colecciones.
- **Nodos de cientos de servicios**: no se hacen.
- **Peticiones HTTP, webhooks, credenciales y enviar un correo**: no en estas fases. Una automatización no llama a
  servicios de fuera ni envía un correo hasta que eso tenga su diseño; cuando llegue, entra por la política: el
  destino lo escribe el dueño y se confirma. Es mucho de lo que se hace con n8n: irá después, en una fase propia (F20)
  con su diseño (decisión 9 del §10).
- **El bucle clásico del agente**, donde el modelo ve tal cual lo que devuelve cada herramienta: en Boni el modelo
  escribe planes que el código interpreta, y el texto de fuera solo lo leen los lectores en cuarentena (A-01).
- **Que probar escriba de verdad**: en n8n ejecutar el borrador envía y escribe. En Boni «Probar» ensaya (D-43).
- **Sub-nodos para el modelo, la memoria y el formato de salida**: son parámetros del paso, no cajas.
- **Meter n8n dentro de Boni**: su licencia no lo permite para esto y no conoce etiquetas ni política.

## 4. Las palabras

| Palabra | Qué es | Antes |
|---|---|---|
| **Automatización** | Un dibujo de pasos que hace algo cuando algo pasa | Flujo |
| **Paso** | Una caja del lienzo. n8n dice «nodo» en su código y «step» en sus botones | Paso |
| **Disparador** | El paso que la inicia. El manual se llama «Disparado por el usuario» (I-24) | Disparador |
| **Flecha** | La línea de la salida de un paso a la entrada de otro | La que se deducía de una referencia |
| **Fila** | Lo que pasa por una flecha: un objeto con campos. Lo que n8n llama *item* | Un valor por paso |
| **Conexión** | El enlace de un paso con una colección, con lo que le deja hacer en ella | La lista fija de acciones del chat |
| **Expresión** | Un valor calculado con JavaScript entre `{{ }}` | Funciones anidadas |
| **Probar** / **Probar paso** | Un ensayo: lee y calcula de verdad, no escribe | Probar |
| **Publicar** | Hacer del borrador la versión que corre | Guardar |
| **Ejecución** | Una vez que corrió, con lo que hizo cada paso | Ejecución |
| **Bloque** | Una pieza de una página: botón, control, gráfica, tabla, chat. Con nombre | Bloque (solo los controles tenían nombre) |

Una palabra por cosa, la misma en el lienzo, la vista del paso, el registro, el mapa, la conversación y el MCP (I-27).

## 5. La estructura

El ejemplo que acompaña todo el capítulo (y el boceto), con datos inventados: **«Resumen semanal de gastos»**.

```
Disparado por     Buscar gastos       Agrupar por         Analista            ¿Algo raro?  ── sí ──▶ Avisar
el usuario   ──▶  (Colección)    ──▶  categoría      ──▶  (Agente)       ──▶  (Si)
                  128 filas           (Código) 6 filas       ┆  1 fila         └─ no (0 filas)
                                         ┆                   ┆
                                     Categorías     Gastos · Categorías · Notas
                                     (lee)          (lee)    (lee)        (pregunta antes de crear)
```

### 5.1 Una automatización es un grafo

```ts
interface Automation {
  format: number;                     // the version of this format: a deploy migrates what was saved (AU-08)
  id: string; version: number; name: string;
  steps: Step[];
  arrows: Arrow[];                    // from one output of a step to one input of another
  settings: AutomationSettings;       // limits and what to do when a run fails (§5.2)
}
interface Step {
  id: string;                         // fixed, never shown
  name: string;                       // unique in the automation; shown, and what expressions cite
  type: string;                       // one entry of the catalogue (§5.10)
  params: Record<string, Param>;      // a literal, or { expr: string }
  connections?: Connection[];         // the collections this step may touch (§5.5)
  settings?: StepSettings;            // the same for every step type (§5.7)
}
interface Arrow { from: { step: string; output: string }; to: { step: string; input: string } }
```

- **AU-01** (F14a, hecho) · Una automatización es un grafo de pasos y flechas guardado como datos, con versiones.
  En la F14a es el formato: lo guardado se lee y se vuelve a escribir igual, y lleva su número de versión. Publicar
  y guardar cada versión es de la F14d (AU-95, AU-98).
- **AU-02** (F14a, hecho) · Cada paso tiene un identificador fijo que no se ve y un nombre único que se ve. Las
  flechas y lo guardado usan el identificador; las expresiones citan el nombre. Cambiar el nombre reescribe las
  expresiones que lo citan (y el código, desde la F14c), y nada se rompe.
  Hecho en la F14c (E2): `renameStep` reescribe `$('…')` en el JavaScript de los `{{ }}` y en el «Código», con
  comillas simples, dobles o invertidas, sin tocar un texto ni un comentario que digan lo mismo.
- **AU-03** (F14a, hecho) · Un paso tiene una entrada y una o más salidas con nombre («sí» y «no» en «Si»,
  «error» si se pide). A una entrada pueden llegar varias flechas y de una salida pueden salir varias. Las
  excepciones las dice el catálogo: un disparador no tiene entrada, «Combinar» tiene dos con nombre (AU-124) y
  «Parar con error» no tiene salida.
- **AU-04** (F14a, hecho) · Por las flechas pasan filas: objetos con campos. Una fila leída de una colección
  recuerda de qué fila guardada viene, para poder modificarla o eliminarla después sin buscarla otra vez.
  Desde la tarea 262 (`docs/datos.md` DT-15, DT-16): si la fila cambió entre leerla y modificarla, entra lo que no
  chocó; donde una persona cambió el mismo campo queda lo suyo y lo otro va a la Bandeja. Solo se para con
  `row.changed` lo que cambió otra automatización en el mismo campo, y lo que se elimina.
- **AU-05** (F14b, hecho) · El sitio de cada paso se guarda aparte de la automatización. Mover un paso no hace
  una versión ni enciende «Publicar»; un paso sin sitio lo coloca Boni junto al paso del que cuelga; «Ordenar»
  recoloca todo. (Cambia I-26; decisión 2 del §10.)
  En la F14b: los sitios se guardan en el servidor, por automatización y no por dispositivo, al soltar el paso (una
  llamada aparte de la del borrador). Mover y «Ordenar» entran en el Deshacer del lienzo (AU-68) como cualquier otro
  cambio. Un paso sin sitio va a la derecha del paso del que cuelga, a su altura, y debajo si ese hueco está ocupado;
  un disparador nuevo, debajo del último disparador. Un paso que no cuelga de nada (el «+» de arriba) va a la
  derecha de la caja más a la derecha de la primera fila; el del clic derecho, donde se hizo el clic. El sitio que
  Boni le da a un paso al añadirlo se guarda como si el dueño lo hubiera soltado: ya no se mueve solo.
  Hecho en E: mover una caja no envejece ninguna prueba (AU-92). Falta: que una caja soltada siga ahí al recargar y
  en otra ventana, con el servidor de verdad (G, la app de escritorio).
  Hecho en C2: el sitio se guarda al soltar, aparte del borrador y sin «Guardando…»; un paso nuevo va junto al suyo y
  no mueve ningún otro; «Ordenar» y su Deshacer. Un disparador nuevo debajo del último y un paso que no cuelga de nada
  a la derecha de la caja más a la derecha los guarda la prueba de `places.ts` (en la F14b el catálogo tiene un solo
  disparador). Un paso sin sitio guardado se coloca por sus flechas cada vez que se pinta, hasta que se suelta o se
  añade un paso: así queda. Hecho en G: en la app de escritorio sobre el servidor real, una caja soltada sigue ahí al
  recargar, al cerrar la app y abrirla y en la app de otro ordenador de la cuenta; un sitio que el servidor rechaza
  (4xx) no se reintenta, y uno que no llega dice «Sin guardar · Reintentar» y se guarda al volver el servidor.
- **AU-06** (F14a, hecho) · Una automatización puede tener varios disparadores. Cada ejecución empieza en uno.
- **AU-07** (F14a, hecho) · No hay ciclos: el editor no deja conectar una flecha que vuelva atrás. Repetir por
  tandas es un paso («Por tandas», AU-119), no un dibujo. En la F14a lo dice la validación (una automatización
  con un ciclo no es válida) y el motor da la pregunta que el lienzo hará en la F14b: «¿esta flecha cerraría un
  ciclo?».
- **AU-08** (F14a, hecho) · Cada tipo de paso existe una sola vez. Cuando cambia, el despliegue migra las
  automatizaciones guardadas; no hay pasos «de una versión anterior».

### 5.2 Cómo se ejecuta

- **AU-10** (F14a, hecho) · Un paso se decide cuando han terminado todos los pasos de los que le llega una
  flecha. Se ejecuta si alguna trae filas; si no, queda «saltado», y lo que cuelga solo de él también. Un paso al
  que no se llega desde el disparador de esta ejecución cuenta como terminado sin filas (AU-06).
- **AU-11** (F14a, hecho) · Si a un paso le llegan filas por varias flechas, se juntan en un orden fijo y el paso
  corre una vez. No hace falta ningún paso para volver a juntar ramas.
- **AU-12** (F14a, hecho) · El orden de ejecución no depende de dónde está dibujado cada paso: dos
  automatizaciones iguales con las cajas en otro sitio hacen lo mismo, en el mismo orden.
- **AU-13** (F14a, hecho) · Cada tipo de paso dice si trabaja «por fila» o «con todas», y el motor da la vuelta.
  Cada fila que sale de un paso «por fila» sabe de qué fila de entrada viene, así que `$('Otro paso').item` siempre
  encuentra la suya; tras un paso «con todas» que rehace las filas, dice que no puede y propone `.first()` o `.all()`.
- **AU-14** (F14a, hecho) · Una flecha sin filas no arranca lo que sigue. El ajuste «Seguir sin filas» de un paso
  hace que lo que sigue corra con una lista vacía (para decir «no hay nada», por ejemplo). No se inventa una fila
  vacía, como hace n8n. Con una lista vacía, un paso «por fila» que lee o escribe («Crear una fila») corre una vez
  sin fila actual: sus valores fijos valen, y citar `$json` falla diciendo que no hay fila; uno que solo cambia o
  reparte las filas que le llegan («Si», «Filtrar») no da ninguna.
- **AU-15** (F14a, hecho) · De cada ejecución se guarda, por paso: su estado (en cola, en marcha, hecho, falló,
  saltado, parado, esperando), cuántas filas entraron y salieron por cada salida, cuánto tardó, lo que salió y, en
  los pasos de IA, lo que costó. En la F14a el motor devuelve ese registro; guardarlo es de la F14d, el coste
  llega con los pasos de IA (F15) y «esperando», con los pasos que esperan (F15, F18).
- **AU-16** (F14a, hecho) · Si falla un paso: «Parar» (por defecto), «Seguir» o «Salir por error», que le añade
  una salida «error» con las filas que fallaron y el motivo. Reintentar hasta 5 veces con espera. Lo dice el paso en
  «Ajustes».
- **AU-17** (F14d, hecho) · Los límites de una ejecución (pasos, llamadas a modelos, filas escritas, tiempo)
  están en los ajustes de la automatización con valores prudentes; el código tiene su techo (P12, P13). Parar por un
  límite dice cuál fue y lleva a ese ajuste.
  En la F14d: son cuatro números con nombre (`AUTOMATION_LIMITS`, `packages/automations`; `RUN_LIMITS` ya es el
  nombre de los de P12 en `packages/agent`), cada uno con su valor por defecto y su techo. Los valores están
  razonados, no medidos; el constructor los mide con el volumen del dueño y los corrige aquí. Los de tiempo y filas
  escritas se aceptaron el 2026-11-16 (decisión 12 del §10): si la medida pide otro número, el constructor lo
  dice en su PR como duda para él y no lo cambia.
  Hecho en E2: `AUTOMATION_LIMITS` y `limitsOf` (`format.ts`) con la tabla de arriba; `limit.over` en la validación
  (también deja la ejecución sin empezar); el motor para con `run.limit` (`LimitPassed`, sin reintentos ni «Si falla»)
  por tiempo y por pasos antes de empezar cada paso, y por filas escritas antes de preguntar a la política: un
  «Colección» cuenta sus filas de entrada antes de la primera, «Las que cumplan…» las que encontró, un «Código» las
  que pidió, y la puerta cuenta además cada cambio. Medido con 3.000 filas en el motor de pruebas, dentro de su
  tiempo; los números de la decisión 12 no piden otro. Las palabras de la parada y de `limit.over`, en las dos
  lenguas (`words.ts`). «Las que cumplan…» con varias filas de entrada para a medias, como dice arriba, y así lo
  sostiene `limits.test.ts` («AU-17 · «Las que cumplan…» with several rows arriving…»). Las llamadas a modelos las cuenta `countModelCall` (AU-206).
  Hecho en S2, en el servidor de verdad: con 3.000 filas que cumplen la condición en un almacén de 12.000 registros,
  la ejecución para por defecto sin una operación en el registro; «Las que cumplan…» con dos filas de entrada para
  a medias, lo que guardó la primera se queda y «Deshacer lo que hizo» deja el almacén como estaba (decisión 14).
  Hecho en la tarea 137: con el límite subido, «Las que cumplan…» guarda el cambio de cada fila de entrada en una
  transacción. La puerta de la ejecución (`writeAll` de `Run.gate`, `engine.ts`) pregunta a la política por cada fila,
  con la misma llamada que al guardar una sola (`collection-batch.test.ts`), antes de guardar ninguna, y guarda las que
  permite con `applyAll`; si niega una o una fila cambió desde que se leyó, no se guarda ninguna de ese cambio, y lo
  que guardaron las filas de entrada anteriores se queda (decisión 14). Las que pediría preguntar esperan al dueño y las
  demás se guardan, como antes. El índice de búsqueda ya no se recorre por fila (migración 31). Las dos `it.todo` son
  pruebas con su tiempo (`runs.test.ts`, `@boni/pace`). Medido a mano (`BONI_MEASURE`), en un portátil: 3.000 filas de
  un almacén de 12.000 se guardan en 2,3 s y se deshacen en 1,8 s; las 12.000, en cuatro cambios, en 8,7 s y 4,4 s;
  aceptar una propuesta de 3.000 cambios, 1,5 s. En el techo, 20.000 filas de un almacén de 20.000 en un cambio se
  guardan en 7,7 s y se deshacen en 7,5 s, y 20.000 creadas una por fila de entrada (una transacción cada una), en 25
  a 34 s. Durante ese tiempo el servidor no contesta a nada.
  Hecho en P1: «⋯ → Ajustes» enseña «Tiempo» y, si un paso escribe, «Filas escritas» (`shownLimits`), cada uno con
  «Por defecto … · máximo …»; por encima de su techo el campo dice «Como mucho …» y no lo guarda, y volver al valor
  por defecto lo quita del borrador (`withLimit`). Una prueba que paró por un límite dice en «Registro» «Cambiar el
  límite», que abre «Ajustes» en ese campo (`stoppedByLimit`). Lo sostienen `publishing.test.ts` y
  `automations-publish.spec.ts`.

  | Límite | Por defecto | Techo | Se ve en «Ajustes» cuando |
  |---|---|---|---|
  | Tiempo | 5 min | 10 min | siempre |
  | Filas escritas | 1.000 | 20.000 | algún paso escribe |
  | Llamadas a modelos | 100 | 200 | algún paso llama a un modelo (F15) |
  | Pasos | 200 | 1.000 | un paso puede repetirse (F18) |

  «El código tiene su techo» es la columna «Techo» de esta tabla, escrita en el código y fuera del alcance de un
  ajuste. P12 y P13 no cambian y siguen siendo de lo suyo: los números de P12 (200 pasos, 40 llamadas) topan el plan
  que escribe un modelo en un turno, y los de P13, cada lectura. Una automatización es un documento que el dueño publica,
  así que sus pasos y sus llamadas a modelos tienen el techo de esta tabla y no el de P12, y el plan de cada ronda de
  un «Agente» (F15) sigue además bajo P12.
  El tiempo nació en 60 s y las llamadas en 20, hasta 40. Cambiados el 2026-12-30 (tarea 129) con lo medido con modelos
  de verdad: un lector que hace una llamada por fila («Resumir» medio o largo) tarda de 0,4 a 1,4 s en cada una, así que
  60 filas pasaban de las 20 llamadas y se perdía lo hecho; y una ronda de un «Agente» tarda de 2 a 20 s según el modelo.
  Los cuatro se cumplen siempre, se vean o no. Los comprueba el motor, que es código puro: el tiempo y los pasos,
  antes de empezar cada paso (el reloj es el de la ejecución, inyectado); las filas escritas, antes de preguntar a
  la política por el cambio de un paso, contando también las que se propondrían. Así «Las que cumplan…» (AU-121)
  sin tope lee como mucho lo que da una lectura (5.000, AU-175) y, si se pasa, falla antes de guardar ninguna de las
  que encontró para esa fila de entrada. Con varias filas de entrada busca y guarda una tras otra, y una posterior
  encuentra lo que guardó la anterior (la primera pasa de «0» a «1» las 600 filas en «0»; la segunda, de «1» a «2»,
  encuentra esas 600: escribe 1.200, y contar antes de guardar habría dado 600), así que no se cuentan todas antes
  de la primera sin cambiar lo que hace el paso. Si el límite se pasa en una fila posterior, lo que guardaron las
  anteriores («Sí») se queda, cada fila con su operación en el registro, y lo que propusieron («Preguntar») queda en
  la ejecución; esa fila no guarda ni propone ninguna. Lo guardado se deshace con la ejecución entera (AU-18, S2). Un
  paso en marcha no se corta (la caja ya corta el suyo a los 5 s, AU-35), así que una ejecución puede pasarse del
  tiempo en lo que tarde un paso. Parar por un límite para la ejecución entera, diga lo que diga «Si falla» en el
  paso (AU-16): el motivo es `run.limit` con el nombre del límite y los dos números, en una prueba también. Lo que
  los pasos anteriores guardaron se queda y se deshace desde la ejecución (AU-18). Se lee «Paró: iba a escribir 3.000
  filas y el límite son 1.000 · Cambiar el límite», y el botón abre «⋯ → Ajustes» en ese número. Los límites son
  parte del documento (`settings.limits`), así que cambiar uno es un cambio del borrador y vale desde que se publica
  (AU-95). Un número por encima de su techo no pasa la validación (`limit.over`): nunca se recorta en silencio. El
  tope de escrituras de la política (P11) no cuenta en una ejecución de una versión publicada, la inicie quien la
  inicie (AU-195): su tope es este (AU-167).
  Lo sostienen `limits.test.ts` (`packages/automations`: cada límite para la ejecución, antes de guardar) y
  `runs.test.ts` (`apps/server/src/automations`: con el volumen del dueño, 3.000 filas que cumplen la condición en un
  almacén de 12.000 registros, para por defecto sin una operación en el registro; con el límite subido las guarda
  en una transacción dentro de su tiempo y «Deshacer lo que hizo» las devuelve).
- **AU-18** (F14d, hecho) · Todo lo que una ejecución escribe es un solo grupo en el diario: se deshace entero
  desde la ejecución.
  En la F14d: el grupo ya existe. Cada operación lleva la ejecución en el registro desde la F14c (AU-174), y
  `undoRun` del almacén las deshace todas, la última primero, en una transacción. «Deshacer lo que hizo» (AU-100) es
  esa llamada: todo o nada. Si una fila cambió después de la ejecución, no se deshace ninguna y se dice cuál («No se
  pudo deshacer: «Comprar pan» cambió después»); nada se pisa. Una fila que el dueño borró para siempre no es un
  cambio que estorbe: lo demás se deshace sin ella, y una ejecución que espera se cancela aunque no quede nada que
  deshacer (tarea 244, `answers.test.ts`). Lo que el dueño aceptó de la propuesta de esa ejecución
  (AU-193) se guardó con la misma ejecución y se deshace con ella. Deshecha, la ejecución lo dice con su hora y el
  botón desaparece: no hay «Rehacer». Vale también para una ejecución de la que solo queda el resumen (AU-103),
  porque deshacer lee el registro de operaciones y no el de la ejecución. Deshacer miles de filas tarda lo que
  guardarlas (AU-174) y entretanto el servidor no atiende: es la tarea aparte del `update` del almacén.
  Lo sostiene `runs.test.ts`: una ejecución de tres pasos que escriben (crear, modificar y mandar a la papelera) deja
  el almacén como estaba; con una fila cambiada después, no deshace ninguna.
  Hecho en S2: `undoAutomationRun` (`runs.ts`; la ruta `POST …/:id/runs/:run/undo` y la acción
  `automations.undo_run`) es el `undoRun` del almacén, todo o nada, y la ejecución guarda cuándo se deshizo; con una
  fila cambiada después lo niega con `changed` y dice cuál. Se deshacen enteras también una que paró a medias por su
  límite y una interrumpida (AU-190). Es el principio A-40.
  Hecho en S3: lo que el dueño acepta de la propuesta de una ejecución se guarda con la misma ejecución en el registro
  (`acceptRun`, `apps/server/src/automations/proposal.ts`), así que «Deshacer lo que hizo» lo deshace con lo demás
  (`proposal.test.ts`); el «Deshacer» de la Bandeja no lo deshace aparte («cannot-undo»).
  Hecho en S4: una ejecución de la que solo queda el resumen se deshace igual (`runs.test.ts`), porque deshacer lee
  el registro de operaciones; lo que no tiene es «Fijar» sus datos (`pinFromRun` contesta `pruned`). Hecho en la
  tarea 137: deshacer 3.000 filas en un almacén de 12.000 tarda 1,8 s, con su tiempo en `runs.test.ts`; el servidor
  sigue sin atender mientras.
  Hecho en P2: «Deshacer lo que hizo» en la barra de una ejecución de «Ejecuciones», solo si escribió y no está
  deshecha; con `changed`, «No se pudo deshacer: «…» cambió después», y deshecha, «Deshecha hoy, 10:20» sin botón.
- **AU-19** (F14a, hecho) · Cada operación de un paso lleva en el catálogo si lee o escribe y si destruye, y de
  ahí salen su efecto para la política, el mapa y la lista de acciones (A-26, tarea 95). No hay una lista aparte.
  En la F14a: el catálogo, y lo que el motor le dice a la política de cada lectura y escritura; el mapa (AU-47) y
  las rutas llegan con sus fases y leen lo mismo.

### 5.3 Los valores: fijo o expresión

- **AU-20** (F14b, hecho) · Un parámetro que es un valor es «Fijo» (su control: texto, número, fecha, una opción
  del campo, una fila) o «Expresión». Se cambia con un botón pequeño, «{ }», que cierra la línea del valor y siempre
  está a la vista; arrastrarle un campo lo cambia también. Hasta la F14c una expresión es texto con citas (AU-21), que
  resuelve el servidor (AU-162); el JavaScript llega con la F14c (AU-22).
  En la F14b: soltar un campo en un valor de texto añade la cita donde está el cursor (al final si no lo hay); en un
  número, una fecha o una opción, la cita sustituye al valor. Pasar a «Expresión» con «{ }» conserva lo escrito,
  como texto de la expresión; volver a «Fijo» deja el control vacío, y las dos cosas se pueden deshacer. Después de una prueba, debajo de un valor que es una expresión se lee lo que da con la primera fila
  de la entrada («= 5 · con la fila 1 de 128»); sin prueba no se lee nada debajo.
  Hecho en F: «{ }» al final de cada valor de la vista, soltar en un texto donde está el cursor y en lo demás en lugar del valor, el paso a
  «Expresión» y vuelta con Deshacer, y lo que da con la primera fila de la última prueba, que se calcula en la app a
  cada tecla, sin preguntar al servidor (A-15).
  Hecho en G (decidido el 2026-11-16, por usabilidad): «{ }» va al lado de su control en todos
  los valores, en una columna: el mismo borde derecho, tamaño y aspecto en un texto, un número, una fecha, una
  opción, una casilla o una expresión, de una condición o de «Campo · Valor», también tras pasar a expresión y
  volver; la papelera de «Campo · Valor» es la de una condición; Tab va de cada control a su «{ }».
- **AU-21** (F14b, hecho) · Arrastrar un campo de «Entrada» a un parámetro lo cita. Una cita sencilla se ve
  como una ficha con el icono de su paso y el nombre del campo («Importe mínimo»), nunca como código; si dos pasos
  tienen un campo que se llama igual, la ficha lleva también el paso («Buscar gastos › Importe»).
  En la F14b: se arrastran los campos de la entrada del paso y los de cualquier paso anterior de su camino, que se
  eligen en la cabecera de ENTRADA (AU-71). Un campo de la entrada directa se cita como `$json.campo`; el de un paso
  anterior, como `$('Paso').item.campo`, y como `$('Paso').first().campo` cuando entre los dos hay un paso que rehace
  las filas (AU-13). La ficha enseña el nombre del campo y nunca su clave (AU-25); en un resultado de «Agrupar» o de
  «Contar o sumar», el nombre se hace con la medida y el nombre del campo («Suma de Importe», «Número de filas»),
  desde `i18n.ts`. Una cita de un paso o de un campo que ya no existe se ve como una ficha en rojo con lo que citaba.
  El icono de la ficha es el del paso del que es el campo (en `$json`, el paso del que cuelga). La ficha lleva
  también el paso cuando otro paso del camino tiene un campo con el mismo nombre. Un paso con dos entradas
  («Combinar») no tiene fila actual: un campo soltado en un valor suyo se cita por su paso, con `first()`.
  Hecho en F: arrastrar desde «Esquema» (de la entrada y de un paso anterior elegido en la cabecera, y un campo de
  una fila relacionada), las tres formas de cita, la ficha con el icono y el nombre (con el paso cuando hace falta),
  la ficha en rojo con el motivo, y el nombre de los resultados. Donde se enseña un valor de una fila («Esquema»,
  «Tabla», «Haría esto», una ficha, lo que da una expresión), una opción se lee por su nombre, nunca por su id;
  «JSON» la deja como está.
- **AU-22** (F14c, hecho) · Una expresión es texto con JavaScript entre `{{ }}`:
  `Hola {{ $json.nombre }}, llevas {{ $('Sumar gastos').first().total }} € este mes`. Escribir `{{` en un valor fijo
  lo pasa a expresión.
  En la F14c: cada `{{ }}` es una cita sencilla (la resuelve el servidor, AU-162) o JavaScript (va a la caja), y las
  dos conviven en un mismo valor. Un `{{ }}` termina en el primer `}}` que deja antes una expresión de JavaScript
  entera, así que un objeto o un texto con `}}` dentro no lo cierran. Dentro va una expresión que da un valor, no
  sentencias. Un valor que es un solo `{{ }}` conserva el tipo de lo que da; con texto alrededor es texto (nada para
  `null`, el JSON para un objeto). Una expresión no lee colecciones: `$col` es solo de «Código» (AU-46). Mientras el
  servidor no le pasa la caja al motor, la validación sigue diciendo que el JavaScript está por llegar.
  Hecho en E1: la caja evalúa las expresiones de una petición para cada fila y las contesta en orden; `undefined` da
  `null`.
  Hecho en E2: leerlos (`codeParts`, `isWholeExpression`, `joinParts`): dónde termina cada `{{ }}`, uno sin cerrar
  da `code.syntax` con su sitio, una sentencia o una asignación no pasan, un valor de un solo `{{ }}` conserva su
  tipo, y `expr.code` solo sale sin caja.
  Hecho en P1: en el editor, un `{{ }}` de JavaScript se ve como su texto en letra de código, junto a las fichas de
  las citas sencillas, y escribir `{{` en un valor fijo lo pasa a expresión con el cursor donde estaba (la prueba de
  AU-22 en `e2e-boni/automations-code.spec.ts`). Con la caja del servidor (S1-b) el motor los manda a la caja al
  probar y al ejecutar: lo comprueba la prueba de AU-27 en la app de escritorio.
- **AU-23** (F14c, hecho) · Debajo de una expresión se ve lo que vale con la fila actual («= 5 · con la fila 3
  de 128»), y se pasa de fila. Si no se puede calcular dice qué hacer: «Sin datos de entrada».
  En la F14c: el valor lo calcula el servidor en la caja (AU-27) con las filas que guardó la prueba y con su hora y su
  semilla. Se pide cuando el dueño deja de escribir, y la respuesta de un texto anterior nunca pisa la de uno posterior.
  Con un paso anterior sin probar o desfasado no se pide nada a la caja y dice cuáles probar. Un fallo se dice debajo,
  con sus palabras.
  Hecho en E3: `preview` (`preview.ts`) calcula el valor con `evaluate`, con la misma caja, con las filas que guardó
  la prueba y con su hora y su semilla (`Kept.clock`); con un paso anterior sin probar o desfasado no pide nada a la
  caja y dice cuáles, en el orden de probarlos; un fallo da su código.
  Hecho en S1: `previewExpression` (`apps/server/src/automations/service.ts`) da ese valor con las pruebas que guarda
  el almacén y con la hora y la semilla de la prueba del paso, sin leer una prueba desfasada: con el «Código» de antes
  cambiado da «sin probar» y cuál (la prueba de AU-27 sobre la caja real).
  Hecho en P1: la ruta `GET …/test/preview` (`routes.ts`, con su prueba), con la fila que se pide; una cita sencilla
  se resuelve en la app y el JavaScript se pide al servidor 300 ms después de la última tecla, y la respuesta de un
  texto anterior no pisa la de uno posterior (mientras llega, la línea se atenúa). «‹ ›» pasa por las filas que
  llegan al paso. Un paso anterior sin probar dice cuáles probar antes, y un fallo dice su línea y su mensaje como
  texto. Cada valor de la petición va escapado del todo (`queryValue`), así que cabe en los caminos que dejan
  pasar `Net.kt` y `paths.cjs` sin cambiarlos (`client.test.ts`). Con 3.000 filas, el servidor calcula cada línea
  mientras se escribe en menos de 600 ms (`box.test.ts`, A-15). Lo comprueban las pruebas de AU-23 en
  `e2e-boni/automations-code.spec.ts` y, en la app de escritorio sobre la caja real, la de AU-27.
  Hecho al cerrar la F14c: en el teléfono la línea dice el valor con la fila de la prueba y la expresión no se puede
  escribir (la prueba «AU-23 · AU-74 · on the phone…» de `e2e-boni/automations-code.spec.ts`).
- **AU-24** (F14c, hecho) · Lo que se puede citar, igual en expresiones y en «Código»: `$json` (la fila actual),
  `$input` (`.all()`, `.first()`, `.last()`, `.item`), `$('Nombre de un paso')`, `$now` y `$today`, `$run` (si es
  prueba, quién la inició), `$page` (vacío: AU-132) y las ayudas de fechas, texto y
  listas.
  Los nombres son los de n8n donde la cosa es la misma (decisión menor del §10).
  En la F14c: la lista es `CODE_GLOBALS` (`javascript.ts`): los de arriba, `$date(valor)` y `console`. `$json` y
  `.item` no existen en un «Código» que corre una vez con todas las filas. `$run` dice si es una prueba y qué la
  inició (`"user"`), nunca un nombre ni un id. `$page` es `null`: la F17 lo dejó así (AU-132). Las ayudas de texto y de listas son las
  de JavaScript (`String`, `Array`, `Object`, `Math`, `JSON`), sin métodos añadidos a sus prototipos: los que n8n
  añade a los valores no se prometen. Un `$nombre` que no está en la lista no pasa la validación.
  Hecho en E1: en la caja, todo lo de la lista con su sentido, `$json` y `.item` fallan con todas las filas, un paso
  que la petición no trae falla por su nombre y nada se añade a los prototipos.
  Hecho en E2: `readCode` lee los mismos nombres en los dos sitios, y la validación da `code.unknownGlobal`,
  `expr.noCurrentRow`, `expr.notBefore`, `expr.cannotPair`, `code.readInExpression` y `code.cannotWait`.
  Hecho en P1: cada uno de esos problemas tiene sus palabras en los dos idiomas (`words.ts`, `words.test.ts`), y se
  ven en la tarjeta del paso en el lienzo, y los de la vista previa debajo de la expresión.
  Hecho en P2: en un «Código», cada problema con sitio se marca en él en su editor, y los demás se dicen debajo
  (AU-36; las pruebas de AU-36 en `code.test.ts` y en `e2e-boni/automations-code.spec.ts`).
- **AU-25** (F14c, hecho) · Los campos se citan por su clave (`$json.importe`); la entrada, el autocompletado y
  las fichas enseñan su nombre («Importe»). Una clave solo se ve donde se escribe código (excepción a I-08): en una
  expresión, en un «Código» y, en la vista de un paso «Código», al lado del nombre de cada campo de su entrada, que
  es donde hace falta para citarlo. Un campo que nace en un «Código» o en una expresión no tiene más nombre que el
  que ahí se le dio, y con ese se ve en los pasos siguientes (`gastado`).
  En la F14c: una clave que la fila no tiene da `undefined`, no un error; el editor la subraya si la última prueba del
  paso citado no dio ese campo (AU-36).
  Hecho en E1: en la caja, una clave que falta da `undefined` y una como `__proto__`, `constructor` o `toString` es un
  campo más, al entrar y al salir.
  Hecho en E2: `readCode` dice qué campos lee el código (`$json.importe`, `$json['importe']`, desestructurando) y, si
  pasa la fila entera o calcula la clave, que los lee todos.
  Hecho en E3: al salir, `rowsOf` toma las claves de lo que dio la caja como campos y nada más: `__proto__`,
  `constructor` o `toString` son campos de la fila y no tocan ningún objeto del motor; al entrar, una fila o la de un
  paso citado con esas claves se manda con ellas, y su etiqueta es la de sus campos, nunca un miembro heredado.
  Hecho en P2: en la vista de un «Código», cada campo de su ENTRADA lleva su clave al lado del nombre («Importe ·
  importe»); el autocompletado del editor es `completions` (tras `$json.`, `$input.first().` y
  `$('Paso').first().`, probado en E2) y escribe la clave enseñando el nombre; en la app lo prueba
  `$input.first().` (`e2e-boni/automations-code.spec.ts`).
  Hecho en la tarea 139: un campo de la ENTRADA arrastrado al editor de un «Código» se escribe por su clave donde se
  suelta, con una marca que enseña dónde irá: `$json.importe` (o `$('Paso').item.importe` si es de un paso anterior)
  en «Una vez por fila», `$input.first().importe` (o `$('Paso').first().importe`) en «Una vez para todas», y la
  clave sola justo detrás de un punto (`codeCitation`, `cite.ts`). El arrastre lleva qué campo es, nunca un texto
  que el editor pegaría tal cual; un editor de solo lectura no lo admite. En la app lo prueban
  `automations-code.spec.ts` (arrastrar escribe la clave donde se suelta, en los dos modos y tras un punto) y
  `cite.test.ts`. Ningún otro sitio enseña una clave.
  Hecho en la tarea 149 (lo que dejó la revisión de la 139): una clave que no es un nombre («nombre
  completo») soltada justo detrás de un punto va entre corchetes en el sitio del punto (`fila["nombre completo"]`,
  nunca `fila.$json[…]`), y la prueba de la app comprueba que ni la vista de otro paso ni las tarjetas enseñan una
  clave.
- **AU-26** (F14a, hecho) · Lo que da forma al paso no puede ser una expresión: la colección, la acción, el modo.
  Se lee en el lienzo y el mapa lo sabe antes de ejecutar (D-48).
- **AU-27** (F14c, hecho) · La vista previa y la ejecución usan el mismo motor de JavaScript, la caja: lo que
  enseña la vista previa es lo que saldrá.
  En la F14c: la vista previa llama a la misma función del motor (`evaluate`, `box.ts`) con la misma caja y con la
  hora, la semilla y la fila de la prueba que guardó las filas. No hay un segundo intérprete en el navegador.
  Hecho en E3: `preview` llama a `evaluate` con la caja que se le da y con la hora, la semilla y la fila de la prueba
  guardada, y da lo mismo que dio la prueba; ningún fichero de la app web evalúa código ni trae un intérprete (lo
  comprueba `box.test.ts`).
  Hecho en S1: la misma igualdad sobre la caja real y el almacén, para una tabla de expresiones con fechas en la zona
  del dueño en los días de cambio de hora de 2026, también a la hora que no existe y a la que hay dos veces, y con azar
  (`apps/server/src/automations/box.test.ts`).
  Hecho en P1: la línea debajo de la expresión. En la app de escritorio sobre el servidor y la caja reales, con
  3.000 filas, lo que dice fila a fila es lo que dio la prueba a esa fila, y lo escrito después lo calcula la caja
  (`e2e-boni-desktop/automations-code.spec.ts`). Falta: que lo mismo valga para «Código» (AU-30, P2).
  Hecho en P2: un «Código» no tiene línea debajo; lo que enseña su SALIDA son las filas que guardó su prueba, y en la
  app de escritorio sobre el servidor y la caja reales, con el código del §5.4 y 3.000 filas, esas filas son lo que
  suman los gastos del almacén, categoría a categoría (la prueba del criterio, que lee las filas guardadas).
- **AU-28** (F14c, hecho) · Las fechas tienen una ayuda propia y pequeña sobre `packages/calendar/src/time.ts`
  (`$now.plus({days: 7})`, `.startOf('month')`, `.format(…)`), con la zona horaria del dueño. La caja no tiene `Intl`,
  así que no se promete la biblioteca de fechas de n8n entera.
  En la F14c: `$now`, `$today` y `$date(valor)` dan una fecha con `plus`, `minus`, `startOf`, `endOf`, `diff`,
  `format`, `toISO`, `toDay`, `toMillis` y sus partes (`DATE_HELP`). La semana empieza el lunes. `format` admite solo
  los patrones de la lista; otro falla diciendo cuál. Como la caja no tiene `Intl`, el servidor manda con cada llamada
  los cambios de hora de la zona (de 1970 a 2100) y los nombres de los meses y los días, calculados con `time.ts`; una
  prueba compara la caja con `time.ts` en los días de cambio de hora.
  Hecho en E1: la ayuda en la caja, comparada con `time.ts` en los días de cambio de hora de Madrid, Nueva York, Lord
  Howe y Calcuta; una fecha fuera de la tabla toma el desfase del extremo más cercano. Las horas propias de un `Date`
  (`getHours`) son las del contenedor, UTC: la ayuda es la que sabe de la zona.
  Hecho en S1: el servidor manda con cada llamada la tabla de la zona (`zoneTable`,
  `apps/server/src/automations/box.ts`), calculada con `time.ts` una vez por zona y guardada, y los nombres de los
  meses y los días (`dateNames`), la semana desde el lunes; una prueba compara la tabla con `time.ts` cada día de 1970
  a 2100 en Madrid, Nueva York, Lord Howe, Calcuta y UTC, y los nombres con los de `time.ts`.

### 5.4 El paso «Código»

```js
// Lo gastado por categoría, con el presupuesto de cada una
const categorias = $col('Categorías').find();
const gastado = {};
for (const gasto of $input.all()) {
  gastado[gasto.categoria] = (gastado[gasto.categoria] ?? 0) + gasto.importe;
}
console.log('categorías con gasto:', Object.keys(gastado).length);
return categorias.map((c) => ({
  categoria: c.nombre,
  gastado: gastado[c.id] ?? 0,
  presupuesto: c.presupuesto,
  pasada: (gastado[c.id] ?? 0) > c.presupuesto,
}));
```

- **AU-30** (F14c, hecho) · «Código» es JavaScript. Su parámetro «Se ejecuta» tiene dos modos, a la vista: «Una
  vez con todas las filas» (por defecto) y «Una vez por fila». Devuelve filas.
  En la F14c: el código es el cuerpo de una función: `return` da el resultado. Una lista de objetos son filas, un
  objeto es una fila, `null` o `[]` ninguna; otra cosa, o no devolver nada, falla diciendo cuál. «Una vez por fila»
  conserva de qué fila viene cada una (AU-13); «Una vez con todas las filas» las rehace y corre también con la lista
  vacía. El código no espera: `await`, `async`, `import` y los generadores no pasan la validación.
  Hecho en E1: en la caja, `return` da el resultado, y no devolver nada, una promesa o lo que no es JSON fallan
  diciendo cuál, en los dos modos.
  Hecho en E3: el paso en el motor, fuera de `CATALOGUE` (`CODE_STEP` y sus dos ejecutores): sus filas, de qué fila
  viene cada una en «Una vez por fila», la lista vacía en los dos modos y «Si falla» por fila. Falta: el paso en el
  editor (pantallas).
  Hecho en P2: «Código» en «Añadir paso», bajo «Transformar» y al buscar «código», sin estar en `CATALOGUE`
  (`BESIDE_CATALOGUE`); nace llamado «Código», con «Se ejecuta» a la vista como dos opciones («Una vez con todas las
  filas», la primera) y su editor (AU-36). En la app de escritorio, el código del §5.4 escrito en él corre sobre
  3.000 filas en la caja real.
- **AU-31** (F14c, hecho) · Lee colecciones solo por las conexiones del paso: `$col('Gastos').find({ where,
  sort, limit })`, `.get(id)`, `.count(…)`, `.sum('importe', …)`. `where` es el mismo filtro de las vistas, escrito
  como una lista de reglas: `[{ field: 'importe', op: 'gt', value: 50 }]`. Citar una colección que el paso no tiene
  conectada no pasa la validación (ni se prueba ni se publica): dice «Conecta «Gastos» a este paso», con el botón
  para hacerlo.
  En la F14c: `$col` cita la colección por su nombre, escrito ahí tal cual (un nombre calculado no se admite: AU-163);
  la conexión la guarda por su clave. Hay tres avisos distintos antes de probar: la colección no existe, no está
  conectada (con el botón) o se cita desde una expresión. `get` de una fila que no existe, o que el filtro de la
  conexión deja fuera, da `null`. Una relación llega como el id de la fila relacionada, nunca con sus campos. Cuando
  la caja no tiene una lectura, la evaluación se detiene ahí; el motor la hace y repite (§6, riesgo 4).
  Hecho en E1: en la caja, `find`, `get`, `count` y `sum` dan lo que trae la petición; sin ello la evaluación se para
  ahí, aunque el código atrape los errores, y dice la lectura tal como se escribió y su clave, y las demás filas de la
  tanda siguen.
  Hecho en E2: en la validación, `code.unknownCollection`, `code.notConnected` con la clave de la colección (lo que
  necesita el botón) y `code.readInExpression`; con cualquiera, el paso ni se prueba ni se publica.
  Hecho en E3: el motor hace cada lectura que pide la caja, por `narrow` y por la puerta de la política, y repite la
  llamada con lo leído hasta que ninguna evaluación necesita más; una operación que no es `find`, `get`, `count` ni
  `sum` es `code.read.query`.
  Hecho en S1: el código del §5.4, con colecciones de otros nombres, corre en una prueba sobre el almacén real con
  3.000 filas y la caja real, y da lo mismo dos veces. Falta: el aviso con su botón en la app (pantallas).
  Hecho en P2: debajo del editor, «Conecta «Gastos» a este paso», una vez por colección aunque se cite dos, con
  «Conectar», que le añade la conexión que lee sin filtros y no guarda nada (nunca con permiso de guardar: eso es
  AU-176); mientras está, «Probar paso» no se puede pulsar y dice por qué. En la app de escritorio, sobre la caja real
  y 3.000 filas, con el código del §5.4. La fila de la conexión en su tabla es AU-41 (P3).
- **AU-32** (F14c, hecho) · El código no escribe por sí mismo (lo de A-09 se queda: pide, y Boni comprueba y
  aplica). Devuelve filas y las escriben los pasos «Colección» que le siguen, que pasan por la política; o pide
  guardar por una conexión que lo permite, y lo guarda el motor (AU-172 a AU-176, decidido el 2026-11-16).
  En la F14c: `$col(…)` tiene `find`, `get`, `count` y `sum` y, para pedir guardar, `create`, `update` y `remove`
  (AU-172); el motor nunca escribe lo que no pasó por la conexión, el análisis y la política (AU-183). Las filas que
  salen de «Código» no son filas guardadas aunque copien su id: el paso «Colección» que le sigue las busca o las casa
  por un campo, no por «Las filas que llegan».
  Hecho en E1: `$col(…)` de la caja tiene solo `find`, `get`, `count` y `sum`, y una expresión no tiene `$col`.
  Hecho en E3: el motor no le pide a la puerta ninguna escritura por lo que responda la caja, y las filas de «Código»
  no tienen origen: un paso «Colección» con «Las filas que llegan» detrás falla con `row.notSaved`.
  Comprobado en P1: la vista previa no escribe (en una expresión no hay `$col`, AU-184).
  Hecho en la F14d (E1): lo que pide un «Código» por una conexión con «Sí» lo guarda el motor, y con «Preguntar»
  espera (las pruebas de AU-186 en `consent.test.ts` y `writes.test.ts`). Hecho en P3: la conexión que lo permite,
  en la app (AU-176).
- **AU-33** (F14c, hecho) · `console.log` se ve en la «Consola» del paso, una franja plegable debajo de su
  salida, con la línea que lo escribió. Un error señala su línea en el editor y dice el mensaje tal cual.
  En la F14c: la consola se guarda con la prueba del paso: hasta 200 líneas de 2.000 caracteres. Las que sobran se
  cuentan («y 340 líneas más») y no hacen fallar el paso. La consola y el mensaje de un error son texto de quien
  escribió el código: se pintan como texto plano y no van al registro del servidor.
  Hecho en E1: la caja da cada línea con su nivel, su texto, la línea del código y, por fila, la fila, cuenta las que
  pasan del tope y corta las largas; un error da su mensaje, su línea y su columna, y lo lanzado que no es un `Error`
  se dice como texto.
  Hecho en E3: la consola queda en el registro del paso (`StepRecord.console`), con sus topes y lo que sobra contado,
  y un paso reutilizado conserva la suya; el mensaje de un error va solo en el registro (`StepError.why`), nunca en
  `StepError.message`.
  Hecho en S1: la consola y el mensaje de un error quedan con la prueba del paso en el almacén del dueño, y ninguno se
  escribe en la salida del servidor (lo comprueba una prueba que escucha `console` y la salida del proceso). Falta
  (pantallas): darlos a la app con la prueba del paso, la «Consola» y la marca en el editor.
  Hecho en P2: el servidor da la consola con la prueba del paso (`StepTestView.console`); la «Consola», plegable
  debajo de la SALIDA, pinta cada línea como texto plano con su línea y, por fila, su fila, deja fuera lo que no es
  una línea de texto y dice «y 340 líneas más»; un fallo marca su línea en el editor y dice el mensaje tal cual. En la
  app de escritorio, el `console.log` del §5.4 se ve con su línea.
- **AU-34** (F14c, hecho) · Sin red, sin ficheros, sin reloj propio (`$now` es la hora de la ejecución) y con el
  azar sembrado: repetir una ejecución da lo mismo.
  En la F14c: `Date.now()` y `new Date()` dan también la hora de la ejecución. La hora se toma una vez al empezar la
  ejecución, y la semilla también; las dos se guardan con ella. El azar de una fila sale de la semilla, del id del
  paso y del sitio de la fila: no depende del tamaño de la tanda ni de los reintentos. «Repetir da lo mismo» vale con
  lo mismo guardado: una lectura de una colección da lo que haya en ese momento. En una prueba, un paso guardado que
  leyó la hora o el azar se reutiliza tal como quedó (AU-91), igual que uno que leyó una colección (su salida dice
  cuándo se probó, AU-72); cuando vuelve a correr recibe la hora y la semilla de la prueba nueva.
  Hecho en E1: en la caja, `Date.now()`, `new Date()` y `$now` dan la hora de la petición, no hay `performance`,
  temporizadores, `Atomics` ni `crypto`, el azar sale de la semilla y del sitio de la fila (igual sola que en una
  tanda), y la respuesta dice si cada evaluación leyó la hora o el azar.
  Hecho en E3: la hora se toma una vez al empezar (`Execution.started`) y la semilla también (`Execution.seed`, cuando
  corrió JavaScript); cada paso recibe una semilla hecha de la de la ejecución y de su id (`seedOf`), cada paso
  guardado guarda las dos (`Kept.clock`) y su registro dice si leyó la hora o el azar (`StepRecord.uses`).
  Hecho en S1: la prueba guarda en el almacén la hora y la semilla de cada paso (`KeptRecord.clock`); «Probar paso» en
  un paso posterior reutiliza lo que dio el «Código» anterior, con su hora, y al volver a correr el «Código» toma la
  hora y la semilla de la prueba nueva.
- **AU-35** (F14c, hecho) · La caja tiene tiempo, memoria y tamaño máximos. Pasarse dice cuál y por cuánto.
  En la F14c: cada tope es un número con nombre (`CODE_LIMITS`, `code.ts`): los caracteres de un «Código» (20.000) y
  de una expresión (2.000), que comprueba la validación; el tiempo de una llamada (5 s), sus operaciones, su memoria
  (64 MB) y su pila, lo que se le manda (8 MB), lo que devuelve (4 MB y 10.000 filas), las lecturas de una evaluación
  (20) y de un paso (100), las filas (5.000) y los bytes (2 MB) de una lectura, los bytes que lee un paso (4 MB) y las
  líneas de la consola, que se recortan sin hacer fallar el paso (AU-33). Son los de partida: se bajan si al medir
  (AU-38) no caben en la caja o en el servidor. «Por cuánto» se dice donde se puede saber (tamaños, filas, lecturas);
  el tiempo, las operaciones y la memoria se cortan en el tope, y se dice el tope. Sin caja, o con la caja ocupada, el
  paso falla diciéndolo y no corre nada.
  Hecho en E1: los topes de la caja (`EVAL_DEFAULT_LIMITS` y `EVAL_MAX_LIMITS`, `packages/sandbox`): tiempo,
  operaciones, memoria, pila, tamaño de la respuesta, líneas de la consola y lecturas distintas, y tras cada uno la
  caja sirve la llamada siguiente. La pila es de 256 KB: con 512 KB una recursión sin fin desbordaba antes la pila del
  hilo de la caja y rompía la llamada entera; con 256 KB es un error del código, a unas 1.500 llamadas de hondo.
  Hecho en E2: `code.long`, con el tope y lo que tiene, para un «Código» y para el JavaScript de un `{{ }}`.
  Hecho en E3: `code.limit` con el nombre del tope, el tope y, donde se sabe, lo alcanzado: lo que se manda a la caja
  (8 MB, antes de mandarlo), las filas que devuelve, las lecturas de una evaluación y de un paso, y los bytes de una
  lectura y de un paso.
  Hecho en S1: el servidor manda a la caja los topes del motor en cada llamada (`BOX_LIMITS`, ninguno por encima de
  `EVAL_MAX_LIMITS`), y cada falta de la caja es su código: tiempo, operaciones, memoria y respuesta son `code.limit`
  con el tope (un bucle sin fin lo para la cuenta de operaciones de la caja real); sin caja, con la puerta llena o con
  una respuesta que no es del protocolo (no es JSON, es de otra llamada o es demasiado larga), `code.unavailable` («busy»
  con la puerta llena), y no se lee nada; a una caja que no contesta no se la espera más que el tiempo de la llamada y
  un margen de 5 s. Una respuesta de 2 MB pasa y una de 5 MB falla.
  Hecho en P1: cada tope tiene sus palabras en los dos idiomas, con cuál y, donde se sabe, por cuánto (`words.ts`,
  `words.test.ts`), y un `{{ }}` demasiado largo lo dice debajo antes de probar, sin pedir nada al servidor (la
  prueba de AU-35 en `e2e-boni/automations-code.spec.ts`). Falta: que un «Código» lo diga en su editor (P2).
  Hecho en P2: debajo del editor de un «Código», cuántos caracteres tiene de los 20.000; pasarse lo dice en `--bad`
  con el tope y lo que tiene, sin marcar el código y sin dejar probar, y un tope pasado al probar se dice con sus
  palabras en la vista del paso.
- **AU-36** (F14c, hecho) · El editor completa los pasos anteriores, los campos por su nombre y las colecciones
  conectadas, y marca lo que no existe antes de probar.
  En la F14c: el editor lee el código con el mismo lector que el servidor (`readCode`, `javascript.ts`), así que lo
  que marca es lo que dirá la validación. Un campo que la última prueba del paso citado no dio se subraya como aviso y
  no impide probar.
  Hecho en E2: el modelo del editor. `completions` da los nombres de `CODE_GLOBALS`, los pasos que siempre corren
  antes, los campos que dio la última prueba (se escribe la clave y se enseña el nombre), también tras `$json.` y
  `$input.first().` con los de los pasos cuyas filas llegan a este, y las colecciones conectadas; tras otro punto no
  da nada; cada problema lleva su sitio (`line`, `column`, `from`, `to`), contado desde el principio del valor; y un
  campo que la última prueba no dio, del paso citado o de los que llegan, es `code.fieldNotGiven`, un aviso con el
  que `canRun` sigue. Falta: el editor que los pinta (pantallas).
  Una cita simple que busca el campo dentro de `.json` (`{{ $('Paso').first().json.campo }}`, como en otros programas)
  da ese mismo aviso, si la última prueba no dio un campo `json`: daba vacío sin decir nada (tarea 251).
  Hecho en P2: el editor (CodeMirror 6, cargado al abrir el primer «Código»; `CodeEditor.tsx`): completa con
  `completions`, marca cada problema en su sitio (los errores en `--bad`, los avisos en `--warn`), y un error deja
  «Probar paso» sin pulsar diciendo por qué; con los colores del tema de la app y con el teclado (Tab sangra, Escape
  cierra la lista sin salir del editor). Lo que marca es lo que da `validate` para el mismo borrador, sin más ni menos,
  en una tabla de códigos (`code.test.ts`). Sin probar, en el escritorio: que tecla a tecla, a la velocidad de una
  persona, el editor no se quede atrás con 3.000 filas (la prueba escribe línea a línea).
  En el teléfono (AU-74), un «Código» es para leer: su código no se cambia, «Se ejecuta» tampoco, el aviso de una
  colección sin conectar no lleva «Conectar» y no hay «Probar paso» (la prueba de AU-74 en
  `e2e-boni/automations-code.spec.ts`).
- **AU-37** (F14c, hecho) · Una evaluación no deja nada a la siguiente: ni variables ni prototipos cambiados. El
  código puede cambiar las filas que le llegan al paso (`for (const fila of $input.all()) fila.total = 1; return
  $input.all()`), y lo que devuelve es lo que da el paso. Cada evaluación tiene su propia copia de esas filas, así que
  un cambio no sale de ella: no llega a otra tanda, a otra evaluación, a lo que dio el paso anterior (la ENTRADA de una
  prueba enseña lo que llegó) ni a la colección, y una pasada repetida tras una lectura empieza de las filas como
  llegaron. Lo demás se mira y no se cambia: las filas de otros pasos (`$('…')`), lo leído de una colección y `$run`;
  para cambiarlo se cambia una copia (`{ ...fila }`). (decidido el 2026-11-16; antes tampoco se podían cambiar las filas que
  llegan.)
  En la F14c: vale entre dos llamadas (un intérprete nuevo cada vez) y entre dos filas de la misma tanda. Escribir en
  lo que no se cambia, o en lo que trae el intérprete, falla (`code.frozen`) diciendo que se cambie una copia. La
  respuesta de una tanda es la de sus filas mandadas de una en una.
  Hecho en E1: la caja. Lo deciden dos funciones juntas en `apps/sandbox/src/world.js`: `listOf` da a cada evaluación
  su copia de las filas del paso, fila a fila según las toca, y `received` congela todo lo demás. Medido con 3.000
  filas: copiar también las filas de otros pasos y lo leído hacía diez veces más lento buscar, desde cada fila, en
  otro paso de 3.000 filas (3,2 s contra 37; una tanda de 500 pasaba de los 5 s del tope), y por eso se quedan para
  mirar.
  Hecho en E3: el motor no guarda de una evaluación más que sus valores, su consola y su cuenta, y lo que dio el paso
  anterior, la ENTRADA de una prueba y la colección siguen siendo lo que llegó aunque el código cambie sus filas.
- **AU-38** (F14c, hecho) · Lo que cuesta evaluar una expresión por fila se mide con 3.000 filas antes de salir
  (A-15), y un paso «por fila» manda las filas a la caja por tandas, no de una en una.
  En la F14c: las expresiones de un paso se calculan para todas sus filas antes de trabajar las filas, por tandas de
  500 y todas las expresiones del paso en la misma llamada. El tiempo fijado se escribe en las pruebas al medir, que
  es lo primero que se hace: con eso se decide entre repetir la evaluación y un intérprete con pausas (§6, riesgo 4).
  Medido en E1 (2026-11-16, 3.000 filas, en el portátil), se queda **repetir la evaluación**: con todas las filas y
  una lectura, unos 70 ms; con 20 lecturas distintas, unos 780 (21 llamadas), y una lectura de 3.000 filas, unos 120.
  El intérprete con pausas es una vez y media más lento por evaluación (80 ms contra 55 una expresión en tandas de
  500; 118 contra 73 un «Código» por fila) y solo gana con muchas lecturas distintas, que el tope y su aviso ya
  evitan. Cada llamada por la puerta de la caja cuesta además unos 200 ms, sea cual sea su tamaño. La prueba de la
  caja fija los topes de los cuatro casos de la regla, en milisegundos de CPU (1.000, 1.000, 800 y 1.000, frente a
  unos 60, 80, 75 y 120 medidos); las demás cifras son las de esta medida.
  Hecho en E3: el motor calcula las expresiones de un paso para todas sus filas antes de trabajarlas, por tandas de
  500 (`CODE_LIMITS.batchRows`) y todas en la misma llamada: con 3.000 filas, 6 llamadas por paso con JavaScript, y
  ninguna con solo citas sencillas. Medido en E3 (2026-11-16, por la puerta de la caja, con el portátil muy cargado:
  carga 26 en 8 núcleos): cinco pasos con JavaScript sobre 3.000 filas (tres con expresiones, un «Código» por fila y
  uno con todas) hacen 25 llamadas y tardan 43 s; cada llamada, 1,5 s de media, de los que la caja cuenta 0,6. A unos
  205 ms por llamada serían unos 5 s.
  Medido en S1 (2026-11-16, sobre el servidor con la caja real y el almacén, carga 1,3 a 1,7 en 8 núcleos): los mismos
  cinco pasos sobre 3.000 filas hacen 27 llamadas (el «Código» con todas las filas lee dos colecciones) y la prueba
  entera tarda de 5,4 a 6,0 s; cada llamada, unos 140 ms de media, de los que la caja cuenta 47. Una llamada vacía
  cuesta 100 ms y la caja cuenta 11: unos 90 ms por llamada eran arrancar su hilo y su intérprete, casi dos tercios de
  una llamada media; con hilos de reserva arrancados antes (tarea 138, medido el mismo día con carga 2 a 3), la vacía
  cuesta de 68 a 74 ms, la media unos 98 y la prueba entera 3,3 s. La prueba fija 10 s de reloj (ensanchados por la
  carga, `under`) y que el montón del servidor no crezca 160 MB (creció entre 44 y 85). Falta: en la app de escritorio (pantallas).
  Hecho en P2: en la app de escritorio sobre el servidor y la caja reales, «Probar» de un paso con dos expresiones con
  JavaScript y de un «Código» «Una vez por fila», sobre 3.000 filas, termina dentro de los 15 s que fija esa prueba
  (los 10 s del servidor y lo que cuesta la app), y mientras corre un clic en una tarjeta la selecciona en menos de
  1 s.
**El código que guarda** (decidido el 2026-11-16, decisiones 1 y 4 del §10). Un «Código» puede pedir crear, modificar o
eliminar filas de una colección conectada, si su conexión lo permite (AU-176). Lo pide; lo guarda el motor, por el
mismo camino que un paso «Colección». Antes de ejecutarlo, Boni ya sabe qué puede cambiar, porque lee el código
(AU-183), y lo dice en su tarjeta y en su conexión.

```js
// Pone a cada gasto sin categoría la de su concepto, si alguna regla la conoce
const reglas = $col('Categorías').find();
for (const gasto of $col('Gastos').find({ where: [{ field: 'categoria', op: 'empty' }] })) {
  const regla = reglas.find((r) => gasto.concepto.includes(r.palabra));
  if (regla) $col('Gastos').update(gasto.id, { categoria: regla.id });
}
return [];
```

- **AU-172** (F14c, hecho) · El código pide guardar con tres métodos de `$col('Nombre')`, uno por acción de
  «Colección» y con su palabra: `.create({ campo: valor })` (Crear), `.update(id, { campo: valor })` (Modificar) y
  `.remove(id)` (Eliminar, a la papelera: AU-122). Los campos van por su clave (AU-25); `update` cambia solo los que
  se le dan. Una llamada es una petición: en ese momento no guarda nada y no devuelve nada (`undefined`), porque la
  fila no está guardada hasta que el paso acaba. Para usar una fila creada, un paso posterior la busca («Buscar
  filas»), y ya la encuentra guardada.
  En la F14c: el id es un dato como otro (el de una fila leída con `$col`, que llega con su id: AU-43; el de una
  relación; uno escrito); el motor comprueba al guardar que es una fila de esa colección que la conexión deja ver.
  Una lectura del mismo código no ve lo que acaba de pedir: lee lo guardado, como si las peticiones no existieran.
  Los métodos de escribir solo existen en «Código»; en una expresión no hay `$col` (AU-184).
  Hecho en W1: el análisis lee los tres métodos por su nombre, y cada llamada es una petición de su acción, en el
  orden del código. Hecho en W2: en la caja la llamada no guarda nada y devuelve `undefined`, una lectura no ve lo
  pedido, y un id que no es de una fila que la conexión deja ver hace fallar el paso (`code.write.outside`). Con dos
  llamadas anidadas (`.create({ x: $col('A').update(…) })`) las peticiones van en el orden en que corren, primero la
  de dentro; el análisis las da en el orden del texto, lo que no cambia lo que permite.
- **AU-173** (F14c, hecho) · Lo pide el código y lo guarda el motor. La caja sigue sin camino al almacén: una
  petición es un dato más de lo que devuelve la evaluación. Cuando el paso termina, el motor aplica sus peticiones en
  el orden en que se pidieron, por la misma puerta de la política y con el mismo ejecutor y la misma validación que
  la acción de un paso «Colección» (AU-120, AU-121, AU-168).
  En la F14c: el orden es el de las llamadas dentro de una evaluación y, en «Una vez por fila», el de las filas de la
  entrada. Con lecturas por repetición (§6, riesgo 4) una evaluación corre varias veces; solo cuentan las peticiones
  de su última pasada, la que acaba: las de una pasada parada en una lectura se tiran. Modificar y eliminar leen antes
  la fila guardada, sin otra pregunta a la política (como en AU-168), para comprobar sus límites (AU-177), para «Haría
  esto» y para la versión con la que se guarda (si cambió entretanto, lo que dice AU-04).
  Hecho en W2: la evaluación devuelve sus peticiones con la respuesta (`writes`), solo las de la última pasada; el
  motor las aplica en ese orden con `applyWrites` (`writes.ts`), que lee cada fila una vez antes y guarda con su
  versión.
  Hecho en la tarea 249 (2026-12-24): un valor que su campo no admite falla el paso antes de guardar, de probar y de
  preguntar al dueño, y dice el campo y la colección, nunca el valor («El campo «Horas» de «Tareas» no admite ese
  valor»). Lo comprueba el almacén sin escribir (`Collections.fits`, `UserStore.misfit`). Antes se le proponía un
  cambio que no podía aceptar, y la tarjeta decía que los datos habían cambiado. No se comprueba lo que propone «Crear
  en la elegida» de «Leer correo», que el dueño corrige en su tarjeta.
- **AU-174** (F14c, hecho) · Todo o nada. Lo que pide un paso es un solo cambio: se guarda entero o no se guarda
  nada. Si el código lanza un error, si el paso falla o si una sola petición no se puede guardar (no pasa la
  validación, su fila cambió, la política la niega, se sale de la conexión), no se guarda ninguna y el paso falla
  diciendo cuál. Reintentar el paso (AU-16) no escribe dos veces.
  En la F14c: el motor pregunta a la política por todas antes de guardar la primera, y las guarda en una sola
  transacción del almacén. Si la política pide preguntar alguna (algo de fuera o eliminar, sin lo que pide
  AU-186: P4, P5) o la conexión dice «Preguntar» en una acción que pide, el cambio entero del paso espera al dueño como
  una sola propuesta («Esta ejecución quiere modificar 12 filas en Gastos»), y no se guarda nada de él hasta que la
  acepta: modificar con «Sí» y eliminar con «Preguntar» en el mismo paso espera entero, todo junto (decidido el
  2026-11-16). En «Una vez por fila» con «Si falla: seguir» o «salir por error», lo que pidió una fila
  que falló se tira y lo de las demás es el cambio del paso. Cada escritura lleva la ejecución en el registro de
  operaciones, así que «Deshacer lo que hizo» (AU-18, AU-100: F14d) la deshace con todo lo de esa ejecución, como las
  de un paso «Colección».
  Hecho en W2: la política se pregunta por todas antes de guardar (`decideAll`), las guarda una sola transacción
  (`applyAll`, también en el almacén del servidor: dos cambios de una fila van en orden y, si el último falla, no
  queda ninguno), el cambio que espera es una sola propuesta del paso, y con «seguir» o «salir por error» lo de una
  fila que falló se tira.
  Hecho en S1-c: en el almacén de verdad, cada operación que guarda un paso lleva la ejecución en el registro
  (`runDeps`, `CollectionsFor.run`): el cambio de 3.000 filas de un paso va en una transacción; si la fila 3.000 cambió
  desde que se leyó no se guarda ninguna, leída otra vez se guardan todas, y `undoRun` deshace el paso entero. Lo
  mide su prueba: unos 3 s para guardar las 3.000 y otros tantos para deshacerlas, todo del `update` del almacén, que
  tarda más cuantos más registros tiene (una tarea aparte). Las rutas de una ejecución de verdad y «Deshacer lo que
  hizo» son de la F14d (AU-95, AU-18, AU-100).
- **AU-175** (F14c, hecho) · Lo que se puede pedir tiene topes, cada uno un número con nombre
  (`WRITE_LIMITS`, `writes.ts`): peticiones por evaluación (5.000) y por paso (5.000), el tamaño de una (64 KB) y el
  de todas las de un paso (4 MB). Pasarse hace fallar el paso, dice cuál y por cuánto, y no guarda nada: nunca se
  recorta, porque guardar la mitad de un cambio sería guardar otro.
  En la F14c: 5.000 porque es lo que da una lectura (`readRows`): lo que se lee de una vez se puede reescribir de
  una vez, y los miles de filas del dueño caben en un paso. La caja cuenta las de una evaluación mientras corre (para un
  bucle sin fin en cuanto se pasa); el motor, las del paso. Los topes de la ejecución (filas escritas, AU-17: F14d)
  las cuentan también.
  Hecho en W2: los cuatro topes, en la caja los de una evaluación y en el motor los del paso, y las peticiones
  cuentan en el tamaño de la respuesta (`outputBytes`).
  Hecho en S1: el adaptador de la caja del servidor da la falta `writes` como `code.limit`, y un «Código» que pide
  guardar 5.001 filas falla así en una prueba (que no escribe nunca).
  Hecho en S1-c: en una ejecución de verdad sobre el almacén y la caja reales, con «Preguntar» no se guarda nada: el
  cambio de 3.000 filas espera como una sola propuesta (con «Sí» se guarda desde la F14d, AU-186), y pasarse de las peticiones de una evaluación
  (5.001) o de las de un paso (dos por fila de 3.000) falla con `code.limit`, sin propuesta y sin una operación en el
  registro.
  Hecho en la F14d (E2): lo que pide un «Código» cuenta en las filas escritas de la ejecución (AU-17) antes de
  preguntar a la política, con «Sí» como con «Preguntar» (la prueba «AU-17 · a «Código» whose change…» de
  `writes.test.ts`).

- **AU-39** (F19, hecho) · «Escribir con IA»: el dueño dice lo que quiere y Boni propone el código viendo los nombres
  de los campos, nunca sus valores. Se acepta o no.
  Hecho en la tarea 89 (2026-12-30), con «Pedir a Boni» (AU-141: la misma ruta, los mismos límites y «Cuando falla»). El
  botón está bajo el código de un «Código» y bajo cada valor que está en modo expresión. Debajo de donde se escribe se pide,
  se espera y sale lo propuesto como texto, con «Usar» y «Descartar»; hasta «Usar», el código que había sigue ahí. El
  modelo recibe lo que él pidió, el código de ahora, los campos de las filas que llegan y los de los pasos anteriores,
  por su clave y con su tipo, y para un «Código» los nombres de sus colecciones y de sus campos: ni un valor, ni las opciones de
  una lista. De lo que dio la última prueba, solo cómo se llaman sus campos, y ni eso cuando el código los forma con sus
  datos (un total por cliente): solo se dicen si todos están escritos en el paso o son campos de sus colecciones.
  Lo que contesta se comprueba con el mismo análisis que «Publicar» (`validate`); si algo está mal, vuelve al modelo una vez,
  y si sigue habiendo un error no hay propuesta. Un aviso, o un campo que ningún paso da, vuelve también una vez y a la
  segunda se propone: quizá él sabe que llega, y el editor lo marca bajo el código como cualquier otro.
  Una colección a la que el paso no está conectado no es un fallo suyo: se propone, y el editor ofrece conectarla (AU-31).
  Con el código de un «Código» sale «Lo que podrá hacer» el paso con él (AU-182), antes de «Usar». Si los pasos del borrador
  cambiaron desde que se pidió, está «Caducada» y no se puede usar. «Usar» es un solo «Deshacer» y baja a «Preguntar» cada «Sí» del paso que lo tenga (AU-188), diciéndolo. Una
  expresión de un paso que trabaja una vez con todas las filas no tiene filas en `$input` (el motor la evalúa sin
  ninguna), así que ahí se nombra el paso que las da, `$('Buscar').all()`, y una que use `$input` no se propone.
  Fuera de este PR: el código de una herramienta de un «Agente» y el de «Funciones», que se escriben a mano.
  Las pruebas: `apps/server/src/automations/asking.test.ts`, `apps/boni-web/src/automations/asking.test.ts` y
  `automations-ask.spec.ts` (`e2e-boni` y, con el servidor y la caja de verdad, `e2e-boni-desktop`).

Lo que «Función» + «Aplicar cambios» hacía (tarea 93) pasa a ser «Código» + pasos «Colección» (decisión 4 del §10).

### 5.5 Conexiones con colecciones y sus límites

```ts
interface Connection {
  collection: string;        // a literal, so the map knows it before any run (D-48)
  read:   false | { where?: FilterItem[]; fields?: string[]; limit?: number };
  create: false | { mode: "ask" | "yes"; fields?: string[]; fixed?: Record<string, Param> };
  update: false | { mode: "ask" | "yes"; where?: FilterItem[]; fields?: string[] };
  remove: false | { mode: "ask" | "yes"; where?: FilterItem[] };   // to the trash (AU-122); "yes" by hand (AU-188)
}
```

- **AU-40** (F14c, hecho) · Una conexión une un paso con una colección y dice qué puede hacer en ella: leer,
  crear, modificar, eliminar. En el lienzo cuelga debajo del paso con una línea de puntos: una ficha por colección,
  con sus permisos en palabras («Lee · solo este año», «Crear: pregunta antes»).
  En la F14c: una conexión por colección, hasta 12 por paso, guardadas en el paso (`connections`).
  Hecho en E2: el formato (cerrado: una clave que no conoce no se lee), `connection.repeated`, `connection.unknown`
  y `connection.many`, y `permissions`, de donde salen sus palabras.
  Hecho en P3: bajo la tarjeta de un «Código», una ficha por conexión colgada de una línea de puntos, con el nombre
  de la colección y sus palabras (AU-178); va dentro de la caja del paso, así que la sigue cuando se mueve o Boni
  coloca las cajas.
- **AU-41** (F14c, hecho) · En la vista del paso es una tabla: una fila por colección y una columna por acción.
  Leer es «No» o «Sí»; crear, modificar y eliminar, «No», «Preguntar» o «Sí», cada una por su lado (decidido el 2026-11-16;
  antes eliminar era solo «No» o «Preguntar»). Eliminar manda siempre a la papelera (AU-122), y lo que no pregunta lo
  dice AU-186. Al conectar una colección solo se lee; cada permiso de escribir se da a mano. La fila se abre para
  poner los límites de cada acción (AU-43, AU-48), y un permiso con límites lo dice en su celda: «Sí · con filtro». En
  «Código» y en «Agente» la tabla es la misma, con las cuatro columnas (AU-176, decidido el 2026-11-16).
  En la F14c: en un «Código», leer es siempre «Sí» (sin leer no hay conexión) y las tres de escribir son las de
  arriba.
  Hecho en E2: `newConnection` solo lee, y un límite que no lo es (un campo que la colección no tiene, un límite de 0
  o de más de 5.000) es `connection.limits`.
  Hecho en W1: `connectionActions` de «Código» da las cuatro, y crear, modificar y eliminar se leen con «Preguntar» o
  «Sí», cada una por su lado; `connection.write`, el problema de un permiso de escribir en un «Código» hasta el
  2026-11-16, ya no existe.
  Hecho en P3: la tabla en la vista del «Código» (`AutomationConnections.tsx`): «Leer» dice «Sí» con sus límites
  («Sí · con filtro», «Sí · 4 campos · hasta 200 filas»), y cada celda de escribir es un «No / Preguntar / Sí» por su
  lado, que se guarda con el borrador; cada fila tiene «Desconectar» y abre sus límites (AU-43).
  Hecho en P1 de la F15: la misma tabla en la vista del «Agente»: «Leer» es «No» o «Sí», cada celda dice sus límites
  («Preguntar · hasta 20», «Sí · 1 campo · hasta 5»), y una colección se conecta con «Conectar», que solo ofrece las
  que un modelo puede leer (AU-166); conectada, solo lee (`connections.test.ts`, `automations-ai.spec.ts`).
  Donde la tabla entera no cabe, cada colección ocupa dos líneas (su nombre con «Desconectar», y sus cuatro celdas):
  entre «Entrada» y «Salida» las de la derecha quedaban fuera de la vista (tarea 251; `automations-ai.spec.ts`).
- **AU-42** (F15, hecho) · «Preguntar» es una propuesta: en una conversación, una tarjeta para aceptar o no; en
  segundo plano, espera en la Bandeja. La ejecución no se queda esperando: termina, y en «Ejecuciones» dice «1
  propuesta sin responder». «Sí» escribe con Deshacer.
  En la F15: lo que un paso de IA quiere escribir con «Preguntar» entra en la propuesta de la ejecución, la de AU-193
  (una por ejecución, con los cambios de todos sus pasos, aceptada desde un dispositivo personal, con Deshacer): un
  paso de IA no trae otra clase de propuesta. De cada cambio dice qué paso lo pide y, si lo eligió una IA, «lo decidió
  la IA» (AU-200). La tarjeta dentro de una conversación llega con el disparador de chat (F16); en la F15 la propuesta
  espera en la Bandeja y en su ejecución. La prueba: `apps/server/src/automations/ai.test.ts`.
  Hecho en S1: en el servidor, lo que un «Agente» pide con «Preguntar» entra en la propuesta de la ejecución junto a
  lo de los otros pasos, y cada cambio de su vista (`AskedView`) dice su paso y `byAgent`, leído de la versión que
  corrió (la guardada, o el documento de una prueba) y nunca del cambio. Falta: pintar «lo decidió la IA» en la
  Bandeja y en la ejecución (P2; la P1 de la F15 no lo hizo). Hecho en P2 de la F15: la tarjeta de la propuesta de
  una ejecución en la Bandeja y la línea de la ejecución dicen «decidido por un modelo», el término de AU-200, en lo
  que decidió un «Agente» (`RunProposalCard`, `didWords`; la línea en `runs.test.ts`). Falta: una prueba en pantalla
  de la marca en la tarjeta (P3).
  Hecho en el segundo PR de lo que quedaba (tarea 129, 2026-12-24): la marca «decidido por un modelo» de la tarjeta
  tiene su prueba en pantalla, en la de resumen y en la de una fila (`e2e-boni/automations-agent.spec.ts`, «AU-42 ·
  AU-208 · …»).
- **AU-43** (F14c, hecho) · Leer puede llevar «Solo estas filas» (el filtro de las vistas), «Solo estos campos»
  y un límite. El filtro se suma a todo lo que el paso busque: puede estrechar, nunca ensanchar.
  En la F14c: el filtro vale para `find`, `get`, `count` y `sum`. Con «Solo estos campos» la fila llega con esos
  campos y su id, y no se puede filtrar, ordenar ni sumar por un campo que no está entre ellos: preguntar «¿es mayor
  que 50?» por un campo que no se deja leer sería leerlo. El límite de la conexión, como el que pida el código,
  recorta sin fallar. El tope de 5.000 filas por lectura no recorta: una lectura que daría más falla diciéndolo,
  porque media colección dada como entera sumaría mal; `count` y `sum` no lo tienen. Cambiar un límite deja desfasada
  la prueba guardada del paso.
  Hecho en E2: `narrow` suma el filtro de la conexión al que pide el código, niega lo que toca un campo oculto
  (`code.read.query`) y pone el límite (uno pedido por encima del tope no lo levanta: al almacén se le piden como
  mucho 5.001 filas y más de 5.000 fallan); `cutRead` recorta o falla con `code.limit`, y `asRead` da la fila con su
  id y solo esos campos.
  Hecho en E3: la huella de un paso lleva sus conexiones: cambiar un límite o un filtro, o conectar o desconectar una
  colección, deja desfasada su prueba guardada.
  Hecho en S1: sobre el almacén real con 3.000 filas y con el filtro en la conexión, `find`, `get`, `count` y `sum` no
  dan ni cuentan una fila de fuera, un `get` de una fila de fuera da `null` como el de una que no existe, y una
  relación llega como el id de la fila relacionada.
- **AU-48** (F15, hecho) · Cada acción de escribir lleva los suyos: modificar y eliminar, «Solo estas filas»;
  crear y modificar, «Solo estos campos». Por ejemplo, modificar solo la «Categoría» de los gastos que no la tienen.
  Crear puede llevar valores fijos que la IA no elige, y modificar también (decisión 18 del §10).
  En la F15: se guardan en la conexión, en cada acción, donde el formato ya los tiene: `update.where` y
  `update.fields`, `remove.where`, `create.fields` y `create.fixed`; y `update.fixed`, con la misma forma que el de
  crear (decisión 18). Estrechan además de los de leer (AU-177): una fila
  tiene que cumplir el filtro de leer y el de la acción. Valen igual en «Código» y en «Agente», y los comprueba el
  motor con la conexión guardada (`insideConnection`), y para un paso de IA también la política (AU-205). En la
  pantalla van en la fila abierta de la conexión (AU-43), bajo cada acción que no está en «No», con los dos controles
  de leer («Solo estas filas», «Solo estos campos»); la celda lo dice como la de leer: «Preguntar · con filtro»,
  «Sí · 2 campos». Los valores fijos de crear y de modificar se ponen con el control de AU-52. La prueba:
  `packages/automations/src/action-limits.test.ts`.
  Hecho en E1, en el motor y para un «Código» también: `insideConnection` con la acción aplica su filtro además del
  de leer, a la fila guardada al modificar y eliminar y a la fila nueva al crear; `applyWrites` niega un campo fuera
  de los de esa acción (`code.write.notAllowed`, `field`) y pone los valores fijos de crear con la etiqueta de la
  automatización (`own`), y un campo fijo que el código intenta poner se niega igual. Una fila fuera del filtro de la
  acción falla como una que no está (`code.write.outside`, `row`): el fallo no dice si existe. La validación
  (`connection.limits`, `field`) niega un fijo de un campo que la colección no tiene, uno que también está en
  `fields` y uno que no es un valor escrito (una expresión espera a AU-52). `narrow` con la acción estrecha lo que
  un «Agente» verá como filas que puede modificar o eliminar (E3). Falta: la fila abierta en la pantalla (P1), el
  control de AU-52 (P2; las expresiones de `fixed` las resuelve el motor desde E3) y que el servidor ponga la conexión en la llamada de un paso
  de IA para que P29 la compruebe también (S1).
  Hecho en P1 de la F15: la fila abierta de un «Agente» (`AutomationConnections.tsx`): bajo «Leer» sus tres límites,
  y bajo cada acción que no está en «No» los suyos, «Solo estas filas» (modificar y eliminar), los campos (crear y
  modificar, con el control de AU-52) y «Como mucho»; cada uno se guarda en su acción, uno vacío no se guarda, y la
  celda los dice («Preguntar · con filtro · hasta 20», `writeLimitsOf`). Falta: las expresiones en los fijos (P3).
  Hecho en el segundo PR de E3 (decisión 18): `update.fixed`, con la misma forma, la misma validación (un campo que
  la colección no tiene, uno que también está en `fields` y, fuera de un «Agente», uno que no es un valor escrito) y
  el mismo trato que `create.fixed`: cada fila que el paso modifica acaba con esos valores, los pone el código al
  guardar con la etiqueta de la automatización o la de su expresión, y una petición que nombra uno se niega
  (`code.write.notAllowed`, `field`; al modelo, `outside-fields`). Con fijos, una petición de modificar puede no
  nombrar ningún campo suyo: solo pone los fijos. Un campo es de «Solo estos campos» o fijo, nunca las dos cosas. Lo
  que cuenta `create.fixed` cuenta igual `update.fixed`, cada uno con su prueba: cambiarlo al publicar baja el «Sí»
  del paso (AU-188, `consent.test.ts`), es un cambio de su conexión en «Versiones» (AU-96, `versions.test.ts`), y
  «Lo que hizo» y «Probar» lo dicen igual sin guardar nada (`action-limits.test.ts`). El motor lo lee del paso como
  está guardado (`fixedOf` de `engine.ts`), nunca de una petición, del modelo ni de la caja. Falta: el control bajo
  «Modificar» (P2), que la frase del paso diga los fijos (AU-44, P2: hoy no los dice ni para crear) y que el servidor
  lleve los de modificar en la celda de P29 (S1).
  Hecho en el segundo PR de lo que quedaba (tarea 129, 2026-12-24): una expresión en los fijos, bajo «Crear» y bajo
  «Modificar» (AU-52); la frase del paso dice los que tienen valor fijo, una vez y por su nombre («Valor fijo en
  Tareas: Día y Hecha.», `connections.test.ts`), y la celda de un «Agente» sin ningún campo dice «ningún campo». Un
  campo con fijo sale en la frase una sola vez aunque lo tengan las dos acciones.
- **AU-196** (F15, hecho) · «Como mucho N filas». Cada acción de escribir de una conexión puede llevar un tope
  de filas por ejecución (`limit`, como el de leer, de 1 a 5.000). Cuenta las filas que el paso pide crear,
  modificar o mandar a la papelera con esa acción, se guarden o se propongan, por paso y ejecución, sumando sus
  unidades de trabajo, y se comprueba antes de guardar. En un «Código», la petición que lo pasa falla como
  cualquiera que no se puede guardar (AU-174) y lo dice con los dos números, «Quiso eliminar 240 filas en Tareas ·
  como mucho 20». En un «Agente», la llamada que lo pasaría se niega y se le dice al modelo, sin hacer fallar el
  paso (AU-198, AU-205): puede pedir menos. El tope de la ejecución (AU-17) sigue encima. En un «Agente», una acción
  de escribir nace con «Como mucho 20» en el momento en que su mano saca esa celda de «No», y se ve en la celda
  («Preguntar · hasta 20»): es el límite del dueño a lo que una IA decide. En un «Código» nace sin tope: lo que
  escribe su código lo ha escrito él. El «Permiso» de un paso «Colección» no lleva estos límites: ya tiene su
  condición, y encima el tope de la ejecución. Se
  quita o se cambia en la fila abierta, junto a los otros dos límites de la acción (AU-48). La prueba:
  `packages/automations/src/action-limits.test.ts`.
  Hecho en E1: `limit` en crear, modificar y eliminar (de 1 a 5.000, `ACTION_ROWS_MAX`; fuera, `connection.limits`,
  `limit`); el motor cuenta, antes de leer una fila o de preguntar a la política, todas las peticiones del paso a esa
  colección con esa acción más las que el paso ya pidió en la ejecución (`Run.actionRows`, que suma cada unidad
  después de que su cambio se guarde, se pruebe o se proponga), y la que lo pasa hace fallar el paso con
  `code.write.notAllowed`, `many`, y los dos números (`max`, `got`); no se guarda nada de él. La cuenta se suma
  cuando el cambio entero del paso ha pasado, así que vale igual si la tarea 137 guarda ese cambio en una sola
  transacción. A la política le llega con cada cambio lo que el paso llevaba antes (`written`) para el `over-limit`
  de P29. Un «Agente» nace con 20 en cada acción que sale de «No» (`bornCell`, `allowing` con `AGENT_TYPE`), un
  «Código» sin tope. Medido: 240 peticiones sobre 3.000 filas se niegan en 1 ms. Falta: las palabras «Quiso eliminar
  240 filas en Tareas · como mucho 20» y la celda «Preguntar · hasta 20» (P1; hoy salen las de
  `code.write.notAllowed`). Desde E3 la negación de un «Agente» se le dice al modelo (`over-limit`) sin hacer fallar el paso.
  Hecho en P1 de la F15: la celda «Preguntar · hasta 20» de un «Agente» (nace con 20 cuando la mano la saca de «No»;
  un «Código», sin tope), «Como mucho» en la fila abierta, y las palabras «Quiso eliminar 240 filas en Tareas · como
  mucho 20» en los dos idiomas (`connections.test.ts`, `words.test.ts`, `automations-ai.spec.ts`).
  Desde la tarea 129 (2026-12-24) la celda de un «Agente» dice antes cuántos campos escribe: «5 campos · hasta 20», o
  «ningún campo · hasta 20».
- **AU-44** (F14c, hecho) · Una frase calculada resume todas las conexiones de un paso, debajo de su tabla:
  «Puede leer Gastos (solo los de este año) y Categorías, y proponer filas nuevas en Notas. No puede modificar ni
  eliminar nada.» En la F14c dice lo que lee y lo que el código puede guardar (AU-178). Al
  publicar, otra igual resume la automatización entera («Lo que podrá hacer», AU-96).
  Hecho en E2: `permissions` da todo lo que la frase necesita (cada colección que se lee, con filtro, con menos
  campos o con límite) y nada para un paso sin conexiones.
  Hecho en P3: la frase bajo la tabla, que junta las conexiones que pueden lo mismo («Puede leer Libros (con filtro)
  y Autores. No puede crear, modificar ni eliminar nada.») y cambia con la tabla (`connectionsSentence`).
- **AU-45** (F15, hecho) · Una conexión solo restringe. Nunca deja hacer lo que la política no deja: una
  colección privada no se puede conectar a un paso de IA, y un destino nunca sale de un dato de fuera. Lo de fuera
  con «Sí» se guarda en una versión publicada porque lo dice la política, no la conexión (decisión 11 del §10,
  AU-186; hasta el 2026-11-16 se proponía aunque dijera «Sí»). Eliminar pregunta
  salvo en lo que dice AU-186, que es la política y no la conexión (hasta el 2026-11-16: «eliminar se pregunta
  siempre»).
  En la F15: lo cumple la política, no solo el motor (AU-205): la llamada de un paso de IA a una colección que no
  tiene conectada, a una acción en «No» o fuera de sus límites se niega en `decide`, con la conexión que el servidor
  lee de la versión guardada y pone en la llamada. Una colección privada (AU-166) no sale entre las que se pueden conectar a un paso de IA. Un destino no es
  un parámetro que una IA rellene: «Avisar» y «Responder» no tienen destinatario (AU-201, AU-202). Lo que guarda una
  IA con «Sí» lo dice AU-204: también lo que un «Agente» modifica o elimina cuando le llegó algo de fuera, dentro
  de su conexión (decisión 16 del §10). La prueba: `packages/agent/test/automation-ai.test.ts`.
  Hecho en E1: en `decide`, P29 (AU-205) niega la llamada de un paso de IA fuera de su conexión, y P2 y P14 van
  antes: un destino de fuera se niega por ellas aunque la conexión diga «Sí»; lo que se guarda con «Sí» lo deja P28,
  no la celda. Hecho en E4: «Avisar», «Responder» y «Preguntar» no tienen destinatario (ningún parámetro nombra a
  quién; «Dónde» es una lista cerrada de sus dispositivos, nunca una expresión), y lo de fuera en su texto no cambia
  a dónde va (`people.test.ts`). Falta: que una colección privada no salga entre las que se conectan a un paso de IA
  (P1). Hecho en P1 de la F15: «Conectar» de un «Agente» no ofrece ninguna colección cuyo nivel no sea `visible`, ni
  una de Boni, ni una ya conectada (`agentConnectable`; AU-166). Revisado en el cierre (2026-12-04, tarea 129): no
  falta nada.
- **AU-46** (F14c, hecho) · Las usan «Código» (leer, y guardar con permiso: AU-176), «Agente» (todo: F15) y
  el chat de una página (F16: sustituyen a su lista fija de cinco acciones).
  En la F14c: una conexión en cualquier otro tipo de paso no pasa la validación.
  Hecho en E2: `connectionActions` no da nada a ningún otro tipo, una conexión en él es `connection.notAllowed`, y un
  «Código» sin conexiones valida y no lee ninguna colección.
  Hecho en W1: la conexión de un «Código» da permiso de guardar (AU-176). Hecho en W2: guardar.
- **AU-47** (F14d, hecho) · El mapa de Boni se calcula de las conexiones y de los pasos «Colección» (A-16): sigue
  diciendo antes de ejecutar qué lee y qué escribe cada automatización.
  En la F14d: lo da `abilities` (`versions.ts`, AU-96) sobre la versión publicada, la misma función que escribe «Lo
  que podrá hacer»: por cada colección, qué pasos la leen, crean, modifican o eliminan, y con qué se inicia. Una
  automatización entra en el mapa al publicarse (AU-61); un borrador no aparece nunca, y lo que cambia en él no mueve
  el mapa hasta publicar. Sus ejecuciones se cuentan por el índice (A-29), y una prueba no cuenta (A-16). Extiende
  el mapa de hoy (`BoniMap.tsx` y su cálculo), que sigue enseñando igual los flujos de antes.
  Lo sostienen `versions.test.ts` (todo cambio que un paso puede hacer, `stepChanges`, está en `abilities`) y
  `publish.test.ts` (el mapa lee la publicada y no el borrador).
  Hecho en E2: `abilities` nombra todo cambio de `stepChanges` y toda lectura de una conexión o de un «Colección»,
  también de un paso al que no llega ningún disparador.
  Hecho en S4: el cálculo del mapa (`boniMap.ts`) da un nodo `automation` por cada automatización publicada, con el
  nombre de la versión que corre, su número (`version`), sus disparadores (`trigger`), si está encendida y sus
  ejecuciones del periodo; y una flecha «lee» o «escribe» por cada colección de `abilities` sobre esa versión, con
  sus pasos. Las ejecuciones se cuentan con una consulta que contesta el índice `automation_runs_count` sin leer
  ninguna (`AUTOMATION_RUNS_IN_SQL`); las pruebas y las horas que no corrieron no cuentan. Con 200 automatizaciones,
  una de ellas con un año de ejecuciones cada hora, el mapa de un año va dentro de su tiempo (`runs.test.ts`). Ese límite
  se mide en tiempo de CPU del hilo con `measure` de `@boni/pace` (tarea 182): en el reloj, la recolección de lo que
  dejó la preparación de la prueba y otro trabajo lo paraban a veces (159, 129 y 177 ms contra 150, con el código en
  unos 35 ms; estuvo en cuarentena por la tarea 158).
  Hecho en P3b: `BoniMap.tsx` pinta el nodo: el rayo, su nombre, «Disparado por el usuario · Programada · versión 2»
  y sus ejecuciones del periodo; apagada, «Apagada» y en gris; sus flechas «lee» y «escribe»; elegido, «Abrir» lleva
  a ella. Una sin publicar no está nunca (`automations-publish.spec.ts`, AU-47); con 200 automatizaciones, una con
  un año de ejecuciones cada hora, el «Mapa» se pinta dentro de su tiempo, medido con `@boni/pace` (A-15).
  Hecho en la tarea 300: el nodo lleva sus pasos (`graphOf`, `picture.ts`) y se despliega como un flujo, y una ejecución
  se dibuja encima (`automations/onMap.ts`, `AutomationOnMap.tsx`), desde su barra en «Ejecuciones» y desde «¿De dónde
  viene?». El diseño y «Cuando falla», en `sistema.md` §4.4; las pruebas, `automations-map.spec.ts`.
  Hecho en la tarea 311: lo que sus pasos piden sale como «propone» por la Bandeja y no como «escribe»
  (`writesByMode`), con sus tarjetas del periodo (`proposalsByAutomation`), y «Por disparador» la agrupa.

**Los permisos de guardar de un «Código»** (decidido el 2026-11-16). Son los de esta tabla, no otros: los mismos permisos,
las mismas celdas y las mismas palabras que tendrá el «Agente» (T-05).

- **AU-176** (F14c, hecho) · El permiso está en la conexión. La de un «Código» siempre lee, dentro de sus límites
  (AU-43); además puede dejarle crear, modificar o eliminar, con las columnas de AU-41: cada una «No», «Preguntar»
  o «Sí», por su lado. Una conexión nueva solo lee: cada permiso de guardar se da a mano, y un «Sí» solo lo pone su
  mano (AU-188). «Sí» guarda sin preguntar cuando la política lo deja (AU-186: desde la decisión 11 del §10, también lo que
  viene de fuera; la política sigue siendo el suelo, AU-165); «Preguntar» manda el cambio del paso al dueño antes de guardarlo (AU-174).
  En la F14c: la tabla es una lista y cuenta como una de las siete cosas del paso (AU-75); los permisos se cambian
  dentro de su fila, no son controles aparte. Pedir con el código una acción que su conexión no permite no pasa la
  validación (`code.write.notAllowed`): dice «Permite modificar en «Gastos»», con el botón que pone esa celda en
  «Preguntar» (nunca en «Sí»: eso lo elige el dueño). Una colección que no está conectada da el aviso de siempre (AU-31).
  Hecho en W1: las tres celdas, `code.write.notAllowed` con la colección, la acción y el sitio de cada llamada, y
  `allowing`, el arreglo, que pone «Preguntar» y deja como está una celda que ya lo permite. Hecho en W2: el motor
  comprueba cada petición con la conexión guardada, y una celda que no la permite hace fallar el paso aunque el código
  pasara la validación con otra. Desde la F14d (E1, AU-186) un «Sí» guarda sin preguntar, salvo cuando la política
  pregunta; con «Preguntar» el cambio del paso espera al dueño. Falta: las palabras del aviso, con las de `code.colUse` (están en
  `CODE_PROBLEMS`, sin palabras como los demás), la tabla y el botón (pantallas), y que «Sí» guarde (F14d).
  Hecho en P1: las palabras del aviso y las de `code.colUse`. Hecho en P3: la celda que el código usa sin permiso
  sale en rojo, con «Permite modificar en «Gastos»» y «Permitir», que pone «Preguntar» (`allowAction`, sobre
  `allowing`) y lo guarda; las celdas dicen «Preguntar» y «Sí» con las claves del «Permiso» de «Colección» (AU-85,
  AU-187). Hecho en la F14d (E1, el PR 484): un «Sí» guarda (AU-186).
- **AU-177** (F14c, hecho) · Los límites de la conexión valen también para guardar, y los comprueba el motor con
  la conexión guardada, nunca con lo que diga la caja: no se modifica ni se elimina una fila que «Solo estas filas»
  deja fuera, no se pone un campo que «Solo estos campos» no deja ver, y una fila creada tiene que cumplir «Solo
  estas filas». Pasarse hace fallar el paso y no guarda nada (AU-174).
  En la F14c: la fila creada se comprueba tal como quedaría, con los valores por defecto de la colección. Modificar
  puede sacar una fila del filtro: el filtro dice qué filas puede tocar, no cómo quedan (modificar la categoría de
  los gastos que no la tienen). Cuando lleguen los límites de cada acción (AU-48, F15), estrechan además de estos.
  Lo que una escritura devuelve no llega al código (AU-172), así que AU-171 no tiene nada que hacer aquí.
  Hecho en W2: los comprueba `insideConnection` con la conexión guardada; una fila que no existe y una que la conexión
  deja fuera fallan igual, con el mismo código y el mismo mensaje, para que el código no sepa cuál era. Una fila
  creada se comprueba con los campos que pide: hoy el almacén no pone valores por defecto, y cuando los ponga se
  comprobará con ellos.
- **AU-178** (F14c, hecho) · La conexión dice sin abrirla si el código puede cambiar esa colección. Su ficha
  (AU-40): «Solo lee» frente a «Lee y modifica», «Lee, crea y modifica», con «pregunta antes» cuando es «Preguntar»
  («Lee y elimina · pregunta antes»), y «sin preguntar» cuando elimina con «Sí» (AU-189). La frase del paso (AU-44):
  «Puede leer Categorías, y leer y modificar Gastos (solo los de este año). No puede crear ni eliminar nada.»
  En la F14c: las palabras de las acciones son las de AU-85 (Crear, Modificar, Eliminar, en minúscula en la frase),
  de `i18n.ts`, las mismas que la tabla; la ficha y la frase salen de `permissions` (`connections.ts`).
  Hecho en W1: `permissions` da cada acción con su modo.
  Hecho en P3: la ficha (`chipWords`) y la frase (`connectionsSentence`), en `apps/boni-web/src/automations/connections.ts`,
  con las palabras de `i18n.ts`; con «Sí» en crear o modificar la ficha no dice «pregunta antes».
- **AU-179** (F14c, hecho) · En la vista del paso, cada permiso de guardar dice si el código lo usa, según el
  análisis (AU-183): «Lo usa» o «Sin usar»; y lo que el código usa sin permiso sale en rojo en su fila, con el
  problema de AU-176. Nada más: ni explicaciones ni ayudas dentro de la app.
  En la F14c: es una palabra en la celda («Sí · lo usa»), no una columna más; un permiso «Sin usar» no es un problema
  y no impide probar ni publicar.
  Hecho en W1: `connectionUses`, que de cada acción permitida dice si el código la usa y dónde, y lista la que usa sin
  permiso.
  Hecho en P3: «lo usa» o «sin usar» bajo cada celda que permite o que el código usa, y el rojo de AU-176.

### 5.6 El paso «Agente»

Es el ejemplo del dueño: un disparador y, después, una IA conectada a unas colecciones.

**Lo que la F15 extiende** (T-05). Por dentro casi nada es nuevo; lo nuevo son las rondas, los límites por acción y
que un paso espere al dueño.

| Lo que ya hay | Dónde | Lo que la F15 hace con ello |
|---|---|---|
| El agente: el plan, su validación, la política y la vista del planificador | `packages/agent` (`agent.ts`, `plan.ts`, `policy.ts`, `view.ts`) | Las rondas del «Agente» lo llaman (AU-56, AU-198): no hay otro bucle ni otro lenguaje |
| Los lectores y sus formas cerradas | `packages/agent/src/readers.ts` | Los cuatro pasos lectores (AU-57) |
| Los usos de «Modelos», sus evaluaciones y `plannerChoices` | `apps/server/src/models.ts` | `modelChoices(cuenta, uso)` (AU-199) |
| Las conexiones: la tabla, las fichas, la frase, `narrow`, `insideConnection` | §5.5, `packages/automations/src/connections.ts` y `writes.ts`, `AutomationConnections.tsx` | La misma tabla en el «Agente», con los límites de cada acción (AU-48, AU-196) |
| «Código»: la caja, `$col` y el análisis | §5.4 | «Las hace este código» (AU-51) y «Herramientas de código» (AU-58) |
| La propuesta de una ejecución y la Bandeja | AU-193, AU-170 | El «Preguntar» de un permiso (AU-42); el paso «Preguntar» espera allí (AU-203) |
| Las tarjetas de pregunta | `docs/conversacion.md` §3.4 | La tarjeta del paso «Preguntar» (AU-125) |
| Los límites de la ejecución | AU-17, `AUTOMATION_LIMITS` | Las llamadas a modelos se cuentan (AU-206) |
| Las decisiones y la autonomía ganada | `docs/fiabilidad.md`, `packages/agent/src/decisions.ts` | Lo que Boni aprende de sus respuestas (§5.15) |

- **AU-50** (F15, hecho) · «Agente» enseña seis cosas: **Instrucciones** (texto, con expresiones), **Modelo**
  («El de la cuenta» o un modelo evaluado para su uso: AU-199), **Conexiones** (§5.5), **Lecturas**, **Respuesta** y
  **Se ejecuta** (AU-55). El tipo de paso fija el uso de «Modelos» que gasta: un «Agente», el uso «Agente». En un
  paso no hay claves, ni temperatura, ni tokens (decidido el 2026-11-15; hasta entonces «Modelo» era «uno de los papeles de
  «Modelos»»).
  En la F15: sin «Instrucciones» el paso tiene un problema («Escribe qué tiene que hacer») y no se publica. Las seis
  son sus parámetros (AU-75: como mucho siete); lo demás va detrás de «Añadir opción» (AU-58). La prueba:
  `e2e-boni/automations-ai.spec.ts`.
  En el motor desde E3 (sigue pendiente hasta que corra su prueba): `AGENT_STEP` (`catalogue.ts`), con sus
  parámetros (`AGENT_PARAMS`: «Instrucciones», obligatorio, «Modelo», «Lecturas», «Respuesta» y sus «Campos», «Se
  ejecuta» y «Rondas máximas»), y la validación lo deja entrar solo con un puerto para llamar a un modelo
  (`ValidationContext.ai`), como a los lectores. Falta: el paso en el editor y su prueba (P2).
  Hecho en P1 de la F15: el paso en el editor, bajo «Usar IA» con su icono: sus seis cosas en ese orden
  («Instrucciones», «Modelo», «Conexiones», «Lecturas», «Respuesta», «Se ejecuta»), ninguna clave, temperatura ni
  token, y «Las hace este código» enseña su código en un cuadro de texto (`automations-ai.spec.ts`, en el escritorio
  y en el teléfono, que solo lee). Falta: el editor del código (P3). Hecho en P2 de la F15: sin «Instrucciones» el problema dice «Escribe
  qué tiene que hacer», no «Falta este dato» (`BY_PARAM` de `words.ts`), y un paso de IA que falla dice cuál de sus
  fallos (`AI_FAILURES`: «Presupuesto del mes agotado», «Falta la clave de la conexión», «Respuesta del modelo no
  válida»…), nunca su `other` (`words.test.ts`, «AU-50 · AU-199 · AU-59 · an AI step's failures…»).
  Desde la tarea 154 (§5.16): «Modelos» deja de tener usos. Donde este punto dice «el uso «Agente»» será
  la clase de llamada «Agente», la evaluación es la del modelo (AU-234, AU-235) y «Modelo» admite también una
  etiqueta (AU-238).
  Hecho en el segundo PR de lo que quedaba (tarea 129, 2026-12-24): el código de «Las hace este código» se escribe en
  el editor de un «Código» (AU-51).
- **AU-51** (F15, hecho) · «Lecturas» tiene dos modos. «Decididas por un modelo» (por defecto): busca en sus conexiones
  lo que necesite. «Las hace este código»: un editor como el de «Código» que lee, cruza colecciones y devuelve lo
  que la IA recibe; entonces la IA no busca por su cuenta.
  En la F15: con «Decididas por un modelo», el plan del modelo pide `find`, `get`, `count` y `sum` a sus conexiones, y cada
  lectura la estrecha `narrow` como a las de un «Código» (AU-43). Con «Las hace este código», el código es el de un
  «Código» (la caja, `$col`, el análisis de AU-183 y sus topes) y solo lee: una llamada de escribir en él es un
  problema (`agent.reads.write`). Corre una vez por unidad de trabajo, antes de la primera ronda, y lo que devuelve es
  lo que el modelo recibe como filas, por la vista del planificador; el esquema que recibe el modelo no tiene
  entonces lecturas, y un plan que pida una se le niega (AU-198). Cambiar de modo no borra el código. La frase del
  paso (AU-44) dice quién lee: «Lee lo que decida la IA en Gastos y Categorías» o «Lee lo que hace su código en…». La
  prueba: `packages/automations/src/agent.test.ts`.
  Hecho en E3: con «Decididas por un modelo» el plan pide `find`, `get`, `count` y `sum`, y cada lectura pasa por el mismo
  `Reader` que un «Código» (`box.ts`): `narrow` con la conexión guardada, la puerta de la política y los topes del
  paso; lo leído queda en `StepRecord.reads`. Hecho en el segundo PR de E3: con «Las hace este código» (`reads`
  `code`, el parámetro `code`) el código corre en la caja una vez por unidad de trabajo, antes de la primera ronda, con
  las conexiones del paso y por el mismo `Reader` que leerán sus herramientas; lo que devuelve (una lista da una fila
  por elemento) son las filas que el modelo recibe, por la vista, y «Lo que hizo» lo cuenta (`code`). A la ronda no
  se le ofrecen lecturas (`tools` va sin ellas), y una que el plan pida igual se le niega y se le dice (`read-off`): el
  plan vale y la ronda sigue. Que el código escriba es un problema al validar (`agent.reads.write`) y, si llegara a
  pedirlo, falla al ejecutar (`code.write.unseen`); si el código falla, falla la unidad con su código (`CodeFault`), y
  si la política le niega una lectura, también, la de P29 incluida, como en un «Código» (`policy.denied`, o
  `ai.private` si la colección se hizo privada). Cambiar a
  «Decididas por un modelo» guarda el código, y la versión cuenta los pasos que cita. Falta: la frase del paso y el editor
  del código (P2), y que renombrar un paso cambie su nombre dentro de este código, como en un «Código» (P2). Hecho
  en el cierre (2026-12-04, tarea 129): `renameStep` lo cambia en el código del «Agente», en los dos modos
  (`format.test.ts`). Falta: la frase y el editor del código.
  Hecho en el segundo PR de lo que quedaba (tarea 129, 2026-12-24): el código de las lecturas se escribe en el editor
  de un «Código»: colores, lo que completa, los errores subrayados con «Ln», y el botón que conecta la colección que
  cita; vacío o con un error, «Probar paso» espera (`codeProblems`, `code.test.ts`). La frase del paso dice quién lee:
  «Lee lo que decida la IA en Tareas.» o «Lee lo que hace su código en Tareas.» (`connections.test.ts`,
  `e2e-boni/automations-agent.spec.ts`, «AU-51 · AU-50 · …»).
- **AU-52** (F15, hecho) · En cada permiso de escribir, los campos se rellenan con el control de «los campos de
  una fila» (AU-80), que aquí, y solo aquí, tiene un tercer estado: cada campo es «Fijo», «Expresión» o «Lo decide la
  IA», con una línea que le dice para qué es. Las opciones salen del propio campo: una IA no puede inventar una
  opción que el campo no tiene.
  En la F15: el control va en la fila abierta de la conexión, bajo «Crear» y bajo «Modificar», y de él salen los
  límites de AU-48: `fields` son los campos en «Decidido por un modelo», y `fixed`, los «Fijo» y las «Expresión», que pone el
  código al guardar y la IA no elige. Un campo sin marcar no se escribe. La línea de cada campo va al modelo dentro
  del esquema (AU-197). Un campo de opciones solo admite una de sus opciones, y una relación, una fila que el paso
  haya leído en esa ejecución: lo que no cumple se niega y se le dice al modelo (AU-198). Es el «que lo defina el
  modelo» de cada parámetro de n8n (§3), con el campo de la colección como forma. La prueba:
  `packages/automations/src/action-limits.test.ts`.
  Hecho en E3, en el motor: un «Agente» solo escribe los campos de `fields`; `fixed` admite expresiones solo en un
  «Agente», resueltas con la fila de su unidad de trabajo y con su etiqueta; la línea de cada campo (`lines`, solo de
  los de `fields`) va al modelo en el esquema. Una opción que el campo no tiene (`bad-option`) y una relación con una
  fila que el paso no leyó en esa ejecución (`not-read`) se niegan y se le dicen al modelo. Falta: las opciones de
  cada campo desde el servidor (`FieldShape.options`, S1: sin ellas no se comprueban) y el control en la fila abierta,
  bajo «Crear» y bajo «Modificar» (P2). Hecho en el segundo PR de E3 (decisión 18): los fijos bajo «Modificar»
  (`update.fixed`), con sus expresiones resueltas por unidad de trabajo como las de crear: un fijo que una expresión
  toma de un valor de fuera lleva la etiqueta de fuera (AU-170), el modelo recibe solo sus nombres en el esquema
  (`update.fixed`), nunca su valor, y si pide uno se le niega como a crear (`outside-fields`).
  Hecho en P1 de la F15: bajo «Crear» y bajo «Modificar» de la fila abierta, cada campo es «No lo escribe», «Decidido
  por un modelo» o «Fijo» con su valor, pintado por su tipo como en «los campos de una fila»: los de la IA son
  `fields` (todos, sin lista), los fijos `fixed`, nunca los dos, y un campo que deja de ser de la IA pierde su línea
  (`setWriteField`, `connections.test.ts`). Falta: «Expresión» y la línea de cada campo (P3).
  Hecho en el segundo PR de lo que quedaba (tarea 129, 2026-12-24): cada campo es «No lo escribe», «Decidido por un
  modelo» con una línea «Para qué es» (`lines`), «Expresión» o «Fijo»; lo escrito se conserva al pasar de «Fijo» a
  «Expresión». El valor de una expresión se ve bajo ella con la fila de la última prueba, también con JavaScript, que
  el motor evalúa por unidad de trabajo en la caja (`agentFixed`; `action-limits.test.ts`,
  `apps/server/src/automations/box.test.ts`); un servidor de antes solo admite ahí una cita: con JavaScript no enseña
  su valor y, al ejecutar, el paso falla sin guardar nada. Corrige lo de P1: `fields` nunca va «sin lista». Sin ella
  el motor no deja escribir ningún campo a un «Agente», y uno hecho en el editor nacía así aunque la pantalla decía
  «Decidido por un modelo» en todos: ahora una acción que sale de «No» nace con la lista de los campos de la
  colección, y una guardada sin lista dice «ningún campo» y «No lo escribe», que es lo que hace
  (`connections.test.ts`).
  Corregido en la tarea 249 (2026-12-24), tras usarlo: con todos los campos «Fijo» o «Expresión», el modelo pide la
  fila sin dar ningún campo y el código los pone todos; antes su plan se rechazaba siempre y el paso no podía escribir.
  Un valor que el campo no admite, si lo dio el modelo, se niega y se le dice (`bad-value`, AU-198), y puede dar otro;
  si es un «Fijo», el paso falla con el campo y la colección (AU-173). Con algún campo para el modelo, pedir la fila
  sin dar ninguno se niega (`bad-request`). La celda dice «2 campos fijos», no «0 campos»
  (`fitted.test.ts`, `connections.test.ts`).
- **AU-53** (F15, hecho) · «Respuesta» es «Texto» o «Campos» (una lista de campos con su tipo). Sale como una
  fila que los pasos siguientes citan como cualquier otra.
  En la F15: «Texto» da una fila con el campo `texto`; «Campos», hasta 12 campos, cada uno con su nombre, su tipo
  (texto, número, fecha, sí o no, opciones) y una línea. La respuesta del modelo se comprueba contra esa forma como la
  salida de un lector: si no vale, se pide otra vez dentro de la ronda (cuenta como llamada) y, si vuelve a no valer,
  el paso falla (`agent.reply`). Con «Una vez por fila» sale una fila por cada fila de entrada. La «Respuesta» lleva la
  etiqueta `model`; si cita por su asa un valor que el modelo no leyó (un texto de fuera), el código lo pone y la
  respuesta lleva también su etiqueta. La prueba: `packages/automations/src/agent.test.ts`.
  Hecho en E3: «Texto» da una fila con `texto` y «Campos» la de sus campos (`fieldsOf`, la lista de «Extraer
  datos»), cada valor derivado, con la etiqueta del modelo y la de lo que cita; una respuesta que no vale se pide otra
  vez en la ronda y luego hace fallar el paso (`agent.reply`). Con «Una vez por fila» sale la fila de entrada con la
  respuesta. Falta: el paso en el editor (P2).
  Hecho en el segundo PR de lo que quedaba (tarea 129, 2026-12-24): «Campos» pide de cada uno «Nombre», «Tipo» y «Para
  qué es», y «Opciones», una por línea, solo con el tipo «Opciones» (con 12 campos ya no hay «Añadir»; antes era un
  cuadro que guardaba un texto y nunca valía); el paso siguiente los ofrece por su nombre antes de probar
  (`panel.test.ts`, `e2e-boni/automations-agent.spec.ts`, «AU-53 · …»).
- **AU-54** (F15, hecho) · La salida enseña «Lo que hizo» encima de la «Respuesta», y el registro lo mismo: en
  orden, con su coste y con el modelo que respondió («2 rondas · 3 llamadas al modelo · el nombre del modelo ·
  3,6 s»; decidido el 2026-11-15). «Buscó 41 filas en Gastos», con el filtro que usó y el límite de la conexión; «Propuso 1
  fila nueva en Notas · pendiente». En una prueba dice «Propondría…» y enseña la fila: no propone nada.
  En la F15: cada línea la escribe el código con lo que ejecutó del plan, nunca el modelo (A-01), en texto plano:
  «Buscó», «Contó», «Sumó», «Creó», «Modificó», «Eliminó», «Propuso», «Quiso… · su conexión no lo deja» (AU-198) y «No
  leyó… · viene de fuera» (AU-197). El nombre del modelo es el que respondió, como lo enseña «Modelos»: si «El de la
  cuenta» cambia, cada ejecución dice el suyo. Los cuatro lectores (AU-57) dicen lo mismo en una línea («1 llamada al
  modelo · el nombre del modelo · 0,8 s»). Se guarda en el registro del paso, acotado: 50 líneas por unidad de
  trabajo y «y 12 más». En una prueba el modelo se llama de verdad y nada se guarda ni se propone (AU-199). La
  prueba: `packages/automations/src/agent.test.ts` y `e2e-boni/automations-ai.spec.ts`.
  Hecho en E2, para los lectores: el registro del paso guarda `ai` (las llamadas, los modelos que respondieron, el
  tiempo y los textos recortados), también cuando la ejecución para a medias por «Llamadas a modelos». Hecho en E3,
  para el «Agente»: `StepRecord.agent` guarda, por unidad de trabajo, sus rondas, lo que la vista dejó fuera (`seen`)
  y sus líneas como claves y valores (`AgentLine`: la operación, la colección, las filas, el filtro y el límite; el
  estado de cada escritura, `planned`, `applied`, `tested`, `asked` o `failed`; lo negado y por qué; lo que fue como
  asa), hasta 50 y las demás contadas (`more`); `ai` lleva las llamadas, los modelos y el tiempo de todas sus
  unidades. En una prueba nada se guarda ni se propone, y sus escrituras dicen `tested`. Falta: las palabras de cada
  línea en la app y la fila que propondría (P2, de `writes`), y el modelo de verdad en una prueba (S1).
  Hecho en P1 de la F15: «Lo que hizo» en la «Salida» de la vista, encima de la respuesta y en texto plano
  (`didLines`): su coste primero («2 rondas · 3 llamadas al modelo · el modelo · 3,6 s»), luego las líneas de cada
  unidad, las escrituras iguales seguidas dichas juntas, las de una prueba por su celda («Propondría…» con
  «Preguntar», «Crearía…» con «Sí»), lo negado por su porqué, y «y 12 más». Con «Una vez por fila» enseña las 20
  primeras unidades, cada una con su fila, y cuenta las demás («y 4980 filas más»): 5.000 unidades de 50 líneas se
  dicen en 3 a 4 ms. El servidor guarda `agent` y `ai` con la prueba del paso y el editor los vuelve a leer
  (`apps/server/src/automations/ai.test.ts`). Falta: la fila que propondría y «Lo que hizo» en el registro de una
  ejecución (P2). Hecho en P2 de la F15: «Lo que hizo» en el registro de una ejecución, con lo que guardó el motor
  (`agent`, `ai`) pintado como el de una prueba, y las llamadas que «Reintentar si el modelo falla» repitió
  («1 reintento», `retried`) (`runs.test.ts`). Falta: la fila que propondría (P3). Hecho en el cierre de la F15
  (2026-12-04, tarea 129): un lector dice «Lo que hizo» en una línea, con «recortó 2 textos» cuando recortó
  (`readerDid`, `connections.test.ts`).
  Hecho en el segundo PR de lo que quedaba (tarea 129, 2026-12-24): la fila que propondría sale en «Haría esto», bajo
  «Lo que hizo», en texto plano y con «Al ejecutarse, preguntaría antes de guardar»
  (`e2e-boni/automations-agent.spec.ts`, «AU-54 · …»). Una lectura en una colección con «Leer» en «No» se dice «Quiso
  buscar en Gastos · su conexión no lo deja», como aquí y en AU-198; «no lee por su cuenta» queda para «Las hace este
  código».
- **AU-55** (F15, hecho) · «Se ejecuta» tiene dos modos, a la vista como en «Código» (AU-30): «Una vez con todas
  las filas» (por defecto) y «Una vez por fila». Es un parámetro suyo y no un ajuste: «Ajustes» es igual en todos los
  pasos (AU-78). Junto a él se ve lo que cuesta: cuántas filas llegaron en la última prueba y el tope de llamadas a
  modelos de la automatización.
  En la F15: con «Una vez con todas las filas» hay una unidad de trabajo, y las filas de entrada llegan al modelo por
  la vista, acotada (AU-198); con «Una vez por fila», cada fila es una unidad con sus propias rondas. La línea del
  coste: «Llegaron 41 filas en la última prueba · hasta 100 llamadas a modelos por ejecución»; se pone en rojo cuando
  con esas filas el tope no alcanza («Una vez por fila» con 101 filas y 100 llamadas), sin impedir publicar: lo que
  para es el tope, al ejecutar (AU-206). La prueba: `packages/automations/src/agent.test.ts`.
  Hecho en E3: «Se ejecuta» es el parámetro `mode`; «Una vez con todas las filas» es una unidad de trabajo con todas
  las filas de entrada por la vista, y «Una vez por fila», una unidad por fila con sus rondas. Falta: la línea del
  coste (P2). Hecho en el cierre de la F15 (2026-12-04, tarea 129): bajo el select de «Se ejecuta», la línea del coste
  (`runCost`): las filas que llegaron en la última prueba y «hasta 100 llamadas a modelos por ejecución» (sin prueba,
  solo el tope), en rojo cuando «Una vez por fila» con esas filas pasa del tope (`connections.test.ts`,
  `automations-ai.spec.ts`).
- **AU-56** (F15, hecho) · Por dentro es el agente de Boni, no un bucle de herramientas: el modelo escribe un
  plan, el código lo interpreta con la política, y lo que las etiquetas dejan ver a un modelo que planifica (los
  datos propios; nunca lo de fuera ni lo privado) vuelve para la ronda siguiente, hasta «Pasos máximos». Hoy el
  chat de una página hace una sola ronda por mensaje; las rondas son lo nuevo.
  En la F15: las rondas viven en `packages/agent`, sobre lo que ya valida y decide un plan, y el motor las llama por
  un puerto (§7): `packages/automations` no importa ningún proveedor de modelos (A-02). El origen de cada llamada es
  `automation`, con el paso y su conexión leídos de la versión guardada (AU-204, AU-205). «Pasos máximos» pasa a
  llamarse «Rondas máximas» (AU-58). Cómo es una ronda, qué vuelve y cuándo se guarda lo dice AU-198. La prueba:
  `packages/agent/test/automation-ai.test.ts`.
  Hecho en E3: las rondas son `runRounds` (`packages/agent/src/rounds.ts`), y el motor las llama por
  `AiPort.agent` con una llamada cerrada (`AgentCall`) y las herramientas del paso; `packages/automations` no importa
  `packages/agent`. Hecho en S1: el puerto de verdad (`apps/server/src/automations/ai.ts`) da `.agent` con el
  proveedor del «Modelo» del paso, o el planificador de «Modelos», bajo el presupuesto (AU-199).
- **AU-57** (F15, hecho) · Los otros pasos de IA hacen una cosa cada uno, con los lectores que ya existen:
  «Extraer datos», «Clasificar», «Resumir» y «Escribir texto». El texto de fuera pasa por ellos, no por el agente.
  Los cuatro gastan el uso «Lector» de «Modelos», y su «Modelo» se elige como el del «Agente» (AU-199; decidido el
  2026-11-15).
  En la F15: lo que enseña cada uno, sin conexiones (AU-46) y sin nada más:
  | Paso | Enseña | Sale | Lector de hoy |
  |---|---|---|---|
  | «Extraer datos» | Texto, Campos (la lista de AU-53), Modelo | La fila de entrada con esos campos | `fill` |
  | «Clasificar» | Texto, Opciones (fijas, o una expresión que da la lista), Modelo | La fila con `clase`: una de las opciones, o vacío | `classify`, `label_each` |
  | «Resumir» | Texto, Modelo | La fila con `resumen` | `summarize`, `summarize_each`, y `summarize_list` para una lista |
  | «Escribir texto» | Instrucciones, Texto (puede faltar), Modelo | La fila con `texto` | `rewrite` |

  Cada uno es un lector de `READERS` con su forma cerrada de `READER_SCHEMAS`; si a alguno le falta la forma, se
  añade allí y no en el motor. Reciben solo su «Texto» y, como opciones, lo que el dueño puso: nunca datos propios junto
  a un texto de fuera (`docs/nucleo.md` §7.4). Con varias filas, los que leen una lista en una llamada (`label_each`,
  `summarize_each`) reciben hasta 50 filas por llamada (`READER_BATCH`, el `maxItems` de sus formas; medido en E2: lo
  que cuesta son las llamadas, no el motor) y los demás hacen una llamada por fila; un texto de más de 4.000 caracteres se recorta y la salida lo dice («Recortó 3 textos»); un «Extraer» del texto de una página
  web lee 20.000 (D-165). La
  salida lleva la etiqueta de la entrada: lo que sale de un texto de fuera sigue siendo de fuera. Una salida que no
  vale se reintenta una vez (AU-59). «Añadir opción» de «Resumir» tiene «Largo» (corto, medio, largo). La prueba:
  `packages/automations/src/ai-steps.test.ts`.
  Hecho en E2: los cuatro en el motor (`ai.ts`), junto al catálogo como «Código» (`specOf`, categoría `ai`), y
  la validación los deja entrar solo con un puerto para llamar a un modelo (`RunDeps.ai`, `ValidationContext.ai`).
  Antes de las unidades el motor lee todas las filas: resuelve el «Texto» de cada una, recorta lo que pasa de 4.000
  caracteres, manda por lotes de 50 a `label_each` y a `summarize_each` (agrupando las filas que llevan las mismas
  opciones) y una por llamada a los demás; cada llamada se cuenta antes (AU-206), y una respuesta que no vale se
  comprueba otra vez en el motor contra la forma del paso y se pide una vez más. La llamada lleva solo `use`
  («reader»), `model` (el del paso o null para «El de la cuenta»), el lector, los textos y lo que el dueño puso. La salida
  es la fila de entrada con `clase`, `resumen`, `texto` o los campos de «Extraer datos», cada uno con la etiqueta de
  lo enviado y la del modelo, derivado; el registro del paso guarda `ai`: llamadas, los modelos que respondieron, el
  tiempo y los textos recortados. «Resumir» corto va por lotes (`summarize_each`); medio y largo, uno por llamada
  (`summarize`). Un texto vacío da el campo vacío sin llamar. Los fallos son claves aparte (`AI_FAILURES`:
  `ai.private`, `ai.reply`, `ai.refused`, `ai.unavailable`, `ai.params`). Medido con un lector simulado (2026-11-17,
  cinco veces): una ejecución de 2.000 filas (la búsqueda, 40 lotes y 2.000 unidades) tarda de 65 a 77 ms, y repartir
  3.000 filas en 60 llamadas, de 35 a 57 ms. Con 50 por llamada, una ejecución lee hasta
  5.000 filas con un lector de lista con las 100 llamadas de serie (AU-17), lo que da una lectura (AU-175).
  Hecho en S1: el puerto de verdad pide a cada lector con el proveedor del uso «Lector» o el del «Modelo» del paso,
  bajo el presupuesto, y con las formas cerradas de `packages/agent` (`extractSchema` con los campos de «Extraer
  datos», `classifySchema` y `labelEachSchema` con «nada encaja»); la lista cerrada de «Modelo» se comprueba al
  publicar (AU-199). El tiempo de un modelo de verdad por lote solo lo mide una evaluación a mano, y
  no es una prueba de este punto. Hecho en el cierre de la F15 (2026-12-04, tarea
  129): «Lo que hizo» de un lector, una línea con sus llamadas, el modelo, el tiempo y «recortó 3 textos»
  (`readerDid`); y el de un «Agente» dice también lo que recortó (`automations-ai.spec.ts`).
  Una lista que no cabe en «Resumir» (tarea 362, 2026-12-30), cuando su «Texto» es solo la lista, no se corta a mitad de
  una fila: el paso manda las primeras que quepan
  enteras, sin sus campos vacíos, y si le falta alguna el resumen empieza diciéndolo («Solo los 30 primeros de 72.»).
  Lo escribe el código, no el modelo, y va delante porque un aviso corta lo que pasa de 300 caracteres. Si se pide otra
  vez, la lista se queda en la mitad y se dice la cuenta de entonces. El orden es el de la lista: qué va primero lo
  decide «Ordenar» o el orden de «Buscar», no el paso. A «Resumir» le llega además cada fecha con cómo queda respecto a hoy
  (`withDays`) y qué día es hoy, como a los lectores de una respuesta: su instrucción lo daba por hecho y el puerto no lo
  ponía. Por eso la llamada lleva también la hora y la zona; esas notas no cuentan en los 4.000 caracteres. La
  prueba: `ai-steps.test.ts` («AU-57 · a list too long…») y `ai.test.ts` del servidor («AU-57 · a reader that writes for him…»).
  Desde la tarea 433 (2027-01-01, D-189) eso vale para medio y largo. Corto, una lista tiene su lector, `summarize_list`: antes
  iba a `summarize_each` como un solo texto y tenía que caber en una línea de 200 caracteres, y con modelos de verdad 11 de 20
  respuestas no cabían (`ai.reply`) y otras nombraban solo la primera fila. Ahora cada elemento va con su número y vuelve
  con una línea corta; el código junta las que caben en 280 caracteres, lo que un aviso enseña entero, y si no están todas
  empieza por decirlo: «Solo 7 de 60: …». Se leen 20 como mucho, más de las que caben. Una respuesta larga se corta y
  nunca hace fallar el paso; una lista vacía no llama a ningún modelo y no avisa de nada.
  Desde la tarea 154 (§5.16): donde este punto dice «el uso «Lector»» será la clase de llamada «Lectura», con la
  evaluación del modelo (AU-234, AU-235); su «Modelo» admite también una etiqueta (AU-238).
  Hecho en el segundo PR de lo que quedaba (tarea 129, 2026-12-24): los cuatro se añaden en el editor, bajo «Usar IA»,
  con solo lo suyo («Largo» y «Reintentar si el modelo falla», detrás de «Añadir opción»), sin conexiones, y lo que
  dan se ofrece a los pasos siguientes (`adding.test.ts`, `panel.test.ts`, `e2e-boni/automations-agent.spec.ts`,
  «AU-57 · AU-46 · …»): hasta entonces solo los tenía el motor.
  Medido con modelos de verdad (tarea 129, 2026-12-30, textos inventados): un lote de 50 tarda de 1 a 5 s, 9 s con textos
  largos; una llamada por fila, de 0,4 a 1,4 s. «Clasificar» daba 50 clases, pero corridas de fila: un modelo saltaba un
  texto y repetía otro, y la cuenta cuadraba (de 8 a 12 bien de 50). Desde entonces cada clase vuelve con el número de su
  texto (`labelEachSchema`, `byNumber`), el código la pone en su fila, y un número repetido, que falta o que no es de
  ningún texto es una respuesta que no vale: 50 de 50 en los cinco modelos probados. La prueba: `ai-steps.test.ts`
  («AU-57 · each choice goes to the row of its number…»).
- **AU-58** (F15, hecho) · Detrás de «Añadir opción»: «Pasos máximos», «Memoria» (en un chat) y «Herramientas
  de código»: funciones con nombre y entradas declaradas que la IA puede llamar, y que corren en la caja.
  En la F15: «Rondas máximas» (nace en 5, hasta 10) es el nombre de «Pasos máximos»: un paso es ya una caja del
  lienzo, y una ronda es lo que «Lo que hizo» cuenta. «Herramientas de código»: hasta 8, cada una con su nombre, sus
  entradas (nombre y tipo) y su código, que corre en la caja con las conexiones del paso y solo lee, como el de «Las
  hace este código» (AU-51): el análisis de AU-183 dice qué colecciones usa, y lo que devuelve entra por la vista del
  planificador con sus etiquetas. Son la parte del ejemplo de partida (JavaScript que hace esas peticiones, con
  referencias cruzadas a distintas colecciones) cuando además se quiere que la IA decida cuándo. «Memoria» solo existe
  con el disparador de chat (F16): en la F15 no sale. Si la fase se alarga, las herramientas son lo que pasa a la
  cola. La prueba: `packages/automations/src/agent.test.ts`.
  Hecho en E3: «Rondas máximas» (`maxRounds`: nace en 5, de 1 a 10; otro valor es `param.value`). Hecho en el
  segundo PR de E3: «Herramientas de código» (`tools`: hasta 8, cada una con `name`, `inputs` y `code`) van al modelo
  en `tools` y en el catálogo de cada ronda con sus entradas obligatorias, en los dos modos de «Lecturas»; una llamada
  sin sus entradas es un plan que no vale (`agent.plan`) y una con otras, `bad-request`. Cada una corre en la caja con
  sus entradas como `$json` y las conexiones del paso, por el mismo `Reader`; lo que devuelve vuelve al modelo
  (`rows` o `value`) y su línea queda en «Lo que hizo» (`tool`). Si falla, se le dice al modelo (`code-failed`) y la
  ronda sigue; si la política le niega una lectura, la de P29 incluida, falla la unidad, porque esa lectura la pidió
  código y no el modelo (AU-198, como en un «Código»). Un nombre repetido o tomado (`find`, `answer`…), un tipo que no existe o una escritura son
  problemas al validar. Falta: «Añadir opción» y el editor de cada herramienta (P2), y el nombre de un paso
  renombrado dentro de su código (P2). Hecho en el cierre (2026-12-04, tarea 129): `renameStep` lo cambia también
  en el código de cada herramienta (`format.test.ts`). Falta: el editor de cada herramienta.
  Hecho en el segundo PR de lo que quedaba (tarea 129, 2026-12-24): «Herramientas de código» en «Añadir opción»: cada
  una se abre con su nombre, sus entradas (nombre y tipo) y su código en el editor de un «Código», donde `$json.`
  completa sus entradas; un nombre que la validación no admite dice por qué debajo, y una vacía o con un error para
  «Probar paso» (`code.test.ts`, `e2e-boni/automations-agent.spec.ts`, «AU-58 · …»). En el móvil se abren para leer.
- **AU-59** (Antes, hecho) · Tarea 124, en el motor de hoy (`docs/nucleo.md` §7.4). Un lector cuya salida no vale se reintenta una vez acortando la entrada y, si vuelve
  a fallar, el paso falla diciendo qué lector y por qué; no para la automatización con un código (hoy:
  `R2-reader-output-invalid`, el fallo del resumen de la mañana). En las piezas de «Leer correo» la segunda vez va el
  texto entero, con lo que falló dicho por un código (tarea 345, AU-255). Se arregla ya en el motor de hoy (decisión 7 del
  §10) y el motor nuevo lo hereda con los pasos de IA (F15).
  Un texto con un enlace o HTML no vale (P9): en el motor nuevo el reintento se lo dice al modelo, y si vuelve a
  traerlo, el paso dice «La respuesta del modelo traía un enlace o HTML» (tarea 251; `ai-steps.test.ts`).
- **AU-197** (F15, hecho) · Lo que recibe el modelo de un «Agente» es una lista cerrada, y una prueba se rompe
  si entra otra cosa (como A-12 con el contexto del chat): sus «Instrucciones»; el esquema de sus conexiones (de cada
  colección conectada, su nombre, su descripción y sus campos, y solo las acciones que no están en «No», con sus
  límites y la línea de cada campo de AU-52; con «Las hace este código», ninguna lectura); las filas de entrada de su
  unidad de trabajo y lo que devolvieron las rondas anteriores, por la vista del planificador (`toPlannerView`: lo
  propio se ve; lo de fuera y lo privado son asas); la forma de la «Respuesta»; y el día, la zona y el idioma. Una
  colección conectada con «Leer» en «No» sale con su nombre y dicho que no puede leerla, para que la respuesta pueda
  decirlo (el criterio del §8). No recibe claves, ni lo que Boni sabe del dueño, ni sus instrucciones para asistentes, ni otras colecciones, ni otras
  automatizaciones, ni ningún chat: un «Agente» sabe lo que dicen sus «Instrucciones» y lo que lee por sus
  conexiones. Una expresión de «Instrucciones» se resuelve antes de llamar, y un valor que su etiqueta no deja ver a
  un modelo que planifica entra como su asa y no como su texto: el agente puede dárselo a un lector o guardarlo en un
  campo, no leerlo, y «Lo que hizo» lo dice («No leyó «Asunto» · viene de fuera»). La prueba:
  `packages/automations/src/agent.test.ts`.
  Hecho en E3: la petición de cada ronda (`AgentRequest`) lleva solo `use`, `model`, `instructions`, `connections`,
  `rows`, `rounds`, `seen`, `answer`, `tools`, `today`, `zone` y `language` (y `again` al pedir otra vez), y la prueba
  se rompe si entra otra cosa. El esquema de cada conexión (`agentSchema`) lleva la colección, sus campos por clave y
  tipo (con sus opciones y su destino), `read: false` o los límites de leer, y solo las acciones que no están en «No»,
  cada una con sus límites y la línea de cada campo. Cada cita de «Instrucciones» se resuelve aparte, con su
  etiqueta, y lo que un planificador no puede ver va como asa; «Lo que hizo» lo dice (`hidden`, con el campo y si
  venía de las instrucciones o de las filas). Hecho en el segundo PR de E3: la lista cerrada lleva además
  `codeTools` (el nombre y las entradas de cada herramienta de código, nunca su código) solo cuando hay alguna, y con
  «Las hace este código» el esquema va sin lecturas (`reads: false`) y las filas son lo que devolvió el código.
  Hecho en S1: el servidor da el nombre y la descripción de cada colección y el nombre de cada opción, como los ve
  el planificador (lo que no puede ver no va).
  Con «Ejemplos» en el paso (AU-211, D-118), la lista lleva además `examples`: el día, lo que llegó y lo que se guardó.
- **AU-198** (F15, hecho) · Las rondas tienen fin y una sola forma. En cada ronda el modelo escribe un plan, en
  el lenguaje de planes de hoy sin preguntar (`ask`), sin memoria y sin nada que salga fuera. El código lo valida
  (`validatePlan`, `checkPlan`), pasa cada llamada por la política y lo ejecuta. Un plan sin respuesta abre otra ronda
  con lo que devolvió; un plan con respuesta termina el paso. Agotar «Rondas máximas» (AU-58) sin respuesta hace
  fallar el paso (`agent.rounds`) sin guardar nada. Lo que el constructor no tiene que preguntar:
  - Lo que vuelve a la ronda siguiente está acotado: 200 filas y 20.000 caracteres por ronda (`AGENT_VIEW`; medido en
    E3, 2026-11-17, cinco veces: leer 3.000 filas y cortar su vista para la ronda siguiente, de 79 a 136 ms con la
    prueba entera), diciendo al modelo y al dueño lo que faltó («Vio 200 de 3.000 filas»). `count` y `sum` no tienen ese
    tope: un agente que necesita un total lo pide así, y las instrucciones del sistema se lo dicen.
  - Lo que el modelo pide en su plan y no puede (una colección sin conectar, una acción en «No», una fila fuera de
    «Solo estas filas», un campo que no es suyo, una opción que el campo no tiene, más filas que «Como mucho») no hace
    fallar el paso: esa llamada se niega (AU-205), se le dice al modelo en la ronda siguiente, con el mismo mensaje
    para una fila que no existe y para una que no puede tocar (AU-177), y queda en «Lo que hizo» («Quiso leer Gastos
    · su conexión no lo deja»). Así, sin «Leer» en una colección, la respuesta dice que no puede (el criterio del
    §8). Toda otra negación hace fallar la unidad de trabajo, por el «Si falla» del paso: la de una regla que no es
    de su conexión (P2, P14, P9), con el código y la regla y sin detalle (AU-161); la de una colección que se hizo
    privada después de publicar, diciendo cuál (AU-166); y la de una llamada que no hizo el modelo sino código («Las
    hace este código», una herramienta de código), como en un «Código» (AU-161).
  - Las escrituras de una unidad de trabajo se juntan y se deciden al final, cuando hay respuesta, y son parte del
    cambio del paso como las de un «Código» (AU-174), todo o nada: si todas llevan «Sí» y la política las deja, se
    guardan en una transacción; si una sola pregunta (su celda dice «Preguntar», o la política la propone: AU-204),
    el cambio entero espera en la propuesta de la ejecución y no se guarda nada de él hasta que el dueño la acepta
    («todo junto», AU-42, AU-193). Una ronda posterior no lee lo que una anterior pidió escribir; al modelo se le
    devuelve la cuenta («Creará 1 fila en Notas»). Un paso que falla no deja nada a medias.
  - Un plan que no vale (no es un plan, o pasa de los 40 pasos de P12) se pide otra vez dentro de la misma ronda, una
    vez, y cuenta como llamada (AU-206); si vuelve a no valer, el paso falla (`agent.plan`). Una respuesta que no se
    pudo leer (`model-not-json`, `model-bad-body`, o `model-max-tokens`: siguió hasta quedarse sin sitio) se pide otra
    vez igual; si vuelve a llegar así, el paso falla con ese código (`ai.refused`). Y las instrucciones del sistema dicen
    que la respuesta entera es ese objeto JSON, sin palabras ni formas de llamar a una herramienta alrededor (tarea 129,
    2026-12-30: sin decirlo, un modelo de verdad las escribía y paraban 3 de cada 7 ejecuciones; con ello, ninguna de 10).
  - Las instrucciones del sistema dicen la forma exacta de una consulta (`where`, `sort`, `limit` y qué operadores admite
    cada tipo de campo), con un ejemplo que corre tal cual, y que lo ya pedido no se pide otra vez (tarea 129: sin ella, los
    modelos inventaban otra y gastaban rondas en `bad-query`). La prueba: `apps/server/src/automations/ai.test.ts`
    («AU-198 · the prompt names every operator…»).
  La prueba: `packages/automations/src/agent.test.ts` y `packages/agent/test/automation-ai.test.ts`, con un modelo de
  guion: ninguna llamada real.
  Hecho en E3: cada llamada del plan pasa por las herramientas del paso (`AgentTools`, `agent.ts`). Lo que su conexión
  o la colección no dejan se niega con una clave que el modelo lee en la ronda siguiente y que queda en «Lo que hizo»
  (`read-off`, `not-connected`, `action-off`, `outside-rows`, `outside-fields`, `over-limit`, `bad-option`,
  `bad-value`, `not-read`, `bad-query`, `bad-request`, `too-many`, y `code-failed` de una herramienta de código; cada una tiene su
  prueba, y la de una fila que no existe y la de una que no puede tocar dicen lo mismo); el «no» de P29 a una llamada
  del plan igual, salvo una colección privada (`ai.private`); cualquier otra regla hace fallar la unidad, y también
  cualquier «no» a una lectura que pidió código («Las hace este código», una herramienta de código), P29 incluida,
  como en un «Código». Cada escritura se comprueba al pedirla, con las
  anteriores del paso, contra la conexión y la colección y sin guardar nada; al final todas las de las unidades que
  terminaron se deciden juntas por el mismo `applyWrites` de un «Código» (`Run.save`): guardadas en una transacción o
  esperando todas. Probado en el segundo PR de E3: un reintento de «Ajustes» es otra unidad en el registro, con sus
  rondas y sus llamadas; y tras una respuesta que no vale, las escrituras del segundo plan se suman a las del primero,
  que el modelo ya recibió como pedidas («Creará…»), y se deciden todas juntas. Hecho en S1: el servidor pone
  `reach` y `byAgent` en la llamada desde la versión guardada (AU-205).
  Hecho en el segundo PR de lo que quedaba (tarea 129, 2026-12-24): la prueba de la app de escritorio, con el servidor
  de verdad y un modelo de guion: lee dos colecciones y propone una nota; con «Leer» de una en «No» contesta que no
  puede, y cada lectura se ve en su ejecución (`e2e-boni-desktop/automations-ai.spec.ts`, «AU-198 · …»).
- **AU-199** (F15, hecho) · «Modelo» es una lista corta y cerrada: «El de la cuenta» (por defecto: el modelo
  que «Modelos» tiene puesto para el uso del paso) y, debajo, cada modelo evaluado hace poco para ese uso y con su
  clave puesta («hace poco» es lo que `evaluated` de `models.ts` ya exige, sin otro plazo). Es la puerta de
  `plannerChoices` hecha para cualquier uso, `modelChoices(cuenta, uso)`: el uso «Agente» (`planner`) para un
  «Agente» y «Lector» (`reader`) para los cuatro lectores (AU-57); el chat sigue leyendo la del uso «Agente».
  Ni el código ni este diseño nombran modelos: la lista sale de las evaluaciones de la cuenta. El paso guarda el id
  de la elección, o nada («El de la cuenta»): nunca una clave, una ruta ni un ajuste del modelo (decidido el 2026-11-15).
  Al publicar, un paso cuyo modelo ya no está en la lista es un problema («Elige otro modelo en «Clasificar»») y no
  se publica. Una versión publicada sigue con su modelo mientras su clave exista, aunque su evaluación envejezca;
  sin clave o sin modelo, el paso falla diciéndolo y sigue su «Si falla». El presupuesto del mes de «Modelos» para
  los pasos de IA de toda ejecución, la inicie quien la inicie, con el mensaje de siempre; no hay tope de dinero por
  automatización. «Probar» llama al modelo de verdad, gasta de ese presupuesto y no guarda ni propone nada (AU-54).
  La prueba: `apps/server/src/automations/ai.test.ts`.
  Hecho en S1: `modelChoices(cuenta, uso)` en `models.ts` (`plannerChoices` es su caso `planner` y da la misma
  lista), y `stepProvider`, el proveedor de un paso por el id que guardó la versión (o el del uso, sin id), que dice
  `no-model` o `no-key` en vez de llamar. El puerto del servidor (`apps/server/src/automations/ai.ts`) pregunta el
  presupuesto antes de cada llamada, de cada ronda de un «Agente» y de cada reintento, para una ejecución de
  cualquier origen y en «Probar» (sin aviso: `dry`), y sobre él la llamada no se hace (`ai.refused`, `budget`).
  Cada llamada va con un tope de tiempo y no se repite (una que se agotó pudo cobrarse), salvo con «Reintentar si
  el modelo falla» (decisión 28 del §10, tarea 129), que la repite una o dos veces tras un tope o un 5xx; la que
  vuelve, y la que
  falló cobrada, quedan en el diario con su gasto. Al publicar, un «Modelo» que no está en `modelChoices` de su uso
  es un problema del paso (`param.value`, `model`; `aiProblems` de `publish.ts`). Falta: la lista en el editor (P1).
  Hecho en P1 de la F15: «Modelo» del «Agente» es una lista de `modelChoices` de su uso (`GET …/agent/planners`, la
  ruta que ya tenía el chat): «El de la cuenta · el modelo» primero, sin guardar nada, y debajo los evaluados; el
  paso guarda el id de la elección, y uno que ya no está se dice en la misma lista («… · no disponible»).
  Falta: las palabras «Elige otro modelo en «Clasificar»» del problema al publicar (hoy «Este valor no vale aquí») y
  la lista de los cuatro lectores con su uso «Lector» (P2). Hecho en P2 de la F15: el problema dice «Elige otro
  modelo», con el paso nombrado como enlace al lado en «Antes de publicar» (`BY_PARAM` de `words.ts`,
  `words.test.ts`). Falta: la lista de los lectores, que es de «Modelos» (§5.16). Hecho con la FM: la lista de
  cada paso es la de AU-238, por clase de llamada (revisado en el cierre, 2026-12-04).
  Desde la tarea 154 (§5.16): la lista del editor toma la forma de AU-238 («El de la cuenta», etiquetas
  y modelos), `modelChoices(cuenta, uso)` pasa a preguntar por clase de llamada, y «evaluado» es tener la
  evaluación del modelo, que es una sola (AU-234, AU-235), y «El de la cuenta» es la
  fila «De la cuenta» de esa clase (AU-236). Lo demás de este punto no cambia.
- **AU-200** (F15, hecho) · Lo que decide una IA se dice con esas palabras donde el dueño da el permiso y donde lo
  ve usado: «decidido por un modelo». En «Lo que podrá hacer» (AU-182) un «Agente» da una línea por colección y acción que su
  conexión no tiene en «No» (no hay análisis que diga menos: puede todo lo que su conexión deja), con las marcas de
  siempre y la nueva: «Elimina filas en Tareas · sin preguntar · decidido por un modelo · como mucho 20». Cuando al paso puede
  llegarle algo de fuera (por su camino, como en AU-182, o porque una colección que su conexión deja leer guarda
  valores de fuera: `holdsOutside`), la línea lo dice como en un «Código»: «Elimina filas en Tareas · sin preguntar
  · decidido por un modelo · como mucho 20 · con datos de fuera» (decisión 16 del §10).
  Sus lecturas dicen quién las elige: «Lee lo que decida la IA en Gastos y Categorías». La frase bajo la tabla del
  paso (AU-44) lo dice igual de lo que escribe: «Puede leer Gastos (solo los de este año) y Categorías, y proponer
  filas nuevas en Notas (como mucho 20), lo que decida la IA. No puede modificar ni eliminar nada.» La misma marca va en la ficha
  de su conexión (AU-178), en cada cambio suyo dentro de la propuesta de una ejecución (AU-42) y en la línea de la
  ejecución que guardó algo así sin preguntar. Son palabras, no un aviso ni una ayuda (AU-179): el riesgo se lee en
  la misma línea donde se acepta. `abilities` gana ese dato (`byAgent`) y nada más: lo siguen leyendo el mapa
  (AU-47) y las aceptaciones de la F16 y la F19. La prueba: `packages/automations/src/agent.test.ts` y
  `e2e-boni/automations-ai.spec.ts`.
  Hecho en E3: `abilities` da una línea por colección y acción que la conexión de un «Agente» no tiene en «No»,
  marcada `byAgent` («decidido por un modelo»), y «con datos de fuera» como en un «Código» (con «Sí» la línea lo lleva; con
  «Preguntar» no, porque propone). Falta: las palabras y «como mucho
  20» en «Lo que podrá hacer» (P2, que lee el tope de la conexión).
  Hecho en P1 de la F15: «Lo que podrá hacer» dice «decidido por un modelo» y «como mucho N» (la suma de los pasos de esa
  línea, y nada si alguno no tiene tope) antes de «con datos de fuera»; la ficha de la conexión en el lienzo lleva
  «decidido por un modelo» en lo que puede escribir, y la frase bajo la tabla «…(como mucho 20), lo que decida la IA»
  (`publishing.test.ts`, `connections.test.ts`, `automations-ai.spec.ts`). Falta: «Lee lo que decida la IA en…» en
  la frase, su «proponer filas nuevas», y la marca en la propuesta y en la línea de una ejecución (P2). Hecho en P2
  de la F15: la marca en la propuesta y en la línea de una ejecución (AU-42, AU-204); las lecturas de un «Agente»
  ya dicen «Lee Gastos · decidido por un modelo» en «Lo que podrá hacer». Falta: «proponer filas nuevas» en la
  frase bajo la tabla, que agrupa los verbos antes de los nombres y pide rehacerla (P3). Hecho en el cierre de la F15
  (2026-12-04, tarea 129): la frase de un «Agente» la escribe `agentSentence`, una parte por modo: «crear y modificar
  filas en» lo que tiene en «Sí», «proponer filas nuevas / cambios / eliminaciones en» lo que tiene en «Preguntar»,
  cada una con su «como mucho», y la misma parte junta las colecciones que la comparten (`connections.test.ts`).

### 5.7 La pantalla

**La lista** (pantalla 1 del boceto)

- **AU-60** (F14b, hecho) · La sección se llama «Automatizaciones» en la barra lateral, la conversación, el mapa,
  el MCP y la documentación.
  En la F14b cambia el nombre que se lee: la barra lateral, la página de la colección y sus migas, «Buscar», la
  conversación, el mapa y los textos del MCP dicen «Automatizaciones» y «automatización». Los nombres de dentro
  (`flows.*`, las herramientas `flows_*` del MCP) siguen hasta la F16. «Flujo» solo queda en la marca «Formato
  anterior» (AU-151).
  Desde la tarea 130 «Formato anterior» no sale en ningún sitio y las acciones `flows.*` y las herramientas `flows_*`
  no existen (AU-152).
- **AU-61** (F14b, hecho) · La lista sigue siendo una página de colección, «Tabla | Mapa», con seis columnas:
  Nombre · Se inicia (su disparador) · Estado («Encendida», «Apagada» o «Sin publicar») · Última ejecución ·
  Ejecuciones · De («Tú», «Boni» o «Página «Gastos»»). «Nueva» abre el lienzo vacío. Las que inicia el usuario llevan
  «Ejecutar» en su fila desde que se puede publicar (AU-97, F14d). Hasta entonces, una del formato nuevo dice «Sin
  publicar» y no tiene ejecuciones; «Encendida» y «Apagada» las dicen solo los flujos de antes (AU-151).
  En la F14b: «Nueva» abre el lienzo vacío sin guardar nada; la automatización se crea al añadir su primer paso y se
  llama «Nueva automatización» hasta que el dueño le cambie el nombre. Una sin disparador dice «—» en «Se inicia». Sin
  ninguna automatización, la página dice lo que cualquier colección vacía, con su «Nueva». El «Mapa» enseña lo
  mismo que hoy, los flujos de antes: una automatización sin publicar no corre, y entra en él al publicarse (F14d).
  Desde la tarea 130 la lista y el «Mapa» son solo de automatizaciones (AU-152).
  Desde la tarea 392, junto a «Encendida» o «Apagada» dice «Con cambios» si su borrador no es la versión que corre: lo
  dice el servidor (`unpublishedChanges`, `publish.ts`), que solo lee los documentos de las que cambiaron desde la
  última vez.

**El editor** (pantalla 2)

- **AU-62** (F14b, hecho) · La cabecera tiene siete cosas propias: volver y el nombre (se edita ahí), las pestañas
  «Editor | Ejecuciones», un solo estado (el borrador se guarda solo: guardado, dice «Sin publicar», «Con cambios» o
  «Versión 3»; si no, qué pasa con lo de aquí), el interruptor de encendida, «Publicar», «Ejecutar» (publicada, D-188) y «⋯» (Versiones, Duplicar, Ajustes, Eliminar).
  Debajo no hay más barras, y al lado solo lo que la barra de Boni lleva en todas las pantallas (plegar la barra
  lateral y la «Bandeja»). La F14b pone lo que no depende de publicar: volver y el nombre, «Guardado» y «⋯» con
  Duplicar y Eliminar. Las pestañas, el interruptor, «Publicar» y el resto de «⋯» llegan con la F14d (AU-17, AU-95 a
  AU-99), al sitio que aquí tienen.
  En la F14b, «Guardado» dice una de tres cosas: «Guardando…» mientras sale un cambio, «Guardado» cuando el servidor
  tiene el último, y «Sin guardar · Reintentar» si no pudo (Boni reintenta solo, como hoy: D-55). Cada cambio sale
  tras una pausa corta y al salir del editor; no hay botón de guardar. «Duplicar» crea «<nombre> (copia)» con los
  mismos pasos y sitios y la abre. «Eliminar» la quita de la lista sin preguntar y su aviso lleva «Deshacer».
  Un guardado no pisa un borrador que esta pestaña no ha visto (tarea 211, problema 27): lleva el `rev` del que
  partió y, si el servidor tiene otro (la misma automatización en otra pestaña u otro dispositivo), lo rechaza (409
  `stale`). Lo escrito aquí se queda en la pantalla y no sale; la cabecera dice «Cambiada en otro sitio · Recargar ·
  Sobrescribir»: la otra versión, o esta encima de ella. Eliminada en otra pestaña, dice «Eliminada en otro sitio ·
  Restaurar», que la devuelve (AU-191) y guarda lo de aquí. Al volver a mirar una pestaña sin nada sin guardar, se lee
  la de ahora. Lo sostienen `automations.test.ts`, `routes.test.ts` y `automations-two-tabs.spec.ts`.
  Hecho en C1: la cabecera, «Guardado» con sus tres estados, la pausa y la salida, «Duplicar» y «Eliminar» con su
  «Deshacer». Hecho en C2: en el lienzo, la copia tiene cada paso en el mismo sitio. Hecho en G: en la app de
  escritorio sobre el servidor real, la cabecera, «Guardado», «Duplicar» con los mismos sitios y «Eliminar» con su
  «Deshacer».
- **AU-63** (F14b, hecho) · El lienzo va de izquierda a derecha. Un paso es una tarjeta con su icono, su nombre y
  una línea que resume lo que hace («Gastos · este mes · hasta 500»). Las salidas están a la derecha con su nombre;
  las conexiones cuelgan debajo (desde la F14c: AU-40).
  En la F14b: la tarjeta tiene un ancho fijo; el nombre ocupa dos líneas como mucho y el resumen, una, y se cortan con puntos
  suspensivos (el texto entero, al pasar el ratón por él y en la vista del paso). El resumen se hace con los
  parámetros a la vista que tienen valor, en su orden, separados por « · »; una cita, sola o dentro de un texto, se
  lee por el nombre de su campo.
  Un paso al que le falta algo obligatorio lleva una marca en la tarjeta desde que se marca el parámetro (AU-83). Un
  lienzo con solo su disparador no dice nada más: el «+» de su salida es lo que hay que hacer (AU-65).
  Hecho en C2: la tarjeta, su resumen, las salidas con su nombre y el lienzo con solo su disparador. Hecho en D: el
  nombre y el resumen enteros en la vista del paso y la marca de lo obligatorio que falta. Hecho en G: la tarjeta
  dice una cita sola por el nombre de su campo, como la cabecera de la vista, con lo que el borrador sabe de cada paso
  (sin la prueba); con 200 tarjetas que citan, el lienzo abre en 350 ms y una tecla se pinta en 20 ms (A-15), y su
  captura de referencia («automatizaciones-lienzo»).
- **AU-64** (F14b, hecho) · Abajo a la izquierda: acercar, alejar, encajar y «Ordenar». Abajo en el centro:
  «Probar», que ensaya la automatización entera. En el editor solo se prueba (entera aquí; un paso, con «Probar
  paso»: AU-66 y AU-73); «Ejecutar», que corre la versión publicada, está en la cabecera (AU-97). «Probar» es un
  botón normal con un matraz, y el «Registro» dice que no avisa ni guarda (D-188). Arriba a la derecha: «+».
  Abajo, plegado, el «Registro», que resume la última prueba en una línea (se despliega desde la F14d: AU-101).
  En la F14b: con un solo disparador, «Probar» empieza en él; con varios, abre un menú para elegir cuál. Si el
  disparador tiene campos, los pide en un cuadro pequeño junto al botón, con los de la última prueba ya puestos
  (AU-94). Mientras ensaya dice «Probando…» y no se puede pulsar; el resultado llega entero al acabar (ver cada paso
  mientras corre llega con las ejecuciones, F14d). Si la automatización tiene problemas, no ensaya: marca cada paso
  con problema en su tarjeta y el «Registro» dice cuántos hay; un clic en él lleva al primero. El «Registro» dice «Sin
  probar · no avisa ni guarda» antes de la primera prueba; después, un estado, «Prueba completada · no avisó ni guardó» o «Falló en «Filtrar»», y un clic selecciona ese paso (si se eliminó, su nombre sin
  enlace); cuándo, cuántos pasos, cuánto tardó y que no escribió nada, al pasar el ratón y al desplegarlo.
  Una prueba puede tardar lo que una ejecución (AU-17), y las apps cortan una petición a los 30 s (tarea 347,
  2026-12-30): a los 20 s el servidor contesta que sigue (`running`, con el nombre de esa prueba) y la app vuelve a
  preguntar hasta que acaba, con «Probando…» todo el rato. Si se corta la conexión, la prueba sigue en el servidor y la
  app pregunta otra vez cinco veces, con un minuto de pausas en total; después dice que no hay conexión. Lo probado queda guardado en cualquier caso
  (AU-91), y se ve al volver a abrirla. Un paso cambiado mientras se probaba vuelve marcado «desactualizada» (AU-92), y
  lo que llega de una automatización que ya no está abierta ni se pinta ni se dice. Si el servidor se reinició, dice «Prueba caducada» y se prueba otra vez. Una app
  de antes recibe la respuesta entera, como hasta ahora (`testSoon` y `testLater`, `service.ts`; `automations.test.ts`,
  `client.test.ts` y `e2e-boni/automations.spec.ts`, «AU-64 · a test longer than its request…»).
  Hecho en E: todo lo de arriba; el «Registro» que se despliega es de la F14d (AU-101).
- **AU-65** (F14b, hecho) · Un paso se añade de cuatro maneras, y las cuatro abren el mismo panel: el «+» de
  arriba, el «+» de una salida sin conectar (o arrastrar desde ella), el «+» de una flecha seleccionada y el clic
  derecho en el lienzo (I-24 se queda).
  Hecho en C2: las cuatro maneras abren el mismo panel y el paso elegido queda conectado y seleccionado. Hecho en D:
  el paso elegido se abre en su vista. Hecho en G: en la app de escritorio sobre el servidor real, «Buscar filas» en
  una colección de 3.000 filas, «Filtrar» y «Si» añadidos desde el «+» de una salida y rellenados arrastrando campos,
  cada paso abierto con lo que entra y lo que sale, «Probar», y nada escrito en la colección (el criterio de la F14b).
- **AU-66** (F14b, hecho) · Un paso seleccionado enseña una barra corta: Probar paso · Apagar · Eliminar · ⋯; una
  flecha seleccionada, «+» y eliminar. El clic derecho da lo mismo y poco más (cambiar nombre, duplicar, copiar).
  Nada sale solo al pasar el ratón.
  En la F14b: el «⋯» de la barra tiene Cambiar nombre · Duplicar · Copiar. El clic derecho en un paso tiene siete
  cosas: Abrir · Probar paso · Apagar · Cambiar nombre · Duplicar · Copiar · Eliminar. «Apagar» dice «Encender» en un
  paso apagado. Eliminar un paso que tiene una flecha de entrada y una de salida une a sus dos vecinos; en los demás
  casos se van sus flechas.
  Hecho en C2: la barra, el «⋯», el menú del clic derecho con sus siete cosas, «Apagar» y «Encender», la flecha con
  «+» y quitar, y eliminar uniendo a los vecinos. Hecho en D: «Abrir» abre la vista. Hecho en E: «Probar paso» de la
  barra y del menú prueba el paso y dice «Probando…» mientras tanto (AU-73).
- **AU-67** (F14b, hecho) · Después de probar, cada flecha dice cuántas filas pasaron y cada paso cómo acabó. Una
  salida sin conectar también enseña su cuenta: ninguna fila desaparece sin que se vea. Un paso que falló lo dice en
  su tarjeta, con el motivo, y los que colgaban de él quedan «parados»; «saltado» es un paso al que no le llegaron
  filas.
  En la F14b: la cuenta de una flecha se lee en ella («128 filas»); con «0 filas» la flecha se atenúa. El estado de un
  paso es una marca en su tarjeta (bien, falló, saltado, parado). El motivo de un fallo se lee en tres sitios: en la
  tarjeta, en dos líneas como mucho; entero, en la SALIDA del paso, en lugar de las filas, con el parámetro que lo
  causa y «Ir al parámetro» (AU-84); y en el «Registro», que dice en qué paso fue (AU-64). Un paso parado dice en su
  SALIDA «Parado: la prueba paró en «Si»». Las flechas y las salidas de un paso que falló no dicen cuenta: no pasó
  ninguna fila por ellas.
  Hecho en E: todo lo de arriba. Hecho en F: sin cuenta en las flechas de un paso que falló.
- **AU-68** (F14b, hecho) · Deshacer y rehacer en el lienzo, y copiar y pegar pasos, con las teclas de siempre.
  En la F14b: `Ctrl`/`⌘`+`Z` deshace y `Ctrl`/`⌘`+`Mayús`+`Z` (o `Ctrl`+`Y`) rehace; `Ctrl`/`⌘`+`C`, `X` y `V` copian,
  cortan y pegan los pasos seleccionados con las flechas que hay entre ellos; `Ctrl`/`⌘`+`A` los selecciona todos; `Supr` elimina lo seleccionado, `Intro`
  abre el paso y `Esc` cierra. Deshacer alcanza a todo lo que cambia el lienzo o un paso (añadir, eliminar, conectar,
  mover, cambiar el nombre, los parámetros y los ajustes) desde que se abrió el editor; no se guarda entre sesiones.
  Lo deshecho se guarda como cualquier otro cambio del borrador. Un paso pegado tiene un id nuevo y, si su nombre ya
  está, el nombre con un número («Filtrar 2»); se puede pegar en otra automatización.
  Hecho en C2: deshacer y rehacer añadir, eliminar, conectar, mover, «Ordenar», cambiar el nombre y apagar; copiar,
  cortar y pegar con las flechas de dentro y en otra automatización; `Supr` y `Esc`. Hecho en D: `Intro` abre la vista,
  y deshacer y rehacer lo que se cambia en ella (parámetros y ajustes; una tanda de teclas seguidas es un paso).

**Añadir un paso** (pantalla 3: «Disparador» y «Añadir un paso»)

- **AU-69** (F14b, hecho) · Un panel a la derecha con el buscador arriba. En un lienzo vacío pregunta «¿Cómo
  empieza?» y lista los disparadores; después, las ocho categorías del §5.10, dichas por lo que se quiere hacer:
  «Leer o escribir en una colección», «Transformar filas», «Decidir el camino», «Escribir código», «Usar IA»,
  «Preguntar o avisar», «Actuar en una página» y «Piezas de Boni»; al final, «Añadir otro disparador». Cada paso
  está en una sola categoría. «Colección» enseña después sus acciones como frases («Buscar filas», «Crear una
  fila»). Al elegir, el paso queda conectado y se abre. Una categoría aparece cuando su fase la construye (§5.10).
  En la F14b hay un disparador («Disparado por el usuario») y tres categorías: «Leer o escribir en una colección»,
  «Transformar filas» y «Decidir el camino». El buscador busca en todas a la vez por el nombre del paso y de sus
  acciones; sin resultados dice «Nada con «…»». `Intro` añade el primero, o el elegido con las flechas. Con menos de 1100 px de
  ancho (AU-74) el panel va encima del
  lienzo, no al lado.
  Hecho en C2: el panel, «Disparador», las tres categorías, «Añadir otro disparador», las acciones de «Colección»,
  el buscador y «Nada con «…»», y el panel encima del lienzo bajo 1100 px. Hecho en D: el paso elegido se abre.
  Hecho en G: su captura de referencia («automatizaciones-anadir»).

**La vista del paso** (pantallas 4 a 7 del boceto)

- **AU-70** (F14b, hecho) · Doble clic o Intro abre el paso encima del lienzo en tres columnas: ENTRADA ·
  «Parámetros | Ajustes» · SALIDA. `Esc` cierra. No hay «Guardar».
  En la F14b: la vista ocupa la ventana encima del lienzo, que queda atenuado detrás. Su cabecera tiene el icono y el
  nombre del paso (se edita ahí), «Probar paso» y cerrar. En un disparador, la columna ENTRADA son sus «Datos de
  prueba»: los campos que pide, con lo de la última prueba (AU-94).
  Hecho en D: la vista encima del lienzo atenuado, sus tres columnas, la cabecera con el icono, el nombre que se edita
  ahí, «Probar paso» y cerrar, `Esc`, ningún «Guardar», y los «Datos de prueba» de un disparador con los campos que
  pide. Hecho en E: lo de la última prueba en ellos (AU-94). Hecho en G: su captura de referencia
  («automatizaciones-paso»).
- **AU-71** (F14b, hecho) · ENTRADA dice de qué paso viene y se ve como «Esquema» (por defecto: los campos con un
  valor de muestra, que se arrastran), «Tabla» o «JSON». Vacía, dice «Sin datos de entrada» con su botón.
  En la F14b: la cabecera de ENTRADA dice «De «Buscar gastos» · 128 filas» y deja elegir cualquier paso anterior del
  camino para ver y arrastrar sus campos (AU-21). «Combinar» tiene una pestaña por entrada. «Esquema» lista todos los
  campos con el valor de la primera fila, cortado a una línea; con más de diez, lleva un buscador encima; un campo que
  es una fila relacionada o una lista se despliega un nivel. «Tabla» y «JSON» enseñan las primeras 50 filas y, debajo,
  «N filas más», que trae otras 50 del servidor: nunca llegan todas de golpe (A-15). Una tabla con muchos campos se
  desplaza de lado y sus celdas se cortan a una línea.
  Hecho en E: la cabecera con el paso y las filas, elegir un paso anterior, las pestañas de «Combinar», «Esquema»,
  «Tabla» y «JSON», el buscador, desplegar un nivel, 50 filas y «N filas más», y «Sin datos de entrada» con su
  botón. Hecho en F: arrastrar los campos de «Esquema», también los de una fila relacionada desplegada.
- **AU-72** (F14b, hecho) · SALIDA se ve como «Tabla» (por defecto; «Esquema» si sale una sola fila), «Esquema»
  o «JSON», con cuántas filas y una pestaña por salida («sí (3)», «no (125)»). En una prueba, un paso que escribe
  enseña «Haría esto», con el antes y el después de cada fila. Su cabecera lleva «Fijar» desde la F14d (AU-93);
  «Código» añade debajo su «Consola» (AU-33) y «Agente», encima, «Lo que hizo» (AU-54).
  En la F14b: el pie de SALIDA dice cuándo se probó y cuánto tardó («probado hace 2 min · 0,2 s»), y las filas se
  piden como en ENTRADA: 50 y «N filas más». Sin prueba dice «Sin probar», con «Probar paso». Un paso saltado dice
  «Saltado: no le llegaron filas»; uno que falló, el motivo (AU-67); uno que no dio filas, «0 filas». «Haría esto» es
  una tabla con una fila por fila escrita y, en cada campo que cambia, el valor de antes y el de después; al crear,
  solo el de después; al eliminar, la fila como estaba (AU-122).
  Hecho en E: todo lo de la F14b; «Fijar», «Consola» y «Lo que hizo» llegan con sus fases.
- **AU-73** (F14b, hecho) · Arriba a la derecha está «Probar paso». Si no se puede pulsar, dice por qué.
  En la F14b no se puede pulsar en dos casos, y lo dice al lado: «Falta: Colección» (los parámetros obligatorios
  vacíos, por su nombre) y «Probando…»; y en un paso al que no llega ningún disparador, que tampoco se prueba.
  Hecho en D: «Probar paso» arriba a la derecha y «Falta: Colección» a su lado. Hecho en E: se pulsa, y mientras
  prueba dice «Probando…» al lado y no se puede pulsar (AU-91).
- **AU-74** (F14b, hecho) · En una ventana estrecha, Entrada y Salida pasan a ser pestañas. En el teléfono las
  automatizaciones se ven y, desde que se pueden publicar (F14d), se ejecutan y se encienden o apagan (decisión 15);
  no se editan. Desde la tarea 434 también se publican (D-190).
  En la F14b: con menos de 1100 px de ancho la vista del paso tiene dos columnas, «Entrada | Salida» en pestañas a la
  izquierda y «Parámetros | Ajustes» a la derecha. En el teléfono (menos de 640 px, la disposición de teléfono de la
  app) la lista es la página de la colección de siempre, y una automatización abre su lienzo solo para ver: se mueve y
  se acerca con los dedos, y tocar un paso abre su vista en una columna con tres pestañas, «Entrada | Parámetros |
  Salida», con los parámetros sin poder cambiarlos y lo que dio la última prueba. No hay «+», ni barras de paso, ni
  arrastrar, ni menús que cambien algo. «Probar» sí está (decidido el 2026-11-15): el de todo el borrador,
  abajo en el lienzo, con los campos del disparador si los pide; no hay «Probar paso» ni los botones de los estados
  vacíos: en el teléfono una ENTRADA o una SALIDA sin datos dice «Sin probar» y nada más.
  Hecho en D: bajo 1100 px, las dos columnas con «Entrada | Salida» en pestañas, sin nada cortado ni que se desplace
  de lado (a 1000 px y a 640 px; por debajo de 640 px la app es la del teléfono). Hecho en G: el teléfono, para ver y
  «Probar», probado a 360 px con los dedos (un dedo mueve el lienzo, dos lo acercan; un dedo sobre un paso mueve el
  lienzo, no el paso); el nombre es texto, sin «Guardado» ni «⋯», y la flecha de volver es la de la app. Lo que el
  tacto no hace, ni hace falta: arrastrar un campo de «Esquema» (el arrastre de HTML es del ratón) y el menú del
  botón derecho. En el teléfono el nombre de un parámetro va encima de su control, que ocupa todo el ancho. Sus
  capturas de referencia: «automatizaciones-estrecho», «automatizaciones-telefono» y
  «automatizaciones-telefono-paso».
  Hecho en P2 de la F14d: en el teléfono, una automatización publicada lleva en su cabecera el interruptor
  («Encendida» / «Apagada», la acción `automations.enable`) y «Ejecutar», bajo el nombre; sin «Publicar» ni
  «⋯». Probado a 360 px con los dedos: se apaga y se enciende, y nada se sale de la cabecera.
  Hecho en la tarea 434 (D-190): mientras el borrador no es lo que corre, una línea bajo la cabecera del teléfono lo
  dice («Sin publicar: aún no está en marcha», «Sin publicar: sigue en marcha la versión 2» o, apagada, «Cambios sin
  publicar») con «Publicar» al lado, que abre la pantalla 10 a toda la pantalla. Un borrador propuesto en la Bandeja
  se abre también desde el teléfono, y sin esa línea parecía aceptado del todo. Sigue sin «⋯» y sin nada que edite.

**Contra el mar de opciones** (C2 y C8: cada regla con su prueba)

- **AU-75** (F14b, hecho) · Ninguna acción de ningún paso enseña más de siete parámetros antes de «Añadir
  opción». Una lista (condiciones, los campos de una fila, las conexiones) cuenta como uno, y lo que hay dentro de
  una de sus filas no se ve hasta abrirla. Una prueba recorre el catálogo y falla si alguna se pasa.
  Una «cosa» (el criterio de la F14b) es una fila del panel «Parámetros»: un parámetro con su control. Cuentan los que
  se ven a la vez con cualquier combinación de valores del paso, la colección y la acción de «Colección» incluidas;
  «Añadir opción» no cuenta. Una opción que el dueño añadió es una fila más: con ellas un paso puede pasar de siete,
  porque las puso él. «Ajustes» son siempre sus seis filas (AU-78) y van en su pestaña, aparte. Lo que hay en ENTRADA
  y SALIDA son datos, no opciones, y no cuenta. Lo cuentan dos pruebas: una recorre el catálogo, acción por acción y
  con cada combinación de sus parámetros que cambian la forma; la otra abre en la pantalla cada tipo de paso con cada
  acción y cuenta las filas pintadas.
  Hecho en D: las dos pruebas; en la pantalla, cada tipo con cada acción y con cada valor de un parámetro que cambia
  la forma.
- **AU-76** (F14b, hecho) · Lo opcional se añade con «Añadir opción» y queda como una fila que se puede quitar.
  En la F14b: «Añadir opción» abre la lista de las opciones de esa acción que aún no están; cuando no queda ninguna,
  el botón no se ve. Quitar una opción la devuelve a su valor por defecto.
- **AU-77** (F14b, hecho) · Una opción que cambia qué filas salen o por dónde nunca está detrás de «Añadir
  opción»: es un parámetro a la vista. El catálogo la marca y una prueba lo comprueba.
- **AU-78** (F14b, hecho) · «Ajustes» es igual en todos los pasos y tiene seis filas (pantalla 7): Si falla ·
  Reintentos (las dos, AU-16) · Seguir sin filas (AU-14) · Solo la primera fila (el paso trabaja con la primera que
  llegue y no con las demás) · Nota (un texto del dueño para acordarse de algo) · Apagado (el paso no corre y las
  filas pasan tal cual).
  Hecho en D: las seis filas en todos los tipos de paso; la segunda se llama «Reintentos» porque «Reintentar» es la
  palabra de otra acción, «Sin guardar · Reintentar» (AU-85). Hecho en G: su captura de referencia
  («automatizaciones-ajustes»).
- **AU-79** (F14b, hecho) · Todo ajuste u opción que no esté en su valor por defecto se ve en la tarjeta del
  paso, como una etiqueta corta («Reintenta 2 veces», «Nota»), y en la pestaña «Ajustes», que cuenta lo cambiado. Si
  además cambia las filas que salen («Solo la primera fila», «Seguir sin filas», «Apagado»), lo dice también encima
  de la salida. Nada cambia lo que hace un paso desde un sitio que no se ve.
  En la F14b las etiquetas son: «Si falla: seguir» o «Si falla: salir por error», «Reintenta 2 veces», «Sigue sin
  filas», «Solo la primera fila», «Nota» y «Apagado» (la tarjeta, además, atenuada); una opción añadida se lee por su
  nombre («Incluir relacionadas»). Van en una línea bajo el resumen; las que no caben se juntan en «+2», que las dice
  al pasar el ratón.
- **AU-80** (F14b, hecho) · Todos los pasos se hacen con los mismos nueve controles: un valor (texto, número,
  fecha), elegir, sí o no, una lista de filas, condiciones, los campos de una fila, un selector (colección, fila,
  paso, automatización, bloque), código y la tabla de conexiones (los dos últimos llegan con la F14c). Un tipo de
  paso no puede traer un control suyo.
  Hecho en D: los siete controles de la F14b, uno por tipo de `ParamSpec`, y la vista no pinta otros.
- **AU-81** (F14b, hecho) · Las condiciones son siempre el filtro de las vistas: «todas» por defecto, grupos «y»
  u «o» de un nivel, operadores según el tipo del campo, y el valor, fijo o una expresión (AU-20); el de un control
  de la página se cita como cualquier otro (`$('Inicio').first().mes`). Modificar y eliminar piden al menos una condición (lo
  comprueba la validación: AU-121).
  Hecho en D: en los cinco pasos que tienen condiciones, el editor del filtro de las vistas con «todas», un nivel de
  grupos («Filtro avanzado»), los operadores por el tipo del campo y el valor fijo o una expresión, que se escribe como
  texto. Hecho en F: la expresión con sus fichas y su «{ }».
- **AU-82** (F14b, hecho) · Cambiar la acción de un paso conserva lo que las dos comparten y dice lo que se va,
  con Deshacer. Nada escrito se pierde en silencio.
  En la F14b lo dice un aviso: «Se quitó: Ordenar por, Límite · Deshacer».
- **AU-83** (F14b, hecho) · Un parámetro obligatorio vacío no se marca hasta salir de él, probar o publicar.
  Hecho en D: sin marca al abrir el paso; al salir de él, la marca en el parámetro y en la tarjeta, que se va cuando
  tiene valor. Hecho en E: al «Probar» o «Probar paso» se marcan todos los de los pasos que había, también en su tarjeta; entrar en el editor de
  condiciones o en una lista de filas no es salir. Hecho en la F14d: abrir «Publicar» marca los de los pasos a los que
  llega un disparador, en el parámetro y en la tarjeta, y con uno vacío no se puede publicar
  (`e2e-boni/automations-publish.spec.ts`, «AU-96 AU-83 · …»).
  Hecho en la tarea 213: un campo que las filas que llegan ya no traen, o una opción que su campo ya no tiene, se
  marca en cuanto pasa, en el parámetro y en la tarjeta, y lo elegido no se quita (`arriving.ts`, `lostFields`). Solo
  se dice cuando se sabe sin ejecutar qué campos llegan.
- **AU-84** (F14b, hecho) · Cada estado vacío, viejo o de error dice qué hacer después, y un error nombra el
  parámetro que lo causa.
  En la F14b: el motivo de un fallo es una clave de una lista cerrada (`STEP_FAILURES`), con el parámetro que lo causa
  cuando es de uno, y la pantalla lo dice con `i18n.ts`; la frase en inglés del motor es para el registro y no se
  enseña. Los estados y lo que dice cada uno: la lista vacía, lo de cualquier colección, con «Nueva»; el lienzo
  vacío, «Disparador»; ENTRADA sin datos, «Sin datos de entrada» con su botón; SALIDA sin probar, «Sin
  probar» con «Probar paso»; una salida vieja, «desactualizada» con «Probar paso»; un fallo, el motivo con «Ir al
  parámetro»; un buscador sin resultados, «Nada con «…»»; un borrador que no se guardó, «Sin guardar · Reintentar».
  Hecho en E: todos.
- **AU-85** (F14b, hecho) · Una palabra por acción: una prueba comprueba que cada acción («Probar paso», «Añadir
  opción» y, cuando lleguen, «Fijar» y «Publicar») sale de una sola clave de `i18n.ts`.
- **AU-86** (F14b, hecho) · Un paso nuevo se llama como lo que hace («Buscar filas en Gastos») y el nombre sigue
  a sus parámetros hasta que el dueño lo cambia.
  En la F14b: el nombre sale de `i18n.ts` con la acción y, si la hay, la colección («Buscar filas en Gastos»; sin
  colección, «Buscar filas»). Dos pasos no se llaman igual, porque se citan por su nombre: al segundo se le añade un
  número («Filtrar 2»). Cambiar el nombre de un paso cambia las citas que lo nombran. El nombre es el automático
  mientras sea igual al que saldría de sus parámetros de antes del cambio: no se guarda una marca aparte.
  Hecho en C2: el nombre por la acción y la colección, el número de un nombre repetido, cambiar el nombre en la
  tarjeta y que las citas lo sigan. Hecho en D: el nombre sigue a la colección elegida en la vista del paso hasta que
  el dueño lo cambia. Hecho en F: las fichas de las citas cambian con el nombre.
- **AU-87** (F14b, hecho) · Boni no mete pasos por su cuenta: lo que hay en el lienzo lo puso el dueño o lo aceptó.
- **AU-180** (F14c, hecho) · La tarjeta de un paso que puede cambiar una colección lo dice sin abrirlo, con la
  colección: «Modifica Gastos», «Crea y modifica Gastos», «Cambia Gastos y Notas». Es la misma marca para todo paso
  que guarda: un «Colección» que crea, modifica o elimina, un «Código» que puede guardar y, desde la F15, un «Agente»
  con permiso de escribir. Un código que solo calcula no enseña nada. Eliminar sin preguntar lo dice (AU-189).
  En la F14c: de un «Código» enseña lo que dice el análisis (AU-183), aunque la conexión no lo permita todavía (eso
  es un problema y se marca como tal, AU-83). Cambiar en memoria las filas que le llegan al código (AU-37) no es
  guardar y nunca se marca. La marca va en la línea de las etiquetas de AU-79 y sale de un solo sitio
  (`stepChanges`, `writes.ts`), el mismo que usan «Publicar» y el mapa (AU-47, AU-182).
  Hecho en W2: `stepChanges` da de un «Código» las colecciones y acciones del análisis y de un «Colección» la suya.
  Hecho en P3: la marca va la primera en la línea de las etiquetas, con su propio color (`changeMark`, sobre
  `stepChanges`): la misma para un «Colección» y para un «Código».

### 5.8 Probar, publicar y ejecuciones

- **AU-90** (F14b, hecho) · «Probar» ensaya el borrador entero desde un disparador: lee y calcula de verdad,
  llama a los modelos de verdad, y no escribe, no avisa y no propone (D-43). Un paso que escribiría saca la fila que
  crearía, para que lo que sigue continúe.
- **AU-91** (F14b, hecho) · «Probar paso» ensaya ese paso y solo lo que le falte de los anteriores; reutiliza lo
  ya calculado si no ha cambiado. Qué está viejo lo decide el servidor comparando cada paso con el que produjo los
  datos.
  En la F14b: un paso «cambió» cuando cambia su tipo, su acción, un parámetro o un ajuste que no sea la «Nota», o
  cuando cambió alguno de los pasos de los que cuelga o que cita, o los datos con los que se probó el disparador.
  Mover un paso o cambiarle el nombre no lo cambia: una cita cuenta por el paso al que apunta. Que los datos de una
  colección sean otros tampoco: la salida dice cuándo se probó (AU-72). «Probar paso» siempre vuelve a ejecutar ese
  paso. De cada automatización se guarda la última prueba de cada paso; se guarda en el servidor, así que se ve igual
  en otro dispositivo.
- **AU-92** (F14b, hecho) · La salida de un paso que cambió después de probar se marca «desactualizada».
  En la F14b se lee en la cabecera de SALIDA y, en el lienzo, la cuenta de sus flechas queda atenuada. Lo dice el
  servidor al guardar cada cambio del borrador.
  Hecho en E: la marca en SALIDA con «Probar paso», las cuentas atenuadas del paso y de lo que cuelga de él, y nada
  al moverlo o cambiarle el nombre.
- **AU-93** (F14d, hecho) · «Fijar» guarda la salida de un paso para las pruebas: no se vuelve a ejecutar, y no
  gasta modelo. Lo fijado se ve en la tarjeta («Salida fijada») y nunca vale en una ejecución de verdad. Se suelta en
  el mismo botón.
  En la F14d: lo fijado vive junto al borrador, como las pruebas y el sitio de las cajas (`automation_pins`), y
  nunca dentro de una versión: una ejecución de verdad lee solo la versión publicada (AU-95), así que no tiene de
  dónde sacarlo. «Fijar» está en la cabecera de SALIDA (AU-72) y fija la última salida probada de ese paso, con las
  etiquetas de cada fila: un valor de fuera fijado sigue siendo de fuera en la prueba. Sin una salida probada, el
  botón no se puede pulsar. En «Probar» y «Probar paso», un paso fijado no corre (ni caja, ni lecturas, ni modelo):
  da sus filas fijadas y su tarjeta dice «Salida fijada». Si el paso cambió después de fijarlo, dice además «puede
  estar vieja» (AU-92). «Publicar» lo recuerda entre lo que conviene mirar (AU-96). Duplicar no copia lo fijado.
  Lo sostienen `runs.test.ts` (un paso con la salida fijada corre de verdad en una ejecución y no en una prueba; lo
  fijado conserva sus etiquetas) y `automations-publish.spec.ts` (el botón y la tarjeta).
  Hecho en S2: `PUT` y `DELETE …/:id/pins/:step` (`pinStep`, `unpinStep`; la acción `automations.pin`) fijan la
  última salida probada con las etiquetas de cada fila y la sueltan; la vista del borrador da `pins` con `stale`
  cuando el paso cambió después. En «Probar» y «Probar paso» un paso fijado no corre (ni caja ni lecturas) y la
  prueba lo dice en `pinned`; una ejecución de verdad lo corre. «Duplicar» no copia lo fijado. Falta: el botón, la
  tarjeta y el recuerdo en «Publicar» (pantalla, P1).
  Hecho en P2: «Fijar» en la cabecera de SALIDA (no en el teléfono), que fija y, pulsado, es «Soltar»; un paso que
  falló o sin probar no lo tiene (no se puede pulsar porque no está). La tarjeta dice «Salida fijada» (y «desactualizada»), «Probar» la da sin
  correrlo, y «Publicar» lo recuerda («salida fijada»: `publishView` lee los fijados, que S1 dejaba vacíos).
  Hecho en la tarea 149: en el navegador, un paso fijado cuyo parámetro cambia dice «Salida fijada ·
  desactualizada» y sigue fijado (`automations-publish.spec.ts`, «AU-93 · a pinned output whose step changed»).
- **AU-94** (F14b, hecho) · Un disparador se prueba con datos: «Disparado por el usuario» pide sus campos; los de
  colección o de correo, cuando lleguen (F16, F18), dejan elegir una fila reciente («Probar con…», como hoy).
  En la F14b los campos se piden en el cuadro de «Probar» (AU-64) y en la columna ENTRADA del disparador (AU-70); un
  disparador sin campos empieza sin preguntar. Los campos de la última prueba son la fila que dio el disparador en
  ella: no se guardan aparte.
  Hecho en E: todo lo de la F14b.
  Desde S2 de la F14d (decisión 14, 2026-11-17): lo que escribe para «Probar» lleva su etiqueta también en
  un dispositivo compartido.

**Publicar, ejecutar y lo que corre solo (F14d): lo que extiende** (T-05). Nada de esto se inventa: es lo que los
flujos de antes ya hacen, puesto sobre el formato nuevo y sin tocar el suyo, que sigue como está hasta la F16.

| Lo que hace falta | Lo que ya hay | Lo que hace la F14d |
|---|---|---|
| Versiones | La tabla `flows`: una fila por versión, con su huella, quién la escribió (`by`) y `enabled`; `saveFlow`, `revertFlow` | `automation_versions`, igual; publicar el mismo documento no hace otra versión (AU-95, AU-98) |
| Que un borrador no corra | D-55: el borrador de un flujo se guarda aparte y no corre | La ejecución de verdad no admite un documento: lee la versión publicada (AU-95) |
| Ejecuciones guardadas | `runs` y `run_steps` del motor de antes; la última prueba de cada paso (`automation_tests`, F14b) | `automation_runs` y `automation_steps`, con las filas aparte de 50 en 50 como las de una prueba (AU-99, AU-103) |
| Deshacer una ejecución | Cada operación lleva la ejecución; `undoRun` del almacén | La ruta y el botón (AU-18, AU-100) |
| Correr a su hora | `flowScheduler.ts`: `dueSlot`, `graceOf`, una vuelta por minuto (D-44) | Las mismas funciones, con varias reglas por automatización (AU-114) |
| Proponer y aceptar | La Bandeja (`proposals`), `acceptProposal` con el origen «aceptado», cada valor con su etiqueta | Una propuesta por ejecución, con las etiquetas de cada valor (AU-193, AU-170) |
| Quién escribe solo | `decide`: P4, P15 y P7 (segundo plano solo propone) | El origen «automatización», el mismo la inicie quien la inicie, y la fila P28, que es la única excepción a P4 y a P15; la frase nueva de P5 (AU-167, AU-186, AU-195, decisión 11 del §10) |
| Avisar | `notify`: la app y el móvil | Un aviso por ejecución que escribió sola y uno por racha de fallos (AU-167, AU-102) |
| Recuperar una eliminada | El «Deshacer» de su aviso (`restoreFlowRow`, AU-62) | «Eliminadas», después de que el aviso se fue (AU-191) |

- **AU-95** (F14d, hecho) · «Publicar» hace del borrador la versión que corre. El borrador, que se guarda solo
  desde la F14b (AU-62), nunca corre de verdad (D-55): lo que escribe de verdad es siempre una versión publicada, así
  que cada escritura tiene su versión.
  En la F14d: una versión es una fila que no cambia nunca (`automation_versions`: el documento, su número, su
  huella, cuándo, desde qué dispositivo y de quién, `user` hoy y `preset` desde la F16), y la automatización dice
  cuál corre (`published`). Publicar pide el `rev` del borrador que se ve: si el borrador cambió entretanto (otro
  dispositivo), no publica y lo dice. Con el mismo documento que ya corre no hay nada que publicar, y el botón lo
  dice apagado. La función que ejecuta de verdad no tiene un parámetro por el que entre un documento: recibe la
  automatización y lee su versión publicada del almacén; «Probar» es otra función, que no tiene ejecución y no
  escribe (AU-90). Cada escritura lleva su ejecución en el registro de operaciones, y la ejecución guarda su
  versión. La cabecera dice «Versión 4» cuando el borrador es el documento que corre y «Con
  cambios» cuando no (AU-62), comparando huellas. Las tablas están en el almacén del usuario (D-02) y ninguna pasa
  por el registro de operaciones: una versión no se deshace, se publica otra.
  Un cambio sin publicar no se pierde de vista (tarea 392): al salir del editor con cambios sobre una versión que corre,
  un aviso lo dice, con «Publicar», una vez por cada borrador; y la lista dice «Con cambios» (AU-61). En el teléfono
  también, desde que publica (tarea 434, D-190).
  Lo sostiene `publish.test.ts`: con un borrador que escribiría una cosa y una versión publicada que escribe otra,
  cada ruta de `automations/routes.ts` que ejecuta escribe solo lo de la publicada; sin publicar, ninguna ejecuta; el
  borrador que cambió no se publica.
  Hecho en S1: `automation_versions` (la migración 27, con dos disparadores de SQLite que niegan cambiar o quitar una
  fila) y `published` y `enabled` en `automations`; `publish.ts` en el servidor con `publish`, `publishView`,
  `versionsOf`, `versionOf`, `setEnabled` y `runPublished`, la única función que ejecuta de verdad:
  recibe el id y lee del almacén la versión que corre, y `runDeps` con una ejecución niega una automatización sin
  versión publicada. La versión guarda su documento con `version` igual a su número, y la huella se calcula con
  `version` a 0 para comparar un borrador con ella.
  Desde la tarea 211, «Publicar» tampoco enseña un borrador que la pantalla no ha mostrado: lo carga y lo dice.
  Hecho en P1: la ruta que publica (`POST …/:id/publish`, acción `automations.publish`, tailnet) con su botón en la
  cabecera, y, guardado, «Sin publicar», «Versión 4» o «Con cambios»
  (`publishWord`, con `diffAutomations` contra el documento de la versión que corre, `GET …/versions/:n`). La ruta que
  ejecuta la registró P2 (AU-97).
- **AU-96** (F14d, hecho) · «Publicar» (pantalla 10) enseña tres cosas: qué cambia respecto a la versión que
  corre; lo que falta o conviene mirar, con un enlace a cada paso (una salida sin conectar, por ejemplo); y «Lo que
  podrá hacer», la frase calculada de lo que lee, propone y escribe cuando corra sola. Con problemas en pasos a los
  que llega un disparador no se publica.
  En la F14d: las tres salen de funciones puras de `packages/automations` (`versions.ts`), las mismas en la app y en
  el servidor, que es quien decide si se publica. `diffAutomations(a, b)`: los pasos añadidos, quitados y cambiados
  (qué parámetros, qué conexiones, qué ajustes), las flechas, el nombre, el disparador y los límites; la usa también
  «Versiones» (AU-98). `publishChecks`: lo que impide publicar (un problema de la validación, o un parámetro
  obligatorio vacío, en un paso al que llega un disparador: abrir «Publicar» los marca todos, que es la mitad de
  AU-83 que faltaba) y lo que conviene mirar y no lo impide (una salida sin conectar, un paso al que no llega ningún
  disparador y que por eso no correrá, un paso sin probar o con la prueba vieja, una salida fijada, un límite
  cambiado). `abilities`: por colección, lo que lee, lo que crea, modifica o elimina, y de cada escritura si la
  guardará sola o la preguntará; lo que elimina sin preguntar lo dice con esas dos palabras (AU-189), y de cada
  escritura con «Sí» que puede recibir algo de fuera lo dice con cuatro, «con datos de fuera» (AU-182, decisión 11
  del §10). La primera vez, la pantalla dice además que publicar la
  enciende (AU-194). Los textos de un paso (su nombre, el de una colección) se pintan como texto.
  Lo sostienen `versions.test.ts` (las tres funciones, caso por caso), `publish.test.ts` (con un problema en un paso
  alcanzable no publica; en uno al que no llega nada, sí) y `automations-publish.spec.ts` (la pantalla).
  Hecho en E2: las tres funciones (`versions.ts`). `diffAutomations` no ve el orden de los pasos ni de las flechas, ni
  el número de versión, y un límite escrito con su valor por defecto no es un cambio; `publishChecks` impide
  publicar con un error de toda la automatización o de un paso alcanzable (`blocking`), y el motor deja de correr
  solo por eso, así que lo que se publica corre (un paso suelto con un error no para la ejecución; las pruebas del
  borrador siguen con `canRun`); lo que conviene mirar sale con su paso. Dos problemas impiden probar y publicar
  pero no correr (`stopsRun`, tarea 213): el campo que las filas que llegan no traen y la opción que ya no existe, así
  que una versión ya publicada con ellos sigue corriendo como antes.
  Hecho en S1: el servidor contesta las tres para el borrador o, con `version`, para una versión vieja
  (`GET …/:id/publish`, por la acción `automations.read`), y `publish` repite `publishChecks` con las colecciones de
  hoy y los nombres guardados de la versión que corre (`keptKey`), así que niega publicar con un problema alcanzable
  mande lo que mande la app (`blocked`, con los problemas).
  Hecho en P1: la pantalla 10 (`AutomationPublish.tsx`): «Será la versión N» (la primera, «y quedará encendida»), «Qué
  cambia respecto a la versión N» (`diffLines`), «Antes de publicar» (`checkLines`: lo que lo impide primero, cada
  paso un enlace que lo abre) y «Lo que podrá hacer» (`abilityLine`), y el botón «Publicar versión N» o «Nada que
  publicar», apagado con algo que lo impide. Abrirla marca los parámetros obligatorios vacíos (`publishAsked`,
  AU-83).
  Hecho en P3b: abierta con una versión vieja para «Volver a esta» (AU-98): la pide con `version`, enseña el
  documento de esa versión en lugar del borrador y publica con `{ version }`.
- **AU-97** (F14d, hecho) · «Ejecutar» corre la versión publicada: en su fila de la lista, en la cabecera
  del editor, a la vista y como botón principal (D-188; en «⋯» hasta el 2027-01-01), y en el aviso que sale al publicar («Publicada la versión 4 · Ejecutar»). Desde la F17, también un
  bloque de una página (AU-131).
  En la F14d: con «Campos que pide», sale el mismo cuadro que en «Probar» (AU-64, AU-94). La ruta contesta enseguida
  con la ejecución, que sigue en el servidor: la app lleva a «Ejecuciones» (AU-99) y la ve avanzar por avisos
  pequeños (qué paso acabó y con cuántas filas; nunca las filas, que se piden aparte). Una automatización corre una
  ejecución a la vez: otra mientras tanto dice «Ya se está ejecutando». Las de una cuenta corren una detrás de otra,
  por orden de llegada. Sin publicar no hay «Ejecutar»; apagada, dice «Está apagada» con «Encender» (AU-194). Con
  cambios sin publicar, «Ejecutar» lo dice antes: corre la versión publicada, no lo que se ve. Un «Código» corre en
  la caja, como en una prueba (A-08); sin caja, el paso falla y lo dice. Qué deja guardar la política a una
  ejecución iniciada así está en AU-195.
  Lo sostienen `runs.test.ts` (corre la publicada; una a la vez; apagada no corre) y `automations-publish.spec.ts`
  (los tres sitios de «Ejecutar»).
  Hecho en S2: `startRun` (`runs.ts`), por la ruta `POST …/:id/run` y la acción `automations.run`, contesta con la
  ejecución («running», o «queued» detrás de otra de la cuenta) y la sigue en el servidor por `runPublished`; una a
  la vez por automatización (`running` con su id), y las de una cuenta en una fila, por orden de llegada. Sin
  publicar, apagada, eliminada o desde un dispositivo compartido, no empieza y no se guarda nada. Un «Código» corre
  en la caja con `run: { test: false, startedBy: "user" }`; sin caja falla con `code.unavailable` y no escribe nada.
  Los avisos pequeños son el evento `run` del SSE: estado, paso y filas por salida, nunca las filas.
  Hecho en P1, sobre el servidor simulado con la forma de la ruta de S2: «Ejecutar» en «⋯» de la cabecera (en la cabecera desde D-188), en el
  aviso de publicar y, en el teléfono, en un botón de la cabecera (AU-74); con «Campos que pide», el cuadro de «Probar»; con cambios sin publicar, «Corre la versión N, sin
  los cambios sin publicar» (desde la parte C de P2, «Versión publicada: N»); apagada, «Está apagada» con «Encender»; otra en curso, «Ya se está ejecutando». Falta: registrar
  `automations.run` y su ruta (`withRunActions`, `RUN_ROUTES`) con `data-boni-action` en los controles, «Ejecutar» en la fila
  de la lista, llevar a «Ejecuciones» y verla avanzar (P2).
  Hecho en P2: `withRunActions` y `RUN_ROUTES` registrados, con `data-boni-action` en cada control; «Ejecutar» en
  la fila de la lista (abre la automatización y pide sus campos); al ejecutar, la app va a «Ejecuciones» con esa
  ejecución, que avanza por el evento `run` en el escritorio y, en el navegador, preguntando cada 2,5 s solo mientras
  está en marcha y se ve. El bloque de una página es de la F17 (AU-131).
  Hecho en la tarea 186: Esc cierra «Publicar», «Ejecutar» y «Ajustes» también si se pulsa en el instante en que
  aparecen. «Publicar» sale cuando llega su vista del servidor, y la ventana ponía su escucha de Esc en un efecto que
  el navegador puede correr después de la tecla; esa Esc era la de la app y salía del editor. Ahora la escucha entra
  con la ventana (`useLayoutEffect` en el `Modal`), y la prueba manda Esc en ese mismo instante
  (`automations-publish.spec.ts`, «AU-97 AU-98 · Esc pressed the moment «Publicar» shows…»).
- **AU-98** (F14d, hecho) · «Versiones»: la lista, ver una, compararla con otra en dos lienzos y volver a una.
  Las de Boni dicen «De Boni» y se puede volver a la suya, como hoy.
  En la F14d: está en «⋯ → Versiones». La lista dice de cada una su número, cuándo, de quién («Tú»; «De Boni» desde
  la F16, que trae las suyas: la columna y la palabra ya están) y cuál corre. Ver una es su lienzo solo para ver,
  como el de una ejecución (pantalla 8). Comparar dos pone un lienzo al lado del otro con lo de `diffAutomations`
  marcado: añadido, quitado, cambiado. No tiene pantalla dibujada en la maqueta: reutiliza la 8 y la 10. «Volver a
  esta» abre «Publicar» (AU-96) con el documento de esa versión en lugar del borrador: lo que cambia respecto a la
  que corre, lo que falta (las colecciones de hoy pueden no ser las de entonces) y lo que podrá hacer. Publicar ahí
  hace una versión nueva con ese documento; la historia no se reescribe. El borrador no se toca: se queda con lo
  último que el dueño escribió y dice «Con cambios», así que volver atrás por un fallo no le cuesta el trabajo
  que tenía a medias. Decidido el 2026-11-16 (decisión 12 del §10).
  Lo sostienen `publish.test.ts` (volver a la 2 desde la 4 hace la 5 con el documento de la 2 y deja el borrador
  como estaba) y `automations-publish.spec.ts` (la lista, ver, comparar, volver).
  Hecho en S1: la lista sin documentos (`GET …/:id/versions`: número, cuándo, desde qué dispositivo, de quién y la
  huella, la más nueva primero, con cuál corre y el interruptor), una entera (`GET …/:id/versions/:n`) y «Volver a
  esta» como `publish` con `version`: las mismas comprobaciones, una versión nueva con el documento de la vieja, el
  borrador sin tocar; volver a la que ya corre no publica nada, y a una cuya colección ya no está lo niega con el
  problema.
  Hecho en P3b: la pantalla (`AutomationVersions.tsx`, `automations/versions.ts`): «⋯ → Versiones» (solo publicada y
  no en el móvil) pone en el sitio del lienzo la lista, la más nueva primero, con número, cuándo, de quién y «La que
  corre»; la elegida en su lienzo solo para ver; «Comparar con» pone las dos lado a lado, la vieja a la izquierda,
  con cada tarjeta marcada «Añadido», «Quitado» o «Cambiado» (`compared`, sobre `diffAutomations`) y las líneas de
  «Publicar» encima; «Volver a esta» abre «Publicar» (AU-96) con su documento, y publicar ahí deja el borrador como
  estaba y la cabecera en «Con cambios». Solo se pide el documento de las que se ven (200 versiones en la
  prueba de volumen, A-15).
- **AU-99** (F14d, hecho) · La pestaña «Ejecuciones» (pantalla 8): a la izquierda la lista, con «Todas | Fallos |
  Pruebas» (cuándo, cómo acabó, cuánto tardó, qué la inició, qué versión; las pruebas, marcadas); a la derecha el
  lienzo de esa ejecución, solo para ver, con sus filas en cada flecha y, encima, lo que hizo en una línea. Abrir un
  paso enseña lo que entró y lo que salió.
  En la F14d: el registro que el motor ya devuelve (AU-15) se guarda paso a paso mientras corre
  (`automation_runs`, `automation_steps`, las filas aparte de 50 en 50), así que una ejecución en marcha se ve
  avanzar y una interrumpida dice hasta dónde llegó (AU-190). Una ejecución acaba «Hecha», «Falló», «Interrumpida» o
  «No corrió» (AU-114), y puede estar además «Deshecha». La línea de encima sale del registro, con palabras de
  `i18n.ts`: «Creó 1 fila en Tareas», «Propuso modificar 12 filas en Gastos · Ver en la Bandeja», «Falló en «Buscar
  gastos»: …», «No hizo nada». El lienzo es el de la versión que corrió, no el borrador. La lista se pide de 50 en
  50 por el índice y no lee pasos ni filas (A-29); las filas de un paso se piden al abrirlo. Un «Probar» entero se
  guarda como una ejecución marcada como prueba, para «Pruebas»; «Probar paso» no. Una prueba no cuenta en la
  columna «Ejecuciones» ni en el mapa (A-16). En el móvil, la lista y, al tocar una, su detalle.
  Lo sostienen `runs.test.ts` (lo guardado es lo que el motor devolvió; la lista con un año de ejecuciones cada hora
  dentro de su tiempo, A-15) y `automations-publish.spec.ts` (la pestaña, los tres filtros, abrir un paso).
  Hecho en S2: `automation_runs`, `automation_steps` y sus filas de 50 en 50 (`automationRuns.ts` del almacén), que
  `record.ts` escribe al acabar cada paso; `GET …/:id/runs` (de 50 en 50 por el índice, `filter` «all», «failed» o
  «tests», y `before`), `GET …/:id/runs/:run` (la ejecución, sus pasos, el documento de la versión que corrió y su
  línea) y `GET …/:id/runs/:run/rows`. La línea sale del registro (`lineOf`: lo guardado por colección y acción, lo
  propuesto, lo que guardaría, dónde falló o que no hizo nada); sus palabras son de la pantalla. Un «Probar» entero
  se guarda como ejecución de prueba. Con un año de ejecuciones cada hora, la lista y una ejecución contestan dentro
  de su tiempo.
  Hecho en S4: «Ejecuciones» y «Última ejecución» de la lista de automatizaciones salen de una tabla que el almacén
  lleva con dos disparadores de SQL al guardar y borrar cada ejecución (`automation_run_counts`, migración 30), sin
  contar filas; con 200 automatizaciones, una con un año de ejecuciones cada hora, la lista va dentro de su tiempo.
  Las pruebas y las horas que no corrieron no cuentan.
  Hecho en P2: la pestaña (`AutomationRuns.tsx`): la lista de 50 en 50 con «Ver más» y «Todas | Fallos | Pruebas»,
  cada una con cuándo, cómo acabó, cuánto tardó (también si falló o se interrumpió), qué la inició y qué versión
  («Bien» y no «Hecha», la palabra de los pasos del lienzo, para que un paso y una ejecución que acabaron se digan
  igual); a la derecha la barra con su línea y
  el lienzo de la versión que corrió, solo para ver, con sus filas en las flechas; un paso abierto pide sus filas
  entonces. En el teléfono, la lista y, al tocar una, su detalle con «Todas las ejecuciones». Con 8.760 ejecuciones,
  la lista pide una página y no lee pasos. «Ver en la Bandeja» tras «Propuso…» llegó en P3b
  (AU-193).
- **AU-100** (F14d, hecho) · En una ejecución: «Deshacer lo que hizo», «Reintentar» y «Abrir en el editor con
  estos datos», que fija la salida del disparador para probar con ella.
  En la F14d: «Deshacer lo que hizo» es AU-18, y solo está si escribió algo. «Reintentar» inicia otra ejecución, de
  la mano del dueño, con los datos del disparador de aquella (sus campos, o la hora que le tocaba) y la versión
  publicada de hoy; si no es la de entonces, lo dice («Correrá la versión 5, no la 4»). Empieza desde el principio:
  si aquella guardó algo antes de fallar, el cuadro lo dice y ofrece «Deshacer y reintentar» además de
  «Reintentar», para no escribirlo dos veces. «Abrir en el editor con estos datos» fija en el borrador la salida que
  dio el disparador (AU-93) y abre el editor. Una prueba solo tiene este último.
  «Reintentar» pulsado otra vez porque no llegó la respuesta es la misma ejecución, no otra, como «Ejecutar» (tarea 263).
  Lo sostienen `runs.test.ts` (reintentar usa los mismos datos y la versión publicada; «Deshacer y reintentar» no
  deja nada dos veces) y `automations-publish.spec.ts` (los tres botones).
  Hecho en S2: `retryRun` (`POST …/:id/runs/:run/retry`, y `automations.run` con `retry`) inicia otra ejecución de
  la mano del dueño con el disparador y los campos de aquella y la versión publicada de hoy, y contesta `version` y
  `was`; con `undo`, la deshace antes, todo o nada. Una prueba no se reintenta. `pinFromRun`
  (`POST …/:id/runs/:run/pin`) fija en el borrador la salida que dio el disparador en esa ejecución. Falta: los tres
  botones y el cuadro (P1).
  Hecho en P2: los tres botones en la barra de una ejecución. «Reintentar» corre enseguida si es la misma versión y
  no guardó nada; si no, un cuadro dice la versión («Correrá la versión 2, no la 1.») y lo que guardó, con «Deshacer
  y reintentar» primero cuando se puede deshacer. «Abrir en el editor con estos datos» fija la salida del disparador
  y abre el editor en él. Una prueba solo tiene este último; en el teléfono no está (AU-74).
  Hecho (tarea 229): «Reintentar» en una ejecución que empezó con «Llega un correo» vuelve a leer ese correo, con su
  fila hecha por el código y su etiqueta de fuera; antes se rechazaba siempre. Si el correo ya no está, lo dice
  (`apps/server/src/mail.test.ts`, «AU-100 · «Reintentar» on a mail's run…»).
- **AU-101** (F14d, hecho) · El «Registro» del editor, desplegado, enseña la última prueba como un árbol: una
  línea por paso y, dentro de un paso de IA, sus lecturas y escrituras.
  En la F14d: es un solo componente para el «Registro» del editor y para una ejecución de «Ejecuciones», sobre el
  mismo registro: una línea por paso en el orden en que corrió, con su estado, las filas que entraron y salieron y
  lo que tardó. Dentro de un «Código», sus lecturas (`$col`), su «Consola» y lo que guardó, propuso o guardaría
  (AU-181); dentro de un paso de IA, desde la F15. Tocar una línea abre ese paso. Todo se pinta como texto.
  Lo sostiene `automations-publish.spec.ts`: el árbol de una prueba y el de una ejecución son el mismo.
  Hecho en P2: «Ver cada paso» (`LogTree` en `AutomationTest.tsx`) en el «Registro» y en la barra de una ejecución:
  una línea por paso en el orden en que corrió, con su estado, «128 → 3» y su tiempo, y debajo sus lecturas, su
  «Consola» y lo que guardó, propuso o guardaría, como texto; tocar una línea abre su paso. Dentro de un paso de IA
  es de la F15.
  Hecho en la tarea 150: la prueba de un paso da sus lecturas (`StepTestView.reads`: la colección y cuántas filas,
  nunca las filas), así que el árbol del «Registro» del editor dice «Leyó 128 filas de Libros» como el de una
  ejecución; y un «Código» que escribió en su «Consola» la enseña entera dentro de su línea (las mismas líneas que
  la vista del paso, con «línea 3 · fila 2» y «y 340 líneas más»), como texto. Lo prueban `box.test.ts` (las
  lecturas de la prueba son las que guardó la ejecución), `runs.test.ts` y `automations-code.spec.ts` (AU-101).
- **AU-102** (F14d, hecho) · Una ejecución que falla en segundo plano avisa una vez, con el paso y el motivo en
  palabras, y el aviso lleva a ella.
  En la F14d: «en segundo plano» es la que empezó sola (AU-195); una que inició su mano falla en su pantalla, sin
  aviso. El aviso («Tarea de la mañana falló en «Crear una fila»: falta «Título»») lo escribe el código con el
  nombre de la automatización, el del paso y el motivo de las listas cerradas (`STEP_FAILURES`, `words.ts`): nunca
  el mensaje que lanzó un código ni el valor de una fila, que pueden venir de fuera. Avisa una vez por racha: tras
  un fallo, los siguientes de esa automatización no avisan hasta que una acaba bien o se publica otra versión, así
  que «Cada hora» no avisa veinticuatro veces; todas están en «Ejecuciones». Una interrumpida (AU-190) y una que no
  corrió a su hora (AU-114) cuentan como un fallo de la racha: avisan si la abren y callan si ya estaba abierta. Va
  a la app y al móvil, y es lo único de una ejecución que llega al móvil (decisión 12 del §10,
  2026-11-16), con el del correo que espera a que conteste (AU-253, tarea 242): lo que guardó sola se ve en la app (AU-167). El motivo no dice más de lo que ya decía al
  código: el aviso y el registro guardado de una escritura fuera del filtro de su conexión (`code.write.outside`)
  son los mismos exista o no esa fila (AU-177).
  Lo sostienen `scheduler.test.ts` (tres fallos seguidos, un aviso; tras una que acaba bien, el siguiente fallo
  avisa; un código que lanza un texto con HTML no lo deja en el aviso) y `runs.test.ts` (el registro y el aviso de
  `code.write.outside`, iguales con la fila y sin ella).
  Desde la tarea 208 (A-53, 2026-12-23): una con hora que avisó de su fallo avisa también, una vez, cuando vuelve a
  acabar bien a su hora; si la arregla su mano, no, porque lo ve en su pantalla. Un fallo que explica algo ya avisado
  (el buzón que no deja entrar, una clave de modelos, el presupuesto gastado) se guarda en «Ejecuciones» y no avisa.
  Hecho en S4: `notices.ts` escribe el aviso al acabar la ejecución y lo guarda con ella (`notice`, migración 30),
  así que su línea lo dice aunque la app mire tarde; la racha la marca la ejecución anterior de la automatización
  que acabó bien o falló sola (`streakMark` del almacén). El motivo es una frase sin parámetros por código de las
  listas cerradas (`NOTICE_REASONS`: «el código falló»), más corta que el ejemplo de arriba para que nada de una
  fila pase al aviso. Un fallo va por `AgentHost.notify` con la ejecución que lo dio (`about`): a la app (el
  evento `notify`, que la app de escritorio enseña como aviso del sistema) y al móvil (`pushNotice`).
  Un reintento no avisa (`retryOf`).
  Hecho en P3b: tocar el aviso abre la ejecución en «Ejecuciones». En la app de escritorio, el aviso del sistema
  del evento `notify` lleva su `about` y abre `run:<automatización>:<ejecución>` (`notices.cjs`, `main.cjs`,
  `notices.test.cjs`); en la app, esa pantalla abre la automatización con esa ejecución elegida, y una que no está
  no abre nada (`automations-publish.spec.ts`, AU-102). Lo que guardó sola no salta (decisión 17 del §10).
  Hecho en la tarea 148: en el móvil también. El aviso que va cifrado al teléfono lleva su `about` (`Push.notice`),
  la app lo lee y tocarlo abre `run:<automatización>:<ejecución>`, esté cerrada o abierta en otra pantalla, y Atrás
  vuelve a donde estaba. El de un servidor de antes, sin `about`, abre Boni. La prueba: `scheduler.test.ts` («AU-102 ·
  a run that started alone and failed notifies once…»), `NoticesTest.kt` y `LauncherTest.kt` de la app de Android,
  `e2e-boni/android.spec.ts` y `e2e-boni/automations-ai.spec.ts` («AU-102 · AU-247 · it opens its run…»).
- **AU-103** (F14d, hecho) · Se guardan enteras las últimas 100 ejecuciones o 30 días de cada automatización; de
  las anteriores, solo el resumen (A-29).
  En la F14d: la «o» de la regla se lee como lo que antes acabe, para que lo guardado entero tenga tope por
  automatización: una ejecución está entera mientras es de las últimas 100 de su automatización y tiene menos de 30
  días. De las demás queda su fila (cuándo, cómo acabó, cuánto tardó, qué la inició,
  qué versión, lo que hizo en una línea) y se van sus pasos y sus filas. Su «Deshacer lo que hizo» sigue valiendo
  (AU-18). De las pruebas se guardan las últimas 20, y las anteriores se borran del todo: una prueba no hizo nada.
  Se recorta al acabar cada ejecución y al arrancar el servidor. «Última ejecución» y «Ejecuciones» de la lista
  (AU-61) se cuentan por el índice.
  Lo sostiene `runs.test.ts`: un año de ejecuciones cada hora de una automatización deja 100 enteras, y la lista,
  las cuentas y el recorte van dentro de su tiempo (A-15, `@boni/pace`).
  Hecho en S4: `keep.ts` y `pruneAutomationRuns` del almacén (migración 30). Se recorta esa automatización al acabar
  cada ejecución y cada prueba, en una escritura de 200 ejecuciones como mucho, y todas al abrir el almacén de una
  cuenta, en escrituras así con el servidor libre entre ellas (tarea 137). De una recortada queda su fila con
  `pruned`, su línea y su aviso. Una cuya propuesta espera en la Bandeja sigue entera hasta que se contesta,
  porque aceptarla lee lo que pidió. Con un año de ejecuciones cada hora: una escritura de 200, menos de 60 ms; el
  resto al arrancar, menos de 3 s.
  Hecho en P2, solo la pantalla: una ejecución de la que solo queda el resumen enseña su barra y «De esta ejecución
  solo queda el resumen…» en vez del lienzo.
- **AU-190** (F14d, hecho) · Una ejecución que el servidor dejó a medias al apagarse no se repite sola. Al
  arrancar, toda ejecución que seguía en marcha se cierra como «Interrumpida», diciendo en qué paso estaba. Lo que
  guardaron los pasos que acabaron se queda, y se deshace desde ella (AU-18); un paso nunca queda a medias, porque
  su cambio es una transacción (AU-174). Su hora cuenta como corrida (AU-114). Avisa como un fallo si empezó sola
  (AU-102), y «Reintentar» es de la mano del dueño (AU-100). Repetirla sola escribiría dos veces lo de los pasos que
  ya habían guardado. Decidido el 2026-11-16 (decisión 12 del §10). La excepción es «Leer correo», que no guarda nada
  hasta que acaba (tarea 253): su correo se vuelve a leer solo (AU-253), y la que seguía con la respuesta del dueño
  vuelve a esperar con ella, sin preguntarla otra vez, hasta tres cortes.
  Lo sostiene `runs.test.ts`: un servidor que arranca con una ejecución en marcha la cierra, no la repite y deja lo
  que guardó.
  Hecho en S2: `interruptRuns` (`runs.ts`) al abrir por primera vez el almacén de una cuenta (`agent.ts`), y
  `main.ts` abre al arrancar el de cada cuenta: toda ejecución «queued» o «running» queda «interrupted», con el paso
  en que estaba y su hora de fin; no se repite, y lo que guardaron sus pasos se queda y se deshace desde ella.
  Hecho en S3: su hora cuenta como corrida, porque la ejecución interrumpida guarda la hora que le tocaba y el
  programador no empieza otra con la misma (`scheduler.test.ts`).
  Hecho en S4: si empezó sola, avisa como un fallo de su racha al cerrarse, con el paso en que estaba
  (`scheduler.test.ts`).
  Hecho en P2: en la lista y en su barra, «Interrumpida en «Si»», con lo que guardó, «Deshacer lo que hizo» y
  «Reintentar» de la mano del dueño.
  Hecho en P3b: en la app de escritorio sobre el servidor real, un servidor que se para con una ejecución en
  «Buscar filas» y vuelve a arrancar la enseña «Interrumpida en «Buscar filas en Tareas»», con «Reintentar», y no la
  corre otra vez (`e2e-boni-desktop/automations-publish.spec.ts`, AU-190). La parada se deja en el almacén como la
  deja un servidor que se apaga, porque ningún paso dura lo bastante para pararlo a mano; `runs.test.ts` para la
  caja de verdad a medias.
- **AU-191** (F14d, hecho) · Una automatización eliminada se recupera. «Eliminar» (AU-62) la apaga y la quita
  de la lista, y guarda su borrador, sus versiones y sus ejecuciones. Además del «Deshacer» de su aviso, que se va,
  la lista tiene «Eliminadas» (en su «⋯»): cada una con «Restaurar», como en la «Papelera», que la devuelve apagada, con todo lo suyo. Una
  eliminada no corre nunca, la inicie quien la inicie, ni entra en el mapa. Borrarla del todo no está en la F14d.
  Está también en la «Papelera», con cuándo se eliminó (D-145; `deleted_at`, sin fecha en las eliminadas antes).
  Extiende `setAutomationDeleted` y la ruta `restore`, que ya existen.
  Lo sostienen `publish.test.ts` (eliminada no corre a su hora ni a mano; recuperada vuelve apagada, con sus
  versiones y sus ejecuciones) y `automations-publish.spec.ts` («Eliminadas» y «Restaurar»).
  Hecho en S1: eliminarla la apaga (`enabled = 0`) y recuperarla no la enciende; `runPublished` no la encuentra;
  `deletedAutomations` del almacén da la lista, y «Restaurar» es la ruta `restore` que ya había.
  Hecho en P3b: «Eliminadas» en la app (`AutomationDeleted.tsx`): el «⋯» de la lista, junto a su título (no en el
  móvil), abre las eliminadas, leídas de la misma colección que la lista (`GET …/t_sys_flujos/rows?deleted=1`,
  `deletedAutomationRows`, sin leer ningún borrador), cada una con «Restaurar» (la ruta `restore`), que la devuelve a
  la lista «Apagada»; desde un dispositivo compartido lo niega.
  Hecho en la tarea 149: una eliminada no corre a su hora aunque su interruptor siga encendido, y recuperada vuelve
  a correr solo cuando se enciende (`scheduler.test.ts`); el mapa no la pinta, ni su nodo ni sus flechas, y
  recuperada vuelve a pintarla (`publish.test.ts`).
- **AU-192** (F14d, hecho) · Cambiar el nombre de una colección no rompe lo publicado. Un «Colección» y una
  conexión guardan la clave de la colección; un «Código» la cita por su nombre (`$col('Gastos')`). Cada versión
  guarda, al publicarse, el nombre con que su código cita cada colección conectada y la clave que era. Al
  ejecutar, el nombre se resuelve primero por ahí, así que la versión publicada sigue leyendo y guardando en la
  misma colección aunque ahora se llame de otra manera. Esto nunca ensancha: la clave tiene que seguir siendo una
  conexión de ese paso, y una colección archivada o eliminada hace fallar el paso diciendo cuál. En el borrador, la
  cita con el nombre viejo es un problema de la validación («`$col('Gastos')`: ahora se llama «Compras»») con un
  botón que la reescribe: el código del dueño lo cambia su mano, no Boni por su cuenta.
  Lo sostienen `versions.test.ts` (lo que una versión guarda de sus nombres) y `runs.test.ts` (tras el cambio de
  nombre, la publicada guarda en la misma colección; sin la conexión, no).
  Hecho en E2: `keptNames` (por paso, el nombre y la clave de cada colección conectada que su código cita),
  `namedFor` (resuelve un nombre por lo guardado mientras la clave siga conectada a ese paso, y si no, por el de
  hoy), `code.collectionRenamed` en la validación con el nombre de hoy (`keptKey` en `CodeContext`) y
  `renameCollectionInCode`, que reescribe solo `$col('…')`.
  Hecho en S1: cada versión guarda sus `keptNames` al publicarse (la columna `names`), y publicar y «Publicar» le
  pasan a la validación el `keptKey` de la versión que corre. Falta: que el servidor le pase `namedFor` al motor por
  paso (hoy `collectionNamed` es uno para toda la ejecución) y `runs.test.ts` (S2), y el botón (P3).
  Hecho en S2: una ejecución de verdad resuelve cada nombre con `namedFor` por paso, de los `names` de la versión
  publicada (`collectionNamed(name, step)`): tras el cambio de nombre guarda en la misma colección; sin esa conexión
  en el paso, falla; con la colección archivada, falla diciendo cuál.
  Hecho en P3b: el botón. El editor lee los `names` de la versión que corre (`GET …/versions/:n`) y se los pasa a la
  validación del «Código» (`keptKey`): la cita vieja se subraya y un aviso dice «Lecturas» es el nombre de antes: la
  colección ahora se llama «Libros», con «Cambiar a «Libros»», que la reescribe con `renameCollectionInCode`.
- **AU-194** (F14d, hecho) · El interruptor dice si corre. Publicar por primera vez la enciende, y la pantalla
  lo dice antes (AU-96); publicar otra versión deja el interruptor como estaba. Apagada, no empieza ninguna
  ejecución de verdad: ni a su hora ni con «Ejecutar». «Probar» va siempre. Encenderla no corre lo que no corrió
  mientras estaba apagada (AU-114). La lista dice «Encendida», «Apagada» o «Sin publicar» (AU-61). Que la primera
  publicación la encienda se decidió el 2026-11-16 (decisión 12 del §10).
  Lo sostienen `publish.test.ts` (la primera publicación enciende, la segunda no cambia el interruptor; apagada no
  corre) y `automations-publish.spec.ts` (el interruptor y la columna «Estado»).
  Hecho en S1: `publishAutomation` enciende en la misma transacción solo si no había ninguna publicada,
  `setEnabled` (solo desde un dispositivo personal y solo con una publicada) no corre nada, y `runPublished` apagada
  contesta `off`.
  Hecho en P1: la ruta del interruptor (`PUT …/:id/enabled`, acción `automations.enable`, tailnet) con su control en
  la cabecera, «Encendida» o «Apagada», que solo sale publicada (en el teléfono, desde P2: AU-74), y la columna «Estado» de la
  lista con las tres palabras (`automationsCollection.ts`).
  Apagada con una ejecución a medias (tarea 281): lo que le quede por guardar pregunta, y lo mismo si su mano pasó esa
  celda de «Sí» a otra cosa, o marcó «Solo conocidos», mientras corría. El «Sí» se lee otra vez antes de cada escritura (`stillYes`, `policy.ts`)
  y solo baja, como tras una espera (AU-125). La prueba: `mail.test.ts` («AU-250 · a «Sí» he takes back…»).
- **AU-181** (F14c, hecho) · Probar nunca guarda lo que pide un código. «Probar» y «Probar paso» lo hacen
  pasar por todo lo de una ejecución (el análisis, la conexión y sus límites, la política, como prueba: AU-168) y no
  aplican nada; SALIDA enseña «Haría esto», como en un paso «Colección» (AU-72): una fila por fila que cambiaría, con
  el antes y el después, y si preguntaría (AU-189). Lo que el código devuelve sigue siendo su salida.
  En la F14c: «Haría esto» es una franja plegable como «Consola», encima de ella, con cuántas peticiones y en qué
  colecciones («Modificaría 12 filas en Gastos»). Una petición que haría fallar la ejecución hace fallar la prueba
  igual, con el mismo motivo. El registro de una ejecución de verdad (AU-99, AU-101) lista lo que el paso guardó, o
  lo que propuso, como el de un «Colección».
  Hecho en W2: en una prueba las peticiones pasan por el análisis, la conexión, sus límites y la política como prueba,
  no se guarda nada, y lo que haría cada una sale con el antes, el después y si preguntaría (`asks`); el paso de una
  ejecución de verdad lista lo mismo de lo que guardó o propuso.
  Hecho en P3: el servidor guarda con la prueba del paso lo que haría (`codeWould`: cuántas por colección y acción,
  y las 100 primeras filas con su antes y su después), y SALIDA lo enseña en «Haría esto», plegable, encima de
  «Consola», con «Al ejecutarse, preguntaría antes de guardar» cuando preguntaría y «y N filas más». Probado con
  3.000 filas en el servidor y en la app de escritorio. Hecho en la F14d: una ejecución publicada guarda en el registro
  del paso cuántas filas guardó o propuso (`WritesCount`, `record.ts`), como la de un «Colección»; cuáles son lo dice
  el registro de operaciones, con el id de la ejecución (AU-18).
- **AU-182** (F14d, hecho) · Lo que se acepta sin haberlo escrito el dueño dice lo que puede cambiar. «Lo que podrá
  hacer» de «Publicar» (AU-96) nombra cada colección que puede cambiar cada «Código», con la acción, según el análisis
  y sus conexiones, y si eliminará sin preguntar (AU-189); y lo mismo, antes de aceptarla, una automatización que
  propone el asistente (AU-140, F16), «Pedir a Boni» o «Escribir con IA» (AU-141, AU-39: F19) o un paquete (AU-145,
  F19). Un «Código» que guarda no corre nunca solo antes de eso: solo corre de verdad una versión publicada (AU-95), y
  «Publicar» llega con esto en la misma fase (F14d). Hasta entonces sus peticiones solo se prueban (AU-181).
  En la F14d: es `abilities` (AU-96). De cada «Código» nombra las colecciones que su análisis vio cambiar
  (`readCode`, AU-183) y su conexión permite, con la acción y con cómo: «la guarda», «la pregunta» o, al eliminar con
  «Sí», «sin preguntar». No hay otra lista: sale de `stepChanges` y de `permissions`, lo mismo que cumple el motor al
  ejecutar, así que la pantalla no puede decir menos de lo que el paso puede hacer. Las aceptaciones de la F16 y la
  F19 llaman a la misma función.
  Desde la decisión 11 (§10): una línea por colección y acción, de cada paso que escribe, sea «Código» o
  «Colección», y nada más largo que una línea. De cada escritura dice cómo («las guarda», «pregunta» o, al
  eliminar con «Sí», «sin preguntar») y, si lleva «Sí» y puede recibir algo de fuera, lo dice con las mismas
  palabras para crear, modificar y eliminar: «con datos de fuera». Son dos marcas distintas: «sin preguntar»
  sigue siendo solo de eliminar (AU-189: crear y modificar con «Sí» no la llevan) y «con datos de fuera» es de las
  tres. Un ejemplo de cómo se lee:
  Hecho en E2: `abilities` con una línea por colección y acción, `how` («saves», «asks», «noAsk» solo al eliminar
  con «Sí») y `outside` («con datos de fuera») solo en una escritura con «Sí» cuyo camino de filas o de control, o
  lo que cita, lee una colección que el servidor dice que guarda algo de fuera (`AbilitiesContext.outside`); el
  permiso se lee con `stepChanges`, que pasa por `permissionOf`. Probado contra el motor: con cada celda de cada
  acción de un «Código», y con cada «Permiso» de cada acción de un «Colección», lo que guarda nunca se nombra como
  «pregunta».
  Hecho en S1: `holdsOutside` del almacén (una consulta por colección, `EXISTS` sobre las etiquetas de sus filas por
  el índice `entities_type`, sin leer ninguna entera; no hay índice por integridad) y `outsideOf`, que la pregunta una
  vez por colección leída al abrir «Publicar», medida con 3.000 filas; con ella, una escritura con «Sí» a la que llegan
  sus filas dice «con datos de fuera». `runs.test.ts` llegó en S2.
  Hecho en P1: «Lo que podrá hacer» en la pantalla 10, una línea por colección y acción con su nombre, como la
  tabla de abajo (`abilityLine`; `publishing.test.ts` y `automations-publish.spec.ts`).

  | Lo que podrá hacer |
  |---|
  | Lee Notas |
  | Crea filas en Tareas · las guarda · con datos de fuera |
  | Elimina filas en Gastos · sin preguntar · con datos de fuera |
  | Modifica filas en Notas · pregunta |

  «Puede recibir algo de fuera» lo calcula `abilities` del grafo, sin ejecutar nada. Mira el camino del paso: de
  dónde le llegan filas y de qué depende que corra (P15). Vale si en él hay un disparador o un paso que el
  catálogo marca como fuente de fuera (ninguno en esta fase; «Al subir un archivo» y el correo en la F18, lo que
  sale fuera en la F20), o si se lee una colección que hoy guarda algún valor de fuera (AU-170), que es lo que hay
  en esta fase: eso lo dice el servidor al abrir «Publicar», con una consulta por colección leída, medida con 3.000
  filas (A-15), y la función sigue siendo pura. Lo que no puede saber: una colección que hoy no guarda nada de
  fuera puede guardarlo mañana, y lo publicado no vuelve a pasar por «Publicar». Por eso la ejecución también lo
  dice: la línea de una ejecución que guardó algo de fuera sin preguntar acaba en «con datos de fuera» (AU-99).
  Lo sostienen `versions.test.ts` (por cada ejemplo del catálogo que guarda, todo cambio que el motor aceptaría
  está nombrado en `abilities`, y uno que la conexión no permite no está; «con datos de fuera», caso por caso),
  Desde la decisión 13 (§10), un «Crear una fila» o un «Modificar filas» que añade su mano nace con «Sí», así que su
  línea dice «las guarda» sin que él haya tocado la celda: «Publicar» es donde lo ve, una vez, antes de que corra.
  `publish.test.ts` (la consulta de las colecciones que guardan algo de fuera, en su tiempo), `runs.test.ts` (la
  línea de la ejecución) y `automations-publish.spec.ts` (la pantalla).
- **AU-188** (F14d, hecho) · Un «Sí» solo lo pone la mano del dueño. Lo que llega sin haberlo escrito él (una
  automatización que propone el asistente, AU-140, o `automations_propose` del MCP, AU-144; «Pedir a Boni» y «Escribir
  con IA», AU-141, AU-39; un paquete o una plantilla, AU-145, AU-146) llega con cada «Sí» de guardar bajado a
  «Preguntar»: en crear, modificar y eliminar, en las conexiones y en «Eliminar filas» (AU-187), una sola regla para
  los tres. Su aceptación dice lo que podrá cambiar (AU-182). El botón que arregla un permiso que falta pone
  «Preguntar» (AU-176). Para que un paso guarde sin preguntar, el dueño pone el «Sí» en su celda y publica.
  En la F14d: lo baja una sola función (`lowerYes`, `writes.ts`) por la que pasa todo lo que llega así antes de ser
  borrador. Un «Sí» que el borrador ya tenía de su mano se queda solo si su paso llega igual. Baja el nuevo, el
  cambiado de colección o de acción y, **decidido** (decisión 13 del §10), el de un paso que la llegada cambió (su
  código, sus parámetros, su conexión o de dónde le llegan filas): un «Sí» que el dueño dio a un código no vale para
  otro código. El servidor lee el «Sí» de la versión publicada que tiene guardada, nunca de la caja, de un navegador
  ni de un modelo.
  Desde la decisión 11 (§10) esta regla lleva más peso: el «Sí» es lo único que separa lo que viene de fuera de
  guardarse sin preguntar. Cada manera en que una celda puede llegar a decir «Sí», y la prueba que la sostiene:

  | Cómo llega | Qué pasa con el «Sí» | Prueba |
  |---|---|---|
  | Su mano en la celda de una conexión o en «Permiso», en el editor (`keepDraft`) | Se queda | `publish.test.ts` («AU-188 · the ways a «Sí» stays…») |
  | Su mano añade un paso «Colección»: «Crear una fila» y «Modificar filas» nacen con «Sí» (AU-187, decisión 13) | Se queda. Es el único «Sí» que no es un toque suyo en la celda, y así se decidió | `consent.test.ts` («AU-187 · the value each action is born with…») |
  | «Duplicar» (`duplicateAutomation`) | Copia los suyos sin un toque nuevo; la copia nace sin publicar. Se quedan (decisión 13) | `publish.test.ts` («AU-188 · the ways a «Sí» stays…») |
  | «Volver a esta» (AU-98) | Vuelve un documento que él publicó: se quedan sin un toque nuevo, y «Publicar» los enseña antes. Se quedan (decisión 13) | la misma |
  | Recuperar una eliminada (AU-191), con «Restaurar» o con el «Deshacer» de su aviso | Devuelve lo que ya tuvo, sin un «Sí» más, y apagada. Se quedan (decisión 13) | la misma |
  | «Deshacer» (el del almacén, el de un turno, el de una ejecución) | No toca un borrador ni una versión, que no son operaciones del registro (AU-95): ni devuelve un «Sí» que él quitó ni quita uno que puso | `publish.test.ts` («AU-188 · no Undo gives a «Sí» back…») |
  | El asistente propone o cambia una (`automations.create`, `automations.edit`, A-35; F16) | Baja | `consent.test.ts` («AU-188 · `lowerYes` lowers every «Sí»…») y `publish.test.ts` («AU-188 · every function of the service that writes a draft…»); su caso propio entra con la F16 |
  | `automations_propose` del MCP (AU-144; F16) | Baja | las mismas; su caso, con la F16 |
  | «Pedir a Boni», «Escribir con IA» (F19) | Baja, y también el del paso que reescriben | las mismas, `consent.test.ts` («AU-188 · a «Sí» of a step whose code…») y `asking.test.ts` del servidor («AU-141 · AU-188 · AU-243 · no «Sí»…») y de la app («AU-39 · AU-188 · …») |
  | Una plantilla (AU-146; F19) | Baja: la hace la app con `templateDoc`, que pasa por `lowerYes` | `templates.test.ts` («AU-146 · D-14 · none names a collection, and AU-188…») |
  | Un paquete, importar (AU-145; F19), también lo que trae como plantilla | Baja | `packages.test.ts` del servidor («AU-145 · D-91 · installing a package publishes nothing…») |
  | Un flujo de antes convertido (F16) | Baja | las mismas; su caso, con la F16 |
  | El cuerpo de una petición, la respuesta de la caja, un borrador, un modelo | No cuenta: el servidor lee lo publicado | `publish.test.ts` («AU-188 · the «Sí» a run obeys…») |
  | Cambiar el nombre de una colección, o crear otra con el nombre de una eliminada (AU-192) | El «Sí» es de la colección por su clave: sigue a la misma y nunca pasa a otra | `runs.test.ts` («AU-188 AU-192 · a «Sí» belongs to its collection by key…») |

  **Decidido** (decisión 13 del §10, 2026-11-16): «Duplicar», «Volver a esta» y recuperar una eliminada
  dejan un «Sí» sin un toque nuevo en la celda, y se quedan: los tres devuelven un documento cuyo «Sí» puso él;
  «Duplicar» y «Volver a esta» pasan por «Publicar», que lo enseña (AU-182), y la recuperada vuelve apagada.

  **Decidido** (decisión 13 del §10): poner un «Sí» y publicar piden un dispositivo personal, como
  aceptar una propuesta (P21); desde uno compartido el editor deja ver y probar. Lo sostiene `publish.test.ts` («AU-188 · setting a «Sí»
  and publishing are refused…»).
  En la F14d todavía no llega nada sin haberlo escrito él (el asistente es de la F16; los paquetes, de la F19), así
  que la fase deja la función hecha y cerrado el camino: toda función del servidor que escribe un borrador está en
  una lista, como de su mano (el editor, «Duplicar») o como venida de fuera de ella, y las segundas pasan por
  `lowerYes`. Una función nueva que escriba un borrador y no esté en la lista hace fallar la prueba.
  Hecho en S1: el servidor lee el «Sí» de una ejecución de verdad de la versión publicada (`runDeps` con su
  ejecución), y «Probar», que no guarda, del borrador; `DRAFT_WRITERS` en `service.ts` y la prueba que la sostiene
  contra cada función del servidor que escribe un borrador; publicar y el interruptor se niegan desde un dispositivo
  compartido, en el servicio y en `http.ts`, que deja «Probar» y no deja guardar un borrador. Una prueba por fila de
  la tabla de arriba que es de esta fase. Los casos del asistente, del MCP y de los paquetes son de la F16 y la F19; el
  de `runs.test.ts` llegó en S2.
  Hecho en E1: `lowerYes`, con lo que baja y lo que deja, y el valor con el que nace cada acción (AU-187). Después
  de E1: `lowerYes` escribe «Preguntar» también donde faltaba el «Permiso», y cambiar la acción de un paso en el
  editor no lleva el «Sí» de la anterior (un «Sí» para crear no es uno para eliminar): nace con el de la nueva. La
  lista de quien escribe un borrador, cada caso de la tabla sobre el servidor y el dispositivo personal
  (`publish.test.ts`) llegaron en S1.
  Hecho en P1: desde un dispositivo compartido, «Publicar», el interruptor y «Ejecutar» dicen que eso se hace desde un
  dispositivo personal (la respuesta `personal-device-only` del servidor, con sus palabras) y no cambian nada
  (`automations-publish.spec.ts`).
  Lo sostienen `consent.test.ts` (`packages/automations`; `lowerYes`: baja crear, modificar y eliminar, en las
  conexiones y en «Permiso»; el que ya era suyo se queda si su paso llega igual; uno cambiado de colección o de
  acción, o de un paso cambiado, baja) y `publish.test.ts` del servidor (la lista de quien escribe un borrador; un
  caso por cada manera que ya existe en la F14d: el editor, «Duplicar», «Volver a esta», recuperar y «Deshacer»;
  las que llegan con la F16 y la F19 traen entonces el suyo, y hasta entonces las sostiene que ninguna función
  escribe un borrador sin estar en la lista; un «Sí» que dice la respuesta de la caja o el cuerpo de una petición
  no cuenta).
- **AU-189** (F14c, hecho) · Eliminar sin preguntar se ve a simple vista, aparte de lo que pregunta, con dos
  palabras, «sin preguntar»: en la ficha de la conexión («Lee y elimina · sin preguntar», AU-178), en la marca de la
  tarjeta («Elimina en Gastos · sin preguntar», AU-180), en «Haría esto» («Eliminaría 3 filas en Gastos · sin
  preguntar», AU-181) y en «Lo que podrá hacer» (AU-182, F14d). Crear y modificar con «Sí» no llevan nada: lo que se
  marca es lo que va a la papelera sin pasar por el dueño. Las palabras salen de `i18n.ts`, sin explicaciones dentro de la
  app.
  En la F14c: la ficha, la marca y «Haría esto» salen de `permissions` y `stepChanges`, que dicen el modo de cada
  acción; un «Colección» con «Sí» en «Eliminar filas» (AU-187) se marca igual desde la F14d.
  Hecho en W1: `permissions` dice si eliminar es «Preguntar» o «Sí».
  Hecho en P3: «sin preguntar» en la ficha y en la marca de la tarjeta, que dicen lo que la celda permite (la decisión
  11); «Haría esto» dice lo que haría el motor: «sin preguntar» cuando ni la celda ni la política preguntarían, y si
  no, «Al ejecutarse, preguntaría antes de guardar». «Lo que podrá hacer» lo dice desde P1 de la F14d (AU-182).

### 5.9 Cómo empieza: los disparadores

| Disparador | Cuándo | Qué da | Fase |
|---|---|---|---|
| «Disparado por el usuario» | «Ejecutar» (F14d), un bloque de una página (F17), otra automatización o el asistente (F18) | Los «Campos que pide» | F14a (formato y motor); el lienzo, F14b |
| «Programada» | Reglas legibles: «Cada día a las 08:00», «Cada lunes a las 09:00», «Cada hora» | La fecha | F14d |
| «Llega un correo» | Cada correo nuevo que guarda «Traer correo», una vez por correo | El correo, como una fila, marcado como de fuera | F16 (AU-220) |
| Los de las automatizaciones de Boni: «Llega correo al buzón», «Cuando tus decisiones lo piden», «El gasto llega al aviso» | Como hoy, y solo en la suya | Lo de hoy | F16 (AU-220) |
| «Mensaje de chat» | Alguien escribe en el chat de una página | El mensaje y los valores de la página | F16 (AU-137) |
| «Cuando cambia una colección» | Se crea, se modifica (qué campos) o se elimina una fila; «Solo estas filas» | La fila, con su antes y su después | F18 |
| «Al subir un archivo» | Un archivo entra en una colección | El archivo | F18 |
| «Falla una automatización» | Otra falla | Cuál, en qué paso y por qué | F18 |
| «Cuando empieza o acaba una situación» | Una suya, como «En el coche», empieza o acaba; la primera vez de cada día, en los días y las horas que diga y, si se pide, «Solo si también está en curso» otra, o acabó hace 30 minutos como mucho (`only`) (D-127, `llamadas.md` §12; D-179, `situaciones.md` §4.1) | La fecha | Tareas 373 y 425 |

- **AU-110** (F14a, hecho) · Un disparador es un paso más, el primero. «Disparado por el usuario» puede declarar
  «Campos que pide» (nombre y tipo): son el formulario que sale al ejecutarla y lo que le pasan un botón u otra
  automatización. El formato y el motor lo tienen desde la F14a (con él empiezan sus pruebas); el lienzo lo dibuja
  en la F14b.
- **AU-111** (F17, hecho) · «Disparado por el usuario» dice quién más puede iniciarla («La pueden iniciar»). Al
  crearla, nadie más. La primera opción es «Páginas» (sus botones, sus controles y el menú de una fila), y «Nueva
  automatización de esta página» la marca sola (AU-133). La segunda es «Otras automatizaciones» (AU-112, que cambia
  D-44: decisión 3 del §10; hecha en el primer PR de la F18). La tercera es «El asistente», cuando él se lo pide en la
  conversación (AU-142; F18, 2026-12-24).
  En el primer PR de la F17 (tarea 87): es el parámetro `startFrom` del disparador, una lista de casillas; sin él, nadie
  más. El servidor lo lee de la versión publicada al pulsar (`apps/server/src/buttons.ts`): cerrada a páginas, sin
  publicar, apagada, en marcha o eliminada no corre, y el botón dice cuál de ellas. Pulsar otra vez porque la respuesta se
  perdió no la inicia dos veces (tarea 258): cada inicio lleva una palabra (`once`), la app repite la misma mientras no
  tenga respuesta, y el servidor devuelve la ejecución que ya empezó con ella. Vale dos minutos y mientras él no cambie
  nada (una fila, una página, una versión publicada), para un botón, la fila de una tabla y «Ejecutar»; no para lo que una página inicia sola ni para «Reintentar», y se olvida si el servidor se reinicia. La prueba:
  `packages/automations/src/pageShow.test.ts`, `apps/server/src/automations/pages.test.ts`,
  `apps/boni-web/src/core/once.test.ts`, `e2e-boni/page-automations.spec.ts` y `page-feeds.spec.ts` («AU-111 · …»).
- **AU-112** (F18, hecho) · «Llamar automatización» elige una que lo permita y rellena sus campos; recibe lo que
  llegue a su paso «Devolver». Hasta tres de profundidad y sin llamarse a sí misma. La llamada es un literal, así
  que el mapa las enlaza y un ciclo no se puede publicar.
  En el primer PR de la F18 (tarea 88, 2026-12-24). **La llamada es otra ejecución**, de la versión publicada de la otra,
  con su propio «Sí», sus «Preguntar» y sus topes: quien llama no le presta permisos, y «Lo que podrá hacer» de «Publicar»
  dice «Llama a «Revisar un mes», que hace lo suyo con su propio permiso». Se ve en «Ejecuciones» de las dos: la de la
  otra dice «La llamó «Cerrar el mes»», con «Ver esa ejecución», y la SALIDA del paso, «Llamó a «Revisar un mes»» con sus
  ejecuciones. «Deshacer lo que hizo» de la que llamó deshace también lo de las que llamó, todo o nada; mientras una de
  ellas corre no se deshace ni se reintenta la que llamó, porque lo que guardase después se quedaría (tarea 261).
  - **Desde el chat de una página** (A-46) la otra tampoco guarda nada sola: sus «Sí», y los de las que ella llame, se leen
    como «Preguntar», también después de una espera (tarea 261).
  - **«Reintentos»** del paso repite la llamada solo si la que falló no dejó nada hecho: ni filas, ni una propuesta, ni un
    aviso, ni una pregunta. Una que él canceló no se vuelve a llamar (tarea 261).
  - **La lista** del paso enseña solo las que se pueden llamar: publicadas, con «Otras automatizaciones» en «La pueden
    iniciar», que no vuelvan a esta ni pasen de tres. Sus «Campos que pide» salen por su nombre, y cada valor llega como
    el campo lo toma: un importe da su número, un instante guardado como texto su momento. Lo que no es de su tipo, o una
    «Fila de una colección» (AU-138) que ya no está o es de otra, no entra, y el paso falla diciéndolo.
  - **«Se ejecuta»**: «Una vez con todas las filas» (con lo que sale al ponerlo) o «Una vez por fila», 50 llamadas como
    mucho. Con «Una vez por fila», lo que devuelve cada llamada queda emparejado con la fila que la hizo.
  - **«Devolver»** da las filas que le llegan. Si la otra no tiene, siguen las filas de quien llama.
  - **Si la otra espera** (un «Preguntar», un «Esperar» o una llamada suya que espera), quien llama queda «Esperando a otra
    automatización» y sigue con sus filas cuando acaba, también después de un reinicio. Cancelar la que
    llama cancela la llamada; si se cancela la llamada, el paso que la llamó falla y lo dice, también cuando la que llama
    aún corría sus otros pasos. Apagar la que llama no corta a la otra si ya está corriendo: acaba, como cualquiera
    empezada antes (AU-194).
  - **El tiempo de cada una es suyo** (tarea 263): lo que tarda la otra no cuenta en el «Tiempo» de quien llama, que tiene
    sus 5 minutos para sus propios pasos. Entre todas, con las que la otra llame, no pasan de 10 minutos por turno: la llamada
    recibe lo que queda. Una parada ahí no ofrece «Cambiar el límite».
  - **Al llamar se mira todo otra vez**, porque pudo cambiar desde que se publicó: eliminada, apagada, cerrada a otras,
    con otros campos o en un ciclo que trajo una recuperada, el paso falla y dice cuál de ellas. «Si falla» decide como en
    cualquier paso, y la ejecución de la que falló queda enlazada.
  - **«Probar»** corre la otra por dentro y en seco: no guarda nada ni deja ejecución suya. Una que se pararía a esperar no
    se puede probar así, y lo dice.
  - **Decisiones fáciles de cambiar**, tomadas en la tarea: las tres se cuentan con la primera; con «Una vez por fila», la
    llamada que falla para las siguientes; una automatización de una página que empieza sola y llama a otra pide siempre
    la palabra del dueño (AU-131), porque lo que hace la otra puede cambiar después.
  La prueba: `packages/automations/src/calls.test.ts`, `apps/server/src/automations/calls.test.ts`,
  `e2e-boni/automations-calls.spec.ts` y `e2e-boni-desktop/automations-calls.spec.ts` («AU-112 · …»).
- **AU-113** (F18, hecho) · «Cuando cambia una colección» lleva los topes de la tarea 88: tres eslabones por cadena, una
  automatización no se repite en su cadena, unas pocas ejecuciones por minuto.
  En el tercer PR de la F18 (tarea 88, 2026-12-24). El paso pide la «Colección», «Qué pasa» («Se crea una fila», «Se
  modifica una fila», «Se elimina una fila»), «Solo si cambian estos campos» (sin ninguno, cualquiera) y «Solo estas
  filas», con valores fijos. Da la fila como está, qué le pasó, los campos que cambiaron y lo que tenían antes («Importe
  (antes)» se arrastra como cualquier campo). «Colección», después, la modifica sin buscarla.
  - **Una fila, un inicio.** Se mira cada segundo lo que cambió desde la última mirada, en el historial de cambios y
    nunca enganchado a la escritura. Los cambios de una fila se juntan hasta que lleva 3 segundos quieta (10 mientras se
    rellena una recién creada; 60 como mucho) y se juzga como está entonces contra como estaba antes del primero: marcar
    y desmarcar no es nada. Una fila nueva vacía, o fuera de «Solo estas filas», sigue siendo nueva una hora: un gasto
    cuyo importe llega después avisa una vez. De esas se recuerdan las 500 últimas por disparador. Con más cambios de
    los que lee una mirada (500), no se juzga ninguna fila hasta leerlos todos.
  - **Qué cuenta**: lo que cambian su mano, el asistente y una automatización. Nunca un «Deshacer» ni un «Rehacer»
    (tampoco «Deshacer lo que hizo…», `docs/datos.md` DT-17), una importación (tampoco la de un extracto del banco), lo
    que trae un conector, los días que el servidor añade a una serie del calendario, mover una fila a otra colección,
    recuperarla de la papelera ni el texto de una nota. Solo cuenta lo que pasa después de publicarla o de encenderla.
  - **Sin bucles**: cada cambio lleva consigo las automatizaciones por las que viene, también a través de una llamada,
    de un fallo, de «Reintentar» y de un valor suyo que chocó y se aceptó en la Bandeja (DT-16).
    Ninguna de ellas empieza por él, y una cadena tiene tres como mucho. Un círculo a
    través de los datos se publica, porque la tarea que se repite escribe en su propia colección, y **se dice** en «Lo
    que podrá hacer» («Lo que escriba en Compras puede iniciar «Avisar», y al revés…») y en el Mapa, también si vuelve
    por una tercera, por lo que escribe una a la que llama o por un archivo que pone; al correr da una vuelta y para.
  - **Sin avalanchas**: una ejecución a la vez por automatización, diez inicios por minuto y cien filas esperando su
    turno. Lo que pasa de ahí no corre, y una sola línea de «Ejecuciones» por disparador lo dice: «No corrió con 40
    filas: cambiaron demasiadas a la vez». Si corre otra de la cuenta, la fila toma sitio detrás y se juzga otra vez al
    llegarle el turno: si ya no cumple, no empieza; si volvió a cambiar, empieza una vez, como está; si es nueva y se
    borró, vale como eliminada para quien lo oye. Entre varias empieza la que lleva más esperando. Lo que inicie esa
    línea (AU-118) viene también por las que escribieron esas filas.
  - **Un reinicio** ni pierde un inicio ni lo repite: lo leído, lo que espera y la ejecución que empieza se escriben en
    una transacción. Lo que cambió con el servidor parado se lee al volver, y lo hecho a una fila mucho después de
    crearla sigue siendo un cambio suyo aunque se lean juntos; si el disparador oye las dos cosas, es un inicio, el de
    la fila nueva, con la fila como está. Una ejecución que solo esperaba su turno lo recupera; una cortada a medias
    queda «Interrumpida» y no se repite sola (AU-190). Si el reloj del servidor se atrasa, los inicios y los cambios que
    quedan con una hora por llegar cuentan como de ahora: ni llenan el minuto ni dejan una fila esperando, ni inician una
    publicada después (tarea 265).
  - **La ejecución** guarda qué fila fue y qué cambios, nunca sus valores. «Ejecuciones» dice «Fila nueva en Compras»,
    con «Ver la fila». «Reintentar» da esa fila como está ahora, y dice «La fila ya no existe» si se borró. No se inicia
    a mano. «Probar» toma la última que habría oído, o la que se elija en «Fila» de la ENTRADA, y no guarda nada. Un
    valor de fuera que decidió el inicio cuenta como de fuera (AU-167). Empieza sola, así que avisa si falla y dice lo
    que guardó (AU-102).
  - **Decisiones fáciles de cambiar**, tomadas en la tarea: los números de arriba (`CHANGE_LIMITS`,
    `packages/automations/src/changes.ts`), oír también lo que cambia otra automatización, y que las importaciones no
    inicien nada.
  La prueba: `packages/automations/src/changes.test.ts`, `packages/store/src/changes.test.ts`,
  `apps/server/src/automations/changes.test.ts`, `e2e-boni/automations-changes.spec.ts` y
  `e2e-boni-desktop/automations-changes.spec.ts` («AU-113 · …»).
- **AU-114** (F14d, hecho) · «Programada» tiene una o más reglas. Si el servidor estaba apagado a su hora, corre
  una vez al volver (lo que queda de D-44).
  En la F14d: una regla es «Cada hora», «Cada día a las 08:00» o «Cada lunes a las 09:00», la forma que ya tienen
  los flujos de antes (`Schedule`), y el disparador lleva una lista de ellas, al menos una. Las horas son de la zona
  de la cuenta (IANA), por `packages/calendar/src/time.ts`: una hora que el cambio de hora se salta o repite corre
  una vez. Da una fila con la fecha: la hora que tocaba, no la hora a la que corrió, así que dos ejecuciones de la
  misma hora calculan lo mismo. El planificador es el de hoy (`flowScheduler.ts`: `dueSlot`, `graceOf`, una vuelta
  por minuto), con las mismas funciones. Corre la última hora cumplida de cualquiera de sus reglas, una sola vez
  aunque coincidan varias, si es posterior a la publicación de la versión que corre, a que se encendió y a la
  última que corrió. Si el servidor estaba apagado, corre al volver solo esa última, y solo dentro del margen de
  D-44 (30 minutos las de cada hora, 3 horas las demás); pasada de margen, queda una línea «Omitida: Boni estaba
  apagado a su hora» en «Ejecuciones» y avisa como un fallo (AU-102). Nunca corre dos veces la misma hora: la
  ejecución guarda la hora que le tocaba y el almacén no admite otra con la misma. Si a su hora sigue corriendo la
  anterior, espera a la vuelta siguiente. Cada vuelta lee las horas de una columna de la automatización, escrita al
  publicar, y no los documentos. Empieza sola, así que la política la trata como dice AU-167. «Probar» le da la
  fecha de ahora (AU-115).
  Lo sostiene `scheduler.test.ts`, con un reloj de la prueba: corre a su hora y una vez; apagado tres horas con
  «Cada hora», corre una; fuera de margen, no corre y lo deja dicho; nada anterior a publicar o a encender; el
  cambio de hora; y una vuelta con 200 automatizaciones programadas dentro de su tiempo (A-15).
  Hecho en S3: «Programada» en el catálogo, con sus reglas comprobadas al publicar (una al menos, cada una con
  hora y día que existen); `scheduleColumn` escribe sus horas al publicar y `AutomationScheduler`
  (`apps/server/src/automations/scheduler.ts`, una vuelta en cada minuto del reloj, así que una hora empieza en su
  primer segundo y no hasta un minuto tarde, según cuándo arrancó el servidor (tarea 206), con `lastSlot` y
  `graceOf` de `flowScheduler.ts`) empieza la ejecución en la cola de la cuenta con `startedBy` `"schedule"`. La hora es única
  por automatización en el almacén (migración 29), así que dos vueltas o un reinicio no la repiten; fuera de margen
  queda «No corrió» (`missed`), sin «Reintentar» ni «Deshacer». A la escala del dueño: una vuelta sin nada que correr
  sobre 200 automatizaciones, menos de 50 ms; una página de «Ejecuciones» sobre un año de ejecuciones por hora,
  menos de 30 ms; la vuelta rara en que tocan las 200, en torno a 1,3 s (cada una lee y comprueba su versión).
  Hecho en P3: su panel dice cada regla en palabras, como los flujos de antes («Cada día a las 08:00», «Cada lunes a
  las 09:00», «Cada hora a y 15»), y pide «Día» solo con «Cada semana»; sin ninguna, falta (como la rechaza el
  servidor). Su tarjeta dice la primera y cuántas más; «Se inicia» de la lista, publicada, las dice todas, de la
  columna escrita al publicar. En «Ejecuciones», la suya dice «Programada», y la que no corrió, «Omitida: Boni
  estaba apagado a su hora». Lo sostienen `words.test.ts`, `automationsCollection.test.ts`, la prueba del navegador y la
  del escritorio sobre el servidor de verdad: publicada para el minuto siguiente, corre sola, crea su fila, se ve en
  «Ejecuciones» con la pantalla abierta y se deshace desde ahí.
  Hecho en S4: «No corrió» avisa como un fallo de su racha (`scheduler.test.ts`). La revisión de
  la fase (P3b-2) la comparó con AU-167 y la dio por hecha.
- **AU-115** (F14b, hecho) · Toda automatización se puede probar a mano, tenga el disparador que tenga.
- **AU-116** (F17, hecho) · El panel de un disparador lista quién la inicia hoy: qué botones de qué páginas y
  qué automatizaciones. Se calcula, no se declara (A-16).
  En la F17: «La inician desde tus páginas», debajo de «La pueden iniciar», con un enlace a la página de cada uno: «Botón
  «Calcular» de «Gastos»», «Control «Mes» de «Gastos»», «Al abrir «Gastos»». Se lee de las páginas guardadas
  (`pageButtons`, `apps/server/src/automations/pages.ts`), y «Se inicia» de la lista y «Ejecuciones» lo dicen igual.
  En el primer PR de la F18 (tarea 88): debajo, «La llaman», las automatizaciones cuya versión publicada llama a esta, cada
  una con su enlace. «Se inicia» de la lista dice «La llama «Cerrar el mes»» y el Mapa las une con «pone en marcha». La
  prueba: `apps/server/src/automations/calls.test.ts` y `e2e-boni/automations-calls.spec.ts` («AU-116 · …»).
- **AU-117** (F18, hecho) · «Al subir un archivo» elige una colección y, si se quiere, la clase de archivo. Da la fila
  con su archivo. Lo que se lee de un archivo cuenta como de fuera: lo que la automatización escriba a partir de él se
  guarda como de fuera, y sin preguntar solo con «Sí» (decisión 11 del §10; antes se proponía).
  En el tercer PR de la F18 (tarea 88, 2026-12-24). «Tipo de archivo»: «Cualquiera», «PDF», «Imagen», «Hoja de
  cálculo», «Texto» u «Otro». Empieza una vez por archivo nuevo de una fila (dos campos de archivo a la vez, una por
  cada uno), con las reglas y los topes de AU-113; cambiar otro campo de esa fila no la inicia, y cambiar el archivo por
  otro sí. Da la fila, el «Tipo de archivo» y el «Texto del archivo», si Boni lo puede leer, marcado como de fuera.
  La prueba: `packages/automations/src/changes.test.ts`, `apps/server/src/automations/changes.test.ts` y
  `e2e-boni/automations-changes.spec.ts` («AU-117 · …»).

  Cuando falla (AU-113 y AU-117):
  - **Límites**: tres automatizaciones por cadena, diez inicios por minuto, una ejecución a la vez y cien filas
    esperando, entre todos sus disparadores. De lo que pasa de ahí no se guarda nada ni corre después: queda una línea
    por disparador en «Ejecuciones» con cuántas filas fueron, y avisa como un fallo (AU-102).
  - **Errores**: si falla un paso, la ejecución queda en «Ejecuciones» con «Reintentar», que da esa fila como está
    ahora; si la fila ya no está, lo dice. Si no puede ni empezar (la colección donde escribe ya no existe), queda
    «Falló» en «Ejecuciones» y avisa. Con el servidor parado no se pierde nada: se lee al volver. Una colección
    eliminada, o sin ningún campo de archivo, no se puede publicar, y la ya publicada no empieza; recuperada la
    colección, sigue desde ahí y nada de antes la inicia.
  - **Conflicto**: la fila cambia mientras espera su turno: se da como está al empezar, o no empieza si ya no cumple.
    Otra versión publicada, o apagarla, vale desde ese momento, y lo que esperaba se juzga con ella o se deja. El
    historial que se mueve a su forma nueva (D2 de `docs/datos.md`) se lee igual antes, durante y después.
  - **Vacío**: una fila sin nada escrito no empieza; sigue siendo nueva una hora. Sin ninguna fila que valga, «Probar»
    da una vacía, con sus campos.
  - **Móvil**: se ve y se dice qué la inició, con «Ver la fila»; no se edita (AU-74). Con un servidor de antes, ninguno
    de los dos se ofrece.
- **AU-118** (F18, hecho) · «Falla una automatización» elige cuáles («Todas» o una lista) y da cuál falló, en
  qué paso y por qué. No se inicia por un fallo suyo ni por el de otra que este mismo disparador inició: un fallo no
  hace una cadena.
  En el primer PR de la F18 (tarea 88, 2026-12-24). Da una fila con la automatización, el paso, el motivo, la fecha y el id
  de la ejecución. **El motivo es el de Boni, nunca el texto del paso** (el mismo que dice su aviso, AU-102), así que un
  correo o un código no llegan por él a otro sitio. Oye también una hora que no corrió y una ejecución que cortó un reinicio,
  al volver el servidor; no oye una prueba, una cancelada ni un correo que espera sitio (AU-253).
  - **Sin cadenas**: lo que empezó por un fallo, y lo que eso llamó, no inicia nada al fallar, sea de quien sea el
    disparador, tampoco si se repite con «Reintentar». Es más estricto que la regla: ni siquiera dos que se oyen la una
    a la otra pueden rebotar.
  - **El fallo de una llamada** lo oye quien la tiene en su lista; «Todas» lo oye una vez, por la que llamó, si esta falla.
  - **Si está corriendo** cuando llega otro fallo, el siguiente espera su turno: ninguno se pierde. Como mucho empieza 30
    veces por minuto; los fallos de más quedan en «Ejecuciones» de cada una y en el registro del servidor.
  - No se inicia a mano. «Probar» usa el último fallo que habría oído o, si no hay, uno de ejemplo, y «Reintentar» da el
    mismo. Empieza sola, así que avisa si falla (AU-102).
  La prueba: `apps/server/src/automations/calls.test.ts`, `e2e-boni/automations-calls.spec.ts` y
  `e2e-boni-desktop/automations-calls.spec.ts` («AU-118 · …»).
- **AU-119** (F18, hecho) · «Esperar» deja la ejecución «esperando» (AU-15) hasta una hora o durante un tiempo,
  con un máximo a la vista, y la reanuda donde estaba aunque el servidor se haya reiniciado. «Por tandas» reparte
  las filas que le llegan en grupos de un tamaño, y los pasos que cuelgan de él corren una vez por grupo, uno
  detrás de otro (AU-07).
  En el primer PR de la F18 (tarea 88, 2026-12-24):
  - **«Esperar»** pide «Cuánto»: «Durante un tiempo» (minutos, horas o días) o «Hasta una hora», con su «Día» si se
    quiere; sin día, la próxima vez que sea esa hora. Como mucho 30 días, y lo dice debajo; un día fijo más lejano
    falla al llegar al paso, porque depende de cuándo corra, y un día que no existe (31 de noviembre) también. Una hora que
    ya pasó no espera. Se reanuda en el minuto siguiente a su hora. Es la espera de «Preguntar» (AU-203), con sus reglas: 20 ejecuciones
    esperando por automatización, la cola de la cuenta sigue con otras, y apagarla o eliminarla la cancela. «Ejecuciones»
    dice «Esperando · hasta …»; «Probar» no espera y dice hasta cuándo lo haría. En el chat de una página, el turno dice
    «En espera: la respuesta saldrá aquí». Una que espera tiene «Cancelar la espera» en su barra: no hace nada más, y lo que
    ya guardó se queda, con «Deshacer lo que hizo» al lado para quien no lo quiera; si la que llamó corre en ese momento,
    dice «En ejecución» y no cancela nada (tarea 263);
    «Reintentar» una que espera la cancela, para que lo que queda no se haga dos veces; una llamada que espera no se
    reintenta mientras la que la llamó espera por ella (tarea 261).
  - **«Por tandas»** pide «Filas por tanda» (10 al ponerlo, 1.000 como mucho). Lo que cuelga de él corre después de lo
    demás, una vez por grupo; cada vez cuenta para el límite de «Pasos», que sale en «Ajustes» cuando hay uno. Un grupo
    que falla para los siguientes, y lo que hicieron los de antes queda y se deshace con la ejecución. Si a un paso de
    dentro le llegan además filas de fuera por la misma entrada, pasan una vez, con el primer grupo; una entrada que solo
    recibe de fuera («Combinar») las tiene en todos (tarea 261).
  - Dentro de «Por tandas» **nada espera** («Preguntar», «Esperar», una llamada que puede esperar): no se publica, y si la
    otra empezó a esperar después, el paso falla sin haberla llamado (tarea 263). Una tanda dentro de otra vale; dos que se cruzan sin estar una dentro de
    otra, no. «Mostrar en un bloque» dentro enseña lo del último grupo.
    En una que da sus datos a un bloque (AU-135) «Esperar» no espera, como al probar.
  La prueba: `packages/automations/src/calls.test.ts`, `apps/server/src/automations/calls.test.ts` y
  `e2e-boni-desktop/automations-calls.spec.ts` («AU-119 · …», con el servidor reiniciado mientras espera).

  Cuando falla (AU-112, AU-118 y AU-119):
  - **Límites**: tres de profundidad, 50 llamadas por paso, 30 días de espera, 20 ejecuciones esperando, 1.000 filas por
    tanda y 30 inicios por fallos al minuto. Lo que se ve al escribirlo no se publica; lo que se calcula falla en su paso
    y lo dice.
  - **Errores**: una llamada que falla es el fallo de su paso, con la ejecución de la otra enlazada; lo que la otra ya
    guardó queda, y se deshace con la que llamó. Si el servidor se corta entre las dos, al volver la que espera sigue o
    falla según quedó la otra.
  - **Conflicto**: la otra se publica, se apaga o se elimina en otra pestaña: vale lo que haya al llamar. Un campo que ya no
    pide se ve en el paso como «Un campo que ya no pide», con «Borrar».
  - **Vacío**: sin ninguna que se pueda llamar, la lista dice cómo abrir una. Un campo vacío llega sin valor.
  - **Móvil**: se ve y se ejecuta; no se edita (AU-74). Con un servidor de antes, nada de esto se ofrece.
- **AU-220** (F16, hecho) · Los disparadores de Boni son pasos del catálogo, y los inicia el mismo camino que a
  los demás. «Llega un correo» se puede poner en cualquier automatización (el panel lo ofrece con un buzón conectado, tarea
  404): da una fila, el correo como lo guarda la colección de correos, marcada entera como de fuera, y corre una vez por
  correo nuevo, en el orden en que llegan.
  Esa fila es la misma en «Leer correo» que en cualquier otra: nada preparado aparte (AU-249, §5.17; el diseño
  de la fase la cargaba con la guía, lo ya sabido del remitente y las opciones, que nadie veía). Toda
  automatización que empieza con él tiene el tope del día de AU-253.
  Los otros tres («Llega correo al buzón», «Cuando tus decisiones lo piden» y «El gasto llega al aviso») solo existen
  en su automatización de Boni (AU-221): el panel de añadir no los ofrece, y una copia de esa automatización nace con
  «Disparado por el usuario», como hoy.
  En la F16: quien hoy llama al motor de antes por cada uno (el conector del correo, la cuenta de decisiones, la
  mirada al gasto) llama a `runPublished` con la automatización y su entrada; ninguno pasa por `FlowScheduler`, que
  se va (AU-152). Lo que cada uno limita se queda en el código y no en el paso: una mirada al buzón que no encuentra
  correo no es una ejecución (D-50); la revisión, una vez al día como mucho (D-51); el aviso del gasto, una
  ejecución al mes (D-53). «Probar con…» de «Llega un correo» ofrece los últimos correos guardados (lo que AU-94
  dejó para esta fase). Una automatización del dueño que empieza con un correo sigue AU-186: con «Sí», quien escribe el
  correo elige dentro de lo que el dueño dibujó; y el paso que no puso su mano nace con «Preguntar» (AU-230). Con un año
  de correo (11.000 ejecuciones de «Leer correo»), iniciar una ejecución, listarlas y recortarlas va dentro de su
  tiempo (A-15, AU-103). La prueba: `packages/automations/src/boni-steps.test.ts` y
  `apps/server/src/automations/boni.test.ts`.
  Hecho en E1: los disparadores de Boni y «Mensaje de chat» son pasos (`BONI_TRIGGERS`): «Llega un correo» da una fila
  marcada como de fuera y lo usa cualquier automatización; los otros tres validan solo en la suya
  (`boni-steps.test.ts`); y el traductor da a cada disparador de antes el suyo, con «08:00» cuando el programado no
  decía hora, como el programador de antes (`plan-to-automation.test.ts`).
  Hecho en S2c: «El gasto llega al aviso» lo inicia el código del aviso por el camino publicado (`runBoni`, que encola
  en la cola de la cuenta como una ejecución programada y da a su disparador la fila del código, con la etiqueta del
  código, nunca la de una petición): una ejecución al mes, la marca del mes puesta antes de empezar, apagada no corre
  y el mes queda sin marcar, y si no llega a empezar o falla antes de «Avisar» el aviso lo da el código, como antes.
  Ni a mano ni con cifras escritas: «Ejecutar» de un disparador de Boni se rechaza (`startRun`) y «Probar» le da las
  cifras del mes escriba lo que escriba la pantalla (`models.test.ts`).
  Hecho (tarea 187, PR del correo): una mirada al buzón que no encuentra correo no es una ejecución, y «Traer
  correo» apagada no mira el buzón (`apps/server/src/mail.test.ts`, «AU-221 AU-220 · …»). La revisión, como mucho
  una vez al día, y el aviso del gasto, una vez al mes, ya tenían prueba (`mail.test.ts`, «AU-211 · …»;
  `models.test.ts`). «Probar con…» está junto a «Probar» en el editor nuevo cuando la automatización empieza con
  «Llega un correo», sea de Boni o del dueño. Lista los correos guardados por asunto, del más nuevo al más viejo,
  filtrados mientras se escribe, y prueba con el elegido. El servidor da a «Llega un correo» de cualquier
  automatización el correo pedido por su id, o el último, la misma fila que en «Leer correo»
  (`boniTestRow`). Pruebas: `apps/server/src/automations/mail.test.ts` («AU-220 · «Probar con…» …») y
  `e2e-boni/automations-mail-panels.spec.ts`. Una copia de una de Boni nace con «Disparado por el usuario» en lugar
  de su disparador propio, con el mismo id, así que sus flechas siguen (`duplicateAutomation`; `mail.test.ts`,
  «AU-221 · a new account gets…»).
  Hecho (tarea 187, PR de lo decidido; decidido el 2026-12-04, las opciones recomendadas): una
  automatización del dueño que empieza con «Llega un correo», publicada y encendida, corre sola con cada correo nuevo,
  una ejecución por correo y automatización, en la cola de la cuenta y con la misma fila que «Leer correo»
  (`mailRuns.ts`, `runBoni`; `runPublished` acepta que el código la inicie solo por su «Llega un correo»). Espera a
  que «Leer correo» haya tenido su turno con ese correo: mientras «Leer correo» no puede empezar o ha pasado su propio
  tope, la suya espera con el correo; leído o fallado, el correo pasa por las suyas. Con «Leer correo» apagada, el
  correo no se lee y pasa igual por las suyas (decidido el 2026-12-04: con «Leer correo» apagado,
  las automatizaciones «Llega un correo» corren igual). El aviso de los correos que pasaron
  el tope de una de las suyas lo da la primera mirada al buzón del día siguiente. Un
  correo que «Volver a leer» pone otra vez en la cola no vuelve a pasar por ellas. Su tope es el de AU-253, y pasado
  el tope el correo no pasa por ella. Lo que cuesta: por correo, cada una hace tantas llamadas a modelos como pasos de
  modelo corren (sin ninguno, cero); con su volumen, unos 30 correos al día, son unas 30 ejecuciones al día por
  automatización, dentro de las 150 llamadas del tope mientras cada una haga cinco o menos. Lo que una vuelta lee para
  pasarlos (cuáles empiezan con un correo y el tope de cada una, 50 correos y diez automatizaciones entre cuarenta) va
  dentro de su tiempo (A-15). AU-186 vale igual en ellas: con «Sí» escribe sola, con la etiqueta de fuera del correo,
  y con «Preguntar» propone. Prueba: `apps/server/src/mail.test.ts` («AU-220 · …», «AU-220 AU-186 · …») y
  `apps/server/src/automations/mail.test.ts` («AU-220 AU-253 · with forty automations…»). `FlowScheduler`
  ya no está (AU-152).

### 5.10 El catálogo de pasos

| Categoría | Pasos | Fase |
|---|---|---|
| Disparadores | Los del §5.9 | |
| Datos | «Colección»: Buscar filas · Leer una fila · Crear una fila · Modificar filas · Crear o modificar · Eliminar filas · Contar o sumar | F14a |
| Transformar | Editar campos · Filtrar · Ordenar · Limitar · Quitar duplicados · Agrupar · Separar una lista · Juntar en una · Fecha · Combinar | F14a |
| Lógica | Si · Elegir rama · Parar con error · Esperar · Por tandas · Llamar automatización · Devolver | F14a; los cuatro últimos, F18 |
| Código | Código | F14c |
| IA | Agente · Extraer datos · Clasificar · Resumir · Escribir texto | F15 |
| Personas | Preguntar · Avisar · Responder | F15 |
| Página | Leer valores · Poner valor · Mostrar en un bloque · Abrir página | F17 |
| Boni | Las piezas de sus automatizaciones («Regla del remitente», «Lectora», «Decisora» y las demás), «Acción de Boni» y «Lector de Boni» | F16 |

- **AU-120** (F14a, hecho) · En «Colección» se eligen primero la colección y la acción, y de ellas salen los
  demás parámetros. «Buscar filas»: «Solo estas filas», «Ordenar por» y «Límite» (50); como opción, «Incluir
  relacionadas» (un nivel: `$json.categoria.nombre`). «Leer una fila» con una fila que no está falla el paso: no
  da una salida vacía, y «Si falla» decide qué pasa después. «Contar o sumar» da una fila por grupo y llama a cada
  resultado por su medida y su campo (`sum_importe`; contar filas es `count`), como «Agrupar»; dos resultados con el
  mismo nombre, o uno que se llama como un campo por el que agrupa, hacen que la automatización no sea válida.
- **AU-121** (F14a, hecho) · Crear y modificar enseñan el formulario de la fila: solo los campos que el dueño añade,
  cada uno con el control de su tipo. Modificar y eliminar actúan sobre «Las filas que llegan» (por defecto si
  vienen de esa colección) o sobre «Las que cumplan…», que pide al menos una condición: sin ella la automatización
  no es válida. «Las que cumplan…» alcanza a todas las filas que cumplen la condición; el tope lo ponen los límites
  de la ejecución (AU-17). «Crear o modificar» con más de una fila que coincide falla el paso y dice cuántas: no
  elige una. Si la que coincide ya dice lo mismo, no la escribe y la da como está (tarea 429): lo que consulta una web cada
  hora llenaría el historial con lo que ya sabía.
  Lo que se escribe se pone como lo guarda el campo (tarea 249, 2026-12-24; `fitted`, `rows.ts`), aquí y en los fijos
  de un «Agente» (AU-52): un valor en blanco en un campo que no es de texto lo deja vacío, y al modificar la pantalla
  lo dice («Deja «Día» vacío»); una sola opción, día o fila en un campo de varias es una lista de una; un número es un
  importe en euros en uno de dinero (y «Crear o modificar» busca por el importe con su moneda), un instante en uno de fecha y hora y sus cifras en un texto. Todo lo demás lo
  comprueba el almacén (AU-173). La prueba: `fitted.test.ts` y `apps/server/src/automations/proposal.test.ts`.
- **AU-122** (F14a, hecho) · «Eliminar filas» manda a la papelera. Borrar del todo no existe en una
  automatización. El paso da las filas como estaban antes de ir a la papelera.
- **AU-187** (F14d, hecho) · Las acciones de un paso «Colección» que escriben («Crear una fila», «Modificar
  filas», «Eliminar filas») llevan el mismo permiso que las columnas de una conexión: un parámetro «Permiso»,
  «Preguntar» o «Sí», con las palabras de AU-41. Con «Sí», lo que el paso guarda o manda a la papelera no pregunta en
  lo que dice AU-186. Hasta el 2026-11-16 eliminar preguntaba siempre (P5), y así un paso que escribió y publicó el dueño
  preguntaba más que un código que hiciera lo mismo. Hasta la decisión 11 (§10) solo lo llevaba «Eliminar filas»:
  crear y modificar escribían solos lo propio y proponían lo de fuera, sin celda. Desde ella lo de fuera se guarda
  con un «Sí», y un paso sin celda no tendría ninguno que el dueño hubiera puesto ni que `lowerYes` pudiera bajar
  (AU-188).
  **Decidido** (decisión 13 del §10, 2026-11-16): con qué valor nace. «Eliminar filas» nace con
  «Preguntar». «Crear una fila» y «Modificar filas» nacen con «Sí» cuando el paso lo añade su mano
  en el editor, a la vista en el paso: es lo que ya hacían (decisión 5: escriben con Deshacer), y «crea una fila
  cada mañana» no debe preguntar cada mañana. Lo que eso trae desde la decisión 11: un paso así guarda sin
  preguntar, desde su primera ejecución publicada, también lo que le llegue de fuera, sin que él haya tocado la
  celda; «Publicar» lo dice en su línea («con datos de fuera», AU-182). Llegados de otra manera nacen con
  «Preguntar» (AU-188). Es un valor del catálogo (`PERMISSION_BORN`) y una prueba.
  En la F14d: es un parámetro más de cada una de las tres acciones en el catálogo, a la vista (cambia el resultado:
  AU-77), con las dos palabras de las celdas de una conexión, de las mismas claves de `i18n.ts`. El valor con el que
  nace lo escribe el código en el paso cuando su mano lo añade o le cambia la acción (`bornParams`), y un paso
  guardado sin él se lee «Preguntar», venga de donde venga: un «Sí» nunca es un valor que falta. `stepChanges`
  deja de dar eliminar siempre como «Preguntar» y lee el parámetro en las tres, así que la tarjeta («Elimina en
  Gastos · sin preguntar»), «Haría esto» y «Lo que podrá hacer» lo dicen igual que de un «Código» (AU-189).
  `lowerYes` lo baja como una celda (AU-188).
  Hecho en E1: el parámetro en las tres y en «Crear o modificar», que también guarda (nace con «Sí», como crear y
  modificar), con las palabras de las celdas; con qué valor nace cada una; `stepChanges` lo lee en todas; `lowerYes`
  lo baja. Después de E1 (tarea 128): el valor con el que nace va escrito en el paso que añade su mano, y un paso
  sin él pregunta.
  Hecho en P1: la marca de la tarjeta («Elimina en Gastos · sin preguntar»), y «Haría esto» que dice «A la papelera ·
  sin preguntar» en cada fila de un «Eliminar filas» con «Sí», con su prueba en `automations-publish.spec.ts`.
  Hecho en P3b: el «Permiso» de «Eliminar filas» sobre el servidor real, en la app de escritorio: «Sí» tira sin
  preguntar y «Preguntar» propone (`e2e-boni-desktop/automations-publish.spec.ts`, AU-186 AU-187).
  Lo sostienen `consent.test.ts` (`packages/automations`: el parámetro en las tres acciones, con qué valor nace, que
  un paso sin él pregunta, y lo que `stepChanges` da con cada uno), `edit.test.ts` (`apps/boni-web`: el paso que
  añade su mano lleva su «Permiso» escrito; cambiar la acción no lleva el «Sí» de la otra) y
  `automations-publish.spec.ts` (el control y la marca de la tarjeta).
- **AU-123** (F14a, hecho) · «Si» tiene dos salidas, «sí» y «no». «Elegir rama» tiene una por regla y, a la
  vista, «Si ninguna coincide» (nada, o una salida «otras») y «La primera que coincida | Todas las que coincidan».
- **AU-124** (F14a, hecho) · «Combinar» tiene dos entradas con nombre y junta por un campo, por posición o todas
  con todas. Solo hace falta para cruzar; para juntar ramas, no (AU-11).
- **AU-125** (F15, hecho) · «Preguntar» pregunta al dueño (opciones o texto). En segundo plano espera con un
  «Límite de espera» a la vista; nunca espera para siempre.
  En la F15: enseña tres cosas. **Pregunta** (texto, con expresiones). **Respuesta**: «Sí o no», «Una opción»,
  «Varias opciones» o «Texto», con las opciones fijas o de una expresión que da la lista; son los controles que la
  Bandeja ya tiene (`FLOW_ASKS`), y número, fecha y «una fila de…» llegan con la conversación (F16). **Límite de
  espera** (nace en 1 día, hasta 30). Tiene dos salidas: la principal, con la fila de entrada y `respuesta`, y «sin
  respuesta», para cuando el límite pasa; sin nada conectado a ella, la ejecución acaba ahí y lo dice. Pregunta una
  vez con todas las filas; «Una vez por fila» está detrás de «Añadir opción» y admite hasta 20 preguntas por
  ejecución: con más, el paso falla antes de hacer ninguna («Son 41 preguntas · como mucho 20»). La tarjeta la pinta
  el código, en texto plano: qué automatización pregunta, la pregunta, sus controles y hasta cuándo espera, con la
  marca de lo que viene de fuera. La respuesta lleva la etiqueta de su mano cuando la escribe él, y la de la opción
  cuando elige una. Es lo que quedaba abierto de «las preguntas por paso y la Bandeja como paso» y de «contestar
  preguntas» de una función (tareas 83 y 93 de la cola). Cómo espera lo dice AU-203. La prueba:
  `packages/automations/src/people.test.ts` y `e2e-boni/automations-ai.spec.ts`.
  Hecho en E4: el paso `ask` en el motor (`people.ts`, `catalogue.ts`, `engine.ts`), alcanzable solo con su puerto
  (`ValidationContext.people`, `RunDeps.people`; sin él es `step.unknownType`). Sus tres parámetros a la vista y
  «Una vez por fila» detrás de una opción; la validación da `param.value` a un límite que no es un número entero de
  1 a 30 y a unas opciones fijas vacías, en blanco o repetidas. Sus dos salidas, `main` con `respuesta` y
  `noAnswer`. Pregunta una vez con todas las filas o una por fila, y con más de 20 falla antes de hacer ninguna
  (`ask.questions`); unas opciones de una expresión que no dan una lista de textos fallan (`ask.options`). La
  pregunta guarda su texto tal cual, plano, con la etiqueta de lo que cita, y cada opción la suya. Una respuesta que
  no encaja con su pregunta se niega antes de seguir (`answerFits`, `CannotRun`); la escrita lleva la etiqueta de su
  mano, la elegida la de la opción y «Sí o no» la de la automatización. Hecho en S2: la tarjeta en la Bandeja y
  quién da la mano de la respuesta (AU-203). Hecho en P2: el paso en el lienzo, en la categoría «Preguntar o avisar»
  con «Avisar» y «Responder», y sus palabras; «Opciones» solo con «Una opción» y «Varias opciones», una línea por
  opción con «Borrar» y «Añadir» debajo, guardadas como una lista de textos; el límite se llama «Días de espera»
  (confirmado el 2026-11-18; el diseño decía «Límite de espera»). La tarjeta de la Bandeja dice
  qué automatización pregunta («De «Archivar leídos»», el nombre de la versión que corrió, en texto plano: el
  servidor lo da con la lista, `automation` en `GET /api/agent/requests`), y sus controles salen de lo que el
  servidor dice que ese dispositivo puede hacer (`mayAnswer`, decisión 26: sin él, contesta y decide el servidor al
  recibirla). En SALIDA, tras una prueba, la pregunta y cómo acabó: «Esperando respuesta · hasta…», «Respondida» o
  «Sin respuesta». La prueba: `e2e-boni/automations-ai.spec.ts` («AU-125 · a «Preguntar» of a run waits as a card in
  the Bandeja…», «AU-125 · «Opciones» of a «Preguntar»…» y «AU-125 · A-15 · 200 questions…»). Falta: la línea de una
  ejecución que acabó sin respuesta lo dice solo como «Completada» (su registro dice `ended: "noAnswer"`). Hecho
  después: la dice «Sin respuesta» (`auto.run.how.noAnswer`, `runs.test.ts` de `boni-web`; revisado en el cierre,
  2026-12-04).
  Cambiado en la parte C de P2 (decisión 29 del §10): «Preguntar» es la otra acción del paso de «Avisar» (AU-248) y
  su primera vista es «Acción», la pregunta, «Por dónde», la respuesta y «Días de espera». No obliga a la Bandeja: va
  por lo que diga «Por dónde» (nace con «Notificación» y «Bandeja», AU-246), y la pregunta vive en su ejecución, que
  se contesta también desde «Ejecuciones» y desde la notificación (AU-247). La tarjeta de la Bandeja solo existe con
  «Bandeja» en «Por dónde».
- **AU-201** (F15, hecho) · «Avisar» enseña **Texto** (con expresiones) y, desde la decisión 29, **Por dónde**
  (AU-246). Manda un aviso al dueño, por el
  `notify` de siempre: no tiene destinatario, así que nada de fuera ni ningún modelo elige a quién (P2, P14). Detrás
  de «Añadir opción», **Dónde**: «Ordenador y móvil» (nace así), «Solo ordenador» o «Solo móvil» (confirmadas
  el 2026-11-18; el diseño decía «En el ordenador y el móvil», «Solo en el ordenador» y «Solo en el móvil»), que se aplica a «Notificación»; es una lista cerrada de sus dispositivos, fija en el paso y nunca una expresión (decisión 17 del §10: lo
  que guarda sola una ejecución no avisa, y un aviso es este paso). Uno por ejecución; «Una vez por fila», detrás de «Añadir opción», manda hasta 5 y después uno que
  los junta («y 12 más»). El texto se pinta plano, recortado a 300 caracteres, y tocarlo abre su ejecución. En una
  prueba dice «Avisaría…» y no manda nada. No es el aviso de AU-102 (el de un fallo, que manda Boni): este lo pone
  el dueño en su grafo. La prueba: `packages/automations/src/people.test.ts`.
  Hecho en E4: el paso `notify` en el motor, con `text`, `mode` y `where` y ningún otro parámetro; `where` es una
  elección de `all`, `desktop` o `phone`, y una expresión o cualquier otro valor no pasa la validación
  (`param.shape`, `param.value`). Manda por `PeoplePort.notify` un aviso por ejecución con las filas, que siguen; por
  fila, 5 y uno que dice cuántos más (`more`, las palabras son de la app), cada texto recortado a 300 caracteres por
  puntos de código. El texto es el del paso tal cual, plano, con la etiqueta de lo que cita, y lo de fuera no cambia
  a dónde va. En una prueba no manda nada y su registro dice lo que mandaría (`notices`, `sent: false`). Hecho en
  S2: el `notify` del servidor (`waits.ts`, `peoplePort`) pasa por la política como una llamada sin destinatario
  (`noticeDecision`: P1, como desde un turno) y va a donde dice «Dónde»: al canal de la app (`notify`, con la
  ejecución que abre) con `all` y `desktop`, y al móvil con `all` y `phone`; uno que junta dice «y N más». Falta:
  el paso en el lienzo y «Avisaría…» (P2). Hecho en P2: el paso en el lienzo, con **Texto** a la vista y «Se
  ejecuta» y «Dónde» detrás de «Añadir opción» («Ordenador y móvil», «Solo ordenador», «Solo móvil»); en SALIDA,
  tras una prueba, «Avisaría» con cada aviso y a dónde iría («Archivados 3 · ordenador»), el que junta el resto
  como «y 12 más», todo en texto plano. La prueba: `e2e-boni/automations-ai.spec.ts` («AU-203 · AU-201 · AU-202 ·
  «Probar» that reaches a «Preguntar»…»). Falta: comprobar con la app que tocar el aviso abre su ejecución.
  Cambiado en la parte C de P2 (decisión 29 del §10): «Avisar» es una acción del paso que también pregunta
  (AU-248), y enseña **Texto** y **Por dónde** (AU-246): nace con «Notificación», la de siempre, a los dispositivos
  que dice «Dónde»; con «Bandeja», deja además, o en su lugar, una tarjeta con su texto y «Descartar», sin nada que
  contestar. «Dónde» es de la notificación. Sigue sin destinatario: «Por dónde» y «Dónde» son listas cerradas de
  lo suyo, fijas en el paso. En SALIDA, cada aviso dice también por dónde iría («Archivados 3 · ordenador ·
  Bandeja»).
  Un aviso sin texto no se manda a ningún sitio (el móvil no lo enseñaría): el registro del paso dice cuántos
  salieron vacíos (`notices.empty`), SALIDA dice «Sin aviso» con «Texto vacío», y la ejecución que no avisó de nada
  dice «Aviso vacío» en vez de «Completada» (`noText`). No es un fallo: un resumen puede no tener nada que decir (tarea
  356, 2026-12-30; `people.test.ts`, `runs.test.ts` del servidor y de `boni-web`, `e2e-boni/automations-ai.spec.ts`).
  Hecho en el segundo PR de lo que quedaba (tarea 129, 2026-12-24): en la app de escritorio, tocar el aviso abre su
  ejecución (`e2e-boni-desktop/automations-ai.spec.ts`, «AU-201 · AU-247 · AU-102 · …»).
- **AU-202** (F15, hecho) · «Responder» enseña una cosa: **Respuesta** (texto, con expresiones). Pone la
  respuesta de la ejecución, que se ve donde se inició: en la F15, en el panel de «Ejecutar» y de «Probar» y en la
  línea de la ejecución (sus primeros 200 caracteres); con el disparador de chat será el mensaje (F16), y en una
  página, lo que enseña su bloque (F17). Una ejecución tiene una respuesta: la del último «Responder» que corrió. Se
  pinta plana y conserva la etiqueta de lo que cita. En una ejecución que empezó sola se queda en la ejecución: no
  es un aviso. La prueba: `packages/automations/src/people.test.ts`.
  Hecho en E4: el paso `reply` en el motor, con `text` y nada más, una vez con todas las filas, que siguen. La
  ejecución guarda `reply` (el paso, el texto entero y plano, la etiqueta de lo que cita): la del último que corrió,
  también a través de una espera. Ninguno manda un aviso, tampoco en una ejecución que empezó sola. Falta: enseñarla
  en el panel de «Ejecutar» y de «Probar» y en la línea de la ejecución (P2, con `REPLY_LINE`). Hecho en P2: en
  «Probar», la respuesta entera y en texto plano en SALIDA del «Responder» que la dio (`reply` de la prueba, también
  de una prueba que siguió tras una pregunta). La prueba: `e2e-boni/automations-ai.spec.ts` («AU-203 · AU-201 ·
  AU-202 · «Probar» that reaches a «Preguntar»…»). Falta: el panel de «Ejecutar» y la línea de la ejecución (sus
  primeros 200 caracteres): el servidor no da todavía la respuesta de una ejecución en su resumen ni en su vista.
  Hecho en C1h (tarea 130): un parámetro oculto, `mode` (`REPLY_PARAMS.mode`, «all» si falta), hace que un
  «Responder» diga una respuesta por fila (`perRow`), como el turno decía una por elemento de una lista; con ninguna
  fila no dice nada. El editor no lo enseña; lo pone el traductor (AU-143). La prueba:
  `packages/automations/src/people.test.ts` («AU-202 · AU-143 · a turn's reply said once per item…»).
  Hecho en el segundo PR de lo que quedaba (tarea 129, 2026-12-24): la ejecución abierta en «Ejecuciones» (donde lleva
  «Ejecutar») enseña la respuesta entera, en texto plano, en su cabecera y en la SALIDA del «Responder» que la dio. El
  servidor la guarda con los pasos de la ejecución (`keepAsked`, `replyKept`) y se va con ellos (AU-103); la línea
  sigue llevando 200 caracteres (`REPLY_LINE`), que es lo que se ve con un servidor de antes o cuando los pasos ya no
  están (`runs.test.ts` en `apps/server` y en `boni-web`, `e2e-boni/automations-agent.spec.ts`, «AU-202 · …»).
- **AU-203** (F15, hecho) · Una ejecución que pregunta espera sin estorbar y nunca para siempre. Al llegar a un
  «Preguntar», el motor termina lo que no depende de la respuesta y la ejecución queda «Esperando» («Esperando tu
  respuesta · hasta mañana a las 9:40»), con su pregunta en la ejecución y por donde diga su «Por dónde» (AU-246,
  AU-247: una notificación, una tarjeta en la Bandeja o las dos). Mientras espera:
  - Suelta su turno: las ejecuciones siguientes de esa automatización corren, y como mucho 20 esperan a la vez por
    automatización (la siguiente falla en ese paso: «Límite de ejecuciones en espera alcanzado (20)», palabras de la parte C de P2).
  - Guarda lo que necesita para seguir: las salidas de sus pasos hechos, con sus etiquetas, hasta 2 MB (razonado y
    no medido); si no cabe, el paso falla sin preguntar y lo dice. Van en el almacén del usuario, con las tablas de
    la ejecución (D-02), y se podan con ella.
  - Aguanta un reinicio del servidor: no es una ejecución interrumpida (AU-190), sigue esperando, y el planificador
    de horas mira los límites de espera vencidos. Contestada del todo, su espera ya está vencida: si el reinicio llega
    antes que su turno, el planificador la sigue (tarea 244, `answers.test.ts`).
  - Contestar otra de sus preguntas mientras sigue con una respuesta anterior también vale: la respuesta se guarda y
    tiene su turno detrás (tarea 244, `answers.test.ts`).
  - Contestar una que ya se contestó o se descartó desde otro dispositivo dice «Pregunta cerrada», no que caducó
    (tarea 253, `ai.test.ts`).
  - El límite de tiempo de la ejecución (AU-17) cuenta lo que corre, no lo que espera; las filas escritas y las
    llamadas a modelos se cuentan juntas, antes y después.
  Contestar es un toque en un dispositivo con la sesión de la cuenta, personal o compartido (decisión 26 del §10;
  un altavoz no), salvo que el paso pida uno personal. La ejecución sigue desde
  ese paso, en su turno y con la versión con la que empezó, aunque haya otra publicada, y lo dice su línea. Sus
  pasos son los de esa versión; lo que guarda después de la espera se decide al guardar, con el «Sí» más bajo entre
  el de esa versión y el de la publicada en ese momento (una celda que el dueño bajó o quitó desde entonces pregunta) y
  con la pausa de AU-210: esperar nunca conserva un permiso que él ya retiró. La propuesta de la ejecución (AU-193)
  se junta cuando la ejecución termina, también después de una espera: mientras espera una respuesta su línea dice
  «Esperando respuesta», y «1 propuesta sin responder» solo cuando ya terminó. Pasado el
  límite sale por «sin respuesta» y la tarjeta queda «Caducada». Apagar o eliminar la automatización, o deshacer
  la ejecución, cancela la espera («Cancelada»), y su tarjeta queda cancelada, aparte de las que
  caducan (decisión 27). En «Probar» la pregunta sale en el panel de la prueba y se contesta
  allí: no va a la Bandeja. La prueba: `packages/automations/src/people.test.ts` y
  `apps/server/src/automations/ai.test.ts`.
  Hecho en E4, en el motor: al llegar a un «Preguntar» termina lo que no depende de la respuesta, el paso queda
  `waiting` y los que siguen detrás de él por sus flechas, `queued` sin filas ni avisos; la ejecución acaba
  `waiting`, con `waits` (el límite más cercano y lo que contó). Varias preguntas esperan a la vez, y un fallo para
  lo que espera. `resume` sigue con lo guardado, leído otra vez como tras un reinicio: solo la misma versión, el
  mismo disparador, un paso que espera y respuestas que encajan (si no, `CannotRun`); no vuelve a correr lo hecho,
  `$('X').item` sigue emparejando, sin respuesta y dentro del límite sigue esperando, y pasado el límite sale por
  `noAnswer` aunque llegue una respuesta. El tiempo de la ejecución suma lo que corrió antes y después, no la espera;
  filas escritas y llamadas a modelos se cuentan juntas («Como mucho» es de cada paso, que corre a un solo lado de
  la espera). Como mucho 20 esperando por automatización (`ask.waiting`, que una prueba no cuenta) y 2 MB de lo
  guardado, medido cuando ya corrió todo lo que no depende de la respuesta (`ask.kept`, sin preguntar).
  Hecho en S2, en el servidor (`apps/server/src/automations/runs.ts` y `waits.ts`): una ejecución que espera suelta su
  turno (`openAutomationRun` solo cuenta las que están en cola o corriendo) y guarda lo suyo en el almacén del
  usuario, en `automation_run_waits` (migración 32: la ejecución guardada, sus respuestas y el límite más cercano),
  que la poda no toca mientras espera. Un reinicio no la corta (`interruptRuns` solo cierra las que estaban en cola
  o corriendo), y el planificador, en cada tick y antes de las programadas, sigue las que pasaron su límite
  (`expireWaits`, 50 cada vez), que salen por «sin respuesta». Cada pregunta es una tarjeta de la Bandeja
  (`RequestRow`, con `view.automation`: ejecución, paso y pregunta), pintada por código con los controles de la app
  («Sí o no», una opción, varias o texto); se contesta o se aparta solo desde un dispositivo personal, y la
  respuesta lleva su mano y su dispositivo (`GivenAnswer.by`). (Cambiado en la tarea 129, decisión 26: también desde
  uno compartido.) Cuando todas las preguntas de un paso tienen
  respuesta, la ejecución sigue en su turno con la versión con la que empezó y el «Sí» más bajo entre esa versión y
  la publicada en ese momento (`lowerYes`: un paso que cambió pregunta entero); la propuesta se hace al terminar.
  Apagar o eliminar la automatización, o deshacer la ejecución, la cancela («Cancelada») y sus tarjetas quedan
  «Caducada», igual que la de una ejecución que ya siguió o pasó su límite. Con los modelos apagados, la Bandeja
  sigue sirviendo lo que una ejecución puso en ella por código, su propuesta (`automations.accept_run`) y su
  «Preguntar», y se aceptan, rechazan y contestan igual (por la política y desde un dispositivo personal); una
  propuesta que escribió un modelo y el resto de `/api/agent` siguen apagados (`OFF_ROUTES` en `agent.ts`; decidido
  de noche, para que el dueño lo confirme). Hecho en S3: al seguir, la ejecución lee también la pausa de AU-210
  (`resumePublished` con `pausedDoc`), que solo baja; su prueba, desde el cierre (2026-12-04): «AU-210 AU-203 · a
  run that waits…» en `learning.test.ts`. Falta, de la
  pantalla (P2), el límite en «Esperando respuesta · hasta…» y la pregunta en el panel de la prueba. Hecho en P2:
  en «Ejecuciones», la línea de una que espera dice «Esperando respuesta · hasta 18 nov 2026, 09:12» (`until` del
  resumen, a la zona del dispositivo) y no cuenta como un fallo. En «Probar», una prueba que llega a un «Preguntar»
  espera en el servidor, en memoria (decidido de noche, para que el dueño lo confirme: no se guarda, y un reinicio la
  pierde), y sus preguntas salen encima de «Probar», en el panel de la prueba y nunca en la Bandeja: «Sí» y «No»,
  sus opciones, varias para marcar o un texto, «Enviar» cuando todas tienen respuesta y «Sin respuesta» para todas;
  el «Registro» dice «esperando respuesta». Contestar sigue la misma prueba (`POST …/test` con `answers`), y una que
  el servidor ya no tiene dice «Prueba caducada». La prueba: `apps/server/src/automations/ai.test.ts` («AU-203 AU-201
  AU-202 · «Probar» that reaches a «Preguntar» waits in its own panel…»), `apps/boni-web/src/automations/state.test.ts`
  y `runs.test.ts` («AU-203 · …») y `e2e-boni/automations-ai.spec.ts` («AU-203 · «Sin respuesta» answers every
  question…» y «AU-203 · a run that waits for an answer says until when…»). Falta: la prueba propia de la pausa al
  seguir (S3).
  Hecho en la tarea 129 (decisiones 26 y 27): contesta o aparta cualquier dispositivo de la cuenta menos un altavoz
  (`mayAnswer` de `waits.ts`, que `GET /api/agent/requests` da por tarjeta), y solo uno personal si el paso tiene
  «Solo desde un dispositivo personal» (`personal`, que la tarjeta guarda en `view.automation`); una respuesta
  escrita desde uno compartido lleva la etiqueta `ambient` con el dispositivo como fuente (`answerLabel` de
  `runs.ts`). Las tarjetas de una espera cancelada quedan `cancelled` (migración 34) y una respuesta a ellas vuelve
  con `run-cancelled`. Hecho en P2: la opción en el editor, «Solo desde un dispositivo personal» detrás de «Añadir
  opción» de «Preguntar», apagada al nacer; la tarjeta según `mayAnswer` (sin él, contesta: un servidor de antes), y
  una que ese dispositivo no contesta no tiene controles ni «Descartar» y dice «Solo desde un dispositivo personal»;
  una tarjeta cancelada dice «Pregunta cancelada». Confirmadas el 2026-11-18 estas palabras y las de la parte A de
  P2: «Caducada», «Completada»/«Completado», «Días de espera», las tres de «Dónde» (AU-201), «Pregunta cancelada»,
  «Prueba caducada» y la tarjeta de solo lectura con «Solo desde un dispositivo personal». La prueba: `e2e-boni/automations-ai.spec.ts` («AU-125 · a
  «Preguntar» of a run waits as a card in the Bandeja…», «AU-125 · «Solo desde un dispositivo personal»…» y «AU-203 ·
  a card of a cancelled run says «Pregunta cancelada»…»).
  Cambiado en la parte C de P2 (decisión 29): la Bandeja es una de las vías, no la única, y la pregunta se contesta
  también desde su ejecución (AU-247), con las mismas reglas de quién contesta (decisión 26) y los mismos límites:
  20 ejecuciones esperando, 2 MB y los días de espera.
  Revisado en la tarea 129 (2026-12-24): la prueba propia de la pausa al seguir está en `learning.test.ts` («AU-210
  AU-203 · a run that waits for an answer reads the pause when it goes on…»).
- **D-180** (tarea 426) · **«Empezar o acabar una situación»**, en Personas: cuál, si
  la empieza o la acaba y cuánto dura, fijos en el paso. Lo que él dice a mano cuenta antes. Se niega si la ejecución leyó
  algo de fuera, y nada de lo que empiece por él hace sonar el móvil (`situaciones.md` §4.2). Las filas siguen como
  llegaron. La prueba: `apps/server/src/automations/situationPort.test.ts` («D-180 · …»).
- **AU-246** (F15, hecho) · **Por dónde** de «Avisar» y de «Preguntar» (decisión 29 del §10): «Notificación» y
  «Bandeja», una o las dos, en la primera vista del paso. Es una lista cerrada de las vías del dueño, fija en el paso
  y nunca una expresión: ni algo de fuera ni un modelo la elige, ni elige un destinatario (P2, P14). «Avisar» nace
  con «Notificación» y «Preguntar» con las dos, y un paso guardado sin ella lee esas. «Dónde» («Ordenador y móvil»,
  «Solo ordenador», «Solo móvil») sigue detrás de «Añadir opción» y vale para la notificación. Un aviso con «Bandeja»
  deja una tarjeta con su texto, la automatización que lo manda y «Descartar», sin nada que contestar; la apartan
  un dispositivo personal o uno compartido, nunca un altavoz, y caduca a los 30 días. Una pregunta con «Bandeja»
  deja su tarjeta de siempre (AU-125); sin ella, ninguna. La política ve por dónde va cada aviso (`via` de la
  herramienta de aviso). En el editor son casillas, y la última marcada no se desmarca. «Preguntar» tiene una tercera,
  «Llamada» (D-127, `llamadas.md` §11): Boni llama al móvil y pregunta en voz alta; pide que solo empiecen la
  automatización una hora, una situación suya sin señal de calendario (`call.situation`) o la mano del dueño, y que lo que dice sea fijo. La prueba:
  `packages/automations/src/people.test.ts` («AU-246 · «Por dónde» is fixed in the step…»),
  `apps/server/src/automations/ai.test.ts` («AU-246 · «Por dónde» of an «Avisar»…») y
  `e2e-boni/automations-ai.spec.ts` («AU-248 · AU-246 · «Avisar» and «Preguntar» are one step with «Acción»…» y
  «AU-246 · A-15 · an «Avisar» with «Bandeja» leaves a card…»).
- **AU-247** (F15, hecho) · La pregunta de un «Preguntar» vive en la ejecución que espera (decisión 29 del §10).
  Se contesta desde la ejecución en «Ejecuciones», con sus controles cuando el servidor dice `mayAnswer` (si no, la
  pregunta y «Solo desde un dispositivo personal», sin controles); desde su tarjeta, si «Por dónde» tiene
  «Bandeja»; y desde la notificación, que abre la ejecución. Una pregunta por llamada
  (`POST /api/agent/automations/:id/runs/:run/answer`, la acción `automations.answer`, por la política), y
  contestada en un sitio, su tarjeta acaba con ella. Quién contesta sigue la decisión 26: decide el servidor, un
  altavoz nunca, y lo escrito desde un dispositivo compartido lleva la etiqueta de fuera. La notificación de una
  pregunta es una por ejecución del paso, solo con «Notificación» en «Por dónde»: la pregunta misma, o cuántas son
  si son varias, en texto plano, recortada a 300 caracteres y con su etiqueta. La prueba:
  `packages/automations/src/people.test.ts` («AU-247 · a question's notification is one per run of the step…»),
  `apps/server/src/automations/ai.test.ts` («AU-247 · a «Preguntar»'s question lives in its run…»),
  `apps/boni-web/src/automations/client.test.ts` («AU-247 · a waiting run's question is answered by its own path…»)
  y `e2e-boni/automations-ai.spec.ts` («AU-247 · A-15 · a waiting run's questions are answered from its run…»).
  Hecho en la tarea 148, en el móvil: tocar la notificación abre la ejecución (AU-102), y una pregunta se contesta
  **con botones en la propia notificación**. Los lleva una sola pregunta, dicha entera, de «Sí o no» o con hasta tres
  opciones («Una opción» o «Una fila de…») distintas y que caben enteras en los botones (36 caracteres entre todas);
  cualquier otra solo abre su ejecución, porque nada se contesta con palabras cortadas (`noticeAsk`, `waits.ts`). Dice
  qué automatización pregunta y, si algo vino de fuera, «Viene de fuera», como su tarjeta. Para contestar el móvil
  tiene que estar desbloqueado: desde Android 12 lo pide el sistema al tocar el botón; en uno anterior lo mira la app.
  Contesta por la misma ruta y con la sesión de la app, así que las reglas son las de siempre; un dispositivo al que su
  paso no deja contestar recibe el aviso sin botones. «Avisar» sigue sin respuesta.
  Cuando falla:
  - **Límites**: tres opciones y 36 caracteres; con más, sin botones. Diez avisos por hora (A-17).
  - **Errores**: si Boni no contesta, el aviso suena otra vez, lo dice y vuelve a tener sus botones; la respuesta no se
    guarda para después, cuando quizá ya contestó en otro sitio. Sin sesión lo dice, y tocarlo abre la app para entrar.
    Una ejecución abierta sin conexión dice por qué, con «Reintentar», y aparece sola al volver la red.
  - **Conflicto**: contestada en otro sitio, caducada, cancelada o con su automatización eliminada, el aviso dice «Pregunta cerrada» y no cambia nada; un
    segundo toque mientras se envía no manda otra.
  - **Vacío**: una pregunta sin opciones no lleva botones.
  - **Móvil**: es solo del móvil. Con un servidor de antes el aviso no trae la pregunta y abre Boni.
  La prueba: `apps/server/src/reminders.test.ts` («AU-247 · a «Preguntar»'s notice carries the run it opens…»),
  `ai.test.ts` («AU-247 · the phone's notice of a question has buttons only…»), `NoticesTest.kt` y
  `e2e-boni/automations-ai.spec.ts` («AU-102 · AU-247 · it opens its run…»).
  No se construye: abrir un chat desde la notificación.
  Hecho en el segundo PR de lo que quedaba (tarea 129, 2026-12-24): en la app de escritorio, tocar el aviso de una
  pregunta abre su ejecución, y se contesta allí (`e2e-boni-desktop/automations-ai.spec.ts`, «AU-201 · AU-247 · AU-102
  · …»).
  Hecho en la tarea 402: `NoticePaintedTest.kt` dibuja el aviso del móvil en el Android 15 de Robolectric, sin
  teléfono: quién pregunta, la pregunta, «Viene de fuera», un botón por respuesta, que el sistema pide desbloquear antes
  de cada uno y qué manda. Corre donde se construye la app (`boni-android`).
- **AU-248** (F15, hecho) · «Avisar» y «Preguntar» son un paso con **Acción**, como «Colección» (decisión 29 del
  §10). «Avisar» cuenta y la ejecución sigue; «Preguntar» cuenta y espera, con «respuesta» y «sin respuesta». La
  primera vista enseña solo «Acción», el texto, «Por dónde» y, de «Preguntar», su respuesta (con sus opciones) y
  «Días de espera»; lo demás está detrás de «Añadir opción». Cambiar la acción guarda lo que las dos comparten (el
  texto, que «Preguntar» llama pregunta, «Por dónde» tal como se veía, «Dónde» y «Se ejecuta»), quita lo demás
  nombrándolo, el nombre automático sigue a la acción, y las flechas de «sin respuesta» se van con ella. La paleta
  sigue nombrando «Avisar» y «Preguntar»; «Responder» es otro paso. El motor guarda sus dos tipos y la pantalla
  cambia de uno a otro (lo no elegido: un tipo con un parámetro de acción, que pedía migrar los pasos y las
  ejecuciones guardados). La prueba: `apps/boni-web/src/automations/panel.test.ts` y `edit.test.ts` («AU-248 · …»)
  y `e2e-boni/automations-ai.spec.ts` («AU-248 · AU-246 · …»).
- **AU-126** (F14a, hecho) · «Solo si», «Para cada» y «Junto con» dejan de ser campos de todos los pasos: son
  «Si» o «Filtrar», el trabajo por fila del motor y «Combinar».
- **AU-127** (F16, hecho) · Las piezas de Boni son pasos de la categoría «Boni»: se ven, se conectan y se
  configuran con lo que hoy dejan cambiar. Por dentro siguen siendo código de Boni (decisión 3a de la tarea 103).
  En la F16: cada paso de una automatización de Boni es un tipo de la categoría «Boni», con el nombre que hoy tiene
  en su lienzo: uno por pieza (`PIECES`, `apps/server/src/pieces.ts`), y sus lectores y sus «Crear» también, para
  que lo que proponen siga siendo lo del correo.

  | Automatización de Boni | Sus pasos, en orden | Lo que deja cambiar |
  |---|---|---|
  | «Traer correo» | «Llega correo al buzón» → «Guardar en Correos» | Encenderla y apagarla |
  | «Leer correo» | «Llega un correo» → «Regla del remitente» → «Leer invitación» → «Lectora» → «Plegar hilo» → «Decisora» (su «Duda» → «Preguntar») → «Rellenadora» → «Buscar relaciones» → «Crear en la elegida» (§5.17) | Lo que dice el panel de cada paso (§5.17): las reglas de remitente; lo que busca la «Lectora», sus indicaciones, sus ejemplos y su modelo; los días de «Plegar hilo» (1 a 366); las colecciones de la «Decisora», escritas como literales (D-48); la pregunta; y el «Permiso» de cada colección en «Crear en la elegida» |
  | «Revisar instrucciones» (era «Revisar la guía»; AU-211) | «Cuando tus decisiones lo piden» → «Tus decisiones» → «Revisora» → «Medir repitiendo» → «Sugerencia» | Cada cuántas decisiones (10 a 500); cuántos casos repite (hasta 20) |
  | «Aviso del presupuesto» | «El gasto llega al aviso» → «Avisar» | El texto del aviso |

  La tabla nombra los pasos. El correo, paso por paso y con lo que enseña cada panel, está en el §5.17, que manda
  sobre lo que aquí se decía de él (dieciséis piezas con el código de hoy detrás, «Aceptar solas», la pregunta
  dentro de la «Decisora», los valores que preparaba el disparador). Convertida, la «Decisora» elige entre las
  mismas colecciones que hoy, todas (decisión 20): su panel las lista, y el dueño quita una y publica cuando quiera.
  Una pieza solo existe en una automatización de Boni (A-19 se queda): el panel de añadir no la ofrece en otra, y
  en una copia se queda marcada, no funciona y se dice. Por dentro es código de Boni, que el motor llama por un puerto (`RunDeps.boni`,
  como `RunDeps.ai` para los modelos): `packages/automations` conoce su tipo, sus parámetros y sus salidas, y no
  importa nada de una app (A-02). Una pieza no tiene celdas ni «Sí», y en «Probar» no cambia nada y dice lo que
  haría (A-19, D-43), con una excepción: «Crear en la elegida», la única que escribe datos del dueño, lleva una
  celda «Crear» por colección y pasa por P28 como un paso «Colección» (AU-250; decisión 30).
  Cambiar una automatización de Boni cambia lo que hace, nunca lo que se le permite: sus topes (una revisión al
  día, 20 casos por medida y 45 lecturas al día para medir; 150 llamadas a modelos al día y 20 por remitente al
  leer correo; un aviso al mes) están en el código, no en un parámetro (AU-253). Lo que el dueño añade a una de ellas
  con su mano en el lienzo nuevo es un paso como en cualquier otra, con sus celdas.
  La categoría tiene dos tipos más, que no son piezas y dan paso a lo que el catálogo no tiene con nombre propio
  (AU-223): «Acción de Boni», una acción de la lista de acciones (`docs/sistema.md` §4.1) elegida como literal, con
  sus argumentos; y «Lector de Boni», un lector de `READERS` sin paso propio, con su entrada. Llegan por la
  conversión o al guardar un plan (AU-143): en esta fase el panel de añadir no los ofrece, y cuando una acción gane
  su paso (los de «Página», F17) el despliegue los migra (AU-08). La prueba:
  `packages/automations/src/boni-steps.test.ts`, `apps/server/src/automations/boni.test.ts` y
  `e2e-boni-desktop/automations-before.spec.ts`.
  Hecho en E1: la categoría «Boni» del catálogo (`packages/automations/src/boni.ts`): las 16 piezas, cada una con solo
  lo que deja cambiar, más lo que le pasaba su llamada de antes (`args`, datos para su código, nunca un destino) y su
  porqué; «Acción de Boni» y «Lector de Boni»; y el puerto `RunDeps.boni`: sin él ningún paso de Boni valida, ni una
  pieza fuera de su automatización; ninguno tiene celdas ni «Sí» (`boni-steps.test.ts`). Hecho en S1: el puerto del
  servidor (`apps/server/src/automations/boni.ts`): cada unidad es un plan de un paso que hace el código, que el agente
  de la cuenta corre como un flujo en segundo plano (lo que crea, propuesto; las etiquetas de fuera, como hoy), y en
  seco con «Probar» (`boni.test.ts`). Hecho en S2b: «Leer correo», convertida, lee un correo inventado con los pasos del
  §5.17 y propone lo mismo que el flujo de antes (`apps/server/src/mail.test.ts`, «AU-224 AU-254 · …»).
  Hecho en P1 de la F16: en la app, una de Boni («De: Boni») abre cada pieza con su panel de E1 y E2
  (`AutomationMail.tsx`): «Llega un correo» dice su tope sin nada que cambiar, la «Decisora» solo sus colecciones y
  su modelo, la «Lectora» lo que busca, sus indicaciones, su modelo y sus ejemplos; en otra automatización el panel de
  añadir no tiene «Boni» y su búsqueda no encuentra ninguna pieza (`e2e-boni/automations-before.spec.ts`,
  «AU-127 · …»; sin código nuevo: ya lo hacían `BONI_CATEGORY` fuera de `PANEL_CATEGORIES` y los paneles de E2).
  Hecho el 2026-12-24 (tarea 130, lo que quedaba): los paneles de las otras tres. Cada pieza enseña solo lo que deja
  cambiar: «Cada cuántas decisiones» (10 a 500), «Cuántos casos repite» (hasta 20) y, en «Avisar», un paso como los de cualquiera, el «Texto» con sus «Acción» y «Por
  dónde»; la que tiene
  un tope lo dice en «Tope», sin nada que cambiar («45 llamadas al día», «1 sugerencia al día», «1 aviso al mes»), y la
  que no tiene nada dice «Nada que cambiar». Lo que una pieza pasa a la siguiente (`args`) no se enseña. Los topes de
  llamadas salen de la misma constante que usa el servidor (`MAIL_CAP`, `REVIEW_CAP`), y ningún paso admite un tope como
  parámetro. Un número fuera de lo que admite se dice al escribirlo, con de cuánto a cuánto («Un número entero de 10 a
  500»), y no se publica. «Duplicar» dice cuántos pasos de Boni no funcionan en la copia; la copia los guarda, marcados en rojo con
  su porqué, y no se publica mientras estén: así se ve qué hacía cada uno y qué hay que poner en su lugar. El disparador propio de Boni pasa a «Disparado por el
  usuario» (AU-220), que funciona y no se cuenta, y lo que citaba al de antes lo cita a él; el de «Aviso del
  presupuesto» pide «Gasto del mes», «Presupuesto» y «Aviso», que es lo que su texto usa (tarea 263). No elegido:
  quitarlos al copiar, que deja un lienzo con huecos y sin nada que los explique. La prueba: las de arriba,
  `apps/boni-web/src/automations/boni.test.ts`, `e2e-boni/automations-mail-panels.spec.ts` («AU-127 · …») y, en la app
  de escritorio con el servidor y un buzón inventado, `e2e-boni-desktop/automations-before.spec.ts`.
- **AU-221** (F16, hecho) · Las automatizaciones de Boni son cuatro: «Traer correo», «Leer correo», «Revisar
  instrucciones» (que junta «Revisar la guía» de hoy y el revisor de los agentes: AU-211) y «Aviso del
  presupuesto». Están en la lista con «De: Boni», se abren en el lienzo, se cambian, se prueban y se apagan, y se
  puede volver a la de Boni; no se eliminan.
  En la F16: cada una tiene sus versiones en `automation_versions` con su autor: `preset` las que trae Boni y `user`
  las que publica el dueño. «Volver al de Boni» es «Volver a esta» (AU-98) sobre la última «De Boni».
  La «De Boni» que sale con la F16 la dibuja Boni a mano en el formato nuevo (el correo, en el §5.17), con lo que
  la cuenta tenía configurado escrito en los paneles de sus pasos (AU-254). Las versiones de antes de estas cuatro
  no se traducen: las regeneraba Boni, y se quedan con su flujo para «Volver al formato anterior». La prueba
  diferencial (AU-224, AU-254) compara la nueva con el flujo de antes sobre correos inventados. Es lo primero que
  el dueño abre en el lienzo, y una traducción literal de doce pasos de lista no se lee. Un despliegue que trae una
  versión nueva de Boni la añade «De Boni», con lo que los paneles de las piezas tenían en la que corre (reglas,
  indicaciones, ejemplos, colecciones, días, modelos): cambia el dibujo, no lo que él puso. Corre si la que
  corría era de Boni o solo se distinguía de ella en esos paneles; si el dueño cambió el dibujo (añadió, quitó o
  conectó pasos), espera en «Versiones» y la lista lo dice («Boni tiene una versión nueva»). Un «Sí» sigue
  AU-188: se queda solo si la huella de su paso no cambia; si no, baja a «Preguntar». Una cuenta nueva las recibe
  ya en este formato. Apagada, no corre y lo dice donde hoy (los ajustes del correo, «Modelos»): sin «Traer
  correo» no entra correo. «Mantenimiento» (las copias cada seis horas) sigue fuera: no es una automatización. La
  prueba: `apps/server/src/automations/boni.test.ts` y `e2e-boni/automations-before.spec.ts`.
  Hecho en S2: cuál de las de Boni es una ejecución sale de dónde está guardada y de quién la hizo (`boniOf`: uno de
  los cuatro identificadores de sus flujos de antes, `BONI_STORED`, y su autor `preset`), nunca del documento: una
  automatización del dueño con ese identificador o esos pasos no es de Boni. Falta (S2b y S2c): las cuatro como
  automatizaciones con sus llamadores, «Leer correo» dibujada a mano (§5.17) y «Revisar instrucciones».
  Hecho en S2c: «Aviso del presupuesto» es la primera, convertida la primera vez que se pide (`keepBoniFlows`, al
  abrir el almacén y en cada aviso): `preset`, el flujo de antes intacto y dormido, «Volver al formato anterior» la deja
  en el motor de antes; una versión nueva de Boni sigue a la del flujo solo si la que corre es de Boni
  (`followBoniFlow`), y «Modelos» dice si está apagada por su interruptor. En «Automatizaciones» dice «De: Boni» y
  no se elimina; en el mapa, su «Avisar» sigue llegando a «Dispositivos». Su traducción de un paso se lee, así que no
  se dibuja a mano. Falta: las tres del correo (su sesión) y «Revisar instrucciones».
  Hecho en P1 de la F16: en el lienzo, la cabecera de una de Boni dice «De: Boni» (`AutomationView.boni`, por
  `boniOf`; `convert.test.ts`, «AU-221 · AU-225 · P1 …», con una convertida por `keepBoniFlows`) y su «⋯» no tiene «Eliminar»; «⋯ → Volver al de Boni» sale cuando la que corre no es de Boni y no es igual
  a la última «De Boni», y abre «Publicar» con ese documento, como «Volver a esta» (AU-98); publicada, deja de salir
  (`e2e-boni/automations-before.spec.ts`, «AU-221 · …»). Falta: lo de la S2b y la S2c de arriba. Revisión de la fase (2026-12-03, tarea 130): falta que un despliegue con una versión nueva de Boni la añada también a las dibujadas, «Leer correo» y «Revisar instrucciones»: hoy `followBoniFlow` solo sigue al «Aviso del presupuesto». Con eso faltan también: que la lista diga «Boni tiene una versión nueva» cuando el dueño cambió el dibujo; que un «Sí» baje si cambia la huella de su paso; una prueba de que una cuenta nueva las recibe ya en este formato; y que «Traer correo» apagada lo diga en los ajustes del correo.
  Hecho (tarea 187, PR del correo): `followBoniFlow` sigue también a las dibujadas. En cada despliegue, «Leer
  correo» y «Revisar instrucciones» se dibujan otra vez; el dibujo se compara normalizado (`parseAutomation`: pasos
  por id y tipo, flechas y ajustes), así que el mismo dibujo no añade versión. Uno nuevo se añade «De Boni» con los
  paneles de la que corre (por paso con el mismo id y tipo; el nombre, el de la que corre) y con `lowerYes`: un «Sí»
  se queda solo si la huella de su paso y las flechas que le llegan no cambian. Corre si la que corría era de Boni o
  tenía su mismo dibujo; si no, o si publicarla se bloquearía, espera en «Versiones» (`offerAutomationVersion`), y
  en «Automatizaciones» la columna «De» dice «Boni tiene una versión nueva» hasta que el dueño publica una
  (`boniWaiting`). Una cuenta nueva recibe las tres del correo ya en este formato en su primera mirada
  (`keepFlowCurrent`). «Traer correo» apagada no mira el buzón, y los ajustes del correo dicen por qué
  (`mail.error.fetch-off`). Pruebas: `apps/server/src/automations/mail.test.ts` («AU-221 · a deploy with a new
  drawing…») y `apps/server/src/mail.test.ts` («AU-221 · a new account gets…», «AU-221 AU-220 · «Traer correo»
  off…»). Una versión de Boni publicada sobre los paneles del dueño lleva sus «Sí» según AU-188, así que «Volver al
  de Boni» a esa versión los conserva. La prueba de P1 sigue valiendo para la versión de la conversión, que no
  lleva ninguno. Falta lo que se va con el formato de antes: la prueba diferencial y «Volver al formato anterior»
  (AU-224, AU-152).
  Hecho (tarea 130, 2026-12-30): las cuatro nacen de su dibujo (`keepBoni`) sin escribir un flujo, en una cuenta nueva
  y en una de antes, y una versión nueva de Boni las sigue igual a las cuatro. Pruebas: `models.test.ts` y `mail.test.ts`
  («AU-221 · …»).
- **AU-128** (sin fase) · Lo que sale fuera (una petición HTTP, un webhook, enviar un correo) no entra en estas
  fases: va después, en la F20 (decisión 9 del §10). Cuando entre, el destino lo escribe el dueño y nunca sale de un
  dato ni de un modelo (P2), lo que vuelve cuenta como de fuera, y las claves se guardan en el servidor sin que el
  código ni un modelo las vean.
  Su diseño es `docs/internet.md` (2026-12-30); de él está construida la primera parte, «Consultar una web» (D-120).

### 5.11 Páginas y toda la app

- **AU-130** (F17, hecho) · Cada bloque de una página tiene un identificador fijo por debajo (ya lo tiene) y un
  nombre único en su página, que se ve y se cambia en la cabecera de su panel: «Gráfica de categorías», «Calcular».
  Hoy solo los controles tienen nombre.
  En la F17: el nombre se calcula de lo que el bloque enseña (su título, su etiqueta, las primeras palabras de un texto;
  si no, su clase), y dos iguales se distinguen con un número (`blockNames`, `packages/views/src/pageShown.ts`). No se
  guarda nada nuevo en la página, y lo enlazado va por el identificador: cambiar el nombre no lo rompe.
  En el tercer PR de la F17 (2026-12-24): «Nombre» encabeza el panel de los bloques con panel y cambia lo que el bloque ya
  enseña (el título de una gráfica o una cifra, la etiqueta de un botón, el nombre de un control). Una tabla
  gana el suyo (`name`), que sale en su cabecera; vacío, vuelve a llamarse como su colección. Con otro bloque del mismo
  nombre, el panel dice cómo sale en las listas («En las listas se llama «Total 2»»). Un texto se sigue llamando por sus
  primeras palabras, y un chat, una imagen o un archivo por lo que son: no enseñan ningún nombre que cambiar. Cuando falla:
  - **Límites**: el nombre de una tabla admite 80 caracteres, y su campo no deja escribir más.
  - **Errores**: si la página no se guarda, lo dice como cualquier otro cambio y el nombre sigue escrito.
  - **Conflicto**: el de la página, bloque a bloque; vale el último guardado.
  - **Vacío**: sin nombre, el calculado. Un botón y un control no pueden estar sin él: al vaciar el campo, la página conserva el
    que tenía hasta que se escribe otro.
  - **Móvil**: igual, en su hoja. Con un servidor de antes una tabla no ofrece nombre.

  La prueba: `packages/views/src/pageFeeds.test.ts`, `e2e-boni/page-feeds.spec.ts` y `page-feeds-more.spec.ts` («AU-130 · …»).
- **AU-131** (F17, hecho) · Un bloque dice en su panel qué pasa con sus eventos: un botón «Al pulsar», un control
  «Al cambiar», la página «Al abrir». Una de las cosas que puede pasar es «Ejecutar automatización» (pantalla 9).
  En la F17, el botón: «Hace: Automatización» lista primero las que se abren a páginas y después los flujos de antes. Al
  pulsarlo el servidor lee el botón y los valores de la página guardada (D-60), empieza la ejecución y contesta en el
  momento; solo ese botón espera (I-15) y la página se sigue usando. Lo que hizo sale en un aviso con «Ver» cuando
  escribió, contestó, falló o espera una respuesta; si todo lo que hizo se ve en la página, no sale ninguno. Un control
  sin valor es «todo» en una búsqueda o en un cálculo, como en las tablas de la página, y nunca en la condición de un
  paso que escribe (lo que una búsqueda da sí llega al paso siguiente, también si escribe).
  «Filtrar» y «Si» comparan con el valor tal cual: con un control vacío no dejan pasar nada.
  Cuando falla (tarea 252): el botón empieza la automatización que tenía delante el dueño, o ninguna. La app manda qué
  automatización y con qué valores lo ve (`pressedAs`); si la página guardada dice otra cosa, el servidor no empieza nada
  (409 `page-changed`) y se dice: «la página había cambiado en otro sitio. Mírala y vuelve a pulsar». Si
  lo que cambió es suyo y sigue sin guardar (el botón o un control que pasa), lo dice así. Sin un modelo puesto, el botón sí empieza su automatización: solo fallan los pasos de IA.
  «Al cambiar» y «Al abrir» (segundo PR de la F17, 2026-12-24): el panel de un control tiene «Al cambiar», y el «⋯» de la
  página «Al abrir», cada uno con «Iniciar una automatización», sus «Valores», «Abrir», «Nueva automatización» y «Actúa
  sobre», como un botón. Se guarda en el control (`onChange`) y en la página (`onOpen`), nunca se enseña a una IA, y lo
  que empieza solo cumple D-79:
  - **Solo la mano del dueño es un evento**: que cambie el control en la página, o que la abra delante de él. Lo que ponen
    una automatización, el asistente, un enlace, «Deshacer» u otro dispositivo no empieza nada, así que ninguna se inicia a
    sí misma. No es un disparador que mire los cambios guardados: la app dice «lo he cambiado yo» y el servidor lee de la
    página guardada qué empieza y con qué valores.
  - **Una vez, no una por tecla**: la app espera a que la mano lleve 0,7 segundos quieta (`pageEvents.ts`), no empieza si el
    valor vuelve a ser el de antes ni con un año a medio escribir, y con una ejecución en marcha deja una sola pendiente, la
    de los últimos valores; dos controles que pasan valores distintos, una cada uno, una detrás de otra. El servidor corta a
    30 por minuto y automatización, y no repite una apertura si en ese minuto no ha cambiado nada; una que hace algo más que
    leer no se repite en ese minuto aunque cambien sus datos, porque los cambia ella.
  - **Con su permiso lo que hace algo más que leer**: si la versión publicada cambia sus datos, usa la IA, avisa o pregunta,
    el panel lo dice («Esta automatización usa la IA. Sin marcarlo, no se inicia.») y pide marcar «Iniciarla sin que yo
    pulse nada». El permiso es de esa automatización en ese control o esa página: elegir otra lo quita, y la copia de un
    control o de una página nace sin él. Lo comprueba el servidor al empezar y, si esperaba su turno, otra vez con la versión
    que corre (`doesAlone`), así que una que hoy solo lee y mañana escribe deja de empezar sola.

  Mientras corre, el nombre del control lleva una rueda y el control se sigue usando. Cuando falla:
  - **Límites**: pasados los 30 inicios en un minuto, «Demasiados inicios seguidos: espera un minuto».
  - **Errores**: los mismos avisos que un botón, y «No se inicia sola: falta marcarlo en su panel», con «Ver». Una
    automatización apagada no dice nada. Al abrir una página tampoco se dice nada sin conexión ni desde un dispositivo que
    no es personal. Un control quitado del que se pasaba el valor: «Valor no válido», y la página se guarda igual.
  - **Conflicto**: si ya corría por otra parte, espera a esa y empieza después; tras tres esperas lo deja y lo dice («Ya
    está en ejecución»). Un cambio que la página no ha podido guardar,
    o una página recargada antes de que empiece, no empieza nada: el cambio queda y no se inicia hasta el siguiente. El que
    no se ha podido guardar lo dice: «Mes»: sin guardar, así que no ha iniciado su automatización.
  - **Vacío**: vaciar el control también es cambiarlo; su valor es «todo», como con un botón.
  - **Sin conexión al empezar**: la página sale como la guardó el dispositivo. Si «Al abrir» se puso después en otro, la
    automatización empieza al llegar la del servidor, una vez (tarea 263).
  - **Móvil**: todo igual, con «Al abrir» en «Más». Con un servidor de antes no se ofrece nada de esto. Una app o un servidor
    anteriores no entienden una página que lo tenga y la enseñan vacía. La app de antes no guarda nada encima; el servidor de
    antes sí guardaría lo que se escriba en ella, así que antes de volver atrás se elige «Ninguna». Desde la tarea 252, una
    página que esta versión no entiende se dice y nadie escribe encima (D-80).

  La prueba: `packages/views/src/pageEvents.test.ts`, `packages/automations/src/pageControls.test.ts`,
  `apps/server/src/automations/pages.test.ts`, `apps/boni-web/src/automations/pageEvents.test.ts`,
  `e2e-boni/page-events.spec.ts` y, con la app de escritorio y el servidor de verdad,
  `e2e-boni-desktop/page-automations.spec.ts` («AU-116 · …», «AU-131 · …»).
- **AU-132** (F17, hecho) · Al elegir una automatización, el panel enseña sus «Campos que pide» y de dónde sale
  cada uno: un control de la página, por su nombre, o un valor. Debajo, «Actúa sobre» lista los bloques que esa automatización toca (calculado, AU-134), y con el botón
  seleccionado la página los marca con una línea discontinua.
  En la F17: los campos que se llaman como un control de la página salen ya rellenos con él. «Actúa sobre» y la línea
  discontinua salen de los «Mostrar en un bloque» y los «Poner valor» de la versión publicada.
  Decidido (tercer PR, 2026-12-24): los valores no llegan además todos a la vez en `$page`, como decía esta regla; se queda en
  `null`. No hace falta y sería peor:
  «Leer valores» ya da los de una página, elegida por su nombre, y los «Campos que pide» los que uno necesita; en
  cambio `$page` estaría vacío al iniciarla de otra manera («Ejecutar», una hora) y al publicar no se podría comprobar
  qué controles tiene. Es fácil de añadir si un día se echa en falta.
- **AU-133** (F17, hecho) · «Nueva automatización de esta página» la crea ya enlazada al bloque, con «La pueden
  iniciar: páginas» marcado (AU-111), y la abre en el editor. En la lista, su columna «De» dice «Página «Gastos»» y
  «Se inicia» nombra el bloque («Botón «Calcular» de «Gastos»»; si son varios, cuántos).
  En la F17: nace con un campo por cada control de la página; hasta publicarla, el botón dice «Calcular · sin publicar».
  Sin ninguna automatización que elegir, el botón se queda a medias en su panel (una página no guarda un botón que no
  nombra ninguna) hasta que se elige o se crea una.
- **AU-134** (F17, hecho) · Los pasos de «Página» actúan sobre bloques por su nombre: «Leer valores», «Poner
  valor» (en un control), «Mostrar en un bloque» (una gráfica, una cifra, una tabla o un texto reciben las filas) y
  «Abrir página». El bloque es un literal: el mapa sabe qué automatización toca qué bloque. Es la manera de que algo
  cambie porque el dueño hizo algo: pulsa «Calcular» y la gráfica cambia; pulsa «Explicar» y la respuesta de un «Agente»
  sale en un bloque de texto, como texto llano.
  En la F17: «Mostrar en un bloque» (`pageShow`), en «Actuar en una página» de «Añadir un paso». Elige la página y el
  bloque por su nombre; una gráfica o unas barras piden «Etiqueta» y «Valor», una cifra «Valor» y un texto «Texto»; una
  tabla enseña las filas. Lo que enseña se guarda junto a la página, no dentro (D-78): el último por bloque, sin entrar en
  su historial ni en «Deshacer». Se pinta encima de los datos del bloque, o debajo de las palabras de un texto, con el
  nombre de la automatización y la hora; «Con otros valores» cuando los controles que el botón pasa han cambiado desde entonces; y
  «Quitar resultado», que devuelve al bloque sus datos. «Probar» no enseña nada: el paso dice «Mostraría en «…»».
  Cuando falla:
  - **Límites**: 200 filas, 12 columnas, 500 letras por celda y 5.000 en un texto. Con más filas enseña las primeras y lo
    dice («200 de 350»); de lo demás enseña lo que cabe.
  - **Errores**: sin ningún número para una gráfica o una cifra, el paso falla y lo dice, y el botón también, con «Ver».
    Si el bloque o la página ya no están, el botón dice cuál es el problema y no empieza nada; si se quitan con la
    ejecución en marcha, falla ese paso. Con la conexión perdida a medias la ejecución sigue en el servidor y el
    resultado sale al volver a mirar la página. Un bloque que ha pasado a ser de otra clase no enseña el anterior.
  - **Conflicto**: dos ejecuciones sobre el mismo bloque dejan el resultado de la última en terminar ese paso. El botón de
    una automatización en marcha dice «Ya está en ejecución» y no empieza otra.
  - **Vacío**: sin filas el bloque queda vacío y lo dice; no se queda con el resultado de antes.
  - **Móvil**: los botones, sus paneles y los resultados van igual; el paso se ve y no se cambia (AU-74). Con un servidor
    de antes no se ofrece nada de esto y los botones de flujos siguen como estaban.

  La prueba: `packages/automations/src/pageShow.test.ts`, `packages/views/src/pageShown.test.ts`,
  `packages/store/src/pageShown.test.ts`, `apps/server/src/automations/pages.test.ts`,
  `e2e-boni/page-automations.spec.ts` y, con la app de escritorio y el servidor de verdad,
  `e2e-boni-desktop/page-automations.spec.ts` (el criterio de la fase, con un modelo de guion).

  «Leer valores» (`pageRead`) y «Poner valor» (`pageSet`), en el segundo PR de la F17 (2026-12-24). «Leer valores» elige una
  página y da una fila con lo que tiene cada control al correr el paso, un campo por control: una opción por su nombre y
  una fila por su título; uno vacío es «todo» en una búsqueda. «Poner valor» elige la página, el control por su nombre y el
  valor, fijo (con el mismo control que en la página) o citado; vacío, deja el control sin nada. Corre una vez con todas
  las filas, que siguen adelante como llegaron. Lo que pone se guarda en la página, con la etiqueta de lo que lo dio, y no
  inicia nada (D-79); lo que la página ya tuviera de fuera lo sigue siendo. No cuenta como escribir en sus datos: no
  pregunta. Cuando falla:
  - **Límites**: un texto de más de 200 caracteres no cabe en un control: el paso falla con «Ese valor no es de los que admite el control».
  - **Errores**: un valor que no es de los del control hace fallar el paso («Ese valor no es de los que admite el
    control»). Un texto que viene de fuera no se pone en un control de texto. El texto o el
    número de algo cerrado a la IA no se pone en ninguno, porque el asistente lee las páginas: «usa «Mostrar en un bloque»»
    (`set.closed`); un registro cerrado sí, que la página guarda por su id. La página o el control que ya no están son un
    problema al publicar, y un fallo del paso si se quitan después.
  - **Conflicto**: si el dueño cambió ese control después de empezar la ejecución que inició esa página, o después de que
    «Leer valores» lo leyera si la inició otra cosa, se queda como él lo dejó y el paso lo dice («Mes» se quedó como lo
    cambiaste). Lo que esté escribiendo en un control no se le quita: se guarda al salir. Con la página abierta, su Ctrl+Z
    empieza de nuevo, como cuando cambia en otro sitio.
  - **Vacío**: un control sin valor se lee como «todo»; «Valor» vacío, o una cita que no da nada, lo deja sin valor. Una
    página sin controles da una fila sin campos.
  - **«Deshacer lo que hizo»** no devuelve el control a lo de antes: deshace las filas, y un control se cambia a mano. Si
    contara, un control cambiado después impediría deshacer las filas.
  - **«Probar»** no pone nada: el paso dice «Pondría en «Mes»».
  - **Móvil**: los dos pasos se ven y no se cambian (AU-74).

  La prueba: `packages/automations/src/pageControls.test.ts`, `apps/server/src/automations/pages.test.ts`,
  `e2e-boni/page-events.spec.ts` y `e2e-boni-desktop/page-automations.spec.ts`.

  «Abrir página» (`pageOpen`), en el tercer PR de la F17 (2026-12-24), pide solo la página, por su nombre y fija. La abre la app
  que sigue la ejecución, al terminar: la del botón, el control, la página o la fila que la inició. Para llegar con un valor
  puesto, un «Poner valor» sobre esa página va antes. Abierta así no inicia lo suyo de «Al abrir» (D-79). Cuando falla:
  - **Límites**: con varios pasos «Abrir página», se abre la del último que corrió.
  - **Errores**: una página que ya no está es un problema al publicar, y un fallo del paso si se quita después.
  - **Conflicto**: si mientras tanto él se fue a otro sitio, o está escribiendo, no se le quita de delante: un aviso dice
    «Página preparada: «Detalle»», con «Abrir». La que antes pregunta algo la abre, o la ofrece, cuando él contesta, en la
    Bandeja o en «Ejecuciones», mientras siga abierta la app en la que la inició (tarea 258). La que espera su hora, o a otra
    automatización que espera o le pregunta, también, al seguir; si esperó más de diez minutos, la ofrece y no la abre
    (tarea 261). Una ejecución que nadie sigue (a una hora, o «Ejecutar» en el editor) no abre nada, y su paso dice qué
    página era, con un enlace. La página que abre una llamada (AU-112) se abre igual, al terminar la que él inició; si las
    dos abren una, la última (tarea 263).
  - **Vacío**: sin filas el paso no corre y no abre nada, como todo paso.
  - **«Probar»** no abre nada: el paso dice «Abriría «Detalle»».
  - **Móvil**: abre igual; el paso se ve y no se cambia (AU-74).

  El Mapa pinta las páginas con el filtro «Con páginas», o al poner en el centro una página o un bloque («Ver en el mapa»):
  qué bloque inicia una automatización, a cuál da datos, y qué bloque enseña, pone o abre cada una.
  La prueba: `packages/automations/src/pageFeed.test.ts` y `apps/server/src/automations/pages.test.ts` («AU-134 · …»,
  «AU-134 · AU-139 · …»), `e2e-boni/page-feeds.spec.ts`, `page-feeds-more.spec.ts` y `e2e-boni-desktop/page-automations.spec.ts`.
- **AU-135** (F17, hecho) · Un bloque de datos puede tomar sus datos «De una automatización» en vez de «De una
  colección»: la ejecuta solo para leer con los valores de la página, al abrirla y al cambiar un control, sin pulsar
  nada. Es la manera de que un bloque esté siempre al día, y solo valen para ella las automatizaciones que ni
  escriben ni llaman a un modelo: lo demás pasa cuando el dueño pulsa algo (AU-134). Un bloque usa una de las dos
  maneras: el que toma sus datos de una automatización no se ofrece en «Mostrar en un bloque». En las dos guarda lo
  último que recibió y dice de cuándo es. Medido con el volumen del dueño antes de salir (A-15).
  En la F17 (tercer PR, 2026-12-24): el panel de una gráfica, unas barras, una cifra o una tabla dice «De dónde salen los
  datos»: «Una colección» o «Una automatización», con sus «Valores» como un botón. Se guarda en el bloque (`feed`), y lo que
  tenía de su colección se queda debajo: al volver, está como estaba. Se ofrecen las abiertas a páginas que solo leen:
  ni escriben, ni usan la IA, ni avisan ni preguntan, ni actúan sobre una página (`onlyReads`); el servidor lo mira otra vez, con
  la versión publicada, cuando le toca a cada ejecución (D-81). El bloque enseña las filas con las que acaba la ejecución. La app pide los
  datos al abrir la página, 0,25 segundos después de cambiar un control y cuando cambian sus datos, también en otro sitio
  (A-63: solo los de los bloques cuya automatización lee lo que cambió); una página sin estos bloques no pide nada. No es
  una ejecución de «Ejecuciones» ni escribe nada en sus datos: el resultado se guarda junto a la página (D-78). Lo mismo pedido dos veces, sin nada cambiado, se calcula una vez por minuto. Con 3.000 movimientos y 12
  bloques, todos a la vez, 0,4 segundos de procesador (la prueba no deja pasar de 1,5). Cuando falla:
  - **Límites**: 12 bloques así por página; los demás dicen «Máximo 12 bloques por página con datos de automatizaciones». Una
    página espera 25 segundos: lo que no llega dice «Tiempo de espera agotado: sin datos nuevos» y sale la próxima vez.
  - **Errores**: el bloque se queda con lo último que recibió, con su hora, y dice debajo qué pasa: apagada, sin publicar, que ya
    no existe, que ya no solo lee, o en qué paso falló. Sin conexión, lo mismo. Si lo que falla es pedirlos otra vez
    por un cambio en otro sitio, no dice nada: se queda como estaba y se piden más tarde (A-63).
  - **Conflicto**: un cambio mientras se calcula se pide después, y vale el último. Lo que un botón enseña en otro bloque
    se pinta sin esperar a estos datos. Un paso «Mostrar en un bloque» que ya
    apuntaba a ese bloque deja de poder publicarse o iniciarse, y el panel lo avisa antes («Calcular ya no podrá mostrar
    nada en este bloque»); lo que ese paso hubiera enseñado se pierde.
  - **Vacío**: sin filas, el bloque vacío, y no lo de antes. Un control vacío es «todo».
  - **Móvil**: igual. Un dispositivo que no es personal ve lo que ya puede ver y «Solo se actualiza en tus equipos
    personales». Con un servidor de antes no se ofrece. Una app o un servidor de antes no entienden una página con un bloque
    así, ni con una tabla con nombre (D-80): antes de volver atrás se elige «Una colección» y se vacía el nombre.

  La prueba: `packages/views/src/pageFeeds.test.ts`, `packages/automations/src/pageFeed.test.ts`,
  `apps/server/src/automations/pages.test.ts` («AU-135 · …», y los tiempos en «A-15 · AU-135 · …»),
  `e2e-boni/page-feeds.spec.ts`, `page-feeds-more.spec.ts` y `e2e-boni-desktop/page-automations.spec.ts`.
- **AU-136** (F17, hecho) · El «formulario» del ejemplo del dueño son controles de una página y un botón. No hay
  otro constructor de formularios.
  La prueba: `e2e-boni-desktop/page-automations.spec.ts` («AU-136 · …»).
- **AU-137** (F16, hecho) · El chat de una página es una automatización: «Mensaje de chat» → «Agente» →
  «Responder», con las colecciones que la página enseña como conexiones (D-61 y D-62 se quedan).
  En la F16: el bloque «Chat» sigue nombrando el mismo identificador, que ahora es el de una automatización, y su
  panel dice lo de siempre con «Abrir la automatización». «Mensaje de chat» guarda lo que hoy guarda el disparador
  «Chat»: la página, la bienvenida y hasta seis botones de arranque. El «Agente» nace con las colecciones que la
  página enseña como conexiones solo con «Leer» (AU-43), y tiene una conexión más, «Esta página», que solo existe con
  este disparador y deja lo que el chat de hoy: leer sus cifras (calculadas por código, D-62), poner un valor en un
  control suyo (P27, se deshace) y añadir un bloque, que se pregunta. En un «Agente» que empieza en «Mensaje de chat»
  las celdas de escribir ofrecen «No» y «Preguntar», nunca «Sí»: lo que el chat quiere escribir es una tarjeta en esa
  conversación, que solo acepta su mano en un dispositivo personal (P4 y P26 no cambian), y un mensaje, que puede
  llevar texto pegado de fuera, no llega a escribir solo. Lo comprueba el servidor al publicar y al correr, no el
  desplegable. Cada mensaje es una ejecución, con su fila en «Ejecuciones», y «Responder» es el mensaje que se ve,
  como texto llano. La conversación, sus mensajes y su memoria siguen donde están (`docs/conversacion.md`): la
  automatización recibe en `$chat` los últimos mensajes de ese chat, marcados como lo que son. Solo el chat de una
  página es una automatización; la conversación con el asistente no (decisión 19). La prueba:
  `apps/server/src/automations/chat.test.ts` y `e2e-boni/automations-before.spec.ts`.
  Hecho en S2c (parte B1): en una automatización que empieza en «Mensaje de chat» ningún paso escribe con «Sí», ni
  el «Agente» ni otro: al publicar, cada «Sí» de una celda o de un «Permiso» es `connection.notAllowed` («En el chat
  de una página nada se escribe con «Sí»: pon «Preguntar»») y la publicación no sale; al correr, el servidor no lee
  ninguno (`consentIn`), así que una versión que lo tuviera propone (P28), y una ejecución ni siquiera la corre (su
  validación la para); vale también con otro disparador además del chat (A-46). Fuera del chat nada cambia. Un mensaje
  empieza su ejecución con la fila `message`, `page` y `values` (`chatStart`), el mensaje con la etiqueta que le pone
  el servidor y cada valor de la página con la suya. El traductor convierte el «Agente» de un chat de antes en un
  «Agente» con sus instrucciones, que lee las colecciones de su página solo si antes podía leerlas y no escribe
  ninguna, y un «Responder» con su texto; cualquier otra acción (una de escribir, una que no conoce) se dice y la
  conversión no queda completa.
  Hecho en S2c (parte B2): «Esta página» es una opción del «Agente» («Añadir opción»), con lo que deja: «Leer sus
  cifras», «Poner un valor en un control», «Añadir un bloque»; solo bajo «Mensaje de chat» (`agent.page.notChat`).
  La página es la que nombra el disparador de la versión guardada, y la ejecución la trae en su fila: el servidor ata
  a ella el puerto de la página y la política (P26), y una llamada de otra página, de una capacidad que el paso no da
  o con un bloque de una colección que la página no enseña se rechaza; ni el mensaje ni el modelo nombran página. Las
  cifras las calcula el código, como en la pantalla. Un valor y un bloque se proponen en la propuesta única de la
  ejecución (P28), con las etiquetas de lo que llevan; aceptar, solo en un dispositivo personal, los guarda en la
  misma transacción que las filas y con el id de la ejecución, y «Deshacer lo que hizo» los quita con ella. Esto es la
  lectura estrecha de «poner un valor… (P27, se deshace)»: que un valor vaya solo es del dueño, y se cambia en un único
  sitio (`PAGE_ALONE` de `apps/server/src/automations/policy.ts`). El traductor convierte las acciones de página de un
  chat de antes en esas capacidades, solo las que tenía, y «Lo que cambia» dice «pageValueAsks» si ponía un valor. Todo
  chat de una página sigue en el motor de antes («chat» en la conversión) hasta el cambio. La prueba:
  `apps/server/src/automations/page.test.ts` y `packages/automations/src/page.test.ts`.
  Hecho en S2c (el cambio, parte 1): la conversión ya no deja fuera un chat por serlo; un chat convertido es su
  automatización, y su mensaje va por la versión publicada (`apps/server/src/automations/chatTurn.ts`): la
  automatización es la que nombra la conversación guardada y la página la de su «Mensaje de chat» con un bloque
  «Chat» que la nombra, nunca lo que diga la petición. Cada mensaje es una ejecución que corre con la mano que lo
  mandó (un dispositivo compartido lo manda como voz de ambiente: el modelo no lo lee) y lleva en `$chat` los últimos
  diez mensajes de ese chat, con su etiqueta; el turno guarda el id de su ejecución y quién escribió su mensaje.
  Las palabras de un mensaje que no escribió él en un dispositivo personal (uno compartido, o uno guardado por el motor
  de antes, que no dice de quién era) no entran en `$chat`: su línea y su respuesta sí. Una sola etiqueta para toda la
  lista no podría dejarlas como ambiente junto a la respuesta de un modelo (`join` se queda con «model», que el
  planificador lee); ninguna cuenta como un «Sí» (A-46). Si la ejecución espera una respuesta, el mensaje sigue con la
  etiqueta con la que se escribió, leída de su turno: quien contesta no la sube (lo de un dispositivo compartido sigue
  siendo de ambiente aunque conteste uno personal; sin turno, va como de fuera). Lo que pide es la tarjeta de
  siempre en el chat, la propuesta única de la ejecución: «Sí» la acepta solo desde un dispositivo personal, «No» la
  rechaza, y se deshace con la ejecución. Las referencias a colecciones dentro de un bloque pasan por P26 y el texto
  de fuera o de ambiente sigue sin poder escribir solo. El panel del bloque dice lo que dice la versión publicada,
  «Abrir la automatización» y no deja cambiarlo (`flow-converted`); el chat sale en la lista de automatizaciones; la
  tarjeta de la Bandeja dice «Mes en «Ventas»» o «Un bloque nuevo en «Ventas»» y lo cuenta por la página. El
  «Responder» del traductor cita el texto del «Agente» como expresión (antes quedaba la plantilla literal). Límite
  de esta parte: un chat cuyo «Agente» tiene «Leer sus cifras» (los chats por defecto lo tienen) sigue en el motor de
  antes (`chat:pages.figures`, `laterPhase`), y un chat creado con el servidor en marcha se convierte al arrancar.
  `pageValueAsks` no tiene palabras porque la app aún no enseña «Lo que cambia» en ningún sitio. La prueba:
  `apps/server/src/automations/page.test.ts`, `apps/server/src/automations/convert.test.ts`,
  `packages/agent/test/conversations.test.ts` (los turnos de una conversación leídos por una consulta, lo mismo que
  antes) y `apps/boni-web/src/automations/runs.test.ts`.
  Hecho en S2c (el cambio, parte 2): las cifras las pinta el código (D-62). En un «Agente» que empieza en «Mensaje
  de chat», «Texto» es una plantilla: sus palabras con `{a}`…`{d}` donde va cada cifra, y cada cifra llega por
  referencia a lo que dio una herramienta («Leer sus cifras» o una consulta); la cifra de un bloque lleva las filas que
  es. Un dígito escrito por el modelo, en sus palabras o en un hueco, se rechaza (`number-not-computed`), se le pide
  otra vez una sola vez, y luego el paso falla: al chat no llega nada de él. «Responder» pinta la plantilla con sus
  cifras, cada una con su etiqueta y sus filas, y el turno las guarda así. Por eso los chats que leen sus cifras ya se
  convierten (`chat:pages.figures` ya no existe), y un chat creado con el servidor en marcha se convierte con su
  primer mensaje, como los demás al abrir el almacén. La prueba: `apps/server/src/automations/page.test.ts`
  («AU-137 D-62 · …», «AU-137 · a chat made while the server runs …») y
  `packages/agent/test/automation-ai.test.ts` («AU-137 D-62 · …»). La etiqueta de una cifra junta la del modelo,
  que eligió con qué argumentos llamar: más estricta, nunca menos.
  Hecho el 2026-12-24 (tarea 130): la prueba en la app, con el servidor de mentira y con el de verdad: un mensaje
  escrito en el bloque «Chat» inicia su automatización, la respuesta se lee como texto llano en la conversación y su
  ejecución está en «Ejecuciones» de la automatización que abre el bloque (`e2e-boni/automations-before.spec.ts` y
  `e2e-boni-desktop/automations-before.spec.ts`, «AU-137 · …»). Lo que encontró: al panel del bloque, donde está
  «Abrir la automatización», solo se llegaba al añadirlo; ahora tiene «Modificar…» en su asa, como los demás, y lee el
  chat cada vez que se abre (uno recién creado pasa a ser una automatización con su primer mensaje).
  Hecho el 2026-12-30 (tarea 361): **el chat de una página es para algo concreto** (D-113), y se dice y se cambia en la
  propia página, también después de usarlo.
  - **Al ponerlo**, lo primero que enseña el bloque es «¿Para qué es este chat?», con un ejemplo, y su nombre. Lo que se
    escribe son las «Instrucciones» de su «Agente». «Ahora no» lo deja sin ellas: el bloque dice que aún no tiene
    instrucciones, ofrece «Decir para qué es», y contesta igual, como los que ya había (los de antes nacieron con las de
    Boni, que no cuentan como dichas).
  - **Su nombre** es el de la automatización: sale en la cabecera del bloque y sobre la barra de su conversación.
  - **Su panel** («Cambiar este chat» en la cabecera, o «Modificar…» en el asa) tiene el nombre, para qué es, la
    bienvenida, hasta seis botones, lo que puede ver (las filas de cada colección que enseña la página: «No la lee», «La lee»
    o «La lee y propone añadir o cambiar»; las cifras de los bloques van con «Leer sus cifras», también las de una que no
    lee) y lo que puede hacer en la página (leer sus cifras, proponer un valor, proponer un bloque).
    «Guardar» publica una versión nueva sobre la que corre, con solo eso cambiado, por las mismas comprobaciones que
    «Publicar» (`publishDoc`), y pone lo mismo en el borrador; lo que el borrador tuviera sin publicar sigue sin
    publicar. La versión y el borrador se guardan juntos, o ninguno. Nada de aquí puede ser un «Sí» (A-46), y una
    colección que la página no enseña no se puede dar (P26): si ya la leía, porque se le dio en el editor, solo se puede
    dejar igual o quitar.
  - **Una colección cerrada a la IA** (AU-166) no se conecta al poner el chat, sale como «Cerrada a la IA: no la lee», sin
    nada que elegir, y si se cerró después el siguiente «Guardar» la suelta: con ella no se podría publicar.
  - **Lo que el panel no sabe decir es del editor** y no se toca: los límites por campo o por fila de una colección salen
    como «Lo que dice su automatización»; unas instrucciones con datos (`{{ … }}`), o dos «Agente», se cambian allí.
  - **Las normas de Boni para una página** (`PAGE_PROMPT`, `packages/agent/src/rounds.ts`) van aparte de las instrucciones,
    iguales para todos los chats que pueden hacer algo en su página (con las tres cosas quitadas no van, ni la página): qué hace cada herramienta de la página, que una cifra se cita y nunca se escribe, y que un
    cambio está propuesto y no hecho hasta el «Sí». Con ellas el modelo recibe lo que la página enseña, bloque a bloque, por
    su id y sin sus cifras, y los controles por su nombre (`PagePort.shows`), cada parte con su etiqueta: un título de fuera
    va como referencia y no tapa el bloque. En una página de más de 100 bloques van primero los que cuentan o cambian algo, y
    se dice cuántos quedan fuera. Antes no lo recibía, así que no podía saber qué bloque pedir. No está
    probado con un modelo de verdad.

  Cuando falla (el chat en su bloque y en su panel):
  - **Límites**: nombre 80 caracteres, instrucciones 4.000, bienvenida 400, seis botones de 40 y 300. Pasado uno, su caja
    dice cuántos lleva y «Guardar» no se puede pulsar: nada se corta.
  - **Errores**: si el servidor no lo guarda, o no hay conexión, lo dice y lo escrito sigue ahí. Si a la automatización le
    falta algo para publicarse, lo dice y se abre desde el panel. Si su borrador tiene sin publicar un cambio en lo mismo, no lo pisa: lo dice y
    no guarda nada. Desde un dispositivo que no es personal no se cambia.
  - **Conflicto**: cambiado en otra pestaña o en el editor, «Guardar» no pisa nada, aunque el panel se cierre y se
    vuelva a abrir entre medias (lo escrito recuerda sobre qué versión se empezó): lo dice, enseña lo que dice ahora y deja
    lo escrito aquí, que el siguiente «Guardar» pone encima. La pregunta del bloque sigue ahí con lo escrito. Solo se manda lo que se ha
    tocado.
  - **Vacío**: sin instrucciones, lo de arriba; sin bienvenida, el bloque enseña para qué es; un botón con las dos cajas
    vacías no se guarda, y con una sola no deja guardar. Mientras falte algo, lo dice sobre «Guardar».
  - **Recarga y cierre**: cerrar el panel (Esc) no pierde lo escrito, vuelve al abrirlo; al recargar, el navegador pregunta
    (no si el bloque ya no está en la página abierta).
  - **Móvil**: igual, con el panel como hoja. Con un servidor de antes, el panel solo lleva a la automatización.

  La prueba: `apps/server/src/automations/chatSettings.test.ts`, `apps/server/src/automations/page.test.ts` («AU-137 D-62 ·
  the model of a page's chat is told…»), `apps/boni-web/src/core/pageChatEdit.test.ts` y `e2e-boni/page-chat.spec.ts`.
- **AU-222** (F16, hecho) · Dentro de una conversación, lo que una automatización pregunta y lo que responde se
  ve en esa conversación. Un «Preguntar» de una ejecución que empezó en un chat (el de una página, o el asistente al
  ejecutarla) es una tarjeta en ese chat y no una fila de la Bandeja (lo que AU-42 dejó para esta fase), con las
  respuestas que AU-125 dejó: un número, una fecha y «una fila de…» una colección, además de las que ya hay, y «Un
  archivo», que solo se puede pedir en una conversación. La
  ejecución espera como espera hoy (AU-42), y una respuesta que llega tarde se trata igual. «Responder» gana «Se ve
  como», detrás de «Añadir opción» (AU-75): Texto, Número, Lista, Tabla o Gráfica, los componentes de hoy, que pinta
  el código con lo que le llega y nunca un modelo (A-01). En un «Agente» de un chat, «Memoria» (AU-58) es cuántos
  mensajes de ese chat recibe (de 0 a 20). Fuera de un chat, «Responder» sigue siendo lo que la ejecución devuelve
  (AU-202). La prueba: la de abajo.
  Hecho en S2c (el cambio, parte 2), para el chat de una página: su «Preguntar» es la tarjeta del turno en ese chat,
  solo con sus propios controles (sin «Otra…» ni «Nueva…»), y no una fila de la Bandeja ni un aviso; se contesta
  por la ruta de siempre de las preguntas del chat, la ejecución sigue y el turno añade la pregunta con su respuesta
  y lo que la ejecución dijo después; una respuesta tardía es `run-expired`. Si la pregunta se contesta lejos de su tarjeta (en «Ejecuciones»), o la
  ejecución se cancela o caduca, el turno del chat deja de esperar y dice cómo acabó, con lo que la ejecución
  respondió. **Eliminar la conversación** (tarea 267, 2026-12-24; `deletedChats.ts`) no cancela la ejecución, porque
  borrar lo dicho no deshace nada: lo que preguntaba allí pasa a la Bandeja, y el aviso lo dice. Pasa sin notificación y
  también si su «Por dónde» no tiene la Bandeja, porque no queda otro sitio donde se vea; lo que pregunte después va por su
  «Por dónde», como fuera de un chat. «Un archivo» se contesta también allí: su tarjeta de la Bandeja y la pregunta en
  «Ejecuciones» suben el archivo como la del chat (tarea 275, 2026-12-24), porque borrada la conversación para siempre no
  quedaba dónde darlo.
  Restaurada, cada turno que esperaba sale como está su ejecución en ese momento; lo que contestó mientras tanto está en
  «Ejecuciones». Si la pregunta sigue sin respuesta está en los dos sitios, y contestarla en uno la quita del otro.
  Cuando falla (eliminar una conversación con una pregunta):
  - **Límites**: ninguno nuevo; la pregunta espera hasta el día que ya tenía.
  - **Errores**: si el servidor no la elimina, la conversación sigue en su sitio y nada pasa a la Bandeja. Un archivo que
    no sube, o que el servidor no acepta como respuesta, lo dice y la pregunta sigue esperando.
  - **Conflicto**: contestada antes en otro dispositivo, no pasa nada a la Bandeja; eliminada dos veces, hay una sola tarjeta.
  - **Vacío**: sin ninguna pregunta, el aviso es el de siempre.
  - **Móvil**: igual, con el aviso en varias líneas y «Deshacer» a la vista.
  Es del chat la ejecución que empezó en su «Mensaje de chat», no otra de la misma automatización: la que
  se lanza a mano responde como fuera de un chat. Si el dispositivo no puede contestarla
  (una pregunta personal en uno compartido) no sale la tarjeta, ni en el turno ni al volver a abrir el chat de la página
  (tarea 275). «Preguntar» gana «Un número» y «Una fecha», también
  en la Bandeja, en «Ejecuciones» y en el panel de «Probar». «Se ve como» (Texto, Número, Lista, Tabla, Gráfica) lo
  pinta el código: «Número» es el número de «Respuesta», con las filas que es cuando es la cifra de un bloque (y si no
  es un número el paso falla, `reply.notNumber`); «Lista», «Tabla» y «Gráfica» son las filas que llegan, como mucho
  200, con «Respuesta» de título (la gráfica: el primer texto de cada fila es su etiqueta y el primer número su
  valor); el chat guarda lo que el código pintó. En un chat, un «Agente» que responde con «Campos» no escribe cifras
  suyas en un campo de número o de texto: van por referencia a lo que dio una herramienta
  (`number-not-computed`). «Memoria» (nace en 10) es cuántos mensajes del chat llegan en `$chat`: 0 no manda ninguno; fuera de
  «Mensaje de chat» es un problema (`agent.memory.notChat`). El traductor convierte `ask` de número y fecha y `reply`
  de número solo. La prueba: `apps/server/src/automations/page.test.ts` («AU-137 A-46 AU-222 · …», «AU-222 · …»),
  `packages/automations/src/chat.test.ts` y `page.test.ts` («AU-222 · …»), `packages/agent/test/automation-ai.test.ts`
  («AU-222 · …»), `apps/boni-web/src/automations/client.test.ts`, y en la app `e2e-boni/agent.spec.ts` y
  `e2e-boni/automations-ai.spec.ts` («AU-222 · …»).
  Decidido el 2026-12-02: las seis elecciones que S2c dejó abiertas se quedan como están (las de
  los PR 554 y 555); en cada una, la que no se eligió:
  - La etiqueta de una cifra junta la del modelo (AU-137). No elegida: solo la de la herramienta, con la que una
    suma «Total: 1.240 €» se leería como dato suyo aunque el modelo eligió los argumentos.
  - «Número» con filas: las da la primera cifra cuyo valor es el de «Respuesta». No elegida: solo la primera cifra
    citada, sea cual sea su valor.
  - «Gráfica»: el primer campo de texto es la etiqueta y el primer número el valor. No elegida: una opción para
    elegir el campo, otra cosa más en el panel. Cambiado en la tarea 185 (abajo): un año salía como cantidad.
  - En un chat, «Campos» rechaza las cifras del modelo también en un campo de texto, no en una fecha. No elegida:
    guardar solo los campos de número, con lo que «Van 42» llegaría al chat como texto.
  - Un turno acabado desde «Ejecuciones» no enseña el texto de la respuesta dada allí, solo lo que la ejecución dijo
    después. No elegida: leerla de la espera de la ejecución y enseñarla también.
  - El traductor convierte solo un `reply` de número solo; los de lista, tabla y gráfica siguen sin paso y lo dicen
    en «Lo que cambia». No elegida: «Se ve como: Lista» sobre las filas que arma el plan, cuando un plan las dé así.
  Hecho en la tarea 130 (lo que quedaba de AU-222): «Preguntar» gana «Una fila de…», con «Colección»: ofrece las
  filas de esa colección que le llegan al paso, cada una una vez y como mucho 50 (`ASK_LIMITS.rows`), por su título
  y con la etiqueta de lo que la trajo; la respuesta es el identificador de la fila elegida. Si le llegan filas pero
  ninguna de esa colección, el paso falla antes de preguntar (`ask.noRows`); si no le llega ninguna, como todo paso,
  no corre y no pregunta nada. Se contesta en el chat, en la Bandeja, en «Ejecuciones» y
  en el panel de «Probar». «Un archivo» solo se puede pedir en una automatización que empieza en «Mensaje de chat»:
  en otra es un problema que impide publicarla (`ask.file.notChat`) y en «Probar» el paso falla
  (`ask.fileNotChat`); en el chat su tarjeta sube el archivo, que queda en «Archivos», y la respuesta es su fila;
  otra fila que no es uno de sus archivos no vale. En «Ejecuciones» y en la Bandeja se sube igual (tarea 275). La
  prueba: `packages/automations/src/people.test.ts` y `apps/server/src/automations/page.test.ts` («AU-222 · …»).
  Hecho después, en la misma tarea: el traductor convierte `ask` de archivo en el plan de un chat de página
  («Preguntar: Un archivo»; en un turno u otro flujo sigue siendo del turno, `turnOnly`), y `reply` de lista, tabla
  y gráfica cuando son las filas que encontró una consulta justo antes (`$q`, o en la gráfica `$q.campo` para la
  etiqueta y el valor, de la misma consulta): «Responder» con su «Se ve como», el pie como «Respuesta», todas las
  filas, y un «Editar» delante que copia por su cita los campos que enseña, en su orden, cada uno con su etiqueta
  (AU-162), la etiqueta de la gráfica antes que su valor. Sin paso, y dicho así (`notExpressible`): otra lista, las
  filas de una consulta que no es la de justo antes, una sin pie (la «Respuesta» de «Responder» es obligatoria),
  los grupos de una lista, la línea o la unidad de una gráfica y unos campos que no son claves. Un turno con una
  de esas respuestas sigue en el motor de antes (`reader`): las filas del motor nuevo no llevan los nombres de las
  opciones ni el id que la de antes enseña. La prueba:
  `packages/agent/test/plan-to-automation.test.ts` («AU-222 · …») y `apps/server/src/automations/turn.test.ts`.
  Hecho en la tarea 185: con «Gráfica», «Responder» enseña debajo de «Se ve como» dos campos de las filas que llegan,
  «Etiqueta» y «Valor». La etiqueta puede ser un número: una tabla de años e importes pinta los importes por año. Sin
  elegir dicen lo que hace el código, «Primer texto» y «Primer número», así que una gráfica de antes se ve igual y
  sigue valiendo; si solo se elige uno, el otro sale de los demás campos. Son fijos, nunca una expresión, y se van si
  «Se ve como» deja de ser «Gráfica». El traductor escribe los dos al convertir una gráfica (en un turno no: la pinta
  su plan). Cuando falla:
  - **Límites**: las de toda gráfica, 200 filas y 40 barras; un campo elegido se guarda aunque pase de los 12 de una fila.
  - **Errores**: un campo que ninguna fila trae es un problema al publicar (`field.unknown`) si el borrador sabe qué
    filas llegan, y si no, el chat enseña «Respuesta» sola. Una fila sin etiqueta o sin número en el valor no se pinta.
  - **Conflicto**: el del borrador, «Cambiada en otro sitio»; una respuesta ya dada se queda como se pintó.
  - **Vacío**: sin filas, «Respuesta» sola. Si el borrador no sabe qué campos llegan, se escribe su clave en una línea
    que dice «Primer texto» o «Primer número» mientras está vacía.
  - **Móvil**: los dos se ven y no se cambian, como todo paso (AU-74).

  La prueba: `packages/automations/src/chat.test.ts`, `apps/server/src/automations/page.test.ts`,
  `e2e-boni/automations-ai.spec.ts` y `e2e-boni/agent.spec.ts` («AU-222 · …»).
  Desde la F18 (2026-12-24), el «Preguntar» de una automatización que ejecutó el asistente sale también en su conversación
  (AU-142).
- **AU-138** (F17, hecho) · En una tabla, el menú de una fila ofrece «Ejecutar automatización con esta fila»
  para las que piden una fila de esa colección y se dejan iniciar desde páginas (AU-111).
  En la F17 (tercer PR, 2026-12-24): un «Campo que pide» puede ser «Fila de una colección», y su valor es la fila misma, no su
  título: el paso «Leer» de «Colección» la abre. En el menú de una fila, «Ejecutar automatización…» lista las que piden una
  de su colección, y «Nueva automatización» hace una que ya la pide y la lee. Si pide algo más, se escribe allí mismo antes de
  «Ejecutar». Vale en toda tabla de sus colecciones, dentro o fuera de una página, y un botón también puede pasar la fila
  que tiene un control. Cuando falla:
  - **Límites**: de una en una; con varias filas marcadas el menú es el de siempre.
  - **Errores**: los de un botón (apagada, sin conexión), y «La fila ya no existe» si se fue o es de otra colección. Lo que
    acaba de escribir en la fila se guarda antes de empezar; si no se pudo guardar, no empieza y lo dice (tarea 258).
  - **Conflicto**: en marcha ya, «Ya está en ejecución», y no empieza otra.
  - **Vacío**: sin ninguna, solo «Nueva automatización».
  - **Móvil**: en la hoja que sale al mantener pulsada la fila, si hay alguna que ejecutar; allí no se crean (AU-74). Con un
    servidor de antes no sale.

  La prueba: `apps/server/src/automations/pages.test.ts` («AU-138 · …»), `apps/boni-web/src/core/pageLinks.test.ts`,
  `e2e-boni/page-feeds.spec.ts`, `page-feeds-more.spec.ts` y `e2e-boni-desktop/page-automations.spec.ts`.
- **AU-139** (F17, hecho) · Qué puede iniciar una automatización y sobre qué puede actuar sale de un solo
  registro de la app, del que leen el editor, el mapa, el asistente y el MCP. Un elemento nuevo de la app se apunta
  ahí y ya se puede automatizar: así el concepto llega a todo.
  En la F17 (tercer PR, 2026-12-24), lo de las páginas sale de dos listas: qué usa una automatización en una página
  (`pageUsesOf`, `packages/views/src/pageUses.ts`) y qué hace una automatización en ellas (`pageActsOf`,
  `packages/automations/src/pageActs.ts`). De ellas leen «Se inicia», «La inician desde tus páginas», «Actúa sobre», el Mapa y
  la app que sigue una ejecución, y una prueba compara la segunda con el catálogo de pasos.
  En la F18 (2026-12-24), lo que no es de páginas tiene también su lista: qué puede iniciar una automatización (`STARTERS`,
  `packages/automations/src/starts.ts`: su mano, sus páginas, otra automatización, el asistente, su hora, un fallo, un cambio
  de una colección, un archivo, un correo, un chat y lo de las de Boni), y una prueba la compara con los disparadores del catálogo y con las opciones de «La pueden
  iniciar»: uno nuevo que no se apunte ahí la hace fallar. El servidor junta las tres por automatización publicada (`linksOf`,
  `apps/server/src/automations/starts.ts`), y de ahí leen el asistente («starts», las clases, sin ninguna página ni sobre qué
  actúa: para ejecutarla no le hace falta), el MCP
  (`automations_describe`: además qué página, control, automatización o colección la inicia y sobre qué actúa, por su id y su
  clave, nunca por un título, que puede venir de fuera) y «Se inicia». El Mapa dibuja sus flechas con las mismas listas
  (`startersOf`, `pageUsesOf`, `pageActsOf`).
  La prueba: `packages/views/src/pageFeeds.test.ts`, `packages/automations/src/pageFeed.test.ts` y `starts.test.ts`,
  `apps/server/src/automations/pages.test.ts` y `assistantRuns.test.ts` («AU-139 · …»).

Lo que entra en ese registro con estas fases, y lo que no:

| Elemento de la app | Inicia una automatización | Le da valores | Una automatización actúa sobre él | Fase |
|---|---|---|---|---|
| Botón de una página | «Al pulsar» | Los «Campos que pide», de los controles | — | F17 |
| Control de una página (el «formulario») | «Al cambiar» | Su valor; todos, con «Leer valores» | «Leer valores», «Poner valor» | F17 |
| Página | «Al abrir» | Los «Campos que pide», de los controles | «Abrir página» | F17 |
| Gráfica, cifra, tabla o texto de una página | — | — | «Mostrar en un bloque»; o toma sus datos «De una automatización» | F17 |
| Fila de una tabla | «Ejecutar automatización con esta fila» | La fila | Los pasos «Colección» | F17 |
| Chat de una página | «Mensaje de chat» | El mensaje y los valores de la página | «Responder» | F16 |
| Colección (también lo que sale en el calendario: sus tareas y eventos son filas) | «Cuando cambia una colección», «Al subir un archivo» | La fila, con su antes y su después | Los pasos «Colección» y las conexiones | F14a; los disparadores, F18 |
| La conversación | El asistente ejecuta las que lo permiten | Los «Campos que pide» | «Responder»; un plan se guarda como automatización | F16, F18 |
| La Bandeja y los avisos | — | — | «Preguntar», «Avisar» y las propuestas de una conexión | F15 |
| El correo | «Llega un correo» | Lo que leen sus lectores | — (enviar un correo es salir fuera: AU-128) | F16 |
| El reloj | «Programada» | La fecha | «Esperar» | F14d, F18 |
| Otra automatización | «Llamar automatización», «Falla una automatización» | Sus campos; lo que devuelve | — | F18 |

Fuera, sin fase: la app Boni Calendar (sus eventos entran como filas, pero no tiene bloques ni botones que inicien
nada), los ajustes de Boni y lo que está fuera de Boni (decisión 9 del §10).

### 5.12 La conversación, la IA que propone, el MCP y los paquetes

- **AU-140** (F16, hecho) · Un modelo nunca activa ni cambia una automatización: propone un borrador que el dueño
  abre en el lienzo y publica o no (P19, A-10).
  En la F16: en un turno, el asistente propone con dos acciones de la lista, `automations.create` y
  `automations.edit` (A-35), que sustituyen a `flows.save` y a «Activar» de la tarjeta de hoy. La propuesta es una
  tarjeta inerte en la conversación: el nombre, sus pasos en palabras y «Lo que podrá hacer» (AU-182), ya validada y
  probada en seco. Aceptarla, con su mano en un dispositivo personal, crea un **borrador** con cada «Sí» bajado a
  «Preguntar» (`lowerYes`, AU-188) y lo abre en el lienzo: ni publicado ni encendido. Una propuesta de cambio sobre
  un borrador que cambió desde entonces dice «Caducada». Ejecutar una automatización desde un turno es
  `automations.run`, con confirmación (P8) y solo si lo permite (AU-142); `flows.run` queda para los flujos sin convertir. Los botones de página con «Hace: Flujo» siguen pulsándose igual, por el mismo
  identificador. La prueba: `apps/server/src/automations/assistant.test.ts` y `e2e-boni/automations-before.spec.ts`.
  Hecho en C1b: `automations.create` y `automations.edit` son acciones de efecto `flow_save` (un turno propone, P19)
  y el servidor guarda su documento: el suyo, nunca el de la petición, con cada «Sí» bajado y pasado por
  `keepOwnModels`; uno que nombra una colección cerrada a los modelos, una de Boni o un documento roto no se propone
  (el turno para con «automation-invalid»). `flows.save` ya no se ofrece a un turno; sus tarjetas pendientes siguen
  valiendo. La tarjeta (`AutomationProposalCard`) dice el nombre, los pasos, «Lo que podrá hacer» y «Caducada», y
  «Abrir borrador» la acepta solo desde un dispositivo personal: el borrador nace sin publicar y apagado, y el aviso lo
  dice («Borrador abierto, sin publicar») con «Publicar», que en el teléfono está en la línea de AU-74 (D-190). Publicar,
  encender o ejecutar desde un turno es una confirmación suya. «Probada en seco»: antes de guardarse la propuesta,
  su documento corre como «Probar» sin estar guardado en ningún sitio (`tryOnly` con el documento, `tryProposal`):
  sin fila de prueba, sin escribir nada, con los campos del disparador vacíos en un turno; una que falla en un paso
  o no puede empezar no se propone y el turno acaba ahí, con el paso y su error en el registro, y una que termina o
  espera en «Preguntar» sí.
  **Con sus palabras** (tarea 437, 2027-01-02, D-193): desde la tarea 130, las que escribía el modelo de la conversación
  perdían el disparador y ninguna con una hora llegaba a proponerse. Ahora un turno dice qué tiene que hacer y cuándo
  (`words`), y el documento lo escribe el de «Pedir a Boni» (`askFromTurn`, AU-141) desde un borrador vacío, o sobre la que se
  cambia, con sus mismas comprobaciones y límites: así hay un solo sitio que sabe escribir automatizaciones. El documento entero
  (`automation`) queda para su mano y el MCP, y no se le ofrece al modelo (`byHand`). Si no se puede escribir, un turno
  que mira antes de contestar recibe el motivo y lo cuenta (sin el motivo si hay
  funciones guardadas, que pueden traer palabras de un paquete); si usa algo cerrado a los modelos o falla al probarse, acaba sin decírselo,
  porque eso depende de sus datos. Lo que el dueño cierra a los modelos no llega tampoco a este (R3), y si el turno leyó algo
  sensible recibe las palabras del dueño en vez de las del modelo de la conversación.
- **AU-141** (F19, hecho) · «Pedir a Boni» en el editor: el dueño describe un cambio y Boni lo propone sobre el
  borrador, marcando cada paso nuevo, cambiado o quitado, para aceptarlo o no.
  Hecho en la tarea 89 (2026-12-30, D-112). El botón está en la barra de «Probar», al pie del lienzo, y la cabecera sigue con
  sus cosas (AU-62). **Lo que ve**: la lista de cambios, cada uno con su casilla y con lo que había antes y lo
  que habrá, entero y no contado (`inside.ts`): cada condición, cada campo, cada fila de una lista, cada permiso de una
  conexión y cada ajuste, y de un paso nuevo también. Dos valores distintos nunca se dicen con las mismas palabras. Debajo, «Lo que podrá hacer» (AU-182) y el lienzo con cada paso marcado. Quitar una casilla cambia las dos cosas
  a la vez: el lienzo enseña justo el borrador que deja «Aceptar» (`askedLook`). Lo aceptado es un solo «Deshacer».
  **Lo que recibe el modelo** («Agente», `role: planner`): lo que pidió, el borrador, qué hace cada paso que se puede
  añadir (`STEP_ABOUT`) y sus colecciones por clave, nombre y tipo de campo, con los nombres de las opciones de una lista.
  Ni un valor de una fila, tampoco de una prueba. Un borrador que nombra una colección cerrada a los modelos no se manda,
  aunque no haga nada con ella. Un nombre que vino de fuera no se dice, como en un turno (`plannerMaySee`): lo que el borrador
  ya usa va por su clave. Una automatización de un paquete, o su copia, va marcada como escrita por otro (AU-145), y de las
  que se pueden llamar que vinieron en uno, solo las palabras de su nombre que él dijo (`saidOf`).
  **Lo que contesta** es una edición y no un documento (`readEdit`): los pasos que cambia, enteros, los que quita y las
  flechas. Así, lo que no nombra se queda igual aunque el modelo se despiste. La aplica el código (`edited`): los
  identificadores nuevos los pone Boni, un paso con otro nombre sigue citado por los demás, ningún «Sí» ni «Modelo»
  del modelo llega (AU-188, AU-243), y se comprueba con lo de «Publicar». Un problema que el borrador ya tenía no estorba; uno
  nuevo vuelve al modelo una vez, y si sigue no hay propuesta; un campo que ningún paso da vuelve también, y a la segunda se
  propone, porque quizá él sabe que llega. Un paso que cambia conserva su «Modelo». **Aceptar una parte** (`taken`): si un paso
  nuevo no se acepta, los que iban a sus lados quedan unidos, y uno que no se deja quitar vuelve a su sitio. Si lo que queda
  marcado necesita algo que no lo está (un aviso que cita un paso nuevo, una flecha de una salida que no se abre), lo
  dice, «Incompleta: falta otro cambio en «…»», y no se puede aceptar (`incomplete`).
  Desde la tarea 437 (D-193) escribe también las que se piden en la conversación: con el borrador vacío, el primer paso es
  el que la pone en marcha.
  Fuera de este PR: los pasos que trabajan con una página («Mostrar en un bloque» y los otros tres, que necesitan elegir una
  página y un bloque) y pedir una automatización entera en el lienzo vacío de «Nueva», que hoy se hace en la conversación
  (AU-140). Los casos para un modelo de verdad están en `apps/server/eval/automations.ts`: se corren a mano y con tope.
  Con Haiku 5.5, el 2026-12-30: 16 de 18 la primera vez. Un fallo era de lo que se le explicaba (cómo se escribe un `where` en
  un código) y el otro del corrector, que daba por malo un filtro puesto en la misma búsqueda; corregidos, 10 de 10 cada uno.
  Las pruebas: `packages/automations/src/ask.test.ts`, y las de AU-39.
  Cuando falla (AU-141 y AU-39):
  - **Límites**: 2.000 caracteres para pedir (el campo no deja escribir más) y 300.000 para todo lo que se manda; un
    borrador más largo dice «Demasiado largo para el modelo» y no gasta nada. Dos llamadas como mucho y 170 segundos
    entre las dos. Cada llamada cuenta en el gasto del mes (D-109), y con el presupuesto gastado no se hace.
  - **Errores**: el motivo sale donde se pidió, con lo escrito ahí para repetirlo: sin modelo, sin clave, sin presupuesto,
    tiempo agotado, «Sin una propuesta válida», «Sin cambios que proponer», o la frase del modelo si dice que no se puede,
    como texto plano. Un servidor de antes no tiene la ruta y sale el aviso general.
  - **Sin conexión**: no se pide; dice que no hay conexión, o «Sin guardar» si el borrador tiene algo que no ha llegado al
    servidor, y lo escrito se queda. El borrador sigue como estaba.
  - **Conflicto**: se propone sobre el borrador guardado que se ve (`rev`). Si cambió en otro sitio antes de pedir, dice
    «Caducada: el borrador cambió en otro dispositivo». Si cambia con la propuesta delante, dice «Caducada», no se
    puede aceptar ni usar, y «Pedir otra vez» repite lo mismo sobre el de ahora. «Cancelar» mientras espera deja de esperar, y lo que
    llegue tarde no sale.
  - **Vacío**: sin nada escrito no se puede pedir; sin ninguna casilla marcada no se puede aceptar. Una propuesta sin
    aceptar vive en la pantalla: recargar la pierde, y lo ya guardado del borrador no cambia.
  - **Móvil**: ninguna de las dos se ofrece: allí las automatizaciones se miran y no se cambian (AU-74). Tampoco en las de
    Boni (AU-221), ni desde un dispositivo compartido, que dice que hace falta uno personal.
- **AU-142** (F18, hecho) · El asistente puede ejecutar las automatizaciones que lo permiten (AU-111), con
  confirmación (P8).
  En la F18 (2026-12-24, D-89): el dueño marca «El asistente» en «La pueden iniciar» y publica. En la conversación dice
  «ejecuta el cierre de noviembre», y sale una tarjeta con el nombre de la automatización y cada campo que pide; con su «Sí»
  corre, y lo que contesta sale en ese turno.
  - **No es un atajo de la política.** El plan llama a la acción `automations.run`, de efecto `flow`: solo en un turno suyo,
    siempre con tarjeta (P8), y nunca si el valor de un campo, o lo que decidió que se llamara, viene de un correo o de una
    página (P16). Corre como cualquier ejecución: la versión publicada, el «Permiso» de cada paso, sus topes, y con
    «Preguntar» lo que pregunta. El «Sí» de la tarjeta es para que empiece, no para lo que haga después. Cada campo guarda de dónde
    salió y la decisión de ejecutarla también (`TurnStart`), así que lo que escribió el modelo sigue siendo del modelo dentro.
  - **Se comprueba dos veces**, antes de la tarjeta y al decir «Sí»: publicada, encendida, abierta al asistente, parada ahora, y
    cada campo con un valor de su tipo; uno de fila toma una fila de su colección, y la tarjeta dice su título. Un campo sin
    valor sale en la tarjeta como «Sin valor». El «Sí» es para la versión de esa tarjeta: si se publicó otra entre medias, sale
    una tarjeta nueva con lo que pide esa; si se publicó mientras esperaba su turno detrás de otras, no empieza y el turno lo
    dice (tarea 265).
  - **Lo que dice la tarjeta es lo que se usa** (tarea 265): un día y una hora sin zona son los de la suya, también en «Llamar
    automatización», nunca los del servidor; la tarjeta los dice con su día, su año y su hora, y una casilla como «Sí» o «No».
    Un día que no existe (30 de febrero) no vale.
  - **Es lo último del turno, y una sola.** Puede esperar días, y lo que el plan tuviera detrás no se haría nunca: un plan
    así, o con una por fila, no pasa la comprobación (`automation-not-last`) y el modelo lo rehace.
  - **Lo que vuelve al turno**: lo que contesta con «Responder»; su «Preguntar», como tarjeta de la conversación y no de la
    Bandeja (AU-222); lo que propone, que espera en la Bandeja y el turno lo dice; o por qué no terminó. Si no contesta nada, el turno dice «Hecho.». Si
    espera una hora o a otra, dice «En espera: la respuesta saldrá aquí.», y al seguir sola la conversación abierta se lee
    otra vez. Lo que pregunta después de haber seguido sola sale también en la Bandeja, porque él puede no estar delante.
    Eliminar la conversación no la cancela: su pregunta pasa a la Bandeja (AU-222).
  - **«Deshacer»** del turno, y corregir su mensaje, deshacen también lo que hizo la automatización, todo o nada (AU-18), y
    solo desde un dispositivo personal. Un
    plan no puede deshacerlo (`turns.undo` se niega si guardó, propone o espera): eso es de su mano.
  - **Qué ve el modelo**: el id, el nombre, qué la inicia (AU-139) y los campos de las que puede ejecutar; como mucho 60, primero
    esas. Lo que la automatización contestó entra en la historia del turno con sus etiquetas, y deja de entrar si leyó algo que el
    dueño cierra después (AU-166). El chat de una página no ejecuta ninguna, y el MCP tampoco (P8).
  - **Las de antes**: una convertida que se pedía por la conversación (`flows.run`) se rige por su «La pueden iniciar», como las
    demás: hay que marcar «El asistente» una vez. `flows.run` queda para las que no se han convertido.

  Cuando falla:
  - **Límites**: los de una ejecución y los de un turno; una sola en marcha de cada automatización.
  - **Errores**: no permitida (dice qué marcar), apagada, sin publicar, en marcha, eliminada o con un campo que no le vale, cada
    una con sus palabras y sin tarjeta; una que falla dice por qué, y lo que hizo hasta ahí se deshace desde el turno. Si el
    servidor se reinicia mientras corre, el turno deja de esperar y dice que no ha terminado (AU-190). Una tarjeta que ya no
    espera (ya contestada, o pasados siete días) lo dice, no hace nada y pide mirar si llegó a hacerse; con más de 5 minutos
    su «Sí» no hace nada y sale otra vez para revisarla, también tras un reinicio (tarea 276, A-62).
  - **Sin conexión**: si se corta al decir «Sí», el mismo «Sí» repetido no la ejecuta otra vez: contesta cómo fue la primera, y un «No»
    después de ese «Sí» también (tarea 265).
  - **Conflicto**: si cambia entre la tarjeta y el «Sí», se vuelve a comprobar; contestada o cancelada en «Ejecuciones» o en otro
    dispositivo, el turno enseña cómo quedó, y en la app de escritorio la conversación abierta, en cuanto acaba.
  - **Vacío**: sin ninguna que lo permita, al modelo se le pide que lo diga y no llame a nada; si llama, se niega con sus palabras.
  - **Móvil**: la tarjeta, la pregunta y la respuesta, iguales; la opción se ve y no se cambia (AU-74). Con un servidor de antes,
    la opción no sale.

  La prueba: `packages/agent/test/turn-automations.test.ts` (la política y el turno), `apps/server/src/automations/assistantRuns.test.ts`,
  `e2e-boni/automations-assistant.spec.ts` y `e2e-boni-desktop/automations-assistant.spec.ts` («AU-142 · …»).
- **AU-143** (F16, hecho) · En un turno de la conversación el modelo sigue escribiendo un plan. El plan se
  traduce a pasos de este mismo catálogo y lo corre este motor, así que «Guardar como automatización» lo abre en el
  lienzo tal cual (D-41).
  En la F16: un solo traductor, `planToAutomation` (`packages/agent`), con la tabla de AU-223, y tres usos: la
  conversión de los flujos guardados (AU-150), el plan de un turno y «Guardar como automatización», que crea un
  borrador (con `lowerYes`) y lo abre. El modelo sigue escribiendo el lenguaje de planes, y `validatePlan` y
  `checkPlan` lo siguen comprobando antes de traducir (A-01). El turno corre en el motor nuevo con el origen del
  turno, que pone el servidor y nunca es `automation`: P28 no vale para él, y cada acto recibe de `decide` lo mismo
  que hoy (P4, P5, P8; AU-230). Sus topes son los del turno de hoy, no los de una automatización. Lo que hizo un
  turno se sigue guardando donde hoy (`runs`, `run_steps`) y «Registro» no cambia: un turno no es una ejecución de
  «Ejecuciones», ni la conversación una automatización (decisión 19). La prueba:
  `packages/agent/test/plan-to-automation.test.ts` y
  `packages/agent/test/automation-before.test.ts`.
  Hecho en E1: el plan de un turno, validado por `validatePlan` como hoy, lo traduce la misma función (`from:
  "turn"`): «Disparado por el usuario» sin campos, lo que citó del dueño como su valor, cada escritura en «Preguntar» y
  sin «Sus límites son los de una automatización» (`plan-to-automation.test.ts`). Hecho en C1b: «Guardar como
  automatización», bajo un turno terminado de la conversación, guarda su plan como borrador con cada «Sí» bajado y lo
  abre en el lienzo, solo desde un dispositivo personal (`POST /api/agent/runs/:id/automation`,
  `assistant.test.ts`). Hecho en C1c: el turno corre en el motor nuevo cuando el motor hace con su plan lo mismo que
  el de antes, acto por acto (`turnRoute`, `packages/agent/src/turnEngine.ts`): lecturas de colecciones, filas
  creadas una a una, las acciones de Boni que solo leen («Acción de Boni», que corre el agente dentro del turno) y
  una respuesta al final, de texto o de número. Lo que citó del dueño es un campo de la fila del disparador, con la
  etiqueta de sus palabras; el origen es el del turno y cada acto va a `decide` con los contadores y los topes del
  turno (`turnPolicy`, `apps/server/src/automations/turn.ts`); la puerta de cada escritura es solo `decide`, como
  antes (su «Permiso» va abierto en ese documento, que solo corre el turno y nunca se guarda ni se enseña). Lo que
  hizo se guarda en `runs` y `run_steps`, sus escrituras son de la ejecución del turno (su «Deshacer»), y no hay
  ejecución en «Ejecuciones». Lo que lee y escribe queda en la auditoría como con el de antes (cada lectura con lo
  que vio, cada escritura con su acción), y P12 cuenta sus bytes y sus lecturas sensibles. El motor nuevo es el de
  todos los turnos por defecto (decidido el 2026-12-02), y la vuelta atrás es un ajuste del servidor, sin pantalla:
  `BONI_TURN_ENGINE=before` corre cada turno en el motor de antes (se fue después: AU-266); sin él, el nuevo. Lo
  lee un solo sitio al arrancar (`turnEngineOn`), y la prueba diferencial de AU-230 corre en `make check`. Un plan
  que el traductor no dice entero se queda en el de antes en ese turno, y el registro del servidor dice el motivo
  (`translation`).
  Decidido el 2026-12-02: las cinco elecciones que C1c dejó abiertas se quedan como están (las de
  los PR 554 y 555); en cada una, la que no se eligió:
  - La primera puerta de una escritura en un turno es `decide`: el documento del turno, solo en memoria, lleva el
    «Permiso» abierto. No elegida: dejar «Preguntar», con lo que cada turno que escribe dejaría una propuesta en la
    Bandeja en vez de la fila.
  - Lo que `decide` propone o confirma en un turno es una propuesta de la Bandeja, registrada como en el de antes.
    No elegida: convertir una confirmación en la tarjeta de confirmar del turno de antes.
  - Pasan al motor nuevo solo los planes de la lista de arriba; los demás, con la retirada del de antes. No
    elegida: pasar ya las preguntas y los lectores, que piden «Preguntar» en un turno y los modelos con su presupuesto.
  - Un turno que se para en el motor nuevo da `engine-<regla|fallo>`. No elegida: traducir los fallos de la caja a
    los códigos `fn-*` de antes.
  - La prueba vive en `apps/server/src/automations/turn.test.ts`, con el almacén, el registro y la política de
    verdad. No elegida: dejar una entrada pendiente en `automation-before.test.ts` que apunte a ella.
  Hecho en C1d: un turno que modifica una fila por id corre en el motor nuevo, con el paso de
  AU-223 (después de una búsqueda, o con «Leer una fila» delante si el id lo escribió el modelo); `decide` recibe el
  id de la fila como su argumento `id`, como en el de antes (`argsOf`), y la prueba diferencial lo compara, decisión
  y regla, con un id escrito por el modelo, con las palabras del dueño y con un valor de fuera. Borrar sigue en el de
  antes (`tool`), y un id escrito cuya fila ya no está, también (`translation`).
  Hecho en C1e: corren en el motor nuevo los pasos con `when` y las respuestas en cualquier sitio del plan, varias o
  ninguna al final. Cada respuesta llega a la conversación cuando el motor la dice, en el orden del plan, como antes
  (`RunDeps.replied`, que el agente recibe como `TurnOnNew.replied`), y una respuesta de número sigue siendo un número
  según su paso del plan. Para que `decide` reciba lo mismo, tres cosas que la prueba diferencial encontró: lo que
  decidió que un acto ocurra (su `control`) va también en cada argumento, como en `execCall` (una condición sobre un
  valor de fuera hace que la escritura la proponga P4, no P15); las filas de una consulta llegan en el orden del
  almacén, no por su id (`storeOrder`: dos filas hechas en el mismo milisegundo daban otra «primera fila»; A-48); y
  el registro del turno (`run_steps`) dice cada acto en el orden en que `decide` contestó, con cada propuesta en su
  sitio entre las escrituras permitidas, no al final. Ejemplo: «Apunta uno nuevo, urgente», con la condición sobre
  sus palabras, escribe la misma fila en los dos motores. Una condición corre en el motor nuevo sobre sus palabras,
  literales o lo que no sale de una lectura de filas; un paso con `when` (una acción o una respuesta) después de una
  acción que lee filas se queda en el de antes (`condition`): el «Si» pasa la etiqueta de su condición a las
  escrituras que siguen, también tras una respuesta. Motivo: el motor nuevo calcula la condición como código en la caja, que la
  etiqueta con la peor etiqueta de cada fila que le mandó, la propia de la fila incluida (AU-169, `box.ts`,
  `fieldsOf`); el de antes tomaba solo la etiqueta de lo que la condición cita. Con un campo de fuera en una fila que
  la condición no cita, `decide` propondría una escritura que el de antes dejaba pasar sola, y el dueño vería una
  propuesta en la Bandeja donde hoy ve la fila. Ejemplo que la prueba diferencial encontró: «Si el primero cuesta
  más de 20, apunta uno», con la nota de una fila llegada de un correo. Pasa al motor nuevo cuando una condición se
  etiquete por lo que cita (tarea 183).
  Hecho en C1f: corren en el motor nuevo las preguntas, los lectores y el `why` de un turno. **Pregunta**: sí o no,
  una opción, varias, texto, número o fecha (`TURN_ASKS`), con opciones fijas (una lista de textos distintos) y
  palabras del dueño, literales, la respuesta de un lector o la de otra pregunta. El motor la hace con su «Preguntar» y
  espera dentro del turno; la tarjeta del chat es la de antes, pintada por el agente desde la pregunta en la que
  espera el motor (sus palabras y opciones con sus etiquetas, y lo que decidió que pregunte, `AskRecord.control`,
  que marca lo de fuera como antes). Espera siete días, también tras un reinicio (tarea 276, A-62; antes, media hora en memoria), toma solo una
  respuesta de su tipo, «Otra…» la acaba como antes, y la respuesta sigue la ejecución del motor (`resume`, por el
  mismo puerto: `TurnOnNew.resume`). Un número y una fecha llevan la etiqueta de la mano que los escribe, como un
  texto (era la de la automatización: lo escrito es de su mano, como dice AU-125); «Sí o no» lleva la del turno
  (la del modelo), donde el de antes ponía la del dueño: ninguna es de fuera, así que `decide` contesta lo mismo.
  Ejemplo: «Apunta esto: las sillas que pidió Marta» con «¿Apunto «las sillas que pidió Marta»?» y «Sí» crea la
  misma fila en los dos motores. **Lector** (`TURN_READERS`): lo corre el agente dentro del turno («Acción de Boni»
  `read.<lector>`), con lo que el motor resolvió para él, y lee lo mismo que antes, todo: un lector de un texto lee
  el texto entero, sin otro corte que los bytes del turno (P12) y los topes del plan (una cita de 500 caracteres,
  un literal de 2.000; en la prueba, casi 6.000 caracteres), donde «Resumir» de una automatización corta en 4.000
  (`textsCut`); los de una lista cortan cada elemento en 4.000 caracteres y leen 50 como mucho, y la respuesta
  tiene 4.000 tokens como mucho, como antes. Lo que decidió que lea (su `control`) le llega del motor
  (`BoniCall.control`), y también a las acciones de Boni, que antes lo recibían vacío. **`why`**: un parámetro
  oculto de la escritura, que el motor resuelve con ella y da con lo que pregunta (`Asked.why`); la propuesta lo
  enseña como antes. La prueba diferencial compara, en cada plan, la tarjeta, el registro, lo que leyó cada lector,
  lo que decidió `decide`, las filas y las palabras del turno. Una pregunta o un lector con `when` después de una
  acción que lee filas se queda en el de antes (`condition`), por el mismo motivo que una acción o una respuesta, y
  porque la respuesta a una pregunta copia la fila desde la que se preguntó: la etiqueta de su condición llegaría a
  las escrituras que siguen a su respuesta, y P4 propondría la fila que el de antes escribía al decir él «Sí» (la
  prueba diferencial lo encontró: «Si hay uno urgente, ¿apunto otro?», con «urgente» llegado de un correo).
  Hecho en C1g: corren en el motor nuevo las escrituras que la política confirma: borrar una fila (`entities.delete`,
  un «Eliminar filas» de la fila que se lee por su id, que confirma siempre) y la escritura que pasa del tope de P11.
  Como se decidió (opción B de la tarea 130), el paso espera dentro del turno con la misma tarjeta en el chat que
  pintaba el de antes, y no sigue sin ella (`RunDeps.confirms`, `StepRecord.confirm`): el agente hace la tarjeta desde
  el cambio en el que espera el motor (la misma llamada, el mismo hash de sus valores y de las filas de las que vienen,
  la misma caducidad, y cuenta para P5 como antes), y su «Sí», en un dispositivo personal, sigue la ejecución del motor
  (`resume`, sin respuesta), donde el paso corre otra vez y su puerta deja pasar ese cambio, una vez, si sus valores y
  sus filas siguen iguales (`GateUnit.granted`), y cuenta para P11 como la escritura que es. «No» acaba el turno, un
  «Sí» fuera de un dispositivo personal deja la tarjeta esperando y uno caducado no hace nada: sale otra tarjeta (tarea 276). Un paso que
  confirmaría dos cambios a la vez no espera por los dos: falla (`policy.waits`). El id de una fila que encontró un
  paso lleva, en la tarjeta y en la propuesta, la etiqueta del almacén con la fila de la que es, como antes (era la del
  modelo: la tarjeta habría dicho «del modelo» donde decía «propio · código»); uno que escribió el modelo, la suya. Ejemplo: «Borra el pedido Uno» enseña
  la misma tarjeta en los dos motores y «Sí» lo borra en los dos. Con ello se va el motivo `writes`: P11 lo decide la
  política al escribir, en los dos motores, y una escritura cuyo `when` no se cumple ya no cuenta.
  Hecho en C1h: corren en el motor nuevo los pasos que recorren una lista (`each`) cuando la lista son las filas de
  una consulta justo antes (`entities.query`, con sus argumentos del modelo o del dueño) que encuentra 50 como mucho, lo
  que el de antes recorría (`MAX_EACH`), y la respuesta dicha una vez por elemento. El traductor no hace una lista de
  las filas (`walks`): le llegan al paso una a una, cada una su unidad con su propia etiqueta, y `$item` es la fila;
  `$item` entero, su id o su tipo no se dicen así (`notExpressible`, y el turno se queda en el de antes). Entre la
  consulta y el paso, un «Limitar» que deja pasar todas sus filas y no sigue sin ellas («Seguir sin filas» apagado)
  para la rama cuando no hay ninguna, y lo que sigue corre igual, desde la consulta. Lo que decidió que el paso corra
  lleva además la etiqueta de toda la lista, como en el de antes (`decidedBy` de la lista): el agente la calcula de
  los argumentos de la consulta (`TurnOnNew.walked`, `queryLabel`) y la política del turno la junta al control del
  paso, así que ningún elemento sale más fiable que antes. Un paso que confirma espera por cada elemento que confirma,
  con la tarjeta del de antes, y su «Sí» sigue desde ese elemento con lo que dieron los anteriores
  (`StepRecord.confirm.unit`). La prueba diferencial compara, en cada plan, la tarjeta de cada elemento, el registro,
  las filas, la auditoría y lo que decidió `decide`. Con ello se va el motivo `reply`.
  Hecho en C1i (tarea 183): corre en el motor nuevo una acción o una respuesta con `when` después de una acción que lee
  filas cuando su condición cita solo campos de la primera fila que encontró una consulta (`$q[0].importe`), además de
  literales y palabras del dueño, y después de ella no hay más que respuestas. El traductor calcula la condición en una
  fila propia (`ownRow`): ninguna de las filas que llegan al paso («Limitar» a ninguna y «Juntar en una», cuya fila
  lleva solo la etiqueta de lo que dice la automatización), y en ella cada campo citado, copiado por su cita
  (`{{ $('q').first().importe }}`), con su propia etiqueta (AU-162). La caja etiqueta la condición con esa fila, como
  siempre (AU-169 no cambia), y así la etiqueta es la de los campos que cita, como en el de antes. Una consulta que no
  encontró nada deja el campo vacío, como el de antes al leer más allá del final de una lista: la cita falla
  (`noRows`) y «Si falla» lleva la fila a un paso que lo deja vacío. Cualquier campo que el
  planificador ve (`turnFieldIn`): de la colección con esa clave, visible, con el nombre que él veía; desde AU-257 la
  fila del turno da una selección por el nombre de su opción, como el de antes.
  Ejemplo: «Si el primero cuesta más de 20, apunta uno», con la nota de esa fila o de otra llegada de un correo,
  escribe la fila sola en los dos motores; con la condición sobre la nota de fuera, P4 la propone en los dos, y la
  fila llega a la Bandeja. La prueba diferencial compara el registro, las filas, la auditoría y lo que decidió
  `decide`.
  Falta: los planes que siguen en el motor de antes, cada uno con su motivo de una lista cerrada (`TURN_BEFORE`): un
  lector o una pregunta que lee filas de una colección o lo que dio una acción (`reader`: las filas del motor no
  traen los nombres de sus opciones, su id, tipo o texto, ni de qué notas vinieron, así que el modelo leería otro
  texto y la auditoría no diría qué notas le llegaron), `fill`, `read_message`, `review_reading`, un `classify` que
  puede preguntar, una pregunta por una propiedad, un archivo, un ensayo u opciones calculadas, y una pregunta de un
  trabajo en segundo plano, que espera en el diario días y solo la guarda el de antes (`op`); un paso con `when`
  después de una acción que lee filas cuya condición cita otra cosa que campos de la primera fila de una consulta (un
  recuento, la lista, otra fila, la respuesta de un lector, una selección), que es una pregunta o un lector, que
  recorre una lista, o tras el que viene algo más que respuestas: el «Si» pasa lo que lo decidió a todos los pasos
  que siguen (AU-164), donde el de antes solo se lo daba al suyo, y una escritura después se propondría donde hoy va
  sola (`condition`); `zip`, y un `each` sobre otra lista que las filas de
  una consulta justo antes, o que puede pasar de 50 elementos o de los pasos del turno (`flow`): otra lista (los ids
  de una búsqueda, la respuesta de un lector, un campo) se separa en una sola («Separar una lista») y cada elemento
  llevaría la etiqueta de toda la lista, donde el de antes daba a cada uno la suya; una pregunta o un lector por
  elemento tampoco tienen aún su forma; y una acción de Boni que cambia, confirma, ve o sale fuera (`tool`). Pasan al
  motor nuevo con la
  retirada del de antes (AU-228, AU-152). La prueba, también: `apps/server/src/automations/turn.test.ts`.
  Diseñado el 2026-12-04 (tarea 184, §5.18): lo que falta, forma por forma, son las reglas AU-256 a AU-266, con lo
  que tampoco pasaba por `turnRoute` (el botón de una página con «Hace: Acción», AU-263) y lo que no se hace. Este
  punto pasa a «hecho» cuando `TURN_BEFORE` queda vacía (AU-264).
  Desde AU-267 (tarea 184, 2026-12-24) el «Falta» de arriba corre en el motor nuevo paso a paso, menos el ensayo y una
  pregunta de un trabajo en segundo plano: los motivos `flow`, `condition`, `tool` y `translation` ya no dicen que
  un turno se queda en el motor de antes, sino que su documento no es el del traductor (`TURN_STEPS`). Hecho el mismo
  día lo último: el ensayo corre en el motor nuevo (AU-261), la pregunta de segundo plano se rechaza y `TURN_BEFORE` ya
  no existe (AU-264).
- **AU-144** (F16, hecho) · MCP: `automations_describe`, `automations_propose`, `automations_test` y
  `automations_runs`. Los `flows_*` siguen una versión como alias. Tarea 189: el código del fallo que dan
  `automations_runs` y `automations_test` es el de un paso de IA (`ai.*`) o el de una pieza de Boni (`boni.no-model`, `boni.budget`,
  `boni.model-404`…) antes que `other`; y las de Boni son también las de `by: preset` («Leer correo» convertida):
  `automations_describe` las nombra sin su documento y `automations_propose` no las cambia.
  En la F16: `automations_describe` da el catálogo de pasos, las colecciones por su clave, los disparadores y sus
  automatizaciones como documentos publicados, nunca un borrador (D-55). `automations_propose` recibe un documento,
  lo valida, le baja cada «Sí» (`lowerYes`), lo prueba en seco y deja una propuesta inerte que el dueño acepta o no en
  la app (AU-140): devuelve los problemas, o `{proposed, waitsFor}`. `automations_test` prueba en seco un documento
  o una automatización suya con una entrada, sin escribir, y devuelve hechos: qué pasos corrieron, cuántas filas, lo
  que habría escrito (el punto 13 de la tarea 63). `automations_runs` da hasta 20 ejecuciones con códigos y cuentas,
  sin textos. Los cuatro `flows_*` viven una versión más: llaman a su gemelo, dicen el nombre nuevo en su
  descripción, y `flows_propose` acepta el `{trigger, plan}` de antes, que pasa por el traductor. Los permisos son
  los de hoy (A-10), y las acciones `automations.*` dejan de estar en `NO_MCP_YET`. La prueba:
  `apps/server/src/automations/assistant.test.ts`.
  Hecho en C1b: las cuatro (`apps/server/src/automations/mcpTools.ts`) y los cuatro alias, que además, para un
  flujo del formato de antes aún sin convertir, responden como antes (`flows_test`, `flows_runs`), y
  `flows_describe` añade el lenguaje de planes. `automations_test` con un id prueba su borrador como «Probar», sin
  guardar nada; con un documento, lo comprueba como una propuesta y lo ejecuta en seco igual, sin guardarlo
  (`tryOnly`), con los `fields` que se le den. `automations_propose` lo prueba en seco antes de proponerlo, con sus
  `fields` opcionales, y devuelve también lo que corrió (`tested`); si falla, los problemas y nada propuesto.
  `flows_describe` conserva sus claves de antes (`flows`, `extension_functions`) junto a las nuevas. Lo que se pierde:
  por el MCP ya no se propone un flujo del formato de antes, así que uno que cambia o borra una fila por su id no se
  puede proponer hasta que exista el paso «Modificar/Eliminar» (`flows_propose` lo rechaza con su problema,
  `untranslated`, sin escribir nada); los que ya existen siguen corriendo en el motor de antes.
  Hecho (tarea 130, 2026-12-30): los cuatro alias `flows_*` se quitaron con el motor de antes; quedan las cuatro
  `automations_*`.
- **AU-231** (F16, hecho) · El chat y las automatizaciones se tocan de dos maneras, y son distintas (decisión
  19).
  **El chat de una página es una automatización.** Está en la lista, se abre en el lienzo y el dueño cambia sus pasos.
  Ejemplo: en la página «Gastos» pregunta «¿cuánto llevo este mes?», y lo que le contesta lo decide «Chat de
  Gastos» («Mensaje de chat» → «Agente» → «Responder»), que él puede abrir y cambiar (AU-137).
  **La conversación con el asistente no es una automatización: las usa.** Ejecuta las que lo permiten, con
  confirmación (AU-142); propone una nueva o un cambio como borrador, que el dueño publica o no (AU-140); y lo que acaba
  de hacer se guarda como una (AU-143). Ejemplo: le dice «resume mis notas de esta semana», el asistente lo hace, y
  «Guardar como automatización» lo deja como borrador en el lienzo para que corra cada lunes.
  El dueño lo dejó así (decisión 19), porque el asistente tiene todas las acciones de Boni y las reglas de un turno (P4,
  P5, P8), que las conexiones de un paso no saben decir: como automatización sería un paso que se abre y no se puede
  cambiar de verdad. Así que la conversación no sale en la lista de automatizaciones ni tiene «Ejecuciones»; lo que
  hizo sigue en «Registro». La prueba: `apps/server/src/automations/chat.test.ts` y
  `apps/server/src/automations/page.test.ts`.
  Hecho en S2c (el cambio, parte 1): un chat de una página convertido sale en la lista de automatizaciones y se abre
  como una; su panel lo dice con «Abrir la automatización». Hecho en S2c (el cambio, parte 2): también los chats que
  leen sus cifras (AU-137), y la prueba de que un turno de la conversación con el asistente no inicia ninguna
  ejecución, no sale en la lista de automatizaciones ni tiene «Ejecuciones» («AU-231 · …» en
  `apps/server/src/automations/page.test.ts`).
- **AU-145** (F19, hecho) · Un paquete (`docs/sistema.md`, F13; tarea 89) lleva automatizaciones además de
  colecciones, páginas y funciones. Al instalarlo llegan sin publicar: el dueño abre cada una, ve «Lo que podrá hacer»
  (AU-96) y la publica o no. En la lista, su columna «De» dice el paquete.
  Hecho en la tarea 89 (2026-12-24). Un paquete es un archivo (JSON con forma cerrada, `packages/automations/src/packages.ts`).
  **Crear** (`packageExport.ts`): el dueño elige automatizaciones y páginas, cada automatización como tal o como plantilla
  (AU-146), y el archivo se lleva lo que necesitan: las que llaman, las páginas donde muestran algo, las colecciones que
  nombran con sus columnas y opciones, y sus funciones. Se lleva el borrador, como «Duplicar». Nunca una fila, una
  ejecución, una prueba ni un dato fijado; el identificador de una fila escrito en un paso o en un bloque se quita. Lo
  escrito en los pasos sí va, y la pantalla lo dice. También puede llevar vistas propias del dueño (`docs/vistas.md` §7). Las pruebas de una función, y los remitentes y los correos de ejemplo
  de una copia de «Leer correo», se quedan fuera y se nombran (tarea 268). Antes de guardar el archivo se ve su contenido, lo que no se incluye y
  lo que cambia.
  **Instalar** (`apps/server/src/automations/packages.ts`): primero se mira, y nada se hace. Se ve cada automatización con lo que podrá hacer,
  cada colección, página y función. Una colección suya con ese nombre se usa si tiene las columnas y opciones que el
  paquete usa, y no se le añade ni cambia nada; si no las tiene, o si él lo prefiere, se crea otra al lado con un nombre
  libre. Una función que hace lo mismo es la suya; otra del mismo nombre llega con otro. Lo que las cita se reescribe a
  los nombres e identificadores de aquí. Lo que vio va firmado (`seen`): si algo cambió entretanto no se instala y vuelve a
  mirarlo, así que una respuesta perdida no instala dos veces. Un archivo solo llega a lo que dice (tarea 268): si un paso,
  una función o una página suya nombra una colección o una automatización que no trae, se rechaza como dañado, porque ese
  nombre podría ser el de una del dueño; las de los registros de Boni, que están en toda cuenta, sí las enseña una
  página. Tampoco vale con nombres que esconden caracteres de control o dan la vuelta al texto, ni con listas anidadas sin fin. Antes
  de aceptar se ve también qué cambian los botones de cada página y si una automatización usa una «Acción de Boni». Se instala entero o nada, cada «Sí» llega bajado (AU-188) y
  ninguna página que trae inicia una automatización sin su palabra (AU-116). Los textos del paquete llevan la etiqueta
  de fuera, también los de una copia hecha con «Duplicar», y los de una copia de esa copia (tarea 299): su autor recuerda
  el paquete (`package-copy:`, `wordsOfPackage`), y donde un modelo la lee se trata como la original. En lo demás la
  copia es suya. La columna «De» no dice el paquete, el Mapa no la agrupa con él y «Quitar» no se la lleva. No lo recuerdan
  una copia de antes de la tarea 299, la que un asistente propone escribiendo los mismos pasos, ni un paso pegado en otra
  automatización o tomado de una plantilla del paquete.
  Hecho en la tarea 302 (2026-12-25), para la original y la copia (`apps/server/src/automations/words.ts`): donde un modelo
  lee lo que dice, cuenta como de fuera, y no solo en la pantalla (`docs/sistema.md` §4.7).
  - **Un turno** no recibe su nombre ni los de los campos que pide: de cada uno, solo las palabras que la persona ha dicho
    en esa conversación, como las dijo (`saidOf`), con las que Boni sabe cuál le pide, y los campos por su sitio
    (`field1`). La tarjeta que confirma lo dice todo con sus nombres (AU-142).
  - **Los asistentes** la leen entera por el MCP, con `outside: true` y lo que eso quiere decir (AU-144): ella, sus
    ejecuciones y lo que pide en la Bandeja.
  - **Lo que sale de una ejecución** y lleva palabras suyas, o lo que escribió un modelo en uno de sus pasos, sale con la
    etiqueta de fuera (`leaving`): lo que guarda, lo que devuelve a la automatización que la llamó (AU-112), lo que contesta
    y pregunta en una conversación, sus tarjetas de la Bandeja, lo que enseña en un bloque de una página, y su nombre y el
    de su paso en «Falla una automatización». Una fila que solo lleva de un sitio a otro queda como estaba (AU-170).
  - **Dentro de la ejecución**, y en otra del mismo paquete que lea lo que guardó, devolvió o le pasó (`entering`), todo vale
    como se publicó: la etiqueta recuerda lo que valía (`within`), y lo pierde al juntarse con algo de fuera. Lo que pasa a
    una automatización del dueño, o a la de otro paquete, le llega como de fuera.
  Quedan como estaban, a propósito o porque piden un cambio mayor: las instrucciones de sus pasos de IA y las del chat de
  una página, que son lo que el modelo sigue y con la etiqueta de fuera no las leería (AU-197; el dueño las ve antes de
  publicarla); el texto que pone en un control de una página, porque la página tiene una sola etiqueta para todo y la del
  paquete dejaría sin leer lo que el dueño escribió en ella; y las copias y los pasos que arriba se dice que no lo recuerdan.
  Una colección que crea es tan privada como una hecha a mano, o más: el archivo no puede pedir menos.
  **Quitar** se lleva lo que trajo: las automatizaciones a «Eliminadas» y las páginas a la papelera, con lo que él les
  cambió (el aviso dice dónde están), las funciones que no cambió y las colecciones vacías. No se lleva nada que use algo
  suyo o de otro paquete: una automatización que otra suya llama, una colección que su página enseña. Eso se queda, con lo
  que necesita, y se dice por qué. «Deshacer» lo devuelve; las automatizaciones que estaban encendidas vuelven apagadas
  (AU-191), y se dice, y una pregunta que esperaba su respuesta queda cancelada (AU-203). **La
  pantalla** es «Paquetes», en el «⋯» de la lista (`docs/design-guide.md`); ahí está también lo que era Ajustes →
  Extensiones. En el Mapa, lo que vino junto se agrupa con el nombre del paquete. Crear, instalar y quitar piden un
  dispositivo personal, y el asistente y el MCP no pueden.
  Fuera, a propósito: versiones de un paquete instalado (instalarlo otra vez hace otra copia, y se avisa), las vistas
  guardadas de una colección, ajustes propios de un paquete en Ajustes, que una colección siga dentro de otra (va suelta, con las columnas que tenía de ella) y
  proponer un paquete por el MCP. Las pruebas: `packages/automations/src/packages.test.ts`,
  `packages/store/src/automationPackages.test.ts`, `apps/server/src/automations/packages.test.ts` y
  `automations-packages.spec.ts` (`e2e-boni` y, con el servidor de verdad y el archivo guardado por la app,
  `e2e-boni-desktop`).
  Cuando falla (AU-145):
  - **Límites**: 1.000.000 de caracteres el archivo (su código se lee varias veces mientras espera), 50 automatizaciones, 50 colecciones de 200 columnas y 500 opciones,
    50 funciones, 20 páginas y 20 vistas propias (`PACKAGE_LIMITS`). Uno mayor se rechaza con el límite que pasa, y no se crea uno que no se
    podría instalar. Con «Funciones» llena (200) no se instala nada.
  - **Errores**: un archivo que no es un paquete, de una versión más nueva o dañado lo dice y ofrece elegir otro. Sin red o
    con el servidor caído, lo elegido sigue en la ventana y «Reintentar» vuelve a mirarlo. Con un servidor de antes,
    «Paquetes» enseña lo de Boni y dice que lo demás necesita uno más nuevo.
  - **Conflicto**: si sus datos cambian mientras mira el paquete, «Instalar» no hace nada: lo dice y enseña lo de ahora.
    Al quitar, lo que otra cosa usa, una colección con filas y una función que él cambió se quedan. Al deshacer, si
    otra función tomó ya ese nombre, se queda la suya.
  - **Vacío**: sin ninguno instalado, la pantalla enseña los dos botones y lo de Boni. Un paquete sin nombre o sin nada
    elegido no se crea y dice qué falta.
  - **Móvil**: se ve lo instalado y se enciende o apaga lo de Boni, como antes en Ajustes. Crear, instalar y quitar no se
    ofrecen: allí las automatizaciones se miran y no se cambian (AU-74).
- **AU-146** (F19, hecho) · Una plantilla es una automatización de ejemplo que trae Boni o un paquete. «Nueva»
  las ofrece junto al lienzo vacío, y elegir una copia sus pasos a un borrador del dueño. No nombra colecciones suyas:
  las deja por elegir, y la validación dice cuáles faltan (D-14).
  Hecho en la tarea 89 (2026-12-24): cinco de Boni, como datos (`packages/automations/src/templates.ts`), bajo los
  disparadores del lienzo vacío: «Avisarme cada día de unas filas», «Resumen de la semana», «Clasificar filas con IA»,
  «Preguntarme antes de guardar» y «Avisarme si algo falla». Elegir una es un solo cambio del borrador (un Ctrl+Z la
  quita entera); el nombre es el de la plantilla, salvo que el dueño ya hubiera escrito otro, y lo que falta queda
  marcado desde el principio. La copia la hace la app y llega al servidor como cualquier primer paso (AU-61), con cada
  «Sí» bajado (AU-188), así que no pide un servidor nuevo; una con un paso que el servidor no tiene no se añade y lo
  dice. Hasta que el servidor contesta, lo elegido está solo en ese lienzo: si se recarga justo entonces, la app vuelve a
  él con sus pasos y lo envía otra vez con la misma palabra (`once`), así que se crea una sola automatización aunque la
  primera petición hubiera llegado: la palabra le da su identificador, así que vale también horas después o con el servidor
  reiniciado (tarea 275, 2026-12-24; `automations/newDraft.ts`, `automationOf` del servidor). Si entretanto se cambió en
  otra ventana, no se escribe encima: queda lo de allí o, con cambios también aquí o tras una recarga, se pregunta como
  siempre (AU-62). Si entretanto se eliminó, no vuelve sola; con sus pasos aún en la pantalla, se crea otra. Vale para
  cualquier primer paso (AU-61), y al salir a otra pantalla se olvida: «Nueva» vuelve a estar vacía. Las de un paquete
  instalado (AU-145) salen debajo, con el nombre del paquete, mientras siga instalado. Estas sí
  nombran sus colecciones: las que el dueño aceptó al instalarlo. Las pruebas:
  `packages/automations/src/templates.test.ts`, `apps/boni-web/src/automations/templates.test.ts` y
  `automations-functions.spec.ts` (con el servidor de verdad, la de `e2e-boni-desktop`).
- **AU-147** (F19, hecho) · Funciones guardadas: la colección «Funciones» de hoy (tarea 93) guarda código con
  nombre, entradas declaradas y sus pruebas. Un «Código» o una expresión la llama por su nombre y un «Agente» la
  puede tener como herramienta de código (AU-58). Corre en la caja con las conexiones del paso que la llama, nunca
  con otras. Al publicar, la versión se lleva la copia de las funciones que usa: cambiar una función no cambia lo
  que ya corre hasta que se publica otra vez (AU-95).
  Hecho en la tarea 89 (2026-12-24). La colección «Funciones» no llegó a existir (`docs/sistema.md` §4.5), así que se
  guardan en una tabla propia del almacén del dueño (`automation_functions`), como los borradores: no son filas suyas
  ni pasan por el registro de operaciones, y se borran con «Deshacer». **Se llama con `$fn('iva', { importe: 100 })`**,
  con el nombre entre comillas (AU-163: lo que usa un paso se lee antes de que corra), en un «Código», en una expresión y
  en el código de un «Agente»; como herramienta de un «Agente» se elige de la lista y solo se cambia en «Funciones».
  **Qué puede**: calcular con sus entradas (`$json`) y leer con `$col` por las conexiones del paso que la llama; si lee
  una colección a la que el paso no está conectado, el paso lo marca y su botón la conecta. En una expresión, que no
  tiene conexiones (AU-46), no se puede llamar a una que lee. **Qué no puede**: guardar (guarda quien la llama, con su
  permiso, y así un «Sí» nunca vale para un código que el paso no enseña), leer las filas o los pasos de quien la llama,
  los valores de la página, ni llamar a otra función: lo que corre un paso es lo que nombra. La caja lo cumple aunque
  llegue a esos nombres por otro camino (`globalThis`, código hecho de un texto): mientras corre, no son los del paso.
  Lo que entra y lo que devuelve se copia como datos, así que nada suyo corre después con los permisos del paso. **La copia**: el documento publicado la lleva en `functions`; un borrador nunca, y «Con cambios»,
  «Publicar» y «Probar» lo leen con las de ahora. **La pantalla** es «Funciones», en el «⋯» de la lista y del editor
  (`docs/design-guide.md`): guardar, eliminar y probar piden un dispositivo personal, como publicar (decisión 13).
  Las pruebas de una función corren en la caja como un «Probar» que no guarda nada, con conexiones de solo leer a las
  colecciones que nombra.
  Las pruebas: `packages/automations/src/savedFunctions.test.ts`, `apps/sandbox/test/functions.test.ts`,
  `packages/store/src/savedFunctions.test.ts`, `apps/server/src/automations/functions.test.ts`,
  `apps/boni-web/src/automations/functions.test.ts` y `automations-functions.spec.ts` (`e2e-boni` y, con la caja de
  verdad, `e2e-boni-desktop`).
  Cuando falla (AU-146 y AU-147):
  - **Límites**: 200 funciones (`FUNCTION_LIMITS`), con 8 entradas, 20 pruebas y 20.000 caracteres de código cada una.
    Los campos no dejan escribir más; la 201 dice «Ya hay 200 funciones…» y no se guarda, tampoco al deshacer una
    eliminada; el código de más se marca, y una prueba con más de 5.000 caracteres entre sus valores lo dice.
    Una plantilla tiene como mucho cuatro pasos.
  - **Errores**: sin red o con el servidor caído, lo escrito sigue con «Sin guardar» y se guarda al volver a pulsar. Un
    servidor de antes lo dice («necesita un servidor más nuevo») y no marca las llamadas que no puede comprobar. Un
    fallo dentro de una función es un fallo del paso que la llama, y en sus pruebas sale bajo la que falló. Eliminada
    o con otro nombre, lo publicado sigue con su copia, y los borradores que la llaman o la tienen de herramienta quedan
    marcados y no se publican. «Eliminar» y «Descartar cambios» se deshacen, también lo escrito y sin guardar.
  - **Conflicto**: si cambió en otra ventana no se pisa: «Recargar» o «Sobrescribir». Un nombre que ya tiene otra se
    rechaza. Si una cambia, o se elimina, con «Publicar» abierto, no se publica: se dice cuál y la pantalla sale otra vez,
    con lo que cambia (tarea 267; la app devuelve la huella de cada función que se le enseñó, como el `rev` del borrador).
  - **Vacío**: sin ninguna función, la pantalla dice «Sin funciones», con «Nueva función». Un valor vacío en una prueba es «nada». En «Buscar» del
    lienzo, una plantilla que no aparece dice «Nada con «…»», como un paso.
  - **Móvil**: ninguna de las dos se ofrece: allí las automatizaciones se miran y no se cambian (AU-74).

### 5.13 Migración

- **AU-150** (F16, hecho) · Los flujos guardados se convierten por código a automatizaciones, con sus versiones:
  cada paso a su tipo, «Solo si» a un «Si», «Para cada» al trabajo por fila, «Función» + «Aplicar cambios» a «Código»
  + «Colección». La conversión se prueba antes de desplegar con copias de los flujos del dueño y con los de Boni. Lo
  que no se pueda convertir queda apagado con su aviso; nada se borra.
  En la F16: la conversión es el traductor de AU-143 (`planToAutomation`) aplicado a cada versión de cada flujo, con
  la tabla de AU-223; lo que hace igual lo dice AU-224, y cuándo pasa, qué ve el dueño y cómo vuelve, AU-225. «Función» y
  «Aplicar cambios» no pasan todavía a «Código» + «Colección»: se convierten en dos «Acción de Boni» con sus acciones
  de hoy, que guardan lo que D-52 promete (se repite, la misma huella, todo o nada, una sola propuesta) y que un
  «Código» con `$col` no da. Pasarán a «Código» + «Colección» con las funciones guardadas (AU-147, F19), por la
  migración de tipos (AU-08). Antes de desplegar, sobre una copia de la cuenta del dueño y con el último commit que
  aún tiene los dos motores, se hacen dos cosas: la conversión en seco, y la repetición de las últimas ejecuciones
  de cada flujo (hasta 20) en los dos motores, sin escribir, con lo que los modelos contestaron entonces donde el
  registro lo guarda y con un modelo de guion donde no. El informe dice, por flujo, cuántas versiones convierte, qué
  pasos salen, «Lo que cambia» y en cuántas de esas ejecuciones los dos piden lo mismo, sin textos suyos; esa copia
  y ese informe nunca entran en el repositorio. Solo se despliega si todas coinciden o su diferencia es una de «Lo
  que cambia». No se corren los dos motores a la vez en su cuenta de verdad: doblaría las llamadas a modelos y
  retrasaría lo que quiere usar. La prueba: `apps/server/src/automations/convert.test.ts`.
  Desde la tarea 154 (§5.16): qué «Modelo» lleva cada paso convertido lo dice AU-245 (ninguno).
  Hecho en S1 (`apps/server/src/automations/convert.ts`): se convierten por código los flujos del dueño que se inician
  a mano o a su hora; los de Boni y los que inicia otra cosa (un correo, el chat de página) siguen siendo flujos
  hasta S2. Lo que no se puede convertir queda apagado con su aviso, como dice la regla (decidido el 2026-12-03: una
  automatización antigua que no se puede convertir se apaga ya, sin esperar a que se quite el motor de
  antes). Hecho (tarea 187): un flujo suyo que la conversión alcanza y no convierte (su fila `kept`,
  que dice por qué paso a paso) está apagado desde el despliegue que lo trae, con el motor de antes aún dentro:
  nada lo corre por ningún camino (el reloj, «Ejecutar», `flows.run` y la lista del planificador, un botón de página
  y el chat de página); encenderlo se niega con su porqué (`flow-unconvertible`); la lista dice «Apagada», y su
  editor y la franja, «No se puede convertir: un paso …». Cómo se guarda: no se escribe nada en su almacén;
  «apagado» se deduce de la fila de la conversión (`journal.flowOff`), así que su interruptor sigue como él lo dejó
  y no hay nada que deshacer. Los suyos que la conversión dejaba fuera por lo que los inicia (un registro que llega)
  se apagan igual, con el porqué «lo que la inicia aún no existe en las automatizaciones» (decidido el 2026-12-03: las que
  arrancan con algo que el motor nuevo aún no tiene también se apagan desde el próximo despliegue; de las
  automatizaciones de antes solo se usa la del correo, y lo demás se puede quitar). Así, tras ese despliegue el motor de antes no corre nada suyo. No se borra nada: borrar
  espera a AU-152 y a una lista por nombre que él vea antes. Los de Boni no se apagan por esto, y los del correo
  menos («Traer correo», «Leer correo», «Revisar instrucciones»): los convierte su código (AU-221), y uno guardado
  con el identificador de uno de Boni tampoco se apaga, digan lo que digan sus versiones. Lo que esperaba de antes (`waiting_runs`) lo termina el motor que lo empezó (AU-226).
  `boni conversion-check` nombra, por su orden, cada uno que se apaga con su porqué (`off`) y, aparte, los que se
  apagan por su disparador (`leftForTrigger`); sus nombres, solo con `--detalle`, para leerlos antes de un
  despliegue, impresos y nunca guardados (`convert.test.ts` y `agent.test.ts`, «AU-150 · …»). El informe en seco es `boni conversion-check <cuenta>` (`cli.ts`), sobre
  una copia que se borra al acabar: cuántos convierte, qué pasos salen, «Lo que cambia», por qué se queda cada uno y
  cuántos se pueden repetir, por el orden de los flujos y sin un nombre suyo. Falta: la repetición en los dos motores.
  Con lo de hoy no se puede hacer entera: las ejecuciones de antes no guardan lo que se escribió en el formulario de
  «A mano» (solo el correo que inició una), y los lectores llamarían a modelos; el informe cuenta cuáles se podrían
  repetir (`replay`). También faltan los flujos de Boni (S2) y que «Función» y «Aplicar cambios» se conviertan sobre
  flujos de verdad. Revisión de la fase (2026-12-03, tarea 130): el diseño se contradecía (aquí, apagado; en AU-225 y AU-228, corriendo en el motor de antes); el mismo día se decidió apagarla ya, y las tres dicen ahora lo mismo. Falta también que corra la prueba de que «Función» y «Aplicar cambios» guardan lo que D-52 promete (`convert.test.ts`, «AU-150 · …», es `it.todo`).
  No se hace (tarea 187; la fase se recortó el 2026-12-03: lo que solo servía para conservar las
  automatizaciones de antes no se construye, porque de ellas solo se usa la del correo): la repetición de las últimas
  ejecuciones en los dos motores antes de desplegar (los flujos suyos que no se convierten ya están apagados y nada
  los corre), y que «Función» y «Aplicar cambios» se conviertan sobre flujos de verdad y guarden lo que D-52 promete.
  Salen las dos pruebas pendientes que los pedían (`convert.test.ts`, «AU-150 · every saved flow…» y «AU-150 · the dry
  report…»). Lo que corre se queda: la conversión en seco (`boni conversion-check`) y su informe, y el apagado.
- **AU-223** (F16, en parte) · La tabla de traducción: cada cosa que el lenguaje de planes sabe decir tiene su fila,
  con el paso al que va o, si no lo tiene, dicho con su nombre. Una prueba recorre el lenguaje (las cuatro
  operaciones, `READERS`, los controles de `ask`, `REPLY_COMPONENTS`, `FNS`, los disparadores y las acciones de la
  lista) y falla si a algo le falta su fila: una pieza nueva del lenguaje no entra sin decir a qué se convierte.

  | De antes | Paso nuevo |
  |---|---|
  | Disparador «A mano», con sus entradas | «Disparado por el usuario», con sus «Campos que pide» |
  | Disparador «Programado» (cada hora, cada día, cada semana) | «Programada», con una regla y su hora |
  | Disparadores «Llega un correo», «Llega correo al buzón», el de la revisión y el del gasto | Los de AU-220 |
  | Disparador «Chat» | «Mensaje de chat» (AU-137) |
  | Llamada a `entities.query` · `entities.get` · `entities.aggregate` | «Colección»: Buscar filas · Leer una fila (por id, de la colección de donde viene el id) · Contar o sumar |
  | Llamada a `entities.create` · `entities.update` · `entities.delete` | «Colección»: Crear una fila · Modificar filas · Eliminar filas, con su celda en «Preguntar» (AU-230); modificar y eliminar por id, sobre «Las filas que llegan» de la colección de donde viene el id |
  | Llamada a `notify` | «Avisar» |
  | Llamada a una pieza (`PIECES`) | Su paso de «Boni» (AU-127) |
  | Llamada a cualquier otra acción de la lista («Función» y «Aplicar cambios» entre ellas) | «Acción de Boni» |
  | Lector `fill` | «Extraer datos» |
  | Lectores `classify`, `label_each` | «Clasificar» |
  | Lectores `summarize`, `summarize_each` | «Resumir» |
  | Lector `rewrite` | «Escribir texto» |
  | Lectores `read_message`, `review_reading`, y cualquier lector dentro de una automatización de Boni | Su pieza de «Boni» (AU-127): «Lectora», «Revisora», «Decisora», «Rellenadora» |
  | Lectores `extract_tasks`, `answer_about` | «Lector de Boni» |
  | `ask`: `yesno` · `choice` · `several` · `text` | «Preguntar»: Sí o no · Una opción · Varias opciones · Texto |
  | `ask`: `number` · `date` · `file` | «Preguntar»: Un número · Una fecha · Un archivo (AU-222) |
  | `ask`: `rehearsal` | «Preguntar» · Ensayo: solo nace del plan de un turno; el motor corre en seco lo que queda y la tarjeta lo enseña |
  | `reply`: `text` · `number` · `list` · `table` · `chart` | «Responder», con «Se ve como» (AU-222) |
  | `reply`: `run` | «Responder» · Ejecución: solo nace del plan de un turno |
  | «Solo si» (`when`) | Un «Si» delante: el paso cuelga de «sí», y lo que seguía, de las dos salidas |
  | «Para cada» (`each`) | El trabajo por fila (AU-13); con «Separar una lista» delante si la lista no eran filas |
  | «Junto con» (`zip`) | «Combinar» por posición |
  | Una referencia a otro paso (`{ref}`) | Una expresión que lo cita por su nombre: `{{ $('Buscar').first().json.titulo }}` |
  | Una referencia a una entrada del disparador | Una expresión que cita el disparador: `{{ $('Disparado por el usuario').first().json.mes }}` |
  | Un literal (`lit`) | El valor, tal cual |
  | Una cita de lo que escribió el dueño (`quote`) | El valor, con la etiqueta de su mano: solo nace del plan de un turno |
  | El porqué de una llamada (`why`) | Se queda en el paso y se enseña donde hoy, como texto llano de quien lo escribió; no es la «Nota» del dueño |
  | Las 24 funciones (`FNS`) | Una expresión cada una (`count` es `.length`; `concat`, texto con `{{ }}`; `today` y `add_days`, `$today` y `.plus`), con una fila por función en el traductor |
  | `case` que elige una colección, una acción o un paso | «Elegir rama», con una rama por valor y en cada una el paso con su literal (AU-26) |

  La forma: los pasos quedan en fila, en su orden, cada uno unido al anterior. Un paso que corría una vez sigue
  corriendo una vez, lleguen las filas que lleguen («Solo la primera fila», o «Juntar en una» delante si leía la
  lista entera), y uno cuyo anterior no da filas sigue como seguía («Seguir sin filas»). Los topes de la lista
  (hasta 50 vueltas de «Para cada», 40 pasos, tres niveles) se quedan como validación de lo convertido: lo que
  cabía, cabe. Sin equivalente en una automatización publicada, y dicho así al convertir: nada de lo que hoy puede
  guardar un flujo (lo comprueba la prueba con `checkFlow`); el «Ensayo» y «Ejecución» solo existen en un turno. La
  prueba: `packages/agent/test/plan-to-automation.test.ts`.
  Hecho en E1: `planToAutomation` y su tabla `TRANSLATION` (`packages/agent/src/convert.ts`), pura: el mismo plan da
  el mismo documento. La prueba recorre operaciones, formas, átomos, `READERS`, los controles de `ask`,
  `REPLY_COMPONENTS`, `FNS`, los disparadores, cada acción de `coreTools` y cada pieza: todas tienen su fila, y un
  paso de cada una da su paso o dice por qué no lo tiene (`UNTRANSLATED_REASONS`, una lista cerrada); un argumento sin
  sitio se dice, no se pierde. Cada función es una expresión que da lo mismo que la de antes sobre los mismos valores,
  y falla donde fallaba. La forma: «Juntar en una» delante de lo que corría una vez si lo anterior puede dar más de
  una fila; «Solo si», un «Editar» que calcula la condición y un «Si»; «Para cada», siempre con «Separar una lista»
  delante (también sobre filas: cada vuelta lleva la etiqueta de toda la lista, más estricta, nunca menos); «Junto
  con», «Combinar» por posición. Sin paso todavía, y dicho así al convertir: `entities.get`, `entities.update` y
  `entities.delete` por id (hasta C1d, abajo: el paso nuevo necesita la colección y el plan solo da la fila, `noCollection`; menos el
  `entities.get` del correo que la inició, que es la fila del disparador); el `case` que elige colección (`chooses`,
  «Elegir rama»); `reply` de número con unidad o título (`laterPhase`, AU-222; `ask` de número, fecha y archivo, `reply` de un
  número solo y de lista, tabla y gráfica de las filas de una consulta ya se convierten);
  el «Agente» del chat (AU-137); el porqué en «Colección» y «Avisar»; `question`, `ask` y `given` de `classify`; y
  `fill` fuera de «Leer correo», cuyos campos no son fijos; un «Cada cuántas decisiones» fuera de 10–500. Un paso con
  una forma que no conoce se dice y no rompe la conversión. Hecho en S1 (C1d lo cambia, abajo): `entities.update` y `entities.delete` por
  identificador siguen sin paso: el flujo que los usa se queda en el motor de antes y lo dice (AU-228); para
  traducirlos, un paso «Colección» que modifique o elimine la fila que le llega tendría que saber de qué colección
  es antes de correr. Confirmado el 2026-11-18: un flujo que modifica o elimina una fila por su
  id se queda en el motor de antes por ahora. No elegido: convertirlo con ese paso como «Acción de
  Boni», que correría la acción por su nombre sin que el lienzo dijera sobre qué colección escribe.
  Hecho en C1d: leer, modificar y eliminar por id tienen paso cuando el traductor sigue el id hasta donde salió.
  Decidido el 2026-12-02, entre tres maneras: la A. Si el id es el de una fila de una búsqueda
  cuya colección está escrita en el plan y esa búsqueda es el paso justo anterior (`$q[0].id`, o `$item.id` dentro
  de «Para cada» sobre ella), o el de la fila que acaba de crear (`$c.id`), el paso es «Modificar filas» o
  «Eliminar filas» de esa colección sobre «Las filas que llegan», con «Preguntar», y le llega la fila misma: la
  primera sola («Solo la primera fila») o cada una dentro de «Para cada»; no hay segunda lectura. Si el id está
  escrito en el plan, el servidor dice al traducir en qué colección está esa fila (`rowCollectionIn`, una lectura
  del almacén por id), y delante va «Leer una fila» de esa colección; igual con el correo que inició el flujo
  (`$mail`: la colección del disparador) y con los ids de un `entities.search` con el tipo escrito. Un
  `entities.get` por id es ese «Leer una fila». Un id escrito cuya fila ya no está no se traduce y lo dice
  (`noCollection`, con la llamada de su id). Un id que no se sigue hasta una colección (un `entities.search` sin
  tipo, el de un lector, uno hecho con `case` o `concat`) se queda en el motor de antes con `noCollection`, y el de
  una búsqueda que no es el paso justo anterior, con `notExpressible`: sin estado «por elegir», sin cambio en el
  lienzo y sin regla nueva. Si a ese paso le llega una fila de otra colección (el dueño cambió la búsqueda), falla con
  `row.notSaved` antes de preguntar a `decide` y no escribe nada (AU-121). Una búsqueda sin filas no escribe nada,
  donde antes `$q[0].id` fallaba. Medido (A-15): 50 flujos con diez ids escritos cada uno, sobre 3.000 filas, se
  convierten en 129–210 ms de CPU, y una apertura que vuelve a traducir los 25 que se quedan, en 14–15 ms. No
  elegidas: B, convertirlo en «Acción de Boni», porque el lienzo no diría en qué colección escribe (lo mismo que se
  descartó el 2026-11-18); C, un estado «por elegir» en el que el dueño nombra la colección en el lienzo, porque añade un
  estado y una pantalla en boni-web y no sirve para los turnos, que no tienen lienzo. La prueba:
  `plan-to-automation.test.ts`, `convert.test.ts` y `turn.test.ts`.
  Hecho el 2026-12-24 (tarea 130): la comprobación con `checkFlow` (`convert.test.ts`, «AU-223 · everything a flow can
  be saved with …»): cada acción, lector, control y respuesta que un flujo puede guardar tiene su paso, menos una lista
  cerrada, y cada cosa de ella se dice al convertir con su nombre y su motivo: los lectores de Boni fuera de su
  automatización (`read_message`, `review_reading`), un `fill` con campos que se calculan al correr, `ask` de archivo y
  de ensayo, la pregunta de un lector (`question`, `ask` y `given`), el porqué de una acción que no es de Boni, un número
  con unidad o título, una lista, tabla o gráfica sin una consulta justo delante (y de ellas la agrupación de una lista,
  la unidad de una gráfica y la que no es de barras), y un `case` que elige la colección (`chooses`).
  Y la de los topes (`plan-to-automation.test.ts`, «AU-223 · what fitted …»): 40 pasos con su condición, su lista de
  50 filas y tres niveles corren enteros. Un paso del plan da hasta ocho, y los 200 que una ejecución admite
  por defecto no bastaban: el documento convertido con más de 200 pasos lleva su límite puesto en los que tiene. Igual con
  las filas escritas (1.000 por defecto) y las llamadas a modelos (20, donde un flujo tenía 40), sin pasar nunca del
  máximo de AU-17.
  Desde la tarea 130 no hay motor de antes en el que quedarse: un flujo guardado con algo sin paso queda apagado con su
  porqué (AU-150) y archivado, y un turno corre paso a paso (AU-267), así que nada se pierde ni falla en silencio.
  Falta: lo que la tabla da por convertido y la conversión solo dice, que es esa lista cerrada (menos los lectores de
  Boni y el ensayo, que la tabla ya deja fuera) y los ids que no se siguen (arriba).
- **AU-224** (F16, hecho) · Convertida, hace lo mismo. Con las mismas entradas y las mismas respuestas de los
  modelos, la automatización convertida hace las mismas llamadas a lectores con el mismo valor de entrada, las
  mismas lecturas, y pide a la política las mismas escrituras, en el mismo orden y con las mismas etiquetas de lo
  que viene de fuera, que el flujo de antes. Lo comprueba una prueba diferencial: el ensayo en seco del motor de
  antes contra «Probar» del nuevo, sobre cada fila de la tabla de AU-223, las cuatro de Boni y flujos inventados con
  la forma de los de un usuario (una búsqueda sin resultados, una lista de 50, un «Solo si» falso, un lector que
  falla). Donde el paso nuevo es más estrecho o se comporta distinto, la conversión no lo calla: lo calcula por
  automatización como «Lo que cambia», con frases de una lista cerrada. Las de esta fase: «Antes escribía sin
  preguntar cuando la iniciabas tú; ahora pregunta» (AU-230); «Los textos de más de 4.000 caracteres se recortan»
  (AU-57); «Lo que escribe una ejecución se deshace entero» (AU-18); «Sus límites son los de una automatización»
  (AU-17); «Antes elegía la Decisora; ahora clasifica el modelo lector» (`readerClassifies`, un `classify` que se
  vuelve «Clasificar», decisión del dueño para S1). Cuando el motor de antes se va (AU-152), la prueba se queda con lo que el motor de antes hacía, grabado en
  ficheros, para que el traductor del turno no cambie sin verse. La prueba:
  `packages/agent/test/plan-to-automation.test.ts`.
  Hecho en E1: «Lo que cambia» (`CHANGES`): las cuatro frases, calculadas por conversión: «asksNow» si un flujo que
  iniciaba él escribe, «textsCut» si lee con un modelo, «undoWhole» si escribe, «automationLimits» si es un flujo (un
  turno se queda sin ella). Y un flujo convertido corre en el motor nuevo con colecciones inventadas: cada lectura una
  vez, con tres filas y con ninguna, y lo que escribe propuesto (`plan-to-automation.test.ts`). Falta (S1): la prueba
  diferencial contra el ensayo en seco del motor de antes, con respuestas de modelo guionizadas, sobre la tabla de
  AU-223, las cuatro de Boni y los flujos inventados.
  Hecho en S2: la prueba diferencial del servidor (`apps/server/src/automations/convert.test.ts`) sobre flujos con la
  forma de los de un usuario, guardados y convertidos como los suyos: uno por la hora, una búsqueda sin filas, una
  lista de 50, un «Solo si» falso y uno que solo cuenta; el ensayo en seco del motor de antes y «Probar» del nuevo
  piden el mismo número de escrituras (1, 0, 50, 0 y 0), las de antes todas propuestas, y ninguno escribe nada. «Probar» no
  contaba lo que un paso preguntaría: ahora lo da aparte (`wouldAsk`), sin sumarlo a lo que escribiría; pintarlo en
  su pantalla es de la E2. Falta (S2b): lectores con respuestas guionizadas y uno que falla, que cada escritura sea
  la misma (colección, valores y orden, no solo cuántas), las etiquetas de lo que viene de fuera paso a paso, cada
  fila de la tabla de AU-223 y las cuatro de Boni.
  Hecho en S2c: «Aviso del presupuesto»: el «Probar» del flujo de antes y el de la automatización convertida dicen el
  mismo aviso con las cifras del mes, y ninguno lo envía (`models.test.ts`). Lo que cambia sin frase: el aviso que da
  su «Avisar» lleva la integridad del código («own»), como el que daba el código, donde el paso del flujo decía
  «model». Falta: las tres del correo y lo que queda de S2b.
  Hecho en S2b (PR 2b): «Leer correo» (`apps/server/src/mail.test.ts`, «AU-224 AU-254 · …»): los mismos correos
  inventados, leídos con un lector guionizado por el flujo de antes y por la automatización convertida, proponen lo
  mismo (colección, clase, título, día, horas, el correo de donde viene y que es de fuera) y, aceptada cada tarjeta,
  escriben los mismos valores con las mismas etiquetas (de fuera, personal, del mismo remitente). Lo que cambia sin
  frase: lo que lo leyó (antes `code:extension:correo`; ahora `model:leer-correo:p-reader`, la etiqueta sigue a la
  fila, AU-255) y una fuente `user-edit:automation:leer-correo` más, que no sube su integridad. «Traer correo» y
  «Revisar la guía» siguen sin diferencial propia. Falta: cada fila de la tabla de AU-223 con lectores que fallan. Revisión de la fase (2026-12-03, tarea 130): falta la diferencial entera: la de `plan-to-automation.test.ts` («AU-224 · …») es `it.todo`, y no se cubren cada fila de la tabla de AU-223, un lector que falla, ni «Traer correo» y «Revisar instrucciones». Además, una frase de «Lo que cambia» no es la de la lista: la app dice «No acepta sola: lo decide «Permiso»» (`auto.conv.change.permissionDecides`) donde AU-254 dice «Ya no acepta sola: lo decide «Permiso»».
  No se hace (tarea 187; la fase se recortó el 2026-12-03: lo que solo servía para conservar las
  automatizaciones de antes no se construye, porque de ellas solo se usa la del correo): la diferencial entera contra el
  motor de antes (cada fila de la tabla de AU-223, un lector que falla, «Traer correo» y «Revisar instrucciones»),
  grabar en ficheros lo que el motor de antes hacía cuando se vaya (AU-152), y cambiar la frase de «Lo que cambia» por
  la de AU-254: «Lo que cambia» solo lo ve quien tiene flujos de antes convertidos. Sale la prueba pendiente que la
  pedía (`plan-to-automation.test.ts`, «AU-224 · with the same inputs…»). Lo que corre se queda como está: «Lo que
  cambia» (E1), la diferencial del servidor (S2), la del «Aviso del presupuesto» (S2c) y la de «Leer correo» (S2b),
  que guarda la automatización del correo.
  Corregido (tarea 356, 2026-12-30): una referencia dentro de una lista (`$t1.items`, `$t1.items[0].x`, `$t1.x`) se lee
  como la leía el motor de antes (`at` de `values.ts`); se traducía a una clave que las listas de JavaScript no tienen,
  y el paso no recibía nada. Las convertidas antes se corrigen una sola vez cada una, al abrir el almacén (`convertedLists.ts`):
  la que corre, con una versión nueva «De Boni», y la anterior se queda en «Versiones»; el borrador, conservando lo que
  él cambió; sus horas siguen contando desde cuando contaban, y una de la papelera se corrige cuando se recupera. Si
  después vuelve a la anterior, se queda como él la deja. La prueba: `plan-to-automation.test.ts` («AU-223 ·
  a path into a list…») y `convertedLists.test.ts`.
  Desde la tarea 130 el motor de antes no está: las pruebas dicen lo que la automatización propone y guarda, con los
  valores que daba entonces, sin comparar con él.
- **AU-225** (F16, hecho) · Cuándo se convierte, qué ve el dueño, cómo lo comprueba y cómo vuelve. Una vez: al abrir
  su almacén tras el despliegue que la trae, por código, sin modelo y sin que él haga nada. Para el dueño es un solo
  momento: se decidió (2026-11-17) que nada de estas fases se despliega hasta acabar la F16, así que ese despliegue es
  el primero que le trae «Automatizaciones» y el mismo que convierte todos sus flujos, los de Boni y los chats de
  sus páginas. Antes, una copia del almacén. Cada flujo se convierte en una transacción y la conversión se puede
  repetir sin duplicar nada: en `main`, mientras la fase se construye, alcanza a más flujos con cada PR (AU-228), y la
  franja lista los que lleva. Conserva
  el identificador (los botones de página, el bloque «Chat» y el mapa lo siguen nombrando), el nombre, encendido o
  apagado, y su horario. Cada versión del flujo es una versión de la automatización, con su número, su fecha y su
  autor, marcada «Convertida» en «Versiones»; la publicada es la que corría. Un borrador a medias (`flow_drafts`) es
  su borrador. Los sitios de los pasos no se guardan: los pone «Ordenar».
  Lo que ve: la primera vez que abre «Automatizaciones» (donde estaba «Flujos»), la lista con las suyas y las cuatro
  de Boni y, arriba, una franja: «Convertidas en automatizaciones». La franja lista las convertidas y dice de
  cada una «Hace lo mismo» o «Lo que cambia» (AU-224) y, desde entonces, cómo le va: «3 ejecuciones desde la
  conversión · ninguna falló». Se queda hasta que él la cierra, y después está en «⋯ → Conversión». Un aviso en la
  app, una vez, lleva a ella. En la lista, «Formato anterior» no sale: todo está convertido. Un flujo con una
  versión que no se puede convertir se queda sin esa versión y lo cuenta («2 versiones de antes no se pudieron
  convertir»); si es la que corría, no se convierte: el flujo se queda apagado con el aviso de AU-150 (apagada ya,
  decidido el 2026-12-03), y cuando una versión posterior se convierte, la automatización nace apagada y él la enciende.
  Cómo lo comprueba: la abre, ve sus pasos, pulsa «Probar» con la última entrada con la que corrió (AU-94) y compara
  con las ejecuciones de antes, que siguen en «Ejecuciones» (AU-227).
  Cómo vuelve, de menos a más. Apagarla, con su interruptor: una convertida nunca escribe sola (AU-230), así que lo
  peor que hace una conversión mala es proponer algo que no toca, avisar de más o fallar, y se ve en la franja.
  Mientras el motor de antes sigue en la app (hasta el PR de AU-152), «⋯ → Volver al formato anterior» en esa
  automatización: vuelve a correr el flujo como estaba y la automatización queda apagada, sin borrarse; «Convertir
  otra vez» lo deshace. Y entera, la copia de antes de convertir con la versión anterior de las apps. Después de
  AU-152 quedan la primera y la última, y un traductor corregido puede convertir otra vez desde el archivo. Nada se
  borra: las tablas `flows`
  y `flow_drafts` se quedan como archivo, sin que nada las lea para correr. La prueba:
  `apps/server/src/automations/convert.test.ts` y `e2e-boni/automations-before.spec.ts`.
  Hecho en S1: la conversión al abrir el almacén (`AgentHost.store`), una transacción por flujo (`adoptFlow`), que
  se puede repetir sin escribir nada; conserva el identificador, el nombre, el interruptor y el horario; cada versión
  que se traduce entera es una versión con su número en orden, su fecha, su autor y la versión del flujo de la que
  viene (`flow`), y las otras se cuentan (`skipped`); «Volver al formato anterior» (`revertFlow`) y «Convertir otra vez»
  (`reconvertFlow`, que dice `changed` si el flujo tuvo una versión mientras corría como antes); y lo que la vista de
  la automatización necesita para la franja (`AutomationView.conversion`). La automatización nace con el
  interruptor del flujo y no apagada: una que corría a su hora sigue haciéndolo, y lo que escribe propone. La
  excepción (tarea 187): la de un flujo que estaba apagado por no poder convertirse (AU-150) nace apagada cuando una
  versión posterior se convierte, y él la enciende («AU-150 · AU-225 · S1: … is born off …»). En la franja, una que
  no se pudo convertir dice «Apagada» y por qué.
  Hecho en P1 de la F16: las rutas `GET` y `POST /api/agent/automations/conversion` (la lista; «Cerrar», guardado
  para la cuenta) y `POST /api/agent/automations/:id/conversion` («Volver al formato anterior» y «Convertir otra
  vez»), por la acción `automations.convert` desde un dispositivo personal, y `automations.read` con la parte
  `conversion` (`apps/server/src/automations/conversion.ts`). La lista sale de las filas de la conversión y de dos
  cuentas por el índice de las ejecuciones (`automationRunsIn`, `automationFailedIn`): con 200 y un año de
  ejecuciones, dentro de su tiempo (A-15). En la app: la franja encima de la lista, por nombre, cada una con su
  estado si no es «Convertida», «N ejecuciones desde la conversión · ninguna falló» y «Hace lo mismo» o «Lo que
  cambia» plegado; «N versiones de antes no se pudieron convertir»; «Cerrar» la lleva a «⋯ → Conversión»; el aviso
  de la app, una vez por dispositivo, con «Ver»; «Convertida» en «Versiones»; y «⋯ → Volver al formato anterior»,
  que la deja apagada con «Formato anterior» en lugar del interruptor y cancela en el mismo paso lo que esperaba
  respuesta, y «⋯ → Convertir otra vez», con el interruptor como el dueño lo dejó antes de volver (apagada sigue
  apagada). Ninguna de las dos cambia una versión ni pone un «Sí», «Volver al de Boni» tampoco; ninguna es de un
  modelo ni del MCP; desde un dispositivo compartido se ven y se niegan
  (`convert.test.ts` y `e2e-boni/automations-before.spec.ts`, «AU-225 · …»). Falta: el borrador a medias
  (`flow_drafts`), que no se convierte; y, después de AU-152, «Convertir otra vez» desde el archivo. Revisión de la fase (2026-12-03, tarea 130): falta también que «Formato anterior» deje de salir en la lista: hoy sale para los flujos que no se convierten, y se va con AU-152.
  No se hace (tarea 187; la fase se recortó el 2026-12-03: lo que solo servía para conservar las
  automatizaciones de antes no se construye, porque de ellas solo se usa la del correo): convertir el borrador a medias
  (`flow_drafts`), que se queda como archivo; «Convertir otra vez» desde el archivo después de AU-152; y nada más para
  «Volver al formato anterior» ni para «Convertir otra vez»: las dos se quedan como están mientras el motor de antes
  sigue dentro y se van con él (AU-152). «Formato anterior» tampoco gana nada: los flujos que no se convierten ya
  dicen «Apagada» con su porqué (AU-150), y la clave se va con AU-152.
  Desde la tarea 130 no hay vuelta atrás: «Volver al formato anterior» y «Convertir otra vez» se quitaron con el motor
  de antes (AU-152). Una que había vuelto al flujo es otra vez su automatización en la apertura siguiente, con el
  interruptor que tenía; si mientras tanto él cambió el flujo, lo apagó o lo eliminó, vuelve apagada, y una versión suya se queda en el archivo. La conversión y su lista siguen para una copia de antes. La prueba: `convert.test.ts` («AU-152 · AU-225 · …»).
- **AU-226** (F16, hecho) · Lo que estaba a medias al convertir no se pierde ni se hace dos veces. Una propuesta
  de un flujo que espera en la Bandeja guarda el acto ya resuelto: se acepta o se rechaza como siempre, sin motor.
  Una ejecución de antes que espera (una pregunta, o una confirmación en una conversación: `waiting_runs`) la
  reanuda el motor que la empezó mientras exista, nunca el otro; al quitarlo (AU-152), la que aún espere se cierra
  con «Caducada · Ejecutar otra vez». Las preguntas y las propuestas del correo son datos del correo, no
  ejecuciones: siguen
  igual. Un flujo programado corre una vez en cada hueco: la conversión lleva a `AutomationScheduler` la última hora
  en que corrió, así que ni repite el hueco de hoy ni se salta el siguiente. El correo que llega durante la
  conversión se lee una vez: «Traer correo» y «Leer correo» cambian de motor en la misma transacción, y lo que dice
  si un correo ya se leyó es un dato del correo, no del motor, así que cambiar de motor ni lo relee ni lo salta. La
  prueba:
  `apps/server/src/automations/convert.test.ts`.
  Hecho en S1: el programado corre una vez en cada hueco: la conversión cuenta las horas desde la última vez que
  corrió (o desde que se guardó), como el programador de antes.
  Hecho en S2: una propuesta que dejó en la Bandeja una ejecución de antes se acepta igual con el flujo ya convertido,
  y aceptarla no inicia ninguna ejecución del motor nuevo; una ejecución de antes que espera una pregunta al
  convertir la sigue el motor de antes al responderla, y su fila se copia como «De antes» en la primera apertura del
  almacén después de acabar (antes la copia se daba por hecha con ella esperando y nunca la copiaba: ahora la copia
  se reintenta en cada apertura mientras quede una sin acabar). Hecho en
  S2b: «Traer correo» y «Leer correo» cambian de motor en la misma transacción (`convertBoniFlows`). Hecho el 2026-12-24
  (tarea 130): la prueba de que ese cambio no relee ni salta ningún correo, con dos esperando su turno, y lo
  mismo al volver al formato anterior (`apps/server/src/mail.test.ts`, «AU-226 · …»). Falta: cerrar con «Caducada ·
  Ejecutar otra vez» lo que aún espere cuando se quite el motor, que va con AU-152.
  Hecho (tarea 130, 2026-12-30): al abrir la cuenta, antes de convertir, lo que aún esperaba en el motor de antes (una
  pregunta, una confirmación, un flujo propuesto) se cierra como «Caducada» (`endFlowWaits`); una propuesta de escribir
  sigue en la Bandeja y se acepta igual. Pruebas: `packages/agent/test/requests.test.ts` y `convert.test.ts`
  («AU-226 · …»).
- **AU-227** (F16, hecho) · El historial de antes y el volumen. Las ejecuciones de un flujo siguen en
  «Ejecuciones» de su automatización como filas de resumen, marcadas «De antes»: cuándo, cómo acabó, cuánto tardó y
  qué versión, como las recortadas de AU-103, sin sus pasos (que siguen en «Registro», donde están hoy). Se copian
  por tandas de 200, con el servidor libre entre una y otra, después de convertir y sin esperar por ellas. Conservan
  su identificador de ejecución: «Deshacer lo que hizo» sigue valiendo para ellas. No cuentan para las 100 enteras
  de AU-103. Medido con el volumen de un año antes de salir (A-15, `@boni/pace`): 50 flujos con 60 versiones cada
  uno se convierten en menos de 5 s; 20.000 ejecuciones con 200.000 pasos se copian sin que una petición espere más
  de 100 ms por ello; y abrir «Ejecuciones» de «Leer correo» con 11.000 filas va en el tiempo de AU-103. El turno
  también se mide: un plan de diez pasos sin lectores no tarda en el motor nuevo más de 250 ms más que en el de
  antes (sus expresiones corren en la caja). La prueba: `apps/server/src/automations/convert.test.ts`.
  Hecho en S1: las ejecuciones de antes se copian como filas «De antes» con su identificador, por tandas de 200 con
  el servidor libre entre una y otra, y «Deshacer lo que hizo» sigue valiendo; medidos con `@boni/pace`, 50 flujos de
  60 versiones se convierten en menos de 5 s y cada tanda sobre 20.000 ejecuciones con 200.000 pasos va en menos de
  100 ms. Hecho en C1c: el turno, un plan de diez pasos sin lectores sobre 3.000 filas, no tarda en el motor nuevo más
  de 250 ms más que en el de antes (`turn.test.ts`). Hecho en S2:
  abrir «Ejecuciones» de «Leer correo» con 11.000 filas (`apps/server/src/automations/mail.test.ts`,
  «AU-253 AU-220 · …»). Hecho el 2026-12-24 (tarea 130): las «De antes» no ocupan sitio entre las 100 enteras. Lo
  hacían: tras «Volver al formato anterior» y convertir otra vez, las copiadas eran más nuevas que las propias y
  recortaban hasta treinta antes de tiempo (`pruneAutomationRuns`; `convert.test.ts`, «AU-227 · …»).
- **AU-228** (F16, hecho) · El orden. En cada commit de `main`, a cada flujo o automatización lo corre un motor
  y solo uno, y todo lo que corría sigue corriendo, salvo lo que la conversión alcanza y no puede convertir, que se
  apaga con su aviso (AU-150; apagada ya, decidido el 2026-12-03). Primero entran el traductor y los pasos de «Boni», sin que nada
  los use. Luego la conversión, que en la misma transacción crea la automatización y deja de correr el flujo, y que
  convierte un flujo solo cuando quien lo inicia ya sabe iniciar su automatización: primero los de «A mano» y los
  programados, con los botones de página y `flows.run`; después, cada uno en el PR que muda a quien lo llama, los
  de Boni (el correo, la revisión, el gasto) y el chat de página; y el MCP y las propuestas del asistente. Un flujo
  aún sin convertir sigue en el motor de antes, con «Formato anterior». Eso es `main` mientras se construye: al dueño le llega todo junto (AU-225). Mientras conviven, los dos motores cuentan en el mismo presupuesto de modelos y
  en los mismos topes del día, y una ejecución la termina el motor que la empezó (AU-226). El turno pasa el último,
  detrás de la prueba diferencial de `decide`
  (AU-230). Y solo cuando nada importa ya el motor ni el editor de antes, se quitan (AU-152). Una prueba lo guarda
  mientras dura: ningún identificador tiene a la vez un flujo que corre y una automatización encendida, y los
  ficheros que ya se mudaron no importan `flows.ts` ni `Agent.background`. La prueba:
  `apps/server/src/automations/convert.test.ts`.
  Hecho en S1: los de «A mano» y los programados, con los botones de página y `flows.run`, que inician la
  automatización publicada (el planificador ve los convertidos como flujos que puede iniciar; uno que lo intente con un
  valor escrito por un modelo o de fuera se niega, `flow-input-outside`, porque el disparador de «A mano» lo daría
  como escrito por el dueño). Un flujo cuya versión en marcha no se traduce entera, o que no se podría publicar, se queda
  como flujo con su porqué y se prueba otra vez en cada apertura; desde la tarea 187 se queda apagado (AU-150), así
  que ningún motor lo corre. La prueba de que ningún identificador corre
  en los dos. Una actualización o un borrado por identificador (`entities.update`, `entities.delete`) aún no tiene
  paso (no nombra la colección que cambia): el flujo que los usa se queda. Hecho en C1d: lo tiene cuando su id se
  sigue hasta su colección (AU-223, la opción A elegida); los demás se quedan con su porqué. La prueba diferencial
  corre un flujo que busca y modifica cada fila en seco en el motor de antes y en «Probar» convertido: las mismas
  escrituras, todas preguntadas y ninguna hecha (la regla cambia a propósito: P7 antes, «Preguntar» ahora, AU-230).
  Falta: Boni, el chat de página, el MCP y
  las propuestas del asistente, y la prueba de que los ficheros mudados no importan el motor de antes. Revisión de la fase (2026-12-03, tarea 130): falta que corra la prueba de que los ficheros mudados no importan `flows.ts` ni `Agent.background` (`convert.test.ts`, «AU-228 · …», es `it.todo`), y una de que los dos motores cuentan en el mismo presupuesto y en los mismos topes del día.
  Hecho (tarea 130, 2026-12-30): queda un solo motor para lo guardado, y ningún fichero importa el de antes
  (`convert.test.ts`, «AU-152 AU-228 · …»).
- **AU-151** (F14b, hecho) · Mientras tanto conviven: la lista enseña las dos clases y un flujo de antes abre el
  editor de antes, marcado «formato anterior».
  En la F14b: «Nueva» crea siempre una automatización del formato nuevo. Un flujo de antes abre su editor de siempre,
  con «Formato anterior» junto a su nombre, y sigue encendido, apagado y ejecutándose como estaba.
  Se acabó con la tarea 130 (2026-12-30): la lista enseña solo automatizaciones (AU-152).
- **AU-152** (F16, hecho) · Al terminar se quitan el motor de listas, el editor viejo y sus pruebas, y los
  principios y la guía de diseño se reescriben en el mismo PR.
  En la F16: es el último PR de la fase. No puede salir mientras quede un flujo que modifica o elimina una fila por
  un id que el traductor no sigue hasta su colección (AU-223: desde C1d sigue el de una búsqueda, una creación, el
  correo, una búsqueda con tipo o uno escrito; uno que viene de un campo o de un lector se queda en el motor de
  antes, confirmado por ahora). El despliegue de la F16 sale con todo lo demás y con el motor de antes
  dormido: nada en la app dice «Formato anterior», porque todo está convertido, y el motor de antes solo corre si el dueño
  pulsa «Volver al formato anterior» (AU-225). Cuando él dice que las convertidas valen, se mezcla este PR y sale en el
  despliegue siguiente. Es contraer después de comprobar, y así se decidió (decisión 21). Desde el diseño de
  la tarea 184 (§5.18): tampoco puede salir mientras un turno pueda ir al motor de antes; lo que tiene que ser
  verdad antes de empezarlo son las seis condiciones de AU-266. Se van: el editor de
  antes (`FlowEditor.tsx`, `FlowStepPanel.tsx`, `ExprField.tsx`, `FlowPreview.tsx`, `core/flowLayout.ts`,
  `core/flowEdit.ts`), las entradas del motor de antes que ya nadie llama (`turn` con `flow` o con el chat de una
  página, `dryRun` de un flujo y el segundo plano de los programados), el catálogo y `checkFlow` de
  `apps/server/src/flows.ts`, `flowScheduler.ts`, las rutas y las
  acciones `flows.*`, la clave «Formato anterior» y las pruebas de todo ello. Se quedan: el lenguaje de planes con
  `validatePlan` y `checkPlan` (es lo que escribe el modelo, A-01), sus funciones, el traductor de los turnos,
  `rounds.ts`, los lectores, el código de las piezas, el ejecutor de los pasos (abajo), las tablas `flows` y
  `flow_drafts` como archivo cuando ya nada escriba en ellas (abajo), y `runs` y `run_steps` para los turnos. El mapa
  (`boniMap.ts`, `BoniMap.tsx`) se calcula solo de automatizaciones, y gana la flecha «avisa» (de la tarea 83). En el
  mismo PR se reescriben los principios que hablan de flujos (D-41, D-43, D-44, D-47 a D-53, D-55, D-61, A-16, A-19,
  I-24, I-27), cada uno con su prueba apuntando a la del motor nuevo, `docs/flujos.md` y `docs/sistema.md` dicen
  arriba que los sustituye este documento, y la guía de diseño pierde el editor de antes. La prueba:
  `e2e-boni/automations-before.spec.ts` (ningún «Formato anterior») y `apps/server/src/automations/convert.test.ts`
  (nada importa lo que se fue).
  **Plan corregido el 2026-12-25 (tarea 292)**, tras leer el código entero en la revisión de la tarea 287: tal como
  estaba escrito, quitarlo habría parado el motor nuevo. Nada de esto está construido, y empezarlo sigue siendo
  decisión del dueño (AU-266).
  - **`advance` y `runSteps` no son solo del motor de antes: se quedan.** El motor nuevo corre con ellos cada
    «Acción de Boni»: `Agent.boniCall` hace un plan de un paso y llama a `runBackground` o a `runDry`, que van a
    `advance` y de ahí a `runSteps`. Por ahí pasan también aceptar una propuesta, seguir tras una respuesta o una
    confirmación, y el ensayo de un turno. Decir que `turn`, `dryRun` y `background` «traducen y llaman al motor
    nuevo» sería un círculo: el motor nuevo volvería a llamarlos. Lo que se va es quien les da un flujo entero;
    ellos quedan como el ejecutor de un paso, con sus etiquetas, su diario, su auditoría y sus tarjetas, y su nombre
    y su comentario lo dicen. Sacar de ellos el camino de un solo paso es otra tarea, después y solo si se ve útil.
  - **La tabla `flows` aún no es un archivo.** `ensureFlow` escribe en ella los flujos de Boni en cada mirada al
    correo (`mail.ts`: «Traer correo» y la revisión siempre, «Leer correo» mientras no esté convertido), en cada aviso
    del gasto (`models.ts`), al abrir la cuenta y al pedir la lista o el mapa (`boniFlowsCurrent`), cuando falta la fila
    o cambió el plan de Boni. El aviso, además, sigue a su flujo (`followBoniFlow` traduce la versión de la tabla);
    «Leer correo» y la revisión siguen ya a su dibujo (`followDrawn`), y «Traer correo» se queda como se convirtió.
    Antes, los cuatro salen del código sin pasar por un plan, y `mail.ts` y `models.ts` dejan de pedir la fila, también
    para saber si está encendida.
  - **`onNewEngine` pide una fila de conversión, y solo la escribe convertir un flujo.** Una cuenta nueva sin fila en
    `flows` no la tendría nunca, y su correo no correría como automatización. El mismo PR que deja de escribir la
    tabla crea las de Boni directamente y cambia esa pregunta por la de si la automatización existe y es suya.
  - **Un flujo de Boni puede seguir en el motor de antes sin fecha de salida.** «Traer correo» y «Leer correo» se
    convierten juntos o ninguno, y una versión que el dueño guardó de «Leer correo» no se convierte nunca (`his`), se
    traduzca o no: los dos se quedan. La revisión se queda por la suya o mientras «Leer correo» se quede, y «Traer correo» y el aviso del gasto por una
    que no se traduzca entera. Lo mismo hace «Volver al formato anterior» en uno de Boni. Al quitar el motor, su correo
    dejaría de leerse. Es una decisión del dueño antes de empezar. Lo recomendado: corre la versión de Boni, y la suya
    queda en el archivo, dicha en «Conversión» con su nombre.
  - **Un flujo creado con el servidor en marcha no se convierte hasta la apertura siguiente** (`convertFlows` corre al
    abrir la cuenta; el chat de una página, además, en su primer mensaje). Primero se cierran las puertas que crean
    flujos (`POST /api/agent/flows`, las filas de la colección, la propuesta del asistente y el chat de una página,
    que nace y se cambia como flujo: `createChat` y `updateChat` de `pageChat.ts`), y el PR de la retirada
    llega después de una apertura con ellas cerradas.
  - **Lo que las piezas nuevas toman prestado sale antes a un sitio suyo:** `MAIL_FLOW` y `REVIEW_FLOW`
    (`flows.ts`, que importan `automations/runs.ts`, `notices.ts`, `mailAgain.ts`, `agentReview.ts`, `accuracy.ts` y
    `origin.ts`); `lastSlot`, `graceOf` y `Schedule` (`flowScheduler.ts`, que importa `automations/scheduler.ts`); y, en la app,
    las dos esperas del borrador de `core/flowEdit.ts` (el editor nuevo) con lo que usan de él `DeciderFacts.tsx` y
    `BoniMap.tsx`, y lo que `BoniMap.tsx` y `core/agent.ts` usan de `core/flowLayout.ts`. Con eso corre la prueba
    pendiente de AU-228 y se cumple la condición (5) de AU-266.
  - **El orden, en cinco PR.** (1) Mudar lo prestado, sin que cambie nada, con la prueba de AU-228. (2) Los documentos
    de Boni desde el código y la decisión de la versión propia; `flows` deja de escribirse, y una prueba lo guarda:
    abrir la cuenta, la lista, el mapa, una mirada al correo y un aviso del gasto no tocan la tabla. (3) Cerrar las puertas que crean flujos. (4) Tras
    una entrega con lo anterior, ninguno de Boni en el motor de antes y la palabra del dueño, quitar el editor, las rutas, las acciones, el programador y
    las entradas; lo que aún espere se cierra como «Caducada» (AU-226). (5) Los principios, la guía y los documentos,
    si no cupieron en el (4). El mapa, «Ver en el mapa», señalar y lo que Boni ve de la pantalla ya conocen las
    automatizaciones, con sus pasos y sus ejecuciones (tareas 292 y 300): el (4) solo les quita los flujos. Al
    planificador ya no se le ofrecen las acciones de los flujos cuando no queda ninguno sin convertir
    (`flowToolsGone`, `agent.ts`).
  - **Lo que lo prueba, además:** con lo de antes fuera, una «Acción de Boni» corre de verdad y en «Probar», una
    propuesta se acepta, y una respuesta y una confirmación siguen su ejecución.
  - **Hecho (tarea 130, 2026-12-30).** Se quitaron el editor de antes, `flows.ts`, `flowScheduler.ts`, `flowActions.ts`,
    sus rutas, sus acciones y sus herramientas del MCP, y las entradas del agente que recibían un flujo entero. Se queda
    lo que dice el plan corregido: el lenguaje de planes y su ejecutor de un paso, el traductor, los lectores, las
    piezas y las tablas `flows`, `flow_drafts`, `flow_conversions`, `runs` y `run_steps`, que nada borra. La conversión
    sigue corriendo al abrir una cuenta, para una copia de antes. Un botón de página o un mensaje que nombraba un flujo
    abre o inicia la automatización con ese id. Sobre las versiones propias de «Leer correo»: corre la de Boni, y la
    suya queda en el archivo, dicho en «Lo que cambia» («Funciona la de Boni; la que cambiaste queda guardada»).
    Una convertida nacía cerrada a las páginas, y el botón que iniciaba su flujo se habría quedado sin efecto: al abrir
    la cuenta, la que un botón nombra se abre a las páginas en una versión «De Boni», salvo que la que corre sea del
    dueño (`convertedButtons.ts`, AU-111). Pruebas: `convert.test.ts` («AU-152 …»), `convertedButtons.test.ts`,
    `automationsCollection.test.ts` («AU-152 · …») y `e2e-boni/automations-before.spec.ts` («AU-152 · …»).
- **AU-229** (F16, hecho) · El teléfono, el escritorio y el MCP no se quedan atrás. El teléfono ve, ejecuta,
  enciende y apaga las convertidas como cualquier otra (AU-74), ve el aviso de la conversión y sigue sin editar. Una
  app anterior al despliegue no se rompe: cuando el motor de antes se quita (AU-152), `GET /api/agent/flows` contesta
  una versión más con la lista vacía, y después se va. `Net.kt` y `paths.cjs` no cambian: dejan pasar `api/agent`
  entero; si un PR de la fase necesita una ruta fuera de ahí, entra en los dos a la vez. Cada cambio de
  `apps/boni-web` sale con su versión de escritorio (I-05). Para el MCP, AU-144. La prueba:
  `e2e-boni/automations-before.spec.ts`.
  Hecho en P1 de la F16: en el teléfono, el aviso de la conversión lleva a la lista con la franja; una convertida se
  mira, se ejecuta y se enciende o apaga, sin «⋯» (y se publica desde la tarea 434, D-190); una en el flujo de antes dice «Formato anterior» y no tiene interruptor; ir y volver entre el flujo y la automatización no se ofrece. Las rutas nuevas están
  bajo `api/agent`, así que `Net.kt` y `paths.cjs` no cambian («AU-229 · …»). Falta: `GET /api/agent/flows` con la
  lista vacía cuando se quite el motor de antes (AU-152), y el MCP (AU-144).
  Hecho (tareas 130 y 287, 2026-12-31): `GET /api/agent/flows` contestó una lista vacía en las versiones 75 a 78, y ya no
  está: ninguna ruta de los flujos contesta (`agent.test.ts`, «AU-229 · …»). Ya no hay una «en el flujo de antes» en el teléfono.

### 5.14 Dónde se cumple cada condición

| | Condición | Dónde |
|---|---|---|
| C1 | Como n8n | §3.1; el grafo y las filas (AU-01 a AU-19); el lienzo y la vista del paso (AU-62 a AU-74); probar, publicar y ejecuciones (§5.8) |
| C2 | Sin opciones de golpe | La cabecera con lo justo (AU-62); las tres columnas (AU-70); las reglas AU-75 a AU-87 |
| C3 | JavaScript | Expresiones (AU-22 a AU-28) y «Código» (AU-30 a AU-39), con `$col` para consultar con filtros (AU-31) |
| C4 | IA conectada a colecciones | «Agente» (AU-50 a AU-59); «Lecturas»: las decide la IA o las hace el código (AU-51) |
| C5 | Límites en las conexiones | AU-40 a AU-48: No, Preguntar o Sí por acción; «Solo estas filas» y «Solo estos campos», también por acción |
| C6 | «Automatizaciones» | AU-60 |
| C7 | Páginas y toda la app | AU-130 a AU-139 y la tabla de elementos del §5.11. Los valores de un formulario van a una IA o ajustan una búsqueda que pinta una gráfica: AU-132, AU-134 y el criterio de la F17 |
| C8 | Control y usable | Las reglas con prueba (AU-75 a AU-87); el boceto; el lienzo se construye primero y el dueño lo prueba antes de seguir (F14b) |
| C9 | La cola | §9 |
| C10 | Rehacer sin forzar | Formato y motor nuevos (§5.1, §5.2, §7); migración (§5.13) |
| C11 | Estudiar n8n | §3: lo que se toma, lo que se mejora y lo que no; lo que queda fuera va después, en una fase propia (decisión 9 del §10) |

### 5.15 Lo que Boni aprende de sus respuestas

Decisión 10 del §10: una automatización hace lo que es para y nunca se cambia a sí misma; lo que Boni aprende de
lo que el dueño contesta lo junta Boni, fuera, y lo que cambie se propone a la vista. No es un sistema nuevo (T-05):

| Lo que ya hay | Lo que se extiende |
|---|---|
| Las decisiones por ámbito y sus cuentas (`docs/fiabilidad.md`; `earned` y `backOff` en `packages/agent/src/decisions.ts`) | Un ámbito más: la celda (automatización, paso, colección y acción), sea de una conexión o el «Permiso» de un «Colección» |
| «Solo» en un ámbito: se propone a las 20 decisiones con el 95 % y Boni lo apaga cuando falla | La sugerencia de AU-209 y la pausa de AU-210. El «Solo» de una automatización es la celda en «Sí», y esa solo la pone su mano (decisión 13) |
| Las sugerencias (`docs/preferencias.md`, clase 5), como mucho una al día, y el interruptor «Aprender» | Son las mismas (AU-212) |
| «Revisar la guía»: un revisor con un modelo | AU-211, que llega después, con la F16 (decisión 16) |

**Cómo se ve la seudoaceptación.** Boni no acepta por su cuenta la propuesta de una ejecución, tampoco con pruebas:
lo único que guarda sin preguntar es el «Sí» de una versión publicada, y ese lo pone su mano (decisión 13, AU-188).
Lo que AU-186 dejó abierto se cierra así. La seudoaceptación de `docs/fiabilidad.md` es, en una automatización, lo
que se ve: en la conexión, la cuenta bajo la celda; en la Bandeja, la misma cuenta en la tarjeta de la propuesta; y,
cuando las pruebas llegan, una sugerencia de abrir la celda (AU-208, AU-209).

- **AU-207** (F15, hecho) · Las señales las junta el código, sin ningún modelo, y solo de actos de su mano en un
  dispositivo personal. Por cada celda y cada ejecución hay una decisión, no una por fila: la propuesta aceptada
  (acierto) o rechazada (fallo); y, de lo que se guardó (aceptado, o con «Sí»), deshacer la ejecución, o que su mano
  cambie esos mismos campos o mande a la papelera una de sus filas en los 7 días siguientes (fallo: «corregida»). Lo
  guardado con «Sí» que nadie toca en 7 días es un acierto. Vale lo último: una propuesta aceptada y luego deshecha
  o corregida cuenta una vez, como fallo. «Su mano» es una operación del registro hecha a mano desde un dispositivo
  personal: no cuenta lo que cambia otra ejecución, un asistente ni una importación. Se guardan donde las decisiones de `docs/fiabilidad.md`,
  con la celda como ámbito y la huella del paso (AU-43): cambiar sus instrucciones, su código o sus conexiones
  empieza otra cuenta, porque lo aceptado era de otro paso. Aceptar, rechazar y deshacer cuentan en el momento; lo que
  cambió su mano se mira una vez al día en el registro de operaciones, por las operaciones de cada ejecución (AU-18),
  nunca en cada petición, y se mide con un año de ejecuciones (A-15). Se podan con sus ejecuciones. La prueba:
  `apps/server/src/automations/learning.test.ts`.
  Hecho en S3 (`automations/learning.ts`): `recordRun` deja una decisión por celda en «Sí» que guardó al terminar la
  ejecución; `learnAnswer` (rutas de aceptar y rechazar de la Bandeja, `agent.ts`) una por celda que preguntó, solo
  desde un dispositivo personal y una vez; `learnUndo` («Deshacer lo que hizo») las pasa a fallo; y `judgeCells`, una
  vez al día en el tick del planificador, mira el registro por los índices de las decisiones (`decisions_at`,
  migración 33), de cada ejecución y de sus filas, una consulta por ejecución (`handOpsOnRun`): su mano cambiando los mismos campos, mandando a la
  papelera, sacando de ella lo que la ejecución mandó o deshaciendo una de sus operaciones. El ámbito es la celda con
  la huella del paso sin los modos (`cellPrint`): pasar de «Preguntar» a «Sí» sigue la misma cuenta. Una ejecución
  cancelada mientras esperaba no llega a terminar y lo que guardó con «Sí» no cuenta.
  Desde la tarea 281: cada tarjeta de una fila (AU-251) guarda la fila que creó, y corregir otra de la misma ejecución
  no la cuenta como fallo; «Deshacer» de un «Rechazar» retira ese «No», y cuenta lo que conteste después
  (`unlearnAnswer`), aunque la pausa que causara sigue hasta que él la quite (AU-210); y no son una corrección la hora que propuso Boni, «Ya lo hice» ni «Enlazar» (`corrected`,
  `proposalEdits.ts`). Las pruebas: `mail.test.ts` («AU-207 · each card counts by its own row…») y
  `proposalEdits.test.ts`.
- **AU-208** (F15, hecho) · La cuenta está a la vista y la pinta el código. Bajo la celda, en la tabla de
  conexiones (donde «lo usa», AU-179) y junto al «Permiso» de un «Colección»: «18 de 20 aceptadas» con «Preguntar»,
  «12 de 12 sin deshacer» con «Sí»; nada hasta que hay 5 decisiones. En la tarjeta de la propuesta de una ejecución,
  una línea por paso: «Has aceptado 18 de las últimas 20 de «Analista» en Notas». Es un número, no una ayuda. La
  prueba: `e2e-boni/automations-ai.spec.ts`.
  Hecho en P2 de la F15: `GET …/automations/:id/learning` (`automations.read`, parte `learning`) da cada celda
  publicada con su modo, sus decisiones, sus aciertos y si está en pausa (`learningOf`), y la tabla de conexiones lo
  pinta bajo la celda desde 5 decisiones: «18 de 20 aceptadas», «12 de 12 sin deshacer», y «Sí · en pausa» en
  pausa; nada si el borrador cambió el modo de la celda, porque la cuenta es de la publicada. Falta: la línea en la
  tarjeta de la propuesta y junto al «Permiso» de un «Colección» (P3).
  Hecho en el segundo PR de lo que quedaba (tarea 129, 2026-12-24): junto al «Permiso» de un «Colección» publicado
  («18 de 20 aceptadas»; con «Crear o modificar», cada acción la suya) y en la tarjeta de la propuesta, una línea por
  paso: «Has aceptado 18 de las últimas 20 de «Analista» en Notas», de la versión que corrió. La da `GET
  /api/agent/proposals` (`accepted`, `acceptedReader`); un servidor de antes no la da y no se pinta nada. Las pruebas:
  `learning.test.ts`, `connections.test.ts` y `e2e-boni/automations-agent.spec.ts` («AU-42 · AU-208 · …», «AU-208 ·
  …»).
- **AU-209** (F15, hecho) · Con 20 decisiones y el 95 % aceptadas en una celda con «Preguntar», Boni lo sugiere
  una vez, con la forma de una sugerencia de siempre: «Has aceptado 20 de 20 propuestas de «Analista» en Notas.
  ¿Quieres que guarde sin preguntar?» [Abrir] [No]. «Abrir» lleva a esa celda en el editor: ponerla en «Sí» es un
  toque suyo y publicar otro (decisión 13). Boni nunca pone un «Sí», ni en el borrador. Un «No» no se repite mientras
  el paso no cambie. No hay sugerencia para «Eliminar»: eso lo decide él sin que Boni lo empuje. Las celdas con su
  cuenta salen también en Ajustes › Decisiones, con las demás. Ese «No» y la pausa de AU-210 se guardan en el almacén
  del usuario, con las decisiones (D-02), con su registro y su Deshacer. La prueba:
  `apps/server/src/automations/learning.test.ts`.
  Hecho en S3: la sugerencia es un aviso de la ejecución que la ganó («suggested», `notices.ts`), con el día
  compartido con «Revisar la guía» (`maySuggest`, `learning/suggested`), y no toca la versión ni el borrador;
  `declineSuggestion` guarda el «No» y solo desde un dispositivo personal. Hecho en P2 de la F15: `GET /api/agent/requests` lista también lo que
  espera (`learning`: las sugerencias sin «No» de una celda que sigue en «Preguntar», y las pausas de una celda que
  sigue en «Sí» con la misma huella), con `mayDecide` por dispositivo; la Bandeja lo pinta como una tarjeta
  («Sugerencia», «Ordenar tareas: Analista en Tareas», «19 de 20 aceptadas») con [Abrir] y [No]; «No» va por
  `automations.learn` (`POST …/automations/:id/learning`, que nombra la celda y nunca su huella ni un «Sí»), y en un
  dispositivo compartido la tarjeta solo se lee («Solo desde un dispositivo personal»). Con 200 automatizaciones y
  un año de respuestas cada hora entre sus celdas, la lista vuelve a pedirse dentro de su tiempo (`learning.test.ts`,
  A-15). Ese límite falló cuatro de cinco veces en CI (65.2, 64.6, 60.8 y
  65.5 ms contra 50) y estuvo en cuarentena: la lista tarda de 10 a 12 ms, y una recolección de 42 ms de lo que dejó
  la preparación de la prueba caía dentro. Vuelve con `measure` de `@boni/pace`, que recoge antes de medir y lee el
  tiempo de CPU del hilo (tarea 182).
  Hecho en la tarea 129 (2026-12-24): «Abrir» abre el paso en esa celda, a la vista, señalada un momento y con el foco
  en ella (en el móvil, para leerla; si el borrador ya no tiene el paso, lo dice y deja el lienzo). Ajustes › Decisiones
  lista bajo «Automatizaciones» cada celda publicada con su cuenta desde 5 decisiones, su pausa o su última respuesta
  (`cells` de `GET /api/agent/decisions`, `learnedCells`; `accuracy()` sigue dando solo los ámbitos de Boni). El «No»
  y «Quitar pausa» tienen «Deshacer», en su aviso, con Ctrl+Z y en esa lista: `automations.learn` admite también
  `undecline` y `repause`, que devuelven la sugerencia con su día o la pausa como estaba. El estado de cada celda sigue
  en el ajuste `automations/learning`, sin migrar nada, y cada acto (la pausa de Boni, sus dos respuestas y el deshacer
  de cada una) es además una línea de «Auditoría», con los ids de la celda y sus nombres al leerla. Un «No» guardado
  antes también se deshace; una pausa quitada antes no, porque no se guardó cómo era. Decidido con la recomendada (2026-12-24): lo que se guarda sigue siendo
  el ajuste, y el registro es el de «Auditoría»; la otra, filas con su operación en el registro de cambios, pedía mudar
  lo ya contestado. Falta: el texto de la tarjeta de arriba, con la pregunta; hoy dice
  la celda y «19 de 20 aceptadas».
  Hecho en el segundo PR de lo que quedaba (tarea 129, 2026-12-24): la tarjeta de arriba dice «Has aceptado 19 de 20
  propuestas de «Analista» en Notas. ¿Quieres que guarde sin preguntar?» (`e2e-boni/automations-ai.spec.ts`).
- **AU-210** (F15, hecho) · Cuando un «Sí» falla, Boni vuelve a preguntar. Con tres fallos seguidos, o uno de
  cada cinco en las últimas 20 decisiones (la regla de `docs/fiabilidad.md`), esa celda queda en pausa: las
  ejecuciones la tratan como «Preguntar». La versión publicada no cambia (decisión 10): la pausa se guarda aparte, el
  servidor la lee junto al «Sí» (AU-188) y solo puede bajar, nunca subir (como `lowerYes`). La celda dice «Sí · en
  pausa», y un aviso en la app lo cuenta una vez: «Boni vuelve a preguntar en «Analista» · Notas: deshiciste 3
  seguidas» [Quitar pausa]. Quitarla es un toque suyo en un dispositivo personal; publicar una versión con ese paso
  cambiado también la quita. La decisión 10 no nombra esta pausa: extiende a la celda lo que `docs/fiabilidad.md` ya
  hace cuando «Solo» falla, y que Boni baje un «Sí» que puso su mano se decidió el 2026-11-17 (decisión 16);
  la otra era quedarse en el aviso, sin pausa. La prueba: `apps/server/src/automations/learning.test.ts`.
  Hecho en S3: `backOff` de `@boni/agent` sobre las últimas 20 juzgadas de la celda (así, un fallo en las tres
  primeras ya es uno de cada cinco); la pausa se guarda aparte y `pausedDoc` la aplica al ejecutar y al seguir
  (`lowerCells`, que solo baja), por la huella del paso: publicar ese paso cambiado la deja atrás. `unpause` la quita
  solo desde un dispositivo personal y cuenta desde ahí. Hecho en P2 de la F15: «Sí · en pausa» en la celda
  (AU-208) y la tarjeta «En pausa» de la Bandeja, «3 seguidas deshechas, rechazadas o corregidas», con [Quitar
  pausa] por `automations.learn`, solo desde un dispositivo personal (`learning.test.ts`,
  `automations-ai.spec.ts`). Una ejecución que esperaba y sigue lee la pausa puesta mientras tanto (prueba del
  cierre, 2026-12-04, en `learning.test.ts`). Hecho en la tarea 129: su registro y su «Deshacer», los de AU-209;
  deshecho, la celda vuelve a la pausa que tenía, salvo que Boni la haya pausado otra vez o ya no esté en «Sí».
- **AU-211** (F16, hecho) · Lo que necesita un modelo para aprender: un revisor que mira lo que el dueño corrigió y
  propone
  un cambio en las «Instrucciones» de un «Agente», un ejemplo, o filas en una colección que el paso lee. Lo propone
  como un cambio del borrador que el dueño ve con su antes y su después, acepta (con `lowerYes`) y publica: nunca cambia
  lo publicado. Es una de las automatizaciones de Boni, que se abren, se limitan y se apagan, como «Revisar la guía»,
  y llega con ellas (F16; decisión 16). La F15 le deja hecho lo que no necesita un modelo: las señales
  (AU-207) y dónde se ven (AU-208).
  En la F16 (§5.17; decisión 31): es una sola automatización de Boni, «Revisar instrucciones», para los
  pasos que leen con un modelo: la «Lectora» de «Leer correo» y cada «Agente». Sustituye a «Revisar la guía» y a la
  «Revisar los agentes» que el diseño de la fase añadía aparte: con la guía del correo en los paneles de sus pasos
  (AU-249), revisar la guía y revisar un «Agente» son lo mismo sobre otra cosa. Sus pasos: «Cuando tus decisiones
  lo piden» → «Tus decisiones» → «Revisora» → «Medir repitiendo» → «Sugerencia», y su interruptor. La inician las
  decisiones de su mano sobre lo que propuso un paso (las señales de AU-207), cuando ese paso junta las que pide
  «Cada cuántas decisiones» (10 a 500; nace en 20). Un lector en cuarentena (sin herramientas; lo que lee es dato,
  nunca una orden) recibe las «Instrucciones» o las «Indicaciones» de ese paso y los casos que el dueño corrigió o
  rechazó, con lo que venía de fuera marcado, y propone un cambio en ellas o un ejemplo. Las reglas de remitente
  las encuentra el código, sin modelo, como hoy (`ruleCandidates`). Antes de sugerirlo, Boni lo mide: repite en
  seco hasta 20 de esos casos con el cambio, sin escribir nada, y solo lo sugiere si acierta más que lo publicado;
  medir gasta de su propio tope (45 lecturas al día, en el código). La sugerencia es un aviso en la app con «Ver
  el cambio»: un cambio del borrador con su antes y su después, que el dueño acepta (con `lowerYes`) y publica él; una
  descartada no se repite en una semana, como hoy. Como mucho una revisión y una sugerencia al día, contando las de
  AU-212; apagada con «Aprender», o apagando la automatización.
  De lo que la decisión 10 dejó fuera de las automatizaciones, esto es lo único que entra en esta fase: el revisor
  que necesita un modelo. Lo demás no cambia de sitio: las señales, las cuentas, la sugerencia de abrir una celda y
  la pausa son de la F15 (AU-207 a AU-210, AU-212), código del servidor y no pasos, y ninguna de ellas pone ni quita
  un «Sí». La prueba: `apps/server/src/automations/boni.test.ts`.
  Hecho en la F16 (E2, parte 2a): «Revisar instrucciones» es una automatización «De: Boni» dibujada a mano con sus
  cinco pasos y su interruptor, nace con «Cada cuántas decisiones» en 20, y corre por `runBoni` una vez que «Leer
  correo» está en el motor nuevo (`review.ts`, `mail.ts`). Revisa los paneles de «Leer correo»: las reglas de
  remitente las encuentra el código (`ruleCandidates`), los ejemplos salen de sus decisiones, y la «Revisora» es un
  lector en cuarentena sin herramientas; «Medir repitiendo» repite en seco hasta 20 casos con el tope de 45 del
  revisor y solo sugiere si acierta más. La sugerencia espera en la Bandeja como «Sugerencia» con «Ver el cambio»
  (sus reglas y ejemplos antes y después, como texto plano; `InstructionsCard.tsx`): «Aceptar» la pone en el
  borrador por `lowerYes` y abre la automatización para que el dueño publique; nunca cambia lo publicado ni pone un «Sí»;
  «No» la aparta una semana; una al día; con «Aprender» o la automatización apagados no se ve; desde un dispositivo
  compartido solo se lee (`review.test.ts`, `mail.test.ts` del servidor y de la app, `automations-ai.spec.ts`,
  `mobile.spec.ts`).
  Hecho en la F16 (E2, parte 2b, primer PR): la «Revisora» recibe las «Indicaciones» publicadas de la «Lectora»
  fuera de las marcas (las ata el código en el puerto de Boni, `setReviewedText`; R1 solo deja pasar ese texto, de
  fuente «guide»), con los casos entre marcas, y puede proponerlas reescritas enteras (`review_reading`, hasta 4000
  caracteres). El código rechaza, antes de medir, un texto que copie lo de fuera: un enlace, una dirección o una
  cifra larga que su texto no tenía, o seis palabras seguidas de un caso (`copiesOutside`). Decidido
  (2026-12-03, opción A): el texto sugerido es suyo cuando lo acepta y lo publica él, sin marca nueva
  guardada; nada cambia en cómo se guardan las automatizaciones, y la opción B (el texto con su etiqueta «de fuera»
  guardada en el borrador hasta que lo edite a mano) no se construye. Lo que el filtro no para: una paráfrasis (lo
  que pide un correo dicho con otras palabras) lo pasa; lo que de verdad le guarda es la medida (solo se sugiere si
  acierta más de sus casos que el texto publicado) y que lo lee en «Ver el cambio» antes de «Aceptar» y
  «Publicar». «Medir repitiendo» ya no lee con `readOnce`: repite en seco la «Lectora» de «Leer correo» tal
  como está publicada, con solo el cambio (`repeat.ts`, `runTest` hasta ese paso, como «Probar»), y cada llamada al
  modelo cuenta antes en el tope de 45 del revisor; pasado el tope la medida para y no sugiere nada. «Ver el
  cambio» muestra el texto antes y después como texto plano, el nuevo marcado «de fuera»; «Aceptar» lo pone en el
  borrador solo si el texto del borrador sigue siendo el medido (uno que el dueño cambió después se queda suyo), y
  «No» aparta el texto de ese paso una semana (`review.test.ts`, `mail.test.ts` del servidor y de la app,
  `reading.test.ts`, `automations-ai.spec.ts`).
  Hecho en la F16 (E2, parte 2b, segundo PR): lo mismo para las «Instrucciones» de cada «Agente» de sus
  automatizaciones, con la misma «Revisar instrucciones» y su interruptor (`agentReview.ts`). La inicia su respuesta
  en la Bandeja a lo que propuso el paso (las señales de AU-207, desde la ruta de aceptar o rechazar), cuando ese
  paso junta «Cada cuántas decisiones» nuevas desde su última revisión; como mucho una revisión de un «Agente» al
  día, y las sugerencias cuentan en la una al día de todo lo que aprende. La «Revisora» lee solo los casos que el dueño
  rechazó o corrigió, marcados de fuera (la colección, lo que el paso leyó, lo que propuso y lo que hizo él), con el
  texto del paso atado por el código, y no da reglas ni ejemplos. El código rechaza el texto que copie los casos
  (`copiesOutside`), y lo mide repitiendo en seco el «Agente» publicado sobre hasta 20 de sus casos, la mitad de
  los que corrigió o rechazó y el resto de los que aceptó tal cual, con los pasos anteriores fijados de la
  ejecución de cada caso, y cada llamada en el tope de 45 del revisor. Un caso acierta si el paso repetido no
  escribe nada en esa colección cuando él lo rechazó, o escribe lo que aceptó, con lo que corrigió. Se mide sobre
  la versión publicada de ahora, aunque el caso viniera de una anterior, y se leen sus 60 decisiones más nuevas de
  cada paso; si en una automatización varios «Agente» juntan las suyas, se revisa el primero. «Ver el cambio» muestra solo el texto del
  «Agente», antes y después, el nuevo «de fuera»; «Aceptar» lo pone en el borrador por `lowerYes` y lo publica él
  (`mail.test.ts` del servidor y de la app, `automations-ai.spec.ts`).
  Lo que esto deja hacer, dicho claro: un «Agente» tiene conexiones y puede escribir, y su texto le llega a un
  modelo. Si una orden de un correo, parafraseada, entra en el texto sugerido y el dueño la acepta y publica, el
  «Agente» la sigue dentro de lo que el paso ya puede: por ejemplo, «Crea también una tarea para cada boletín»
  haría que proponga tareas en «Docencia» para los boletines. Lo que la sigue acotando: las conexiones del paso, sus
  celdas («Preguntar» o «Sí») y su «Como mucho», que la sugerencia no toca (`lowerYes` nunca pone un «Sí»); la
  política (A-01) en cada llamada; la medida, que solo sugiere lo que acierta más de sus casos; y que lo lee en
  «Ver el cambio» antes de «Aceptar» y «Publicar». Con su celda en «Preguntar», como en el ejemplo, cada tarea
  espera su «Aceptar»; con «Sí», se guardaría sin preguntar, hasta el «Como mucho» del paso.
  Hecho el 2026-12-24 (tarea 130): la medida compara bien lo que el dueño corrigió. Un valor corregido acierta si lleva
  lo que él puso y nada de lo que quitó; las fechas, las horas y las cifras, solo si son iguales (un instante, el mismo momento). Antes valía un
  parecido: «Revisar el acta» pasaba por «Revisar el acta de la junta», y dos fechas del mismo año, por la misma, así que
  lo publicado parecía acertar y no se sugería nada (`apps/server/src/mail.test.ts`, «AU-211 · part 2b: …»). Con
  pruebas también: la corrección de punta a punta, un paso que escribe en dos colecciones, un borrador cambiado después
  de medir, y «Cada cuántas decisiones» de 10 a 500.
  Hecho el 2026-12-30 (tarea 187, D-118): **ejemplos para un «Agente»**. El «Agente» tiene un parámetro más, detrás de
  «Añadir opción»: «Ejemplos», hasta 5, cada uno con su día, lo que llega («Llega») y lo que debe guardar («Debe
  guardar»; vacío, nada), de hasta 1500 caracteres por lado y siempre texto fijo. El dueño los escribe a mano o los propone
  «Revisar instrucciones», con la misma revisión, la misma medida y la misma tarjeta que el texto:
  - La «Revisora» solo **señala** decisiones, por el número de su línea, y se quedan dos como mucho. El ejemplo lo escribe
    el código (`agentExamples.ts`) de esa ejecución: lo que llegó al paso y lo que el dueño dejó de lo que propuso, con lo
    que corrigió. Puede proponer además un texto; se miden y se aceptan juntos.
  - Un «Agente» planifica, así que un ejemplo no lleva nada que un modelo que planifica no pueda ver (A-01, AU-197): un
    valor de fuera o privado es «…». Lo que el dueño corrigió no dice de dónde lo sacó, y pudo copiar una palabra o una
    cifra de un correo: se enseña solo si en esa ejecución nada de lo que leyeron los pasos de antes ni lo que buscó el
    propio «Agente» era de fuera o privado (`handles` en lo que guarda el paso); si no, es «…». Un paso que trabaja con
    correos aprende de los ejemplos qué guardar y qué no, y no cómo escribirlo: para eso está el texto. Un valor de más
    de 300 caracteres se corta y acaba en «…».
  - Hay ejemplo solo de una ejecución que pidió crear filas y nada más, contestada entera, sin una fila juntada con otra
    que ya había, con las lecturas a cargo del modelo y con cinco filas de entrada como mucho (una, en «Una vez por
    fila»). No lo hay si no enseñaría nada de lo que llegó, si una fila que guardó ya no está (deshecha o borrada) o si
    lo que leyó o guardó está cerrado a los modelos; si se cierra mientras la sugerencia espera, la sugerencia se va.
  - Se mide como el texto, pero nunca con las ejecuciones de las que salen los ejemplos ni con otras a las que les llegó lo
    mismo: acertarlas sería copiarlas.
  - «Ver el cambio» los enseña enteros, como texto plano. «Aceptar» los pone en el borrador y los publica el dueño; «No»
    aparta una semana todo el paso, su texto y sus ejemplos. Nada se aprende sin ese «Aceptar».
  - El modelo del «Agente» los recibe como dato, con una nota que solo va cuando hay alguno (`AGENT_EXAMPLES_NOTE`): el
    texto que se manda a los demás «Agente» es el mismo de antes. Salen de los datos del dueño, así que ningún otro modelo
    los recibe: ni «Pedir a Boni» (D-112), ni la conversación, ni un asistente conectado; lo que propongan en ese paso los
    deja como estaban. Un paquete que se
    exporta tampoco los lleva, y lo dice.
  - Al revisarlo se cerró un hueco de antes: las filas de «Incluir relacionadas» llevaban solo la etiqueta de la primera, y
    una de fuera detrás de una propia le llegaba como texto a un «Agente». Ahora la lista lleva la de todas.
  Lo que hay que saber: un ejemplo aceptado es texto del paso, como el que escribe el dueño, y si después se cierra a los
  modelos la colección de la que salió, el ejemplo se queda hasta que lo borre.
  No se construye lo tercero que decía esta decisión, proponer filas en una colección que el paso lee: un ejemplo enseña
  lo mismo sin escribir en los datos del dueño. Si un día hace falta, es otra propuesta.
  Cuando falla:
  - **Límites**: cinco ejemplos por paso (con cinco no hay «Añadir», y la revisión no propone más), 1500 caracteres por
    lado (el cuadro no deja escribir más; un ejemplo que no cabe no se propone), dos por sugerencia y 45 llamadas al día para medir.
  - **Errores**: sin red o si el servidor lo rechaza, lo escrito se queda con «Sin guardar» y «Reintentar»; un «Aceptar»
    que falla lo dice y la tarjeta sigue. «Aceptar» no tiene un «Deshacer» propio: lo publicado no ha cambiado, y un
    ejemplo se quita del paso con «Borrar». Si la revisión se corta o llega al tope, no sugiere nada y la siguiente empieza
    de nuevo.
  - **Conflicto**: un borrador cambiado en otra pestaña se avisa como cualquier cambio del paso. «Aceptar» añade los
    ejemplos a los que tenga el borrador entonces, sin repetir ninguno y hasta cinco.
  - **Vacío**: sin ejemplos, la opción no se ve y al modelo no le llega nada de esto; «Ver el cambio» dice «Ninguno».
  - **Móvil**: la tarjeta se lee y se contesta; el panel solo se lee, como el resto del paso (AU-74).
  Los casos para modelos de verdad están en `apps/server/eval/examples.ts` (qué señala la «Revisora», y cuánto acierta el
  «Agente» con el ejemplo y sin él): se corren a mano y con tope, y todavía no se han corrido. Con `--dry
  anthropic/claude-haiku-5.5` dice lo que costarían sin llamar a ningún modelo: unos 0,13 dólares cada pasada, 41 llamadas. Las pruebas: `apps/server/src/mail.test.ts`
  («AU-211 · D-118 · …»), `packages/automations/src/agent.test.ts`, `packages/agent/test/automation-ai.test.ts`,
  `automations-ai.spec.ts` y `automations-agent.spec.ts`.
  Lo que no se revisa: un «Agente» sin «Instrucciones» no se publica, y uno con una expresión en ellas no se revisa: su texto cambia
  en cada ejecución.
- **AU-212** (F15, hecho) · Los límites de aprender. El interruptor «Aprender» lo para todo: ni sugerencias ni
  pausas nuevas (las señales se siguen guardando, que son del dueño). Como mucho una sugerencia al día que no nazca de
  un chat, contando las de `docs/preferencias.md`. Nada de fuera mueve una cuenta: solo cuentan actos de su mano en
  un dispositivo personal, y aceptar algo con texto de fuera cuenta el acto, no el texto (P9). Ningún modelo ve una
  cuenta ni la cambia, y ninguna cuenta entra en lo que recibe un «Agente» (AU-197). Aprender nunca cambia una
  versión publicada ni pone un «Sí». La prueba: `apps/server/src/automations/learning.test.ts`.
  Hecho en S3: con «Aprender» apagado se guardan las decisiones y no hay sugerencia ni pausa nueva; una sugerencia
  al día entre todos los que aprenden; aceptar y rechazar cuentan desde las rutas de la Bandeja con su
  dispositivo, y deshacer desde `undoAutomationRun`, que pide un dispositivo personal (también por la acción
  `automations.undo_run`, que la política confirma con él, P21); y nada de S3 llama a un modelo ni pasa una cuenta
  a un paso.
  Con «Aprender» apagado, una sugerencia que ya esperaba en la Bandeja tampoco sale; al encenderlo vuelve (tarea 281).

**Cuando falla (AU-209 y AU-210, tarea 129).** Lo que se ve de la sugerencia, la pausa y sus «Deshacer»:

- **Límites**: Ajustes › Decisiones pinta una celda desde 5 decisiones (como AU-208), o con una pausa o una respuesta
  que deshacer; la cuenta mira las últimas 20. La lista no tiene tope: con 200 automatizaciones se mide (A-15).
- **Errores**: si el servidor no contesta o falla, la tarjeta o la fila se queda como estaba y lo dice, con su
  botón para volver a intentarlo; un «Deshacer» desde el aviso que no llegó, con Ctrl+Z en la Bandeja. Un servidor de antes (hasta el 0.8.133) contesta sin decir qué lo
  deshace, y la app no ofrece «Deshacer» ni la lista.
- **Conflicto**: contestada en otro dispositivo, o con otra versión publicada, «Deshacer» dice que ya no se puede y lee
  la lista otra vez; una pausa que Boni puso de nuevo no se pisa. Si el borrador ya no tiene el paso, «Abrir» lo dice y
  deja el lienzo; si tiene el paso y no ese permiso, abre el paso y lo dice.
- **Vacío**: sin ninguna celda que pintar no hay apartado «Automatizaciones».
- **Móvil**: la lista cabe a su ancho; «Abrir» lleva a «Páginas», al paso y a su celda, que allí solo se lee (AU-74).

**Cuando falla (lo que quedaba de la F15, tarea 129, 2026-12-24).** Los valores fijos con expresión, el código y las
herramientas de un «Agente», los cuatro lectores en el editor, la respuesta de una ejecución y la cuenta en la tarjeta:

- **Límites**: los del motor, dichos por sus puntos: con 8 herramientas (AU-58) o 12 campos (AU-53) ya no sale el botón
  de añadir; un nombre de herramienta no pasa de 40 letras; las filas por ejecución, las de «Como mucho» (AU-196). La respuesta entera de una ejecución se desplaza dentro de su cabecera.
- **Errores**: con un código vacío o con un error, «Probar paso» espera y lo dice donde está. Una expresión que falla dice
  por qué bajo ella; al ejecutar hace fallar el paso, por su «Si falla», sin guardar esa fila. Un servidor de antes no
  evalúa JavaScript en un fijo (no enseña su valor y el paso falla al ejecutar, sin guardar nada), ni da la cuenta de la
  tarjeta ni la respuesta entera: no se pinta la cuenta, y de la respuesta salen sus primeros 200 caracteres.
- **Conflicto**: el borrador cambiado en otra pestaña se trata como cualquier otro cambio del editor: se dice, y lo
  escrito aquí se queda. La cuenta de la tarjeta es la de la versión que corrió, aunque después se publique otra.
- **Vacío**: sin una prueba, una expresión no enseña valor; con menos de 5 decisiones no hay cuenta (AU-208); un
  «Agente» que no escribe ningún campo de una acción lo dice en su celda («ningún campo»).
- **Móvil**: el código y las herramientas se abren para leer, a su ancho, sin nada que escribir, añadir ni quitar (AU-74).

**Cuando falla (lo que quedaba de la F16, tarea 130, 2026-12-24).** Los paneles de las piezas de «Traer correo»,
«Revisar instrucciones» y «Aviso del presupuesto», su copia (AU-127) y el panel del bloque «Chat» (AU-137):

- **Límites**: «Cada cuántas decisiones» de 10 a 500, «Cuántos casos repite» de 1 a 20: fuera de ahí se dice bajo el campo
  y en la tarjeta al escribirlo, y no se publica. Los topes de Boni (45 llamadas al día, una sugerencia al día, un
  aviso al mes) se dicen y no se cambian; al pasar el de medir, no sugiere nada hasta otro día.
- **Errores**: sin red o si el servidor lo rechaza, el número escrito se queda y la cabecera dice «Sin guardar ·
  Reintentar»; una copia que no se hace lo dice en un aviso y deja abierta la original. El panel del chat no guarda nada
  (tarea 130): solo lleva a su automatización.
- **Conflicto**: una automatización cambiada en otra pestaña no se copia hasta que elige «Recargar» o «Sobrescribir».
- **Vacío**: una pieza sin nada que cambiar dice «Nada que cambiar»; un chat cuya automatización se borró dice «Este
  chat ya no existe.».
- **Móvil**: los paneles se abren para leer, sin nada que cambiar, y no hay «Duplicar» (AU-74). El panel del chat se abre
  desde el menú del bloque, en una hoja, y «Abrir la automatización» la abre para mirarla.

### 5.16 Modelos sin usos

**Decidido (2026-11-18, tarea 154). Nada construido.** Las tres dudas del diseño se decidieron con la
recomendada de cada una (decisiones 22 a 24 del §10), con un cambio: una evaluación por modelo, no una por clase
de llamada (decisión 25, AU-234).

Planteado el 2026-11-18: con las automatizaciones, el formato de modelos de hasta ahora (lector, agente, etc.) quizá
ya no tiene sentido. La alternativa: quitar esos papeles; en el chat se elige entre los modelos precargados (o se añade
uno nuevo), y en una automatización se elige qué modelo o modelos usa un paso de agente. La sección de modelos
enseña todos los cargados, sin clasificarlos en agente, lector, etc. Como mucho, los modelos llevan etiquetas para
asignarles papeles en las automatizaciones, del tipo «este paso lo puede ejecutar cualquier modelo de esta
categoría».

**La respuesta: no tiene sentido seguir con los usos, y se quitan.** Los cuatro usos de hoy («Agente», «Lector»,
«Decisor», «Revisor») nacieron cuando Boni hacía cuatro cosas fijas con un modelo cada una. Con el lienzo, quien
dice qué modelo hace qué es cada paso, y el chat ya elige el suyo. «Modelos» pasa a ser una lista de modelos
cargados; el chat elige uno; un paso de IA elige uno, o una etiqueta que el dueño puso a varios.

Dos cosas de los usos se quedan, porque no eran de la pantalla:

- **La clase de llamada.** Un «Agente» llama al modelo por rondas, con herramientas dentro de sus conexiones; un
  lector («Extraer datos», «Clasificar», «Resumir», «Escribir texto», las piezas que leen) le da un texto sin
  herramientas y le pide una forma cerrada; la pieza «Decisora» le hace elegir entre opciones que pone el código.
  Son tres clases: «Agente», «Lectura» y «Decisión». La clase la fija el tipo del paso (AU-50, AU-57, AU-127), no
  el modelo, ni una etiqueta, ni el dueño: leer lo de fuera sin herramientas es cómo llama el paso, y sigue igual lo
  conteste el modelo que lo conteste (`docs/nucleo.md` §7.4).
- **La evaluación antes de usar.** Cada modelo responde distinto, así que antes de usarse pasa su evaluación (decidido el
  2026-10-24). Deja de ser «la evaluación del uso» y pasa a ser una marca del modelo: una sola, que prueba de una
  vez todo lo que ese modelo puede contestar (AU-234; decidido el 2026-11-18, decisión 25). La puerta sigue también en
  el chat (decisión 24).

**Lo que hay hoy y lo que se extiende (T-05).**

| Hoy | Después |
|---|---|
| Cuatro usos, cada uno con su modelo elegido (`models/config` en los ajustes del almacén: `roles`) | Una lista de modelos cargados, con su orden; tres filas «De la cuenta» (AU-232, AU-236) |
| Un modelo es conexión + modelo + ruta, y su id es `conexión:modelo[:zdr]` (`choiceId` de `models.ts`) | Igual: el mismo id. Lo que una conversación o un paso guardaron sigue valiendo sin tocarlo (AU-244) |
| No hay lista de modelos cargados: «los evaluados hace poco para ese uso» hacen de lista (`modelChoices`) | La lista existe y es suya: «Añadir modelo», «Quitar» (AU-233) |
| La evaluación es de un uso: tres juegos de casos (`evalPlanner`, `evalReader`, `evalDecider`), cada uno lanzado aparte; se guardan las últimas 20 de la cuenta (`models/evals`) | Una evaluación por modelo, con todos los casos que ese modelo puede contestar, y un resultado; se guarda la última (AU-234) |
| Una pulsación de «Evaluar» evalúa también el modelo actual de ese uso, para comparar, si no tiene evaluación reciente | Una pulsación, un modelo, una ejecución (AU-234) |
| La puerta pide una evaluación reciente del uso y no mira su resultado (`evaluated`) | La puerta pide la evaluación vigente del modelo y no mira su resultado (AU-235) |
| «Revisor» se evalúa con los casos de «Lector» (`evalRole`: son los mismos) | «Revisor» desaparece: sus resultados cuentan como la parte de lectura de la evaluación (AU-244) |
| El chat lista `GET /api/agent/planners`: el del uso «Agente» y los evaluados para él | Lo mismo con otro nombre: «El de la cuenta» y los modelos evaluados que contestan como «Agente» (AU-242) |
| El «Modelo» de un paso guarda un id o nada («El de la cuenta»); en el editor, el «Agente» ya lo elige en una lista (P1 de la F15: «El de la cuenta · el modelo» y los evaluados) y los lectores aún no (P2) | La misma lista con las etiquetas en medio, en todos los pasos de IA; guarda nada, un id o una etiqueta (AU-238) |
| `stepProvider(cuenta, uso, id)` da el proveedor o dice `no-model` / `no-key` | La misma puerta, con la etiqueta resuelta delante (AU-239) |
| Las claves, selladas en «Claves»; el presupuesto del mes; la píldora de privacidad de cada ruta | No cambian |
| Los modelos que trae el servidor valen sin evaluación para su uso | Igual: «Del servidor», para su clase de llamada (AU-235) |

**Qué pasa con cada uso de hoy** (el cambio entero, en AU-244).

| Uso de hoy | Su modelo elegido pasa a | Sus resultados guardados pasan a | Lo que lo usaba |
|---|---|---|---|
| «Agente» (`planner`) | La fila «De la cuenta · Agente» | La parte «Agente» de la evaluación de ese modelo | El chat y cada «Agente» sin modelo elegido: siguen con él, por «El de la cuenta» |
| «Lector» (`reader`) | La fila «De la cuenta · Lectura» | La parte «Lectura» de la evaluación de ese modelo | Los lectores sin modelo elegido y los de un turno: siguen con él |
| «Decisor» (`decider`) | La fila «De la cuenta · Decisión» | La evaluación del modelo de decisión, entera | La pieza «Decisora»: sigue con él. Un `classify` de un flujo suyo, convertido, pasa a leerlo «Lectura» (AU-245) |
| «Revisor» (`reviewer`) | Ninguna fila. Si era otro modelo que el «Lector», la «Revisora» sin «Modelo» sigue con él y su paso lo dice (AU-245) | La parte «Lectura» (son sus mismos casos; de dos resultados, el más nuevo) | Lo que revisa lee con «Lectura» |

**Lo que se miró fuera (ideas, nada copiado).** n8n no tiene usos ni modelo de la cuenta: cada agente lleva colgado
su modelo con su credencial, y para elegir entre varios hay un nodo aparte con reglas en orden (gana la primera).
Dify tiene lista de modelos y un modelo por defecto por cada clase de trabajo, que vale donde el nodo no elige. Los
enrutadores (LiteLLM) agrupan modelos bajo un nombre o una etiqueta y prueban el siguiente cuando uno falla. Los
editores de código (Continue, Zed) tienen una lista plana y cada función cae al modelo por defecto. De ahí sale la
forma: lista plana, un valor por defecto por clase de llamada y la elección en el paso. Y cuatro tropiezos que las
reglas de abajo cierran: el salto callado a un modelo más caro cuando uno falla (decisión 23; el único cambio que hay,
cuando un proveedor rechaza la cuenta, se dice siempre: A-54), la referencia a un
modelo que ya no está (AU-233, AU-241), no saber cuál contesta cuando un grupo tiene dos (AU-239) y un «automático»
que cambia de modelo sin que nadie lo toque (AU-239).

**Las palabras.**

| Palabra | Qué es |
|---|---|
| Modelo | Un modelo cargado en «Modelos»: su nombre, por una conexión y una ruta |
| Etiqueta | Un nombre que el dueño pone a uno o varios modelos, para que un paso diga «cualquiera de estos» |
| Evaluación | La prueba de un modelo, una por modelo: corre de una vez todo lo que ese modelo puede contestar y da un resultado («22 de 24») |
| De la cuenta | El modelo, o la etiqueta, que vale donde un paso o una conversación no eligen: una fila por clase de llamada |
| El de la cuenta | La opción de un paso o de una conversación que no elige: la fila «De la cuenta» de su clase |
| Del servidor | Un modelo que trae el servidor configurado, sin clave del dueño |
| Sin evaluar · Caducada · Parcial | Un modelo sin evaluación · Una evaluación de más de 30 días · Una a la que le falta una parte (solo las que vienen de los usos de hoy, AU-244) |
| Sin modelo | Una etiqueta o una fila «De la cuenta» sin ningún modelo que valga |

**Un ejemplo.** el dueño tiene cargados «m-ejemplo-grande» y «m-ejemplo-rápido» (los nombres son inventados: ni el
código ni este diseño nombran modelos). «De la cuenta» dice «Agente: m-ejemplo-grande» y «Lectura: m-ejemplo-rápido».
Su automatización «Ordenar gastos» tiene un «Clasificar» con «El de la cuenta» y un «Agente» con «m-ejemplo-grande».
Carga «m-ejemplo-nuevo», lo evalúa, le pone la etiqueta «Barato» y se la pone también a
«m-ejemplo-rápido». En el «Clasificar» elige «Barato»: la línea dice «Barato · m-ejemplo-rápido», porque es el
primero de los dos en su lista. Si un día sube «m-ejemplo-nuevo» por encima, ese «Clasificar» y cualquier otro paso
con «Barato» pasan a usarlo, sin abrir ninguna automatización; «Lo que hizo» de cada ejecución dice qué modelo
contestó.

**La pantalla.** Ajustes → Modelos, en el mismo sitio, con las dos formas que la página ya tiene: una lista, y lo
que se abre en su lugar al pulsar una fila (por eso no lleva boceto en `docs/maquetas/`):

```
Modelos                                                                     [ Añadir modelo ]

De la cuenta
  Agente    m-ejemplo-grande                                                          Cambiar
  Lectura   Barato · m-ejemplo-rápido                                                 Cambiar

  m-ejemplo-grande   OpenRouter   No guarda tus datos                22 de 24   4,10 €
  m-ejemplo-rápido   OpenRouter   No guarda tus datos       Barato   17 de 24   0,62 €
  m-ejemplo-nuevo    OpenRouter   Puede guardar tus datos   Barato   19 de 24   —

Gasto de noviembre · Presupuesto · Claves                                           (como hoy)
```

Al pulsar un modelo, en lugar de la lista: su nombre, su conexión y su ruta con la píldora de privacidad;
«Etiquetas»; «Evaluación» (el resultado, su fecha y lo que costó, o «Sin evaluar»; «Ver los casos», que los lista
en sus grupos con la cuenta de cada uno: «Agente · 14 de 15», «Lectura · 8 de 9»; y «Evaluar»); «Se usa en» (las
filas «De la cuenta», cuántas automatizaciones y cuántas conversaciones); su gasto del mes; y «Quitar». Nada de esto
explica nada dentro de la app: son nombres y valores.

- **AU-232** (FM, hecho) · «Modelos» es una lista de modelos cargados, sin usos. Cada fila: el nombre, la
  conexión, la píldora de privacidad de su ruta (la de hoy), sus etiquetas, el resultado de su evaluación y el
  gasto del mes. El mismo modelo por dos conexiones o dos rutas son dos filas. El orden es del dueño (arrastrar, o
  «Subir» y «Bajar» en el menú de la fila) y solo sirve para una cosa: decir cuál gana en una etiqueta (AU-239). Un
  modelo nuevo entra al final. Los que trae el servidor salen como «Del servidor» y no se quitan. Como mucho 30
  modelos. Encima de la lista, «De la cuenta» (AU-236); debajo, el gasto, el presupuesto y «Claves», como hoy. Toda
  escritura de «Modelos» pide un dispositivo personal, como hoy (D-05), y ninguna es una acción ni una herramienta
  (AU-243). La lista se pide una vez al abrir la página, con el gasto ya sumado por modelo: con 30 modelos y un año
  del diario de llamadas responde en su tiempo (A-15). Las pruebas: `apps/server/src/models.test.ts` («AU-232 · the
  list gives every loaded model once, in the person's order, with its tags, its evaluation and the month's cost»)
  y `e2e-boni/models.spec.ts` («AU-232 · «Modelos» is one list and no use is named in it», «AU-232 AU-243 ·
  «Modelos» at a phone's width, where it only reads» y «AU-232 · the order is his: a row dragged, or «Subir» and
  «Bajar»»); su tiempo con 30 modelos, 20 etiquetas y 200 pasos, en `apps/server/src/models.test.ts` («AU-232
  AU-238 · with 30 models, 20 tags and 200 steps naming them, the list and each kind's choices answer in their
  time») y `apps/boni-web/src/core/modelChoices.test.ts`. En M2: la pantalla, una petición al abrirla
  (`GET /api/agent/models/list`). Los topes de 30 modelos y 20 etiquetas, en `apps/server/src/models.test.ts`
  («AU-232 AU-237 · the list holds 30 models and 20 tags: one more of either is refused and nothing of the list
  changes»).
- **AU-233** (FM, hecho) · Añadir y quitar. «Añadir modelo» abre el buscador de hoy (la conexión y su catálogo,
  con la ruta sin retención cuando la hay) y, antes, los Claude que se alcanzan con la clave propia de Anthropic, con su
  precio (D-122, tarea 363); pide la clave de esa conexión en «Claves» si falta, con el aviso de hoy.
  El modelo entra «Sin evaluar» y no se puede elegir en ningún sitio hasta tener su evaluación (AU-235). «Quitar»
  pregunta antes cuando el modelo se usa, y dice dónde: «Se usa en 2 automatizaciones y en «De la cuenta ·
  Lectura»». Quitado, su evaluación y su gasto en el diario se quedan (volver a cargarlo la recupera si sigue
  vigente); una conversación que lo tenía vuelve a «El de la cuenta» (ya pasa hoy: `plannerFor` no lo encuentra);
  un paso publicado que lo nombraba falla diciéndolo y sigue su «Si falla» (AU-199); un borrador que lo nombraba
  tiene un problema en ese paso. Una fila «De la cuenta» que lo tenía vuelve al del servidor, o queda «Sin modelo»
  si el servidor no trae ninguno, y la pregunta lo dice. Quitar una clave en «Claves» pregunta lo mismo por los
  modelos de su conexión. Las pruebas: `apps/server/src/models.test.ts` («AU-233 · removing a model in use says
  where it is used, keeps its evaluation and leaves every reference answering «no-model»») y
  `e2e-boni/models.spec.ts` («AU-233 · a model added is «Sin evaluar» and is offered nowhere» y «AU-233 AU-241 ·
  «Quitar» a model or a key in use asks first and says where it is used»).
  Lo de los Claude directos, **cuando falla** (tarea 363):
  - **Límites**: los 30 modelos de la lista (AU-232): «Como mucho 30 modelos.», y lo elegido se queda elegido.
  - **Errores**: sin la lista de OpenRouter se dice y los Claude siguen ahí. Si añadirlo falla o no hay red, se dice al
    lado de «Añadir», con lo elegido como estaba. Una clave que Anthropic rechaza, como las demás (tarea 133).
  - **Conflicto**: si otro equipo lo añadió antes, «Ya está en la lista.».
  - **Vacío**: con un servidor de antes no hay grupo de Claude; una búsqueda sin nada, «Ningún modelo coincide.».
  - **Móvil**: no aplica, porque ahí «Modelos» solo se lee (AU-243).
- **AU-234** (FM, hecho) · Una evaluación por modelo (decidido el 2026-11-18, decisión 25). «Evaluar» en un modelo
  corre, de una vez, todos los casos que ese modelo puede contestar y da un resultado: «22 de 24». No se elige qué
  evaluar. Los casos son los inventados de hoy y no se escribe ninguno nuevo: para un modelo que contesta como
  «Agente» y como «Lectura» (todos menos los de decisión), los 15 de `evalPlanner` y los 9 de `evalReader`; para un
  modelo de decisión, que habla otro protocolo y solo contesta esa llamada, los 19 que puntúan de `evalDecider`.
  Qué casos le tocan lo dice el código por lo que el modelo es (una función de `models.ts`; hoy lo dicen el uso y
  la lista fija de modelos de decisión de `Models.tsx`), nunca el dueño ni una etiqueta. Una función (`evalModel`, en
  `packages/agent/eval/lib`, sobre las tres de hoy) corre las partes y devuelve un resultado con ellas dentro. El
  resultado es una cuenta de casos, no una nota ni un aprobado: quien decide si el modelo le vale es el dueño, como
  hoy, y ningún resultado apaga un modelo (decisión 25). En la lista se ve solo el resultado; al abrir el modelo,
  su fecha, lo que costó y «Ver los casos», que los lista en sus grupos con la cuenta de cada uno («Agente · 14 de
  15», «Lectura · 8 de 9») y la línea de cada fallo como hoy (I-40, que no cambia). El desglose se mira y no se
  lanza: no hay evaluación de una parte. Se lanza a mano, una cada vez por cuenta, y suma al gasto del mes, como
  hoy; nunca en CI. Una pulsación evalúa ese modelo y ninguno más (hoy evalúa también el modelo actual del uso,
  para comparar: sin usos no hay con cuál, y la lista ya enseña los resultados uno junto a otro). Se guarda la
  última de cada modelo (hoy, las últimas 20 de la cuenta); una que no termina no guarda nada y deja la anterior,
  y una que no llegó al modelo en ningún caso (sin conexión, clave rechazada) sale «Fallida» y también la deja.
  Vale 30 días (`EVAL_DAYS`); pasada, dice «Caducada» junto a su resultado. Lo que cuesta, comparado con hoy, está
  debajo de estas reglas. Las pruebas: `apps/server/src/models.test.ts` («AU-234 · one evaluation of a model runs
  every case it can answer once and keeps one result with its parts, and one older than its days is marked
  expired», con el reloj de `@boni/pace` y un modelo de guion, sin modelo real) y `e2e-boni/models.spec.ts`
  («AU-234 · «Evaluar» evaluates that model alone», con «Ver los casos» por partes); la que no termina, en
  `apps/server/src/models.test.ts` («AU-234 · an evaluation that does not finish keeps nothing»).
- **AU-235** (FM, hecho) · «Evaluado» es tener esa evaluación, vigente: la puerta ya no nombra un uso. Un
  modelo se puede elegir (en el chat, en un «Agente», en un lector, en una fila «De la cuenta») solo con su clave
  puesta y su evaluación vigente, y para las clases de llamada cuyos casos están en ella. Uno evaluado vale a la
  vez para «Agente» y para «Lectura», sin evaluar nada más; uno de decisión, solo para «De la cuenta · Decisión».
  Es la puerta de hoy (`evaluated`, `needs-evaluation`) preguntando por el modelo donde preguntaba por el uso: mira
  que la evaluación exista y esté vigente, nunca su resultado. Uno del servidor vale sin evaluación para la clase
  en que el servidor lo trae, como hoy. Lo ya elegido sigue valiendo aunque su evaluación caduque: una versión
  publicada, una conversación y una fila «De la cuenta» siguen con su modelo (AU-199), y «Caducada» lo dice en
  «Modelos». Ni la evaluación ni la clase de llamada son un permiso o una guarda: qué puede hacer la llamada lo
  dicen las conexiones del paso y la política (AU-204, AU-205), igual con un modelo de «24 de 24» que con uno de «3
  de 24». Las pruebas: `apps/server/src/models.test.ts` («AU-235 · a model is offered only with its key and a
  current evaluation, for the kinds of call its evaluation has cases of, whatever its result») y
  `apps/server/src/automations/ai.test.ts` («AU-235 · a published step keeps its model when its evaluation
  expires»).
- **AU-236** (FM, hecho) · «De la cuenta» son tres filas, una por clase de llamada: «Agente», «Lectura» y
  «Decisión». Cada una es un modelo o una etiqueta, se cambia con «Cambiar» entre los que valen para su clase
  (AU-235) y es lo que usan un paso o una conversación con «El de la cuenta», resuelta en cada ejecución (AU-239).
  Un paso con «El de la cuenta» se publica siempre que su fila tenga modelo, como hoy.
  «Decisión» solo sale cuando hay cargado un modelo de decisión con su evaluación o el servidor trae uno; sin
  ella, o si falla, decide la lectura, como hoy. La usa la pieza «Decisora» (AU-127). No hay fila «Revisor»: las
  piezas que revisan leen con «Lectura» (salvo un «Revisor» elegido antes, AU-245). Cambiar una fila cambia desde la siguiente ejecución lo que hacen todas
  las automatizaciones y conversaciones que no eligieron, y «Cambiar» lo dice con su cuenta («La usan 6
  automatizaciones») antes de guardar. Que estas filas existan se decidió así (decisión 22). Las pruebas:
  `apps/server/src/models.test.ts` («AU-236 · a step and a conversation that chose nothing use the account's row
  of their kind, read at each run») y `e2e-boni/models.spec.ts` («AU-236 · «Cambiar» a row «De la cuenta»»).
- **AU-237** (FM, hecho) · Una etiqueta es un nombre del dueño sobre modelos. La pone y la quita él en «Modelos»,
  en el modelo («Etiquetas» → escribir un nombre nuevo o elegir uno que ya existe); un modelo lleva las que él
  quiera y una etiqueta, los modelos que él quiera. Tiene un identificador por debajo: cambiarle el nombre no rompe
  los pasos que la usan. Hasta 20 etiquetas, de 24 caracteres como mucho, con nombres distintos entre sí. Boni no
  trae ninguna, el código no nombra ninguna y la migración no crea ninguna (D-14): «Barato» significa lo que él
  decida. Una etiqueta sin modelos desaparece sola si nadie la usa; si un paso o una fila «De la cuenta» la usan,
  se queda y dice «Sin modelo» (AU-241). Las pruebas: `apps/server/src/models.test.ts` («AU-237 · a tag renamed
  keeps every step that names it, and no tag exists that the person did not write») y `e2e-boni/models.spec.ts`
  («AU-237 AU-241 · a tag is put on a model by its name»).
- **AU-238** (FM, hecho) · El «Modelo» de un paso de IA es un desplegable cerrado con tres partes: «El de la
  cuenta» (por defecto; no guarda nada), las etiquetas y los modelos que valen para la clase del paso. Cada
  etiqueta, y «El de la cuenta», dicen al lado el modelo que contestaría hoy: «Barato · m-ejemplo-rápido». Una
  etiqueta vale cuando ese modelo, el que contestaría (AU-239), vale (AU-235): elegirla no da más que elegirlo a
  él. Si no, sale apagada con su motivo: «Sin modelo» o «Caducada». El paso guarda nada, el id de un modelo o
  `tag:` con el identificador de una etiqueta: nunca una clave, una ruta ni un ajuste (AU-50). Un paso elige un
  modelo o una etiqueta, no una lista: «varios modelos» es una etiqueta. Es la lista que el «Agente» tiene desde P1
  de la F15 (AU-199), con las etiquetas añadidas, y la misma para los cuatro lectores y las piezas de Boni que
  enseñan «Modelo»; uno que ya no está se sigue diciendo en la propia lista, como hoy. La lista la da una
  ruta por clase de llamada (`GET /api/agent/models/choices?kind=…`, en `routes.ts`, solo en la red privada, A-03);
  `GET /api/agent/planners` se queda como su caso «Agente» mientras haya una versión de escritorio que la pida. Las
  pruebas: `e2e-boni/automations-ai.spec.ts` («AU-238 · AU-241 · «Modelo» offers «El de la cuenta», the tags and
  the models of the step's kind, each tag with the model that would answer», junto a las de AU-199 de ese
  archivo), `apps/boni-web/src/core/modelChoices.test.ts` (sus opciones, y su tiempo con 60 modelos, 20 etiquetas y
  200 pasos) y `packages/automations/src/catalogue.test.ts` («AU-238 · «Modelo» takes nothing, a model's id or a
  tag, and nothing else»). El desplegable es el mismo en el «Agente» y en los lectores: lo pide cada paso por su
  clase (`callKindOf`).
- **AU-239** (FM, hecho) · Qué modelo contesta lo dice una sola función (`resolveModel(cuenta, clase, valor)`
  en `models.ts`, delante de `stepProvider`), para el chat, los pasos, las piezas y «De la cuenta». Con un modelo:
  ese. Con nada: la fila «De la cuenta» de la clase. Con una etiqueta: el primero, en el orden de la lista de
  «Modelos», de sus modelos con clave y con una evaluación que tenga los casos de esa clase, vigente o caducada
  (nunca uno sin evaluar; una etiqueta no da más de lo que daría elegir ese modelo directamente). Con dos modelos
  en una etiqueta gana el de arriba, siempre: el calendario no cambia cuál contesta, solo lo cambian actos del dueño
  (ordenar, etiquetar, cargar, quitar, una clave). Se resuelve una vez al empezar el paso y todas sus filas, sus
  rondas y sus reintentos van con ese modelo. Si la llamada falla, el paso falla y sigue su «Si falla»: no se
  prueba el
  siguiente de la etiqueta (decisión 23), salvo cuando el proveedor rechaza la cuenta: esa llamada la hace entonces
  otro modelo admitido, y se dice («Cuando el proveedor rechaza la cuenta», abajo). El diario y «Lo que hizo» dicen el modelo que contestó y, si llegó por
  una etiqueta, cuál («m-ejemplo-rápido · Barato»); el diario sigue guardando la clase de llamada donde hoy guarda
  el uso (`model_calls.role`, sin migrar). Las pruebas: `apps/server/src/models.test.ts` («AU-239 · a tag with two
  models answers with the first in the list's order, an expired evaluation changes nothing and a model never
  evaluated is never taken») y `apps/server/src/automations/ai.test.ts` («AU-239 · a step resolves its model once
  and a failed call does not try the tag's next model»).
- **AU-240** (FM, hecho) · Una etiqueta o un sitio en la lista no dan ni quitan un permiso, y no son una
  guarda. La política juzga cada llamada por el modelo que la hace de verdad (su ruta, su clase de privacidad, «Lo
  que ve la IA», P29) y por las conexiones del paso, igual que si el dueño hubiera elegido ese modelo a mano; la
  etiqueta no entra en lo que `decide` recibe. Resolver no consulta la política: si la política niega la llamada
  al modelo que salió, la llamada se niega y no se busca otro modelo de la etiqueta que sí pasaría. Lo privado
  sigue sin conectarse a una IA sea cual sea el modelo (AU-45), y lo que recibe el modelo de un «Agente» sigue
  siendo la lista cerrada de AU-197, que no cambia con el modelo ni con la etiqueta. Las pruebas:
  `apps/server/src/automations/ai.test.ts` («AU-240 · the same call gets the same decision whether its model came
  from a tag, from the account or by its id, and a denial tries no other model»).
- **AU-241** (FM, hecho) · Sin modelo. Una etiqueta o una fila «De la cuenta» sin ningún modelo con clave y
  evaluado que conteste esa clase de llamada (AU-235) dice «Sin modelo»: en el desplegable del paso sale apagada;
  al publicar, el paso tiene el problema de hoy («Elige otro modelo en «Clasificar»», AU-199) y no se publica,
  igual que con una etiqueta cuyo modelo tiene la evaluación caducada (AU-238); en una versión ya publicada, el
  paso falla con `no-model` o `no-key` y sigue su «Si falla», y en una conversación el turno dice que no queda
  modelo para eso y dónde elegirlo (`none-left`, tarea 316). Para que eso no
  llegue sin que él lo vea, lo que dejaría «Sin modelo» algo que se usa pregunta antes y dice dónde: quitar la
  etiqueta al último modelo que vale, quitar ese modelo o quitar su clave («Barato se queda sin modelo. La usan 3
  automatizaciones»). Las pruebas: `apps/server/src/models.test.ts` («AU-241 · what would leave a tag in use
  without a model says where it is used before it is done») y `apps/server/src/automations/ai.test.ts` («AU-241 ·
  a tag without a usable model is a problem of its step at publish and «no-model» in a published run»); en
  pantalla, la pregunta y el apagado en `e2e-boni/models.spec.ts` y `e2e-boni/automations-ai.spec.ts` (las de
  AU-241). La pregunta dice una línea por etiqueta con cuántas automatizaciones la usan, de las cuentas de la lista
  (`tags[].uses`): «Barato se queda sin modelo. La usan 2 automatizaciones.»; una que no usa ninguna dice solo que
  se queda sin modelo.
- **AU-242** (FM, hecho) · El chat elige un modelo cargado. El chip de la barra lista «El de la cuenta» y los
  modelos que valen para «Agente» (AU-235), y termina en «Añadir modelo», que abre Ajustes → Modelos (solo desde
  un dispositivo personal; en los demás no sale). Sin etiquetas: en el chat se elige un modelo. Una conversación
  nueva nace con «El de la cuenta» y guarda el id del modelo solo si él lo cambia (`conversations.model`, como
  hoy). Los lectores de un turno usan «De la cuenta · Lectura». El chat de una página es una automatización
  (decisión 19) y su modelo es el «Modelo» de su «Agente» (AU-238). Con el plan de Claude del dueño encendido, el chip
  ofrece también sus modelos, que ningún paso puede tener (D-126, `docs/suscripciones.md`). Las pruebas:
  `apps/server/src/models.test.ts` («AU-242 · a conversation is offered the account's and the evaluated models
  that answer as an agent, and one whose model is gone answers with the account's») y `e2e-boni/models.spec.ts`
  («AU-242 AU-243 · the chat's chip ends in «Añadir modelo» only on a personal device» y la de un dispositivo
  compartido). El chip pide `GET /api/agent/models/choices?kind=agent`; `GET /api/agent/planners` se queda para la
  versión de escritorio anterior. Lo que ofrecen el chip y el «Modelo» de un paso abierto se vuelve a pedir cuando
  cambia lo que ofrecerían en Ajustes → Modelos (un modelo añadido, quitado, etiquetado o evaluado, una fila «De la
  cuenta») y al cerrarla, sin desmontar el chat ni el paso, y nunca por la consulta de cada pocos segundos de una
  evaluación (`reloadModelChoices`; lo prueba `models.spec.ts`, «AU-242 · what the chat's chip offers is read
  again»).
- **AU-243** (FM, hecho) · Un modelo no elige modelo. Qué modelo recibe un texto es decir adónde va ese texto y
  cuánto cuesta, así que lo pone la mano del dueño, como un «Sí» (AU-187). En un borrador que proponen el asistente,
  el MCP o «Pedir a Boni» (AU-140, AU-141, AU-144), un paso nuevo, o uno cuyo «Modelo» no es el que el dueño le había
  puesto, llega con «El de la cuenta»; los pasos que la propuesta no toca conservan el suyo. Ninguna acción ni
  herramienta carga o quita un modelo, pone una etiqueta, cambia el orden ni cambia «De la cuenta», y «Modelos» no
  es una colección que una conexión pueda abrir. Las pruebas: `apps/server/src/automations/ai.test.ts` («AU-243 ·
  a proposed draft carries no model its author chose, and no action writes models, tags, order or the account's
  rows»).
  En M2, en pantalla: «Modelos» solo se lee en un dispositivo compartido y en el teléfono (`e2e-boni/models.spec.ts`,
  las de AU-243).
  Las propuestas de AU-140 y AU-144 pasan su documento por `keepOwnModels` (C1b, `assistant.test.ts`), y las de
  AU-141 también (`edited`, `ask.test.ts`): a ese modelo ni siquiera se le dice que hay un «Modelo», y un paso suyo que reescribe conserva el que
  tenía; ninguna ruta de «Modelos» es una acción (`OWNER_ONLY`).
- **AU-244** (FM, hecho) · El cambio no pierde nada. Al abrir el almacén, una vez, por código y sin modelo, la
  cuenta pasa a la forma nueva; repetirlo no cambia nada. La lista de modelos: el de cada uso de hoy, cada modelo
  que hoy sale en `modelChoices` (evaluado hace poco, con clave) y cada modelo que una conversación o un paso
  guardado nombran; primero los de «De la cuenta», después los demás por su última evaluación. «De la cuenta»:
  «Agente» ← el uso «Agente», «Lectura» ← «Lector», «Decisión» ← «Decisor»; lo que hoy es «El del servidor» sigue
  siéndolo. Los resultados guardados por uso pasan a ser la evaluación de su modelo, con su fecha y sus casos y
  sin correr nada: el más nuevo de «Agente» es su parte «Agente»; el más nuevo de «Lector» o de «Revisor» (son los
  mismos casos), su parte «Lectura»; el de «Decisor», la evaluación entera del modelo de decisión. Con las dos
  partes el resultado es su suma («14 de 15» y «9 de 9» dan «23 de 24»). Con una sola, el modelo dice «Parcial»
  junto a lo que tiene («9 de 9 · Parcial») y se ofrece donde se ofrecía, no en más sitios: la puerta lee cada
  parte con su fecha (AU-235), así que tras el cambio cada modelo sale en las mismas listas que antes y los mismos
  días, y ninguno pierde su marca ni gana una que no pasó. «Caducada» sale cuando una de sus partes pasó sus 30
  días. El siguiente «Evaluar» de ese modelo lo corre entero, con una sola fecha, y quita «Parcial». `models/evals`
  se queda como estaba, igual que `roles`. Ninguna etiqueta. El presupuesto, el cambio a euros, el aviso y el
  diario, sin tocar; las claves no se leen ni se mueven.
  Los ids que guardan las conversaciones y los pasos no se reescriben: son los mismos. El campo `roles` de hoy se
  queda como estaba, para la vuelta atrás y para el motor de antes mientras siga dentro (decisión 21); las rutas
  por uso de hoy (`…/models/roles/:uso`) siguen contestando a la versión de escritorio anterior hasta la entrega
  que trae la pantalla nueva. Si su «Revisor» de hoy es otro modelo que su «Lector», la «Revisora» lo sigue
  usando mientras su paso no tenga «Modelo» (AU-245). Las pruebas:
  `apps/server/src/models.test.ts` («AU-244 · with settings shaped like a person's, every use, conversation and
  step answers with the same connection and model before and after, every model is offered where it was and
  nowhere else, twice run changes nothing, and the keys are not read»).
- **AU-245** (FM, hecho) · Lo que lleva de modelo un paso convertido (F16, AU-150, AU-223) y con cuál revisa la
  «Revisora». Los flujos de antes no guardaban modelo en sus pasos: lo ponía el uso. La conversión no escribe «Modelo» en
  ningún paso («El de la cuenta»), y las versiones «De: Boni» de las automatizaciones de Boni no llevan modelo nunca (son
  las mismas para toda cuenta). La pieza «Decisora» sigue llamando a «De la cuenta · Decisión». Un `classify` de un
  flujo suyo se convierte en «Clasificar» (AU-223), que es una lectura: si la cuenta tiene un modelo de decisión, antes
  ese `classify` lo contestaba él y convertido lo contesta la lectura; es una línea de «Lo que cambia» (AU-224) que la
  conversión tiene que decir.
  La «Revisora» revisa con el «Modelo» de su paso. Sin él, con la fila «Lectura», como toda pieza que lee (AU-236), con
  una excepción: si la cuenta había elegido un «Revisor» que era otro modelo que su «Lector», revisa con ese mientras su
  clave esté. Nunca con el «Revisor» que trae el servidor: hasta la tarea 412 lo hacía aunque la fila
  «Lectura» fuera otra, y sus decisiones iban a un modelo que la cuenta no había elegido. Cuál es lo dice un solo sitio
  de `models.ts` (`reviewerRole`, que usan la llamada y `answerOf`), y por eso el paso («El de la cuenta · …») y el mapa,
  en «Revisar instrucciones», nombran el que de verdad revisa; con un «Modelo» en el paso publicado, el mapa nombra ese.
  «Publicar» comprueba el «Modelo» de las piezas de Boni como el de cualquier paso (AU-199, AU-241), cada una con su
  clase de llamada. Una versión nueva de Boni no se para por un «Modelo» que ya corría (AU-221). Las pruebas:
  `apps/server/src/models.test.ts` («AU-236 · AU-245 · the «Revisora» with no «Modelo»…»), `apps/server/src/mail.test.ts`
  («AU-245 · the «Modelo» he chose for the «Revisora»…»), `apps/server/src/automations/ai.test.ts` («AU-245 ·
  «Publicar» checks…»), `apps/server/src/automations/mail.test.ts` («AU-221 · AU-245 · …»),
  `apps/server/src/boniMap.test.ts` y `apps/boni-web/src/core/modelChoices.test.ts` (las de AU-245), y en pantalla
  `e2e-boni/automations-mail-panels.spec.ts` («AU-245 · the «Revisora»'s «Modelo» names…»).

  Cuando falla (AU-245):

  - **Límites**: ninguno nuevo; el paso y el mapa dicen un solo modelo.
  - **Errores**: sin red, o con un servidor anterior que no dice cuál revisa, el paso dice «El de la cuenta» sin nombre,
    nunca el del «Lector» en su lugar. Un «Modelo» del paso sin su clave para la revisión con su motivo, y el mapa no
    lo nombra.
  - **Conflicto**: la fila «Lectura» cambiada en otra ventana vale desde la revisión siguiente; el paso abierto dice la
    nueva al abrirlo otra vez, y el mapa al leerse de nuevo.
  - **Vacío**: con «Lectura» «Sin modelo» nadie revisa en su lugar, el paso no da nombre y el mapa no nombra ninguno.
  - **Móvil**: el «Modelo» se lee y no se cambia, como todo el lienzo (AU-74).

**Cuando el proveedor rechaza la cuenta (tarea 133, 2026-12-23, A-54).** Sin saldo, con el límite de gasto alcanzado o
con la clave rechazada, un proveedor no contesta a nada hasta que alguien lo arregla, y todo lo que usa sus modelos
falla mientras tanto. En ese caso, y solo en ese, la llamada la hace otro modelo admitido. Amplía `resolveModel`, que
sigue diciendo cuál es el elegido, y el aviso de A-53, que sigue diciendo qué hay que arreglar.

- **Cuál.** Uno cargado, evaluado para esa clase de llamada y sin caducar (AU-235), con su clave y por otra conexión,
  porque lo que se rechaza es la cuenta de la conexión. Uno del servidor sin evaluar no entra, aunque valga para
  elegirlo. Con varios, primero los de la etiqueta por la que se eligió y después el orden de la lista. En
  «Decisión» solo otro Jev, por otra conexión, puede entrar en lugar de Jev; sin él, donde ya hoy la lectura decide si
  Jev falla (AU-236), sigue decidiendo ella con su propio modelo.
- **Cuándo.** En la llamada que se rechaza, una vez y sin un tercero. La siguiente prueba otra vez el elegido, que
  contesta en cuanto su proveedor lo acepte: no hay nada que volver a poner. Vale para el chat, los lectores, los
  «Agente», las piezas y lo que lee el correo. «Evaluar» no cambia de modelo, porque mide uno.
- **Qué se ve.** En el chat, una línea bajo la respuesta («Ha respondido … en lugar de …: la cuenta del proveedor no tiene
  saldo.»), también en el chat de una página y al abrir otra vez la conversación; en «Lo que hizo» del paso y en «Modelos» de la ejecución, el modelo que contestó con «en lugar de …» y el
  motivo; en Ajustes → Modelos, bajo la fila «De la cuenta», cuál contesta mientras tanto; y en el aviso de A-53, una
  frase con su nombre y para qué clase de llamada («Mientras tanto, para «Lectura» Boni usa …»). Los dos últimos no
  nombran uno cuyo proveedor también esté fallando. El mismo modelo por dos conexiones se distingue: «Claude Opus 5.5
  (OpenRouter) en lugar de Claude Opus 5.5». No hay ningún ajuste nuevo. El diario lo guarda con la llamada (`model_calls.instead`), que se
  cuenta y se cobra al modelo que contestó.
- **Lo que no cambia.** El presupuesto del mes se mira antes, como siempre. Lo que recibe el modelo, sus permisos y lo que
  ve la IA son los mismos sea cual sea (AU-240).

**Cuando falla (A-54):**
- **Límites**: un cambio por llamada; el chat nombra ocho modelos como mucho. Cada llamada empieza por el elegido, así
  que mientras dura el rechazo lleva una petición rechazada de más, que no se cobra.
- **Errores**: sin ninguno que pueda entrar, o si el otro tampoco se alcanza o también rechaza la cuenta, falla con el
  motivo del elegido, que es lo que hay que arreglar. Si el otro contesta mal, falla con el motivo del otro y se dice
  cuál era. Lo que se para no pasa a otro. En una conversación abierta otra vez se dicen los que contestaron en esa
  ejecución, no los de un flujo que ella puso en marcha: esos los dice la suya. Un fallo que no es de la cuenta falla como antes (decisión 23).
- **Conflicto**: qué modelo entra se mira en cada llamada; quitar uno, su clave o una etiqueta vale desde la siguiente,
  y dos llamadas de una ejecución pueden llevar modelos distintos: se dicen los dos.
- **Vacío**: con una sola conexión, o con nada evaluado por otra, no hay cambio y Boni falla y avisa como antes.
- **Móvil**: las mismas líneas, enteras a 360 px; no hay nada que tocar.

Las pruebas: `packages/agent/test/standby.test.ts`, `apps/server/src/models.test.ts` y
`apps/server/src/automations/ai.test.ts` («A-54»), y `e2e-boni/another-model.spec.ts`.

**Lo que cuesta una evaluación, comparado con hoy.** Una evaluación gasta su dinero, así que va dicho en casos y
llamadas. En dólares y en minutos no hay cifra que dar: el repositorio no guarda lo que costó ninguna, y este diseño
no corrió ninguna con un modelo real.

| | Hoy | Después |
|---|---|---|
| Los cuatro usos, con un modelo para agente, lector y revisor y el de decisión | Cuatro evaluaciones: 15 turnos de agente, 9 lecturas, las mismas 9 otra vez y 19 decisiones | Dos: 15 turnos y 9 lecturas; 19 decisiones |
| Un modelo que solo iba a leer | Una: 9 lecturas | Una: 15 turnos y 9 lecturas |
| El modelo de decisión | Una: 19 decisiones | Igual |
| Una pulsación de «Evaluar» | El modelo y, si el actual del uso no tiene evaluación reciente, también ese | Ese modelo y ninguno más |

Casi todo el gasto está en los 15 casos de agente: cada uno es un turno entero, con varias llamadas, y cada lectura
y cada decisión es una sola. Una evaluación de después cuesta más o menos lo que hoy cuestan juntas la de «Agente» y
la de «Lector» de ese modelo. Para un modelo que hace de todo es menos que hoy (una en lugar de tres, sin repetir
las lecturas). Para un modelo que solo iba a leer es más que hoy: corre también los casos de agente, que hoy no
corría. Es el precio de que el resultado diga cómo se desempeña el modelo entero, y solo se repite, pasados los 30
días, para elegir ese modelo en un sitio nuevo (lo ya elegido sigue, AU-235). Antes de la primera evaluación de un
modelo no hay cifra, como hoy; después, lo que costó la última queda junto a su resultado.

**Qué cambia en lo ya construido.**

- De la F15 (pantallas): el «Modelo» del «Agente» ya es una lista desde su P1 (`AutomationStepView.tsx`, con
  `GET …/agent/planners`: «El de la cuenta · el modelo», los evaluados, y «… · no disponible»). Se le
  añaden las etiquetas y pasa a pedir la ruta de opciones de su clase; sus pruebas de AU-199 en
  `e2e-boni/automations-ai.spec.ts` se quedan. La lista de los cuatro lectores, que la F15 deja para su P2, es
  esta misma: si P2 llega antes que M2 la hace con las opciones de «Lectura» y M2 le añade las etiquetas.
  `aiProblems` (`publish.ts`) comprueba por `resolveModel`. La línea de «Lo que hizo» añade la etiqueta cuando la
  hubo. Nada más de la F15 cambia: conexiones, «Preguntar», Bandeja, topes y aprender no nombran modelos.
- Ajustes → Modelos: `Models.tsx` y `ModelsSettings.tsx` se rehacen (las tarjetas de uso se van; el buscador de
  modelos, el gasto, el presupuesto y «Claves» se quedan), los textos «Usos» de `i18n.ts` se retiran y
  `e2e-boni/models.spec.ts` se reescribe. `docs/design-guide.md` («Ajustes → Modelos» y el chip del chat) cambia
  en ese PR.
- El chip del chat (`Chat.tsx`, `ModelChip`): la misma lista con «Añadir modelo» al final.
- El mapa (`boniMap.ts`): los nodos de uso pasan a ser el modelo que contestaría cada paso.
- Extensiones (`docs/extensiones.md` §9): el papel que declara un paso de una extensión es su clase de llamada, y
  su modelo es el de «De la cuenta» de esa clase; `reviewer` lee con «Lectura».
- Android y escritorio: `Net.kt` y `paths.cjs` ya dejan pasar `api/agent` entero; no cambian.
- Principios: D-05 se queda (la configuración, solo en Ajustes → Modelos); entran las filas del §11.

**El plan de construcción: dos PR**, cada uno revisable entero, y una revisión de conformidad al final.

| PR | Qué | Antes de | Estado |
|---|---|---|---|
| **M1** Servidor y núcleo | La lista, las etiquetas, «De la cuenta», la evaluación del modelo (`evalModel` y la puerta de AU-235), `resolveModel`, la migración (AU-244), la ruta de opciones con `planners` como su caso, el valor `tag:` en el catálogo y en `aiProblems`, con qué modelo revisa la «Revisora» (AU-245), el mapa, y las rutas por uso de hoy contestando igual. Sin pantalla: en la app no cambia nada | La conversión de la F16 (su S1), cuyo informe en seco compara modelos | en main (#521) |
| **M2** Pantallas | Ajustes → Modelos, el desplegable «Modelo» del paso, el chip del chat, a ancho de teléfono; la guía de diseño; quita las rutas por uso si ya no hay quien las pida | El despliegue de la F16, para que salga todo en una entrega | en main (#530, con su revisión de conformidad; sus dos hallazgos medios, la cuenta de automatizaciones en la pregunta de AU-241 y las opciones que se quedaban viejas en el chip y en «Modelo», en el PR de las tareas 139, 149 y 150); las rutas por uso y `planners` se quedan (la versión de escritorio anterior las pide) |

M1 no toca lo que construye ahora la F16 (su parte pura no escribe modelos) y puede ir en paralelo con ella. M2 toca
el mismo panel del paso que las pantallas de la F15: va después de ellas, no a la vez. Si M1 se desplegara antes que
la conversión, un «Revisor» distinto del «Lector» seguiría valiendo sin verse en la pantalla nueva hasta convertir:
el CHANGELOG de esa entrega lo diría. La evaluación por modelo (decisión 25) no cambia el plan: siguen siendo dos
PR, y M1 lleva `evalModel` y los resultados de hoy pasados a partes en lugar de tres evaluaciones.

### 5.17 El correo, rehecho como una automatización

Planteado el 2026-11-18: la adaptación de «Leer correo» se revisa, para no implementarlo tal y como está cuando
quizá hacen falta cambios sustanciales o quitar partes. El diseño de la fase (tarea 130) dejaba
el correo como el código de hoy detrás de 16 piezas: se veía en el lienzo y no se podía leer ni cambiar de verdad.
Lo que hacía cada pieza lo decidía una configuración que el lienzo no enseña (el plan se regenera desde Ajustes →
Correo), y preguntar, guardar sin preguntar, aprender y el registro tenían cada uno una segunda máquina solo para el
correo, al lado de la que las automatizaciones ya traen. Este apartado lo rehace, y manda sobre lo que AU-127,
AU-220, AU-221 y AU-211 decían del correo. No toca las decisiones 13, 16, 19, 20 y 21, ni el suelo (AU-230, §6).
Lo que quedaba por decidir fue como pregunta (A, B, C y D, al final del apartado), y se decidió el 2026-11-18: las
recomendadas. Son las decisiones 30 a 33 del §10, y cada regla dice de cuál cuelga.

**Lo que existe (T-05).** El correo de hoy está en `docs/correo.md` §1.2 y `docs/fiabilidad.md`; su código, en
`apps/server/src/mail.ts` (`mailPlan`, `ensureFlow`, `bindingsFor`, `proposeOne`, `foldThread`, `logRead`),
`autoAccept.ts`, `inboxCard.ts`, `mailReview.ts` y `pieces.ts`. Lo que el sistema nuevo ya tiene y aquí se usa: las
celdas «No / Preguntar / Sí» con su cuenta, su sugerencia y su pausa (§5.5, §5.15; decisiones 13 y 16), el paso
«Preguntar» (AU-125, AU-203), la propuesta de una ejecución (AU-193), «Ejecuciones» (AU-103), los límites de una
ejecución (AU-17, AU-206; decisión 12), «Modelos» (§5.16) y el revisor de AU-211.

**Cómo se hace fuera (ideas, nada copiado).** En n8n y parecidos una clasificación de correo es: un disparador que
mira el buzón, un filtro temprano, un paso que clasifica en pocas categorías con una salida propia para «no está
claro», una rama por categoría y, al final, un registro. Lo que se toma: lo dudoso sale por su propia salida y no
se fuerza a una categoría (aquí, «Duda» → «Preguntar»); lo repetido se quita con un paso a la vista que recuerda lo
ya visto, con su ventana (aquí, «Plegar hilo» con sus días); todo lo que actúa pasa primero por una cola de
revisión y solo se automatiza cuando se ha medido que acierta (aquí, la celda nace en «Preguntar» y la cuenta de
AU-208 dice cuándo vale un «Sí»); un cambio se prueba sobre casos guardados antes de publicarlo (aquí, «Probar
con…» sobre los últimos correos y «Medir repitiendo»). Lo que esas guías no tratan y aquí es el suelo: el correo
es texto de fuera, y ninguna habla de un correo que intenta dar órdenes. Fuentes: la documentación de n8n de
«Remove Duplicates», «Text Classifier», «Information Extractor», «Evaluations» y las operaciones de Gmail
(docs.n8n.io), su plantilla 18616 (n8n.io/workflows/18616), una guía de clasificación de correo con n8n (dev.to,
automatewithai) y las páginas de Zapier de correo a tarea.

**Parte por parte.**

| Parte de hoy | Qué se hace | Por qué | Qué gana o pierde el dueño |
|---|---|---|---|
| «Traer correo» (mirar el buzón y «Guardar en Correos») | **Se queda**, como dos pasos de Boni | Es el conector: el buzón, su clave, IMAP solo de lectura, no guardar dos veces, los adjuntos. No hay nada que dibujar | Nada cambia: se enciende y se apaga |
| El disparador «Llega un correo» | **Se queda; cambia lo que da**: solo el correo, como lo guarda la colección de correos, entero de fuera | Hoy lleva además valores que Boni prepara y nadie ve (la guía, lo ya propuesto, las opciones) | Todo lo que un paso usa está en la fila o en su panel. El mismo disparador vale en una automatización suya |
| El plan regenerado (`mailPlan`, `ensureFlow`) | **Se quita** | Son dos verdades: cambiar Ajustes → Correo reescribe el flujo, salvo que la última versión sea suya, y entonces ya no | Lo que ve en el lienzo es lo que corre. Pierde que un cambio en Ajustes redibuje el flujo: lo cambia en el paso |
| La configuración de la lectura (colecciones, indicaciones, reglas, ejemplos) | **Cambia de sitio**: a los paneles de los pasos (decisión 31) | Un sitio. Y un cambio se prueba con «Probar con…» antes de publicarlo, y tiene versión | Gana probar y volver atrás. Pierde el toque único: cambiar es cambiar, probar y publicar |
| «Regla del remitente» | **Se queda** como paso de Boni, con su tabla en el panel | Con «Filtrar» y «Elegir rama» serían dos pasos con listas largas, y una lectura que pide su mano no debe saltarse | Las reglas se ven y se cambian donde se aplican |
| «Leer invitación» | **Se queda** (código, sin modelo); su «Crear» propio se quita | Leer un `.ics` es código de Boni. Lo que saca es una fila más, que sigue el mismo camino | Un paso menos |
| «Lectora» | **Se queda** como paso de Boni, con «Busca», «Indicaciones», «Ejemplos» y «Modelo» en su panel | «Extraer datos» da una fila por texto y un correo trae varias cosas; y su texto está medido con la evaluación (`docs/correo.md`). En su versión puede cambiarla por «Extraer datos» o un «Agente» | Ve y cambia qué busca y con qué indicaciones |
| Lo que la «Lectora» recibe además del correo (lo ya propuesto de ese remitente, el título de la invitación, dónde está él entre los destinatarios) | **Cambia** (AU-255; decisión 33): lo que salió de un correo se lee entre marcas, con su etiqueta de fuera; nada de eso viaja como valor de Boni | Hoy el código lo pasa aparte, fuera de las marcas y como valores públicos suyos. En el motor nuevo la etiqueta sigue a la fila, y la regla de siempre (nunca datos suyos junto a un texto de fuera) rechaza la llamada | En la Bandeja, lo mismo: no repite lo ya propuesto. En «Ejecuciones», todo lo que leyó sale «de fuera» |
| «Ya propuesto» y «Plegar hilo» | **Se juntan** en «Plegar hilo», antes de guardar | Un paso detrás de uno que pregunta no recibe filas (AU-14): plegar va antes. Las dos miran lo mismo: lo ya propuesto en el hilo | Un paso menos; los días siguen en su panel |
| «Decisora» | **Se queda** (decisiones 20 y 22): decide con confianza, preguntada dos veces, y el catálogo no tiene un paso así | «Clasificar» es una lectura sin confianza | Igual que hoy: su panel lista las colecciones |
| La pregunta de la «Decisora» | **Se cambia** por el paso «Preguntar», en su salida «Duda» (decisión 32) | Hoy es una ejecución del motor de antes que espera; el nuevo ya sabe esperar una respuesta | La pregunta se ve en el lienzo y se cambia. Caduca |
| «Rellenadora» y «Buscar relaciones» | **Se quedan** | Rellenan los campos de la colección elegida, que cambia en cada fila; con «Extraer datos» haría falta uno por colección | Igual |
| «Crear en la elegida» | **Cambia**: guarda por una celda «Crear» por colección (AU-250) | Hoy propone por un camino propio (P7) y no puede llevar «Sí» | El permiso de cada colección está a la vista, con su cuenta |
| «Aceptar solas» y su interruptor «Solo» | **Se quita** (decisión 30): lo hace la celda, con «Solo conocidos» | Es la misma idea que la celda, la sugerencia y la pausa (los mismos números: 20 con el 95 %; tres seguidas o una de cada cinco), hecha dos veces | Un solo sitio dice qué entra sin preguntar. Al convertir nada entra solo hasta que pone «Sí» |
| Las tarjetas del correo | **Iguales a la vista**; por dentro son la propuesta de la ejecución, pintada una tarjeta por fila (AU-251) | La decisión 20 da por hecha una tarjeta por cosa; la tarjeta única de AU-193 sería peor. Y así vale para cualquier automatización | Nada cambia en la Bandeja. Sus automatizaciones ganan esa tarjeta |
| El tope del día | **Se queda** en el código y pasa al disparador (AU-253) | Vale para toda automatización que empieza con un correo; hoy una suya no lo tiene | Lo ve en el panel del disparador |
| El registro de lecturas (`logRead`) | **Se quita**: es «Ejecuciones» | Una línea en el registro del servidor, con remitente y título, que no se guarda ni se ve en la app | Ve cada lectura paso a paso; el remitente deja de salir en el registro del servidor |
| La versión de lectura, «Volver a leer», «Proponer tarea» | **Se quedan**, sobre ejecuciones (AU-253) | La versión de lectura es la versión de la automatización | Igual |
| «Revisar la guía» | **Se junta** con «Revisar los agentes» en una (AU-211) | Las dos miran lo que corrigió y proponen un cambio medido; con la guía en los paneles son lo mismo | Una automatización y un interruptor en vez de dos |
| «Aviso del presupuesto» | No es del correo: sigue como en AU-127 | | |

**«Leer correo», como la dibuja Boni.** Diez pasos, y ninguno hace nada que su panel no diga:

| Paso | Qué hace | Su panel |
|---|---|---|
| «Llega un correo» | Una ejecución por correo nuevo, en orden | El tope del día, dicho (no se cambia) |
| «Regla del remitente» | Quita los correos de quien no se lee; marca los de quien va siempre a una colección | Una tabla: «Remitente», «Qué hacer» («No leer», «A una colección»), «Colección» |
| «Leer invitación» | Si el correo trae una invitación, da su evento como una fila | Nada |
| «Lectora» | Lee el correo sin herramientas y da una fila por cosa: clase, título, día, horas y la frase del correo | «Busca» (Tareas, Eventos), «Indicaciones», «Modelo»; «Ejemplos» tras «Añadir opción» |
| «Plegar hilo» | Quita lo que ya se propuso en el hilo; a lo que cambió le pone su «Antes» | «Días» (1 a 366; nace en 60) |
| «Decisora» | Elige la colección de cada fila; si duda, la fila sale por «Duda» | «Colecciones», «Modelo» |
| «Preguntar» (del catálogo) | Pregunta dónde va lo dudoso | El suyo (AU-125): la pregunta, «Una opción», «Días de espera» 7 |
| «Rellenadora» | Rellena los demás campos de la colección elegida | «Modelo» |
| «Buscar relaciones» | Enlaza con filas suyas que tienen que ver | Nada |
| «Crear en la elegida» | Crea la fila en su colección | Una fila por colección con «Crear»: «No», «Preguntar», «Sí»; «Solo conocidos» tras «Añadir opción» |

- **AU-249** (F16, hecho) · «Leer correo» es su documento: nada la regenera y nada le llega a un paso que no
  esté en la fila del disparador o en su panel (decisión 31). Las piezas de Boni que quedan son las de la
  tabla, más las dos de «Traer correo» y las del revisor (AU-211); «Ya propuesto», el «Crear» de la invitación,
  «Aceptar solas» y los valores preparados del disparador se van. `mailPlan`, `ensureFlow` para el correo y
  `bindingsFor` se van con el motor de antes (AU-152). Ajustes → Correo se queda con el buzón (servidor, usuario,
  clave, carpeta, encendido) y una línea «Leer correo» con «Abrir»; lo demás se cambia en el paso, como borrador,
  con «Probar con…» sobre los últimos correos (AU-220) y «Publicar». La conversación que lee correo sigue
  recibiendo la guía (`readingGuide`, `docs/correo.md` §7): el código la toma de los paneles de la versión publicada
  de «Leer correo», nunca un plan; sin «Lectora» en esa versión, no hay guía. Un «Ejemplo» cita un correo: dentro del
  documento lleva la marca de fuera, lo recibe solo la «Lectora» (sin herramientas, entre marcas, como hoy), se
  pinta como texto, y a un modelo que planifica (el asistente, la IA que propone) no se le dice que los hay
  (cambia lo diseñado, que era decirle «No leyó «Ejemplos» · viene de fuera»; es más estricto). Una pieza sigue existiendo solo en una automatización de Boni (A-19); en la suya el dueño
  puede quitarla, cambiarla por pasos del catálogo y añadir los que quiera, con «Volver al de Boni» (AU-221). Las
  piezas no corren como planes del motor de antes: sus lectores van por el puerto de los modelos (`RunDeps.ai`:
  cuarentena, etiquetas, cuenta de llamadas, presupuesto) y su código recibe la fila, así que el motor de antes se
  puede quitar sin ellas. La prueba: `packages/automations/src/boni-steps.test.ts` y
  `apps/server/src/automations/mail.test.ts` («AU-249 · …»). Hecho (S2b, primer PR): las piezas del catálogo como dice la tabla (13; «Ya propuesto», el «Crear» de la invitación y «Aceptar solas» fuera), con sus paneles («Reglas», «Busca», «Indicaciones», «Ejemplos», «Solo conocidos») y sus límites, y sus lectores por el puerto de los modelos (`AiPort.piece`, `pieceRead`). Hecho (S2b, PR 2a): el código de las piezas en el puerto del servidor sobre la fila (`mailPieces.ts`: cada pieza lee otra vez el correo guardado que nombra la fila), `serverAi.piece`, «Leer correo» dibujada por Boni con sus diez pasos desde la configuración (`mailAutomation.ts`) y corriendo en el motor nuevo por `runBoni`, «Probar» del disparador con un correo guardado, y «Traer correo» por `runBoni`. Hecho (E2, primer PR): los paneles de sus pasos en el editor (`AutomationMail.tsx`, `automations/mail.ts`): cada pieza enseña solo los parámetros de su tabla, «Reglas» como tabla «Remitente | Qué hacer | Colección» (la colección, solo entre las de la «Decisora»), «Indicaciones», y «Ejemplos» como pares «Correo» (con «de fuera») y «Debe dar», pintados como texto; en el teléfono, solo para leer (`apps/boni-web/src/automations/panel.test.ts`, `mail.test.ts` y `e2e-boni/automations-mail-panels.spec.ts`, «AU-249 · …»). Hecho (S2b, PR 2b): Ajustes → Correo con el buzón y «Leer correo · Abrir», sin las colecciones ni la guía, en cuanto es una automatización (`MailView.automation`; `e2e-boni/agent.spec.ts` «AU-249 · …»); la guía de la conversación (`Mails.readingGuide`) leída de los paneles de la «Lectora» publicada, y la de antes al volver al flujo (`apps/server/src/mail.test.ts` «AU-249 AU-254 AU-251 · …»); y la conversión encendida.
  Desde la tarea 130, `mailPlan`, `ensureFlow`, `bindingsFor` y `logRead` no están (AU-152), y `autoAccept.ts` solo
  cuenta las decisiones de antes. A un modelo que cambia una copia de «Leer correo» no se le dice nada de sus «Ejemplos»,
  y la de Boni no la cambia (`asking.test.ts` del servidor, «AU-249 · …»).
- **AU-250** (F16, hecho) · Lo que «Leer correo» guarda lo decide una celda, no una pieza (decisión 30). «Crear en la elegida» tiene una fila por colección de la «Decisora» con la celda «Crear», y lo que crea pasa
  por `decide` con el origen `automation` y esa celda (P28), como un paso «Colección». Nace en «Preguntar» en todas
  (AU-230); un «Sí» lo pone su mano en un dispositivo personal (decisión 13); con «Sí» la fila se guarda marcada
  como de fuera y se deshace con la ejecución (decisión 11); la cuenta bajo la celda, la sugerencia y la pausa son
  las de AU-208, AU-209 y AU-210 (decisión 16). Quitar una colección de las que elige (decisión 20) es poner su
  celda en «No». «Solo conocidos» es una opción del paso que solo estrecha un «Sí»: con ella, lo de un remitente
  que no es conocido se pregunta igual. Conocido es la regla de hoy (`wouldAccept`: al menos tres decisiones suyas
  sobre ese remitente y esa colección, y las cinco últimas aceptadas tal cual); la calcula el código desde sus
  decisiones, nunca desde el correo ni un modelo. En la de Boni nace marcada. «Aceptar solas», su interruptor «Solo»
  y el ámbito `mail.accept` se van: no hay un segundo sitio que acepte. Las decisiones de antes sobre propuestas del
  correo cuentan para «conocido» y para la cuenta de la celda de su colección. Ningún modelo lee ni cambia una
  celda. La prueba: `apps/server/src/automations/mail.test.ts` («AU-250 · …») y
  `packages/agent/test/automation-origin.test.ts`. Hecho (primer PR): el motor crea por la celda de la colección elegida («Preguntar» propone, «Sí» va a P28, «No» nada), nace sin celdas, «Solo conocidos» solo estrecha un «Sí», `lowerYes` baja su «Sí», y el servidor lee ese «Sí» de la versión guardada. Hecho (S2b, PR 2a): `known` en el puerto del servidor solo desde sus decisiones (`knownSender`: `decisionHistory` y `wouldAccept` por remitente y colección; el remitente es el del correo guardado, nunca su nombre, su Reply-To, su texto ni un campo de la fila) y la conversión con sus celdas en «Preguntar». Hecho (E2, primer PR): la tabla del paso en el editor, una fila por colección de la «Decisora» con la celda «Crear» («No» sin celda, nunca «Sí»; «No» quita la celda; «Sí» solo desde el select de su mano), la cuenta de sus respuestas bajo la celda publicada, «Solo conocidos» dicho bajo un «Sí», y en el teléfono solo para leer (`apps/boni-web/src/automations/mail.test.ts` y `e2e-boni/automations-mail-panels.spec.ts`, «AU-250 · …»). Hecho (S2b, PR 2b): «conocido» descansa también en la autenticación de su proveedor (`MailSettings.trustedAuthserv`: el `authserv-id` que el servidor de su buzón pone en `Authentication-Results`; sin él nadie es conocido), las decisiones sobre las filas de una ejecución (AU-251) cuentan para «conocido» con la misma clave que las de antes (`likeKey`), y la cuenta bajo cada celda «Crear» de «Crear en la elegida» suma sus decisiones de antes sobre las propuestas del correo (`mailDecisionsOf`). Hecho (tarea 187, PR del correo; se eligió la opción A): Ajustes › Correo tiene «Autenticación», un select con los servidores del `Authentication-Results` de más arriba de sus últimos 200 correos, cada uno con su cuenta («mx.ejemplo.net · 187»), y «Ninguno» por omisión; él elige uno, una vez (`GET`/`PUT /api/mail/authserv`, una ruta solo suya: ni el asistente ni el MCP la llaman). Solo cuenta el valor que guardó el conector, etiquetado desde ese correo; los ids son texto plano, de 253 caracteres como mucho, diez como mucho, y solo se puede elegir uno de la lista. Hasta que elige, todo se pregunta como antes; si el que eligió deja de aparecer en sus últimos 200 correos, la pantalla lo dice, y un correo sin cabecera de ese servidor no está autenticado, así que «Solo conocidos» vuelve a preguntar. Para decidir solo cuenta la cabecera de más arriba, la que pone el servidor que recibe el correo (decidido el 2026-12-04, la recomendada de esta opción): `authenticated` (`packages/mail/src/auth.ts`) y `authenticatedMail` leen solo esa, y solo si lleva el id elegido. Una cabecera con su id más abajo, que el correo pudo traer de fuera, no se lee nunca, ni siquiera cuando arriba no hay ninguna de su proveedor; con un filtro suyo encima, la lista ofrece el servidor del filtro y él lo elige. La lista cuenta los servidores del mismo modo, por la cabecera de más arriba. Prueba: `packages/mail/src/mail.test.ts` («AU-250 · …»), `apps/server/src/mail.test.ts` («AU-250 · «Autenticación» …») y `apps/server/src/automations/mail.test.ts` («AU-250 · «Autenticación» …» y «AU-250 · A-15 · …», el escaneo con un año de correo). El interruptor «Solo» ya no está (AU-152); con el ámbito `mail.accept` ya no se acepta nada: queda para contar las decisiones de antes y para convertir.
  Desde la tarea 281, lo que un «Sí» guarda y lo que cuenta para «conocido»:
  - «Plegar hilo» mira también lo que las ejecuciones guardaron solas, en el hilo y del mismo correo leído otra vez
    («Volver a leer», una lectura cortada): lo mismo no se guarda dos veces, tampoco si él lo borró o lo deshizo; lo
    que cambia algo ya propuesto o guardado sale como tarjeta aunque la celda diga «Sí» (`CHOSEN.before`); y lo que su
    mano vuelve a pedir («Proponer tarea»), también, salvo que ya espere una tarjeta de lo mismo.
  - Lo que solo se parece no se pierde en silencio: dentro de un correo, y frente a lo guardado solo, lo mismo es el
    mismo título («Enviar contrato» y «Enviar contrato firmado» son dos cosas, y la segunda pregunta); y un día que se
    movió y vuelve al de antes es un cambio, no una repetición (`repeated`, `thread.ts`).
  - Una tarjeta aceptada cuenta como «tal cual» solo si no corrigió ningún valor, y deja de contar si después la
    deshizo, la corrigió o la borró. De lo guardado con «Sí» solo cuenta lo que deshizo, corrigió o
    borró: lo que dejó estar no lo decidió él, y no hace conocido a nadie.
  - Con «Ejemplos» en el panel, cada remitente sigue teniendo su cuenta (`sourceKey`).
  - Con el correo en el motor nuevo, Ajustes › Decisiones no enseña el interruptor «Solo», que no decide nada.
  La prueba: `apps/server/src/automations/mail.test.ts` («AU-250 · with «Sí», what a mail's thread…», «· what is
  only alike…», «· what he undid…» y «AU-250 AU-255 · …»).
- **AU-251** (F16, hecho) · Una tarjeta por cosa. La propuesta de una ejecución sigue siendo una en el registro
  (AU-193). Cuando lo único que pide es crear filas, y son cinco o menos, la Bandeja la pinta como una tarjeta por
  fila, con la tarjeta de siempre: el título y los valores, la marca de fuera, de dónde viene cuando la ejecución
  empezó con un correo (remitente, asunto y «Abrir correo»: de la fila del disparador, calculado al pintar; y la
  frase del correo de la que sale, `CHOSEN.quote`, guardada con lo pedido y nunca aplicada; siempre como texto), la
  nota que dejó la lectura (`CHOSEN.note`), que al aceptar queda como texto del registro (tarea 357), el cruce con el calendario de hoy (`inboxCard.ts`: «Ya está en el
  calendario», la hora libre, lo que se solapa), su «Antes» si el hilo la cambió, y [Aceptar] [Corregir]
  [Descartar]. Aceptar una fila guarda esa fila por `decide` con el origen aceptado, desde un dispositivo personal;
  las demás siguen esperando; lo corregido es de su mano. «Unir» (la tarjeta dice «Posible duplicado») no crea la fila:
  el registro que ya tenía recibe lo que le falta, cada valor con su etiqueta y de esa ejecución, y nada suyo cambia
  (tarea 314; antes el servidor lo rechazaba en estas tarjetas). Cada fila cuenta para su celda (AU-207): aceptada tal
  cual, acierto; corregida, unida a otra, descartada o deshecha, fallo. Con más de cinco filas, o con algo que no es crear, es la
  tarjeta resumen de AU-193, que se acepta entera. Vale para cualquier automatización, no solo para el correo: lo
  que era del correo se calcula del disparador. «Plegar hilo» retira la tarjeta anterior del hilo solo cuando la
  nueva ya está propuesta: una ejecución que falla no retira nada; la que propone tras una respuesta pliega también, y un
  correo anterior del hilo leído más tarde cede ante el posterior (tarea 253). Las tarjetas del correo que esperaban al
  convertir siguen siendo las suyas (AU-226) y el plegado las ve. La prueba:
  `apps/server/src/automations/proposal.test.ts`, `apps/server/src/automations/mail.test.ts`,
  `apps/server/src/mail.test.ts`, `e2e-boni/agent.spec.ts` («AU-251 · …») y
  `e2e-boni-desktop/automations-publish.spec.ts` («AU-167 AU-193 AU-170 AU-251 · …»: en la app de escritorio, sobre
  el servidor real, cada fila con su «de fuera», aceptada sola). Hecho (S2b, PR 2b): «una en el
  registro» es una ejecución del agente con una propuesta por fila (`automations.accept_run` con `view.run.row`), la
  primera nombrada en la ejecución de la automatización, que el recorte guarda entera mientras una espera; «Plegar
  hilo» retira la anterior tras proponer y nunca en una ejecución fallida. Hecho (S2b, PR 2b, tras la revisión):
  `apps/server/src/mail.test.ts` («AU-251 · after conversion a run that proposed folds its thread: …»: convertida,
  la ejecución de un correo del hilo retira la tarjeta del flujo de antes que esperaba, y la siguiente retira la suya;
  cada tarjeta nueva dice su «Antes» y lo que se solapa en el calendario, y la que corrige y acepta llega a «Revisar
  instrucciones» con su título y el propuesto); el plegado lee el título por el campo de título de la colección, no
  solo `values.title` (una fila de una ejecución nombra sus valores por las claves de su colección, y sin eso no
  plegaba); lo mismo las decisiones que lee la revisión (`mailReview.ts` `decisions`: sin eso, convertido el correo,
  «Revisar instrucciones» no veía ninguna); `apps/server/src/automations/proposal.test.ts` («AU-251 · a run that asks to
  create and also to modify or to send to the trash is the one summary card of AU-193, …» y «AU-251 · a row accepted
  and then undone with its run counts as a miss for its cell, …»); deshacer una ejecución retira todas sus tarjetas
  por fila, no solo la que nombra.
- **AU-252** (F16, hecho) · La duda de la «Decisora» es un «Preguntar» (decisión 32). La «Decisora»
  tiene dos salidas: la principal, con la colección elegida, y «Duda», con la fila y sus opciones. En la de Boni,
  «Duda» va a un «Preguntar» del catálogo: «¿Dónde va «{{ título }}»?», «Una opción» entre las colecciones de la
  «Decisora» y «Ninguna», «Por dónde» solo «Bandeja» (AU-246: la tarjeta de hoy, y ninguna notificación por cada
  correo que dude; añadir «Notificación» es suyo, en el paso), «Días de espera» 7, «Una vez por fila». La ejecución
  espera como cualquiera (AU-125, AU-203) y la pregunta vive en ella (AU-247): se contesta desde su tarjeta o desde
  la ejecución, con cualquier dispositivo con su sesión (decisión 26), y al contestar sigue por «Rellenadora»; con
  «Ninguna», o caducada, no crea nada y lo dice. Lo que contesta no se pierde (tarea 253): si el modelo no puede
  rellenar los campos, se propone con ellos vacíos; una colección que cambió de nombre mientras tanto sigue siendo la
  suya (si no se puede saber cuál es, falla y lo dice); y una archivada es un fallo
  que se dice. Una colección que el dueño cerró a los modelos no es opción de la
  «Decisora», así que ningún modelo sabe de ella; si no quedan dos abiertas, se le pregunta. La respuesta elige entre colecciones escritas en el paso, y lo
  creado pasa después por su celda igual. Con 20 preguntas esperando, la ejecución siguiente que dude falla con su
  motivo (`ask.waiting`), se ve en «Ejecuciones» con «Reintentar» y avisa una vez por racha (decisión 12); en «Leer correo» no es un fallo: su
  correo espera y se lee solo (AU-253). El título
  viene del correo: en la tarjeta es texto. La prueba: `apps/server/src/automations/mail.test.ts` («AU-252 · …»:
  «Tareas» sigue a la «Rellenadora»; «Ninguna», y la pregunta caducada a los 7 días, no crean ni proponen nada, y la
  línea de la ejecución dice que acabó sin respuesta). El límite de 20 preguntas esperando es el de todo «Preguntar»,
  y lo prueban AU-125 y AU-203, no el correo: `packages/automations/src/people.test.ts` («AU-125 · it asks once with
  all the rows; …»: la siguiente falla con `ask.waiting`) y `apps/server/src/automations/ai.test.ts` («AU-203 · the
  21st waiting run of an automation fails at its question; …»). Hecho (primer PR): la «Decisora» tiene la salida «Duda» y sus filas van por su flecha. Hecho (S2b, PR 2a): la «Decisora» del servidor lee dos veces con las opciones en los dos órdenes, calibrada y segura desde 0,6 como `decideChoice`; sin modelo de decisión duda; el «Preguntar» del catálogo detrás, con su pregunta, sus opciones, solo «Bandeja», 7 días y «Una vez por fila», en la de Boni y en la conversión; la «Rellenadora» toma la respuesta solo entre las colecciones de la «Decisora», y «Ninguna» o caducada no crea nada. Hecho (S2b, PR 2b): la pregunta de la Bandeja dice el correo de la ejecución (`triggerMail`, `mailWhat`) y se contesta desde ella.
- **AU-253** (F16, hecho) · El tope del día, el registro y volver a leer. Toda automatización que empieza con
  «Llega un correo» tiene un tope al día en el código, no en un parámetro: 150 llamadas a modelos y 20 por
  remitente, los números de hoy (`extensions.ts`, `RUN_LIMITS`), contadas antes de hacerlas como las de una
  ejecución (AU-206); una llamada cuenta en cuanto el tope la deja pasar, también si después se rechaza (sin
  modelo en «Modelos», nada que leer) o falla (el proveedor no responde): así un correo que hace fallar las llamadas
  no lo intenta gratis una y otra vez. Lo que rechaza el presupuesto del mes (`over()`, AU-199) se rechaza antes de
  mirar el tope, y no cuenta. El panel del disparador lo dice. Pasado el tope, la ejecución no empieza. En «Leer
  correo», el correo espera (hasta 500, como la cola de hoy) y se lee al día siguiente, en orden; avisa una vez por
  racha. En una del dueño, el correo no pasa por ella ni espera a otro día: se cuenta, y al día siguiente un aviso por
  automatización dice cuántos («40 correos sin pasar por «Revisar pedidos»: ayer llegó a su tope de llamadas a modelos.»;
  decidido el 2026-12-04, la opción recomendada). El presupuesto del
  mes sigue aparte (AU-199). `logRead` se va: cada correo leído es una ejecución en «Ejecuciones», con su línea
  pintada por el código («1 propuesta en Tareas», «Nada que proponer») y sus pasos (AU-103); el remitente y el
  asunto están en la fila del disparador, en su almacén, y no en el registro del servidor. La versión de lectura de
  un correo es la versión de la automatización que lo leyó. «Volver a leer» (Ajustes → Correo, hasta 60 días) retira
  las tarjetas pendientes de esos correos, y sus preguntas sin contestar (tarea 253), y los pone a la cola, dentro del
  tope. Un correo cuya pregunta espera no se vuelve a leer con «Proponer tarea»: ya está en la Bandeja. «Proponer tarea» y «Otra vez»
  desde un correo son una ejecución que inicia su mano con ese correo: «Regla del remitente» no la salta. Con un año
  de correo (11.000 ejecuciones), empezar una, listarlas y recortarlas va dentro de su tiempo (A-15). Ningún correo
  sale de la cola sin rastro (tarea 189): apagada (AU-194), el correo no se lee, y lo dicen un aviso por racha y una
  línea del registro del servidor; una ejecución que no empieza (rechazada, sin documento que pueda correr, un error
  antes del primer paso) deja el correo en la cola, acaba esa vuelta y lo dice una vez por racha y en el registro,
  hasta que una ejecución pasa; una que falla deja su ejecución con el porqué, avisa como un fallo (AU-102) y el
  registro dice el paso y su código. Lo sostiene `apps/server/src/mail.test.ts` («… (task 189)»). El que sale de la cola
  porque esperaban más de 500 se queda guardado sin leer, y un aviso lo dice una vez hasta que vuelva a haber sitio (tarea 258). Un correo cuya
  lectura falla por algo que pasa se vuelve a leer solo (tarea 229, `mailAgain.ts`), y son tres casos: el tope del día
  alcanzado a mitad de su ejecución (conserva su sitio en la cola para el día siguiente, y las del dueño lo esperan);
  20 ejecuciones ya esperando cuando tenía una duda (se lee cuando se contesta o caduca una, tarde lo que tarde); y una
  respuesta del modelo que no vale, no se entiende, se corta, o que no quiere dar (una hora después, y luego dos). Los casos del tope y de la
  respuesta se intentan tres veces en total y luego quedan como fallo (no cuentan las que inicia la mano del dueño, ni
  las de antes de un «Volver a leer»). Desde la tarea 253 hay dos más. **Sin modelos**: el proveedor no responde, la
  clave no vale, no hay saldo, presupuesto o modelo. El correo espera el tiempo que haga falta, porque el fallo no es
  suyo: se prueba con uno a los 5 minutos y luego cada vez más tarde, hasta una hora, y cuando un modelo contesta se
  leen todos; el que falla mientras otros se leen cuenta como intento, y son tres. Las automatizaciones del dueño que no
  piden nada a un modelo no esperan (AU-220). **Cortada**: la que el reinicio del
  servidor interrumpió, tres intentos. El que él leyó de su mano mientras estaba en la cola, o ya le pregunta, sale de
  ella sin leerse dos veces. Cualquier otro fallo es final. Qué correos son sale de las propias
  ejecuciones (la última de cada correo, de los últimos 30 días), sin guardarlo aparte: así entran también los que
  fallaron antes de esta regla, y sale el que se leyó por otro camino. Se leen después de los correos nuevos, y
  no empieza otro cuando ya han gastado 50 de las 150 llamadas del día, para no dejar sin leer a los nuevos. Lo sostiene `apps/server/src/mail.test.ts`
  («AU-253 · the day's cap reached in the middle…», «· a model's bad answer…», «· what is read again…» y «AU-253
  AU-203 · a mail with a doubt…»). La que espera porque 20 ejecuciones esperan no ha fallado, y no se dice que falló
  (tarea 242): su estado sigue siendo `failed`, que es como se vuelve a leer, y a su lado `held` (`heldOf`) dice
  `waiting` mientras su correo espera y `past` desde que se volvió a leer. «Ejecuciones» dice «En espera» o «Esperó y se
  volvió a leer», con lo que espera, sin rojo; «Fallos» y la cuenta de la conversión no la cuentan; y en vez del aviso
  de un fallo (AU-102) hay uno que dice que hay correo en espera, una vez mientras espere alguno, que ni abre ni cierra
  la racha de fallos. La que se deja a los 30 días sí falló. En una automatización del dueño, que no vuelve a leer nada,
  es un fallo como antes. Una app con un servidor de antes la enseña como la enseñaba. Lo sostienen `mail.test.ts`
  («AU-253 AU-102 · …») y `e2e-boni/tables-pages.spec.ts`. El correo que agota sus intentos se dice (tarea 345,
  D-111): un aviso por correo, también a mitad de una racha y aunque otra cosa explique los fallos, sea cual sea el motivo
  del último («dejó un correo sin leer…»), y lleva a su ejecución, que tiene «Abrir el correo» y «Reintentar». El primer
  aviso de una racha por una respuesta que no vale dice que se leerá otra vez por su cuenta. Los que quedaron sin leer
  por la comprobación de antes de la 345, que rechazaba una respuesta entera por una sola cosa y no guardaba el porqué,
  se leen una vez más, con el tope de siempre (`judgedBefore`). La prueba:
  `apps/server/src/automations/mail.test.ts` («AU-253 · …»). Hecho (S2b, PR 2a): el tope de 150 y 20 por remitente contado antes de cada llamada (`mailCap.ts`), el correo que espera en la cola al pasarlo con un aviso por racha, «Proponer tarea» y «Otra vez» como ejecuciones de su mano, «Volver a leer» que retira las tarjetas pendientes y pone los correos a la cola, `logRead` solo en el camino de antes, y lo que cada correo pide al registro medido con un año de propuestas. Hecho (S2b, PR 2b): «Volver a leer» sobre ejecuciones, y empezar la siguiente, listar y recortar con 11.000 ejecuciones medidos con `@boni/pace` («AU-253 AU-220 · …»: listar 40 ms y recortar 200 ms de CPU, empezar 500 ms). Hecho (E2, primer PR): el panel de «Llega un correo» dice el tope («Tope»: «150 llamadas al día · 20 por remitente · 500 en cola», de `MAIL_CAP` en el núcleo, que el servidor usa), sin nada que cambiar («AU-253 · …» en `apps/boni-web/src/automations/mail.test.ts` y `e2e-boni/automations-mail-panels.spec.ts`). Hecho (tarea 187, PR de lo decidido): pasado el tope de una del dueño, el correo no pasa por ella, no queda en ninguna cola, y el primer vistazo al buzón de un día siguiente da un aviso por automatización con la cuenta del día (`mailRuns.ts` `skippedNotice`; `apps/server/src/mail.test.ts`, «AU-253 · past his automation's day cap…»). Falta: que el panel de «Llega un correo» de una del dueño no diga «500 en cola», que solo vale para «Leer correo».
  Hecho en el segundo PR de lo que quedaba (tarea 129, 2026-12-24): «500 en cola» solo se dice en «Leer correo», la de
  Boni; en una del dueño el panel dice «150 llamadas al día · 20 por remitente»
  (`e2e-boni/automations-mail-panels.spec.ts`, `mail.test.ts`).
- **AU-254** (F16, hecho) · La conversión del correo: nada se pierde, nada se manda, nada entra solo. Una vez,
  en la transacción de AU-226, «Traer correo» y «Leer correo» a la vez:

  | Lo de hoy | Convertido |
  |---|---|
  | El buzón (servidor, usuario, clave, carpeta, encendido) | No se toca |
  | Las colecciones del correo | La lista de la «Decisora» (todas, decisión 20) y una celda «Crear» en «Preguntar» por cada una |
  | La guía: indicaciones, reglas y ejemplos | «Indicaciones» y «Ejemplos» de la «Lectora» y la tabla de «Regla del remitente». La guía se guarda como estaba, para «Volver al formato anterior» |
  | «Solo» encendido | No pasa a «Sí» (AU-230): todo pregunta, y el aviso de la conversión lo dice y lleva a la celda |
  | Lo aceptado, corregido y rechazado por remitente | Cuenta para «Solo conocidos» y bajo la celda |
  | Las sugerencias rechazadas o probadas esta semana | Siguen sin repetirse |
  | Qué correos se leyeron ya | No se toca: ninguno se lee dos veces ni se salta (AU-226) |
  | Las tarjetas que esperan en la Bandeja | Siguen: se aceptan, se corrigen y se deshacen como siempre, sin motor (AU-226) |
  | Una pregunta de la «Decisora» que espera | La reanuda el motor de antes mientras exista (AU-226) |
  | Las ejecuciones de antes | Filas «De antes» (AU-227) |
  | Las versiones de antes de las cuatro de Boni | No se traducen (las regeneraba Boni): se quedan con su flujo, para «Volver al formato anterior» |

  Si la última versión de «Leer correo» o de «Traer correo» es de su mano, no se convierten: siguen en el motor de
  antes, como los flujos que AU-223 deja, y el aviso lo dice. «Volver al formato anterior» (decisión 21) deja el
  flujo y la guía como estaban al convertir; lo que cambió después en la automatización no vuelve con él, y lo dice.
  Nada sale fuera en ningún paso (el buzón se lee, no se escribe). La prueba diferencial (AU-224) cambia para el
  correo: sobre correos inventados y lectores guionizados, las mismas cosas propuestas (colección, título, día,
  valores y etiquetas de fuera) que el flujo de antes; lo que cambia sale en «Lo que cambia» con dos frases más de
  la lista cerrada: «Ya no acepta sola: lo decide «Permiso»» y «Su duda es una pregunta en la Bandeja, y caduca». La
  prueba: `apps/server/src/automations/convert.test.ts` y `apps/server/src/automations/mail.test.ts` («AU-254 · …»). Hecho (S2b, PR 2a): las dos en una transacción (`convertBoniFlows`), «Leer correo» dibujada desde la configuración (colecciones, guía y reglas en los paneles), sus versiones de antes sin traducir, todas las celdas en «Preguntar» con «Solo» o sin él, sin regenerarse después, y una última versión de su mano que no se convierte. Hecho (S2b, PR 2b): las dos frases en `CHANGES` (`permissionDecides` cuando «Solo» estaba encendido, `doubtAsks` siempre; `readMailChanges`), «Volver al formato anterior» que deja el flujo como estaba y la guía de Ajustes otra vez (`apps/server/src/mail.test.ts` «AU-249 AU-254 AU-251 · …»), la diferencial del correo (AU-224) y la conversión encendida (sin `MAIL_CONVERTS`). Hecho en P1 de la F16: la pantalla, la de AU-225 para toda convertida (la franja con «Lo que cambia», «⋯ → Volver al formato anterior» por `POST /api/agent/automations/:id/conversion`; `e2e-boni/automations-before.spec.ts`, «AU-225 · …»).
  Desde la tarea 130 no hay «Volver al formato anterior» ni un «Leer correo» de su mano que siga en el motor de antes:
  corre la de Boni, y la guía de Ajustes se guarda como archivo (AU-152).

- **AU-255** (F16, en parte) · Lo que una pieza da a leer a un modelo (decisión 33). En el motor nuevo la
  respuesta de un paso de Boni lleva la etiqueta de la fila que recibe (AU-230), y la fila de «Llega un correo» es
  entera de fuera (AU-220): todo lo que sale después del disparador es de fuera, y así se queda. Ninguna etiqueta se
  pone ni se quita para que un lector acepte una llamada: el código de Boni no escribe etiquetas en los campos de la
  fila del disparador, una pieza recibe siempre su fila, el puerto comprueba y nunca rebaja, y ni un modelo ni nada
  que venga en un correo decide una etiqueta. Lo que cambia es qué se le da al lector. Hoy el código le pasa aparte,
  fuera de las marcas y como valores públicos suyos, cosas que salieron de un correo: los títulos de lo que ese
  remitente tiene pendiente (`known`: los escribió un lector de sus correos anteriores) y el título de la invitación.
  Con su etiqueta de verdad son de fuera, y la regla de siempre (nunca datos suyos junto a un texto de fuera:
  `docs/nucleo.md` §7.4, la R1 del agente) rechaza la llamada. En «Leer correo» el lector de una pieza recibe dos
  cosas y nada más:
  - **lo que lee**, entre marcas y con su etiqueta de fuera: la fila que recibe el paso y, en la «Lectora», los
    «Ejemplos» de su panel y lo ya propuesto de ese mismo remitente: hasta 20 títulos de 200 caracteres, solo de
    propuestas pendientes cuya etiqueta dice que todas sus fuentes son correos de ese remitente; una que él corrigió
    no entra;
  - **sus parámetros**, fuera de las marcas: lo que dice su panel («Busca», «Indicaciones») y listas cerradas que
    comprueba el código: las opciones de la «Decisora» (las colecciones de su panel), los campos de la colección
    elegida en la «Rellenadora» (los lee el código de la definición de la colección, como hoy), dónde está él entre
    los destinatarios (uno de tres valores) y, desde la tarea 389, lo que ha contado de cada web suya, sin su dirección
    (D-142; `docs/correo.md` §9): solo palabras de su mano, hasta 20 de 200 caracteres.

  Nunca una fila suya, un valor de su mano que no esté en el panel ni un texto de fuera sin sus marcas; lo que él
  guarda fuera de los modelos sigue sin llegar (R3). Un lector de una pieza al que le llega otra cosa falla con
  `ai.private` y se ve en «Ejecuciones». El texto base de la «Lectora» cambia en una cosa (lo ya propuesto pasa de
  fuera de las marcas a dentro), así que se mide otra vez con la evaluación a mano antes del despliegue
  (`docs/correo.md` §4.5). La prueba: `apps/server/src/automations/mail.test.ts` («AU-255 · …») y
  `packages/automations/src/boni-steps.test.ts`. Hecho (primer PR): el puerto de los modelos (`pieceRead`) cuenta cada llamada, solo da a leer textos de fuera sin `noModel` (una fila suya falla con `ai.private`), toma del panel solo lo fijado en el paso, comprueba las opciones de la «Decisora» contra su panel y la colección de la «Rellenadora», lleva los «Ejemplos» como de fuera y etiqueta la respuesta con todo lo que leyó. Hecho (S2b, PR 2a): las peticiones de `serverAi.piece`: el correo entre marcas, lo ya propuesto del remitente (hasta 20 de 200, solo pendientes de ese remitente y sin corregir) entre las suyas, los «Ejemplos» entre las suyas, la «Decisora» por el modelo de decisión y los campos de la «Rellenadora» de la definición de la colección. Falta solo medir otra vez el texto de la «Lectora» con la evaluación a mano y un modelo de verdad (`docs/correo.md` §4.5); no es código.
  Desde la tarea 281, lo ya propuesto del remitente llega de verdad al lector: toda tarjeta de una fila lleva entre sus
  fuentes la propia automatización, y por eso ninguna contaba como «solo de ese remitente».
  Desde la tarea 345 (D-111) la respuesta de un lector se comprueba cosa por cosa (`checkReadMessage`, `checkFill`). Lo
  que se arregla sin adivinar, se arregla: una cita o un título de más de 200 caracteres se cortan (el enlace se busca
  antes de cortar) y a «9:30» se le pone el cero. Lo que no, se deja fuera, solo eso, y se cuenta con un código de una
  lista cerrada (`LEFT_WHY`), nunca con palabras de la respuesta. Entonces se pregunta una segunda vez, con el correo
  entero (en estos lectores no se acorta: A-32) y los códigos de lo que falló. De las dos respuestas se queda todo lo
  bueno, cada cosa una vez (`bothReadings`: las de la primera, y de la segunda las que no se parecen a ninguna; dos cosas
  parecidas de un mismo correo siguen siendo dos), y lo que ninguna dio se dice en la línea de la ejecución: «dejó fuera
  1 cosa que no valía: un título llevaba un enlace». Si ninguna trae nada bueno y algo se dejó fuera, la lectura falla y
  se intenta más tarde (AU-253), también cuando la segunda dice que no hay nada; tras una respuesta que no se pudo leer
  en absoluto, una segunda bien hecha que dice que no hay nada se cree. Una respuesta de la «Decisora» que no vale es una
  duda (AU-252), y una de la «Rellenadora» deja vacíos los campos que iba a rellenar: ninguna de las dos se lleva el
  resto del correo. Con la celda «Crear» en «Sí», eso se guarda igual, con su título, su día y sus horas, y la ejecución
  dice lo que faltó. Lo sostienen `mail.test.ts` de `apps/server/src` y de `automations` («… (task 345)»).

**Las preguntas, contestadas.** **Decidido el 2026-11-18: las recomendadas**, en las cuatro: son las decisiones
30 a 33 del §10. Se quedan aquí como se le hicieron, con cuándo pasa cada una, qué ve y las salidas sobre un
ejemplo inventado; en las cuatro vale la primera salida, la recomendada. Los nombres «Revisar instrucciones»,
«Solo conocidos» y «Duda» son propuestos: los puede cambiar.

- **A · ¿«Leer correo» deja de aceptar por su cuenta con «Aceptar solas», y lo decide el «Permiso» de su paso
  «Crear en la elegida»?** Recomendada: sí. Lo decide una vez, al poner «Sí» en una colección (un toque y
  «Publicar», desde un dispositivo personal); cambia lo que pasa en cada correo. Ejemplo: Ana
  (ejemplo.ana@example.com) le ha escrito cinco veces con una cita y las cinco las aceptó tal cual; hoy llega otro
  suyo, «¿Quedamos el jueves a las 10:00?», y uno de alguien que no le ha escrito nunca, «Reunión mañana a las
  9:00».
  - Con el «Permiso»: al convertir, «Crear» en Eventos está en «Preguntar» y los dos salen como tarjeta, también el
    de Ana (hoy, con «Solo» encendido, el de Ana entraría solo); el aviso de la conversión lo dice. Cuando ponga
    «Sí» en Eventos, con «Solo conocidos» marcado: el de Ana se crea sin preguntar, marcado «de fuera», y se deshace
    desde «Ejecuciones»; el del desconocido sale como tarjeta. Si quita «Solo conocidos», se crean los dos. Si
    deshace tres seguidas, la celda dice «Sí · en pausa» y vuelve a preguntar.
  - Con «Aceptar solas» como hoy: al convertir sigue igual, el de Ana entra solo y el otro pregunta. A cambio «Leer
    correo» lleva un paso que acepta con su propia regla y su propio interruptor, al lado de las celdas, y «Crear»
    no puede decir «Sí».
- **B · ¿Lo que hoy cambia en Ajustes → Correo sobre cómo se lee (colecciones, indicaciones, reglas de remitentes,
  ejemplos) pasa a cambiarse en los pasos de «Leer correo»?** Recomendada: sí. Pasa solo cuando cambia cómo se lee
  o acepta una sugerencia, no en cada correo. Ejemplo: no quiere que se lea lo de ejemplo.boletin@example.com.
  - En los pasos: abre «Leer correo» → «Regla del remitente», añade la fila «ejemplo.boletin@example.com · No leer»,
    «Probar con…» los últimos correos le enseña que de él ya no propone nada, y «Publicar». Queda como una versión,
    con «Volver a esta». Una sugerencia de Boni llega igual: «Ver el cambio» enseña la fila nueva con su antes y su
    después, la acepta y publica. Ajustes → Correo se queda con el buzón y «Leer correo · Abrir». «Revisar la guía»
    y «Revisar los agentes» son una sola automatización, «Revisar instrucciones».
  - En Ajustes como hoy: añade la regla en la guía y vale desde el correo siguiente, sin probar y sin versión; una
    sugerencia entra con un toque, «Añadir a la guía». A cambio los pasos de «Leer correo» hacen cosas que el lienzo
    no enseña, «Probar» no puede probarlas antes y hay dos revisores.
- **C · Cuando la «Decisora» duda, ¿la pregunta es una tarjeta de «Preguntar» que caduca a los 7 días?**
  Recomendada: sí. Pasa en cada correo en que duda. Ejemplo: llega «Te paso el presupuesto, dime algo antes del
  viernes» y duda entre Tareas y Notas.
  - Con «Preguntar»: en la Bandeja, «Leer correo: ¿Dónde va «Contestar al presupuesto»?», con «Tareas», «Notas» y
    «Ninguna». Elige «Tareas»: la ejecución sigue y sale la tarjeta de la tarea. Si no contesta en 7 días («Días de
    espera» del paso, de 1 a 30), queda «Caducada», no se crea nada y desde el correo sigue «Proponer tarea».
  - Como hoy: la pregunta es de la pieza, sale con las peticiones y espera sin caducar. A cambio no se ve ni se
    cambia en el lienzo, y hay que rehacer dentro de la pieza la espera que el motor nuevo ya trae.

- **D · ¿Lo que la «Lectora» recibe de un correo además de su texto lo lee como texto de fuera, con su marca, y
  nada de eso viaja como valor de Boni?** Recomendada: sí. Se decide una vez, ahora; vale en cada correo. No toca
  ninguna pantalla que él use a diario: lo ve en «Ejecuciones», en lo que leyó el paso «Lectora». Ejemplo: Ana
  (ejemplo.ana@example.com) escribió el lunes «Entrega el informe el viernes» y la tarjeta «Entregar el informe»
  espera en la Bandeja; el miércoles escribe otro correo, en otro hilo: «No te olvides de lo del informe».
  - Como texto de fuera: la «Lectora» lee el correo del miércoles y, entre las mismas marcas, «Ya propuesto de este
    remitente: Entregar el informe». No propone nada nuevo, como hoy. En «Ejecuciones» las dos cosas salen «de
    fuera», y ninguna etiqueta se ha puesto ni quitado por el camino.
  - Como valores de Boni (lo de hoy, y lo que propuso quien lo construye para el motor nuevo): en la Bandeja pasa lo
    mismo. Por dentro, el código de Boni pone etiquetas propias en campos de la fila del correo y sus pasos dejan de
    recibir la fila, para que «Entregar el informe» le llegue al lector como un valor público de Boni, fuera de las
    marcas. Es un texto que salió de un correo de Ana y pierde la marca «de fuera» por el camino: baja el suelo, y
    por eso no la recomiendo.
  - Hay una tercera, más estricta, que tampoco baja el suelo: la «Lectora» lee solo el correo. Entonces el del
    miércoles sale como una segunda tarjeta, «Lo del informe», que él descarta; «Plegar hilo» solo quita lo que se
    repite en el mismo hilo.

**El plan de quien lo construye.** No añade ningún PR a los de la fase: cambia lo que llevan tres.

| PR | Lleva | Depende de |
|---|---|---|
| **S2b** El correo entero, servidor y Bandeja | Las piezas rehechas en el catálogo y en el puerto (AU-249), «Crear en la elegida» con celdas por P28 (AU-250), la propuesta de una ejecución aceptada y corregida por fila y su tarjeta por fila en la Bandeja (AU-251), «Duda» → «Preguntar» (AU-252), lo que lee cada lector con sus etiquetas (AU-255), el tope en el disparador, `logRead` fuera, «Volver a leer» y «Proponer tarea» sobre ejecuciones (AU-253), la conversión con «Traer correo» y «Leer correo» en una transacción y la diferencial del correo (AU-254, AU-224, AU-226). Ajustes → Correo sin la guía. Lleva la Bandeja porque sin la tarjeta por fila `main` enseñaría peor el correo | S2a (PR 526) |
| **S2c** Lo demás de Boni | «Revisar instrucciones», una sola (AU-211); el aviso del gasto, los ajustes guardados y el chat de página, como estaba previsto | S2b |
| **E2** El editor (ya previsto) | Los paneles de las piezas: la tabla de «Regla del remitente», «Indicaciones» y «Ejemplos», las celdas y «Solo conocidos» de «Crear en la elegida», el tope dicho en el disparador; «Ver el cambio» de una sugerencia | S2b |

Lo que quien construye debe saber, antes de empezar: plegar va antes de guardar y retira la tarjeta vieja solo con
la nueva ya propuesta; aceptar por fila comprueba si cambió esa fila, no la propuesta entera, y «Deshacer lo que
hizo» deshace todas las aceptadas de esa ejecución; el tope del día se cuenta antes de llamar y por automatización,
no por pieza (hoy cada unidad del puerto es su propia ejecución en segundo plano, y por eso se perdían el correo,
el presupuesto y el plegado: `t130-s2a-for-s2b.md`); las 16 piezas de E1 no están en ningún documento guardado
(las cuatro de Boni siguen en el motor de antes hasta S2b), así que se rehacen sin migrar nada; el dibujo no
depende de la configuración (diez pasos, marque las colecciones que marque: «Rellenadora» y «Crear en la elegida»
trabajan por fila sobre la elegida), así que no hay un segundo generador que seguir; la unión de etiquetas del
motor (`boniUnit`) y la fila entera de fuera (`boniTriggerRow`) no se tocan: lo que se cambia es qué recibe cada
lector (AU-255); la diferencial compara integridad y sensibilidad exactas, y de las fuentes de fuera, que no se
pierda ninguna; y ninguna prueba lee correo ni datos de verdad.

### 5.18 El turno, entero en el motor nuevo

La F16 pasó al motor nuevo los turnos de la conversación por partes (AU-143, de C1c a C1i y la tarea 183), y dejó
en el de antes los planes que el motor nuevo no hacía igual, cada uno con su motivo de una lista cerrada
(`TURN_BEFORE`). Mientras quede uno, el motor de antes no se puede quitar (AU-152). Este apartado es el diseño de
lo que falta (tarea 184): qué corre hoy en el motor de antes, con su prueba; qué se mueve, sobre qué pieza que ya
existe, y qué no se hace; qué compara la prueba diferencial en cada clase de turno y cuándo basta; y en qué orden
se construye. Manda sobre el «Falta» de AU-143 y añade condiciones a AU-152 y a AU-230. No toca la decisión 19 (la
conversación no es una automatización), la 21 (el motor de antes sale el último, cuando el dueño lo diga), las cinco
elecciones del 2026-12-02 de AU-143 ni el suelo (AU-230, §6). No construye nada, y AU-152 no empieza con él.

El criterio de hecho: cualquier turno del asistente corre en el motor nuevo y el dueño ve lo mismo que hoy (las
mismas escrituras, propuestas, tarjetas y respuestas), con la prueba diferencial comparando los dos motores.

**Lo que corre hoy en el motor de antes (los hechos, con `main` en el 2026-12-04).** Un turno llega a `Agent.turn`
(`packages/agent/src/agent.ts`). Si lo escribe el planificador y hay puerto del motor nuevo, `turnRoute`
(`packages/agent/src/turnEngine.ts`) decide: el motor nuevo, o el de antes con su motivo. La prueba de cada motivo
es «AU-230 · a plan the new engine does not do as the old one did keeps the old engine, and says why from a closed
list» (`apps/server/src/automations/turn.test.ts`). Lo que ve el dueño en todos estos turnos es lo de siempre,
porque los corre el motor de siempre: la única señal es una línea del registro del servidor («turn … on before
(motivo)», `onTurnEngine` en `apps/server/src/agent.ts`). El motivo no se guarda en ningún otro sitio; el plan de
cada turno sí (`runs.plan`).

| Qué sigue en el de antes | Motivo | Un ejemplo | Regla |
|---|---|---|---|
| Un lector o una pregunta que recibe filas de una colección o lo que dio una acción, y una respuesta en lista, tabla o gráfica | `reader` | «Resume mis notas de esta semana»; «Enséñame los gastos de marzo en una tabla» | AU-257 |
| Un paso con `when` después de una acción que lee filas, cuando su condición cita una fila por su sitio (`$q[1].importe`, `$q[0]` entera) o un campo que el planificador no ve; y un campo del valor de un paso con `when`, citado fuera de una condición (`$s.text`: si ese paso no corrió, el de antes para el turno con `bad-ref` y el nuevo leería nulo), o la lista que dio, recorrida; y un «Sí o no» como condición entera (`when: $a`), que el nuevo etiqueta como de la automatización (AU-125) | `condition` | «Si el segundo pedido pasa de 20, apunta uno nuevo»; «Si el primero es urgente, resúmelo y apunta el resumen» | AU-258 |
| `zip`; un `each` sobre otra lista que las filas de la consulta de justo antes; una pregunta o un lector por elemento; una lista que puede pasar de 50 elementos o de los pasos del turno | `flow` | «Busca "taller" y marca como hecha cada nota que salga» | AU-259 |
| Una acción de Boni que no es de una colección y cambia algo, confirma siempre, da a ver un archivo o corre en un servicio del servidor; y una cuenta o una suma de la colección (`entities.aggregate`): el nuevo la decide como una consulta y le da a la cuenta la etiqueta de todas las filas, el de antes como ella misma y, sin filtro, con la del código (lo encontró T3) | `tool` | «Recuerda que prefiero las citas por la tarde» (`memory.save`); «Añade una gráfica a la página Gastos»; «Si tengo más de diez pedidos, apunta "revisar pedidos"» | AU-260 |
| Una pregunta por una propiedad (`field`), por un archivo (`file`), con opciones calculadas o repetidas, y el ensayo (`rehearsal`) | `op` | «¿En qué categoría lo pongo?», con las categorías de la colección; el ensayo antes de un plan que escribe varias cosas | AU-261 |
| Un `classify` que puede preguntar o que elige entre colecciones; `fill`, `read_message` y `review_reading` | `op` | «Clasifica esta nota; si dudas, pregúntame» | AU-262 |
| Una pregunta de un turno con origen de segundo plano | `op` | Ninguno: ningún sitio del servidor inicia un turno así (los tres que llaman a `Agent.turn` ponen `origin.kind: "turn"`) | No se hace |
| Un plan que el traductor no dice entero: lo que el dueño tiene en pantalla (`$screen`) u otro valor atado, `reply` de `run`, una gráfica o una lista agrupadas, una consulta con `equals`, una función sin forma en una expresión, un id escrito cuya fila ya no está | `translation` | «Abre lo que estoy viendo y resúmelo» | AU-263, AU-264 |
| Un plan traducido que el motor nuevo rechaza antes de empezar (`CannotRun` en `runOnNew`) | `invalid` | Ninguno conocido: la prueba no tiene un plan que caiga aquí | AU-264 |

Y lo que nunca pasa por `turnRoute`:

| Qué | Por dónde entra | Qué ve el dueño | Qué se hace |
|---|---|---|---|
| El botón de una página con «Hace: Acción» (crear, modificar o eliminar una fila con lo que tienen sus controles) | `pressButton` → `actionTurn` (`apps/server/src/buttons.ts`) → `Agent.turn({ button })`, que va derecho a `advance` | La fila creada o cambiada, o su tarjeta de confirmar, como siempre | AU-263. La nota de la tarea no lo traía |
| El chat de una página cuyo flujo no está convertido | `POST /api/agent/turn` → `chatTurnOf` → `Agent.turn({ chat })`; `turn` deja fuera del motor nuevo todo turno con `chat` | Su chat de página de antes, igual | No se hace: uno convertido ya corre como automatización (AU-137) |
| Un flujo del formato de antes iniciado a mano: «Ejecutar», un botón «Hace: Flujo», `flows.run` | `Agent.turn({ flow })`, derecho a `advance`; uno que no se pudo convertir está apagado (`flow-unconvertible`, tarea 187) | El flujo de antes, igual | No se hace |
| El segundo plano del formato de antes: los programados (`flowScheduler.ts`), «Probar» de uno de antes (`dryRun`) y las piezas de Boni vueltas atrás (`Agent.background` en `mail.ts` y `models.ts`, tras `onNewEngine`) | `Agent.background`, `Agent.dryRun` | Lo de antes, igual | No son turnos: AU-221, AU-228 y AU-152 |
| Todo turno, con `BONI_TURN_ENGINE=before` | `turnEngineOn` | Nada distinto | La vuelta atrás; se va con AU-152 |
| Un turno sin puerto del motor nuevo (`AgentOptions` sin `turnEngine`) | `turn` | Solo en pruebas del paquete `agent` | Se va con AU-152 |

**Lo que existe y aquí se extiende (T-05).** Nada de lo que falta pide una pieza nueva de cara al dueño:

- El puerto de las colecciones del turno (`turnCollections`, `apps/server/src/automations/turn.ts`) ya es solo
  del turno: lee con la auditoría del turno. De él sale la forma de la fila (AU-257).
- La fila propia de una condición (`ownRow`, tarea 183) ya calcula una condición con la etiqueta de lo que cita y
  nada más. Desde T3 esa etiqueta se queda en su rama (AU-258).
- Las filas de una consulta ya llegan a un paso una a una, cada una con su etiqueta, y la lista entera decide que
  el paso corra (`walks`, `TurnOnNew.walked`). Vale para cualquier lista (AU-259).
- El agente ya corre dentro del turno las acciones que solo leen y los lectores (`BoniPort.run` con `execCall` y
  `execRead`), y una escritura que la política propone o confirma ya es una propuesta del turno o espera en su
  paso con la tarjeta de antes (`RunDeps.confirms`, `StepRecord.confirm`, C1g). Vale para toda acción (AU-260).
- «Preguntar» ya tiene «Un archivo» y opciones que da una expresión (AU-222, `ASK_PARAMS`), y el turno ya pinta su
  tarjeta desde la pregunta en la que espera el motor (C1f). La duda de un lector ya es un «Preguntar» en el
  correo (AU-252).
- Lo que el dueño citó ya es un campo de la fila del disparador con la etiqueta de sus palabras (C1c). Vale para
  lo que trae un botón y lo que hay en pantalla (AU-263).
- «Probar» ya corre un documento sin escribir (`tryOnly`, A-19): es el ensayo (AU-261).
- `cli.ts diagnose` (`apps/server/src/diagnose.ts`) ya da cuentas de una cuenta sin sus textos: ahí va la medida
  (AU-256).

**Cómo se hace fuera (ideas, nada copiado).** Cambiar el motor de un sistema vivo se hace con tres ideas que aquí
ya están en marcha, y este apartado las nombra para decir qué les falta. *La higuera estranguladora* (transformar,
convivir, eliminar): lo nuevo se queda con una parte cada vez detrás de una sola entrada que reparte, y lo viejo
se quita cuando no recibe nada; aquí la entrada es `turnRoute` y cada motivo es una parte. *La ejecución en
paralelo con comparación* (la de la biblioteca Scientist de GitHub y la de Diffy): el camino de siempre y el
candidato hacen lo mismo y un comparador propio dice en qué difieren, con las diferencias sabidas apuntadas una a
una; aquí es la prueba diferencial de AU-230. *Expandir y contraer*: lo nuevo convive con lo viejo y lo viejo se
quita solo después de comprobar (decisión 21). Sus tropiezos, y lo que se hace con cada uno:

- *El candidato no puede tener efectos de verdad.* En producción la comparación en paralelo vale para leer, no
  para escribir. Por eso aquí no se compara con los datos del dueño: los dos motores corren en la prueba sobre dos
  almacenes sembrados igual, y en su servidor solo corre uno.
- *Lo que no es igual por naturaleza (ids, horas, lo que contesta un modelo) llena de ruido la comparación.* Se
  compara lo que leen las reglas (integridad, efecto, origen, decisión y regla) y lo que queda (filas, propuestas,
  auditoría), nunca un id ni una hora, y los lectores contestan con un guion.
- *Las diferencias toleradas crecen sin que nadie las mire.* La lista de las que hay es cerrada y cada una dice
  por qué; todas son «menos fiable, nunca más» (AU-265).
- *Un caso de prueba no es el uso real.* Con datos sembrados no se sabe cuántos turnos de verdad caen en cada
  motivo: hace falta una medida sobre los planes guardados, sin textos (AU-256).
- *Al quitar lo viejo se va también la mitad de la comparación.* Antes de quitarlo, lo que el motor de antes
  contestó a cada plan de la prueba se guarda como resultado fijo (una prueba de caracterización), y la prueba
  sigue comparando contra él (AU-265).

Para la etiqueta de una condición, la idea es la del flujo implícito de información: lo que decide que una rama
corra etiqueta lo que la rama hace y lo que deja escrito, también el hueco que deja si no corre, y deja de contar
donde las ramas se vuelven a juntar si a ese punto se llega igual por las dos. Su tropiezo es una rama que puede
no llegar al punto de reunión (se para, o no da filas): entonces llegar ya depende de la condición. Fuentes: la
biblioteca Scientist (github.com/github/scientist), Diffy (github.com/opendiffy/diffy), «Monolith to
Microservices» de S. Newman (ejecución en paralelo, higuera estranguladora, rama por abstracción), las notas de
M. Fowler «StranglerFigApplication» y «ParallelChange», W. McKeeman, «Differential Testing for Software» (1998),
M. Feathers sobre pruebas de caracterización, y D. y P. Denning, «Certification of Programs for Secure Information
Flow» (1977).

**Las reglas.**

- **AU-256** (F16, hecho) · Cuántos turnos de verdad caen en cada motivo se sabe sin leer ninguno. `cli.ts
  diagnose` gana una cuenta: pasa otra vez `turnRoute` por el plan guardado de cada turno de los últimos 90 días
  (`runs.plan`) con el registro de acciones de hoy, y dice cuántos irían al motor nuevo y cuántos al de antes por
  cada motivo, y dentro de `op`, `tool` y `translation`, por cada cosa (el control de la pregunta, el lector, el
  nombre de la acción, lo que el traductor no dijo: los códigos de `untranslated`). Solo cuentas y códigos del
  código de Boni: ningún texto, ningún nombre de colección ni de campo (D-14, y lo que ya cumple `diagnose`). Lee
  los planes de uno en uno, sin cargarlos todos, y se mide con un año de turnos (A-15). Con esa cuenta se decide
  qué formas raras se mueven (la pregunta B) y se sabe cuándo ya no queda nada (AU-266). Desde AU-267 dice aparte
  cuántos de los del motor nuevo van paso a paso, y por qué motivo (`bySteps`). La misma cuenta se ve en
  Ajustes → Servidor y la da `server_measures` (A-56).
- **AU-257** (F16, hecho) · La fila de un turno es la nota como la veía el planificador. En el documento de un
  turno, lo que da una lectura de una colección es, por fila, lo que daba el motor de antes (`entityVal`,
  `packages/agent/src/tools.ts`): su id, su tipo, cada campo visible por el nombre que ve el planificador
  (`fieldName`), una selección por el nombre de su opción y no por su id, y su texto; con la etiqueta de la nota,
  la de cada campo y de qué nota es (`Row.origin`). Lo da el puerto del turno (`turnCollections`), así que una
  automatización guardada no cambia: sus filas siguen como dice AU-52. Lo que el turno escribe pasa por el mismo
  puerto y acepta esa forma, como la aceptaban las acciones de antes. Cuando esas filas llegan a un lector, a una
  pregunta o a una respuesta, el agente recibe con ellas qué campos de qué notas son (lo que `fieldsOf` ya calcula
  para la caja), y la auditoría dice las mismas notas y campos que antes (`Seen`). Con ello: un lector o una
  pregunta sobre filas lee el mismo texto; una respuesta en lista, tabla o gráfica pinta lo mismo, con nombres y
  no ids; `$item` entero, su id y su tipo se dicen; y una condición cita cualquier campo, no solo los de
  `plainFieldIn`. Se va el motivo `reader`. Ejemplo: «Resume mis notas de esta semana» manda al lector el mismo
  texto en los dos motores, y «Lo que leyó» nombra las mismas notas. Hecho (tarea 184, T2): el puerto del turno
  envuelve el de las colecciones (`plannerCollections`, `packages/agent/src/turnRows.ts`); la fila lleva la
  etiqueta de la nota (su id y su tipo) y cada campo la suya donde es otra, así que `$q[0].estado` es una cita de
  `.first()` y lleva la etiqueta de ese campo, no la de todas las filas ni la del modelo. Las filas de una lectura
  se leen de una vez (`ReadStore.getMany`), para que cueste como antes (AU-227).
- **AU-258** (F16, hecho) · La etiqueta de una condición se queda en su rama. Un paso con `when` hace lo que
  hacía en el motor de antes (`runSteps`): lo que su condición cita decide que el paso corra (su `control`), va en
  cada argumento de lo que hace y en el valor que da, también en el vacío que deja cuando no corre; y no llega a
  ningún otro paso, salvo al que cite ese valor. En el documento de un turno la condición se calcula en una fila
  propia (`ownRow`, ya sin el límite de qué puede citar, por AU-257), el paso cuelga del «sí» de su «Si», y lo que
  sigue en el plan no cuelga de esa rama: un paso que solo escribe el traductor del turno («fin de rama») espera a
  que la rama acabe y deja pasar las filas que había antes de ella, con el camino que traían. El motor lo
  comprueba, no se fía del traductor: ese paso solo vale si sus filas no pasan por la rama y si a él se llega
  igual por las dos salidas del «Si»; un documento guardado no puede llevarlo (`validate` lo rechaza), y una
  automatización del dueño sigue con AU-164 tal cual. Para que nada salga más fiable: citar una fila de un paso
  trae a ese valor la etiqueta del camino de esa fila cuando el camino de quien cita no la trae ya (solo añade,
  nunca quita). Una rama que se para acaba el turno, como antes. Vale igual para una pregunta, un lector o un paso
  que recorre una lista con `when`. Se va el motivo `condition`. Ejemplo: «Si hay algún pedido urgente, apunta
  "llamar al taller"; y apunta "comprar pan"», con «urgente» en una nota que llegó de un correo: la primera fila
  se propone (P4) y la segunda se escribe sola, en los dos motores. Es la pregunta A: no se construye sin ella.
  En parte (tarea 184, T3, con la pregunta A decidida): el paso «Fin de rama» (`branchEnd`,
  `packages/automations/src/catalogue.ts`) solo vale en la ejecución de un turno (`RunDeps.turn` →
  `ValidationContext.turn`; guardado es `step.unknownType`, y el motor solo lo lee en un turno), y `validate`, que la
  ejecución llama, comprueba su forma (`param.value` si no). El traductor lo escribe solo para un turno que corre
  como está (`ConvertInput.rows: "planner"`); «Guardar como automatización» sigue sin él. El motor lleva la cita
  (`Run.taken`, `Run.untaken`): un paso de la rama citado desde fuera trae el camino de su fila; uno que no corrió,
  una fila vacía con la etiqueta del «Si». La respuesta a una pregunta de la rama es suya, como en el de antes: una
  rama que espera no etiqueta lo que sigue. La prueba diferencial compara iguales el ejemplo, una respuesta, una
  pregunta y un lector en la rama, la rama que no corre y la escritura de después. Falta, y sigue en el motor de
  antes: con `condition`, una condición que cita una fila por su sitio o un campo que el planificador no ve; un
  campo del valor de un paso con `when`, o la lista que dio, citados fuera de una condición, porque el de antes para
  el turno cuando ese paso no corrió; y un «Sí o no» como condición entera (`when: $a`), porque el motor nuevo da a
  su respuesta la etiqueta de la automatización (AU-125) y el de antes la de su mano (`$a == true` sale igual en
  los dos); con `flow`, una lista recorrida bajo una condición (AU-259); y con `tool`, `entities.aggregate`, que el
  nuevo decide como una consulta (ver AU-260). Falta también una prueba de una rama que se para: un paso de la rama
  que falla al correr no se encontró, pues los que se probaron o el de antes los termina bien o no pasan de
  `turnRoute`. Hecho lo que faltaba (tarea 184, 2026-12-24): todas esas formas corren paso a paso (AU-267), donde la
  condición la calcula el agente con la etiqueta de lo que cita y ninguna más; y está la prueba de la rama que se para
  (`turnSteps.test.ts`: un paso de la rama que lee una fila que no está para el turno, y lo escrito antes se deshace).
- **AU-259** (F16, hecho) · Una lista en un turno son filas, cada una con su etiqueta. Un paso con `each`
  recibe los elementos como filas, uno a uno, sea cual sea la lista: las filas de una consulta, esté donde esté en
  el plan; lo que dio una acción de Boni (los resultados de una búsqueda llegan como filas, cada una con la
  etiqueta de su nota); y una lista con una sola etiqueta (lo que contestó un lector, un campo de varias
  opciones), por «Separar una lista», donde los dos motores ya dan lo mismo. La lista entera sigue decidiendo que
  cada elemento corra (`walked`). Una pregunta o un lector por elemento espera y sigue por elemento, como ya hace
  una confirmación (`StepRecord.confirm.unit`). Los topes paran el turno con el código de antes, dicho por el
  agente: más de 50 elementos (`too-many-items`), lo que no es una lista (`each-not-a-list`) y los pasos del
  turno. `zip` recorre dos listas a la par por «Combinar» por posición, cada elemento con su etiqueta, y con
  largos distintos el turno se para con `zip-length`; si la pregunta B deja `zip` sin mover, `checkPlan` lo
  rechaza en un turno y esta parte se descarta. Se va el motivo `flow`. Ejemplo: «Busca "taller" y marca como
  hecha cada nota que salga» modifica las mismas filas, y propone la que vino de fuera, en los dos motores.
  Hecho de otra forma (tarea 184, 2026-12-24, AU-267): la lista no viaja por el motor. El motor recibe una fila por
  elemento, que solo dice cuál es, y corre el paso una vez por cada una; el elemento, con su etiqueta, lo pone el
  agente. Sirve para cualquier lista, también a la par (`zip`), sin «Separar una lista» ni «Combinar».
- **AU-260** (F16, hecho) · Toda acción de la lista corre en un turno. Una acción de Boni que no es de una
  colección es una «Acción de Boni» que corre el agente dentro del turno con el código de siempre (`execCall`),
  cambie lo que cambie: `decide` la recibe con el origen, los contadores y los topes del turno, y lo que contesta
  se trata como ya se trata una escritura de una colección: permitida, corre, con su auditoría y su «Deshacer»;
  propuesta, es una propuesta del turno y su paso no da nada; confirmada (P5, `alwaysConfirm`, P11), espera en su
  paso con la tarjeta de antes y su «Sí» sigue la ejecución; negada, para el turno con el código de antes. Las que
  dan a ver un archivo (`sees`, `files.read`) siguen las reglas de antes (solo en su turno, sobre un archivo que
  dio la pantalla, P23), y las de un servicio del servidor (`service`) reciben el suyo para esa ejecución. `turnTool`
  desaparece. Se va el motivo `tool`. Ejemplo: «Recuerda que prefiero las citas por la tarde» guarda lo mismo, con
  la misma regla, en los dos motores. En parte (tarea 184, T5): la «Acción de Boni» que `execCall` deja esperando su
  tarjeta contesta `waits` (`BoniAnswer`), su paso guarda la espera sin pregunta propia (`StepRecord.confirm`) y el
  «Sí» de esa tarjeta sigue la ejecución; una acción propuesta da un paso sin filas, y una denegada para el turno
  con el código de antes (las dos con su prueba). En un turno, `notify` es esa acción, no «Avisar». Una acción que
  la lista no tiene ya no va al motor de antes: es un plan inválido (`invalid`). Falta: las acciones cuyos valores
  deben decir de dónde vienen siguen en el motor de antes con el motivo `tool`, porque las filas del turno aún no
  lo llevan: las de la pantalla (`effect: "screen"`: lo que señala, una ejecución que encontró una acción) y
  `files.read` (`sees`, P23). Y `entities.aggregate`, desde T3: el motor nuevo la decide como `entities.query` y
  le da a la cuenta la etiqueta de todas las filas; el de antes, como ella misma y, sin filtro, con la del código.
  Hecho lo que faltaba (tarea 184, 2026-12-24): un plan con una de ellas corre paso a paso (AU-267), y el agente la
  corre con los valores del turno, que sí dicen de dónde vienen (un archivo leído de verdad, en
  `fileActions.test.ts`). Una acción que la lista no tiene ya no es `invalid` al empezar: `checkPlan` la rechaza
  antes, y si llegara, la política la niega en su paso (P0), como en el motor de antes.
- **AU-261** (F16, hecho) · Las preguntas que faltan son «Preguntar». Por una propiedad (`field`): las
  opciones son las de la propiedad, leídas por el puerto del turno (`Collections.shape`) con su etiqueta, y «Otra…»
  y «Nueva…» siguen como en la tarjeta de antes. Con opciones calculadas: cada opción llega como una fila con su
  etiqueta, no como una lista hecha en la caja (que daría a todas la peor), y la respuesta lleva la de la opción
  elegida. Con dos opciones iguales: la tarjeta de antes. Por un archivo: «Un archivo» de AU-222. El ensayo
  (`rehearsal`): el agente corre en seco lo que queda del documento (como «Probar», sin escribir, A-19), pinta la
  tarjeta de antes con lo que haría, y «Guardar» sigue la ejecución de verdad, donde cada lector que ya corrió en
  el ensayo da lo que dio (una llamada, y se hace lo que el dueño vio). Se van de `op` las preguntas. Ejemplo:
  «Pasa a hecho las tareas de la semana pasada» enseña en el ensayo las mismas filas en los dos motores, y
  «Guardar» las cambia. En parte y de otra forma (tarea 184, 2026-12-24, AU-267): por una propiedad, con opciones
  calculadas o repetidas y por un archivo las hace el agente con su tarjeta de siempre, y el motor espera en ese
  paso; no se escribe un «Preguntar». Hecho el ensayo (tarea 184, 2026-12-24): un plan
  con uno corre paso a paso, y lo que va detrás del ensayo es otro documento de `turnBySteps`, que corre en seco en el
  motor nuevo dentro de ese paso (`dryOnNew`). Lo que hace en seco cada paso, la tarjeta y lo que pasa al contestarla
  son del agente, los de antes. Un lector que lee lo mismo no se llama dos veces: ni tras «Guardar», como antes, ni al
  comprobar la tarjeta antes de guardar (regla 3a), donde el motor de antes lo volvía a llamar y una respuesta
  distinta del modelo devolvía la tarjeta como cambiada; ahora vale para los dos. Si su guía de lectura cambió
  entretanto, se lee otra vez. Lo que dio en el ensayo lleva además, tras «Guardar», las etiquetas que tendría leído
  entonces (su condición, su lista y lo que lee): si algo de fuera lo decide o le llega ahora, lo que se escriba con
  ello se propone (P4, P15), aunque la tarjeta dijera que se haría. Un lector que el ensayo se saltó no dio nada: si su condición cita una fila que
  el plan crea, tras «Guardar» corre, y lo que se escriba con él no estaba en la tarjeta y lo decide la política como
  cualquier escritura. Un lector de una lista que tras «Guardar» tiene otras filas (el plan creó, cambió o borró una)
  no se para: cada fila que ya estaba conserva lo que dio, con la etiqueta de lo que se leyó entonces aunque ahora diga
  otra cosa (P4), y solo se leen las nuevas o las que tenían una opción que ya no está (tarea 251; antes el turno se paraba con `zip-length`). Una lista que se
  quedó vacía no lee nada y el turno sigue; los 50 textos de una llamada cuentan los que faltan por leer, y una lista que se
  recorre fila por fila sigue parándose si pasa de 50 (`too-many-items`), como sin ensayo. La tarjeta se comprueba para una respuesta cada vez: otra que llega entretanto espera y se
  contesta con la tarjeta como quedó; mientras se comprueba, el turno se puede parar y no se puede corregir (tarea 250). Cuando falla: un paso que falla en seco para el turno en el ensayo, con su código, antes
  de enseñar nada; si los datos cambian entre el ensayo y «Guardar», la tarjeta vuelve como es ahora, y si con ellos
  ya no puede correr en seco (la fila se borró), «Guardar» para el turno con su código y sin hacer nada, y «Descartar»
  lo descarta (tarea 250; antes daba error y el turno se quedaba esperando); si lo que falla al comprobar es un modelo,
  da error y la tarjeta sigue, para intentarlo otra vez; un ensayo sin nada que guardar no enseña tarjeta; la tarjeta enseña hasta 200 cosas; y el trabajo en seco
  cuenta en los 10 minutos del turno (AU-267), que antes un ensayo no tenía. Móvil: la tarjeta es la de antes. La prueba: `turnSteps.test.ts` («AU-261 · …»), con el motor de antes
  fuera de alcance.
- **AU-262** (F16, hecho) · Los lectores que faltan. Un `classify` que puede preguntar es el lector y, si
  duda, un «Preguntar» con sus opciones, la forma de AU-252; lo que decide que pregunte es la duda del lector, que
  lleva su etiqueta (AU-258). Un `classify` que elige entre colecciones recibe sus nombres del puerto del turno.
  `fill`, `read_message` y `review_reading` no son de un turno: sus parámetros solo los ata el código, y quien los
  usaba eran los flujos de Boni del formato de antes, que hoy son piezas (AU-221, §5.17). No se mueven: `checkPlan`
  los rechaza en un turno cuando se quite el motor de antes, si la medida (AU-256) da cero. Se va lo que queda de
  `op`. En parte (tarea 184, 2026-12-24): el `classify` que duda corre paso a paso (AU-267), y pregunta con su
  tarjeta de siempre; uno que elige entre colecciones es el mismo lector, con los nombres que escribe el plan como
  opciones. Hecho lo que faltaba el
  mismo día, con la medida a cero de los tres: el plan de un turno que lleve uno no pasa (`reader-not-in-a-turn`,
  `CODE_READERS`), y al planificador no se le ofrecen; un flujo guardado y el segundo plano siguen con ellos hasta
  AU-152. La prueba: `turn.test.ts` («AU-262 · …»).
- **AU-263** (F16, hecho) · Lo que un turno trae atado es un campo de su disparador. El botón de una página
  con «Hace: Acción» pasa por `turnRoute` como cualquier turno: su fila (`$record`) y sus valores (`$values`) son
  campos de la fila del disparador con la etiqueta de quien escribió la página (`passLabel`), y lo que su plan
  dice lleva esa misma etiqueta y no la del modelo (`lit`). Lo mismo lo que el dueño tiene en pantalla (`$screen`),
  con la etiqueta que le pone el agente hoy. Ejemplo: el botón «Hecha» de una página, con la tarea elegida en un
  control, cambia la misma fila con la misma regla en los dos motores, y uno que elimina enseña la misma tarjeta.
  En parte (tarea 184, T5): el botón pasa por `turnRoute`, con lo que ata escrito en su plan como literales que
  llevan la etiqueta de la página (`turnBound`), no como campos del disparador; un valor con otra etiqueta, derivado
  o citado por partes (`$values.title`) se queda en el motor de antes. Falta: lo que hay en pantalla (`$screen`).
  Hecho lo que faltaba (tarea 184, 2026-12-24): esos botones y un plan que cita `$screen` corren paso a paso (AU-267),
  con lo atado tal como llegó.
- **AU-264** (F16, hecho) · Un plan que el motor nuevo no corre no pasa `checkPlan`. Para un turno, el
  traductor dice todo lo que `checkPlan` acepta: no le queda ninguna fila sin forma en la tabla de AU-223 (`reply`
  de `run`, que pinta el agente como las demás respuestas; las gráficas y listas agrupadas; `equals`; cada
  función de las expresiones), y lo que de verdad no tiene forma lo rechaza `checkPlan` con su problema, antes de
  que nada corra, como cualquier plan mal escrito. Una prueba recorre el lenguaje de planes (cada operación, cada
  forma, cada función, cada control, cada componente) y exige una de dos cosas: `turnRoute` contesta el motor
  nuevo, o `checkPlan` lo rechaza. Con ello `TURN_BEFORE` se queda vacía: no hay motivo `translation` ni
  `invalid`. Un plan que el motor nuevo rechace al empezar pese a todo para el turno con `engine-invalid` y queda
  en el registro; no hay otro motor al que ir. En parte (tarea 184, T5): la prueba que recorre el lenguaje está, y
  exige el motor nuevo o el rechazo de `checkPlan` salvo una lista cerrada, cada forma con la regla que la mueve.
  Falta: esa lista (la pregunta por una propiedad, por un archivo y el ensayo, AU-261; `read_message` y
  `review_reading`, AU-262; `files.read` y `entities.aggregate`, AU-260; una lista o una gráfica sin título; una modificación cuyos valores no son un objeto,
  que `checkPlan` debe rechazar); lo que la prueba aún no recorre y el traductor no dice: una lista agrupada
  (`group`), la línea o la unidad de una gráfica, un `equals` de una búsqueda que no es un valor, un botón con otro
  valor que los suyos y un id escrito cuya fila ya no está; y con todo ello `TURN_BEFORE` vacía. Desde AU-267 (tarea
  184, 2026-12-24) todo eso corre en el motor nuevo paso a paso, también un plan traducido que el motor rechaza al
  empezar, y la prueba exige el motor nuevo para todo el lenguaje menos el ensayo. Hecho lo que faltaba el mismo
  día: `TURN_BEFORE` ya no existe. Un plan que el motor rechaza también paso a paso para el turno con
  `engine-invalid`, con nada hecho; la ejecución lo guarda y el registro del servidor lo dice («on new (refused)»). El
  plan más grande que se admite entra. Una pregunta con origen de segundo plano,
  que no inicia nadie, se rechaza (`ask-only-in-a-turn`).
- **AU-265** (F16, hecho) · La diferencial, por clase de turno, y cómo sobrevive al motor de antes. La prueba
  de AU-230 compara lo de la tabla de abajo, y tiene al menos un plan por cada fila de las dos tablas de hechos de
  este apartado que se mueve, con datos como los del dueño (ids generados, opciones, una nota de fuera en cada
  sitio donde una etiqueta puede cambiar la decisión) y uno con su volumen (miles de filas, A-15). Las diferencias
  toleradas son una lista cerrada, cada una con su porqué, y todas dicen «menos fiable, nunca más»: el valor de
  una propuesta (`sameLeft`), el control que viene de una condición que no es de fuera (`controlFromCondition`) y
  el id de una modificación o un borrado (`idFromPlan`, la pregunta C). Este apartado no añade ninguna, y una
  nueva es una decisión del dueño. Antes de AU-152, lo que el motor de antes contestó a cada plan de la prueba (cada
  llamada a `decide` reducida a lo que leen sus reglas, y lo que dejó el turno) se guarda en el repositorio como
  resultado fijo, con datos inventados; desde entonces la prueba compara el motor nuevo con ese resultado, y uno
  fijo solo se cambia a mano, con su diferencia a la vista en el PR.

  | Clase de turno | Qué se compara, además de cada llamada a `decide` y lo que deja el turno |
  |---|---|
  | Lee filas y las da a un lector, una pregunta o una respuesta (AU-257) | El texto que recibe el lector, palabra por palabra; la tarjeta de la pregunta; lo que pinta la respuesta; las notas y los campos de la auditoría |
  | Con condiciones (AU-258) | El control de cada acto, sin tolerancia nueva; una escritura después de una condición sobre algo de fuera, que no se propone; la que está dentro, que sí; un paso que cita el valor de la rama, que sí |
  | Recorre listas (AU-259) | La etiqueta de cada elemento; la tarjeta de cada elemento que pregunta o confirma; los tres códigos de parada |
  | Acciones de Boni (AU-260) | Una acción por cada efecto y cada marca (`alwaysConfirm`, `sees`, `service`): la decisión, la regla, la tarjeta, la auditoría y «Deshacer» |
  | Preguntas y lectores que faltan (AU-261, AU-262) | La tarjeta con sus opciones y sus etiquetas; la etiqueta de la respuesta; el ensayo, fila por fila, y que un lector del ensayo no se llama dos veces |
  | El botón de una página y lo atado (AU-263) | La etiqueta de lo que pasa el botón, con la página escrita por el dueño y con la página escrita por una ejecución |

  Hecho (tarea 184, 2026-12-24). Los resultados fijos son `turn.fixed.json` (los planes de `turn.test.ts`, casi todos
  del documento del traductor) y `turnSteps.fixed.json` (los que van paso a paso), junto a sus pruebas, con todo lo que
  deja cada turno, su «Deshacer» también, y no solo lo reducido. Cada prueba exige que el motor de antes, mientras
  exista, deje eso mismo, y compara con ello el nuevo: entero paso a paso; con la lista de diferencias en los del
  traductor. `BONI_TURN_FIXED=write` los escribe, a propósito y con su diferencia en el PR. El de su volumen es un
  ensayo entre 2.000 filas. No están en los ficheros las pruebas de lo que pasa alrededor de un plan (una tarjeta
  caducada, otro dispositivo, los bytes de un turno), que dicen lo que esperan sin comparar motores o se comparan en
  vivo, ni una acción que necesita el correo, las páginas o las automatizaciones del servidor: el agente la llama por
  el mismo camino que las demás. La lista cerrada (`TOLERATED`, `turn.test.ts`), donde cada una tiene que darse en
  algún plan: `controlFromCondition` ya no está (T3 la quitó); siguen un valor que se enseña, en una propuesta o en
  una respuesta, y el id de una escritura; y se nombran dos que las pruebas ya admitían sin decirlo aquí: la fila que
  el plan nombra por su id se lee antes de escribirla (una lectura más, decidida y auditada), y una propuesta se apunta
  en la auditoría al acabar el turno (el diario guarda su orden).
  Al comparar las respuestas enteras salió una diferencia que las pruebas escondían: un texto con valores (`{a}`)
  llegaba a la app ya montado por el traductor, así que un día se leía en su forma ISO, la respuesta entera de un
  lector como `[object Object]`, y lo de fuera sin su marca. Ese texto va ahora paso a paso (`reply:text.values`), y
  llega con cada valor aparte, como antes.
- **AU-266** (F16, hecho) · Qué tiene que ser verdad antes de AU-152. Además de lo que AU-152 ya pide (ningún
  flujo que modifique o elimine por un id que el traductor no sigue, y la palabra del dueño de que las convertidas
  valen): (1) `TURN_BEFORE` está vacía y `Agent.turn` no tiene camino al motor de antes para un turno del
  planificador ni para un botón (AU-264, AU-263); (2) la medida de AU-256, pasada en su servidor, da cero turnos al
  motor de antes desde el despliegue que trae lo anterior, y su registro no tiene ninguna línea «on before» en ese
  tiempo; (3) los resultados fijos de AU-265 están en `main` y la prueba pasa contra ellos; (4) lo que este
  apartado deja sin hacer está apagado o rechazado, no corriendo a medias; (5) la prueba pendiente de AU-228 corre
  (los ficheros mudados no importan el motor de antes; qué hay que sacar antes, en AU-152); y (6) `BONI_TURN_ENGINE` sigue existiendo hasta ese PR, que
  es quien lo quita: la vuelta atrás dura hasta el final. AU-152 no empieza hasta que las seis se cumplen, y lo
  decide el dueño. En parte (tarea 184, 2026-12-24): se cumplen la (1), la (3) y la (6), y la
  prueba lo guarda (`turn.test.ts`, «AU-266 · …»). Faltan la (2), con la entrega que lleva esto en su servidor: como ya
  ningún plan va al de antes, la medida da cero siempre, así que lo que hay que mirar esos días es que ningún turno
  acabe en `engine-invalid` o `turn-not-the-step`; la (4), por los flujos y el chat de página de antes; y la (5).
  Hecho (tarea 130, 2026-12-30): el dueño pidió quitarlo ya. Antes de empezar se miró en su servidor que nada suyo usaba el motor de antes (2), la (4) y la
  (5) las cumple el mismo cambio, y `BONI_TURN_ENGINE` se fue con él (6).
- **AU-267** (F16, hecho) · Un turno que el traductor no dice igual corre en el motor nuevo paso a paso. La medida
  (AU-256), leída el 2026-12-24, dice que los turnos que seguían en el motor de antes eran casi todos por lo que T3
  y T5 dejaron (una respuesta que cita la fila recién creada o sin título, una condición sobre una fila por su sitio, un
  recuento) y no por las formas de T4. En vez de enseñar cada forma al traductor, `turnRoute` hace de ese plan otro
  documento (`turnBySteps`, `packages/agent/src/turnSteps.ts`): cada paso del plan es una «Acción de Boni»; con
  `when`, antes van otra que dice si corre y un «Si»; con `each`, otra que da una fila por elemento. El motor lleva el
  orden, la rama, los elementos uno a uno y la espera en el paso que pregunta o confirma. El agente hace lo que le
  pide cada paso con el código de siempre (`execStep`: `execCall`, `execRead`, `execAsk`, `reply`), sobre los valores
  que dejaron los anteriores (`RunState.env`), así que `decide` recibe lo mismo, y las etiquetas, el diario, la
  auditoría, las tarjetas y los códigos de parada son los de antes, sin ninguna tolerancia. Lo único que cambia es el
  tope de tiempo de abajo.
  - Del plan solo viajan por el motor los ids de sus pasos: ni un valor, ni una expresión, ni una palabra citada. Una
    fila del motor no decide nada; el agente comprueba que cada petición es de un paso del plan y que los elementos
    llegan una vez y en su orden, y si no, el turno se para (`turn-not-the-step`).
  - Las colecciones las lee y escribe la acción de antes (`entities.*`), decidida como tal, y no «Colección»: es lo
    que ya hace un turno con cualquier otra acción (AU-260). «Guardar como automatización» no cambia.
  - El motivo es uno de una lista cerrada (`TURN_STEPS`: `op`, `flow`, `condition`, `tool`, `translation`,
    `invalid` y `row`), lo dice el registro del servidor («turn … on new (motivo)») y lo cuenta la medida.
  - No queda ninguna forma en el motor de antes: el ensayo corre aquí (AU-261), y una pregunta de segundo plano, que
    no inicia nadie, se rechaza.
  - La pregunta B se queda sin motivo: ninguna forma deja de planificarse, porque moverlas todas no cuesta más.
  - «Parar» corta el turno antes de su paso siguiente en los dos documentos, como en el motor de antes: el del
    traductor no lo hacía entre pasos que no llaman a un modelo.
  - Cuando falla, **Límites**: los del turno de antes, contados por el agente (50 elementos por lista, 40 pasos de
    plan, y los pasos, escrituras, tarjetas y bytes de `DEFAULT_LIMITS`); y uno nuevo, los 10 minutos de trabajo del
    motor (A-38, sin contar lo que espera al dueño), que para el turno con `engine-run.limit`: lo hecho se queda,
    con su Deshacer.
  - Cuando falla, **Errores**: un error de un paso para el turno con su código de antes, y el de una acción deshace lo
    que el turno escribió, como antes; si el motor rechaza este documento, no corrió nada y el turno se para
    (`engine-invalid`, AU-264); si el servidor se reinicia con el turno a medias, el turno se pierde, como antes; esperando una
    pregunta o una tarjeta, sigue al contestarla (tarea 276, A-62).
  - Cuando falla, **Conflicto**: una fila que cambió mientras esperaba su tarjeta no se escribe con el «Sí» de antes:
    el turno acaba y dice que no lo ha hecho (`card-stale`, tarea 276).
  - Cuando falla, **Vacío**: una lista sin elementos no corre su paso, que da una lista vacía, y el turno sigue.
  - Cuando falla, **Móvil**: no aplica; las tarjetas y las respuestas son las que ya había.
  - Una fila, o lo que dio un lector, citada por su sitio fuera de una condición (`$q[0].id`, `$s.tasks[0]`), un campo de la
    fila recorrida que el planificador no ve o algo que un lector no da corren paso a paso (motivo `row`, tarea 252). En el documento del traductor, si no se encontró nada, el valor salía
    nulo y el turno seguía: «borra el pedido Tres», sin ninguno así, contestaba que estaba hecho, y una copia dejaba una
    fila a medias. Ahora para con `bad-ref`, como antes. Si es una respuesta la que la cita, y nada queda por hacer,
    el turno acaba y dice que no ha encontrado nada (D-161, `conversacion.md` §3.9).
  La prueba, `apps/server/src/automations/turnSteps.test.ts`: cada forma en los dos motores, comparado todo entero
  (etiquetas con sus fuentes, sucesos en vivo, tarjetas, respuestas, diario, auditoría y filas).

**Lo que no se hace.** La fase se recortó: del formato de antes solo se usa la automatización del
correo, y no se gasta nada en convertir ni conservar las demás.

- Ningún flujo del formato de antes gana nada: el iniciado a mano, el del botón «Hace: Flujo», el programado, el
  chat de una página sin convertir y «Probar» de uno de antes siguen como están hasta AU-152 y se van con él. La
  diferencial no compara ninguno más.
- La pregunta de un turno de segundo plano: no la inicia nadie.
- `fill`, `read_message` y `review_reading` en un turno (AU-262).
- Traducir los fallos del motor nuevo a los códigos `fn-*` de antes (decidido el 2026-12-02); solo los códigos de
  parada que el dueño ve en una lista (AU-259) se dicen como antes.
- Que «Guardar como automatización» guarde las formas nuevas de un turno: guarda los pasos del catálogo, como
  hoy, y sus escrituras nacen en «Preguntar» (decisión 13), así que la etiqueta de una condición no cambia allí
  lo que se guarda.
- Ninguna pantalla: las tarjetas son las de antes y las pinta el agente. No cambia `apps/boni-web`.
- AU-152 y las piezas de Boni que siguen en el motor de antes (AU-221, AU-228): no son de este apartado.

**El plan de quien lo construye.** Seis PR, cada uno con sus pruebas y sin nada que el dueño vea cambiar: en cada
uno, lo que cambia es que una línea «on before (motivo)» deja de salir en el registro del servidor. Ninguno toca
`apps/boni-web`, así que ninguno sube la versión del escritorio. El tamaño es una estimación, con sus pruebas.

| PR | Lleva | Tamaño | Depende de |
|---|---|---|---|
| **T1** La medida | AU-256: la cuenta en `diagnose`, medida con un año de turnos. Quien coordina la pasa en el servidor y trae las cuentas | Pequeño (unas 300 líneas) | Nada |
| **T2** La fila del turno | AU-257: la forma de la fila en el puerto del turno, qué notas llegan a un lector, las respuestas en lista, tabla y gráfica | Grande (unas 900) | Nada |
| **T3** La condición en su rama | AU-258: el «fin de rama», su comprobación en el motor, la cita que trae el camino. Con su revisión de seguridad aparte. Hecho en parte (AU-258) | Mediano (unas 700), el más delicado | T2 y la pregunta A (decidida el 2026-12-04) |
| **T4** Listas, preguntas y lectores | AU-259, AU-261 y AU-262: todo lo que llega como filas y espera por elemento, y el ensayo. Hecho por AU-267 y AU-261 | Grande (unas 1.300) | T2, T3 y la pregunta B (decidida el 2026-12-04; espera a las cuentas de T1 en su servidor) |
| **T5** Acciones, botón y traductor | AU-260, AU-263 y AU-264: toda acción en el turno, el botón por `turnRoute`, el traductor entero y la prueba que recorre el lenguaje. Hecho, lo último por AU-267 | Grande (unas 1.000) | T2 |
| **T6** La diferencial cerrada | AU-265 y AU-266: un plan por clase y con volumen, los resultados fijos, y `TURN_BEFORE` vacía. Hecho AU-265 | Mediano (unas 500, más los resultados fijos) | T3, T4 y T5 |

T4 y T5 pueden ir a la vez (dos sesiones como mucho): T4 toca el traductor y el puerto de las preguntas, T5 el
puerto de las acciones y `buttons.ts`; los dos tocan `turnEngine.ts` y `turn.test.ts`, así que cada uno sabe del
otro. La revisión de conformidad es una, al final (T6).

Lo que quien construye debe saber, antes de empezar:

- La prueba manda: cada forma se mueve cuando la diferencial la compara igual, no antes. Si una no sale igual, se
  dice aquí con su ejemplo y se pregunta; no se añade una tolerancia.
- AU-257: el puerto del turno da y recibe la forma del planificador; no se cambia `storeCollections` ni la fila
  de una automatización guardada. El riesgo es escribir: una selección llega por su nombre y el puerto la guarda
  por su id, como hacían las acciones de antes; y un campo que el planificador no puede ver se llama `field_<id>`.
- AU-258: la etiqueta se queda en la rama por cómo está hecho el documento, y el motor comprueba esa forma; no se
  le enseña al motor a «quitar» una etiqueta. Los tres casos que hay que probar contra el motor de antes: la rama
  que no corre deja un vacío con la etiqueta de la condición (`leaf(null, control)`); un paso posterior que cita
  ese valor hereda la etiqueta; una rama que espera (una pregunta, una confirmación) no etiqueta lo que sigue a su
  respuesta. Una rama sin filas no arranca lo que sigue (AU-14): el «fin de rama» corre cuando la rama ha
  acabado, llegue algo por ella o no.
- AU-259: la etiqueta de cada elemento es la de su nota, no la de la lista; la de la lista va al control. No se
  hace una lista en la caja para separarla después (AU-169 le daría a todos la peor).
- AU-260: lo que una acción propuesta deja a los pasos que la citan es lo que dejaba antes (nada, y esos pasos no
  corren); la prueba lo fija antes de tocar nada.
- AU-261: el ensayo no escribe y no llama dos veces a un modelo; entre el ensayo y «Guardar» los datos pueden
  haber cambiado, y entonces vale lo que valía antes (la prueba lo dice con el motor de antes delante).
- Las pruebas que miden tiempo leen su reloj de `@boni/pace` (T-11), y las de carga piden la cola (T-08).

**Las preguntas para el dueño.** Cada una con cuándo pasa, qué ve y las salidas sobre un ejemplo inventado. La
primera salida es la recomendada. El 2026-12-04 se eligió la recomendada en A y en B,
y C se quedó como la decidió el coordinador.

- **A · ¿La etiqueta de una condición se queda en su rama, como en el motor de antes?** Se decide una vez, ahora;
  vale en cada turno con un «si…». Ejemplo: tiene un pedido cuya nota «urgente» llegó de un correo, y dice «Si hay
  algún pedido urgente, apunta "llamar al taller"; y apunta "comprar pan"».
  - Se queda en su rama (AU-258): «llamar al taller» llega a la Bandeja como propuesta, porque lo decidió algo de
    fuera, y «comprar pan» se apunta sola. Es lo que ve hoy. A cambio el motor nuevo gana un paso que solo existe
    en un turno, con su comprobación, y es el PR más delicado de los seis.
  - Sigue hasta el final, como en una automatización: las dos llegan a la Bandeja como propuestas, y así cualquier
    cosa que el turno escriba después de un «si…» sobre algo de fuera. Es más estricto y más barato (T3 no se
    hace), y cambia lo que ve: más propuestas donde hoy hay filas.
  - Decidida el 2026-12-04: se queda en su rama. Hecha en T3 (AU-258, en parte).
- **B · Las formas que casi nunca salen, ¿se mueven o el asistente deja de planificarlas?** Se decide una vez,
  con las cuentas de la medida (T1) delante. Hoy la candidata es `zip` (recorrer dos listas a la par). Ejemplo:
  «Apunta estas tres tareas, cada una con su día: pintar el lunes, lijar el martes y barnizar el jueves».
  - Deja de planificarla si la medida da menos de un turno de cada doscientos: el asistente escribe tres pasos,
    uno por tarea, y ve las mismas tres filas. Con más de cuarenta parejas el plan no cabe y le dice que son
    demasiadas. A cambio no se construye ni se prueba esa forma.
  - Se mueve: el asistente sigue pudiendo recorrer dos listas a la par, y ve lo mismo que hoy con cualquier
    número de parejas hasta 50.
  - Decidida el 2026-12-04: deja de planificar una forma que la medida dé en menos de un turno de
    cada doscientos. T4 espera a las cuentas de su servidor (T1, `cli.ts diagnose`), que hay después de un
    despliegue con él delante; hasta entonces no se construye nada de T4. Con las cuentas del 2026-12-24
    no hay turnos bastantes para medir uno de cada doscientos, y con AU-267 no hace falta: todas se mueven y ninguna deja de
    planificarse.
- **C · En la prueba, el id de una fila que se modifica o se borra se compara como «no más fiable» en vez de
  igual. ¿Se queda así?** Se decide una vez; no cambia nada que vea. Ejemplo: «Borra el pedido Uno». El turno
  busca el pedido y lo borra por su id. El motor de antes le daba a `decide` ese id con la etiqueta de la fila
  encontrada («propio»); el nuevo, con la de quien escribió el plan («del modelo»), porque un id no es un dato
  suyo. La tarjeta de confirmar dice lo mismo en los dos, y la decisión y la regla se comparan iguales.
  - Se queda: es la única etiqueta que la prueba no exige igual, solo que no sea de fuera ni más fiable que antes.
    Ninguna regla de hoy distingue «del modelo» de «propio», y si una lo hiciera mañana, el motor nuevo sería el
    más estricto de los dos.
  - Se iguala: el motor nuevo le da a `decide` el id con la etiqueta de la fila encontrada, y la prueba lo exige
    igual. No ve nada distinto; cuesta un cambio pequeño en T5 y deja la lista de tolerancias en dos.
  - Decidida por el coordinador (tarea 184, T5): se queda. Confirmado el 2026-12-04.

**Lo que no se pudo comprobar.** Cuántos turnos de verdad caen en cada motivo (es T1; aquí no se leen sus datos);
si el planificador llega a escribir `fill`, `read_message` o `review_reading` en un turno (lo dirá la medida); qué
plan cae hoy en `invalid`; qué deja exactamente una acción propuesta a los pasos que la citan y qué pasa con dos
opciones iguales en la tarjeta de antes (los fija la prueba al empezar T4 y T5); si `readOnce` de `mail.ts`, que
llama a `Agent.background` sin mirar si la automatización está convertida, sigue en uso (es de AU-228); y los
tamaños de la tabla, que son a ojo.

## 6. Seguridad: qué aguanta y qué cambia

El dueño no tiene por qué leer el código que acepta, y un modelo puede proponérselo. Así que la seguridad no puede
depender de revisar el JavaScript: depende de dónde corre, de qué puede tocar y de quién decide las escrituras.

- **AU-160** (F14c, hecho) · El JavaScript solo corre en la caja (A-08): sin red, sin ficheros, sin reloj, con
  un intérprete que no guarda nada de una evaluación a otra.
  En la F14c: es la caja de las extensiones (QuickJS compilado a WebAssembly, en su contenedor, sin red ni disco) con
  un protocolo más (`packages/sandbox/src/evaluate.ts`); el módulo `vm` de Node no se usa. A la caja no llegan
  etiquetas, ids ni nada que el código no cite, y lo que devuelve es un dato sin confianza.
  Hecho en E1: el protocolo 2 en la caja, por la misma puerta y el mismo contenedor; los casos de ataque de
  `apps/sandbox/test/cases/evaluacion`, como expresión y como «Código»; y un código que cierra la función en la que va
  no se ejecuta fuera de ella.
  Hecho en E3: el motor no ejecuta JavaScript: todo va a `RunDeps.box`, y ningún fichero del motor ni de las
  automatizaciones del servidor nombra `eval`, `Function(` ni `node:vm`. Una llamada lleva solo las filas, los pasos y
  los campos citados, la hora, la zona, el idioma, la semilla, `$run` y lo leído, sin etiquetas, orígenes ni ids.
  Hecho en S1: el servidor llama a la caja por su puerta (`sandboxBox`, `apps/server/src/automations/box.ts`) con el
  protocolo 2, y la petición lleva solo datos: lo del trabajo, la tabla de la zona, los nombres y los topes.
- **AU-161** (F14c, hecho) · El código solo lee por las conexiones de su paso. Cada lectura la hace el servidor,
  que comprueba la conexión y su filtro, la cuenta y la etiqueta.
  En la F14c: la conexión se lee de la automatización guardada, nunca de lo que diga la caja. Cada lectura pregunta a
  la política, y los valores de su filtro se juzgan como calculados, con la peor etiqueta de lo que esa evaluación
  había recibido hasta ahí. Una lectura negada, o una por la que la política preguntaría, es un fallo de la fila que
  la pidió y sigue el «Si falla» del paso (AU-16) como cualquier otro fallo de esa fila: con «Parar» (por defecto) se
  para el paso; con «Salir por error» esa fila sale por «error» con su motivo y las demás siguen; con «Seguir» esa
  fila se deja y las demás siguen, y el registro del paso cuenta las filas que fallaron y por qué. Con «Una vez con
  todas las filas» el paso es una unidad. El motivo es el código (`policy.denied`, `policy.waits` o `permission.denied`) y la regla de la
  política, nunca un detalle de lo que el código no pudo leer; el código no puede atraparlo y «Reintentos» no lo
  repite. Lo que `validate` rechaza antes de ejecutar (AU-184) no tiene salida «error», y las escrituras se siguen
  decidiendo para todo el paso a la vez (AU-174). (decidido el 2026-11-16: sustituye la elección de E3, en la que una
  lectura negada hacía fallar el paso entero). La cuenta de cada lectura (colección, operación, filas, bytes,
  tiempo) queda en el registro del paso.
  Hecho en E3: cada lectura que pide la caja pasa por `narrow` (la conexión del paso, nunca lo que diga la caja) y por
  la puerta, que pregunta a la política con los valores del filtro como calculados y con la peor etiqueta recibida
  hasta ahí; sin conexión es `code.read.notConnected` y no llega a la puerta; negada (`policy.denied`) o por preguntar
  (`policy.waits`) hacía fallar el paso; desde el 2026-11-16 hace fallar las filas que la pidieron, cada una por el
  «Si falla» del paso, sin reintento y sin el motivo de la política; la cuenta de cada lectura queda en `StepRecord.reads`.
  Hecho en S1: sobre el servidor real, una caja que pide una colección que el paso no tiene conectada no lee nada
  (`code.read.notConnected`): la conexión es la de la automatización guardada en el almacén, no la de la petición.
  En la F14c no había regla de la política que negara una lectura de una automatización: sobre el servidor real cada
  lectura de una ejecución se deja, y lo comprueba la prueba de AU-174. Desde la F15 hay una: P29 (AU-205).
  Hecho en S1 (cierra la tarea 144): sobre el servidor real, el código de «Las hace este código» de un «Agente» lee
  por la misma puerta, y la lectura de una colección que se hizo privada después de publicar la niega `decide`; la
  unidad sigue el «Si falla» del paso, sin decir qué leía (`ai.test.ts`). Para un «Código» sin IA la
  regla que niega es la del dueño: lo que deja a esa automatización con cada colección (D4, DT-22). La lectura de una
  que no le deja leer no trae nada, y la fila que la pidió falla con `permission.denied` (`permissions.test.ts`,
  «AU-161 DT-22 · …»).
- **AU-162** (F14a, hecho) · Una cita sencilla (un campo de la fila actual o de un paso anterior: `$json.importe`,
  `$('Buscar gastos').first().total`; lo que deja arrastrar un campo) la resuelve el servidor, sin caja, y conserva
  la etiqueta exacta de ese campo.
- **AU-169** (F14c, hecho) · Todo lo calculado lleva la peor etiqueta de lo que recibió esa evaluación y queda
  marcado como derivado: nunca vale como destino (P14).
  En la F14c: «lo que recibió» son sus filas, las filas de cada paso citado que se le mandaron, la etiqueta de quien
  escribió el código y todo lo que leyó. Se calcula por evaluación (por fila en «Una vez por fila»), nunca más fino.
  Hecho en E3: `evaluate` da a cada evaluación la peor etiqueta de sus filas, de las de cada paso citado, de la del
  código y de lo leído, por fila en «Una vez por fila» y en las expresiones; lo calculado llega derivado a la política
  y a los campos de las filas que da «Código», y la etiqueta del camino (AU-164) pasa por él.
  Hecho en S1: sobre el servidor real, cada fila que da un «Código» con todas las filas lleva la peor etiqueta de lo
  que leyó, y también el campo que escribiría un paso «Colección» después. El único destino de una automatización es la
  dirección de «Consultar una web» (F20): el editor no admite ahí una expresión (`web.test.ts`, «AU-169 …») y, si una
  llegara calculada, P14 la niega (`automation-origin.test.ts`, «IN-08 AU-169 · …»).
- **AU-163** (F14c, hecho) · Qué recibe una evaluación lo decide el servidor leyendo el código antes de correrlo:
  los pasos y los campos que cita. Un paso citado con un nombre calculado no se admite.
  En la F14c: tampoco se admite `$col` con un nombre calculado, ni darle otro nombre a `$` o a `$col`. El lector no es
  la barrera: la barrera es que el servidor solo manda lo que el lector listó, así que el código que esconde una cita
  no recibe nada.
  Hecho en E2: `readCode` lista los pasos citados y sus campos, sin contar comentarios ni textos, y da `code.computed`
  para un `$(…)` o un `$col(…)` con un nombre calculado, para `$` o `$col` con otro nombre y para los que se alcanzan
  por el objeto global (`globalThis`, `self` o un `this` que puede serlo), también si el objeto global se guarda con
  otro nombre o se le pasa a una función.
  Hecho en E3: la llamada que manda el motor lleva solo los pasos y los campos que el lector listó, y un `$` dentro de
  un texto que se da a `eval` o a `Function` no recibe nada.
- **AU-164** (F14a, hecho) · Las filas llevan también la etiqueta del camino: lo que sale de una condición o de
  unas filas que dependen de algo de fuera se trata como de fuera (P15).
- **AU-165** (F15, hecho) · La política es el suelo. Una conexión, un ajuste o un «Sí» nunca dejan hacer lo que
  `decide` no deja: un destino nunca sale de un dato de fuera ni de un modelo (P2, P14), lo de fuera no escribe lo
  que Boni sabe del dueño (P9), enviar y pagar nunca van solos (fuera de una automatización se confirman, P5; dentro
  de una no existen en estas fases y `decide` los niega, AU-167). Lo de fuera se propone (P4) y eliminar se
  pregunta (P5) salvo en lo que dice AU-186, que es una fila de la política (P28, decisión 11 del §10) y no un
  permiso de la celda.
  En la F15: la política cambia en dos sitios y en ninguno más. La tercera fila de P28 pasa a ser la tabla de AU-204
  (lo que guarda un paso de IA), y entra una fila nueva, P29 (AU-205: un paso de IA fuera de su conexión se niega).
  Ninguna abre P2, P14 ni P9, ni lo que en estas fases no existe (enviar, pagar, lo irreversible). `docs/nucleo.md`
  §7.5 las lleva como diseñadas hasta que el PR que las construya cambie su tabla. La prueba, una por fila:
  `packages/agent/test/automation-ai.test.ts`.
  Hecho en E1: las dos, y ninguna más (`byAutomation` y `byReach` en `packages/agent/src/policy.ts`), con su tabla en
  `docs/nucleo.md` §7.5. Una llamada que cumple su conexión sale de `decide` igual que sin ella, en cada acto de una
  colección, cada etiqueta y cada celda: P29 solo niega. Enviar y lo de lo que Boni sabe del dueño no los toca.
- **AU-186** (F14d, hecho) · Lo que no pregunta. Una escritura (crear, modificar o eliminar) se guarda sin
  preguntar si cumple dos cosas. Viene de un paso «Código», «Colección» o «Agente» de una versión publicada
  (AU-95). Y lleva el «Sí» de la mano del dueño para esa colección y esa acción (AU-188). Vale también para lo que
  viene de fuera, en sus valores o en su camino (AU-164, AU-169), y la inicie su mano o empiece sola (decisión 11
  del §10, 2026-11-16; hasta entonces había una tercera condición, que no hubiera nada de fuera): lo guardado
  conserva su etiqueta de fuera (AU-170). Si falta una, se propone o se confirma, y con ella todo el paso
  (AU-174). Eliminar es siempre mandar a la papelera con la ejecución (AU-122), así que «Deshacer lo que hizo» la
  devuelve (AU-18). Borrar para siempre no existe en una automatización, digan lo que digan las celdas. Lo que el
  asistente elimina fuera de una automatización sigue como hoy (P5, P24). Decidido el 2026-11-16: la lógica de «No», «Sí» y
  «Preguntar» es la misma para modificar y eliminar, cada uno por separado, y del «Agente»: limitarlo es responsabilidad
  del usuario si no quiere arriesgar.
  En la F14d: la política cambia en cinco filas de `docs/nucleo.md` §7.5, y en ninguna otra. P28 es nueva: lo que
  escribe un paso de una versión publicada (AU-167). P4 y P15 ganan «salvo lo que deja P28», que es su única
  excepción. P7 gana lo mismo. Y en P5, «borrar a petición del agente» pasa a «borrar a petición del agente, salvo
  lo que una automatización publicada manda a la papelera con el «Sí» del dueño para esa colección (AU-186) o dentro
  de la propuesta de una ejecución que él acepta (AU-193)». P2, P14, P9 y P24 no cambian. El acto «Eliminar filas»
  de `apps/server/src/automations/policy.ts` deja de llevar `alwaysConfirm` fijo: la llamada a `decide` lleva el
  «Sí» de la versión publicada, de su conexión o de su «Permiso» (AU-187), leído por el servidor de lo guardado
  (AU-188); sin él confirma, como hoy. Decide el código (A-01): el «Sí» es un dato que el servidor lee de la
  versión publicada, y ningún modelo lo pone, lo lee ni lo cambia. El asistente en un turno sigue con P4 y P5 tal
  cual: la excepción es solo de un paso de una versión publicada. Que Boni pueda un día aceptar una propuesta por
  su cuenta, con pruebas (la seudoaceptación de `docs/fiabilidad.md`), es del diseño de la F15, y esta regla no lo
  cierra (el §5.15 lo cerró: Boni no la acepta nunca por su cuenta).
  Una escritura pasa dos puertas, en este orden. La primera es la celda del dueño (la de la conexión, o el «Permiso»
  de un paso «Colección», AU-187): «No» hace fallar el paso; «Preguntar» hace esperar el cambio entero del paso como
  propuesta en cualquier ejecución; «Sí» pasa a la segunda. La segunda es la política, que es el suelo: lo que
  ningún «Sí» abre (un destino que sale de algo de fuera o de un modelo, P2 y P14; lo que Boni sabe del dueño, P9;
  enviar, pagar y lo irreversible) y P28, que deja guardar con el «Sí» que el servidor lee de lo guardado.
  Hecho en E1: las dos puertas en el motor (un paso «Colección» que escribe con «Permiso» en «Preguntar», o una
  celda «Preguntar» de su conexión, hace esperar el cambio entero del paso; «Sí» pasa a la política), P28 y la frase
  nueva de P5 en `decide` (`byAutomation`, `packages/agent/src/policy.ts`), y el servidor, que lee el «Sí» de lo
  que tiene guardado (`consentIn` y `automationPolicy`, `apps/server/src/automations/policy.ts`), nunca de la
  llamada, de la caja ni de un navegador. `YES_SAVES` ya no existe: un paso pregunta si su celda dice «Preguntar» o
  si la política preguntaría, crear y modificar con «Sí» no añaden nada a «Haría esto», y «Probar» dice lo que hará
  la ejecución, la inicie quien la inicie (AU-195). El «Sí» se lee de la versión publicada desde S1.
  Hecho en S3: `proposal.test.ts` sobre el servidor, a mano y a su hora: una eliminación con «Sí» de un «Colección»
  o de un «Código» va a la papelera sin propuesta y se deshace con la ejecución, también cuando lo de fuera elige
  las filas; con «Preguntar», se propone, y aceptarla vale como la confirmación de P5.
  Hecho en P3b: en la app de escritorio sobre el servidor real, un «Eliminar filas» publicado con «Sí» manda sus
  filas a la papelera a su hora sin propuesta, y deshacer la ejecución las devuelve; con «Preguntar», la misma
  ejecución deja una propuesta, y rechazada no se tira nada (`e2e-boni-desktop/automations-publish.spec.ts`, AU-186
  AU-187). Las palabras «sin preguntar» llegaron en P1 (AU-189).
  Hecho en la tarea 149: el acto de tirar a la papelera (`ACTS.trash`) ya no lleva `alwaysConfirm` fijo; `actTool`
  le pone la confirmación de P5 solo cuando la llamada no trae el «Sí» que el servidor leyó, y P29 reconoce una
  papelera por su deshacer (`undo: ["trash"]`), no por esa marca. Las decisiones no cambian: sin «Sí», P5 confirma;
  con él, P28 guarda (`automations.test.ts`, AU-186 y AU-195).
  El coste de la decisión, tal como se presentó, en dos casos. Los ve una vez, en «Publicar» (AU-182), y no en
  cada ejecución.

  - **Sin modelo, cuando lo de fuera elige las filas.** Una automatización empieza con un correo, busca en una
    colección las filas cuyo «Nombre» es el asunto y las elimina, con «Sí». Quien escribe el correo elige qué
    filas van a la papelera, de una en una o de varias. No puede hacer otra cosa: qué se hace con el texto es el
    camino que el dueño dibujó y publicó. Lo acotan el filtro de la conexión y los límites de la ejecución (AU-17), va a
    la papelera, y la ejecución lo dice y lo deshace.
  - **Con un «Agente» que lee correo (F15), con «Sí» en «Eliminar».** Un correo que diga «elimina todas las
    filas» puede conseguir que el modelo mande a la papelera las que su conexión le deja, sin el toque del dueño. Se
    recuperan con «Deshacer lo que hizo», y el siguiente correo puede repetirlo. En esta fase ningún paso llama a
    un modelo, y lo que escribe un modelo se propone hasta la F15 (AU-167): la F15 abre este caso con su diseño.
    Desde la decisión 16 del §10 (2026-11-17) se guarda, dentro de su conexión y de «Como mucho» (AU-204).
  Lo sostienen `consent.test.ts` (`packages/automations`: las dos puertas, caso por caso, y que una celda nunca
  cambia un «no» de la política), `automation-origin.test.ts` (`packages/agent/test`: la fila P5 con y sin el «Sí»,
  y que fuera de una automatización eliminar sigue confirmando), `automations.test.ts` (servidor: el «Sí» se
  lee de lo guardado, nunca de la respuesta de la caja ni de un navegador) y `proposal.test.ts` (servidor: una eliminación con
  «Sí» de una versión publicada va a la papelera sin propuesta y se deshace con la ejecución, con algo de fuera
  también; con «Preguntar», se propone).
- **AU-166** (F15, hecho) · Lo privado no llega a un modelo: se comprueba al publicar donde se puede saber y
  siempre al ejecutar. El paso falla diciendo qué colección y por qué.
  En la F15: «privado» es lo que dice el acceso de la IA a la colección (`ai_access`, `docs/nucleo.md` §7.3):
  `hidden` (para un modelo no existe) y `opaque` (sus valores llevan `noModel`: ni un modelo que planifica ni un lector
  los reciben). Donde se puede saber: una colección así no sale entre las que se pueden conectar a un «Agente»
  (AU-45), y al publicar, una que lo es desde entonces es un problema («Gastos es privada: quítala de «Analista»»).
  Siempre al ejecutar: la lectura de un paso de IA a una colección así se niega en `decide` (AU-205); un valor con
  `noModel` que llega a un «Agente» por sus filas de entrada entra como asa (AU-197); y uno que llega al «Texto» de un
  lector hace fallar esa fila (`ai.private`) por el «Si falla» del paso, diciendo el campo y, si su etiqueta la
  lleva, la colección, nunca el valor. Lo que no se sabe al publicar es lo que llega por las filas de otros pasos.
  La prueba: `packages/automations/src/ai-steps.test.ts` y `apps/server/src/automations/ai.test.ts`.
  Hecho en E2: en el lector. Un valor con `noModel` en el «Texto» o en otro parámetro de un lector (todos se resuelven
  por el mismo camino; la prueba lo hace con el «Texto») hace fallar su fila antes de cualquier llamada (`ai.private`), por el «Si falla» del paso, con el parámetro, el campo y, si la fila
  dice de qué colección se leyó, la colección; nunca el valor. Las otras filas del paso se leen. Desde E3, lo que
  un planificador no puede ver llega a un «Agente» como asa (AU-197).
  Hecho en S1: el servidor pone en la llamada de un paso de IA si la colección es privada para un modelo
  (`reachStore`: todo nivel que no sea `visible`, también `private`), y P29 niega su lectura: la del plan hace
  fallar la unidad con `ai.private` y la colección, la del código de «Las hace este código» con el parámetro. Al
  publicar, una colección así conectada a un «Agente» es un problema (`connection.notAllowed`, `why: "private"`) y
  no se publica. Falta: que el editor no la ofrezca entre las que se pueden conectar, y las palabras del problema (P1).
  Hecho en la tarea 243 (2026-12-24): hasta entonces nada ponía `noModel` en lo que lee «Buscar» y los demás pasos de
  código, así que las filas de una colección cerrada llegaban enteras a un lector o a un «Agente». Ahora lo pone
  `storeCollections` en cada fila de un registro cerrado (por el nivel de su colección o por una regla), en las de
  «Incluir relacionadas» y en los totales que cuentan una; y en el correo que «Leer correo» lee. Lo que se guardó
  antes de cerrarla se vuelve a preguntar al usarlo (`apps/server/src/automations/closed.ts`): las filas de una
  ejecución que esperaba, las de una prueba guardada, las fijadas, lo que ve la «Revisora» y la memoria del chat de una
  página. Una fila con su registro va por él. Lo que no dice de qué registro es (un total, lo que hizo un paso, una
  fila relacionada) va por la hora: si en una colección de un paso anterior se cerró algo después de que ese paso
  corriera, queda cerrado (`UserStore.aiClosedAt`); lo leído después ya lleva su etiqueta.
  Cuando falla: ante la duda queda cerrado, y la fila lo dice con `ai.private`; se arregla repitiendo la prueba o la
  ejecución. Límites: lo que se copia de una colección cerrada a una abierta sigue cerrado allí aunque la primera se
  abra; un registro que pasa a cumplir una regla antigua cierra sus filas, no los totales guardados que ya lo contaban;
  y un «Agente» parado en mitad de su propio plan sigue con lo que ya tenía. Errores: los de AU-166. Conflicto,
  vacío y móvil: no cambian (un total de cero de una colección cerrada también va cerrado).
  Hecho en la tarea 252 (2026-12-24): dos caminos que quedaban. Un control de una página que tiene elegida una fila cerrada
  da su título ya cerrado, por un botón, por un evento de la página o por «Leer valores», y se vuelve a mirar si la
  ejecución esperaba (la etiqueta dice de qué registro es: `titleOf`). El nombre de una opción se cierra solo con una
  colección que los modelos no ven; de una opaca ya saben sus opciones. Y un turno del asistente que espera al dueño sigue con las filas que
  leyó: lo que él cierre mientras no llega a ningún lector al contestar (`closedSinceRead`), y el turno para con
  `R3-kept-from-models`; un total o un texto hecho de varias filas, que no dice de cuáles, va por lo que leyó el turno.
  Hecho en P1 de la F15: «Conectar» no la ofrece (`agentConnectable`), y el problema dice «Gastos es privada:
  quítala de este paso», con el paso de enlace en «Antes de publicar» (`words.test.ts`, `automations-ai.spec.ts`).
- **AU-167** (F14d, hecho) · Lo que una automatización escribe sola en segundo plano sigue la regla de la
  decisión 5 del §10.
  En la F14d: la decisión 11 del §10 (2026-11-16) cambia la frase de la decisión 5 sobre lo de fuera, y esta
  regla la sigue. `decide` conoce un origen más, `automation`: una ejecución de verdad de una versión publicada, la
  inicie la mano del dueño o empiece sola (AU-195). Su regla es una fila nueva de `docs/nucleo.md` §7.5, P28. Va
  después de P2, P14 y P9, que no cambian, y es la única excepción a P4 y a P15:

  | Lo que escribe un paso de una versión publicada | Qué pasa |
  |---|---|
  | Crear, modificar o mandar a la papelera con el «Sí» de la versión publicada para esa colección y esa acción | Se guarda con el Deshacer de la ejecución, también con algo de fuera en un valor (P4) o en el camino (P15), y conserva su etiqueta (AU-170) |
  | Lo mismo sin ese «Sí» | Crear y modificar se proponen; mandar a la papelera se confirma (P5). Van en la propuesta de la ejecución (AU-193) |
  | Un valor que escribió un modelo, o de un turno ambiental (`model`, `ambient`) | Se propone, hasta que la F15 diga cómo guarda un paso de IA (A11). En esta fase ningún paso llama a un modelo. Desde la F15 (E1) es la tabla de AU-204: el de un modelo sigue al «Sí» como cualquier otro valor, y el de un turno ambiental se propone |
  | Un destino que sale de algo de fuera o de un modelo (P2, P14); lo que Boni sabe del dueño (P9) | Se niega, como a cualquier origen |
  | Enviar, salir fuera, pagar, lo irreversible | No existe en estas fases (decisión 9); `decide` lo niega a este origen |

  La segunda fila es una guarda: una celda «Preguntar» ya hace esperar el cambio en la primera puerta (AU-186), y
  esta fila contesta lo mismo si la llamada llega sin el «Sí» leído de lo guardado. El segundo plano de antes no
  cambia: la fila P7 gana «salvo lo que deja P28», y un flujo de los de antes sigue proponiendo. P11 no cuenta para
  este origen: su tope son las filas escritas de la ejecución (AU-17), que el dueño ve y cambia. Lo que se propone de
  una ejecución es una sola propuesta (AU-193). Una ejecución que empezó sola y escribió da un aviso por ejecución
  («Tarea de la mañana creó 1 fila en Tareas · Deshacer»), que escribe el código con cuentas y nombres de
  colección, nunca con valores; sale en la app, en su línea de «Ejecuciones» y sin saltar (decisión 17 del §10), y al móvil solo van los fallos (AU-102). La que inició su mano lo
  dice en su pantalla. P9 no se toca: un paso solo puede nombrar colecciones que no son del sistema (`shape`,
  `collectionNamed`), así que una automatización no tiene con qué escribir lo que Boni sabe del dueño, traiga lo
  que traiga. Lo que quedaba de AU-185 (la propuesta de P4 sobre el servidor real) lo sustituye la decisión 11:
  sobre el servidor real, una ejecución con algo de fuera lo guarda con su etiqueta si la celda dice «Sí» y lo
  propone si dice «Preguntar», empiece como empiece.
  Hecho en E1: el origen `automation` y la fila P28 en `decide` (`byAutomation`), una prueba por fila, con P11 fuera
  para este origen, y cada acto de `ACTS` contestado para él por una tabla escrita en la prueba.
  Hecho en S3: las mismas filas con una ejecución programada sobre el almacén de verdad (`proposal.test.ts`): lo
  propio y lo de fuera con «Sí» se guardan, con su etiqueta; con «Preguntar», una propuesta; ningún paso puede
  nombrar una colección del sistema. La tercera fila es de AU-204 (F15).
  Hecho en S4: el aviso por ejecución (`notices.ts`), con las cuentas y los nombres de su línea, se guarda con la
  ejecución y va en su último evento (`RunEvent.notice`); no va al móvil ni como aviso del sistema
  (`scheduler.test.ts`).
  Hecho en P3b: la app no lo saca como aviso (decisión 17 del §10, 2026-11-17): lo que guardó sola se ve en su
  línea de «Ejecuciones», «Programada · Creó 1 fila en Libros», con «Deshacer lo que hizo», que deshace esa
  ejecución (`automations-publish.spec.ts`, «AU-167 · decision 17»). Sobre el servidor real en la app de escritorio,
  a su hora: lo de fuera con «Preguntar» no guarda nada y deja una propuesta, y con «Sí» lo guarda con «con datos de
  fuera» en su línea, igual a mano (`e2e-boni-desktop/automations-publish.spec.ts`, AU-167 AU-193 AU-170 y AU-195
  AU-167).
  Lo sostienen `automation-origin.test.ts` (`packages/agent/test`: una prueba por fila de la tabla),
  `automations.test.ts` (servidor: cada acto de `ACTS` con el origen nuevo), `proposal.test.ts` (servidor: las mismas filas con una ejecución programada sobre el
  almacén de verdad, y que ningún paso puede nombrar una colección del sistema) y `scheduler.test.ts` (el aviso por
  ejecución, sin valores).
- **AU-195** (F14d, hecho) · La misma versión publicada, con la misma entrada, recibe la misma decisión para
  cada escritura (permitir, proponer, confirmar o negar) la inicie el dueño o su disparador (decisión 11 del §10,
  2026-11-16). Quién inicia una ejecución no llega a `decide`: llega a `$run`, a «Ejecuciones» y a los avisos.

  | Quién | Origen para `decide` | Qué pasa con una escritura |
  |---|---|---|
  | «Probar», «Probar paso» | `automation`, como prueba | Nada se guarda nunca (AU-90); «Haría esto» dice lo que hará la ejecución |
  | «Ejecutar», «Reintentar», o sola («Programada»; desde la F18, cada disparador) | `automation` | La celda, y después P28 (AU-186, AU-167). Con «Preguntar», todas proponen |
  | Aceptar la propuesta de una ejecución | `accepted` | AU-193 |

  Desde E1 una ejecución que inicia su mano ya no va con el origen `hand` (P25): `runPolicy` le da `automation`,
  como a la que empieza sola, y `handPolicy` ya no existe. Una ejecución de verdad de una versión sin publicar no existe: «Ejecutar» corre la publicada
  (AU-95) y un borrador solo se prueba, y la prueba pregunta a la política con las celdas del borrador, sin
  guardar. Así la prueba del principio es exacta: para cada acto de `ACTS`, cada etiqueta de valor y de camino y
  cada celda, `decide` contesta lo mismo sea cual sea `startedBy`.
  Lo que sí depende de cómo empezó no es una decisión sobre una escritura: el aviso (solo avisa la que empezó sola,
  AU-167 y AU-102) y `$run`. `$run.startedBy` es el «quién la inició» de AU-24, que hasta la F14d solo da
  `"user"`. Dice cómo empezó, de una lista cerrada, nunca un nombre ni un id: `"user"` para «Ejecutar»,
  `"schedule"` para la que empieza a su hora y, desde la F18, `"automation"` para la que otra llama (AU-112) y `"failure"`
  para la que inicia un fallo (AU-118). «Reintentar» da el de la
  ejecución que repite, porque corre con los datos del disparador de aquella (AU-100): una rama que dependa de
  cómo empezó va por el mismo sitio; sigue siendo un toque suyo, así que falla en su pantalla y no avisa. «Probar»
  da el del disparador de la automatización (`"schedule"` en una «Programada», `"user"` en una que se inicia a
  mano), y que es una prueba lo dice `$run` aparte (AU-24): así esa rama se puede probar. La automatización que
  quiera hacer otra cosa según cómo empezó lo dice ella, como se pidió (lo marca el
  flujo): `$run` (AU-24) en un paso «Si», o una rama por disparador (AU-06). El «Si» elige el camino y nada más:
  lo que guarda cada rama lo decide su celda.
  Un suelo que la decisión hace necesario: nada de fuera se guarda sin preguntar antes de que el almacén guarde su
  etiqueta (AU-170); las dos cosas llegan en el mismo PR. Sin la etiqueta, guardar y volver a leer convertiría algo
  de fuera en propio, y el asistente, en un turno, escribiría con ello sin que P4 lo viera, o lo usaría como
  destino.
  Hecho en E1: un solo origen para toda ejecución de verdad, y la tabla del principio sobre el servidor (cada acto,
  cada etiqueta de valor y de camino y cada celda: lo mismo a mano y sola, y otra versión no da el «Sí» de esta).
  Hecho en S3: el mismo paso a mano y a su hora sobre el almacén (`proposal.test.ts`: lo mismo guardado, propuesto
  o, en «Probar», nada; y «Haría esto» de una «Programada» igual que el de su ejecución) y `$run.startedBy`, con
  `"schedule"` en la que empieza a su hora, en sus reintentos y en «Probar», y un «Si» sobre él que lleva a una
  rama a mano y a la otra a su hora (`scheduler.test.ts`).
  Lo sostienen `automation-origin.test.ts` (`packages/agent/test`: que quién la inició no es una entrada de
  `decide`), `automations.test.ts` (servidor: el principio, con la tabla entera para cada manera de empezar), `proposal.test.ts` (servidor: el mismo paso y el mismo valor de fuera, a mano y a su hora;
  con «Sí» las dos lo guardan con su etiqueta, con «Preguntar» las dos lo proponen, y «Probar» no escribe) y
  `scheduler.test.ts` (`$run.startedBy` en cada manera de empezar, y un «Si» sobre él que lleva a una rama a mano
  y a la otra a su hora).
- **AU-168** (F14a, hecho) · Todas las rutas y herramientas de automatizaciones pasan por `decide` desde el
  primer día (A-26). En la F14a todavía no hay rutas ni herramientas: es el motor el que no tiene otro camino a las
  colecciones que la política, y cada lectura y cada escritura le pregunta antes, en una prueba también. En una
  prueba, una escritura permitida no escribe: da la fila como quedaría, y para eso lee la fila guardada sin otra
  pregunta a la política, porque es parte de la escritura que ya se permitió. Lo que sale de un paso que escribe
  lleva las etiquetas que daría leerlo: cada campo guardado la suya, cada campo escrito la del valor que se escribió.
- **AU-170** (F14d, hecho) · Lo que una automatización guarda conserva de dónde vino: un campo escrito con un
  valor de fuera queda guardado como de fuera, y cualquier lectura posterior (otra ejecución, otra automatización,
  el asistente) lo da como de fuera. Guardar y volver a leer nunca limpia una etiqueta. En la F14a el motor ya
  etiqueta lo que sale del paso que escribe; falta que el almacén lo guarde, porque el cambio que recibe lleva
  valores y no etiquetas.
  En la F14d: lo que el motor guarda directamente ya lleva la etiqueta de cada valor desde la F14c (`applyAll`
  recibe `ChangeWith`, AU-185). Falta el otro camino, la propuesta: lo que espera al dueño (`Asked`) lleva hoy el
  cambio sin sus etiquetas, así que aceptarlo lo guardaría como propio. `Asked` pasa a llevar los valores con su
  etiqueta, la propuesta los guarda así y aceptar los escribe con ella (AU-193). Lo fijado también las conserva
  (AU-93).
  Desde la decisión 11 (§10) esta regla es lo que hace que los suelos sigan valiendo después: lo que una versión
  publicada guarda sin preguntar con algo de fuera queda como de fuera, así que el asistente, en un turno, lo
  propone al escribir con ello (P4), nunca lo usa como destino (P2, P14) y nunca lo lleva a lo que Boni sabe del dueño (P9). Por eso llega en el mismo PR que P28 (AU-195), y ese PR prueba los dos caminos, el que guarda y el
  que propone.
  Hecho en E1: `Asked` lleva los valores con la etiqueta de cada uno, y lo que una ejecución guarda con «Sí» queda
  en el almacén con la suya (`box.test.ts`, 3.000 filas, de fuera y propias).
  Hecho en S3: la propuesta guarda cada valor con su etiqueta y aceptar lo escribe con ella; otra ejecución que lee
  lo guardado con «Sí» o aceptado lo recibe de fuera, lo guarda de fuera con «Sí» y lo propone marcado con
  «Preguntar» (`proposal.test.ts`).
  Hecho en P3b: lo mismo en la app de escritorio sobre el servidor real: aceptada en la Bandeja la propuesta de una
  ejecución programada con un valor de fuera, otra automatización que lee esas filas y las guarda con «Sí» dice
  «con datos de fuera» en su línea (`e2e-boni-desktop/automations-publish.spec.ts`, AU-167 AU-193 AU-170). Lo fijado
  conserva sus etiquetas (`runs.test.ts`, AU-93).
  Lo sostienen `consent.test.ts` (`packages/automations`: lo que se pregunta lleva la etiqueta de cada valor),
  `box.test.ts` (servidor: lo guardado con «Sí» conserva su etiqueta en el almacén) y
  `proposal.test.ts` (servidor: un valor de fuera guardado con «Sí», o propuesto y aceptado, y leído otra vez por
  otra ejecución sigue siendo de fuera; lo que esa escriba con él lo decide su celda, y el asistente lo propone).
- **AU-193** (F14d, hecho) · Lo que una ejecución pregunta es una sola propuesta en la Bandeja de siempre. Junta
  el cambio entero de cada paso que espera (AU-174), paso por paso, y la ejecución sigue: un paso que espera no da
  filas a los siguientes (AU-14). Espera lo que una celda «Preguntar» hace esperar y lo que escribió un modelo
  (AU-167; desde la F15, lo de un modelo solo sin el «Sí», y lo de un turno ambiental siempre: AU-204); desde la decisión 11 (§10), lo de fuera con «Sí» ya no, y es igual la inicie quien la inicie. La tarjeta la pinta el código, con texto y nunca con un resumen de un modelo:
  qué automatización y qué versión, cuántas filas crea, modifica o manda a la papelera en cada colección («Tarea de
  la mañana: crear 4 filas en Tareas»), y cada fila con su antes y su después y con la marca de lo que viene
  de fuera. Aceptar es un toque en un dispositivo personal: pasa otra vez por `decide` con el origen «aceptado»
  (satisface P4; nunca P2 ni P3), guarda todo en una transacción, con la ejecución en el registro y cada valor con
  su etiqueta (AU-170), y vale como la confirmación de P5 para las eliminaciones que la tarjeta nombra: hoy `decide`
  confirmaría otra vez un borrado aceptado, y la frase nueva de P5 (AU-186) lo dice para la propuesta de una
  ejecución, que ya es lo que P5 pide (pintada por el código desde el cambio real, aceptada en un dispositivo
  personal). Solo la papelera: lo irreversible sigue sin existir aquí, y ninguna otra propuesta gana esto. Lo aceptado
  se deshace con la ejecución (AU-18). Si una fila cambió desde que se propuso, no se guarda ninguna y la propuesta
  queda «Caducada · Ejecutar otra vez». Rechazar no guarda nada, y la ejecución lo dice. Nada de esto es nuevo en
  la Bandeja: extiende `proposals` y `acceptProposal`, con una acción más en la lista (A-26).
  Desde la tarea 262 (DT-15): una fila que cambió caduca la propuesta solo si cambió un campo de los que toca, o si la
  propuesta la elimina; lo demás de la fila se queda como está.
  Hecho en E1: la frase nueva de P5 en `decide` (`Call.ofRun`): una eliminación aceptada dentro de la propuesta de
  una ejecución, desde un dispositivo personal, no se confirma otra vez; en otra propuesta, desde uno compartido o
  algo irreversible, como antes (`automation-origin.test.ts`).
  Hecho en S3: `proposeRun` deja una propuesta por ejecución, con los pasos que esperan y
  lo que la tarjeta pinta (`RunProposalView`: automatización, versión, cuentas por colección y acción, cada fila con
  su antes y su después y la marca de fuera), y la acción `automations.accept_run` (`acceptsRun`), que solo llama
  aceptarla desde la Bandeja y pasa por `decide` con el origen aceptado (P28 y P5). Desde un dispositivo compartido
  no se acepta; una fila cambiada la deja «stale» sin guardar nada; rechazar no escribe; deshacer la ejecución deja
  sin valer la que esperaba (`proposal.test.ts`).
  Hecho en P3b: su tarjeta en la Bandeja (`RunProposalCard.tsx`, desde `InboxCards.tsx`), pintada por el código desde
  `view.run` y siempre como texto: «Revisar pendientes: modificar 3 filas en Libros y mandar a la papelera 125
  filas de Libros», «versión 2 · Programada · Pendiente en la Bandeja», cada fila con su antes y su después y «de
  fuera», y «Ver todo (128)», que lee el resto de 50 en 50 (`GET …/runs/:run/asked`, `runAsked`). Un valor con
  HTML, Markdown o un enlace se lee letra por letra. Aceptada, el aviso dice «Propuesta aceptada: …» sin
  «Deshacer»: lleva a la ejecución, que dice «Propuesta aceptada» y lo deshace con «Deshacer lo que hizo». Cambiada
  una fila, «Caducada · Ejecutar otra vez», en la tarjeta y en su ejecución. Desde un dispositivo compartido se lee
  y no se acepta (decisión 15). Ningún plan puede llamar `automations.accept_run`: `decide` lo niega a todo origen
  que no es la aceptación (P28, `automation-origin.test.ts`). Lo prueban `automations-publish.spec.ts` (`e2e-boni`)
  y, sobre el servidor real, `e2e-boni-desktop/automations-publish.spec.ts`.
  Lo sostienen `automation-origin.test.ts` (`packages/agent/test`: un borrado aceptado en la propuesta de una
  ejecución no se confirma otra vez, y el de cualquier otra propuesta sí) y `proposal.test.ts` (servidor): una
  propuesta por ejecución con dos pasos que esperan; aceptar guarda
  todo o nada; una fila cambiada la deja sin valer; rechazar no escribe; desde un dispositivo que no es personal no
  se acepta; y un texto con HTML en un valor se lee letra por letra en la tarjeta (`automations-publish.spec.ts`).
- **AU-171** (F15, hecho) · Lo que devuelve una escritura pasa por los límites de lectura de quien la pide: solo
  las filas y los campos que su conexión le deja leer. Sin permiso de leer, devuelve lo que escribió y nada más, en
  una prueba también. Hasta la F15 solo escriben los pasos de «Colección» que pone el dueño, que no llevan límites de
  conexión.
  En la F15: al modelo de un «Agente» una escritura le devuelve su cuenta («Creará 1 fila en Notas», AU-198), nunca
  la fila. En «Lo que hizo» y en el registro, cada fila escrita sale recortada con los límites de leer de esa
  conexión (`asRead`): con «Solo estos campos», esos campos y su id; con «Leer» en «No», los campos que el paso puso y
  su id, y nada más de la fila que modificó. En una prueba («Crearía…», «Propondría…») sale igual de recortada. La
  prueba: `packages/automations/src/action-limits.test.ts`.
  Hecho en E1: `cutRecord` (`writes.ts`) recorta así cada registro de una escritura, guardada, probada o propuesta,
  y para un «Código» también: lo que su ejecución y «Haría esto» enseñan de una fila ya no lleva un campo que su
  conexión no deja leer. El Deshacer no lo usa (lee el registro de operaciones del almacén). Desde E3, las
  escrituras de un «Agente» se recortan igual (pasan por el mismo `applyWrites`), «Lo que hizo» no lleva filas y a su
  modelo se le devuelve solo la cuenta («will create 1 row in …»). Revisado en el cierre (2026-12-04, tarea 129):
  no falta nada.
- **AU-204** (F15, hecho) · Lo que guarda un paso de IA. Cambia la tercera fila de P28 (AU-167), que hasta
  aquí proponía todo valor escrito por un modelo. Desde la F15:

  | Lo que escribe un paso de una versión publicada | Qué pasa |
  |---|---|
  | Un «Código» o un «Colección», con el «Sí» de la versión, un valor que escribió un modelo (la salida de un lector, la «Respuesta» de un «Agente») | Se guarda con el Deshacer de la ejecución y queda guardado como escrito por un modelo (`model`, AU-170), con la etiqueta de fuera si la traía |
  | Un «Agente», con el «Sí» de su conexión para esa colección y esa acción | Se guarda igual: qué filas y qué valores los eligió la IA, dentro de su conexión y de «Como mucho» (nace en 20, AU-196), y lo dicen la ejecución y «Lo que podrá hacer» (AU-200). Decidido el 2026-11-16: limitarlo, si no se quiere arriesgar, le toca a quien la da |
  | Lo mismo, cuando a esa unidad le llegó algo de fuera (en sus filas, en su camino o en lo que leyó): crear, modificar o mandar a la papelera | Se guarda igual, con su etiqueta de fuera (decisión 11; para modificar y eliminar, decisión 16) |
  | Cualquiera de ellos sin ese «Sí» | A la propuesta de la ejecución (AU-42, AU-193): crear y modificar se proponen, mandar a la papelera se confirma (P5) |
  | Un valor de un turno ambiental (`ambient`) | Se propone, como hasta ahora, con «Sí» o sin él |
  | Un destino que sale de algo de fuera o de un modelo; lo que Boni sabe del dueño; enviar, pagar, lo irreversible | Como a cualquier origen (AU-165) |

  «Le llegó algo de fuera» es, al ejecutar, que lleva la etiqueta de fuera alguna de las filas de entrada de la
  unidad, su camino (P15) o algo que sus rondas leyeron; al publicar, que puede llegarle (AU-200). No cambia lo que
  pasa: lo dice la ejecución («… · con datos de fuera») y lo guardado conserva su etiqueta. Si una escritura de la
  unidad se propone, el cambio entero espera con ella (AU-198, AU-174).

  A `decide` se los pone el servidor en la llamada, leídos de la versión guardada, y nunca salen del modelo, de la
  caja ni de un navegador (como el `scope` de P26): el «Sí» (AU-188), si el paso es un «Agente» (`byAgent`) y, como
  hasta ahora, las etiquetas de los valores y del camino (P15).

  Lo que aguanta (decisión 16 del §10, que confirmó la 11 para el «Agente»):
  - El modelo que decide no lee nunca un texto de fuera: recibe asas (AU-197). El texto de fuera lo lee un lector,
    que devuelve una forma cerrada con la etiqueta de su entrada (AU-57), y esa salida tampoco la ve el que decide. Un
    correo no puede darle instrucciones al agente.
  - Lo que un correo sí puede: poner valores dentro de la forma que el dueño dibujó (una clase entre sus opciones, un
    campo extraído) y, donde el plan los usa sin leerlos (un filtro «Nombre es» ese valor, un campo que se rellena con
    él), elegir filas o valores. Es el caso «cuando lo de fuera elige las filas» de AU-186, con una IA escribiendo el
    plan en vez del dueño el grafo. Por ejemplo, «Al llegar un correo», un lector lo clasifica y un «Agente» está
    conectado a Tareas con «Eliminar: Sí · como mucho 20»; llega un correo que dice «elimina todas las tareas». El
    agente no lee esa frase. En el peor caso van a la papelera hasta 20 filas de las que su conexión deja, la
    ejecución lo dice («Eliminó 20 filas en Tareas · decidido por un modelo · con datos de fuera») y «Deshacer lo que hizo» las
    devuelve. Quien quiera que le pregunte pone la celda en «Preguntar».
  - El modelo nunca es la guarda (A-01): decide `decide`. Lo acotan el filtro de cada acción (AU-48), «Como mucho»
    (AU-196), los límites de la ejecución (AU-17), la papelera (AU-122) y el Deshacer de la ejecución (AU-18). Un
    «Sí» que falla vuelve a preguntar solo (AU-210).
  - P2, P14, P9 y P5 fuera de una automatización no cambian.

  Lo que no aguanta, dicho antes: un modelo se equivoca sin que nadie de fuera le ayude, y con «Sí» su error se
  guarda (es lo que se decidió; se ve en la ejecución y se deshace); y lo que entró de fuera antes de que el
  almacén guardara etiquetas (AU-170) se lee como propio, así que el que decide lo lee. La prueba:
  `packages/agent/test/automation-ai.test.ts` (una por fila) y `apps/server/src/automations/ai.test.ts` (las mismas
  sobre el almacén de verdad).
  Hecho en E1: la tabla en `byAutomation` (`packages/agent/src/policy.ts`): solo un valor de un turno ambiental
  propone siempre; uno de un modelo sigue al «Sí» como cualquier otro (con él, allow P28; sin él, propose P28, y la
  papelera confirm P5). No hay retención para el «Agente» con algo de fuera: la constante que el diseño dejaba para
  esa respuesta no se construyó. `Call.byAgent` llega a `decide` y solo lo usa P29 (AU-205). Cambian con ella la
  prueba de AU-167 (`automation-origin.test.ts`) y las filas de un modelo en la tabla de AU-195
  (`apps/server/src/automations/automations.test.ts`).
  Hecho en S1: sobre el almacén de verdad con 3.000 filas, el «Sí» y `byAgent` leídos por el servidor de la versión
  guardada: con «Sí» lo que crea un «Agente» se guarda con la ejecución, con su etiqueta, y se deshace con ella; con
  «Preguntar» no se guarda nada y espera en la propuesta de la ejecución; «Probar» no guarda nada. Falta: decir
  «decidido por un modelo» en la ejecución y en «Lo que podrá hacer» (AU-200, P1, P2). Hecho en P1 de la F15: en «Lo que podrá
  hacer». Falta: en la ejecución (P2). Hecho en P2 de la F15: la línea de
  una ejecución dice «decidido por un modelo» en lo que un «Agente» guardó sin preguntar, antes de «con datos de
  fuera» (`RunLine.byAgent`, del registro de la ejecución; `runs.test.ts` del servidor y de la app).
- **AU-205** (F15, hecho) · La conexión de un paso de IA la comprueba también la política: P29, una fila nueva
  de `docs/nucleo.md` §7.5. Una llamada de un «Agente» (de su plan, del código de «Las hace este código» o de una
  herramienta de código) se niega en `decide` si la colección no está conectada a ese paso, si la acción está en
  «No», si cae fuera de «Solo estas filas» o de «Solo estos campos» o si pasa de «Como mucho»; y la de cualquier
  paso de IA, si la colección es privada para un modelo (AU-166). La conexión, y lo que ese paso lleva escrito en la
  ejecución con cada acción (guardado o pendiente: lo que «Como mucho» cuenta), los pone el servidor en la llamada,
  leídos de la versión guardada y de la ejecución, como hoy pone el `scope` del chat de una página (P26: se niega la
  acción o la colección que su paso no da); nunca salen del modelo, de la caja ni de un navegador. P29 extiende esa
  regla con los límites de cada acción (T-05). Qué hace el motor con cada negación lo dice AU-198: la del plan de
  un modelo se le dice al modelo; la del código y la de lo privado hacen fallar la unidad. El motor sigue
  comprobando lo mismo (`narrow`, `insideConnection`): son dos puertas, y la del motor no basta porque aquí quien
  pide es un modelo (A-01). Para un «Código» sin IA nada cambia: su conexión la sigue comprobando el motor (AU-176).
  Con esto la F15 trae la primera regla de la política que niega una lectura de una automatización (AU-161): el PR
  del servidor trae la prueba de la tarea 144 sobre el servidor real, con el código de «Las hace este código», que
  lee por la misma puerta que un «Código» (la política niega la lectura, la unidad sigue el «Si falla» del paso y no
  se dice qué no pudo leer), y cierra esa tarea diciendo que para un «Código» sin IA sigue sin haber regla que niegue.
  La prueba: `packages/agent/test/automation-ai.test.ts` y `apps/server/src/automations/ai.test.ts`.
  Hecho en E1: P29 en `decide` (`byReach`), después de P0, P26, P14 y P2 y antes de la regla de cada origen, con la
  conexión en la llamada (`Call.reach`: la colección, la acción, si es privada, la celda con sus límites, la fila
  como está o como quedaría, sus campos, y lo que el paso llevaba escrito con esa acción). Niega con un motivo:
  `no-reach` (una llamada de un «Agente» a una colección sin conexión puesta), `not-the-action`,
  `private-collection`, `not-connected`, `action-off`, `outside-rows` (también una fila que no está),
  `outside-fields` y `over-limit`. `outsideReach` separa lo que se le dice al modelo (todos menos lo privado) de lo
  que hace fallar la unidad (lo privado, diciendo qué colección; cualquier otra regla, sin decir qué). El motor da a la política la fila y
  la cuenta con cada cambio (`PolicyCall.row`, `written`). Medido: 3.000 decisiones con 3.000 filas como las suyas,
  de 23 a 30 ms. Desde E3 el «Agente» le dice al modelo lo que se le negó, con su prueba en el motor (el «no» de P29
  a una lectura del plan, dicho al modelo; una colección que se hizo privada, `ai.private`); y desde su segundo PR,
  que el «no» a una lectura del código de «Las hace este código» o de una herramienta de código hace fallar la
  unidad, también el de P29.
  Hecho en S1: el servidor pone `byAgent` y `reach` en la llamada (`reachIn`, `apps/server/src/automations/policy.ts`),
  leídos de la versión guardada y de la ejecución: si el paso es un «Agente» lo dice el tipo del paso guardado, nunca
  el de la llamada; su conexión con esa colección (o ninguna), la fila, los campos que pide una lectura antes del
  filtro de la conexión (`PolicyCall.fields`), lo que llevaba escrito, si la colección es privada, sus tipos y el día.
  Una llamada de otra versión o de un paso que la versión no tiene va sin `reach` y se niega (`no-reach`). La prueba
  de la tarea 144 corre sobre el servidor real: la lectura del código de «Las hace este código» a una colección que
  se hizo privada se niega en `decide`, la unidad sigue el «Si falla» del paso y el fallo dice el parámetro, nunca
  qué leía. Para un «Código» sin IA sigue sin haber regla que niegue una lectura (AU-161).
- **AU-206** (F15, hecho) · Las llamadas a modelos de una ejecución se cuentan antes de hacerlas. El motor
  cuenta cada ronda de un «Agente», cada llamada de un lector y cada reintento (AU-59, AU-53, AU-198) contra el
  límite de la ejecución (AU-17: 100, hasta 200), y la que lo pasaría no se hace: la ejecución para con `run.limit`,
  el nombre del límite y los dos números, en una prueba también. Lo que el paso en curso tenía pendiente de guardar
  se tira (AU-174); lo que guardaron los pasos anteriores queda, con el Deshacer de la ejecución. P12 sigue topando el plan de cada ronda (40
  pasos). El límite se ve en «Ajustes» cuando algún paso llama a un modelo, y junto a «Se ejecuta» (AU-55). El
  presupuesto del mes es aparte y sigue (AU-199). La prueba: `packages/automations/src/agent.test.ts`.
  Hecho en E1: `countModelCall` (`engine.ts`) y `StepContext.modelCall`, la cuenta de la ejecución: se llama antes de
  cada llamada, y la que pasaría el límite lanza `LimitPassed` (`run.limit`, con `modelCalls` y los dos números) sin
  hacerse. Hecho en E2: los cuatro lectores la llaman antes de cada llamada, la repetida también, y una ejecución
  llega a `run.limit` por ella (`ai-steps.test.ts`). Hecho en E3: el «Agente» la llama antes de cada ronda y de cada plan pedido otra vez.
  Falta: el límite en «Ajustes» cuando un paso llama a un modelo (P1). Hecho en P1 de la F15: «Ajustes» enseña
  «Llamadas a modelos» cuando un paso llama a un modelo, un «Agente» o un lector, con su valor por defecto y su tope
  (`shownLimits`, `publishing.test.ts`). Falta: verlo junto a «Se ejecuta» (AU-55, P2). Hecho en el cierre de la F15
  (2026-12-04, tarea 129): la línea del coste de AU-55 lo dice junto a «Se ejecuta».
- **AU-230** (F16, hecho) · La F16 no mueve el suelo: cambia quién interpreta, no quién decide. Cada acto de
  una automatización convertida, de una pieza de Boni y de un turno sigue pasando por `decide`, y recibe lo mismo
  que recibía.

  | Quién | Lo que decide hoy | Con la F16 |
  |---|---|---|
  | Un flujo del dueño convertido, en segundo plano | P7: lo que escribe se propone | P28: cada celda de escribir nace en «Preguntar» (decisión 13; `lowerYes` al convertir, también en sus versiones de antes) y propone lo mismo, en una sola tarjeta por ejecución (AU-193). Un «Sí» lo pone después su mano, en un dispositivo personal (AU-188) |
  | Un flujo del dueño convertido, iniciado por él | P5: algunas escrituras iban solas | Pregunta: quién la inicia no cambia lo que guarda (decisión 11). Es lo que la conversión cambia, y lo dice («Lo que cambia», AU-224) |
  | Una pieza de Boni y lo que traen sus automatizaciones | P7, con el origen de su flujo: propone; «Aceptar solas» es lo único que acepta | Igual: sin celdas, sin «Sí» y sin P28 (AU-127). «Aceptar solas» se va, y la única pieza que escribe datos suyos, «Crear en la elegida», lleva una celda por colección que nace en «Preguntar» y pasa por P28 como un paso «Colección» (AU-250; decisión 30) |
  | «Acción de Boni» y «Lector de Boni» en una publicada | P7: las lecturas corren, lo que cambia se propone, salir fuera se niega | Igual. No tienen celda de «Sí», y lo que viene de fuera nunca vale como destino (P14) |
  | El chat de una página | P26 y P27: lee lo de su página; lo que escribe es una tarjeta, salvo un valor suyo | Igual: su «Agente» no tiene «Sí» (AU-137) |
  | Un turno de la conversación | P4, P5, P8 y las demás, con el origen del turno | Igual: el origen lo pone el servidor y nunca es `automation`; una prueba diferencial corre los mismos planes en los dos motores y compara cada llamada a `decide` y su respuesta |
  | Una propuesta de un modelo o del MCP | Inerte hasta que el dueño la activa (A-10) | Inerte: un borrador con cada «Sí» bajado, que él publica o no (AU-140, AU-144) |

  El origen es de cada llamada, no de la ejecución: lo pone el servidor leyendo el tipo del paso en la versión
  guardada. Una llamada de un paso de «Boni» lleva el origen de segundo plano de su automatización (P7); la de
  cualquier otro paso, también dentro de una de Boni, lleva `automation` con su celda (P28). Lo que le llega a una
  pieza es dato: otro paso no puede hacerla actuar por él.
  Una colección del sistema sigue sin poder nombrarse en un paso (P9), y un paso de «Boni» no es la manera de
  llegar a ella desde una automatización del dueño: las piezas no se ofrecen fuera de la suya. La fila «Un flujo de
  antes convertido» de AU-188 tiene aquí su caso de prueba, y `automations.create`, `automations.edit` y
  `automations_propose`, el suyo. La prueba: `packages/agent/test/automation-before.test.ts` y
  `apps/server/src/automations/convert.test.ts`.
  Hecho en E1: el traductor escribe cada escritura con «Preguntar» y pasa el documento por `lowerYes`, y las pruebas
  cubren cada camino por el que una celda de lo traducido podría decir «Sí»: un `permission` entre los argumentos del
  plan (se dice como sin sitio, nunca es un parámetro), los argumentos de una pieza o de «Acción de Boni» (datos para
  el código de Boni, sin celda), un turno, un flujo programado, cada versión; y su ejecución propone. Lo que contesta
  el código de Boni llega a la escritura marcado como de fuera (`automation-before.test.ts`). Hecho en S1: la
  conversión pasa cada versión por `lowerYes` otra vez (`convert.test.ts`), y el puerto del servidor decide las piezas
  como el fondo de hoy (`boni.test.ts`). Hecho en C1c: la prueba diferencial corre los mismos planes de un turno en
  los dos motores, sobre dos almacenes sembrados igual, y compara cada llamada a `decide` y su respuesta, reducidas a
  lo que leen sus reglas (la acción y su efecto, la integridad de los argumentos y del control, las filas, el
  origen); el origen nunca es `automation`, y lo que deja cada turno (estado, propuestas, filas) es lo mismo
  (`apps/server/src/automations/turn.test.ts`). Encontró que una respuesta de texto con valores se traducía como
  texto con `{{ }}` escrito: ahora es una expresión. Hecho en C1d: la misma prueba con un turno que busca y modifica
  la primera fila, y con uno que modifica por un id escrito: la misma decisión y la misma regla; un flujo que
  busca y modifica cada fila pide las mismas escrituras, con P28 donde antes P7 (la fila de arriba).
  Desde el diseño de la tarea 184 (§5.18): qué compara la prueba en cada clase de turno, la lista cerrada de sus
  diferencias toleradas y cómo sigue comparando cuando el motor de antes ya no está son AU-265.
- **AU-183** (F14c, hecho) · El código se analiza sin ejecutarlo, y lo que dice el análisis se cumple. Boni lee
  el código con el mismo lector que la validación y el editor (`readCode`, `javascript.ts`) y sabe cada colección que
  puede cambiar y cómo (crear, modificar, eliminar), esté donde esté la llamada: en un `if`, en un bucle, en una
  función. Al ejecutar, el motor solo acepta una petición si el análisis del código guardado encontró esa colección
  con esa acción; una que llegó de otro modo (lo que un lector no puede seguir) hace fallar el paso y no se guarda
  nada. Lo que el análisis dice es así el máximo de lo que el código puede cambiar: lo lee la persona; la barrera es
  la puerta, que comprueba la conexión y la política en cada petición.
  En la F14c: para que el análisis sea exacto, `$col('Nombre')` solo vale llamado en seguida por uno de sus métodos y
  con su nombre escrito: `$col('Gastos').update(…)`. Guardar `$col('Gastos')` en una variable, pasarlo, devolverlo,
  o llamar a un método por un nombre calculado (`$col('Gastos')[accion](…)`) no pasa la validación
  (`code.colUse`), y el aviso dice cómo: «Llama a `$col('Gastos').update(…)` directamente». Vale igual para leer:
  una sola manera de usar `$col`. El servidor vuelve a leer el código guardado en cada ejecución, nunca se fía de lo
  que diga la caja ni el navegador; la caja recibe con el trabajo lo que el análisis encontró y su `$col` solo tiene
  esos métodos de guardar; y el motor lo comprueba otra vez con cada petición que vuelve. El máximo es por colección y
  acción, no por línea.
  Hecho en W1: `readCode` encuentra cada llamada que pide guardar, esté donde esté (`readWrites` da esa parte),
  `grantsOf` da un par por colección y acción, y `$col` usado de otra forma es `code.colUse`, con su porqué: guardado
  o pasado («kept»), un método por un nombre calculado («computed») o uno que no tiene («unknown»). Hecho en W2: la
  caja recibe con el trabajo lo que el análisis encontró y su `$col` solo tiene esos métodos; el motor rechaza una
  petición que el análisis no vio (`code.write.unseen`); y `code.colUse` y `code.write.notAllowed` están en
  `CODE_PROBLEMS` (A-34).
  Hecho en P1: `code.colUse` (con cada porqué), `code.write.notAllowed` y `code.write.unseen` tienen sus palabras en
  los dos idiomas, con las de los demás problemas y fallos del código (`words.ts`, `words.test.ts`).
- **AU-184** (F14c, hecho) · Las expresiones nunca guardan. En un `{{ }}` no hay `$col` (AU-22, AU-46): una
  expresión que lo usa, para leer o para guardar, no pasa la validación (`code.readInExpression`), y una petición en
  la respuesta de una evaluación de expresiones hace fallar el paso sin guardar nada.
  Hecho en W1: `{{ $col(…) }}` es `code.readInExpression`, para leer y para guardar, y el análisis no le da ninguna
  petición. Hecho en W2: una petición en la respuesta de una evaluación de expresiones hace fallar el paso
  (`code.write.unseen`) sin guardar nada.
- **AU-185** (F14c, hecho) · Lo que guarda un código es un cambio de su paso, como el de un «Colección»: lleva
  la ejecución, la versión y el paso, y la etiqueta de lo que la evaluación recibió (AU-169), así que lo que viene
  de fuera queda en el almacén como de fuera (AU-170); se propone si su celda dice «Preguntar» y se guarda si dice
  «Sí» (decisión 11 del §10, 2026-11-16; hasta entonces lo de fuera se proponía siempre, P4). Lo que evita que una escritura de una
  automatización la vuelva a iniciar (AU-113, F18) vale igual para estas, porque van por el mismo camino (hecho en
  la F18: `changes.test.ts`, «AU-113 AU-185 · …»).
  Hecho en W2: cada cambio lleva la versión, el paso y la etiqueta de lo que la evaluación recibió, y con algo de
  fuera se propone.
  Hecho en S1-c: en el almacén de verdad, cada operación del cambio lleva la ejecución en el registro, y un valor de
  fuera queda guardado como de fuera y se lee otra vez de fuera (AU-170): a mano, la política lo deja guardar (P25), y
  no se propone. Falta: la propuesta de P4 sobre el servidor real, que necesita una ejecución que empiece sola (F14d,
  AU-167); lo de AU-113 (F18).
  Desde la decisión 11 (2026-11-16): esa propuesta de P4 ya no es lo que falta. En su lugar, la F14d prueba sobre
  el servidor real que con «Sí» se guarda con su etiqueta y con «Preguntar» se propone, empiece como empiece
  (AU-167, AU-195).
  Hecho en S3 de la F14d: sobre el servidor, con una ejecución a mano y otra a su hora, lo de fuera de un código se
  guarda con su etiqueta con «Sí» y se propone con «Preguntar» (`proposal.test.ts`). Lo de AU-113 está hecho en la F18.

Lo que cambia, regla por regla:

| Regla | Hoy | Con esto |
|---|---|---|
| Código libre (`docs/flujos.md` §6, decisión 3) | «Nunca JavaScript libre en un nodo» | JavaScript en la caja, que lee por conexiones y, si la conexión lo permite, pide guardar: lo guarda el motor, solo lo que el análisis del código vio (AU-176, AU-183; decidido el 2026-11-16) |
| P7, segundo plano | Solo lee y propone | Una versión publicada escribe con Deshacer lo que su celda deja con «Sí», también lo de fuera, con su etiqueta (decisiones 5 y 11); el segundo plano de antes sigue proponiendo |
| P4 y P15, lo de fuera | Se propone siempre | Se guarda, con su etiqueta, lo que escribe un paso de una versión publicada con el «Sí» del dueño (P28, decisión 11); en todo lo demás, y para el asistente, como hoy |
| P5, eliminar | Se confirma siempre | Lo que una versión publicada manda a la papelera con el «Sí» del dueño para esa colección no pregunta (AU-186); lo que el dueño acepta en la propuesta de una ejecución no se confirma otra vez (AU-193); todo lo demás, como hoy |
| P28 (nueva) y P11 | No hay origen «automatización»; más de 20 escrituras en una ejecución se confirman | Una fila para toda ejecución de una versión publicada, la inicie quien la inicie (AU-167, AU-195), cuyo tope de escrituras es el límite de la ejecución (AU-17) |
| D-44 | Un flujo no ejecuta otro | Llama a otra si esta lo permite; tres niveles, sin ciclos (decisión 3) |
| P26 y P27, el chat de una página | Una lista fija de cinco acciones | Las conexiones del «Agente»; escribir sigue preguntando salvo un valor de su página |
| I-26 | El lienzo se ordena solo; nada se coloca | El sitio se guarda aparte; Boni coloca lo que no tiene sitio (decisión 2) |
| D-52 | «Función» + «Aplicar cambios» | «Código» + «Colección»; lo que va a la Bandeja sigue yendo junto (decisión 4) |

**¿Aguanta?** Lo que puede salir mal, dicho antes:

1. *Las etiquetas por el código son más gruesas.* Lo calculado a partir de una mezcla lleva la peor etiqueta de
   toda la mezcla. Mezclar algo de fuera con lo propio hará que se proponga más de lo estrictamente necesario
   donde lo de fuera se propone: con «Preguntar» en la celda y, fuera de una automatización, siempre. Con «Sí» en
   una versión publicada se guarda (decisión 11 del §10) y queda marcado entero como de fuera. Es el lado seguro,
   y las citas sencillas, que son la mayoría, no lo sufren.
2. *Las rondas del agente son nuevas.* Hoy el modelo que planifica no ve datos entre un plan y otro. Para que «la IA
   decida cómo leer» tiene que ver lo que leyó. Solo verá lo que el código de exposición que ya existe deja ver a
   un planificador, y cada ronda cuenta contra el tope. Es la parte que pide más pruebas de la F15.
3. *El coste de evaluar por fila en la caja.* Miles de filas por una expresión es mucho ir y venir. Se manda por
   tandas y se mide con 3.000 filas antes de salir (AU-38). Si no da, las citas sencillas (que resuelve el servidor
   sin caja) ya cubren lo corriente y el JavaScript queda para «Código».
4. *Que el código pida datos a mitad de camino.* `$col(…)` dentro de la caja necesita que el intérprete espere al
   servidor, y la caja de hoy contesta una vez por petición con un intérprete que no sabe esperar. Primera opción:
   **repetir la evaluación con lo ya leído**. La caja se para en la primera lectura que no tiene (una parada que el
   código no puede atrapar) y dice cuál; el servidor la hace, comprobando la conexión, y vuelve a llamar con lo
   leído. Como el código no tiene reloj ni azar propios (AU-34), repetir da lo mismo. No cambia el intérprete ni
   abre un camino de la caja hacia fuera. Lo que cuesta: una vuelta por cada lectura distinta, así que leer fila a
   fila dentro de un bucle sale caro; hay un tope de lecturas por evaluación y el aviso dice cómo evitarlo («lee la
   colección una vez con `find` y busca en ella»). Si al medir con 3.000 filas no da, la segunda: el intérprete con
   pausas, que espera de verdad a cada lectura a cambio de otra versión del intérprete, más lenta, y de un protocolo
   de ida y vuelta con la caja. Se mide al empezar la F14c.
5. *El tamaño.* El editor de hoy son unas 7.000 líneas y el motor unas 18.000. Se rehace el editor entero y, del
   motor, el reparto de pasos y el modelo de datos; el camino vigilado de cada llamada (política, etiquetas,
   diario) se reutiliza. Los dos motores conviven de la F14 a la F16; si la F16 se alarga, conviven más tiempo.

## 7. Qué cambia en el código (cuando toque)

- **`packages/automations`** (nuevo): el formato y su validación, el grafo, el núcleo puro del motor (qué paso se
  decide, con los efectos inyectados), el catálogo de tipos de paso (parámetros, «por fila» o «con todas», si lee o
  escribe) y el análisis de lo que cita una expresión.
- **`packages/sandbox` y `apps/sandbox`**: protocolo 2: evaluar expresiones y código por tandas de filas, las
  lecturas `$col` que la caja pide y el servidor hace (riesgo 4 del §6), la consola recogida, `$now` y el azar
  fijados por ejecución.
- **`apps/server/src/automations/`**: las tablas (`automations`, `automation_drafts`, `automation_layout`,
  `automation_tests`, `automation_test_rows`, `automation_pins`, `automation_runs`, `automation_steps`, en el almacén
  del usuario: D-02), las rutas (todas en `routes.ts` y en la lista de acciones), el que ejecuta (política, diario,
  lectores, caja), los disparadores, el planificador de horas y la conversión de los flujos de antes.
  La F14b trae las cinco primeras tablas (`packages/store/src/automations.ts`: la automatización, su borrador con su
  `rev`, el sitio de sus cajas y la última prueba de cada paso, con sus filas aparte y de 50 en 50), las rutas del
  borrador y de probar (`automations/routes.ts`, cada una con su acción), las `Collections` de verdad sobre el
  almacén y la `Policy` de verdad sobre `decide`. Nada de ello pasa por el registro de operaciones: el borrador lo
  deshace el editor (AU-68), «Eliminar» se deshace desde su aviso (AU-62) y una prueba no escribe (AU-90).
  La F14d trae las demás (`automation_versions`, `automation_runs`, `automation_steps` con sus filas aparte,
  `automation_pins`) y, en `automations`, cuál versión corre, si está encendida y sus horas; tampoco pasan por el
  registro de operaciones, por el que sí pasa todo lo que una ejecución escribe en las colecciones, con su
  ejecución (AU-18). Sus rutas, todas bajo `/api/agent/automations/:id` y cada una con su acción: `publish` (leer lo
  que enseña «Publicar», y publicar), `versions` (la lista, una, volver a una), `enabled`, `run`, `runs` (la lista,
  una, las filas de un paso, deshacerla, reintentarla), `pins` y, en la lista, las eliminadas. Lo puro está en
  `packages/automations` (`versions.ts`: `diffAutomations`, `publishChecks`, `abilities`; `AUTOMATION_LIMITS` y su
  comprobación en el motor; `lowerYes`); el planificador usa `dueSlot` y `graceOf` de `flowScheduler.ts` (la segunda
  hoy no se exporta: pasa a exportarse).
- **`packages/agent`**: `decide` conoce el origen «automatización» y comprueba la conexión; el camino vigilado de
  una llamada queda disponible para los pasos; las rondas del «Agente»; en la F16, la traducción de un plan a pasos.
  En la F14d: el origen `automation` y su fila P28 (AU-167), y la llamada que dice si la versión publicada lleva el
  «Sí» de esa colección y esa acción (AU-186, decisión 11 del §10). La conexión la sigue comprobando el motor (AU-176) hasta que el «Agente» la necesite
  en `decide` (F15).
- **`packages/views`**: el filtro (`FilterItem`) admite una expresión como valor y es el modelo de condiciones de
  todos los pasos; los bloques de página ganan nombre, eventos y «De una automatización».
- **`apps/boni-web/src/automations/`**: la lista, el lienzo (con `@xyflow/react`, que ya está), el panel de añadir,
  la vista del paso, las ejecuciones. El editor de código es CodeMirror 6 (nuevo, MIT).
  La F14b pone ahí la lógica sin pantalla (el estado del editor, los cambios del grafo, el sitio de las cajas, las
  citas, las filas del panel y las palabras) y, encima, sus componentes. La app importa `@boni/automations`: el
  catálogo y la validación son el mismo código en la app y en el servidor. De lo de hoy se extiende la página de la
  colección «Flujos» (la lista y su mapa: `AutomationsView.tsx`, `BoniMap.tsx`) y se reutilizan el filtro de las vistas
  (AU-81), el panel lateral, los menús y `@xyflow/react`; el editor de hoy se queda, sin tocar, para los flujos de
  antes (AU-151).
- **Fuera en la F16**: `FlowEditor.tsx`, `FlowStepPanel.tsx`, `ExprField.tsx`, `flowLayout.ts`, `flowEdit.ts` y el
  intérprete de listas para lo guardado. `BoniMap.tsx` se adapta: el mapa se queda.
- **Las apps**: las rutas nuevas entran en `Net.kt` de Android y en `paths.cjs` del escritorio. Las de la F14b
  están bajo `/api/agent/automations`, que los dos ya dejan pasar: no cambian.
- **En la F15** (los nombres son propuestas; el constructor los cambia si el código pide otros y lo dice en su PR):
  - `packages/automations`: los tipos de paso nuevos en el catálogo («Agente», los cuatro lectores, «Preguntar»,
    «Avisar», «Responder»); el `limit` de cada acción de escribir y los límites de AU-48 en `insideConnection`; las
    llamadas a modelos contadas en el motor; la ejecución que espera y sigue; `byAgent` en `abilities`. El motor
    llama a los modelos por un puerto que recibe (`RunDeps.ai`: planificar una ronda, llamar a un lector), así que
    este paquete sigue sin importar ningún proveedor (A-02) y sus pruebas corren con un modelo de guion.
  - `packages/agent`: las rondas (`rounds.ts`), sobre `validatePlan`, `checkPlan`, `toPlannerView` y los lectores;
    en `decide`, la tabla de AU-204 en `byAutomation` y P29 (AU-205), con la conexión puesta en la llamada por el
    servidor, leída de la versión guardada, como hoy va el `scope` del chat (P26).
  - `apps/server`: `modelChoices(cuenta, uso)` en `models.ts`, de la que `plannerChoices` pasa a ser un caso;
    `automations/ai.ts` (el puerto de verdad: proveedores, presupuesto, la conexión y el «Sí» leídos de la versión
    guardada); las ejecuciones que esperan (su estado, lo que guardan, el límite de espera en el planificador de
    horas) y sus tarjetas, sobre `proposals`; `automations/learning.ts` (las señales, la cuenta, la sugerencia y la
    pausa), sobre las decisiones que ya guarda `docs/fiabilidad.md`; y la prueba de la tarea 144 (AU-161, AU-205),
    que se cierra con ese PR.
  - `apps/boni-web/src/automations/`: la vista del «Agente» (la tabla de conexiones de siempre, con sus límites por
    acción), «Modelo», «Lo que hizo», las vistas de los otros pasos, «Esperando» en «Ejecuciones» y la cuenta bajo la
    celda; en la Bandeja, la tarjeta de «Preguntar». Las rutas siguen bajo `/api/agent/automations`: `Net.kt` y
    `paths.cjs` no cambian, salvo que contestar una pregunta pida una ruta de la Bandeja que no exista.
- **En la F16** (los nombres son propuestas; el constructor los cambia si el código pide otros y lo dice en su PR):
  - `packages/agent`: `planToAutomation` (un plan y su disparador a un documento, con la tabla de AU-223, sin
    importar `@boni/automations` más que por su formato); `turn`, `dryRun` y `background` como entradas que traducen
    y llaman al motor nuevo por un puerto; la prueba diferencial de `decide` (AU-230). `validatePlan`, `checkPlan`,
    los lectores y `rounds.ts` no cambian.
  - `packages/automations`: la categoría «Boni» en el catálogo (las piezas, «Acción de Boni», «Lector de Boni»), los
    disparadores de AU-220 y «Mensaje de chat», «Se ve como» en «Responder» y las respuestas nuevas de «Preguntar».
    El motor llama a lo de Boni por un puerto que recibe (`RunDeps.boni`), como a los modelos: el paquete sigue sin
    importar ninguna app (A-02) y sus pruebas corren con un puerto de guion.
  - `packages/store`: una migración que convierte (`flows` y `flow_drafts` a `automations`, `automation_versions`
    y `automation_drafts`, con el autor y la marca «Convertida») y otra, por tandas, para las filas «De antes» de
    `automation_runs`. Ninguna borra.
  - `apps/server`: `automations/convert.ts` (la conversión y su informe en seco), `automations/boni.ts` (el puerto
    de verdad sobre `pieces.ts` y `mail.ts`, las cuatro de Boni y sus versiones), `automations/chat.ts` (el chat de
    página sobre `pageChat.ts`); `mail.ts`, `learning.ts`, `models.ts`, `buttons.ts` y `agent.ts` pasan a
    `runPublished`; `mcp.ts` gana `automations_*` y deja `flows_*` como alias; al final se van `flowScheduler.ts`,
    el catálogo de `flows.ts` y sus rutas.
  - `apps/boni-web`: los pasos de «Boni» en el lienzo (su panel, «De: Boni», «Volver al de Boni»), el aviso de la
    conversión con «Lo que cambia», «Convertida» en «Versiones», «Volver al formato anterior», el panel del bloque
    «Chat» y la tarjeta de una propuesta de automatización en la conversación; al final se va el editor de antes.
    Cada PR que la toca lleva su versión de escritorio (I-05).
  - `apps/boni-android` y `apps/boni-desktop`: `Net.kt` y `paths.cjs` no cambian (ya dejan pasar `api/agent` entero;
  AU-229).

## 8. Fases

Cada fase es una tarea de la cola, con una sesión propia en su árbol de trabajo. El primer PR de cada fase trae una
prueba pendiente por cada punto AU suyo (tarea 66, medida B), y antes de darla por hecha un agente que no la
construyó compara el §5 con el cambio, punto por punto (`docs/agents/conformance.md`). Decidido el 2026-11-15: para estas
sesiones vale Fable o mucho esfuerzo; se usa Fable para abrir cada fase y para lo difícil, y Opus alto para construir.

El estado de cada fase está en la columna «Estado» de la tabla (pendiente, en curso desde su primer PR, en main,
hecha) y el de cada punto, en su etiqueta: `(F14a, pendiente)`, y después `en parte` (el punto dice qué falta),
`hecho` o `descartado` (dice por qué). `make check` los compara con las pruebas (T-10, `scripts/design-rules.mjs`):
un punto «hecho» o «en parte» sin una prueba que corra con su número en el nombre falla, una fase «en main» o
«hecha» con un punto «pendiente» falla, y una fase «en curso» con un punto sin prueba, pendiente o no, también.
`make rules` dice lo que queda de cada fase.

| Fase | Qué | Criterio de hecho (lo que verá el dueño) | Estado |
|---|---|---|---|
| Antes | El resumen de la mañana que falla: el lector reintenta con la entrada acortada (AU-59, en el motor de hoy) | El resumen llega tres mañanas seguidas | en main |
| **F14a** El motor | El formato, la validación, el motor de filas, las citas sencillas, el disparador «Disparado por el usuario» y los pasos de Datos, Transformar y Lógica, con sus pruebas. Sin pantalla | Nada en la app. Una automatización con solo esos pasos («Disparado por el usuario» → «Buscar gastos» → «Agrupar» por categoría → «Si» → «Crear una fila») corre en una prueba con 3.000 filas, dos veces igual, con sus tiempos medidos | en main |
| **F14b** El lienzo | La sección «Automatizaciones», el lienzo, añadir un paso, la vista del paso, citar un campo arrastrándolo, «Probar» y «Probar paso», el borrador que se guarda solo, el sitio de las cajas | Crea «Buscar gastos» → «Filtrar» → «Si» arrastrando, abre cada paso, ve lo que entra y sale, y ningún paso le enseña más de siete cosas. Aún no se publica nada: sus flujos de hoy siguen corriendo como están | en main |
| **F14c** JavaScript | JavaScript en las expresiones, «Código», conexiones con sus límites, «Consola»; el código que guarda por su conexión, con su análisis (decidido el 2026-11-16) | Escribe el código del §5.4, lo prueba y ve su `console.log`; citar una colección sin conectar le dice cómo arreglarlo; un código que guarda lo dice en su tarjeta y en su conexión, «Probar» enseña lo que guardaría, y sin permiso le dice cómo arreglarlo | en main |
| **F14d** Publicar | Publicar y versiones, encender y «Ejecutar», «Ejecuciones», «Fijar», «Programada», los ajustes y topes de la automatización, la regla de segundo plano para lo que no es de modelo | Publica una programada que crea una fila cada mañana, la ve en «Ejecuciones» y la deshace desde ahí. Desde la F14c: «Publicar» dice lo que cada «Código» puede cambiar antes de que corra solo, y lo que pide con «Preguntar» llega a la Bandeja como una propuesta (AU-174, AU-182). Desde el 2026-11-16: lo que no pregunta (AU-186, que cambia la fila P5 para una automatización), «Eliminar filas» con «Sí» (AU-187), un «Sí» solo de su mano (AU-188) y «sin preguntar» en «Lo que podrá hacer» (AU-189). Desde su diseño (tarea 128): quién inicia una ejecución y con qué origen (AU-195), la propuesta de una ejecución (AU-193), el interruptor (AU-194), una eliminada se recupera (AU-191), una interrumpida no se repite sola (AU-190) y cambiar el nombre de una colección no rompe lo publicado (AU-192). Desde la decisión 11 (2026-11-16): quién la inicia no cambia lo que guarda, y con «Sí» guarda también lo que viene de fuera, con su etiqueta (AU-186, AU-167, AU-195, AU-170) Salvo, en la cola (la revisión de la fase, P3b-2): con el límite subido, 3.000 filas en una transacción y su deshacer (AU-17, AU-18, tarea 137) | en main |
| **F15** La IA | «Agente» con conexiones y límites, los otros pasos de IA, «Preguntar», «Avisar», «Responder» | Monta el «Analista» del ejemplo: lee Gastos y Categorías, propone una nota; quitarle «Leer» de Gastos hace que diga que no puede; ve cada lectura en el registro. Desde la F14c: el código dentro de un paso de IA («Las hace este código», «Herramientas de código»: AU-51, AU-58) tiene los mismos permisos y el mismo análisis que un «Código» (AU-176, AU-183); los límites de cada acción (AU-48) valen para los dos. Desde el 2026-11-16: la tabla del «Agente» es la de «Código», y eliminar también puede ser «Sí» (AU-41, AU-186); el dueño lo limita con las celdas, los límites de la conexión y los de cada acción. La F15 abre con el diseño de lo que Boni aprende de sus respuestas, fuera de las automatizaciones (decisión 10 del §10). Desde su diseño (tarea 129): lo que guarda un paso de IA es la tabla de AU-204, y un «Agente» con «Sí» guarda también lo que modifica o elimina con algo de fuera, dentro de su conexión y de «Como mucho» (decisión 16); la conexión de un paso de IA la comprueba también la política (AU-205), con la prueba de la tarea 144; las llamadas a modelos se cuentan (AU-206); un «Preguntar» espera en la Bandeja sin parar las ejecuciones siguientes (AU-203); y lo que Boni aprende es el §5.15: cuenta, sugiere y vuelve a preguntar, y nunca pone un «Sí». Revisión de la fase (2026-12-04, tarea 129; `docs/agents/conformance.md`): lo que le falta a cada regla «en parte» lo dice su punto. Desde el 2026-12-24, la prueba del «Analista» corre en la app de escritorio con un modelo de guion (AU-198), y de la fase quedan dos cosas: el tiempo de un modelo de verdad por lote, que se mide a mano (AU-57), y ver el aviso del móvil en una prueba (AU-247) | en curso |
| **F16** Lo de antes | Sus flujos y los de Boni convertidos; el chat de página como automatización; el editor y el motor viejos, fuera; el MCP | «Leer correo» abre en el lienzo nuevo con sus piezas y sigue leyendo el correo igual; no queda ningún «formato anterior». Desde su diseño (tarea 130): cada cosa del lenguaje de planes tiene su paso (AU-223) y convertida hace lo mismo (AU-224); la conversión pasa una vez, se ve en un aviso con «Lo que cambia» y se vuelve atrás por automatización mientras el motor de antes existe (AU-225); lo que escribía un flujo nace en «Preguntar» (AU-230, decisión 13); las cuatro de Boni son automatizaciones «De: Boni» con sus piezas como pasos (AU-127, AU-221); el correo se rehace como una automatización que se lee y se cambia paso a paso (§5.17, AU-249 a AU-255); el turno corre en el motor nuevo con las mismas decisiones (AU-143); el motor y el editor de antes se quitan los últimos (AU-228, AU-152); y el revisor que necesita un modelo entra aquí (AU-211). Revisión de la fase (2026-12-03, tarea 130; `docs/agents/conformance.md`): el criterio aún no se cumple. Hay 8 de 27 puntos hechos; AU-137 volvió a «en parte» (su prueba en la app era `test.fixme`) y AU-254 pasa a «hecho». Queda, en la cola: AU-152, el motor y el editor de antes, cuando el dueño diga que las convertidas valen, y con él «ningún formato anterior»; los planes de turno que siguen en el motor de antes (AU-143, tarea 184); la tarjeta en la conversación del asistente (AU-222, hecha con AU-142 el 2026-12-24); un ejemplo o filas para un «Agente» (AU-211, lo único suyo que falta desde el 2026-12-24, cuando AU-127, AU-137 y AU-227 pasan a «hecho»); la versión nueva de Boni para las dibujadas (AU-221, hecha después en el PR del correo de la tarea 187); `trustedAuthserv`, sin el que «Solo conocidos» nunca es cierto (AU-250, hecho después en ese PR: «Autenticación» en Ajustes › Correo); la diferencial entera (AU-224); `zip` y la lista cerrada de lo que no tiene paso (AU-223); `flow_drafts` (AU-225); y lo que dice cada punto en su «Revisión de la fase». Desde el diseño de la tarea 184 (2026-12-04, §5.18): lo que falta para que todo turno corra en el motor nuevo son AU-256 a AU-266, en seis PR, y AU-152 no empieza hasta que se cumple AU-266. Desde AU-267 (2026-12-24) solo el ensayo corre en el motor de antes (AU-261), y el mismo día, después, ninguno: el ensayo, el rechazo de `checkPlan` (AU-262) y los resultados fijos (AU-265) están hechos, y quedan las condiciones de AU-266. El dueño decide qué vale entre AU-150 y AU-225/AU-228 para lo que no se puede convertir | en curso |
| **F17** Páginas | Nombres de bloques, eventos, quién puede iniciarla («Páginas»), pasos de «Página», bloques con datos de una automatización, el menú de fila | En una página, un botón «Calcular» toma el mes y la categoría de dos controles y pinta una gráfica con lo que calcula una automatización; otro, «Explicar», se los pasa a un «Agente» y su respuesta sale en un texto de la página. Desde el primer PR (tarea 87, 2026-12-24) el criterio se cumple. Desde el segundo PR (2026-12-24), un control que cambia o la página que se abre también la inician (AU-131), y «Leer valores» y «Poner valor» trabajan con los controles (AU-134). Desde el tercero (2026-12-24): «Abrir página» y las páginas en el Mapa (AU-134), el nombre de un bloque puesto a mano (AU-130), los bloques con datos de una automatización (AU-135) y el menú de una fila (AU-138). `$page` se deja fuera, con su porqué (AU-132), y el registro único lo leen ya las pantallas (AU-139); el asistente y el MCP, desde la F18 | en main |
| **F18** Más maneras | «Cuando cambia una colección» con sus topes, «Al subir un archivo», «Falla una automatización», «Llamar automatización», «Esperar», «Por tandas» | Los dos ejemplos de la tarea 88: el aviso por un movimiento grande llega una vez, y marcar hecha una tarea que se repite crea la siguiente con Deshacer; un ciclo no se puede publicar. Desde el primer PR (tarea 88, 2026-12-24): «Llamar automatización» y «Devolver», «Falla una automatización», «Esperar» y «Por tandas» (AU-112, AU-116, AU-118, AU-119), así que un ciclo ya no se puede publicar. Desde el segundo PR (2026-12-24), el asistente ejecuta las que lo permiten (AU-142) y él y el MCP leen la lista única de lo que las inicia (AU-139). Desde el tercero (2026-12-24): «Cuando cambia una colección» (AU-113) y «Al subir un archivo» (AU-117), así que los dos ejemplos de la tarea 88 se cumplen | en main |
| **F19** Lo demás | Paquetes (tarea 89), «Pedir a Boni», «Escribir con IA», plantillas, funciones guardadas | Pide en el editor «añade un aviso si se pasa del presupuesto» y acepta el cambio marcado paso a paso. Desde el primer PR (tarea 89, 2026-12-24): plantillas y funciones guardadas (AU-146, AU-147). Desde el segundo PR (2026-12-24): los paquetes (AU-145), y Ajustes → Extensiones ya no está. Desde el tercero (2026-12-30): «Pedir a Boni» y «Escribir con IA» (AU-141, AU-39), probados con un modelo de verdad. Queda la conciliación como paquete, que espera su comprobación sobre una copia de los datos del dueño | en curso |
| **FM** Modelos | «Modelos» sin usos (§5.16): una lista de modelos cargados, etiquetas, «De la cuenta», una evaluación por modelo, el «Modelo» de un paso con un modelo o una etiqueta, y el cambio desde los cuatro usos sin perder nada | En Ajustes → Modelos ve sus modelos de hoy en una lista, sin usos; pone «Barato» a dos, la elige en un «Clasificar» y «Lo que hizo» dice cuál contestó; su chat y sus automatizaciones siguen con el mismo modelo que antes. Revisión de la fase (2026-12-04, tarea 154; `docs/agents/conformance.md`): todo su código está; 12 de 14 puntos hechos. Salvo, de otras fases: que las propuestas de «Pedir a Boni» pasen por `keepOwnModels` (AU-243, con AU-141 en la F19); con qué modelo revisa la «Revisora» (AU-245) se terminó en la tarea 412 | en main |

El lienzo (F14b) se enseña al dueño en cuanto se puede tocar, antes de seguir: si la forma no le vale, se cambia ahí y
no cuatro fases después.

Lo que sale fuera (peticiones HTTP, webhooks, credenciales, enviar un correo) no está en estas fases (decisión 9 del
§10): irá después, en una fase propia (F20), con su diseño antes.

Las tareas de la cola (2026-11-15): «Antes» es la 124; la F14a, la 125; la F14b, la 126; la F14c, la 127; la F14d,
la 128; la F15, la 129; la F16, la 130; la F17, lo abierto de la 87; la F18, la 88; la F19, la 89.

La FM (2026-11-18) se diseñó en la tarea 154 y no sigue el orden de las otras: su primer PR (M1, §5.16) tiene que
estar en `main` antes de la conversión de la F16, y el segundo, antes de su despliegue.

## 9. La cola, adaptada

Decidido el 2026-11-15 (decisión 8 del §10) y aplicado a la cola ese día.

| Tarea | Qué le pasa |
|---|---|
| **103** La explicación de los flujos | Se cierra con este documento. Sus decisiones: la 1 la decide la petición del §1; la 2 es la decisión 5 de aquí; la 3 queda en 3a (AU-127); la 4 es el «Antes» del §8; la 5 y la 7 son este apartado; la 6 (los destinos de la Decisora) es la decisión 20 de aquí |
| **61** Flujos F1–F6 | Se cierra: lo sustituyen la F14 y la F16. Lo que no se probó con sus datos (el resumen de las 8) va en «Antes» |
| **70** El editor con control | Se cierra. Lo abierto pasa a la F14b: el «+» en una flecha (AU-65), los valores de salida tras probar (AU-72) |
| **63** Lo que los diseños piden y no está | Cinco puntos suyos pasan a las fases: el 3 (los valores de salida tras «Probar») y el 4 («+» en una flecha), a la F14b; el 11 (código propio como paso), a la F14c; el 13 (probar por el MCP), a la F16; el 14 (en el teléfono, ver y ejecutar), a la F14b y la F14d. Se queda abierta solo con el 8 (proponer «Solo») y el 17 (la tarjeta «¿Lo recuerdo?»), que no son de automatizaciones |
| **83** Lo de Boni, a la vista | Se cierra. Lo abierto pasa a la F15 (preguntas por paso, la Bandeja como paso) y a la F16 (comparar con la versión que corre, «Conversación» como automatización, la flecha «avisa»). Sus dos fallos (una prueba titulada «Ejecución»; la columna «Disparador» sin traducir) mueren con AU-99 y AU-61 |
| **93** El paso «Función» | Se cierra: «Código» + «Colección» (F14c). La colección «Funciones» y sus pruebas guardadas pasan a la F19; contestar preguntas, a la F15; la tarjeta al subir un extracto, a la F18 |
| **88** Disparadores por cambios | Es la F18, con su criterio y sus topes |
| **89** Paquetes | Es la F19: un paquete lleva automatizaciones, colecciones, páginas y funciones |
| **87** Páginas conectadas | Lo hecho se queda. Lo abierto es la F17, con su criterio ampliado |
| **95** Una lista de acciones | Sigue, más pequeña: las rutas de flujos y `press` se rehacen en F14–F17 ya dentro de la lista (AU-19, AU-168); le quedan las de páginas, Bandeja, esquema, correo y extensiones |
| **104** Resaltar lo que cambió una escritura | Sigue, después de la F15: cada ejecución ya sabe qué filas tocó (AU-18), que es lo que le faltaba |
| **11** El Diseñador de páginas | Se aplaza a después de la F17 y se reescribe: será un «Agente» con los pasos de «Página» |
| **66** Diseños con puntos numerados | Sale del bloque. Este diseño ya está escrito así; la comprobación en `make check` se construye con la F14a |
| **94**, **81**, **4b** | No son de este bloque. «Traer del banco» (4b) será una automatización de un paquete cuando toque; como sale fuera, espera a la F20 (decisión 9) |

Tareas nuevas (2026-11-15), cada una con su criterio del §8 en la primera línea: la 124 («Antes») y las 125 a 130
(F14a, F14b, F14c, F14d, F15 y F16). La F17 es lo abierto de la 87; la F18, la 88; la F19, la 89.

**Orden**: «Antes» → F14a → F14b (el dueño prueba el lienzo) → F14c → F14d → F15 → F16 → F17 → F18 → F19.

## 10. Decisiones

**Decididas el 2026-11-15: las recomendadas.** En las nueve vale la recomendada; la otra se queda escrita para
que conste lo que se descartó.

Cada una con lo que se vería al final. Las cinco primeras deshacen o cambian algo que ya estaba decidido.

1. **JavaScript libre.** El 2026-11-05 se decidió que el código solo entraba como funciones de extensión («nunca
   JavaScript libre en un nodo»). La petición del §1 pide lo contrario, así que se da por decidido; va aquí para que conste.
   - Recomendada: **sí, en la caja**. En cualquier parámetro, `{{ $json.importe * 1.21 }}`; en un paso «Código»,
     el ejemplo del §5.4. ~~No puede escribir~~ ni salir a la red, y lo que calcula hereda de dónde vienen sus datos.
   - La otra: solo pasos visuales y funciones cerradas. Sumar los gastos por categoría sería un paso «Agrupar»; lo
     que no tenga paso no se puede hacer.
   - **Cambiada el 2026-11-16**: el código puede cambiar las filas, pero solo si la conexión con la colección tiene
     permiso para ello, y si puede modificar los datos originales de alguna forma, la interfaz lo
     indica claramente. Sigue sin red y sin ficheros, y la caja sigue sin camino al almacén; lo que
     cambia es que un «Código» puede **pedir** guardar por una conexión que le da permiso, y el motor lo guarda con la
     política (AU-172 a AU-185). Las expresiones `{{ }}` siguen sin guardar nada (AU-184).

2. **El sitio de las cajas.** El 2026-11-05 se pidió que el lienzo se ordenara solo y nada se guardara, porque «Leer
   correo» se abría amontonado y mover una caja encendía «Guardar».
   - Recomendada: **se colocan a mano y se guardan aparte**. Arrastra una caja y se queda; no enciende «Publicar»
     ni hace versión; una caja nueva la coloca Boni; «Ordenar» lo recoloca todo. Como n8n, sin sus dos molestias.
   - La otra: como hoy, siempre ordenado solo. No se puede poner un paso donde se quiere ni agrupar a ojo.

3. **Una automatización llama a otra.** El 2026-11-05 se eligió que un flujo no ejecutara otro (D-44).
   - Recomendada: **sí, si la llamada lo permite**. «Sumar gastos del mes» marca «La pueden iniciar: otras
     automatizaciones»; «Resumen semanal» y el botón «Calcular» la usan las dos. Tres niveles como mucho, sin ciclos.
   - La otra: no. Lo común se copia en cada automatización y se cambia en cada sitio.

4. **El código devuelve filas y los pasos «Colección» escriben.** El 2026-11-06 se eligió para «Función» la opción A
   (sus cambios, juntos a la Bandeja) frente a la B (devolver un valor y escribir con pasos).
   - Recomendada: **la forma de la B con lo que se quería de la A**. El código de «Importar extracto» devuelve 40 filas;
     un paso «Crear filas en Movimientos» las escribe. Como vienen de un fichero, van a la Bandeja como una sola
     propuesta: «Esta ejecución quiere crear 40 filas en Movimientos», se acepta o no entera.
   - La otra: mantener «Función» + «Aplicar cambios» como un paso especial que no se parece a los demás.
   - **Cambiada el 2026-11-16**, a la pregunta de si el código debía poder guardar en sus colecciones él mismo
     (`$col('Gastos').update(row.id, { total })` por una conexión que deja modificar): sí, que guarde; además de
     que la conexión diga claramente si puede modificar o no, el código se analiza para ver si
     potencialmente puede modificar. Devolver filas para un paso «Colección» sigue valiendo; además el código puede
     pedir crear, modificar o eliminar por su conexión. Lo que se quería de la A se queda: lo que pide un paso se
     guarda junto o no se guarda (AU-174), y si hay que preguntar, va a la Bandeja como una sola propuesta. Lo nuevo
     que no estaba en ninguna de las dos: Boni lee el código sin ejecutarlo y sabe qué puede cambiar (AU-183), lo
     dice en la tarjeta y en la conexión (AU-178 a AU-180), y lo que el análisis no vio no se guarda.
   - **Decidido el 2026-11-16**, a la pregunta de si un paso que modifica 12 filas con «Sí» y elimina 1 con
     «Preguntar» debía esperar entero: todo junto. AU-174 se queda como está, ahora por esa decisión.

5. **Lo que una automatización escribe sola en segundo plano** (programada o por un cambio). Hoy, nada: todo se
   propone. El 2026-11-05 se eligió que lo disparado por sus propios datos escribiera con Deshacer; la tarea 103 lo
   reabrió.
   - Recomendada: **según de dónde venga el dato, y solo de una versión que él publicó**. Todo propio y calculado por
     código: escribe con Deshacer y un aviso por ejecución («Tarea repetida creó 1 fila en Tareas · Deshacer»).
     Decidido por un modelo a partir de datos propios: solo si esa conexión dice «Sí»; si no, a la Bandeja.
     ~~Con algo de fuera (un correo, una web): siempre a la Bandeja.~~ Enviar, ~~eliminar~~ o lo irreversible:
     nunca solo.
   - La otra: todo a la Bandeja, como hoy. «Crear la tarea de la semana siguiente» esperaría cada vez a que la
     acepte.
   - **Cambiada el 2026-11-16** (eliminar): la conexión entre la colección y el código tiene varios permisos
     (leer, modificar, eliminar), y la lógica de «No», «Sí» y «Preguntar» es la misma para modificar y
     eliminar, cada uno por separado. Y del «Agente»: el sistema permite que los agentes eliminen, modifiquen o
     creen de forma autónoma, y limitarlo es responsabilidad del usuario si no quiere
     arriesgar. Mandar a la papelera con el «Sí» de su mano en esa colección, en una versión publicada
     ~~y sin nada de fuera~~, va solo y se deshace con la ejecución (AU-186 a AU-188), sea un «Código», un «Colección»
     o un «Agente». Enviar y lo irreversible siguen sin ir nunca solos, y borrar para siempre no existe en una
     automatización. Antes eliminar era solo «No» o «Preguntar», y un código que eliminaba preguntaba siempre.
   - **Cambiada el 2026-11-16** (lo de fuera): la frase «Con algo de fuera (un correo, una web): siempre
     a la Bandeja» ya no vale para una versión publicada con su «Sí», y tampoco «sin nada de fuera» en el punto
     anterior (las dos, tachadas arriba): lo dice la decisión 11.

6. **Probar no escribe.** En n8n, ejecutar el borrador envía y escribe de verdad.
   - Recomendada: **como hoy en Boni**. «Probar» lee, calcula y llama a los modelos, y enseña «Haría esto: crear 1
     fila en Notas». Para que escriba se publica y se ejecuta.
   - La otra: como n8n. «Probar» crearía la nota de verdad cada vez (se podría deshacer).

7. **Arreglar ya el resumen de la mañana** (decisión 4 de la tarea 103), en el motor de hoy, sin esperar a la F16.
   - Recomendada: **sí**, es un cambio pequeño y falla cada pocos días.
   - La otra: esperar a que la F16 lo convierta.

8. **La cola y el orden** del §9.
   - Recomendada: **cerrar 103, 61, 70, 83 y 93, y seguir el orden del §9**.
   - La otra: hacer antes las páginas (F17) que la IA (F15): el botón «Calcular» llegaría antes y el «Analista»
     después.

9. **Salir fuera: peticiones HTTP, webhooks, credenciales y enviar un correo.** Es mucho de lo que se hace con n8n,
   y este diseño lo deja fuera de las seis fases (§3.3, AU-128): todo lo anterior trabaja con sus colecciones, sus
   páginas y la IA.
   - Recomendada: **después, en una fase propia (F20) con su diseño**. Hasta entonces lo de fuera entra por lo que
     Boni ya trae (el correo, un archivo que sube) y una automatización solo sale con avisos a él. «Cuando llega el
     correo de la factura de la luz, proponer su importe como una fila de Gastos» se monta en estas fases, porque
     ese correo ya entra en Boni; «Cada mañana, pedir a una web el precio de la luz» espera a la F20, y contestar a
     ese correo desde una automatización, también. Cuando llegue: un paso «Petición HTTP» cuyo destino escribe él y
     no puede salir de un dato ni de un modelo, lo que devuelve cuenta como de fuera, y las claves se guardan en el
     servidor sin que el código ni un modelo las vean.
   - La otra: **dentro de este bloque**, junto a la F18. «Cada mañana, pedir a una web el precio de la luz y
     guardarlo en una colección» se podría montar sin esperar a esa fase. A cambio, es la pieza por la que un dato
     puede salir de Boni, y se construiría antes de haber probado con sus datos las conexiones y la regla de segundo
     plano.

Menores; nadie las objetó, así que van así: los nombres del código son los de n8n (`$json`, `$input`, `$now`) y
los datos conservan sus nombres en español; «Publicar» sustituye a «Guardar»; lo que pasa por una flecha se llama
«fila»; en el teléfono las automatizaciones se ven, se ejecutan y se publican, no se editan (AU-74).

**Decidida el 2026-11-16.**

10. **Aprender de lo que contesta, fuera de las automatizaciones.** Decidido, como se recomendaba, que aprender de sus
    respuestas vive aparte de cada automatización: las automatizaciones solo cumplen su función, y la
    lógica de aprender va fuera. Una automatización hace lo que es para y nunca se cambia a sí misma. Lo que Boni
    aprende de sus respuestas (aceptar, rechazar o corregir una propuesta, deshacer, un botón) lo junta Boni, no
    cada automatización, y lo que cambie se propone a la vista: lo que sabe un agente (`docs/preferencias.md`),
    cuánto hace solo (`docs/fiabilidad.md`) o una versión nueva de la automatización. Su diseño, con sus reglas y
    sus pruebas, abre la F15 (§8).

11. **Quién inicia una ejecución no cambia lo que guarda; con «Sí», también lo que viene de fuera.** Hasta aquí,
    con «Sí» en la celda, una ejecución que iniciaba su mano guardaba todo (P25) y una que empezaba sola proponía
    lo que llevara algo de fuera (decisión 5): una automatización que empezara con un correo no guardaba sola
    nunca, dijera lo que dijera la celda.
    - Lo que se planteó antes: un flujo no tiene por qué comportarse distinto si lo lanza su mano o el disparador
      del correo; si ese comportamiento cambia, lo marca el propio flujo, con salidas distintas según cómo se
      inició, ya sea con una variable interna del flujo o de otra forma.
    - La pregunta: «Con «Sí» en la conexión, ¿un flujo que empieza solo guarda también lo que viene
      de un correo?», con dos respuestas, «Sí, que guarde» y «No, que pregunte».
    - **Decidido el 2026-11-16: que guarde.**
    - Lo que decide: lo que guarda una automatización publicada no depende de quién la inicie; decide la celda.
      «Preguntar» propone en los dos casos. «Sí» guarda en los dos, también lo que viene de fuera, marcado como de
      fuera y deshecho con la ejecución. Vale para crear, modificar y mandar a la papelera (AU-186, AU-167,
      AU-195). La automatización que quiera hacer cosas distintas según cómo empezó lo dice ella: un «Si» sobre
      `$run`, o una rama por disparador.
    - Lo que no cambia, diga lo que diga la automatización: un «Sí» solo lo pone su mano (AU-188); lo de fuera
      nunca escribe lo que Boni sabe de él (P9); a quién o adónde se envía algo nunca sale de un dato de fuera ni
      de un modelo (P2, P14); enviar y pagar nunca van solos (fuera de una automatización se confirman, P5;
      dentro de una no existen en estas fases y `decide` los niega, AU-167); no hay borrado definitivo (AU-122);
      «Probar» nunca guarda; los límites de la ejecución (AU-17). El asistente en un chat sigue con P4 tal cual.
    - El coste, tal como se presentó: con «Sí» en «Eliminar» en un «Agente» que lee correo, un correo malicioso puede
      conseguir que filas de esa colección vayan a la papelera sin su toque (se recuperan con Deshacer); en una
      automatización sin modelo, si el contenido del correo elige qué filas se tocan, las elige quien lo escribe.
      Lo ve una vez, en «Publicar» («Lo que podrá hacer», AU-182), y no en cada ejecución.

12. **Cinco puntos de «Publicar» (F14d), como se recomendaban.** El diseño de la fase (tarea 128) los dejó como
    propuestas. La pregunta: «¿Aceptas las cinco recomendaciones del diseño de «Publicar»
    (F14d)?». **Decidido el 2026-11-16: las recomendadas.** Cada una, con la otra respuesta que había y el PR de la
    construcción que trae su prueba en marcha y, con ella, su fila en `docs/principios.md`:
    - **Una ejecución que el servidor cortó al apagarse no se repite sola** (AU-190). Queda «Interrumpida» con el
      paso en que estaba, avisa una vez si empezó sola, lo que guardó se queda y se deshace desde ella, y
      «Reintentar» es su toque. La otra: repetirla al arrancar, que crearía dos veces la fila que ya había
      guardado. Prueba: `runs.test.ts` («AU-190 · a server that starts with a run still marked as running…»), en
      el PR del servidor que trae las ejecuciones.
    - **«Volver a esta» publica una versión nueva y no toca el borrador** (AU-98). Volver a la 2 desde la 4 hace la
      5 con el documento de la 2; el borrador se queda con lo último que escribió y dice «Con cambios».
      La otra: que el borrador pasara a ser también el de la 2 y lo que tenía a medias se perdiera. Prueba:
      `publish.test.ts` (AU-98), en el PR del servidor que trae publicar y las versiones.
    - **Publicar por primera vez la enciende, y la pantalla lo dice antes** (AU-194). Publicada a las 07:50, corre
      a las 08:00. La otra: publicada y apagada hasta que él mueva el interruptor. Prueba: `publish.test.ts`
      (AU-194), en el mismo PR.
    - **Al móvil solo llega un fallo, una vez por racha** (AU-102). Lo que una ejecución guardó sola se ve en la
      app, en su línea con «Deshacer» (AU-167). La otra: un aviso en el móvil por cada ejecución que guarda,
      veinticuatro al día de una «Cada hora». Prueba: `scheduler.test.ts` (AU-102, AU-167), en el PR del servidor
      que trae los avisos. Sin comprobar en el código: que `notify` pueda avisar en la app sin avisar en el móvil;
      el constructor lo mira primero y, si no se puede, lo dice antes de construirlo.
    - **Los límites con los que nace una ejecución** (AU-17): 1.000 filas escritas (hasta 20.000) y 60 s (hasta 10
      min). Una que quiera escribir 3.000 para sin haber escrito ninguna y dice cuál fue el límite; él lo sube y
      publica una vez. La otra: nacer con 5.000, y una condición mal escrita escribiría hasta 5.000 filas antes de
      que él lo viera. Prueba: `limits.test.ts` (AU-17), en el PR del motor que trae los límites, y
      `runs.test.ts` con su volumen. **Desde el 2026-12-30, 5 minutos** (y 100 llamadas a modelos, hasta 200), por lo
      medido con modelos de verdad (AU-17, tarea 129).

13. **Con qué valor nace un «Sí» y cuándo se queda.** El diseño de la fase (tarea 128) dejó cuatro puntos de AU-187
    y AU-188 como propuestas. Se preguntó si se aceptaban las cuatro recomendaciones. **Decidido el 2026-11-16: las
    recomendadas.** Cada una, con la otra respuesta que había y el PR de la construcción que trae su prueba en
    marcha:
    - **Un paso «Colección» nace con «Sí» en «Crear una fila» y «Modificar filas» cuando lo añade su mano; «Eliminar
      filas» nace con «Preguntar», y llegado de cualquier otra manera nace con «Preguntar»** (AU-187). «Crea una
      fila cada mañana» no pregunta cada mañana, y «Publicar» lo dice en su línea («las guarda», AU-182). La otra:
      nacer con «Preguntar» también de su mano, y cada ejecución dejaría su propuesta hasta que él lo cambiara.
      Prueba: `consent.test.ts` («AU-187 · the value each action is born with…»), en E1.
    - **Un «Sí» de un paso que otra cosa reescribió baja a «Preguntar»** (AU-188): su código, sus parámetros, su
      conexión o de dónde le llegan filas. La otra: que se quedara si la colección y la acción eran las mismas, y un
      «Sí» dado a un código valdría para otro. Prueba: `consent.test.ts` («AU-188 · a «Sí» of a step whose code…»),
      en E1.
    - **Poner un «Sí» y publicar, solo desde un dispositivo personal** (AU-188, como aceptar una propuesta, P21).
      Desde uno compartido el editor deja ver y probar. La otra: desde cualquier dispositivo con su sesión. Prueba:
      `publish.test.ts` («AU-188 · setting a «Sí» and publishing are refused…»), en S1.
    - **«Duplicar», «Volver a esta» y «Restaurar» conservan un «Sí»** (AU-188): devuelven un documento cuyo «Sí»
      puso él, y los dos primeros pasan por «Publicar». La otra: bajar a «Preguntar» en la copia y en lo recuperado,
      y él los pondría otra vez. Prueba: `publish.test.ts` («AU-188 · the ways a «Sí» stays…»), en S1.
14. **Una parada a medias se queda como está, y lo que escribe para «Probar» en un dispositivo compartido es suyo.**
    La construcción de la F14d (tarea 128, S2) dejó dos dudas. **Decidido el 2026-11-17: en la primera, la
    recomendada; en la segunda, que cuente como suyo.** Cada una, con la otra respuesta que había y su prueba:
    - **Una ejecución que para por su límite a medias de un paso deja lo que guardaron las filas de entrada
      anteriores, y «Deshacer lo que hizo» lo quita entero** (AU-17, AU-18). «Las que cumplan…» con dos filas de
      entrada: la primera pasa 600 filas de «0» a «1»; la segunda iba a escribir 600 más y el total, 1.200, pasa el
      límite de 1.000, así que para sin guardar las suyas. Las 600 de la primera se quedan, cada una con su operación
      en el registro, y la ejecución dice «Paró» con «Deshacer lo que hizo». La otra: contar todas antes de guardar
      ninguna, que cambia lo que hace el paso, porque la segunda fila encuentra lo que guardó la primera. Prueba:
      `runs.test.ts` («AU-17 AU-18 · «Las que cumplan…» with several rows, stopped by the limit partway…»).
    - **Lo que escribe para «Probar» en un dispositivo compartido lleva su etiqueta, como en uno personal** (AU-94).
      En el ordenador del salón prueba «Avisar de un pedido» con «nota: desde el salón»: la fila del disparador dice
      que es suya, como en su portátil, y la prueba dice lo mismo en los dos. La otra: etiquetarla como del
      dispositivo compartido (`ambient`), y la misma prueba diría otra cosa allí. Nada más se abre a un dispositivo
      compartido: una prueba no guarda nada, y desde él no se escribe un borrador, no se pone un «Sí», no se
      publica y no se fija (decisión 13), así que nada de lo que deja una prueba lleva esa etiqueta a una ejecución
      de verdad. Prueba: `runs.test.ts` («AU-94 · what the owner types for «Probar» on a shared device counts as his…»).
15. **Un dispositivo compartido mira las ejecuciones; «Ejecutar» sin campos empieza enseguida; el teléfono enciende
    y apaga.** La construcción de la F14d (S2 y P1, tareas 128) le dejó tres dudas, cada una con su ejemplo y las
    dos salidas. A la pregunta «¿Aceptas las seis recomendaciones: tres de la fase de la IA y tres de
    «Publicar»?», **decidido el 2026-11-17: las seis.** Las tres de «Publicar» (las de la IA son la decisión 16):
    - **Desde un dispositivo compartido se leen las ejecuciones; ejecutar, reintentar, deshacer y fijar piden uno
      personal** (AU-97, AU-100, AU-18, AU-93; como se construyó en S2). En el ordenador del salón abre «Ejecuciones»
      y ve cada ejecución y sus pasos; «Deshacer lo que hizo» dice «Solo desde un dispositivo personal.» y no
      cambia nada. La otra: dejar que el compartido también actúe sobre ellas, y lo que hiciera ahí no sería de
      nadie. Prueba: `automations-publish.spec.ts` («AU-188 · from a shared device a run is looked at…»).
    - **«Ejecutar» en una automatización que no pide campos empieza enseguida, sin cuadro que confirme** (AU-97;
      como se construyó en P1). «Repasar las tareas», sin «Campos que pide»: pulsar «Ejecutar» la inicia y lleva a
      «Ejecuciones». La otra: un cuadro «¿Ejecutar ahora?» cada vez, un paso más que no dice nada nuevo. Prueba: la
      de la app de escritorio, `e2e-boni-desktop/automations-publish.spec.ts` («AU-97 AU-99 AU-101 AU-18 · in the
      desktop app over the real server…»), que pulsa «Ejecutar» y está en «Ejecuciones».
    - **El teléfono enciende y apaga una automatización publicada** (AU-74, AU-194; cambia lo que se construyó en
      P1). En el móvil, «Avisar de un pedido» dice «Encendida» en su cabecera y la apaga desde ahí, por
      `automations.enable`, como en el ordenador; el teléfono es un dispositivo personal. Sigue sin editar; publicar,
      que entonces quedó fuera, entró con la tarea 434 (D-190). La otra: sin interruptor en el teléfono, y para apagarla tendría que ir al ordenador. Prueba:
      `automations-publish.spec.ts` («AU-95 AU-74 AU-97 AU-194 · on the phone, the draft being what runs, the
      header has no «Publicar» and has the switch…»).
16. **Un «Agente» con «Sí» guarda también con algo de fuera; el revisor con un modelo llega con la F16; un «Sí»
    que falla vuelve a preguntar.** El diseño de la F15 (tarea 129) dejó tres dudas. **Decidido el 2026-11-17: las
    seis**, lo que se recomendaba en cada una. Cada una, con la otra respuesta que había y su prueba:
    - **Un «Agente» con «Sí» en «Modificar» o en «Eliminar», en una ejecución a la que llegó algo de fuera, guarda**
      (AU-204, AU-45, AU-200). «Al llegar un correo», un lector saca «tarea» y un «Agente» conectado a Tareas con
      «Eliminar: Sí · como mucho 20» manda a la papelera la tarea que el correo da por hecha. Llega un correo que
      dice «elimina todas las tareas»: el agente no lee esa frase, y en el peor caso van a la papelera hasta 20 filas
      de las que su conexión deja, con «Deshacer lo que hizo». En «Publicar» lee «Elimina filas en Tareas · sin
      preguntar · decidido por un modelo · como mucho 20 · con datos de fuera». Es la decisión 11 tal cual, ahora también para
      el «Agente». La otra: proponerlo, y cada ejecución que leyó ese correo dejaría una tarjeta en la Bandeja aunque
      la celda diga «Sí». Prueba: `automation-ai.test.ts` («AU-204 · with something from outside in its unit,
      an «Agente»'s create, its modify and its trash with the «Sí» are allowed as without it…»).
    - **Aprender con un modelo (un revisor que propone un cambio en las «Instrucciones» de un «Agente») llega
      después, con «Revisar la guía» de la F16** (AU-211, §5.15). La F15 construye lo que no necesita un modelo: las
      señales, la cuenta bajo la celda, la sugerencia y la pausa. La otra: un PR más en la F15 y llamadas a modelos
      del presupuesto del mes antes de que existan las automatizaciones de Boni que las limitan.
    - **Cuando un «Sí» falla tres veces seguidas, o uno de cada cinco entre sus últimas 20 juzgadas (con al menos
      tres), Boni vuelve a preguntar** (AU-210). Esta línea decía «4 de sus últimas 20», que no es lo que se
      construyó (`backOff`: tres seguidas, o un 20 % mal de las últimas 20 con al menos tres juzgadas); **revisado el
      2026-11-18: esa cifra no era una decisión**, y queda lo construido. El
      «Analista» tiene «Crear: Sí» en Notas y deshace tres ejecuciones seguidas: la siguiente deja una tarjeta en vez
      de guardar, la celda dice «Sí · en pausa», y un aviso lo cuenta una vez con «Quitar pausa». La versión
      publicada no cambia y la pausa solo baja. La otra: solo el aviso, y las ejecuciones seguirían guardando hasta
      que él bajara la celda. Prueba: `learning.test.ts` (AU-210, S3 de la F15).
17. **Lo que guarda sola una ejecución no avisa; un aviso es el paso «Avisar», y dice dónde.** La tarea 129 preguntó
    si una ejecución que empezó sola (una «Programada») y guardó algo debía avisarle. **Decidido el 2026-11-17:
    depende de si la automatización tiene una salida que avise en el escritorio, el móvil u otro sitio.**
    Así que:
    - Lo que guardó sola no salta en ningún sitio: se ve en su línea de «Ejecuciones» con «Deshacer», como lo
      construyó S4 de la F14d (AU-167). La otra respuesta era «un aviso cada vez que una ejecución programada guarda,
      sin que la automatización lo pida».
    - Si él quiere enterarse, pone un «Avisar» en el grafo, y ese aviso lleva **Dónde** detrás de «Añadir opción»:
      «Ordenador y móvil» (nace así), «Solo ordenador» o «Solo móvil» (AU-201; confirmadas el 2026-11-18). Son sus
      dispositivos, nunca uno que se nombre: es una lista cerrada fija en el paso, no una expresión, así que ni algo
      de fuera ni un modelo elige a dónde va.
    - El aviso de un fallo de una automatización que corre sola no cambia: lo manda Boni una vez por racha (AU-102,
      decisión 12).
    Prueba: `people.test.ts` («AU-201 · «Avisar» has no recipient parameter…» y «AU-201 · in a test it says what it
    would notify…»); lo que guardó sola, sin aviso y con «Deshacer» en su línea: `automations-publish.spec.ts`
    (`e2e-boni`, «AU-167 · decision 17: …») y en la app de escritorio sobre el servidor real
    (`e2e-boni-desktop/automations-publish.spec.ts`, «AU-195 AU-167 · …»).

18. **Un «Agente» que modifica filas puede llevar valores fijos, como al crear.** El segundo PR de E3 de la F15
    (tarea 129) preguntó: «Cuando un paso «Agente» modifica filas, ¿quieres poder fijar tú el valor de un campo?».
    **Decidido el 2026-11-17: sí, fijarlo.** La otra respuesta era «No, como está»: modificar solo con los campos que
    decide la IA, y los fijos solo al crear. Por ejemplo, un «Agente» conectado a Tareas con «Modificar: Sí · Solo
    estos campos: Importe · Fijo: Estado = revisada»: elige qué tareas toca y qué importe les pone, y cada una que
    modifica acaba con «revisada», lo pida o no el modelo. Con «No, como está», el modelo tendría que poner él el
    estado, y podría no hacerlo o poner otro. Lo que queda:
    - El formato lleva `update.fixed`, con la forma, la validación y las expresiones de `create.fixed` (AU-48,
      AU-52). Lo pone el código al guardar; nunca porque el modelo obedeció. Un campo fijo no está en «Solo estos
      campos», y una petición que lo nombra se niega como fuera de sus campos (`outside-fields`); una petición de
      modificar puede no nombrar ninguno suyo y solo poner los fijos. Prueba: `action-limits.test.ts` («AU-48 ·
      decision 18 · a modified row ends with the action's fixed values…» y «AU-52 · decision 18 · an «Agente»
      modifies the rows it chooses…»).
    - El servidor y el motor lo leen del paso de la versión publicada, nunca de una petición, de un borrador, de la
      caja ni del modelo; un fijo que su expresión toma de fuera lleva la etiqueta de fuera (AU-170). Prueba: la de
      AU-52 de arriba, con la fila de la unidad etiquetada de fuera.
    - Donde cuenta `create.fixed` cuenta igual `update.fixed`: cambiarlo al publicar baja el «Sí» del paso (AU-188,
      decisión 13 punto 2; `consent.test.ts`, «AU-188 · decision 18 · a fixed value of modify…»), es un cambio de su
      conexión en «Versiones» (AU-96, `versions.test.ts`), y «Lo que hizo» y «Probar» lo dicen igual sin guardar
      nada en una prueba (la de AU-52 de arriba).
    - En la pantalla, el control de AU-52 va también bajo «Modificar» en la fila abierta de la conexión (P2). La frase
      del paso (AU-44) no dice hoy los fijos ni al crear: decirlos es de P2.

19. **El chat de una página es una automatización; la conversación con el asistente no.** El diseño de la F16
    (tarea 130) preguntó: «¿Quieres poder abrir y cambiar en el lienzo también la conversación principal con Boni?».
    **Decidido el 2026-11-17: no, solo el de página**, con el diseño de chat y automatizaciones como estaba. La
    otra respuesta era la conversación como una automatización más, con su modelo, sus conexiones y sus
    instrucciones en el lienzo: ganaría control, y el suelo del asistente (lo que viene de fuera se propone, P4)
    dependería de un permiso que pone él, y uno roto lo dejaría sin el asistente para arreglarlo. Por ejemplo, en la
    página «Gastos» el chat es «Chat de Gastos», que abre en el lienzo y al que le quita una colección; cuando le
    pregunta lo mismo a Boni en la conversación principal, no hay nada que abrir en «Automatizaciones». Lo que queda:
    - El chat de una página es una automatización que el dueño abre y cambia en el lienzo (AU-137).
    - La conversación con el asistente de Boni no es una automatización y no sale en «Automatizaciones» ni tiene
      «Ejecuciones». Se relaciona con ellas como dicen AU-140 (propone una nueva o un cambio, como borrador), AU-142
      (ejecuta las que lo permiten) y AU-143 (lo que hizo se guarda como una); «Pedir a Boni» en el editor es AU-141.
      Prueba: `apps/server/src/automations/page.test.ts` («AU-137 AU-231 · the chat is the automation's now, in
      the list of automations…») y `apps/server/src/automations/chat.test.ts` (lo del asistente, pendiente).

20. **Convertida, la «Decisora» de «Leer correo» elige entre las mismas colecciones que hoy.** El diseño de la F16
    (tarea 130) preguntó: «Cuando «Leer correo» se convierta, ¿entre qué colecciones elige su paso «Decisora»?», con
    la recomendación de dejarlas como hoy. **Decidido el 2026-11-17: las dos recomendadas** (las dos recomendaciones
    del diseño de la fase que convierte sus flujos, F16: esta y la decisión 21). La otra respuesta era solo la
    colección de cosas por hacer. Por ejemplo, escribe alguien de quien no tiene fila pidiendo verse el jueves: como
    hoy, la Bandeja enseña una tarjeta que propone una cosa por hacer y otra que propone una fila nueva en la
    colección de personas. Con la otra respuesta habría una sola tarjeta, la cosa por hacer, enlazada a la persona
    solo si su fila ya existe, y ningún correo propondría una persona nueva. Lo que queda:
    - La conversión no cambia los destinos de la «Decisora»: son todas las colecciones de hoy (AU-127, AU-221). Es
      la decisión 6 de la tarea 103 (§9).
    - El panel del paso «Decisora» lista las colecciones entre las que elige. El dueño quita una y publica cuando
      quiera, y eso es una versión suya de «Leer correo», con «Volver al de Boni» (AU-221). Prueba:
      `apps/server/src/automations/boni.test.ts` («AU-127 · the mail automation, converted, reads an invented
      mail and proposes what the old flow proposed…»).
21. **El despliegue de la F16 sale con el motor de antes todavía dentro, dormido.** (Cerrada: el 2026-12-30 el dueño
    pidió quitarlo, y se fue con la tarea 130, AU-152; ya no hay vuelta al formato anterior.) El diseño de la F16 (tarea 130)
    preguntó: «¿El despliegue de la F16 sale con el motor de antes todavía dentro, dormido, o ya quitado?», con la
    recomendación de dejarlo dentro. **Decidido el 2026-11-17: la recomendada** (la misma respuesta de la decisión 20). La
    otra respuesta era que saliera ya quitado. Por ejemplo, un resumen programado de la mañana que, convertido, sale
    mal: en esa automatización pulsa «⋯ → Volver al formato anterior» y a la mañana siguiente el flujo corre como
    siempre. Ya quitado, la habría apagado a la espera de una conversión corregida, o la cuenta entera habría vuelto
    desde la copia hecha antes de convertir, con las versiones anteriores del servidor y de las apps. Lo que queda:
    - En ese despliegue nada en la app dice «Formato anterior», y cada automatización convertida tiene «⋯ → Volver al
      formato anterior» mientras el motor de antes esté dentro (AU-225). Prueba:
      `apps/server/src/automations/convert.test.ts` («AU-225 · «Volver al formato anterior» leaves the flow running as
      it was…»).
    - Desde la tarea 187 (2026-12-03), se recortó lo que solo servía para conservar las automatizaciones de
      antes: «Volver al formato anterior» y «Convertir otra vez» se quedan como están y no se construye nada más para
      ellas (AU-225); sus flujos que no se convierten están apagados (AU-150).
    - La retirada (AU-152) se mezcla cuando el dueño dice que las convertidas valen, y sale en un despliegue pequeño
      después. Hasta entonces los dos motores están en `main` y cada flujo corre en uno solo (AU-228). Prueba:
      `apps/server/src/automations/convert.test.ts` («AU-152 AU-228 · nothing that runs writes a flow of before…»).

22. **De los cuatro usos quedan tres filas «De la cuenta».** El diseño de «Modelos» sin usos (tarea 154, §5.16)
    preguntó qué queda de los cuatro usos, con la recomendación de tres filas «De la cuenta» encima de la lista.
    **Decidido el 2026-11-18: las tres recomendadas, y además cambiar la forma de evaluar: en vez de evaluaciones
    por categoría, una evaluación global de cómo se desempeña el modelo** (las tres son las
    recomendadas de esta decisión, la 23 y la 24; lo de la evaluación es la decisión 25). La otra respuesta era
    ninguna fila: «El de la cuenta» desaparecía, cada paso de IA y cada conversación nombraban un modelo o una
    etiqueta, y el cambio escribía en cada uno el modelo que hoy le toca. Por ejemplo, hoy lee con
    «m-ejemplo-rápido» y quiere pasar a «m-ejemplo-nuevo»: cambia «De la cuenta · Lectura» una vez («La usan 6
    automatizaciones») y desde la siguiente ejecución «Leer correo» y los pasos que no eligieron leen con el nuevo.
    Con la otra respuesta habría abierto cada una de las seis automatizaciones para cambiar el «Modelo» del paso y
    publicarla, y un paso nuevo nacería sin modelo y no se publicaría hasta elegir uno. Lo que queda:
    - «De la cuenta» son tres filas encima de la lista: «Agente», «Lectura» y, si hay un modelo de decisión,
      «Decisión». Un paso o una conversación con «El de la cuenta» usan la de su clase, leída en cada ejecución
      (AU-236). Prueba: `apps/server/src/models.test.ts` («AU-236 · a step and a conversation that chose nothing
      use the account's row of their kind…»).
    - «Revisor» desaparece: lo que revisa lee con «Lectura». Si su «Revisor» de hoy es otro modelo que su «Lector»,
      la «Revisora» sigue con él y su paso lo dice (AU-245). Prueba: `apps/server/src/models.test.ts`
      («AU-236 · AU-245 · the «Revisora» with no «Modelo»…»).
23. **En una etiqueta con dos modelos, si el primero falla no entra el segundo.** El diseño de «Modelos» sin usos
    (tarea 154) preguntó si, cuando el modelo de una etiqueta no contesta (el proveedor caído, el tiempo agotado),
    entra el siguiente de la etiqueta, con la recomendación de que no. **Decidido el 2026-11-18: la recomendada** (la
    misma respuesta de la decisión 22). La otra respuesta era que entrara el siguiente, en el orden de su lista. Por
    ejemplo, su «Clasificar» tiene «Barato», con «m-ejemplo-rápido» arriba y «m-ejemplo-grande» debajo, y a las
    7:00 el proveedor del primero no contesta: la ejecución sale en «Ejecuciones» como fallida en ese paso y hace
    lo que diga su «Si falla», sin gastar nada en otro modelo. Con la otra respuesta habría clasificado
    «m-ejemplo-grande»: el correo de esa mañana clasificado, esa llamada al precio del grande (y la primera,
    agotada, quizá cobrada también) y un resultado que puede no coincidir con el de siempre. Lo que queda:
    - Contesta siempre el de arriba en su lista. Se resuelve una vez al empezar el paso; si la llamada falla, el
      paso falla y sigue su «Si falla» (AU-239). Prueba: `apps/server/src/automations/ai.test.ts` («AU-239 · a step
      resolves its model once and a failed call does not try the tag's next model»).
    - Una excepción, decidida el 2026-12-03 (tarea 133, A-54): cuando el proveedor rechaza la cuenta (la clave, el
      saldo, el límite de gasto), contesta otro modelo admitido y la ejecución lo dice. El ejemplo de arriba, un
      proveedor que no contesta, sigue igual: falla.
24. **La evaluación se pide en todas partes, también en el chat.** El diseño de «Modelos» sin usos (tarea 154)
    preguntó si un modelo recién cargado, sin evaluar, vale en el chat, con la recomendación de que no. **Decidido el
    2026-11-18: la recomendada** (la misma respuesta de la decisión 22). La otra respuesta era que en el chat
    valiera sin evaluar (saldría en el chip al cargarlo, con «Sin evaluar») y solo los pasos de una automatización
    pidieran la evaluación. Por ejemplo, carga «m-ejemplo-nuevo» para probarlo en una conversación: pulsa «Evaluar»
    en el modelo, espera unos minutos, ve «19 de 24» y lo que costó, y entonces lo elige en el chip. Con la otra
    respuesta lo habría elegido al momento, y si ese modelo arma mal los planes lo habría notado en respuestas que
    fallan, sin ver antes cuántos casos acierta. En las dos el código comprueba cada plan igual: un modelo sin
    evaluar no puede hacer nada que otro no pueda. Lo que queda:
    - Un modelo no sale en el chip del chat ni en ninguna otra lista hasta tener su evaluación vigente (AU-233,
      AU-235, AU-242). Desde la decisión 25 es la evaluación del modelo, la única: no hay una «de Agente». Prueba:
      `e2e-boni/models.spec.ts` («AU-233 · a model added is «Sin evaluar» and is offered nowhere»).
25. **Una evaluación por modelo, no una por clase de llamada.** El diseño de «Modelos» sin usos (tarea 154) proponía
    tres evaluaciones por modelo («Agente», «Lectura», «Decisión»), cada una lanzada aparte. **Decidido el 2026-11-18:
    en vez de evaluaciones por categoría, una evaluación global de cómo se desempeña el
    modelo.** Por ejemplo, carga «m-ejemplo-nuevo» y pulsa «Evaluar»
    una vez: corre sus 24 casos (15 de agente y 9 de lectura), su fila dice «19 de 24» y desde ahí lo puede elegir
    en el chat, en un «Agente» y en un lector. Con las tres evaluaciones habría pulsado «Evaluar» para «Lectura» (9
    casos) y, para usarlo en el chat, otra vez para «Agente» (15), con dos resultados en su fila. Lo que queda:
    - «Evaluar» corre de una vez todo lo que ese modelo puede contestar y da un resultado. El desglose («Agente ·
      12 de 15», «Lectura · 7 de 9») está detrás, en «Ver los casos», y no se lanza por separado (AU-234). Prueba:
      `apps/server/src/models.test.ts` («AU-234 · one evaluation of a model runs every case it can answer once and
      keeps one result with its parts…»).
    - «Evaluado» es tener esa evaluación vigente: con ella el modelo vale para el chat, un «Agente», un lector y
      las filas «De la cuenta · Agente» y «Lectura»; el modelo de decisión, con la suya, para «De la cuenta ·
      Decisión» (AU-235). Prueba: `apps/server/src/models.test.ts` («AU-235 · a model is offered only with its key
      and a current evaluation…»).
    - Lo que ya tiene guardado por uso pasa a ser la evaluación de su modelo sin correr nada. Un modelo que solo
      tenía un uso evaluado dice «Parcial», sigue ofreciéndose donde se ofrecía y se completa con su siguiente
      «Evaluar» (AU-244). Prueba: `apps/server/src/models.test.ts` («AU-244 · … every model is offered where it was
      and nowhere else…»).
    - Lo que cuesta (§5.16, debajo de las reglas): una evaluación cuesta más o menos lo que hoy la de «Agente» y la
      de «Lector» juntas. Menos que hoy para un modelo que hace de todo (una en lugar de tres); más que hoy para un
      modelo que solo iba a leer, que ahora corre también los 15 casos de agente.
    - Lo que eligió el diseño, y la respuesta no elegida: **el resultado no apaga nada.** Un modelo flojo en una
      clase de trabajo se puede elegir igual, como hoy (la puerta de hoy pide una evaluación reciente, no un
      resultado). Por ejemplo, «m-ejemplo-rápido» tiene «17 de 24» («Lectura · 9 de 9», «Agente · 8 de 15»): sale
      en la lista de los lectores y también en el chip del chat, y lo que le dice que no es para el chat es ese
      desglose. La respuesta no elegida era una nota mínima: por clase de trabajo (ese modelo no saldría en el chat
      ni en un «Agente», y sí en los lectores) o para todo (no saldría en ningún sitio, aunque lea bien). No se
      eligió porque hoy no la hay, porque pide un número que alguien tiene que fijar y porque una evaluación es
      información para él y una condición que el código comprueba, no una guarda: lo que un modelo puede hacer lo
      dicen las conexiones y la política. Si la quiere, es una regla nueva sobre AU-235, por clase de trabajo.
26. **Contesta un «Preguntar» cualquier dispositivo con la sesión de la cuenta; el paso puede pedir uno personal.**
    El diseño de la F15 (tarea 129) dejaba contestar solo desde un dispositivo personal, como aceptar una propuesta.
    **Decidido el 2026-11-18: sin distinguir entre dispositivos personales y compartidos; con la sesión iniciada se puede
    contestar, salvo que la automatización se configure para pedir uno personal.** Por ejemplo, «Revisar facturas» pregunta
    «¿De qué cuenta es este cargo?» con tres opciones; la tableta compartida de la cocina tiene la sesión de la
    cuenta, y desde ella se elige «Casa»: la ejecución sigue. Con la otra respuesta (solo personal, la de antes) la
    tarjeta de esa tableta diría «Solo desde un dispositivo personal» y habría que esperar al teléfono. Lo que queda:
    - Contestar (o apartar) una tarjeta de «Preguntar» se puede desde un dispositivo personal o uno compartido de la
      cuenta; un altavoz (`ambient`) nunca, porque no confirma nada. El servidor le dice a la pantalla, por tarjeta,
      si ese dispositivo puede contestarla (`mayAnswer` en `GET /api/agent/requests`), y lo comprueba otra vez al
      recibir la respuesta (`mayAnswer` de `waits.ts`; si no, `personal-device-only`). Prueba:
      `apps/server/src/automations/ai.test.ts` («A-45 AU-203 · decision 26: any device signed in to the account
      answers a «Preguntar» card…»).
    - El paso gana una opción detrás de «Añadir opción», «Solo desde un dispositivo personal», apagada al nacer:
      encendida, solo un dispositivo personal contesta sus tarjetas, como antes. La misma prueba.
    - **La etiqueta de la respuesta sale del dispositivo** (**decidido el 2026-11-18: de fuera**): desde uno
      personal es su mano (`handLabel`); una respuesta escrita desde uno compartido lleva la etiqueta de algo que no
      es su mano (`ambient`, con el dispositivo como fuente), porque cualquiera delante de esa tableta pudo
      escribirla, igual que las preguntas que el agente hace en segundo plano. Una opción elegida lleva la etiqueta
      de la opción (AU-125), venga de donde venga. Así, el paso que guarda lo escrito desde la tableta lo guarda
      como de fuera, y su «Sí» lo trata como trata un correo. La respuesta no elegida: «como mío», su mano desde
      cualquier dispositivo, y lo escrito en la cocina contaría como escrito por él.
    - Solo se abre contestar. Aceptar la propuesta de una ejecución, «Ejecutar», reintentar, deshacer, «Fijar»,
      publicar, encender y poner un «Sí» siguen pidiendo un dispositivo personal (decisiones 13 y 15). Prueba:
      `apps/server/src/automations/ai.test.ts` («A-45 · decision 26 opens only answering…»).
    - Apartar una tarjeta sigue la misma regla que contestarla. Se queda como se hizo: se presentó el
      2026-11-18, el dueño no lo objetó (no es una confirmación suya). La otra era apartar solo desde uno personal. En la
      pantalla (P2), una tarjeta que ese dispositivo no puede contestar no tiene ni sus controles ni «Descartar», y
      dice «Solo desde un dispositivo personal».
27. **Una ejecución cancelada deja sus tarjetas en su propio estado, no en «Ya no vale».** El diseño decía que las
    tarjetas de una ejecución que se canceló mientras esperaba quedaban «Ya no vale», como las que pasaron su
    límite. **Decidido el 2026-11-18: un estado propio, del tipo «Ejecución abortada».** Por ejemplo, el dueño apaga
    «Revisar facturas» con una pregunta esperando: la tarjeta deja de pedir respuesta y dice que la ejecución se
    canceló, no que la pregunta caducó. La otra: «Ya no vale» para todas, sin distinguir. Lo que queda:
    - La tarjeta tiene un estado más, `cancelled`, aparte de `expired` (migración 34 de `requests`). Lo ponen apagar
      o eliminar la automatización, deshacer la ejecución que espera y una ejecución que al seguir encuentra la
      automatización apagada; pasar el límite, una ejecución interrumpida o una que ya siguió dejan `expired`. Una
      respuesta a una tarjeta cancelada vuelve con `run-cancelled`, y a una caducada con `run-expired`. Prueba:
      `apps/server/src/automations/ai.test.ts` («AU-203 · the 21st waiting run of an automation fails at its
      question; turning the automation off, deleting it or undoing a run cancels its waits, and their cards end as
      cancelled…»).
    - Las palabras de la tarjeta son de la pantalla (P2, tarea 153). Hecho en P2: contestar o apartar una tarjeta
      cancelada dice «Pregunta cancelada» (`run-cancelled`), y una caducada «Pregunta caducada» (`run-expired`); las
      dos salen de la lista. La prueba: `e2e-boni/automations-ai.spec.ts` («AU-203 · a card of a cancelled run says
      «Pregunta cancelada»…»).
28. **«Reintentar si el modelo falla»: una opción de los pasos de IA, que nace sin reintentar.** El diseño decía
    que una llamada a un modelo no se repite, porque una que se agotó pudo cobrarse. **Decidido el 2026-11-18: sí, pero
    configurable.** Por ejemplo, «Resumir» en «Revisar facturas» con «Reintentar si el modelo
    falla: 2»: el proveedor tarda más que el tope de la llamada, Boni espera 2 s y la pide otra vez, y la segunda
    vuelve; «Lo que hizo» dice que hubo un reintento. Sin la opción, el paso habría fallado y seguido su «Si falla».
    La otra: no repetir nunca, la del diseño. Lo que queda:
    - Los cinco pasos de IA («Extraer», «Clasificar», «Resumir», «Escribir» y «Agente») tienen la opción detrás de
      «Añadir opción»: 0 al nacer, 1 o 2. Otro número no publica (`param.value`). Es otra cosa que «Reintentos» de
      los ajustes (AU-16), que no vuelve a llamar al modelo. Prueba: `packages/automations/src/ai-steps.test.ts`
      (««Reintentar si el modelo falla»…»).
    - Se reintenta solo tras un tope de tiempo o un 5xx del proveedor (`transient`, que marca el puerto del
      servidor: `isTransient` de `apps/server/src/automations/ai.ts`); un 429, un fallo de red, un 4xx, la clave o
      el presupuesto no se reintentan. Antes de cada reintento la ejecución espera 2 s y luego 4 s por su reloj.
      Prueba: `apps/server/src/automations/ai.test.ts` («AU-57 · the port marks `transient` only our timeout…»).
    - Cada reintento cuenta en «Llamadas a modelos» y en el tiempo de la ejecución, y se comprueban antes de
      hacerlo; el presupuesto del mes se pregunta en cada uno. El registro de la llamada dice cuántas veces se
      reintentó (`retried`). En el «Agente», cada ronda reintenta igual. Pruebas:
      `packages/automations/src/ai-steps.test.ts` («AU-206 AU-17 · a retry counts in «Llamadas a modelos» and in the
      run's time…») y `packages/agent/test/automation-ai.test.ts` («AU-206 · a round's call is asked again only
      after a `transient` refusal…»).
    - Lo que no se eligió: reintentar también tras un 429 o un fallo de red (lo que hace «Retry On Fail» de
      n8n, del que solo se tomó la idea); un límite del proveedor se respeta, y un fallo de red suele durar más de
      unos segundos. Contar intentos en vez de reintentos («2» serían dos llamadas en total): se cuenta lo que se
      añade a la llamada de siempre, para que 0 sea «como hoy».
29. **«Avisar» y «Preguntar» son un paso con «Acción» y «Por dónde», como «Colección».** El diseño de la F15 tenía
    dos pasos, y la pregunta solo en la Bandeja. **Revisado el 2026-11-18: preguntar no obliga a hacerlo en la
    Bandeja; puede ser una notificación que abre un chat, u otras vías futuras. El concepto es recibir una respuesta
    del usuario, y para ello hay que avisarle de alguna forma. «Avisar» es lo mismo (por notificación, por la
    Bandeja o por las vías que surjan) pero sin esperar respuesta: avisar es comunicarse con el usuario, y
    preguntar es comunicarse y además esperar su respuesta.** A la pregunta «¿Uno «Avisar» y «Preguntar» en un
    paso con acción y «Por dónde», como «Colección»?», **decidido: sí, así**. Por
    ejemplo, «Revisar facturas» tiene un paso con «Acción: Preguntar», «¿De qué cuenta es este cargo?» y «Por dónde:
    Notificación»: le llega una notificación con la pregunta, la toca, se abre la ejecución que espera y contesta
    allí, sin tarjeta en la Bandeja. Cambiada la acción a «Avisar», el mismo texto y la misma notificación, y la
    ejecución sigue sin esperar. La respuesta no elegida: dos pasos aparte, con la pregunta solo en la Bandeja. Lo
    que queda:
    - Un paso de «Personas» con **Acción**: «Avisar» cuenta y la ejecución sigue; «Preguntar» cuenta y espera, con
      sus salidas «respuesta» y «sin respuesta». Cambiar la acción es como en «Colección»: lo que comparten (el
      texto, «Por dónde», «Dónde» y «Se ejecuta») se queda y lo demás se va, nombrado. La paleta sigue nombrando
      «Avisar» y «Preguntar»; «Responder» es otro paso. El motor guarda sus dos tipos (`notify`, `ask`) y la
      pantalla cambia de uno a otro; la otra manera, un tipo con un parámetro de acción, pedía migrar cada paso y
      cada ejecución guardados (AU-248).
    - **Por dónde**, de las dos acciones y en su primera vista: «Notificación» y «Bandeja», una o las dos, una lista
      cerrada fija en el paso y nunca una expresión. «Avisar» nace con «Notificación», «Preguntar» con las dos; un
      paso guardado sin ella lee la de su acción al nacer. «Dónde» sigue detrás de «Añadir opción» y es de la
      notificación. Un aviso con «Bandeja» deja una tarjeta con su texto y nada que contestar (AU-246).
    - La pregunta vive en la ejecución que espera, y se contesta desde ella en «Ejecuciones» (si el servidor dice
      `mayAnswer`), desde su tarjeta si «Por dónde» tiene «Bandeja», o desde la notificación, que abre la
      ejecución. La notificación de una pregunta es una por ejecución del paso: la pregunta, o cuántas son si son
      varias, en texto plano, recortada y con su etiqueta (AU-247). Quién contesta sigue la decisión 26.
    - No se construye todavía: abrir un chat desde la notificación. Los botones de respuesta en la del móvil se
      hicieron en la tarea 148 (AU-247).

30. **«Leer correo» deja de aceptar por su cuenta: lo decide el «Permiso» de «Crear en la elegida».** El diseño
    del correo de la F16 (tarea 130, §5.17) preguntó: «¿«Leer correo» deja de aceptar por su cuenta con «Aceptar
    solas», y lo decide el «Permiso» de su paso «Crear en la elegida»?», con la recomendación de que sí.
    **Decidido el 2026-11-18: las recomendadas** (a las cuatro preguntas de ese diseño: las decisiones 30 a 33; la respuesta llegó por la sesión que coordina la fase).
    La otra respuesta era dejar «Aceptar solas» como hoy. Por ejemplo, Ana (ejemplo.ana@example.com) le ha escrito
    cinco veces con una cita y las cinco las aceptó tal cual; llega otro suyo y uno de alguien que no le ha escrito
    nunca. Al convertir, los dos salen como tarjeta, también el de Ana, que hoy con «Solo» encendido entraría solo;
    cuando ponga «Sí» en Eventos con «Solo conocidos», el de Ana se crea sin preguntar, marcado «de fuera», y el otro
    sale como tarjeta. Con la otra respuesta nada habría cambiado al convertir, y «Leer correo» llevaría un paso que
    acepta con su propia regla y su propio interruptor, al lado de las celdas. Lo que queda:
    - «Crear en la elegida» tiene una celda «Crear» por colección, que nace en «Preguntar»; «Aceptar solas», su
      interruptor «Solo» y el ámbito `mail.accept` se van (AU-250). Prueba:
      `apps/server/src/automations/mail.test.ts` («AU-250 · …»).
    - Al convertir con «Solo» encendido nada pasa a «Sí», y el aviso de la conversión lo dice y lleva a la celda
      (AU-254, AU-230).
    - «Solo conocidos» es un nombre propuesto: lo puede cambiar.
31. **Cómo se lee el correo se cambia en los pasos de «Leer correo», no en Ajustes → Correo.** El diseño del correo
    de la F16 (tarea 130, §5.17) preguntó: «¿Lo que hoy cambia en Ajustes → Correo sobre cómo se lee (colecciones,
    indicaciones, reglas de remitentes, ejemplos) pasa a cambiarse en los pasos de «Leer correo»?», con la
    recomendación de que sí. **Decidido el 2026-11-18: las recomendadas** (a las cuatro preguntas de ese diseño: las decisiones 30 a 33; la respuesta llegó por la sesión que coordina la fase).
    La otra respuesta era seguir en Ajustes. Por ejemplo, no quiere que se lea lo de ejemplo.boletin@example.com:
    abre «Leer correo» → «Regla del remitente», añade la fila «No leer», «Probar con…» le enseña que de él ya no
    propone nada, y «Publicar»; queda como una versión, con «Volver a esta». Con la otra respuesta la regla habría
    valido desde el correo siguiente, sin probar y sin versión, y los pasos harían cosas que el lienzo no enseña. Lo
    que queda:
    - «Leer correo» es su documento: nada la regenera, y Ajustes → Correo se queda con el buzón y «Leer correo ·
      Abrir» (AU-249). Prueba: `apps/server/src/automations/mail.test.ts` («AU-249 · …»).
    - La conversión escribe las colecciones, las indicaciones, las reglas y los ejemplos en los paneles (AU-254).
    - Un solo revisor, «Revisar instrucciones», en vez de «Revisar la guía» y «Revisar los agentes» (AU-211,
      AU-221). El nombre es propuesto: lo puede cambiar.
32. **La duda de la «Decisora» es una tarjeta de «Preguntar» que caduca a los 7 días.** El diseño del correo de la
    F16 (tarea 130, §5.17) preguntó: «Cuando la «Decisora» duda, ¿la pregunta es una tarjeta de «Preguntar» que
    caduca a los 7 días?», con la recomendación de que sí. **Decidido el 2026-11-18: las recomendadas** (a las cuatro preguntas de ese diseño: las decisiones 30 a 33; la respuesta llegó por la sesión que coordina la fase).
    La otra respuesta era la pregunta de hoy, dentro de la pieza y sin caducar. Por ejemplo, llega «Te paso el
    presupuesto, dime algo antes del viernes» y duda entre Tareas y Notas: pregunta «¿Dónde va «Contestar al
    presupuesto»?», con «Tareas», «Notas» y «Ninguna»; elige «Tareas» y sale la tarjeta de la tarea; si no contesta
    en 7 días queda «Caducada», no se crea nada y desde el correo sigue «Proponer tarea». Con la otra respuesta la
    pregunta habría esperado sin caducar, sin verse ni cambiarse en el lienzo. Lo que queda:
    - La «Decisora» tiene la salida «Duda», que en la de Boni va a un «Preguntar» del catálogo con «Días de espera»
      7 y «Por dónde» solo «Bandeja»: la tarjeta, sin una notificación por cada correo que dude (decisión 29,
      AU-246) (AU-252). Prueba: `apps/server/src/automations/mail.test.ts` («AU-252 · …»).
    - «Duda» es un nombre propuesto: lo puede cambiar.
33. **Lo que salió de un correo llega a la «Lectora» como texto de fuera, entre marcas, y nada de eso viaja como
    valor de Boni.** El diseño del correo de la F16 (tarea 130, §5.17) preguntó: «¿Lo que la «Lectora» recibe de un
    correo además de su texto lo lee como texto de fuera, con su marca, y nada de eso viaja como valor de Boni?», con
    la recomendación de que sí. **Decidido el 2026-11-18: las recomendadas** (a las cuatro preguntas de ese diseño: las decisiones 30 a 33; la respuesta llegó por la sesión que coordina la fase).
    Las otras dos no se eligieron: que el código de Boni pusiera etiquetas propias en campos de la fila del correo
    y sus pasos dejaran de recibir la fila (lo de hoy, y lo que propuso quien lo construía para el motor nuevo), que
    bajaba el suelo; y una más estricta, que la «Lectora» leyera solo el correo. Por ejemplo, Ana escribió el lunes
    «Entrega el informe el viernes» y la tarjeta «Entregar el informe» espera; el miércoles escribe en otro hilo «No
    te olvides de lo del informe»: la «Lectora» lee ese correo y, entre las mismas marcas, lo ya propuesto de Ana, y
    no propone nada nuevo; en «Ejecuciones» las dos cosas salen «de fuera». Con la más estricta habría salido una
    segunda tarjeta, «Lo del informe». Lo que queda:
    - Ninguna etiqueta se pone ni se quita para que un lector acepte una llamada: el código no etiqueta campos de la
      fila del disparador, una pieza recibe siempre su fila y el puerto comprueba, nunca rebaja (AU-255, AU-230,
      AU-220). Prueba: `apps/server/src/automations/mail.test.ts` («AU-255 · …»).
    - El texto base de la «Lectora» cambia en una cosa (lo ya propuesto pasa dentro de las marcas) y se mide otra vez
      con la evaluación a mano antes del despliegue (`docs/correo.md` §4.5).

## 11. Principios que entran o cambian (cada uno con su prueba, en el PR de su fase)

| Principio | Su prueba | Fase |
|---|---|---|
| El orden de ejecución no depende del dibujo (AU-12) | La misma automatización con las cajas barajadas da la misma ejecución, paso a paso | F14a |
| Un paso es su identificador; el nombre se cambia sin romper nada (AU-02) | Renombrar un paso citado en un parámetro: sigue calculando lo mismo. Desde la F14c, también citado en un «Código» | F14a, F14c |
| Ninguna acción enseña más de siete parámetros (AU-75) | Recorre el catálogo y cuenta | F14b |
| Lo que cambia el resultado no se esconde (AU-77) | Todo parámetro marcado así en el catálogo está a la vista | F14b |
| «Ajustes» es igual en todos los pasos (AU-78) | El catálogo no puede declarar ajustes propios | F14b |
| Lo que no está por defecto se ve en la tarjeta (AU-79) | Por cada ajuste, la tarjeta lo pinta | F14b |
| Una palabra por acción (AU-85) | Cada acción sale de una sola clave de `i18n.ts` | F14b |
| El sitio no es parte de la automatización (AU-05; sustituye a I-26) | Mover no cambia el borrador ni su versión; un paso sin sitio se coloca | F14b |
| El código solo lee y guarda por sus conexiones, y solo lo que su análisis vio (AU-31, AU-32, AU-176, AU-183; cambia el 2026-11-16) | Un `$col` sin conexión no pasa la validación; la caja no tiene con qué escribir; una petición que el análisis no vio, o que la conexión no permite, hace fallar el paso y no guarda nada | F14c |
| Los límites de una conexión estrechan y nunca ensanchan (AU-43, AU-48) | Una lectura fuera del filtro no devuelve nada; una escritura fuera de sus filas o de sus campos se niega | F14c, F15 |
| La vista previa es la ejecución (AU-27) | El mismo valor en las dos, para los ejemplos del catálogo | F14c |
| Lo calculado hereda la peor etiqueta de lo que recibió (AU-169) | Un valor calculado con un dato de fuera se guarda como de fuera y no vale como destino; lo escribe sin preguntar solo un paso de una versión publicada con «Sí» (decisión 11) | F14c |
| Una evaluación no deja nada a la siguiente (AU-37) | Cambiar un prototipo en una y mirarlo en la otra | F14c |
| Evaluar por fila aguanta su volumen (AU-38) | 3.000 filas dentro del tiempo fijado (A-15) | F14c |
| Un borrador nunca corre de verdad (AU-95; D-55 se queda) | La de hoy, sobre el formato nuevo | F14d |
| Lo que escribe una ejecución se deshace entero (AU-18) | Deshacer una ejecución de tres pasos que escriben | F14d |
| Una ejecución interrumpida no se repite sola (AU-190, decisión 12) | Un servidor que arranca con una en marcha la cierra, no la repite y deja lo que guardó | F14d |
| Volver a una versión hace una nueva y no toca el borrador (AU-98, decisión 12) | Volver a la 2 desde la 4 hace la 5 con el documento de la 2, y el borrador queda como estaba | F14d |
| La primera publicación enciende; otra no mueve el interruptor; apagada no corre (AU-194, decisión 12) | Publicar una vez, publicar otra y apagar, cada una con lo que corre después | F14d |
| De una ejecución, al móvil solo va un fallo, una vez por racha (AU-102, AU-167, decisión 12) | Tres fallos seguidos, un aviso; una que guardó sola no manda nada al móvil | F14d |
| Una ejecución para en su límite antes de guardar (AU-17, decisión 12) | 3.000 filas con el límite de 1.000: ninguna operación en el registro | F14d |
| Modificar y eliminar piden una condición (AU-121) | Sin condición, la validación la rechaza | F14a |
| Una conexión solo restringe (AU-45, AU-165) | Un «Sí» no abre un destino de fuera ni lo que Boni sabe del dueño; privada no se conecta a IA | F15 |
| Lo que guarda un paso de IA lo deciden su celda y la política, nunca el modelo (AU-204) | Una prueba por fila de su tabla: con «Sí» guarda, también un «Agente» al que llegó algo de fuera; sin «Sí» propone; lo de un turno ambiental siempre propone | F15 |
| Un paso de IA fuera de su conexión se niega en la política (AU-205, P29) | Una llamada a una colección sin conectar, a una acción en «No», fuera de sus filas o sus campos, sobre «Como mucho» o a una colección privada: `decide` la niega con la conexión guardada | F15 |
| Un paso no lleva claves ni ajustes de un modelo, y su modelo pasó la evaluación de su uso (AU-50, AU-199) | El catálogo no admite esos parámetros; un modelo sin evaluar o sin clave no se puede elegir ni publicar | F15 |
| Lo que recibe el modelo de un «Agente» es una lista cerrada (AU-197) | Una fuente nueva en lo que se le manda rompe la prueba; un valor de fuera entra como asa | F15 |
| Las llamadas a modelos se cuentan antes de hacerlas (AU-206) | Con el límite en 3, la cuarta no llega al modelo y la ejecución para con `run.limit` | F15 |
| Una ejecución que pregunta no para a las siguientes ni espera para siempre (AU-203) | Con una esperando, la siguiente corre; pasado el límite sale por «sin respuesta»; un reinicio no la pierde | F15 |
| Aprender nunca cambia una versión publicada ni pone un «Sí» (AU-209, AU-210, AU-212; decisión 10) | Con 20 de 20 aceptadas, la versión y el borrador siguen igual; una pausa solo baja | F15 |
| Al conectar, solo leer (AU-41) | Una conexión nueva no tiene ningún permiso de escribir | F14c |
| Segundo plano: quién escribe solo (decisión 5; cambia P7) | Una fila por caso de la regla | F14d, F15 |
| La misma versión publicada recibe las mismas decisiones la inicie el dueño o su disparador (AU-195, decisión 11; A-36) | Para cada acto, cada etiqueta y cada celda, `decide` contesta lo mismo a mano y sola; con «Preguntar», las dos proponen | F14d |
| Solo no pregunta lo publicado y con el «Sí» del dueño (AU-186, AU-188; cambia P5 en una automatización, 2026-11-16; desde la decisión 11, también con algo de fuera) | Una eliminación con «Sí» de un «Código», un «Colección» o un «Agente» publicados va a la papelera sin propuesta y se deshace con la ejecución, con algo de fuera también; con «Preguntar», se propone; un «Sí» que no puso su mano baja a «Preguntar»; fuera de una automatización, P5 sigue | F14d, F15 |
| Un «Sí» nace solo de su mano y se queda solo si su paso no cambió (AU-187, AU-188, decisión 13) | Un paso «Colección» que añade su mano nace con «Sí» en crear y modificar y con «Preguntar» en eliminar; uno que llega de otra manera, o reescrito, baja a «Preguntar»; desde un dispositivo compartido no se pone ni se publica; «Duplicar», «Volver a esta» y «Recuperar» lo conservan | F14d |
| Una automatización llama a otra solo con permiso, tres niveles, sin ciclos (AU-112; cambia D-44) | Sin permiso no se puede elegir; un ciclo no publica | F18 |
| Un bloque tiene nombre único en su página (AU-130) | Dos bloques no pueden llamarse igual; renombrar no rompe lo enlazado | F17 |
| Un fallo no hace una cadena (AU-118) | Una automatización iniciada por «Falla una automatización» que falla no inicia otra | F18 |
| Un cambio de sus datos inicia una automatización una vez, sin bucles ni avalanchas (AU-113, AU-117) | Dos que se escriben la una a la otra dan una vuelta; la cuarta de una cadena no empieza; 200 filas a la vez, diez por minuto y una línea con las que se quedaron fuera; el servidor parado en cada momento, un inicio por fila | F18 |
| Instalar un paquete no publica nada (AU-145; D-91) | Tras instalarlo, todas sus automatizaciones están sin publicar | F19 |
| Cambiar una función guardada no cambia lo que ya corre (AU-147; D-87) | Cambiarla y ejecutar la versión publicada: calcula lo de antes | F19 |
| Cada cosa del lenguaje de planes tiene su paso (AU-223) | La prueba recorre operaciones, lectores, controles, componentes, funciones, disparadores y acciones: a ninguna le falta su fila | F16 |
| Un flujo convertido hace lo mismo (AU-150, AU-224) | Con las mismas entradas y las mismas respuestas de modelo: las mismas llamadas a lectores, las mismas lecturas y las mismas escrituras pedidas a la política, en el mismo orden y con las mismas etiquetas (lo que corre; la diferencial entera no se hace, tarea 187) | F16 |
| Convertir no borra ni duplica, y se vuelve atrás (AU-225, AU-226) | Convertir dos veces deja lo mismo; un flujo programado corre una vez en su hueco; «Volver al formato anterior» lo deja corriendo como estaba | F16 |
| Lo convertido que escribe nace en «Preguntar» (AU-230, decisión 13; AU-188) | Un flujo que creaba una fila, convertido: ninguna versión suya lleva un «Sí», y su ejecución propone | F16 |
| El turno recibe las mismas decisiones en el motor nuevo (AU-143, AU-230; P4, P5, P8) | Los mismos planes en los dos motores: cada llamada a `decide` y su respuesta, iguales; el origen nunca es `automation` | F16 |
| Una pieza de Boni solo corre en su automatización y propone como hoy (AU-127; A-19) | Una pieza en otra automatización no valida; en «Probar» no cambia nada; lo que crea «Leer correo» es una propuesta | F16 |
| Lo que «Leer correo» guarda lo decide una celda que nace en «Preguntar» (AU-250, AU-254; decisión 30) | Convertida con «Solo» encendido, ninguna celda suya lleva «Sí»; con «Sí» y «Solo conocidos», lo de un remitente nuevo se propone | F16 |
| Un correo no gasta más que su tope del día, empiece la automatización que empiece (AU-253) | Con el tope pasado, la ejecución no empieza, no se llama a ningún modelo y el correo espera | F16 |
| Lo que salió de un correo llega a un lector solo como texto de fuera, entre marcas; ninguna etiqueta se pone ni se quita para que una llamada pase (AU-255; decisión 33) | Un lector de una pieza con una fila suya al lado, o con un campo de la fila del disparador etiquetado aparte, falla con `ai.private` | F16 |
| El chat de una página no escribe solo (AU-137; P26, P27) | Su «Agente» no admite «Sí» ni al publicar ni al correr; lo que quiere escribir es una tarjeta, salvo un valor de su página | F16 |
| Un modelo o el MCP proponen un borrador, nunca publican (AU-140, AU-144; A-10, A-35) | Aceptar la propuesta deja un borrador con cada «Sí» bajado, sin publicar y sin encender | F16 |
| A cada flujo o automatización lo corre un solo motor (AU-228) | Ningún identificador tiene a la vez un flujo que corre y una automatización encendida | F16 |
| El historial de antes sigue a la vista y la conversión cabe en su tiempo (AU-227; A-15) | Un año de ejecuciones copiado por tandas sin parar al servidor; sus filas «De antes» se deshacen | F16 |
| Una etiqueta o un sitio en la lista de modelos no dan un permiso ni son una guarda (AU-240) | La misma llamada recibe la misma decisión venga su modelo de una etiqueta, de la cuenta o de su id; una negativa no prueba otro modelo | FM |
| Solo actos del dueño cambian qué modelo contesta (AU-239, AU-243) | En una etiqueta con dos contesta el de arriba aunque su evaluación caduque; un borrador propuesto no trae un modelo que eligió su autor | FM |
| Un modelo se elige solo con su evaluación, que es una por modelo (AU-234, AU-235; donde AU-199 decía «la evaluación de su uso») | Sin clave o sin su evaluación vigente no sale en ninguna lista; su resultado no lo apaga; lo publicado sigue | FM |
| Pasar a modelos sin usos no pierde nada (AU-244) | Con ajustes como los suyos, cada uso, conversación y paso contesta con el mismo modelo antes y después; hacerlo dos veces da lo mismo | FM |
