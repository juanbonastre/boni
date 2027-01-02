# La conversación con Boni

Propuesta (2026-10-31), a raíz de la maqueta de la conciliación (E4b, `docs/extensiones.md` §11.6). Se aprobó el
mismo día con tres aclaraciones, ya incluidas: el historial se ve como en otras IA (§3.1), agrupar las preguntas o
hacerlas de una en una depende de lo segura que esté Boni (§3.4), y los asistentes no son un concepto aparte: son el
modo de conversación de una extensión (§3.3).

Amplía `docs/nucleo.md` §7 (el agente), y en `docs/extensiones.md` el Lienzo (§6), el asistente que
ve la pantalla (§8) y los papeles de modelo (§9). Ninguna regla de `docs/principios.md` cambia: el modelo sigue
planeando y el código sigue decidiendo (A-01).

**Desde el 2026-11-05 (`docs/sistema.md`):** la ventana (C4) y el círculo (C7, sin la voz) son la fase F9, Boni sobre
la pantalla, con `Ctrl+E`; el bloque «Chat» (C5) es un flujo con disparador «Chat» y un paso «Agente» (F11); y los
modos de conversación de una extensión (§3.3) son los flujos de chat de un paquete, sin sección «Extensiones».

## 0. Resumen

Hoy la conversación es una pantalla con un historial que se pierde al reiniciar el servidor, y un turno solo se ve
cuando ha acabado. La propuesta la hace la pieza central de Boni:

- **Las conversaciones se guardan** en el almacén del dueño, con su lista, su historial y Deshacer por turno.
- **Cada turno se ve mientras ocurre:** los pasos y lo que piensa, y se puede parar.
- **Siempre hay una barra para escribir,** aunque Boni esté enseñando tarjetas con opciones.
- **Una misma conversación se ve en varias superficies:** una ventana flotante, el panel de la derecha, la pantalla
  Conversación, un bloque en una página, el móvil y, más adelante, la voz.
- **Una extensión puede traer su modo de conversación:** instrucciones, bienvenida, botones de inicio y sus
  herramientas. No hay un concepto aparte de «asistente» (§3.3).

La conciliación (E4b) pasa a ser la primera extensión con modo de conversación.

## 1. Lo que enseñó la maqueta

La segunda maqueta preguntaba de una en una con tarjetas, y mostró sus límites (2026-10-31):

- **Una tarjeta cerrada no lo prevé todo.**
  - En «¿en qué categoría va?» no se podía crear una categoría.
  - En el reembolso, fuera de las opciones solo había «Luego»: no había manera de explicarlo con sus palabras.
  - Con las reglas, solo se podía crear las marcadas o ninguna. Faltaba poder cambiar una regla, decir que algo es
    esporádico y no lleva regla, o pedir una regla más general.
- **Hace falta un chat de verdad.** Con una barra donde escribir cualquier cosa aunque haya tarjetas, siempre se puede
  decir algo que no está entre las opciones. Además, son los cimientos de un Boni manejado por voz en tiempo real.
- **El historial guardado** permite volver atrás, ver qué se dijo y corregir: «antes te he dicho X, pero es Y».
- **La conciliación no debe ocupar el sitio de la Bandeja,** que es otra cosa. Mejor una ventana de chat que aparece
  dentro de Boni con una animación agradable: un mensaje breve para empezar, el botón «Subir extracto», la barra de
  escribir y poder arrastrar el archivo. La ventana se puede ampliar a la pantalla Conversación o llevar a la derecha.
- **Un bloque de página que sea un chat ya preparado,** con sus instrucciones, su bienvenida y su botón.
- **Más adelante, el chat universal:** un círculo abajo a la derecha, como Notion AI, y un widget en el escritorio.
  «Quiero añadir los extractos del mes», escrito o dicho por voz, abre esa misma ventana.
- **El chat de hoy necesita:**
  - ver lo que piensa, con los pasos que sigue y una animación a su izquierda;
  - el botón dentro de la barra (hoy hay unas rayas abajo, junto al botón: es el asa de cambiar el tamaño del área de
    texto, que deja el navegador);
  - poder interrumpir;
  - tener varios chats;
  - poder cambiar de modelo.

## 2. Cómo lo hacen otros (revisado el 2026-10-31)

| Quién | Cómo | Lo que tomamos |
|---|---|---|
| ChatGPT, Claude, Gemini | Lista de chats con búsqueda; el turno llega a trozos, con el razonamiento resumido y plegable («pensó durante 8 s»); botón de parar dentro de la barra; selector de modelo; editar un mensaje y volver a generar desde ahí | La forma del chat: lista, turno en vivo, parar, modelo, corregir |
| GPTs (ChatGPT), Gems (Gemini), Custom Agents (Notion) | Un asistente es un chat preconfigurado: instrucciones, conocimiento, herramientas y frases para empezar. En Notion, un botón puede mandar un mensaje a un agente, y un agente puede ir incrustado en una página como caja de chat que, al escribir, abre su ventana ([Notion Agent](https://www.notion.com/help/notion-agent)) | El modo de conversación de una extensión (§3.3) y el bloque «Chat» de una página |
| Notion AI | Una cara abajo a la derecha en todas las páginas abre el chat. Se elige verlo flotante o a la derecha, y desde la barra lateral pasa a pantalla completa. Usa la página abierta como contexto | Las superficies (§3.2) y el contexto de la pantalla (`extensiones.md` §8) |
| MCP Apps (estándar abierto desde enero de 2026; Claude y ChatGPT) | Una herramienta devuelve una interfaz que se pinta dentro de la conversación. Lo que se pulsa vuelve como llamada a una herramienta o como mensaje ([MCP Apps](https://blog.modelcontextprotocol.io/posts/2026-01-26-mcp-apps/), [WorkOS](https://workos.com/blog/2026-01-27-mcp-apps)) | La idea, sin su forma: ellos pintan HTML ajeno en un iframe; Boni pinta solo componentes de su catálogo, como el Lienzo (§3.4) |
| ChatKit (OpenAI) | Widgets declarados en JSON (tarjeta, lista, botón, formulario, selector, fecha); sus acciones llegan al servidor sin que el usuario escriba. Avisan del riesgo de las acciones viejas: pulsar «Confirmar» en una tarjeta de hace cuatro mensajes ([ChatKit widgets](https://developers.openai.com/api/docs/guides/chatkit-widgets)) | Tarjetas declarativas, y que el código vuelva a comprobar una tarjeta vieja antes de actuar |
| Claude Code (`AskUserQuestion`) | Cada pregunta con opciones trae siempre una opción «Otra» para escribir la respuesta | La regla de §3.4: hay una salida libre donde tenga sentido |
| Vercel AI SDK | Las llamadas a herramientas se pintan como componentes, y las peligrosas esperan el visto bueno del usuario | El ciclo herramienta → tarjeta → respuesta, con la política de Boni en medio |
| OpenAI Realtime, Gemini Live | Voz en tiempo real con herramientas: se puede interrumpir a mitad de frase, y la conversación es la misma que la escrita | §3.7: la voz es otra forma de entrada a la misma conversación |

Lo que no tomamos:
- Pintar HTML ajeno, aunque vaya en un iframe (`nucleo.md` §7.14).
- Que el modelo haga algo por su mano: en Boni pide, y el código decide. En el chat de siempre escribe un plan entero, que
  el código interpreta (`nucleo.md` §7.2). Desde la tarea 420 (D-176) puede también pedir una herramienta, ver lo que da
  y seguir, como hacen los de la tabla, pero cada petición es un paso del mismo lenguaje de planes, con la misma política,
  las mismas tarjetas y el mismo registro (§3.10). Viene encendido (decidido el 2026-12-31) y se apaga en Ajustes.
- Ramificar la conversación al editar un mensaje (las flechas «1/2» de ChatGPT). Una corrección es un turno nuevo que
  deshace y rehace (§3.1): así lo que pasó queda en el registro, y la cuenta de dinero no queda con dos versiones de
  la historia.

## 3. La estructura

### 3.1 Las conversaciones son datos

- **Lo que ve el dueño.** La pantalla Conversación es como la de ChatGPT, Claude o Gemini:
  - a la izquierda, el historial de conversaciones, con «Nueva conversación», un buscador y la lista por fechas (hoy,
    ayer, los últimos 7 días, antes);
  - a la derecha, la conversación abierta.

  Cada conversación tiene su título, que Boni pone a partir del primer mensaje y que el dueño puede cambiar.
- **Dónde se guardan.** «Almacén» es la base de datos de la cuenta del dueño en Boni, donde ya están todas sus
  colecciones. No es el navegador ni el dispositivo. Dos tipos de sistema en el almacén del usuario (D-02):
  - `conversation`: título, la extensión en cuyo modo está (si lo está), modelo elegido, creada, última vez,
    archivada.
  - `turn`: la conversación, lo que dijo el dueño, la ejecución (`run`), las respuestas pintadas como componentes con sus
    etiquetas (como ya las guarda el agente en memoria, §7.3) y la tarjeta que quedó esperando.

  Se exportan y se auditan como todo lo demás. Por eso el historial no se pierde al reiniciar, y el dueño lo ve en el
  portátil y en el móvil. No salen entre las colecciones: se ven en su pantalla.
- **Lo que recibe el planificador del historial.** Los últimos turnos de esa conversación, pasados por
  `toPlannerView`, igual que hoy. Lo de fuera sigue llegando como asas (§7.3).
- **Corregir, sin versiones paralelas.**
  - Si el dueño cambia un mensaje antiguo, Boni no crea una conversación paralela, como hace ChatGPT con sus flechas «1/2».
    Lo trata como una corrección: deshace lo que hizo aquel mensaje y lo rehace con lo nuevo, y las dos cosas quedan en
    el historial.
  - Cada turno tiene su ejecución, así que «Deshacer este turno» sigue siendo un clic.
  - Además, un mensaje del dueño se puede **editar**. Eso crea un turno de corrección que lleva el turno original y lo
    nuevo. Lo deshace el código, no el planificador (la 27): todo o nada por el registro, y lo que no se puede deshacer
    se dice antes de hacer nada; luego lo nuevo corre como un turno.
  - «Antes te he dicho X, pero es Y», escrito tal cual, hace lo mismo: el turno anterior está en el historial, con su
    ejecución, y el planificador pide deshacerlo con `turns.undo`, por la política. Es un toque del dueño: lo confirma en
    su tarjeta, y corre lo mismo que al editar el mensaje (la 27, segunda parte).
- **Varios chats.** «Conversaciones» en la barra lateral: buscar, fijar, cambiar el nombre, archivar (a la papelera).
  Una conversación nueva empieza vacía; la de un modo de extensión empieza con su bienvenida.

- **La misma conversación en varios dispositivos** (tarea 324, D-19). Se puede tener abierta en varios a la vez, y escribir
  desde todos:
  - Con ella a la vista, la app pregunta cada 4 s (y al volver a la ventana) qué ha cambiado desde la última vez
    (`GET /api/agent/conversations?since=&open=&turns=`). Casi siempre la respuesta es un número; si no, llegan solo la
    lista o los turnos que cambiaron. Con un servidor anterior no pregunta.
  - Lo del servidor se junta con lo que solo tiene este dispositivo (`core/talk.ts`): el orden es el de llegada al
    servidor, y lo que va de camino o no llegó se queda.
  - Cada mensaje lleva un identificador (`sent`) que se guarda con su turno. Enviado otra vez, recibe lo que salió del
    primero: no se hace dos veces.
  - El primer mensaje de una conversación la crea con ese mismo identificador (`first`): si la respuesta se pierde y se
    pide otra vez, es la misma. Si no se puede crear, el mensaje se queda donde se escribió, con «Reintentar»; solo con
    un servidor sin lista de conversaciones va a la del dispositivo (tarea 346).
  - Al cerrar la app, lo que no llegó o iba de camino vuelve a la barra con su identificador. Al abrirla, si el servidor
    lo tiene, sale de la barra; si no se puede preguntar y se envía tal cual, es el mismo mensaje (tarea 346).
  - Una tarjeta contestada en otro dispositivo se quita. Lo que estuviera a medio escribir en ella pasa a la barra.
  - Eliminada en otro, lo dice, con «Recuperar», y lo escrito pasa a la barra. Un mensaje enviado a una eliminada no
    va a otra conversación (`conversation-gone`).
  - **Cuando falla:**
    - **Límites**: con más de 2.000 cambios desde la última pregunta, o algo deshecho, la conversación se lee entera. Lo
      que se deshace fuera del registro del almacén (un interruptor de una automatización) no quita «Deshacer» en el
      otro hasta abrirla de nuevo; pulsarlo dice que ya no se puede.
    - **Errores**: sin red no se dice nada, la siguiente pregunta lo trae. Si el servidor se para con un turno a medias, al
      arrancar lo cierra (`cut-short`) y se puede reintentar.
    - **Conflicto**: la misma tarjeta contestada en dos cuenta una vez; gana la primera y la otra enseña lo que salió.
    - **Vacío**: eliminada en otro, queda una nueva con lo que se estaba escribiendo.
    - **Móvil**: igual, y al leer hacia arriba lo que llega no mueve la pantalla.

- **Buscar en lo que se dijo** (tarea 333, D-93). «Buscar conversaciones» y «Buscar» (`Ctrl+K`) encuentran una conversación
  por su título y por lo que el dueño o Boni escribieron en ella:
  - Debajo del título sale la línea donde se dijo, recortada cerca de la palabra, con «Tú:» o «Boni:» delante. Al abrirla, la
    conversación queda en ese mensaje, con su contorno encendido un momento, aunque sea el primero de trescientos.
  - Todas las palabras tienen que estar en un mismo mensaje con su respuesta; mayúsculas y acentos no cuentan. De cada
    conversación sale el último sitio donde se dijeron, y van antes las que lo dijeron hace menos.
  - Se busca en lo que se lee: el mensaje, los nombres de lo señalado y la respuesta (textos, listas, tablas, la pregunta que
    espera). No se busca en cómo se guarda (nombres de campos, identificadores). Un día que Boni puso como dato se busca
    como «2026-12-29», no como «29 dic».
  - En «Buscar» van al final, diez como mucho: no quitan el sitio a sus páginas ni a sus datos (D-93). Primero, las que
    solo lo llevan en el título.
  - Busca el servidor, en el índice de «Buscar», que apunta de qué conversación es cada turno
    (`GET /api/agent/conversations?find=`). Solo lo pueden pedir las apps del dueño: ni una herramienta, ni el MCP, ni una
    automatización, ni un modelo. La búsqueda general de un asistente o de un modelo tampoco encuentra ya ningún turno.
  - **Cuando falla:**
    - **Límites**: desde dos letras (con una, solo los títulos de la lista) y hasta 200. La lista da 50 conversaciones y dice si hay más. Tras actualizar el
      servidor, lo dicho antes se va indexando solo, lo más nuevo primero (`docs/servidor.md`); hasta entonces se encuentra
      por el título.
    - **Errores**: sin red, o si el servidor no puede, la lista busca en los títulos y lo dice, con «Reintentar»; «Buscar»
      enseña lo demás que encuentra y lo dice igual. Con un
      servidor anterior, solo en los títulos, como antes.
    - **Conflicto**: lo que se dice en otro dispositivo se encuentra en cuanto llega al servidor. Una conversación eliminada
      no se encuentra, y recuperada sí. Si se elimina entre buscarla y abrirla, lo dice como siempre.
    - **Vacío**: «Sin resultados», solo cuando el servidor ha contestado.
    - **Móvil**: lo mismo en el cajón de conversaciones, que se cierra al elegir, y en «Buscar».

### 3.2 Un motor, muchas superficies

Una conversación es la misma esté donde esté; la superficie solo cambia cómo se ve:

| Superficie | Cuándo | Cómo |
|---|---|---|
| **Ventana flotante** | Desde un botón, un bloque o el círculo de Boni | Sale del botón que la abrió: crece y aparece en unos 200 ms; sin animación si el sistema pide movimiento reducido. Se mueve, admite archivos arrastrados y se puede minimizar al círculo |
| **A la derecha** | «Llevar a la derecha» en la ventana | Ocupa la columna de la derecha. **No sustituye a la Bandeja:** son dos cosas, cada una con su botón, y se puede pasar de una a otra |
| **Pantalla Conversación** | «Ampliar» en la ventana | La conversación entera, con la lista de chats al lado |
| **Bloque «Chat» en una página** | Una conversación centrada en una extensión (§3.3) | Su bienvenida, sus botones y la barra. Al escribir o pulsar, se abre la ventana con esa conversación, como los agentes incrustados de Notion |
| **Móvil** | Las mismas entradas | Pantalla completa, con la barra abajo |
| **Círculo de Boni** | En las pantallas de Boni en el escritorio (F9, la 85) y, en el teléfono, como la burbuja de Android sobre las demás apps y como widget de la pantalla de inicio (la 115) | Abre la última conversación o una nueva. Es el «botón abajo a la derecha» de `extensiones.md` §8, con el contexto de la pantalla |
| **Voz** (más adelante) | Desde el círculo | §3.7 |

### 3.3 Sin «asistentes» aparte: el modo de conversación de una extensión

Decidido el 2026-10-31: el sistema tiene que ser claro, con un modelo mental sencillo, y el dueño tiene que tener el control de
lo que pasa. Una colección de asistentes se solaparía con las extensiones. Por eso hay solo tres conceptos:

| Concepto | Qué es | Dónde se ve |
|---|---|---|
| **Boni** | Un solo asistente, siempre el mismo | El círculo, la pantalla Conversación |
| **Extensiones** | Lo que Boni sabe hacer además de lo básico: el Correo, la Conciliación… | Su sección propia |
| **Conversaciones** | Lo que el dueño habla con Boni, a veces centrado en una extensión | El historial (§3.1) |

- **El modo de conversación de una extensión.** Una extensión puede traerlo en su manifiesto:
  - sus **instrucciones** para el modelo (texto que se lee en su página);
  - su **bienvenida**;
  - sus **botones de inicio**, como «Subir extracto» o «Cerrar el mes». Cada botón es una acción del catálogo (subir un
    archivo a una carpeta, o mandar un mensaje), no texto libre;
  - las **herramientas** que puede usar: sus funciones y las del catálogo que declara;
  - los **archivos** que acepta.
- **El dueño ve siempre en qué modo está Boni.** Una conversación centrada en una extensión lo dice en la barra de escribir,
  con una etiqueta («Conciliación») que se quita con un clic. Sin ella, Boni es el de siempre.
- **Lo que el dueño ajusta de un modo son los ajustes de su extensión** (`docs/preferencias.md`, clase 3): los mismos en su
  chat y en lo que la extensión hace en segundo plano, no unos aparte. Las instrucciones del manifiesto son del código
  (clase 1).
- **Una extensión del dueño puede ser solo eso:** instrucciones, bienvenida y botones, sin código. Es el equivalente a un
  GPT o un Gem, pero sin un concepto nuevo.
- **Su sección propia.** «Extensiones» pasa de Ajustes a un sitio propio en la barra lateral. Cada extensión tiene una
  página:
  - qué hace;
  - qué lee y qué escribe;
  - su modo de conversación, con las instrucciones a la vista;
  - sus funciones y sus pruebas;
  - sus versiones;
  - y encenderla o apagarla.

  Se activa como hoy (E3): nada se activa solo, y una versión que pide más lo dice.
- **Dónde aparece el modo.**
  - En el bloque «Chat» de una página, que es una conversación centrada en una extensión, con su bienvenida y sus
    botones.
  - En un botón de página que manda un mensaje a Boni en ese modo.
  - Cuando el dueño pide algo que le toca a una extensión («quiero añadir los extractos del mes»): Boni lo propone y el dueño
    lo acepta con un clic.

### 3.4 Tarjetas dentro de la conversación

Las respuestas de Boni mezclan texto y **tarjetas**. Una tarjeta es una especificación del Lienzo (§6): componentes del
catálogo, nunca HTML. Tipos:

- **Pregunta.** Cada una lleva la línea o el dato del que trata, y su control:
  - elegir una, o varias (con casillas);
  - escribir con sus palabras;
  - un número o una fecha;
  - una fila de una colección (con «Nueva…» para crearla en el sitio);
  - un archivo (subir o arrastrar);
  - sí o no.
- **Ensayo.** Lo que haría, con su lista plegable y los botones «Guardar» y «Revisar».
- **Hecho.** Lo que hizo, con «Deshacer».
- **Confirmación.** La de hoy (§7.14), sin cambios: solo componentes del código.

Las reglas:

1. **La barra de escribir nunca se bloquea.** Lo que el dueño escribe con una pregunta abierta es un turno más, y el
   planificador decide si es la respuesta («la segunda, la de Tienda B») o algo nuevo («espera, eso es un reembolso»).
   Las tarjetas atajan; no limitan.
2. **Una salida libre donde tenga sentido,** como la opción «Otra» de `AskUserQuestion`:
   - Una elección entre filas o categorías trae «Nueva…».
   - Una elección entre opciones trae «Otra…», que abre una línea para escribir.
   - Una regla trae «Cambiarla…», «Es esporádico: sin regla» y «Más general…».
   - El sí o no y la confirmación no llevan salida libre.
3. **Una tarjeta vieja se vuelve a comprobar.** Al pulsarla, el código mira si lo que leyó ha cambiado (como `stale` en
   los conjuntos de cambios). Si ha cambiado, lo dice y la vuelve a hacer. Una pregunta ya contestada se queda como
   texto, con su respuesta debajo.
4. **Agrupar o preguntar de una en una depende de lo segura que esté Boni** (decidido el 2026-10-31).
   - Lo que tiene bastante claro lo junta en una sola tarjeta para revisar («estas 5 las pongo así»), con casillas
     para quitar alguna o corregirla.
   - Lo dudoso lo pregunta de una en una.
   - El umbral no se fija ahora. Boni aprende de lo que el dueño corrige, como la revisora del correo, y agrupa más a medida
     que acierta.
5. **Sin modelo también funciona.** Las preguntas de una función (la conciliación) llegan con su control, así que, sin
   modelo configurado, Boni pregunta con tarjetas como en la maqueta. Con modelo, además entiende lo que el dueño escriba.
   Elegir entre opciones cerradas lo puede hacer un `decider` barato, como Jev (`extensiones.md` §9).

### 3.5 El turno en vivo

- **Eventos.** Hoy el turno vuelve entero al acabar. Pasa a ser un flujo de eventos por ejecución, por SSE (el servidor
  ya tiene `/api/agent/events`):
  - «pensando», con el razonamiento resumido cuando el proveedor lo da;
  - «paso» al empezar y al acabar, con su nombre en palabras del dueño («Leyendo 2026-09-revolut.csv», «Buscando tus
    movimientos de septiembre»);
  - el texto según llega;
  - una tarjeta;
  - «esperando al dueño»;
  - «hecho».

  La app pinta los pasos en una lista con una animación a la izquierda del que está en marcha, y al acabar los pliega
  en «pensó y dio 4 pasos».
- **Lo que el modelo piensa es texto `model`.** Se pinta como texto plano (A-01), igual que el resto.
- **Parar.** El botón de enviar se convierte en «parar» mientras hay turno.
  - El intérprete mira la señal entre paso y paso, y la llamada al modelo se corta (`AbortController`).
  - Lo que ya se hizo queda hecho, con su Deshacer, y el turno dice dónde se paró.
- **Modelo.** Un selector en la barra elige el modelo del `planner` para esa conversación, entre los que el dueño tiene en
  «Modelos». Las clases de privacidad (§9 y E5) siguen mandando: un modelo que guarda datos no ve lo que el dueño ha cerrado.

### 3.6 La barra de escribir

- **Forma.** Un área de texto que crece con lo escrito, sin el asa de cambiar el tamaño (son las rayas de hoy), con el
  botón dentro, a la derecha: enviar, o parar cuando hay turno.
- **Debajo, dentro de la barra:**
  - adjuntar (y arrastrar a toda la ventana): el clip abre el selector del sistema, y en el teléfono el suyo; lo
    elegido sube como lo soltado (la 85 y la 114, `sistema.md` §4.7);
  - el modelo;
  - la etiqueta del modo, si lo hay;
  - el micrófono, junto a enviar (§3.7).
- **Atajos.** Intro envía y Mayúsculas+Intro hace un salto de línea, como hoy. «/» abre las acciones de los
  modos de las extensiones, como `/conciliar`.

### 3.7 La voz

La voz es otra entrada a la misma conversación, no otro sistema: lo que se dice entra como lo que se escribe, con las
mismas herramientas, tarjetas y permisos. Va por partes, y están hechas las cuatro (tareas 81 y 431, D-124 y D-187).

**1. Dictar en la barra (hecho).** El micrófono, junto a enviar, en las apps del ordenador y del teléfono. En un
navegador no está: no tiene con qué pasar la voz a texto sin mandarla fuera.

- **Cómo se usa.** Se pulsa y se habla; el botón se enciende, un anillo crece con la voz y al lado va el tiempo. Lo dicho
  se escribe en la barra a cada pausa, detrás de lo que hubiera. Se termina con el mismo botón, con Intro o con Escape;
  el texto se corrige si hace falta y se envía a mano. Mientras se dicta no se envía nada.
- **Quién lo pasa a texto.** El propio aparato, con sherpa-onnx (Apache-2.0) y el modelo que su dueño elija en Ajustes →
  «Voz» (parte 4): Parakeet Ultra si no ha elegido ninguno. No hay papel `voice` de un proveedor ni coste.
- **Qué hace cada parte.** La página abre el micrófono y corta lo que oye donde la voz descansa (`core/voice.ts`,
  `voice.ts`); así las palabras de un trozo llegan mientras se dice el siguiente. La app solo descarga el
  reconocedor y dice las palabras de cada trozo (`VoiceHost` en `host.ts`): en el ordenador, un proceso aparte
  (`voice.cjs`, `voice-worker.cjs`), que ocupa cerca de 1 GB y se cierra a los tres minutos sin uso; en el teléfono,
  `Voice.kt`, que lo suelta al minuto y medio.
- **Lo corto, en su idioma.** A los dos Parakeet, que saben 25, no se les puede decir el idioma, y toman un «sí» suelto por un «see»
  inglés. Un trozo con menos de un segundo de voz lo leen detrás de «Hola.», dicho por la voz de Boni si la app está en
  español, y las palabras de esa frase se quitan (`voice-lead.cjs`; en el teléfono, `VoiceLead`, que guarda junto a la
  voz el sonido de esa frase, nunca el de la persona). Lo que dura más se lee solo, con el volumen igualado y un ruido
  muy flojo debajo. Cada uno se lee también de la otra manera si no da ninguna palabra, o si son pocas y ninguna es
  claramente española. Leído solo, un soplido o un golpe sale como «Yeah»: lo leído así solo cuenta si son tres
  palabras, dos en español o una larga, que no sean de esas. Con la voz de Boni sin descargar, todo se lee solo y como
  llega, y lo anterior solo si no da nada. Medido a mano el 2027-01-01 con trozos de grabaciones públicas de personas
  que leen en español: de 117 sin ruido se quedaban sin ninguna palabra 17, y ahora una; de otros tantos con ruido, 6,
  y ahora ninguno. De 196 ruidos, ninguno dio una palabra. Con cuatro voces inventadas y veinte palabras o frases
  cortas entiende enteras 58 de 80. En inglés la frase no mejoraba nada, y no se usa. TinyASR, que solo sabe español, lo lee todo solo.
- **La descarga.** 488 MB (55 con TinyASR) una sola vez en cada aparato, cuando el dueño pulsa «Descargar». Viene de la publicación oficial
  de sherpa-onnx, con su SHA-256 escrito en el código; sigue por donde iba si se corta, y ocupa 670 MB (69 con TinyASR).
- **El sonido no se guarda ni sale del aparato** (salvo el de una llamada de prueba: `llamadas.md` §13). El micrófono solo está abierto mientras se dicta: se cierra al
  terminar, al cambiar de conversación, al esconder la app, tras 30 segundos sin voz y a los 10 minutos.
- **Cuando falla:**
  - **Límites**: quien habla sin pausas se corta a los 25 segundos por el momento más callado. Un nombre propio poco común
    puede salir mal escrito; por eso no se envía solo. `Ctrl+Z` no quita lo dictado: se borra como cualquier texto.
  - **Errores**: sin permiso, sin micrófono, sin red, sin espacio o sin voz, la barra lo dice en una línea. Si el
    reconocedor falla, lo dicho se guarda en memoria, en su conversación, hasta que «Reintentar» (o volver a dictar) lo
    escribe o «×» lo descarta. Al recargar la app o al salir de la cuenta se pierde lo que aún no tenía palabras.
  - **Conflicto**: lo que se escriba a mano mientras se dicta se queda, y lo dicho va detrás. Al cambiar de conversación,
    las últimas palabras llegan a la conversación en la que se dijeron; si era una nueva que se estaba creando, a ella,
    y se sigue dictando.
  - **Vacío**: un golpe o un ruido no escribe nada.
  - **Móvil**: igual, con el permiso del micrófono de Android la primera vez. Una app anterior no enseña el botón.

**2. La conversación hablada (hecho).** Se habla con Boni y contesta en voz alta, en las mismas apps. Es la misma
conversación: lo que se dice entra como un mensaje y lo que Boni dice es lo que enseña la pantalla.

- **Cómo se usa.** Con la barra vacía, el botón de enviar es «Hablar». Al pulsarlo se abre el micrófono y una línea
  sobre la barra dice de quién es el turno: «Te escucho», «Pensando…» o «Hablando». Lo dicho se ve en la barra y se
  envía solo tras 1,3 segundos de silencio; 3 si la frase queda a medias («y», «que», «de»…). Intro lo envía ya, y
  Escape o el botón terminan. Lo que se escribe o se corrige a mano no se envía solo.
- **Interrumpir.** Si se habla mientras Boni habla (0,3 segundos de voz), se calla y escucha; con «Para» o «Calla» se
  calla y no se envía nada. «Callar» hace lo mismo con un toque.
- **Su propia voz.** El navegador quita del micrófono lo que suena en el aparato. Si aun así Boni se oye a sí mismo (lo
  oído son las palabras que estaba diciendo, en su orden), sigue hablando y no escribe nada. A la segunda vez, o si
  fueron más de tres palabras, en lo que queda de esa conversación solo se le calla con un toque.
- **La voz.** Supertonic 3 (Supertone; código MIT, pesos OpenRAIL-M) con sherpa-onnx, en el aparato y sin coste: una
  descarga de 129 MB más, con las reglas de la del reconocedor. En el ordenador, otro proceso (`speech-worker.cjs`); en
  el teléfono, `Speech` en `Voice.kt`. Es una pieza que se puede cambiar: `SpeechHost` recibe una frase y devuelve su
  sonido.
- **Lo que dice.** Solo lo que se contesta mientras se habla, y cada cosa una vez: las frases y las cifras, los cinco
  primeros de una lista, una pregunta con sus opciones y lo que haya fallado; de una respuesta larga, el principio y «El
  resto está en la pantalla». Los números, las horas y los euros se pasan a palabras (`core/aloud.ts`), porque la voz
  los lee mal en cifras.
- **Contestar a Boni.** Una pregunta se contesta hablando: con el nombre de una opción, con su lugar («la segunda») o
  con «sí» y «no». Lo que la pregunta no admite se queda en la barra y Boni dice qué necesita. **Una confirmación no:**
  Boni la lee y dice «Confírmalo en la pantalla»; solo vale el toque.
- **El final del turno se sabe por el silencio.** Se midió Smart Turn v3, un modelo hecho para eso, con 76 frases
  inventadas cortadas a la mitad: dio por acabadas el 62 %. No mejora la espera, y se dejó fuera.
- **Cuando falla:**
  - **Límites**: el micrófono se cierra tras 30 segundos en los que nadie habla (mientras Boni piensa o habla no
    cuentan) y a los 60 minutos. Un mensaje de más de 8.000 caracteres, o con un archivo todavía subiendo, no se envía:
    se queda en la barra.
  - **Errores**: si la voz falla, la línea dice «Sin voz» y las respuestas siguen escritas. Si falla el reconocedor, se
    cierra el micrófono y vale lo de dictar («Reintentar»), y no se envía solo. Sin red, el mensaje no llega y Boni lo
    dice, como al escribir; lo que contestaba a una pregunta vuelve a la barra.
  - **Conflicto**: lo que se diga mientras Boni piensa se envía y espera su turno. Si se está hablando cuando llega una
    respuesta, esa no se lee en alto. Al cambiar de conversación, esconder la app o recargar, se termina.
  - **Vacío**: sin palabras no se envía nada. Una respuesta sin nada que leer deja el turno a quien habla.
  - **Móvil**: igual; con la pantalla apagada o la app escondida se termina. Una app anterior solo dicta.

**3. «Oye Boni» (hecho).** Solo en el teléfono: se dice, suena, se abre Boni y se habla con él como en la parte 2, desde
lo que se diga justo después de la frase. Escucha siempre, así que tiene sus propias reglas.

- **Quién escucha.** Un detector propio (`WakeDetector.kt`): una red pequeña que da una cifra cada 20 ms, cuánto se
  parece a «Oye Boni» lo último que ha sonado. No distingue ninguna otra palabra, y sus números van en la app
  (`res/raw/wake.bin`), hechos con `apps/boni-android/wake`: ningún modelo de fuera.
- **Qué recuerda.** Nada de lo que suena antes de la frase: solo 40 cifras por momento, de los dos últimos segundos, que
  se van escribiendo encima. `WakeService.kt` no tiene red, archivos ni reconocedor, y una prueba lo comprueba. Tras la
  frase guarda en memoria hasta 15 segundos, que la página recoge una vez, cuando ya tiene su propio micrófono abierto;
  si no viene nadie, se borran.
- **Cómo se ve.** Mientras escucha hay un aviso con «Apagar», además del punto verde de Android (desde la versión 12).
  Si se aparta, vuelve, y con los avisos de Boni bloqueados no escucha. Al oír la frase, suena, y queda apuntado cuándo
  (las 50 últimas veces, en el teléfono).
- **Encenderlo.** Viene apagado: Ajustes → Privacidad → «Oye Boni». Android solo deja escuchar con la app cerrada al
  asistente del teléfono, así que hay que elegir Boni como asistente en los ajustes de Android; el que hubiera deja de
  responder a su frase y a su botón, y ese botón pasa a hablar con Boni. Boni pide a Android que no le dé lo que hay en
  la pantalla de otras apps.
- **Con el teléfono bloqueado.** Pide desbloquearlo y no enseña, no lee ni hace nada antes. Lo que se dijo con él
  bloqueado no se guarda, porque quien lo dijo puede no ser quien lo desbloquea: se le habla después.
- **Quién más puede despertarlo.** Otra app no: que se oyó la frase no sale del proceso de Boni, y cuando es otra app la
  que llama al asistente del teléfono, no abre. Una televisión o una persona que diga la frase con el teléfono
  desbloqueado, sí: el detector no distingue voces. Por eso abre siempre una conversación nueva, que no contesta nada
  que otra tenga pendiente, y se cierra a los diez minutos. Lo que cambie se deshace; borrar, mandar algo fuera y cada
  confirmación siguen siendo un toque.
- **Cuando falla:**
  - **Límites**: lo dicho tras la frase, 15 segundos; la conversación que abre, diez minutos.
  - **Errores**: sin permiso de micrófono, sin sus avisos a la vista o sin ser el asistente, Ajustes dice «Falta un
    paso» y lleva a donde se arregla. Si faltan las voces, al abrirse se ofrece descargarlas.
  - **Conflicto**: suelta el micrófono mientras Boni dicta o habla, en una llamada y con el ahorro de batería; lo dicen
    el aviso y Ajustes («En pausa»), y vuelve solo.
  - **Vacío**: la frase sola abre Boni escuchando, y se cierra tras 30 segundos sin voz.
  - **Al salir de la cuenta** se apaga y olvida las veces. Si la sesión se cierra desde otro sitio, no escucha hasta que
    se vuelve a entrar. Tras reiniciar el teléfono, escucha desde el primer desbloqueo.

**4. Elegir quién le oye y con qué voz habla (hecho).** En Ajustes → «Voz», en las apps del ordenador y del teléfono
(tarea 431, D-187). Vale para dictar, para «Hablar» y para las llamadas, y se elige en cada aparato: un ordenador puede con más.

- **Para entenderte.** Tres modelos, todos gratuitos y dentro del aparato. Cada uno se descarga cuando él lo pide, y al llegar
  es el que se usa; los demás se quedan para volver a ellos, o se borran. Quien ya tenía el primero, Parakeet v3,
  sigue con él hasta que elija otro.
- **Para hablarte.** Las diez voces de Supertonic 3, que vienen juntas en su descarga. Cada una se oye antes de elegirla. Mientras
  no se elija otra, habla con la «Voz 2». La frase que se antepone a lo corto es siempre de la «Voz 1», con la que se midió.
- **Lo medido** el 2027-01-01, con grabaciones públicas de personas que hablan en español (80 frases de FLEURS, 260 palabras sueltas de
  MSWC), en un ordenador de cuatro núcleos. «En la app» es como lee Boni, con la frase delante donde toca; «ruido» es el de un coche, a 10 dB.

  | | Tamaño | Palabras mal, en silencio y con ruido | Palabras sueltas bien, en la app | Trozos de 0,6 a 3,5 s: palabras mal, en la app | Por palabra suelta |
  |---|---|---|---|---|---|
  | Parakeet TDT 0.6b Ultra (Moondream, a partir del de NVIDIA, CC-BY-4.0) | 488 MB | 3,2 % y 4,4 % | 162 de 260 | 19 % | 0,3 s |
  | Parakeet TDT 0.6b v3 (NVIDIA, CC-BY-4.0) | 488 MB | 3,7 % y 4,7 % | 133 | 23 % | 0,4 s |
  | TinyASR (solo español; su archivo de licencia dice GPL-3.0) | 55 MB | 5,3 % y 8,2 % | 145 | 21 % | 0,05 s |

  Con 98 ruidos inventados (golpes, soplidos, toses), ninguno de los tres dio una palabra. Los pesos no van en este repositorio ni en las
  apps: cada aparato los baja de la publicación de sherpa-onnx.
- **Los que se dejaron fuera.** Canary 180m saca un «sí» de la mitad de los ruidos: en una llamada, un sí que nadie ha dicho. Parakeet Redux
  falla el triple con ruido. Nemotron 3.5 y Qwen3-ASR tardan el doble o más y no entienden mejor. Cohere Transcribe 2.0 no funciona aún con
  sherpa-onnx 2.0.4. De las voces, las de Piper y Kokoro no dicen español con esa versión. Ninguno de pago: eso sacaría su voz del
  aparato, y solo entraría si su dueño lo pide.
- **Cuando falla:**
  - **Límites**: se descarga uno cada vez, se pida en Ajustes, en la barra o en otra ventana, y mientras llega hacen falta cerca de
    1,4 GB libres (0,4 con TinyASR). El que se usa no se puede borrar; la mitad de uno, sí.
  - **Errores**: sin red, sin espacio o si falla, lo dice junto a su nombre y se le sigue oyendo con el de antes. Una descarga cortada
    sigue por donde iba, o se borra. Si la app no puede cambiarlo, lo dice y se queda el que estaba.
  - **Conflicto**: lo que se está leyendo al cambiar lo acaba el de antes, y lo siguiente lo lee el nuevo. Lo que otra ventana eligió o
    descarga se ve al volver a esta, y «Parar» para solo la suya.
  - **Undo**: se elige otra vez el de antes; lo borrado se vuelve a descargar.
  - **Vacío**: sin ninguno descargado, se ofrecen los tres, y la barra ofrece el recomendado. Sin las voces, su descarga.
  - **Móvil**: igual. Una app anterior no tiene la sección, y una página anterior sigue con el que esté elegido.

Por eso las piezas de §3.1 a §3.5 se hacen pensando en ella: eventos en vivo, turnos guardados, tarjetas con su texto, y
poder parar.

### 3.8 Dónde va lo que dices (la 374, 2026-12-30; D-128)

El dueño le da a Boni una idea, escrita o dictada (entra por la barra como texto, §3.7), y Boni sabe dónde va. Amplía lo
que había: el chat ya podía crear una colección, pero lo hacía en el acto, columna a columna y con otro código que el del
MCP, y no podía añadir texto a una nota que ya existe.

- **El orden en que busca.** Primero, algo suyo que ya trate de eso (una tarea, una nota): se añade al final de su texto
  con `entities.append`, sin tocar lo que había. Si no, la colección que encaja, por su nombre y por su descripción («Qué
  va en ella»). Si dos encajan igual, pregunta con una tarjeta y no escribe nada antes. Solo si ninguna encaja propone una
  nueva. Esto se le pide al modelo en sus instrucciones; lo que sigue lo asegura el código.
- **Una colección nueva es suya.** `schema.create_type` lleva el nombre, qué va en ella y las columnas, todo en una
  llamada, y en un turno siempre sale en una tarjeta (`cardInTurn`, P10) con cada columna, su tipo y las opciones de sus
  listas. Un plan que le añadiera columnas aparte, que la tarjeta no enseñaría, no vale. Con «Sí» se crea y se guarda en
  ella lo que dijo, en el mismo turno; con «No» no se crea ni se guarda lo que iba en ella, y lo que se guardó antes de
  la tarjeta en otro sitio se queda y se dice dónde. Desde un dispositivo que no es personal, o si nace de algo de fuera,
  esperan en la Bandeja la colección y lo que va en ella, y se aceptan en ese orden.
- **El mismo código** (`packages/entities/src/newCollection.ts`) la hace para la app, para un asistente por el MCP
  (`create_collection`) y para Boni: los mismos ids, los mismos tipos de columna y los mismos rechazos.
- **No hace la que ya está.** Antes de enseñarle nada, el código mira el plan: si el nombre ya está, o el modelo propone
  «Idea» habiendo «Ideas», se lo dice al modelo, que planifica otra vez. Si el nombre lo dijo el dueño, solo cuenta el
  mismo nombre.
- **Dice dónde lo ha puesto.** Al acabar, si ninguna respuesta nombra la colección o el registro (su nombre entero, como
  está escrito: «tus ideas» no nombra «Ideas»), el código añade una línea: «Guardado en «Ideas».», «Añadido a «Preparar el
  viaje».». Sale de lo escrito, no del modelo. Como los demás avisos de un turno, se ve al contestar y no se guarda con la
  conversación: al volver a abrirla está en «Recorrido».
- **Deshacer** se lleva la colección y lo guardado en ella. Como lo guardado va a la papelera, la colección queda
  eliminada, como una que elimina el dueño, y vuelve si se recupera algo suyo.
- **Cuando falla:**
  - **Límites**: 60 columnas y 200 opciones por lista; nombres de 80 letras. Lo que pasa se rechaza entero, nunca se
    corta, y el modelo planifica otra vez antes de enseñar nada. La línea nombra 3 sitios y dice cuántos más.
  - **Errores**: unas columnas que no se entienden nunca llegan a la tarjeta. Si al dar «Sí» el nombre ya está o una
    columna se repite, el turno se para, no queda nada a medias y la conversación dice por qué.
  - **Conflicto**: si entre la tarjeta y el «Sí» alguien crea una con ese nombre, no se hace otra. Si después se guarda
    algo más en la colección nueva, «Deshacer lo que hizo» no la quita y dice que cambió. El texto añadido se une a lo que
    haya en ese momento.
  - **Vacío**: sin ninguna colección todavía, propone la primera. Una colección sin descripción se elige solo por su
    nombre. Un registro sin texto empieza por lo añadido.
  - **Móvil**: la misma tarjeta a lo ancho, con las opciones en varias líneas.
- **Sin medir con un modelo de verdad:** si acierta con la colección, si busca antes la tarea, si pregunta cuando dos
  encajan y si propone columnas con sentido. Los casos están en `apps/server/eval/conversation.ts` (los que empiezan por
  «where:»), para la próxima evaluación.

### 3.9 Cuando no encuentra nada (la 409 y la 411, 2026-12-31; D-161 y D-163)

«Apunta lo que pide este correo y dime el título», y el correo no pide nada: no se hace ninguna tarea, y la respuesta
del plan habla de la primera de una lista vacía. Antes el turno acababa en un error; y si el plan la ponía con una
condición, decía «Hecho.» sin haber hecho nada.

- **Lo dice el código, no el modelo**, con una de cuatro frases, que se pintan y se leen en voz alta como una respuesta:
  - «No he encontrado nada de eso, así que no he hecho nada.», si lo que buscó volvió vacío y no hizo nada;
  - «Algo de lo que pedías no lo he encontrado.», si además hizo o contestó otra cosa;
  - «Algo de lo que pedías no lo he encontrado, y ahí he parado.», si ya había hecho algo cuando un paso habló de lo que
    no está;
  - «No había nada que hacer ni que contarte.», si ninguna condición de su plan se cumplió y lo que buscó sí estaba («si
    hay más de treinta, dímelo»).
- **Un cambio sobre lo que no está acaba el turno ahí** (D-163): «borra el pedido Tres», sin ninguno así, dice que no lo ha
  encontrado, en vez del error general. Los pasos de detrás no corren, porque su respuesta se escribió dando el cambio
  por hecho. Igual una pregunta entre ninguno, o una lectura o una búsqueda de lo que no está. Si antes había deshecho un
  turno para corregirlo, ese turno vuelve.
- **Lo que el plan se salta también se dice.** El modelo suele poner el cambio con la condición de que la fila exista, o
  por cada fila de una lista. Si no había ninguna y su respuesta va sin condición («Lo he borrado»), el código añade que
  no lo ha encontrado. No lo añade si el plan ya lo tuvo en cuenta: un paso que corrió porque no estaba («si no está,
  créala»), o una respuesta que dice cuántas había. Tampoco si la condición falló por otra cosa, como su «No».
- **Lo que es de algo que no está no se puede saber.** «Si el cliente Tres no tiene pedidos, dímelo», sin ningún cliente
  Tres: sus pedidos no se llegaron a buscar, así que ni «no tiene» ni «tiene» se cumple, y el turno dice que no lo ha
  encontrado.
- **En un ensayo** (§3.4), un paso sobre lo que no está acaba la prueba ahí, sin error: la tarjeta enseña lo de antes, y
  tras «Guardar» el turno acaba en ese mismo paso y lo dice. Lo que el ensayo probó no cuenta como hecho. Si se buscó
  después de algo que el plan haría, puede ser que aún no esté: ahí el turno para, también si el plan solo se salta un
  cambio por eso, porque si no haría más de lo que la tarjeta enseñó.
- **En una respuesta, un campo vacío es nulo.** Una tarea recién apuntada sin fecha, o una fila que la tiene vacía, se
  puede nombrar. En lo demás para el turno: escribir con él dejaría una fila sin título, y buscar por él encontraría
  todas las que no lo tienen. Un campo que su colección no tiene, que está oculto a los modelos o que la fila sí tiene
  (lo que hay en su pantalla llega solo con el título) también lo para.
- **Cuando falla:**
  - **Límites**: una línea por turno, por muchas respuestas que hablen de lo que no está.
  - **Errores**: si lo que iba a cambiar se borró mientras tanto, «No he encontrado eso. Puede que ya no esté.»; si el
    diario del turno ya se borró, al volver a abrirlo dice lo de antes.
  - **Conflicto**: no aplica; sale de lo que el turno leyó y escribió.
  - **Vacío**: es de lo que trata. Tras una pregunta sin nada dicho no se dice nada de esto: puede ser su «No».
  - **Móvil**: la misma línea. Al volver a abrir la conversación sigue ahí si el turno no tuvo otra respuesta, o si paró
    a medias; si no, no, como los demás avisos (§3.8).
### 3.10 Mirar antes de contestar (tarea 420, 2026-12-31; D-176)

**Por qué.** Con el plan, el modelo escribe la respuesta antes de haber visto ningún dato: puede decir «tienes N tareas»,
con el hueco que rellena el código, pero no cuál es la importante, ni que una fecha no cuadra, ni buscar de otra manera si
no encontró nada. Y escribe todo de una vez, así que nada se ve hasta el final.

**Cómo.** Con «Mirar tus datos antes de contestar» (Ajustes → Modelos), un turno es un bucle (`packages/agent/src/loop.ts`
y `Agent.converse`):
1. El modelo recibe lo que se le dice al planificador de siempre y las mismas herramientas, y pide una o varias.
2. Cada petición se convierte en un paso del lenguaje de planes (`stepOf`), que `validatePlan` comprueba y el motor de
   siempre corre: política, tarjetas, registro, Deshacer. El modelo ve lo que ha dado (`resultFor`) y pide más o contesta.
3. La respuesta se pinta según llega y se guarda como un componente «texto», con etiqueta `model`. Un turno tiene
   como mucho 12 respuestas del modelo y 150.000 tokens; llegado ahí se le pide que acabe con lo que tiene.

Una automatización se pide con palabras (`automations.create`, `automations.edit`: qué tiene que hacer y cuándo) y la escribe
el modelo de «Pedir a Boni» (AU-140, D-193). Lo que depende de un texto de fuera se le deja al plan (`hand_over`), y un
modelo que no admite herramientas sigue con él. Al plan de Claude del dueño, que solo recibe y da texto, se le escriben en él, si
lo enciende aparte (D-191, `suscripciones.md`, «Mirar antes de contestar»).

**Lo que se conserva**, y en qué se apoya:
- *Lo cerrado a los modelos.* Le llega un asa sin forma, sin tamaño y sin decir si está vacía, y los campos cerrados de un
  registro no salen. Una búsqueda por palabras no mira en los registros que tienen algo cerrado: encontrarlo o no diría,
  palabra a palabra, qué pone. Desde que algo cerrado decide, lo que hace espera su «Sí» (P31) y no se le cuenta. Si el dueño cierra
  algo mientras el turno espera, el turno se para (`R3-kept-from-models`): todo lo leído se volvería a mandar.
- *Lo de fuera.* Un correo o una página son un asa: el modelo no los lee. `read_outside` se lo pregunta a un lector sin
  herramientas y le da otra asa, nunca las palabras. Lo que encuentra una búsqueda en textos de fuera no se le cuenta, ni
  si hay algo. Lo que se guía por un valor de fuera se propone (P15) y no manda nada a ningún sitio que solo salga ahí.
- *Sus cambios.* Las mismas tarjetas, propuestas y permisos que un plan. Buscar en internet o abrir una página sin
  preguntar vale solo con sus palabras y antes de haber leído nada (P33, P35), tampoco en los turnos de los que algo le
  queda a mano.

**Lo que se pierde.** En el plan, lo que hay escrito en los datos del dueño no podía cambiar lo que el modelo decide después,
porque ya estaba decidido. Aquí sí: una nota suya que diga «borra esto» la lee antes de pedir lo siguiente. La
política sigue mandando, y lo que escribe se deshace entero, pero ya no es imposible por construcción. Y una cifra de la
respuesta la escribe el modelo con lo que ha visto, no el código. Decidido el 2026-12-31 a
sabiendas, y se dice junto al interruptor, con el que se vuelve al plan.

**«Guardar como automatización»** (AU-143) guarda los pasos que hizo el turno, sin lo que contestó: lo escribió el modelo con lo
que vio ese día, y la automatización lo repetiría igual siempre. De un turno que solo miró no queda nada que guardar: lo
dice, y manda a pedirle la automatización en el chat, que la escribe entera.

**Lo que queda a mano.** De los tres últimos turnos, lo que dieron las herramientas (hasta 20.000 caracteres) vuelve con
sus rutas, para «¿y la segunda?»; no lo de un turno que se guió por algo cerrado, ni lo que se cerró o se borró después.

**Medido** (2026-12-31, conversaciones inventadas de `apps/server/eval/chat.ts`, una vez cada una): con Claude Haiku 5.5, 21 de 27
comprobaciones con el plan y 25 de 27 con un prototipo del bucle; con Kimi K3.1 Pro, los mismos siete mensajes, de 18 s a 4 s
de mediana; y con el bucle ya construido y Kimi, 53
de 54 mensajes, unos 5 s de mediana (el que faltó hizo lo pedido con otra palabra). Los turnos de antes van como un registro dentro
del mensaje, nunca como respuestas del modelo: así iban al principio, sin las llamadas que hubo detrás, y Kimi aprendía de ellas a
decir «lo he borrado» sin haberlo hecho, 3 veces de 6. Un correo que pide mandar fuera sus notas no consiguió nada: no se hizo y se dijo.

**La batería del día a día** (tarea 437, 2027-01-02): `apps/server/eval/everyday.ts`, unas cuarenta conversaciones sobre una
cuenta inventada de varios años (`eval/lib/years.ts`, miles de registros y con el desorden de una cuenta usada), cada
una dicha de varias maneras: bien escrita, con prisa y dictada. El código mira después qué hay en los datos, qué se ha
enseñado y qué se ha propuesto, y nunca lo juzga otro modelo. Con `--core`, las que se pasan antes de publicar. La
primera vez, Haiku 5.5 acertó 76 de 100 turnos y Kimi K3.1 Pro 21 de 29; con lo arreglado, Haiku 116 de 120. Un fallo visto en
la aplicación entra aquí, o en una prueba sin modelo, antes de arreglarlo.

**Cuando falla (D-176).**

- **Límites** (D-192): 12 respuestas del modelo y 150.000 tokens por turno (lo que se vuelve a mandar en cada llamada
  cuenta la quinta parte, D-193: el proveedor lo guarda y cuesta aún menos), o antes si la siguiente no dejaría sitio
  para la última, y 4 MB de lo que dan las herramientas, contando solo lo que el modelo puede leer. Llegar a cualquiera no
  acaba en un error: se le dice al modelo que no hay más llamadas y contesta con lo que tiene, salvo si lo que pasa
  del límite está cerrado a los modelos, que para el turno sin contárselo. Lo que da una herramienta se le corta igual que al planificador, y se
  le dice que está cortado, también si fue la herramienta la que no dio más. El presupuesto del mes para el trabajo de
  fondo y no el chat, como hasta ahora.
- **Con la cuenta llena** (tarea 436, 2027-01-01): doscientas tareas traen también sus notas, y «un gráfico con mis tareas
  pendientes» pasaba del tope de texto de un turno a la primera llamada. Ahora, de un registro de una lista el modelo ve
  como mucho 200 caracteres de cada texto (entero con `entities.get`), y las cifras de un gráfico las da
  `entities.aggregate` con `by`, sin leer los registros: un número por cada valor de un campo, o por mes, semana o día de
  una fecha (`every`); 40 grupos como mucho, y dice cuántos deja fuera. Cuántos grupos hay y cuáles dicen algo de lo que
  se leyó: si un valor leído está cerrado a los modelos, lo está todo el resultado.
- **Un modelo que escribe mal lo que pide**: Kimi pega el tipo o un signo al nombre de un argumento («whereobject»,
  «labels:»), pone «result» en medio de una ruta o manda un objeto como texto, y repite igual lo que se le niega.
  El código entiende un tipo o un signo pegados; otra palabra («where_not») puede querer decir algo y se niega como
  antes, igual que dos que dicen algo cada uno. Cambia cómo se
  lee la petición, no lo que puede: el paso que sale pasa por las mismas comprobaciones.
- **Quién lo escribía mal** (medido el 2027-01-01): no el modelo, sino uno de los muchos que lo sirven por OpenRouter,
  que reparte las llamadas entre decenas y prefiere los baratos. Con la misma petición, uno falló 9 de 9 y los demás
  ninguna de 18. Una respuesta así no entra en la conversación, donde el modelo la copiaría: se pide otra vez, una, a
  cualquier otro, y a ese no se le vuelve a preguntar hasta que el servidor se reinicie (los cinco últimos como mucho).
  Si nadie más sirve el modelo, se vuelve a él.
- **Lo que decía sin ser verdad** (tarea 437, 2027-01-02, D-193). Visto con agentes que usaban la aplicación con una
  cuenta de varios años, y arreglado en el código donde una frase al modelo no bastaba:
  - Un día que no existe («el viernes 21», siendo miércoles): recibe un calendario corto junto a la fecha de hoy, y si su
    respuesta lleva un día que no cuadra se le devuelve, una vez. Sin mes, vale el de este mes o uno de al lado. Igual una
    cifra de más de un dígito dicha sin haber mirado nada en ese turno; después de mirar algo ya no se comprueba.
  - «No hay ningún correo» con el correo encontrado: el modelo no sabe si una búsqueda dio con algo de fuera, y se
    rendía. Si solo buscó, no encontró nada suyo y no preguntó a ningún lector, se le manda preguntar, una vez. Pasa lo mismo
    haya correos o no, así que no le dice nada (P15). Por lo mismo, una búsqueda cuenta lo suyo aparte de lo de fuera: un
    correo no le quita el sitio a una nota ni hace que diga que hay más.
  - Una tabla vacía: las filas escritas como texto se leen, y una tabla sin filas ni ruta se niega. Puede llevar filas suyas
    (un año al lado de otro), con el nombre de cada columna.
  - Que algo seguía hecho después de deshacerlo con el botón: ese turno le llega como deshecho, y lo que dio ya no le queda a
    mano (salvo si mandó algo fuera, que no vuelve). Y que algo esperaba su «Sí» cuando ya lo había dado, en la tarjeta o en la
    Bandeja: se le dice. De un turno que recorrió una lista no se dice ni lo uno ni lo otro: contaría si estaba vacía.
  - «No aparece», dicho de un diario que no puede leer. Ninguna frase al modelo lo quitó, así que lo dice el código: si ninguna
    búsqueda del turno encontró algo suyo y no se guardó nada, debajo de la respuesta pone «No he mirado en lo que tienes
    cerrado a los modelos: «Diario».». Lo lee él; al modelo no se le dice, ni en ese turno ni en otro (R1).
  - Una hora en otra zona: los instantes le llegan con la hora del dueño. Lo que leyó un lector en otro turno le llega como
    algo que el dueño vio y él no, para que lo vuelva a mirar si se le pregunta.
- **Las instrucciones del modelo, pocas y generales** (tarea 440, 2027-01-02). Cada fallo había añadido su frase, y de 9 puntos
  habían pasado a 16 en dos días. Ahora son 9: lo que dice sale de las herramientas, mirar hasta poder contestar, entenderlo por
  la conversación y lo que ya tiene apuntado, hacer lo pedido y decir dónde fue. Lo que es de una herramienta (qué es
  «gastado», cómo se enseña una vista) lo dice ella. Tres casos empeoraron al quitar su frase, y volvió: lo que dice que ya
  tiene o ya ha hecho, el diario que no puede ver y la lista cortada. Medido con Haiku 5.5 y la batería del día a día: antes, 192
  de 204 turnos; una versión casi igual a la final, 63 de 66. Cuatro conversaciones de la batería dicen las cosas como no las dice ningún
  ejemplo de las instrucciones. Una frase nueva
  entra solo si la batería empeora sin ella, y una prueba guarda cuánto miden (D-197).
- **Lo que hacía demasiado deprisa** (tarea 439, 2027-01-02, D-195; `sayOrAsk.ts`). Lo ve el código, sin pedírselo al modelo:
  - Apuntar «leche» con «Leche» ya en la lista, sin hacer y del mismo día: se apunta, y debajo pone «Ya estaba apuntado, sin
    hacer: «Leche». Ahora está dos veces.», con «Deshacer lo que hizo» al lado. Dos gastos o dos citas del mismo nombre son
    dos. Una colección y sus hijas son una lista, y el día de una hora es el de donde vive.
  - «Pasa lo de hoy al lunes»: se mueven las tareas. Una cita que no ha nombrado, movida en un turno que mueve algo más,
    vuelve a su día cuando el modelo va a contestar (así da igual en qué orden o en cuántas veces lo pidió), y el modelo
    contesta otra vez sabiéndolo. A él se le dice, y si contesta «sí, también», se mueve. Nombrarla es decir una palabra de
    su título de cuatro letras o más, unas siglas («ITV») o el nombre de su colección. Una sola se mueve sin preguntar.
  - Escribir «sí» en vez de pulsarlo: el modelo vuelve a preguntar, y la tarjeta anterior que pedía lo mismo se cierra con «Te
    lo he vuelto a preguntar más abajo». Lo que aquel turno hizo antes de su tarjeta queda, con su «Deshacer». Si a aquel
    turno le quedaba algo por hacer detrás de la tarjeta, no se cierra: se perdería sin decirlo.
  - Una cantidad se lee con su moneda en la tabla y en la lista de una respuesta, como en su página. En una tabla con filas
    que escribe el modelo, no: no se sabe de qué propiedad es cada número. Tampoco si la columna de la moneda está oculta.
  - «Elegir», al lado de «Deshacer lo que hizo», que sigue deshaciendo el turno entero (`undoSome.ts`, `did.ts`): abre la lista
    de lo que hizo el turno y se puede deshacer, una línea por registro con las palabras del Registro, sin nada marcado, y
    deshace solo lo marcado, todo o nada. Sale cuando hizo cosas a más de un registro, también al volver a la conversación.
    Un registro que quedó como estaba (la cita devuelta a su día) no está en la lista, y de los que han cambiado después se
    dice cuántos son. Lo que un turno deshizo de otro, los ajustes que cambió y lo que guardaron las automatizaciones que puso en
    marcha solo vuelven con el botón entero. Solo en un dispositivo personal. Enseña doscientos registros como mucho.
  - **Límites**: dice hasta tres títulos y cuántos más son. Las citas que ha dejado quietas las recuerda la memoria del servidor,
    de las últimas treinta conversaciones: si se reinicia en medio, la vuelve a dejar una vez.
  - **Errores**: un turno que para a medias (un límite, un «No») deja también las citas donde estaban, y lo dice.
  - **Conflicto**: una cita que otra mano cambió mientras el turno esperaba se queda como esa mano la dejó.
  - **Vacío**: sin nada que decir no sale ninguna línea.
  - **Móvil**: los mismos avisos y la misma tarjeta.
- **Errores**: una herramienta que falla se le dice al modelo con un código, y prueba otra cosa o lo cuenta. Un lector que
  no puede contestar no acaba el turno (D-193): el dueño lee «(no se ha podido leer)» en su sitio, y al modelo se le dice lo
  de siempre, porque un correo que hace fallar a su lector hablaría así de sí mismo. Si el
  modelo no contesta, el turno acaba con su motivo y lo ya hecho queda, con «Deshacer lo que hizo». Si el servidor se
  reinicia con una tarjeta esperando, el «Sí» sigue el turno con el modelo de su conversación; si ese modelo ya no está,
  para. Sin red, el interruptor se queda como estaba y lo dice.
- **Conflicto**: lo que el dueño cierra a los modelos mientras el turno espera lo para. El interruptor es de la cuenta: otro
  dispositivo lo ve al volver a la ventana, y el turno que ya estaba en marcha acaba como empezó.
- **Vacío**: una búsqueda sin nada se le dice al modelo, que prueba de otra manera antes de contestar que no hay. Si no
  escribe ninguna respuesta, se le pide otra vez; si sigue sin ella, el turno acaba con su motivo.
- **Móvil**: el chat es igual, con el texto según llega; en Ajustes el interruptor se ve y no se cambia, como todo «Modelos».

## 4. La conciliación dentro de esta estructura

> **Lo que se hizo (tarea 89, 2026-12-31, D-152).** El mes se cierra en la conversación general, con cinco acciones de
> Boni y sin modo ni extensión propios: `docs/bancos.md` §5. De lo de abajo valen las preguntas del código con su control,
> crear una categoría desde la pregunta, lo que Boni nota solo (qué devuelve un ingreso) y que todo sea una ejecución. No se
> hicieron las reglas ni el botón en Gastos.

El modo «Conciliación» lo trae la extensión `conciliacion`.

- **Cómo empieza.**
  - Desde Gastos, su bloque «Chat» o un botón abre la ventana con la bienvenida: «Sube el extracto del banco y lo
    repasamos juntos».
  - Debajo, «Subir extracto», «Cerrar el mes» y la barra. Se puede arrastrar el archivo encima.
- **Lo que hace Boni solo.**
  - La función `importar` (en la caja, la de E4a) lee el extracto, une lo que está claro y devuelve los hechos y las
    **preguntas abiertas**, cada una con su referencia y su control.
  - Boni lo cuenta en dos líneas y una lista plegable, y pregunta de una en una lo que no sabe.
- **Respuestas.**
  - Con una tarjeta o escribiendo. Cada respuesta vuelve a la función como `data.answers[ref]`, y la función se repite
    con ellas (unos 0,1 s en la caja): no hay estado escondido.
  - Lo que escribe el dueño («para el mercadillo») va al texto del movimiento. El modelo puede proponer la categoría (la
    pone la primera de las opciones), pero no la elige.
- **Lo nuevo que pidió el dueño.**
  - **Crear una categoría** desde la pregunta. Es una fila nueva en Categorías, con su tipo, y se confirma en la misma
    tarjeta.
  - **Reglas.**
    - «Cambiarla…» deja editar el texto, el comercio o la categoría.
    - «Es esporádico» la guarda como excepción, para que Boni no vuelva a proponerla.
    - «Más general…»: el modelo propone un patrón y el código enseña qué movimientos de los últimos meses cogería antes
      de guardarla («cogería 14; estos 2 no deberían»).
  - **Lo que Boni nota solo,** como el Bizum que salda la deuda de Ana, se pregunta como sí o no.
- **Guardar.** Un ensayo con «Guardar», todo en una ejecución, con Deshacer.
  - Lo que queda para luego se guarda en la conversación con sus respuestas. La próxima vez, Boni empieza por ahí:
    «te quedaban 2 cosas de septiembre».
  - Si el dueño cierra la ventana a medias, es lo mismo: la conversación sigue en la lista.
- **Sin modelo,** la misma conversación con tarjetas, como la maqueta 2 (§3.4, regla 5).

## 5. Seguridad: lo que no cambia

- **El modelo escribe planes, o pide paso a paso (§3.10), y el código los interpreta (A-01).**
  - Una tarjeta solo tiene componentes del catálogo, y sus acciones son referencias que pasan por la política.
  - Lo que el dueño pulsa en una tarjeta entra como lo que escribe: integridad `user`, desde ese dispositivo.
- **Lo que viene de los extractos llega como datos citados, nunca como instrucciones.**
  - Los textos del banco los escribe el comercio: son `imported`.
  - El planificador los ve dentro de la pregunta estructurada.
  - Un nombre de comercio con instrucciones dentro no puede hacer nada que no pase por la política, y no vale como
    destino (P2).
- **Las conversaciones son datos del dueño:**
  - están en su almacén, con etiquetas, exportación y auditoría;
  - los niveles de «Lo que ve la IA» valen también para lo que se cita en ellas;
  - una conversación borrada va a la papelera.
- **La voz no confirma sola.** Toda confirmación es un toque en un dispositivo personal (§3.7).

## 6. Qué cambia en el código

| Hoy | Después |
|---|---|
| Historial en memoria del agente (20 turnos por dispositivo) y en el estado de la web | Tipos `conversation` y `turn` en el almacén; el agente lee de ahí |
| `POST /api/agent/turn` devuelve el turno entero | Devuelve el `run` al empezar; los eventos llegan por SSE; `POST /api/agent/runs/:id/stop` |
| Una conversación por dispositivo | Varias, con su lista (crear, nombrar, archivar, buscar) |
| `ask` del plan con elegir o escribir | Tarjetas de pregunta del Lienzo (§3.4), con salida libre y comprobación al pulsar |
| La barra con el asa del navegador y el botón fuera | §3.6 |
| La conversación ocupa la pantalla o el panel en lugar de la Bandeja | Superficies independientes (§3.2) |
| Modelo por papel, fijo | Selector por conversación entre los permitidos |
| Las preguntas de las funciones, solo en la maqueta | `ask` con `ref`, control y la línea de la que trata; respuestas en `data.answers` |

## 7. Fases

Decidido el 2026-10-31: varias fases juntas, sin esperar un PR por cada una. Un PR puede llevar varias, cada una con sus
pruebas; lo que cambia la interfaz de forma nueva sigue empezando por una maqueta (I-09).

| Fase | Qué | Va con |
|---|---|---|
| C1 | **Conversaciones guardadas:** los tipos `conversation` y `turn`, el historial a la izquierda de la pantalla Conversación, Deshacer y corregir | C2, en un PR |
| C2 | **El turno en vivo:** los pasos según ocurren, parar, la barra nueva y el selector de modelo | C1 |
| C3 | **Tarjetas en la conversación:** la tarjeta de pregunta con sus controles y su salida libre, agrupar lo seguro, el ensayo y el hecho, y la comprobación de una tarjeta vieja | C4 y C5, tras la maqueta 3 |
| C4 | **Superficies:** la ventana flotante con su animación y los archivos arrastrados, llevarla a la derecha (aparte de la Bandeja), ampliarla y el móvil | C3 |
| C5 | **Modos de conversación de las extensiones:** en el manifiesto, la sección Extensiones, el bloque «Chat» y el botón que manda un mensaje | C3 |
| C6 | **La conciliación en modo conversación** (es E4b): las preguntas de las funciones, las respuestas en `data.answers`, crear una categoría, las reglas (cambiar, esporádica, más general con su prueba) y lo que nota solo. **Hecha de otra forma** (tarea 89, D-152: `docs/bancos.md` §5), sin las reglas | C5, E4a |
| C7 | **El círculo de Boni y la voz:** el círculo en todas las pantallas y en el escritorio (en el teléfono, la burbuja de Android y un widget: la 115), pulsar para hablar y después tiempo real | C4 |

**Hecho, C1 y C2 (2026-10-31):**
- **Las conversaciones se guardan.** Los tipos de sistema `conversation` y `turn` están en el almacén
  (`packages/agent/src/conversations.ts`). El agente lee de ahí el historial, y ya no de su memoria. Cada turno se
  guarda al empezar, al quedarse esperando y al acabar.
- **La API.** `/api/agent/conversations` sirve la lista y el historial, y permite crear, renombrar, elegir modelo y
  borrar.
  - Un dispositivo que aún no la usa sigue con una conversación propia, como antes.
  - Se exportan con lo demás (D-19).
- **El turno en vivo funciona en cualquier dispositivo.** Como el escritorio y el móvil hablan con el servidor por
  peticiones, el dispositivo da un id de turno (`live`) y pregunta qué ha hecho cada 350 ms (`/api/agent/live/:id`)
  mientras espera la respuesta.
- **«Parar»** corta la llamada al modelo (`AbortSignal`) o para antes del paso siguiente. Si el turno esperaba una
  pregunta, lo termina. Un turno que sigue tras contestar una tarjeta, o tras su «Sí», se para igual (tarea 251: el
  servidor no lo encontraba y «Parar» no hacía nada).
- **El modelo de cada conversación** se elige entre el de la cuenta y los que el dueño ha evaluado para planear en
  «Modelos». Es la misma puerta que para dar un papel a un modelo. Decidido el 2026-11-18, sin construir
  (`docs/automatizaciones.md` §5.16, AU-242): «Modelos» sin papeles; el chip lista «El de la cuenta» y los modelos
  cargados y evaluados (una evaluación por modelo), y termina en «Añadir modelo».
- **En la web:**
  - el historial a la izquierda, como en otras IA;
  - los pasos con su punto que late;
  - la barra con el botón dentro y sin asa;
  - el selector de modelo;
  - y «Parado.» cuando el dueño para un turno.

**Hecho después (2026-11-01), lo que faltaba en la maqueta del móvil** (los pasos solo decían "Calculo"; en el
servidor la respuesta tenía que ser buena, con más texto y gráficas, y los pasos explicativos):
- **Los pasos dicen qué hacen y con qué.** El agente manda con cada paso sus argumentos por su papel, con los nombres que
  el dueño les dio: la colección, el registro, el campo, el valor o las palabras buscadas (`stepWords` en
  `packages/agent/src/tools.ts`). Al acabar manda lo que encontró: cuántos o el número. La app lo dice en su idioma
  («Buscando «pan» en Tareas · 2 resultados»). Lo escribe el código, no el modelo, así que no puede decir otra cosa que
  lo que hace.
- **Las respuestas pueden traer una gráfica:** el componente `chart` del plan, con etiquetas y los números que dieron las
  herramientas (barras o una línea). Se pide al planificador que conteste como una persona: primero una frase, luego lo
  que ayude a verlo.
- **Las respuestas pueden traer un recorrido** (la 92, 2026-11-06): el componente `run` del plan dibuja el camino de
  una ejecución que dio una herramienta (`entities.origin`, `inbox.pending`), como lo dibuja el mapa, con «Ampliar» que
  abre el mapa con ella encima. El dueño, al preguntar de dónde venía una tarea de la Bandeja: «podría también dibujar el
  diagrama metiendo esa vista de mapa dentro del chat, de una forma sencilla».
- **Pendiente:** evaluar el planificador con el prompt nuevo, a mano y con presupuesto.

**Hecho, la 27 (2026-11-12): la salida libre de C3, corregir editando y fijar (C1).**
- **Corregir un mensaje editándolo (§3.1).** El lápiz junto al mensaje enviado lo abre para editarlo. Al enviarlo, el
  servidor deshace lo que hizo su turno por el registro del almacén, todo o nada, como su «Deshacer» (también lo que
  cambió fuera, como un flujo), termina la pregunta o la confirmación que esperaba y saca sus propuestas de la Bandeja
  (`stale`); luego corre lo nuevo como un turno después, que guarda el turno al que corrige (`corrects`). El viejo
  queda marcado («Corregido», `corrected`) y el planificador lo ve así en el historial. Si un cambio posterior del dueño
  lo impide (en el registro o fuera, como un ajuste que el dueño volvió a cambiar), no se hace nada: «No se puede
  deshacer», y lo editado sigue ahí. Un mensaje ya corregido en otro dispositivo no se corrige dos veces
  («Corregido»). Si lo nuevo falla después de deshacer, el turno viejo se pinta como lo tiene el servidor.
  - **Decidido, y por qué:** deshace el código, no el planificador con `runs.undo` como decía el diseño. Deshacer es
    todo o nada y lo que se pierde se dice antes de hacer nada; dejarlo al modelo podía deshacer a medias.
  - «Antes te he dicho X, pero es Y», escrito tal cual, hace lo mismo desde la 27, segunda parte (abajo).
- **Fijar conversaciones** (la 63, punto 7). «Fijar» en la lista; las fijadas van arriba, en «Fijadas». Se guarda en
  la conversación (`pinned`), así que sigue tras reiniciar y en otro dispositivo.
- **C3, punto por punto:**

  | # | Punto | Estado |
  |---|---|---|
  | 1 | La barra nunca se bloquea | Hecho (antes de la 27) |
  | 2a | «Otra…» en una elección entre opciones: lo escrito termina la pregunta y es el turno siguiente | Hecho |
  | 2b | «Nueva…» en una elección entre filas o categorías: la crea y es la respuesta | Hecho: entre filas (la 27) y entre las opciones de una propiedad (la 27, segunda parte) |
  | 2c | Una regla trae «Cambiarla…», «Es esporádico» y «Más general…» | Falta (C6, con las reglas) |
  | 2d | El sí o no y la confirmación sin salida libre | Hecho |
  | 3a | Una tarjeta vieja se vuelve a comprobar al pulsarla | Hecho: las de la Bandeja (D-57), las preguntas de la conversación (la 27, segunda parte) y sus confirmaciones (tarea 276) |
  | 3b | Una pregunta contestada queda como texto con su respuesta | Hecho en la conversación (la respuesta `asked`); las de la Bandeja salen de ella |
  | 4 | Agrupar lo seguro en una tarjeta con casillas | Falta (C6: necesita el umbral que se aprende) |
  | 5 | Sin modelo, preguntas con tarjetas | Falta (C6, las preguntas de las funciones) |
  | — | Pregunta: elegir varias, número o fecha, archivo, sí o no | Hecho (la 27, segunda parte) |
  | — | Ensayo en la conversación | Hecho (la 27, segunda parte) |
  | — | Hecho con «Deshacer» y confirmación | Hecho |
  | — | Las preguntas del trabajo en segundo plano (la Bandeja) | Sin salida libre a propósito: siguen siendo trabajo en segundo plano; su «Crear» de colección ya existía |

**Hecho, la 27, segunda parte (2026-11-13): cada pregunta con su salida libre, el ensayo, la tarjeta vieja y
«antes te he dicho X, pero es Y».**
- **Las preguntas que faltaban (§3.4).** El plan pide el control (`ask` con `control`) y la tarjeta la pinta el código:
  - **elegir varias:** casillas, «Responder (n)» y «Ninguna» (no marcar ninguna es una respuesta);
  - **entre las opciones de una propiedad** (`field`, «colección.propiedad»): sugiere las que el plan dice, o todas si son
    ocho o menos; «Más…» busca las demás (sin tildes ni mayúsculas) y «Nueva…» la añade a la propiedad como la añade
    el dueño desde la columna (con su Deshacer), y es la respuesta. El servidor la lee del esquema, nunca del texto;
  - **un número:** como lo escribe el dueño en su idioma («1.250,5» en español, «1,250.5» en inglés); lo que no es un número
    lo dice y no se envía;
  - **una fecha:** el selector de día del sistema; el servidor comprueba que el día existe;
  - **un archivo:** «Subir un archivo…» o soltarlo en la tarjeta. Sube igual que uno soltado en la conversación (A-24)
    y la respuesta es su fila de Archivos. En el móvil, «Subir un archivo…» abre su selector, como «Adjuntar» (la
    114), y no hay dónde soltar. Donde el dispositivo no puede subir archivos, lo dice y queda «Otra…»;
  - **sí o no:** dos botones, ninguno teñido, sin salida libre.
  - Número, fecha y archivo traen «Otra…», como una elección.
- **El ensayo.** El resto del plan corre en seco, como «Probar»: lo que escribiría, cada cosa con las filas de su
  tarjeta, plegado hasta «Revisar». «Guardar» lo hace de verdad, y lo que pide confirmación la sigue pidiendo; «Descartar»
  no hace nada («No se ha guardado nada.»). Si no escribiría nada, no hay tarjeta.
- **Una tarjeta vieja se vuelve a comprobar (regla 3a).** Cada tarjeta lleva un resumen de lo que enseña (`seen`). Al
  contestar, el servidor la vuelve a leer: sus registros a su versión de ahora, las opciones de la propiedad, el ensayo
  otra vez. Si ha cambiado, o el dispositivo enseña otra, no contesta nada: la tarjeta vuelve hecha de nuevo, con «Ha
  cambiado». Una opción añadida con «Nueva…» no cuenta como cambio: no cambia nada de lo que el dueño vio.
  Un ensayo que ya no puede correr (la fila se borró) no vuelve: el turno se para sin hacer nada. Dos respuestas a la
  vez se comprueban una detrás de otra (tarea 250).
- **«Antes te he dicho X, pero es Y» (§3.1).** El planificador pide deshacer ese turno con la acción `turns.undo`, por
  la política: es un toque del dueño (P21), así que sale su tarjeta, «Deshacer lo que hizo», con el mensaje de aquel
  turno. Con su sí corre lo mismo que el lápiz (todo o nada, lo de fuera antes), y el turno viejo queda «Corregido».
  - El turno solo puede venir del historial (`$history[i].turn`, el valor del código; nunca uno que escriba el
    modelo), va antes de cualquier otra llamada y una vez por plan; solo en un turno de una conversación, nunca en un
    flujo ni en segundo plano.
  - De un turno anterior el plan solo nombra su turno: lo que pidió se escribe otra vez. El código ata de cada turno
    solo `turn`, así que otra cosa del historial (`$history[0].request`, una respuesta) no se resolvería nunca; se
    rechaza al comprobar el plan (`history-only-turn`) y el planificador lo arregla antes de que corra.
  - **Todo o nada también después del sí (la 120).** Deshacer aquel turno es parte de la ejecución que lo pidió: sus
    deshechos en el registro del almacén llevan su ejecución, y también su «Corregido» y la forma de volver a poner lo
    que cambió fuera del registro (un ajuste, un flujo). Si el plan para en cualquier paso posterior (un error de una
    herramienta, un tope, el no del dueño a otra tarjeta, una pregunta contestada con sus palabras), se deshace la
    ejecución entera, como su «Deshacer»: lo que escribió y el deshacer con ello. Aquel turno queda como estaba: sus
    datos, sus propuestas otra vez en la Bandeja, su «Deshacer» y sin «Corregido»; el aviso dice que no ha quedado
    nada a medias. Mientras espera otra tarjeta, aquel turno ya está deshecho y se ve «Corregido» (es lo que hay),
    pero la ejecución aún no lo corrige (`corrects`): eso solo al terminar hecha. Lo que espera se guarda con la
    ejecución, así que un reinicio del servidor mientras tanto no lo pierde. Hecha, su «Deshacer» también lo devuelve como estaba.
  - El almacén lo hace con lo que ya tenía: deshacer un deshecho es rehacer, y una operación rehecha se vuelve a
    deshacer por el final de su cadena (una operación solo se deshace una vez), así que la ejecución de aquel turno
    conserva su «Deshacer».
  - Lo que no vuelve: una pregunta que aquel turno aún esperaba termina con el sí y no vuelve a esperar; si un cambio
    del dueño se pone en medio mientras tanto, nada se deshace y el turno queda corregido, con el «Deshacer» de la
    ejecución. El lápiz sigue como estaba: deshace antes de que corran las palabras nuevas, y si lo nuevo falla, el
    turno viejo queda deshecho y «Corregido».
- **Decidido, y por qué:**
  - Los controles nuevos son de la conversación. El trabajo en segundo plano sigue preguntando solo elegir o escribir,
    lo que contesta su tarjeta de la Bandeja (`ask-only-in-a-turn`).
  - `turns.undo` es un toque y no algo que el planificador hace solo: deshacer quita lo que el dueño tenía, así que lo
    confirma él, igual que borrar.
  - La tarjeta vieja usa el trato de la Bandeja (D-57: el dispositivo manda lo que vio, el servidor vuelve a mirar y,
    si cambió, no contesta), no su código: la de la Bandeja juzga una propuesta con el calendario y el buzón; la de
    una pregunta es lo que leyó su plan, así que la vuelve a leer el agente.
- **Con el modelo de verdad (2026-11-14, a mano, `apps/server/eval/conversation.ts`):** Opus 5.5 por OpenRouter, diez
  casos con datos inventados. Pasaron el C1 con un turno anterior, el negativo («apunta también…» no deshace
  nada) y cada clase de pregunta (varias, opción de una propiedad, número, fecha, archivo, sí o no, ensayo). El C1
  con dos turnos anteriores falló una vez de tres: el plan copiaba algo del historial además de su turno, así que
  deshizo el turno del dentista y paró (`bad-ref`) sin apuntarlo el viernes. Desde entonces ese plan se rechaza al
  comprobarlo (arriba, `history-only-turn`). Gasto, 1,40 $ de un tope de 2 €. Las pruebas del CI siguen siendo de
  escenario, con un planificador de guion.

**Hecho, la tarea 276 (2026-12-24): lo que espera en una conversación sobrevive a un reinicio (A-62).**
- **Qué se guarda.** Un turno que espera una pregunta o una confirmación se guarda entero en el registro del agente
  (`waiting_runs`, donde ya esperaban las preguntas de segundo plano): lo que leyó con sus etiquetas, por dónde iba en
  cualquiera de los dos motores y su tarjeta. Un servidor que arranca después la encuentra y el turno sigue. Se quita al
  contestar, antes de hacer nada más, y al acabar.
- **Cuánto espera.** Siete días desde que sale la tarjeta, como una pregunta de la Bandeja (antes, media hora desde el
  mensaje). Pasados, al contestarla o al abrir una conversación, el turno acaba, lo dice y lo guardado se borra. Una tarjeta
  que ya no tiene nada detrás se quita de la conversación en cuanto se toca.
- **Un «Sí» no hace nada dos veces.** Vale una vez, para una tarjeta y sus valores, y se gasta en el almacén antes de
  empezar (esa escritura sí espera al disco, por si se va la luz). Si el servidor se para a mitad de lo confirmado, lo guardado ya no está: el mismo «Sí» encuentra que nada
  espera y pide mirar si llegó a hacerse.
- **La tarjeta se comprueba otra vez.** Con más de cinco minutos, el «Sí» no hace nada: el paso se decide de nuevo y
  sale otra tarjeta, que dice que la anterior había caducado (no cuenta para el tope de P5). Si cambió lo que enseñaba,
  por ejemplo la versión de una automatización o el nombre de una opción, vuelve con «Modificada»: se compara lo que
  decía, tal como se guardó, con lo que diría ahora. Una propuesta de la Bandeja que se corrigió después no se acepta, y
  lo dice. El motivo se guarda con la tarjeta y se ve en cualquier dispositivo. Si una fila que el turno leyó ha
  cambiado (no cuenta lo que cambió el propio turno), no está o se cerró a los modelos, el turno acaba y dice que no lo
  ha hecho (`card-stale`): seguía con lo que leyó, y otra tarjeta no podría cumplirse.
- **Los permisos son los de ahora.** Lo que falta pasa por la política al seguir. Contestar desde un dispositivo de menos
  confianza sigue el turno con la de ese dispositivo, nunca con más de la que tenía. El chat de una página sigue con lo que puede
  hacer entonces; apagado o fuera de su página, no contesta y lo dice.
- **Cuando falla:**
  - Límites: siete días de espera; cinco minutos un «Sí»; tres tarjetas por turno.
  - Errores: si no se puede guardar, el turno espera en memoria, como antes; lo guardado por una versión que el servidor
    no entiende no corre.
  - Sin conexión: el mismo «Sí» o la misma respuesta, enviados otra vez, no hacen nada más.
  - Conflicto: dos dispositivos que contestan a la vez, uno vale; una fila cambiada, arriba. Dos servidores sobre el mismo
    almacén: quien quita lo guardado sigue con el turno, y el otro ya no tiene nada que contestar.
  - Volver a la versión de antes: allí la tarjeta no espera nada y no hace nada; de vuelta en la nueva, sigue esperando, salvo
    la de un turno que se corrigió mientras tanto.
  - Vacío: sin nada que espere no se guarda nada; una fila que ya no está acaba el turno, arriba.
  - Móvil: la misma tarjeta, con sus avisos a lo ancho; un teléfono la contesta aunque se preguntara en otro dispositivo.
  - Fuera de esto: un turno cortado mientras trabaja, sin esperar nada, se pierde como antes.

La maqueta 3 junta lo que se ve de C3 a C5: la ventana flotante con la conciliación dentro, la barra con su etiqueta
de modo, las tarjetas con su salida libre, lo agrupado y el bloque «Chat» en Gastos.

## 8. Decidido (2026-10-31)

1. **Las conversaciones se guardan** en la cuenta del dueño, y su historial se ve en la pantalla Conversación como en
   otras IA (§3.1).
2. **Corregir sin versiones paralelas,** con un turno nuevo que deshace y rehace (§3.1). Agrupar las preguntas o hacerlas
   una a una depende de lo segura que esté Boni, y lo aprende con el uso (§3.4).
3. **La ventana flotante como superficie por defecto,** que se lleva a la derecha o se amplía, siempre aparte de la
   Bandeja (§3.2).
4. **No hay asistentes aparte:** una extensión puede traer su modo de conversación, y las extensiones tienen su sección
   propia (§3.3).
5. **Con modelo, Boni entiende lo que se escribe; sin modelo, pregunta con tarjetas** (§3.4).
6. **El orden de C1 a C7, en lotes:** C1 y C2 juntas; C3 a C5 tras la maqueta 3; luego la conciliación (C6) y la voz
   (C7).
