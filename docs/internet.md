# Boni e internet: consultar una web, buscar, leer una página y contestar un correo

Propuesta (2026-12-30, tarea 367). Es el diseño de la F20, la fase que `docs/automatizaciones.md` dejó aparte (decisión 9
de su §10, AU-128). Los puntos van numerados (IN-nn), cada uno con su fase; lo decidido está en el §9.

**Estado (2026-12-31): construidas la F20a, «Consultar una web»** (tarea 369, IN-01 a IN-13, D-120), **la F20e, buscar en
internet desde el chat** (tarea 370, IN-32, D-121), **la F20b, contestar un correo hasta Borradores** (tarea 393, IN-20 a
IN-26, D-146; y la que prepara una automatización, tarea 404, IN-25, D-157), **y la F20f, leer una página entera, desde el
chat y desde una automatización** (tareas 401 y 413, IN-33, D-154 y D-165). **En curso, la F20c, claves y «Conexión nueva»**
(tarea 429, IN-30 e IN-34 a IN-40, D-183, §12). Lo demás no.

## Índice

- **0. Resumen**: qué se vería, la primera parte y lo que siempre pide un toque.
- **1. Lo que ya hay**: qué dicen los otros diseños y qué piezas existen en el código.
- **2. Cómo lo hacen otros**: qué se toma de cada uno, con su fuente; y el estudio de los navegadores para agentes, los
  buscadores y lo que les ha fallado (§2.1 a §2.5).
- **3. Qué se abre**: cada peligro, por dónde entraría y qué lo para.
- **4. F20a · Consultar una web**: la primera parte, con sus reglas.
- **5. F20b · Contestar un correo, hasta Borradores**: Boni escribe y el dueño envía.
- **6. Lo que viene después**: preguntar a internet en el chat, leer páginas y enviar desde Boni.
- **7. Lo que siempre pide un «Sí»**: la tabla entera.
- **8. Fases y tamaño**.
- **9. Decisiones**.
- **10. Lo que no se hace**.
- **11. Revisión**: qué encontró quien intentó romperlo.
- **12. F20c · Claves y «Conexión nueva»**: añadir una cuenta que va por API sin programar.

## 0. Resumen

- **Primera parte (F20a): un paso «Consultar una web» en las automatizaciones.** Cada día a una hora, Boni pide una
  dirección que el dueño escribió, saca las filas de lo que contesta y las guarda en una colección. «Cada mañana, el
  precio de la luz por horas, y un aviso con las tres más baratas» se monta entero con ella, sin ningún modelo.
- **Lo que la hace segura es que nada de los datos puede ir en la petición.** La dirección es un texto fijo; lo único que
  cambia es el día. Y ningún dato decide si se pide ni cuántas veces, porque las consultas van antes que todo lo demás. Un
  correo malicioso o un modelo no tienen nada que torcer ahí.
- **La segunda parte es preguntar a internet en el chat (F20e)**, con un buscador y un modelo aparte que solo recibe la
  pregunta: una página con trampa puede mentir, pero no llevarse nada, porque ahí no hay nada suyo (IN-32).
- **Boni no maneja un navegador con sus cuentas abiertas.** Nadie lo tiene resuelto todavía (§2.4).
- **Contestar un correo (F20b) no es enviarlo.** Boni prepara la respuesta, el dueño la lee en una tarjeta y con un toque
  queda en los Borradores de su correo, dentro de su hilo. La envía él, desde su correo.
- **El servidor no se abre a internet.** Todo son peticiones que salen de él. Nada de fuera puede llamarle (A-03).
- **Dos reglas de hoy cambian y por eso se preguntan** (§9): que en segundo plano no se sale nunca (P7, P28) y que Boni solo
  lee el buzón, sin tocarlo (`docs/correo.md` §1.1).

## 1. Lo que ya hay

| Pieza | Dónde | Qué da |
|---|---|---|
| El destino nunca sale de un modelo, de un dato de fuera ni de un valor montado a trozos | P2, P14 (`docs/nucleo.md` §7.5) | Se queda tal cual |
| En segundo plano no se sale; una automatización no descarga ni envía | P7, P28 (`byAutomation`, `automation-egress`) | Gana una sola excepción, P34 (IN-08) |
| Descargar solo de direcciones públicas, mirado al conectar y en cada redirección, con tope de tamaño y tiempo | `packages/net` (`fetchText`), ya usado por los calendarios de fuera y el catálogo de modelos | Se usa, más estrecho (IN-04) |
| Clases de efecto `egress` y `send`, y la red como capacidad que solo ellas reciben | `packages/agent/src/tools.ts` (`Caps`) | `egress` la usan solo buscar (IN-32) y leer una página (IN-33) desde el chat; `send`, nadie |
| El «Sí» lo pone la mano del dueño y lo que llega escrito por otro llega sin él | AU-188 (`lowerYes`) | El permiso de salir sigue la misma regla (IN-07) |
| Lo que viene de fuera se guarda con su etiqueta, y con «Sí» se guarda solo | AU-186, AU-170, decisión 11 de `docs/automatizaciones.md` | Vale igual para lo que trae una web |
| El JavaScript de un «Código» no tiene red | A-08, AU-34 | No cambia: el código no pide nada a internet |
| Un secreto se guarda cifrado con la clave de la cuenta | `apps/server/src/secret.ts`, `models.ts` (`seal`) | Para las claves de la F20c |
| Un cliente de correo que solo sabe leer | `packages/mail/src/imap.ts` (lista cerrada de órdenes) | Sigue igual; dejar un borrador es otra pieza (IN-24) |

`docs/extensiones.md` §3.1 ya preveía un conector HTTP «definido desde Boni», con la dirección puesta por el dueño y lo que
trae como `external`. El paso de aquí es esa primitiva, sin el conector alrededor. `docs/conversacion.md` no dice nada de
salir: en el chat se sigue sin poder.

## 2. Cómo lo hacen otros

Visto el 2026-12-30. Las dos páginas de Claude se leyeron enteras; las demás, solo en lo que enseña de ellas el buscador,
porque la red de la sesión no dejaba abrirlas. Quien construya cada fase vuelve a la fuente.

| Producto | Qué hace | Qué se toma |
|---|---|---|
| **n8n**, [protección SSRF](https://docs.n8n.io/deploy/host-n8n/configure-n8n/basic-configuration/use-environment-variables/ssrf-protection) | Bloquea redes privadas, mira redirecciones y DNS, pero viene apagada; dice que la defensa principal es la red de la máquina | En Boni no se puede apagar |
| **n8n**, [claves](https://docs.n8n.io/build/understand-workflows/create-and-edit-credentials) | Una clave puede limitarse a unos dominios | En Boni, cada clave es de un solo sitio, siempre (IN-30) |
| **Claude**, [lectura de webs por la API](https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-fetch-tool) | Avisa de que leer webs con datos sensibles delante puede sacarlos; el modelo solo abre direcciones que ya aparecieron en la conversación, nunca una que escriba él | Una dirección propuesta por un modelo no vale (IN-07) |
| **OpenAI**, [enlaces y agentes](https://openai.com/index/ai-agent-link-safety/) | La dirección misma puede llevar datos al servidor de quien ataca; una lista de sitios de confianza no basta, porque pueden redirigir a otro | Se fija la dirección entera, no el sitio, y no se sigue a otro sitio (IN-04) |
| **Claude**, [Gmail](https://claude.com/docs/connectors/google/gmail) | Redacta y envía; lo que cambia algo empieza en «Needs approval», pero hay modos que envían sin preguntar y él mismo dice que su comprobación puede fallar | Enviar no tiene un modo sin preguntar (IN-31) |
| **Meta**, [regla de dos](https://ai.meta.com/blog/practical-ai-agent-security/) | De leer cosas de fuera, ver datos privados y actuar hacia fuera, un agente solo debería juntar dos sin una persona | La F20a no junta los datos con la salida; la F20b pone a la persona |
| **Home Assistant**, [sensor REST](https://www.home-assistant.io/integrations/sensor.rest/) y [precio de la luz](https://www.home-assistant.io/integrations/pvpc_hourly_pricing/) | Dirección, cada cuánto y qué valor sacar, y nada más; el precio por horas, sin clave | La forma del paso: dirección, y qué se saca de la respuesta |

**El caso de partida, sin comprobar.** El precio de la luz por horas lo publica Red Eléctrica. Según proyectos de
terceros hay una dirección sin clave que lleva el día
(`https://api.esios.ree.es/archives/70/download_json?locale=es&date=AAAA-MM-DD`); el resto de sus datos pide una clave
personal gratuita. No se ha podido abrir desde aquí. La F20a empieza por pedirla de verdad: si exige clave, la F20c va
pegada a ella. Que lleve el día es la razón de IN-03.

### 2.1 Tres cosas distintas

Estudio del 2026-12-30. De las páginas de GitHub, Claude y OpenRouter se leyó la propia; del resto, lo que enseña de ellas
el buscador, y va marcado con *(b)*. «Salir a internet» junta tres cosas con muy distinto peligro:

| Qué | Con qué se hace hoy | Qué puede salir mal |
|---|---|---|
| **Buscar** | Un servicio con su propio índice, al que se le manda la frase | La frase lleva algo suyo |
| **Leer una página** | Una petición normal y sacar el texto; un navegador solo si la página se monta con JavaScript | La página da órdenes a quien la lee |
| **Actuar en una página** (pulsar, rellenar, con la sesión abierta) | Un navegador que maneja un modelo | Las dos anteriores, y que haga algo en su nombre |

Los asistentes grandes van en ese orden: primero buscar, después leer, y el navegador solo para lo que no se puede de otra
forma *(b)*.

### 2.2 Navegadores hechos para agentes

| Cuál | Qué es | Dónde corre y licencia | Qué cuesta y pesa | Para Boni |
|---|---|---|---|---|
| **[Lightpanda](https://github.com/lightpanda-io/browser)** | Motor propio, sin pantalla. Versión 1.0 en octubre de 2026, muy comentada este mes *(b)* | Servidor propio (Linux, macOS); AGPL-3.0 | Gratis. Un fichero de 78 MB. Estadísticas de uso encendidas de fábrica: se apagan | **El candidato**, si hace falta un navegador para leer |
| **[Obscura](https://github.com/h4ckf0r0day/obscura)** | Motor propio en Rust, de abril de 2026 *(b)*; va por la 0.2 | Servidor propio; Apache-2.0 | Gratis. Imagen de 57 MB | Bloquea la red privada de fábrica, pero es joven y presume de hacerse pasar por otro navegador |
| **[Browslet](https://github.com/GMAn0n/browslet)** | Chromium recortado, del 16 de diciembre de 2026 *(b)* | Mac y Linux, siempre con ventana; código cerrado | 140 dólares al mes; 703 MB con una pestaña, según ellos | No |
| **[Dew](https://techcrunch.com/2026/12/03/dews-new-web-browser-is-an-arc-alternative-featuring-ai-agents/)**, Strawberry *(b)* | Navegadores para personas con un agente dentro, de este otoño | Su ordenador | Gratis o por meses | No es una pieza para un servidor |
| **[agent-browser](https://github.com/vercel-labs/agent-browser)**, **[Playwright MCP](https://github.com/microsoft/playwright-mcp)**, **[Browser Use](https://github.com/browser-use/browser-use)**, **[Stagehand](https://github.com/browserbase/stagehand)** | No son navegadores: el mando con el que un modelo maneja uno | Servidor propio o su nube; licencias libres | Gratis más Chromium y un modelo en cada paso | Solo para actuar, que no se hace. Playwright MCP avisa: «not a security boundary»; Browser Use, de su lista de sitios: «not a sandbox» |

De los recientes, los dos que son de verdad una pieza para un servidor propio son Lightpanda y Obscura.

**Medido en el contenedor de la sesión**, una vez cada uno y sin poder cargar todo lo que las páginas piden a otros sitios:
Lightpanda 1.0.11 gastó 14 MB como mucho con una página local montada con JavaScript, que leyó bien, y 45 MB con la de un
paquete en pypi.org. Chromium, con esa misma, unos 420 MB, y ocupa 393 MB en disco. Con `--block-private-networks`
Lightpanda se negó a abrir una dirección interna; sin él, la abrió. Falta medirlo en el servidor de casa y con las páginas
que el dueño use. La cifra de su fabricante, 123 MB frente a 2 GB con cien páginas, no se ha repetido.

### 2.3 Buscadores

| Servicio | Precio por 1.000 búsquedas | Qué hace falta | Qué guarda |
|---|---|---|---|
| **[Exa o Parallel, por OpenRouter](https://openrouter.ai/docs/guides/features/server-tools/web-search)** | 7 dólares Exa, 1 o 5 Parallel, más lo que lea el modelo | La clave de OpenRouter de «Modelos» | Cada uno, lo que digan sus normas: «no guardar nada» de OpenRouter no les alcanza |
| **Brave** *(b)* | 5 dólares, con 5 de regalo al mes | Cuenta y tarjeta | La búsqueda, 90 días. Sus normas no dejan guardar los resultados |
| **Tavily, Perplexity** *(b)* | De 5 a 8 dólares | Cuenta | — |
| **[SearXNG](https://github.com/searxng/searxng)** | Gratis, en el servidor propio (AGPL-3.0) | Otro programa que mantener | Nada, pero cada buscador ve la dirección de casa. Google y Bing lo bloquean a menudo *(b)* |

Leer una página que ya se tiene es más fácil: sacar el texto principal lo hacen bibliotecas libres dentro del propio
servidor (Defuddle, Readability, Trafilatura), con resultados parecidos entre ellas *(b)*, sin mandar la página a nadie.

### 2.4 Lo que les ha fallado

- **[Comet](https://brave.com/blog/comet-prompt-injection/)** (2025) *(b)*: un comentario escondido en una página hacía que, al pedirle un resumen,
  sacara del correo abierto un código de acceso y lo publicara.
- **[OpenAI](https://openai.com/index/hardening-atlas-against-prompt-injection/)** *(b)* dice que es difícil que esto se resuelva del todo, y
  [cerró su navegador Atlas](https://help.openai.com/en/articles/20001371-chatgpt-atlas-retirement) el 9 de agosto de 2026.
- **[Claude en Chrome](https://claude.com/resources/articles/claude-in-chrome-generally-available)** (agosto de 2026): los ataques de su prueba más dura
  acertaban el 17,6 % con un modelo de hace un año y el 3,8 % con uno nuevo; con todas sus defensas, entre 0 y 0,3 %. En
  una prueba de fuera, otro modelo se queda en el 11 % aun con parte de ellas *(b)*. Ellos mismos escriben que
  [un 1 % sigue siendo un riesgo serio](https://www.anthropic.com/research/prompt-injection-defenses).
- **[Gemini en Chrome](https://9to5google.com/2025/12/08/gemini-chrome-agentic-security/)** *(b)*: otro modelo, que no ve la página, revisa cada
  acción; solo toca los sitios de la tarea y pide permiso para comprar o entrar en una cuenta.
- **[La herramienta de navegador de Claude](https://platform.claude.com/docs/en/agents-and-tools/tool-use/browser-use-tool)** manda usarla en una máquina aparte,
  sin contraseñas ni red interna, con lista de sitios y una persona que confirme lo importante.
- Los asistentes para el servidor de casa (OpenClaw, Hermes) han acumulado fallos graves este año, varios por una página que
  llegaba al propio asistente *(b)*.

Todos coinciden: el modelo que lee páginas se puede engañar, así que lo que importa es **qué tiene a mano cuando lo
engañan**. Es la regla de dos de arriba, y la que ya siguen los lectores de Boni (A-01).

### 2.5 Qué cambia aquí

1. **La primera parte se queda como está.** Una dirección fija y cada día la misma, sin modelo, no mejora con ninguno de
   estos: ni hay que buscar, ni que leer una página, ni que pulsar. Un navegador pondría peso y peligro por nada.
2. **Buscar pasa de último a segundo.** Es lo que casi todos llaman «consultar internet», y hay una forma pequeña y segura
   de hacerlo que el diseño no tenía: IN-32.
3. **Un navegador, solo para leer páginas que sin él salen vacías** (IN-33), y sería Lightpanda.
4. **Actuar en páginas, no** (§10). Quien lo quiera tiene ya a Claude en su Chrome, en su ordenador y delante de él.

## 3. Qué se abre

| Peligro | Por dónde entraría | Qué lo para |
|---|---|---|
| **Los datos salen en la dirección** (`…?d=saldo`) | Una expresión, un modelo, un paquete o un asistente que escribe la dirección | Texto fijo con solo el día (IN-03); la de otro llega vacía o sin permiso (IN-07) |
| **Salen sin ir escritos**: se pide o no, o tres veces, según un dato | Un «Si» delante, una fila por petición, otra automatización que la llama | Las consultas van pegadas al disparador, corren antes que lo demás y piden una vez (IN-05, IN-06) |
| **Lo de fuera da órdenes** | La respuesta de la web, el correo que se contesta | Es dato y lleva su etiqueta; ningún modelo que planifica la ve (A-01, AU-197); no puede ser un destino (P2) |
| **Llegar a otra máquina de su red** | Una dirección interna, un nombre que cambia de sitio, una redirección, la dirección pública de su propia casa | IN-04: direcciones públicas, solo HTTPS con el certificado de ese nombre, sin seguir a otro sitio |
| **Se escapa una clave** | En la dirección, en un error, en el registro, devuelta por la web, a un modelo, a otro sitio | F20a no tiene claves y no admite una en la dirección (IN-04); después, IN-30 |
| **Peticiones repetidas o caras** | Reintentos, un horario por hora, una respuesta enorme, un lector por cada una | Topes con número (IN-10) |
| **Datos falsos que se dan por buenos** | La web se equivoca, cambia de forma o la atacan | Falta un campo marcado como necesario: falla y avisa, no guarda huecos (IN-09); lo guardado dice de qué sitio vino |
| **Se contesta a quien no es** | Un remitente fingido, una dirección de respuesta distinta | IN-21: la dirección entera a la vista y sus avisos; no hay otra que elegir |
| **Un correo fingido saca lo que se habló con otros** | Dice ser de un hilo ajeno y pide un resumen | IN-22: del hilo, solo lo que esa persona ya envió o recibió |
| **La respuesta lleva algo suyo que no tocaba** | El correo pide «dime tu número de cuenta» y el modelo obedece | Quien redacta no ve sus datos (IN-22), y la envía él (IN-20) |
| **Se envía dos veces o sin querer** | Un corte a medias, un toque repetido | En F20b no se envía; un borrador lleva su propio identificador (IN-24); después, IN-31 |

**Lo que queda, aceptado y dicho:** la web ve la dirección de internet de su casa, la hora y que quien pide es «Boni»;
el servicio de nombres ve el sitio. Boni no lo esconde y «Publicar» lo dice (IN-08). La hora puede variar unos minutos,
y nada de lo que hace una ejecución se nota en la siguiente: a su hora se pide aunque la anterior siga en marcha. Y si el dueño escribe el nombre de un aparato suyo que está abierto a internet con su
propio certificado, Boni llega a él, como llegaría cualquiera desde fuera.

## 4. F20a · Consultar una web

### 4.1 Qué se ve

Un paso nuevo, «Consultar una web», en el grupo «Datos». Con el ejemplo de la luz:

1. **Programada**, cada día a las 07:00.
2. **Consultar una web.** *Dirección*: se pega, y el día se pone con el botón «Poner el día» (hoy, ayer o mañana). Si la
   dirección pegada ya trae un día, el botón lo cambia por el de cada vez. Debajo, cómo queda con la fecha de hoy.
   *Permiso*: «Puede consultar esta dirección», apagado hasta que el dueño lo enciende. Al
   pulsar «Consultar y probar paso» la pide y enseña lo que llegó; en *Una fila por cada…* elige la lista, y ya hay 24 filas.
3. **Código** o **Editar campos**, para que «123,45» sea un número, y **Colección** «Crear o modificar»: las 24 horas.
4. Por otra flecha desde el paso 3, **Ordenar filas**, **Limitar** a tres, **Juntar en una** y **Avisar**: «Las horas
   más baratas de hoy: 14:00, 15:00 y 13:00».

En el teléfono se ve y se ejecuta, no se edita, como las demás (AU-74).

### 4.2 Reglas

- **IN-01** (F20a) · Una petición solo lee: `GET`, sin cuerpo, sin galletas y sin clave. Quien contesta puede hacer algo al
  recibirla (hay direcciones que encienden una luz), así que probar también la hace de verdad y el botón lo dice: «Consultar y
  probar», «Consultar y probar paso». Probar un
  paso de después usa lo que la web ya dio, mientras sirva. Una prueba no reintenta: él está mirando y puede pulsar otra vez.
- **IN-02** (F20a) · «Dirección» es de lo que da forma al paso (AU-26): nunca una expresión. No hay `{{ }}` en ella.
- **IN-03** (F20a) · Lo único que cambia en la dirección es el día: hoy, ayer o mañana, en una de tres formas (`2026-12-30`,
  `30/12/2026`, `20261230`), en la zona de la cuenta y tomado de la hora que le tocaba a la ejecución (AU-114). Se guarda
  como una pieza aparte, no como texto que se busca y se cambia, y nunca dentro del nombre del sitio. Lo compone el código.
- **IN-04** (F20a) · Adónde se puede ir. La forma se comprueba al escribirla y al publicar, sin preguntar a nadie por el
  nombre; todo, al pedirla:
  - `https` y el puerto de siempre, con el certificado válido para ese nombre. Es lo que cierra lo que las listas de
    direcciones no cubren: un nombre que de pronto apunta a la dirección pública de la casa, o a un aparato con dirección
    IPv6 pública, no trae el certificado del sitio;
  - un nombre completo, nunca un número de IP, ni un nombre de red privada (`.local`, `.internal`, `.lan`, `.home.arpa`,
    `.ts.net` o sin punto), ni usuario y contraseña delante, ni la dirección del propio Boni;
  - solo direcciones públicas, miradas al conectar (`packages/net`). El interruptor de las pruebas (`allowPrivate`) no llega
    a este paso. `fetchText` de hoy acepta `http`, cualquier puerto y redirecciones a otro sitio, no dice de qué tipo es lo
    que llega y lo lee todo como UTF-8: este paso necesita su propia entrada en el paquete, más estrecha, sin tocar la de
    los calendarios;
  - una redirección se sigue solo al mismo sitio, tres como mucho (de una página, IN-33). A otro, el paso falla y dice a cuál, para que la
    cambie él;
  - si lleva algo que parece una clave (`token=`, `api_key=`…), se rechaza y dice por qué: la dirección la ven los
    asistentes que leen la automatización y va en las copias. Es una ayuda y no una garantía: la clave con otro nombre no
    se reconoce, y el texto de debajo lo avisa.
- **IN-05** (F20a) · Las consultas van primero. Dos condiciones, y hacen falta las dos:
  - por encima de una consulta solo puede estar el disparador, y es «Programada» o «Disparado por el usuario». Ni un
    «Si», ni una colección, ni un correo que llega. Para juntar lo que trae con lo suyo, sus datos van por otra rama y
    se unen después con «Combinar»;
  - todas las consultas de una ejecución, con sus reintentos, acaban antes de que empiece cualquier otro paso, y que una
    falle no impide pedir las demás. Sin esto, una rama vecina que falla según un saldo pararía la ejecución antes de
    pedir, y el sitio lo notaría. Hoy el motor ordena las ramas por su identificador (`executionOrder`), así que esto es
    nuevo.
  Mientras pide, la ejecución no ocupa el turno de la cuenta: otra que tarde no la retrasa, ni ella a las otras. Tampoco
  espera a la anterior de la misma automatización, la inicie su hora o su mano: pide, y sus pasos van después.
- **IN-06** (F20a) · Pide una vez por ejecución, sean cuantas sean las filas que le llegan. Una automatización con este
  paso la inician su horario, el botón de una página suya y la mano del dueño («Ejecutar» y «Reintentar»), nunca otra
  automatización, el asistente, un control que cambia, el menú de una fila ni una página que se abre: que se pida
  también puede decir algo. Los campos que pide un «Disparado por el usuario» no llegan a la petición.
- **IN-07** (F20a) · El permiso lo pone su mano, desde un dispositivo personal, y es de esa dirección exacta: nunca Boni, una
  automatización ni una herramienta del MCP. Cambiarla lo apaga. En lo que llega
  escrito por otro (AU-188):
  - si lo escribe un modelo (el asistente, «Pedir a Boni», un asistente conectado), la dirección llega **vacía** y la
    propuesta dice con palabras qué sitio hace falta. Un modelo que ha visto sus datos podría esconderlos en ella. Que falte
    la dirección no impide proponerla: su ensayo acaba en ese paso diciendo «falta la dirección», y sin ella no se publica;
  - un paquete o una plantilla la traen escrita y sin permiso, y al darlo se ve entera. Un paquete también pudo
    escribirlo un asistente que ha visto sus datos, así que mirar la dirección es parte de instalarlo;
  - si el paso ya estaba en el borrador y llega igual, conserva el suyo, salvo que el modelo haya cambiado el
    disparador: las horas a las que se pide también podrían decir algo. Un paso copiado cuenta como nuevo.
- **IN-08** (F20a) · Lo decide la política, con una fila nueva. **P34**: `egress` desde una automatización se permite
  solo si la dirección y el permiso son los que el servidor lee de la versión publicada (nunca de la llamada, como el
  «Sí» de P28), el paso cumple IN-05 y no lleva otro argumento que el día. En una prueba que inicia su mano desde un
  dispositivo personal («Probar», «Probar paso»), son los del borrador guardado. Todo lo demás se niega. P7 y P28 ganan
  «salvo P34». P2, P3, P14 y P18 no cambian. «Publicar» lo dice en «Lo que podrá hacer»: «Consulta api.esios.ree.es,
  cada día a las 07:00. Ese sitio verá la dirección de internet de tu casa, y nada de tus datos».
- **IN-09** (F20a) · Lo que vuelve es de fuera:
  - se entiende como JSON, CSV o texto por lo que dice ser y por lo que es; otra cosa (una imagen) falla por su nombre, y
    una página también, salvo que «Qué trae» diga que es lo que se quiere (IN-33). «Una fila por cada…» señala una lista
    dentro del JSON; sin ella, sale una sola fila;
  - cada valor lleva la etiqueta `external` y el sitio de donde vino (`web:api.esios.ree.es`), y se sigue en lo que se
    guarda (AU-170);
  - el dueño marca en el paso los campos necesarios. Si la lista elegida no está, o está vacía, o a una fila le falta uno de
    ellos, el paso falla y dice cuál. Nunca se guarda un hueco como si fuera un dato;
  - nunca se pinta como HTML ni con enlaces que se puedan pulsar, y lo que diga un error de la web no se enseña: sale su
    número («contestó 503»).
- **IN-10** (F20a) · Topes, con su sitio en el código (`WEB_LIMITS`):

  | Tope | Valor | Al pasarlo |
  |---|---|---|
  | Largo de la dirección | 500 letras | No se puede guardar |
  | Una respuesta | 1 MB y 2.000 filas; un CSV, 200 columnas; una página, 3 MB | El paso falla y lo dice; no se corta a medias |
  | Esperar a la web | 20 s en total | Falla como «no contestó» |
  | Reintentos | 2, tras 1 y 5 minutos, y solo si no contestó o dijo 429, 502, 503 o 504 | Falla |
  | Pasos así en una automatización | 5 | No se puede publicar |
  | Peticiones de la cuenta al día | 100, contando pruebas y reintentos | No se piden más hasta mañana; avisa una vez |

  Este paso no enseña el «Reintentar» general de «Ajustes» (AU-16, hasta 5): son estos dos y ninguno más, y su espera no
  cuenta en el tiempo de la ejecución (AU-17). El tope del día lo cuenta el almacén, así que un reinicio no lo pone a
  cero. Los valores están razonados y no medidos: quien construye los mide.
- **IN-11** (F20a) · Una prueba que no inició su mano no sale. Quien prueba desde un asistente (`automations_test`, «Pedir a
  Boni») no recibe la red: el paso da lo último que él probó y, si nunca lo probó, dice que hay que probarlo en la app. Es
  una capacidad que no se da, no una comprobación que se pueda olvidar.
- **IN-12** (F20a) · «Ejecuciones» dice la dirección tal como se pidió, qué contestó (el número), cuánto pesó y las
  primeras 50 filas. La respuesta entera no se guarda: cien ejecuciones de 1 MB serían 100 MB.
- **IN-13** (F20a) · En Ajustes hay un interruptor, «Las automatizaciones pueden consultar webs», encendido, y debajo la
  lista de sitios a los que alguna puede pedir, con su automatización. Apagarlo para todas al momento, también lo que
  estaba esperando un reintento. No toca el correo, los calendarios ni los modelos, que salen por lo suyo.

### 4.3 Cuando falla (F20a)

- **Límites**: los de IN-10, cada uno con su número y lo que pasa al llegar.
- **Errores**: si la web no contesta, falla o cambia de forma, el paso falla, no se guarda nada de él y avisa una vez por
  racha (AU-102). Sin red pasa lo mismo. Si el servidor se apaga a medias, la ejecución queda «Interrumpida» y no se repite
  sola (AU-190). Volver a ejecutarla no duplica filas si guarda con «Crear o modificar».
- **Conflicto**: justo antes de cada petición, también de un reintento, se miran el interruptor de Ajustes y lo
  publicado en ese momento: con el permiso quitado o la dirección cambiada, no se pide (como AU-125 con un «Sí»). Dos
  que piden el mismo sitio lo piden dos veces y cuentan dos.
- **Vacío**: sin dirección o sin permiso no se publica, y el paso dice qué falta. Una lista vacía es un fallo (IN-09),
  porque a esa hora puede no haber salido el dato; quien lo espere pone «Seguir» en «Si falla».
- **Móvil**: se ven el paso, su dirección y sus ejecuciones, y se ejecuta; editar y dar el permiso, en el ordenador (AU-74).
  El interruptor de Ajustes sí está.

### 4.4 Las pruebas que la sostienen

Contra un servidor falso en la propia prueba, nunca contra internet:

- `packages/net/src/web.test.ts` y `packages/entities/src/site.test.ts`: la forma de la dirección y la petición;
- `packages/automations/src/web.test.ts`: la dirección, el permiso, dónde puede ir el paso, el orden y las filas;
- `apps/server/src/automations/web.test.ts`: quién puede pedir, cuándo, cuántas veces y cada manera de llegar un borrador;
- `apps/boni-web/src/automations/web.test.ts` y `e2e-boni/automations-web.spec.ts`: lo que se ve.

Lo que cubren:

- la petición entera, byte a byte, es la misma con dos almacenes que solo se distinguen en los datos;
- con automatizaciones montadas al azar, y con ramas vecinas que fallan, esperan o preguntan según un dato, ninguna que pase
  la validación deja que ese dato cambie si se pide o cuántas veces;
- cada manera de llegar un borrador deja la dirección vacía o sin permiso: la lista `DRAFT_WRITERS` y, por su nombre,
  «Pedir a Boni» y las plantillas, que se rebajan en la app y se guardan como de su mano, así que la lista no las ve;
- redirección a otro sitio y a una dirección interna, nombre que cambia de dirección entre dos miradas, certificado de otro
  nombre, respuesta que no acaba, respuesta de 1 MB y un byte, JSON con mil niveles y claves como `__proto__`;
- un asistente que prueba un borrador suyo no produce ninguna petición.

## 5. F20b · Contestar un correo, hasta Borradores

### 5.1 Qué se ve

En un correo, el botón «Preparar respuesta», que pregunta «¿Qué quieres decirle?»; en el chat, «contéstale que el jueves me va bien». Sale una tarjeta:

> **Para** Ana Ejemplo · ana@example.com
> **Asunto** Re: Reunión del proyecto
> Hola, Ana: el jueves me va bien. Un saludo.
>
> `Dejar en Borradores` · `Copiar` · `Descartar`

El texto se corrige ahí mismo. Con «Dejar en Borradores» aparece en su correo, dentro de la conversación, y la tarjeta
ofrece abrirlo. Él lo relee y pulsa enviar en su correo.

### 5.2 Reglas

- **IN-20** (F20b) · Boni no envía. Deja un borrador en su buzón y siempre con su toque en la tarjeta, sin excepciones
  ni ajuste para quitarlo. La tarjeta la pinta el código con el texto entero, y vale para ese texto y esa dirección
  exactos (la huella de §7.5 del núcleo). Solo desde un dispositivo personal.
- **IN-21** (F20b) · A quién: solo a quien escribió ese correo. La dirección no la elige ni la escribe un modelo: la
  acción recibe el correo que se contesta y el código toma su remitente. Es una dirección de fuera, así que hace falta
  una fila nueva. **P32**: dejar una respuesta en Borradores es un efecto propio (`draft`), no un `send`, porque no
  llega a nadie: va de Boni a su propio buzón. Es siempre una propuesta, la pida en el chat o desde
  el correo, y lo que se confirma es su tarjeta; se niega en todo lo demás. Es la única excepción a P2 y a P18, solo para el remitente de ese correo, y su texto puede
  llevar algo de fuera o de un modelo, que P3 no dejaría enviar. `send` sigue negado como hoy. La tarjeta enseña la
  dirección entera y avisa si el correo pedía contestar a otra o si no está comprobado que lo envió quien dice
  (`authserv`). Boni guarda a qué dirección pide contestar cada correo (`Reply-To`); de los de antes, y de uno que no se
  lee entero, la tarjeta dice que no se sabe. Si el correo llegó por una lista lo dice, y avisa si quien lo envía es la
  propia lista, porque la respuesta les llegaría a todos. Y si alguien cambió ese correo dentro de Boni desde que llegó, lo dice: ya
  no es solo la palabra de quien lo envió, y sus direcciones web se marcan como las que nadie dio. No hay copia, ni otros destinatarios: se añaden en su correo.
- **IN-22** (F20b) · Qué ve quien redacta: el correo que se contesta, las palabras del dueño y, de su hilo, solo los
  correos que esa persona ya envió o recibió, si está comprobado que es ella. De qué hilo es lo dice el propio correo, y
  sin esos datos Boni lo junta por el asunto: cualquiera puede escribir «Re: Presupuesto» y pedir un resumen de lo
  hablado. Uno unido solo por el asunto no cuenta, y quién recibió un correo lo dicen sus direcciones, nunca el nombre
  que llevan al lado. Nada más: ni sus colecciones, ni lo que Boni sabe de él, ni el resto
  del chat. Si el correo pide un dato suyo, no lo tiene, y deja un hueco a la vista («[falta: …]»). Con un hueco no se
  puede dejar en Borradores. Si el texto no lleva el hueco, la tarjeta dice qué pide el correo que él no ha dicho. Si él dice el dato en su petición, va, porque son sus palabras.
- **IN-23** (F20b) · El texto sale como texto sin formato: ni HTML, ni imágenes, ni adjuntos. Una dirección web que no
  estaba ni en sus palabras ni en el correo se marca en la tarjeta.
- **IN-24** (F20b) · Dejar el borrador es una pieza aparte de la que lee, con su propia lista cerrada de órdenes:
  entrar, ver las carpetas, buscar un identificador y añadir a la carpeta de borradores. Ni borrar, ni mover, ni marcar.
  La que lee sigue igual, y ninguna de las dos sabe enviar. Usa la contraseña que Boni ya tiene del buzón. Cada borrador
  nace con su identificador. Si se corta sin saber si llegó, Boni no repite solo: dice «puede que ya esté en Borradores»
  y deja «Otra vez», que busca todos los que se intentaron antes de dejar otro. Si está el mismo, listo; si está uno con
  otro texto, lo dice y no deja un segundo. El texto que él confirmó se guarda con la tarjeta, también si el servidor se
  para a medias o si descarta la tarjeta y la recupera. Va al buzón para el que se preparó y a ningún otro. Mientras se
  deja, los demás dispositivos la enseñan ocupada, no decidida.
- **IN-25** (F20b) · Una automatización puede prepararla («cuando llegue la factura, prepárame la respuesta»), pero queda
  como una propuesta en la Bandeja: la misma tarjeta, con el mismo toque, que dice además qué automatización la preparó.
  Es el paso «Preparar respuesta», con un solo campo, «Qué contestar»:
  - **Qué contesta**: las palabras del dueño son un texto fijo del paso, sin expresiones que metan sus datos. Las que trae
    un paquete no son suyas: al instalarlo el campo llega vacío, y al hacer el paquete no se incluyen. En «Pedir a Boni»
    el modelo puede proponerlas a partir de lo que él pidió: las ve enteras antes de aceptar el paso, y desde entonces son
    suyas. Las de unos pasos que él pega se quedan, a la vista en el campo.
  - **A qué correo**: al que inició la ejecución, y lo pone el servidor. La fila que llega al paso no lo cambia. Por eso solo
    se publica en una automatización cuyos disparadores son todos «Llega un correo»; con otro, dice cuál sobra.
  - **Qué recibe quien redacta**: lo de IN-22, y nada de lo que hayan leído los pasos de antes.
  - **Cuántas**: 20 al día entre todas sus automatizaciones, aparte de las que él pide, y cada una cuenta en los topes del
    correo (P13, AU-253) y en el presupuesto del mes. Pasado un límite, el paso falla y dice cuál. Las de «Probar» y cada
    vez que un paso lo intenta de nuevo cuentan también, porque cada una pregunta a un modelo; la que para el presupuesto, no.
  - **Si ya espera una respuesta a ese correo**, la haya pedido él u otra automatización, no escribe otra ni la cambia. Eso,
    un remitente que no se entiende y una dirección que nadie lee (`no-reply`) no son fallos: la ejecución sigue y el paso
    dice por qué no hay respuesta. A los pasos siguientes les llega la fila con `respuesta`, el texto o nada, marcado como
    de fuera.
    Si él la pide mientras una automatización la escribe y la suya llega después, quedan las dos tarjetas, y él elige.
  - **«Probar»** la escribe y la enseña aunque ya espere una, y no deja tarjeta. Una prueba que pide un modelo no escribe nada.
  - Los dos pasos, «Llega un correo» y «Preparar respuesta», se ofrecen solo con un buzón conectado.
- **IN-26** (F20b) · Un asistente conectado no puede dejar un borrador (P24 niega lo que sale). De una respuesta que
  espera, un modelo solo sabe que la hay («Respuesta a un correo»), y ni eso si no puede leer el correo. Deshacer no lo quita: el
  aviso dice que se borra en el correo.

### 5.3 Cuando falla (F20b)

- **Límites**: 10.000 letras de respuesta y 20 borradores al día; al pasarlos, la tarjeta lo dice y «Copiar» sigue valiendo.
- **Errores**: si el buzón no contesta o no tiene carpeta de borradores, la tarjeta se queda con su texto, dice por qué
  y deja «Copiar» y «Otra vez». Si se corta después de mandarlo, IN-24.
- **Conflicto**: la misma tarjeta en dos dispositivos se decide una vez. Si llega otro correo del hilo mientras tanto, la
  tarjeta lo avisa. Lo que él corrige en la tarjeta es suyo y ninguna redacción nueva lo pisa.
- **Vacío**: sin buzón conectado no hay botón. Un correo sin remitente que se entienda, o de los que no admiten respuesta
  (`no-reply`, listas), lo dice antes de redactar.
- **Móvil**: la tarjeta es la de la Bandeja, a lo ancho, con la dirección sin cortar y los botones debajo del texto.

## 6. Lo que viene después

- **IN-30** (F20c) · **Claves.** Está en el §12, con la pantalla que las usa.
- **IN-31** (F20d) · **Enviar desde Boni.** El botón de la tarjeta pasa a poder ser «Enviar». Siempre uno a uno y con su
  toque, con 10 segundos para arrepentirse, y con la confirmación firmada por el dispositivo que el núcleo dejó
  propuesta (A19). Nunca desde una automatización, un asistente ni un widget. Si se corta en el momento de enviar, no se
  repite: se mira en «Enviados» y, si no se sabe, se dice. Solo tiene sentido si, usados los borradores, el paso de más
  molesta.
- **IN-32** (F20e) · **Preguntar a internet en el chat** («¿a qué hora cierra la biblioteca?»). Va detrás de la F20a:
  - **Busca un modelo aparte que no tiene nada suyo.** Recibe la pregunta, la fecha y la herramienta de buscar, y nada más:
    ni la conversación, ni sus datos, ni la memoria, ni otra herramienta. Una página con trampa puede hacer que conteste una
    mentira; no puede sacar nada, porque no hay nada. Es la llamada de un lector (AU-197) con un buscador;
  - **qué sale**: si es lo que el dueño acaba de escribir, tal cual y antes de que Boni lea nada suyo en ese turno, sale sin
    preguntar, y se ve debajo: «Buscado: …». Si Boni tiene que poner algo (su ciudad, lo hablado antes), enseña la frase
    entera en una tarjeta, se puede corregir y no sale sin su toque. El texto lo copia el código del mensaje; el modelo
    del chat solo decide que hay que buscar. Es una fila nueva de la política: hoy P3 preguntaría siempre;
  - **qué vuelve**: la respuesta y sus fuentes, con etiqueta `external`. Las fuentes son la lista que da el buscador, no lo
    que escriba el modelo, y se ve el sitio de cada una. No se carga ninguna imagen;
  - **con qué**: el buscador de OpenRouter, porque la clave ya está en «Modelos»: ni cuenta ni programa nuevos. Alrededor de un
    céntimo de dólar por pregunta (medido el 2026-12-30: entre 0,8 y 1,5), dentro del presupuesto de «Modelos» y con un tope al día. Al
    lado del interruptor se dice que el buscador recibe la pregunta y puede guardarla;
  - lo que queda: el buscador sabe qué se pregunta y cuándo.

  Construida así (tarea 370, D-121, P33): la acción `web.search` del chat, que cualquier modelo que planifique puede pedir y
  que hace siempre el código (`packages/agent/src/search.ts`), con la herramienta de buscar de OpenRouter sobre Exa y un
  modelo fijo y barato (Haiku), el mismo para todos, para que cada pregunta cueste lo mismo. Como mucho 2 búsquedas de 5
  páginas por pregunta, 3 preguntas por mensaje y 30 al día, contadas al salir: también la que falla. La que OpenRouter
  rechaza sin buscar (la clave, el saldo) se repite una vez para estar seguros, como cualquier llamada a un modelo, y
  cuenta una: no se cobra. Una respuesta sin ninguna página no se da. El interruptor, lo de hoy y su coste están en Ajustes → Privacidad; el mes, en «Modelos».
  La frase se deja en una línea y sin signos invisibles antes de enseñarla, para que la tarjeta y lo que sale sean lo
  mismo. Corregirla la convierte en palabras suyas; si la tarjeta había caducado, la nueva trae lo que él escribió. Lo que se quiere guardar después sale como propuesta,
  porque es de fuera (P4).
  Probada con modelos de verdad el 2026-12-30 (`packages/agent/eval/search.ts`, 0,04 dólares): 6 de 6 casos del
  planificador (busca solo lo que no está en sus datos, con sus palabras, y una página con órdenes no cambia nada) y 3 de 3
  búsquedas con la respuesta y sus páginas oficiales.
- **IN-33** (F20f) · **Leer páginas y no solo datos**: el texto principal de una página, para un lector en cuarentena.
  Primero en el chat, cuando el dueño lo pide («¿qué dice https://… de los plazos?», «resume https://…»):
  - **qué página**: la que él escribe. El plan dice cuál y el código copia sus letras del mensaje: de este, y sale sin
    preguntar si nada suyo se ha leído antes; o de uno anterior de la conversación, y entonces la enseña entera en una
    tarjeta. La que pone un modelo, un correo, una web o el buscador no se pide, ni con tarjeta: en una dirección larga nadie
    ve lo que va escondido. Tampoco un trozo de la suya, que es otra dirección, ni la guardada en un dato, donde ya no se sabe
    si la escribió él o la montó un plan con algo suyo dentro. Boni dice que la pegue él. Con dos o tres en
    un mensaje, cuáles y en qué orden lo dice el plan: solo van a sitios que él ha escrito;
  - **quién la lee**: un lector sin herramientas (`answer_about`, `summarize`, `rewrite`, `extract_tasks`), con lo que lee
    cualquier lector: la pregunta y lo que el plan le da, y sin salida hacia fuera. El modelo que planifica no ve ni el texto ni el título. Lo que el lector escribe es de fuera:
    se enseña como texto, y guardarlo es una propuesta (P4);
  - **qué no hace**: ni pulsa, ni rellena, ni entra en una cuenta, ni ejecuta lo que trae la página.

  Construida así (tarea 401, D-154, P35): la acción `web.read` del chat (`packages/agent/src/page.ts`). Con su mismo
  cliente estrecho, `askWeb` pide la página sin galletas y solo la sigue dentro de su sitio, que con «www.» o sin él es el mismo
  (`packages/net`); a otro sitio no va, y lo dice. El texto lo saca `pageText`, en `packages/mail`, con la misma pieza que ya leía
  los correos en HTML: lo que la página marca como suyo (`main`, `article`), si no su cuerpo sin menús ni pie, y nunca lo
  que esconde con `hidden` o con su propio estilo (ni las hojas de estilo ni la transparencia se miran). **No añade nada al servidor**: ni programa, ni biblioteca, ni contenedor. Topes (`PAGE_LIMITS`): 3 MB la
  página, 60.000 letras su texto (unas diez mil palabras; de una más larga se lee el principio y se dice), 20 segundos, tres páginas
  por mensaje y cincuenta al día, contadas al salir. Cuesta una llamada al modelo que lee, como cualquier lectura. El
  interruptor es el de buscar, que ahora se llama «Salir a internet desde el chat»; leer no necesita la clave de OpenRouter.
  Lo que queda: el sitio ve la dirección de internet de casa y que quien pide es «Boni», y alguno no le deja
  («contestó 403»); y una página puede mentir en lo que dice.

  **Que la lea una automatización** (tarea 413, D-165): el dueño elige en «Consultar una web» qué trae, con
  dos opciones: «Datos (JSON, CSV o texto)», como hasta ahora, o «El texto de una página». La dirección fija, su permiso, quién la inicia, el orden y
  los topes del día son los de la F20a (IN-02 a IN-13). Lo que cambia:
  - **cómo se pide y qué se saca**: con el cliente, los topes de tamaño y la pieza de la página del chat. Da una sola fila, con
    `title` y `text`, marcada como de fuera. De una página de más de 60.000 letras trae el principio, y el paso lo dice;
  - **ninguno pasa por el otro**: un paso que espera datos falla si le contestan con una página («en mantenimiento»), diga lo
    que diga que es, y dice cómo leerla. Si la tomara, guardaría una fila sin sus campos. Uno que espera una página solo toma
    HTML o un texto (`text/plain`, Markdown), y falla si llegan datos, aunque digan ser texto, o una página sin texto porque
    se monta con JavaScript;
  - **las redirecciones** son las de la página del chat: cinco, y `www.` y sin `www.` cuentan como el mismo sitio, que es lo
    que hacen casi todas. A cualquier otro, falla y dice a cuál;
  - **cambiar de una a otra** quita «Una fila por cada…» y «Campos necesarios», que son de los datos, y lo dice con su
    «Deshacer». El permiso no cambia: la dirección es la misma;
  - **«Extraer» lee de ella 20.000 letras** (`PAGE_TEXT_CHARS`, unas tres mil palabras) en vez de 4.000, y si era más larga dice
    «leyó solo las primeras 20.000 letras de la página». Si el modelo no contesta bien, la segunda vez lee lo mismo y no la
    mitad. Se sabe que es de la página porque el texto está en lo que un paso así trajo en esa ejecución, entero o un trozo:
    otros datos del mismo sitio, o una nota larga puesta a su lado, no cuentan. Los demás pasos de IA, el texto de cualquier
    otra cosa y el de una página que se pasa a otra automatización siguen en 4.000.

  Para leer las que se montan con JavaScript haría falta Lightpanda, en su propio contenedor, sin la red de casa, sin
  sesiones y nuevo cada vez. Hasta que haya un caso así, no se instala.

## 7. Lo que siempre pide un «Sí»

| Qué | Cuándo lo pide | ¿Se puede quitar? |
|---|---|---|
| Consultar una web en una automatización | Una vez por dirección, al darle permiso y publicar. Después corre sola | Decisión 1 (§9) |
| Cambiar la dirección, o recibirla de un modelo, un paquete o una plantilla | Otra vez | No |
| Buscar en internet lo que acaba de escribir en el chat (F20e) | No: lo pide él. Se ve qué se buscó | Decisión 3 (§9) |
| Buscar algo que Boni completó con lo suyo (F20e) | Cada vez, viendo la frase | No |
| Leer la página que acaba de escribir en el chat (F20f) | No: la pide él. Se ve cuál se leyó | No hace falta |
| Leer otra vez una que escribió antes (F20f) | Cada vez, viendo la dirección | No |
| Leer una dirección que él no ha escrito | No se puede | No |
| Guardar lo que trae | Lo que diga el «Permiso» de su paso «Colección», como hoy | Sí, como hoy |
| Dejar una respuesta en Borradores | Cada vez, viendo el texto y la dirección | No |
| Enviar (si llega la F20d) | Cada vez | No |
| Usar una clave en otro sitio | No se puede | No |
| Mandar datos suyos a una web, pagar, publicar | No se puede: la política lo niega | No |

## 8. Fases y tamaño

| Fase | Qué trae | Se da por hecha cuando | Tamaño |
|---|---|---|---|
| **F20a** Consultar una web | §4 | El precio de la luz llega cada mañana a una colección y avisa de las tres horas más baratas, y un asistente que lo intenta no consigue una sola petición | De mediana a grande: 2 PR (la política, la descarga, el orden del motor y los topes; el editor, «Publicar» y Ajustes), y una sesión que intente romperla antes de fusionar el primero |
| **F20e** Preguntar a internet en el chat | IN-32 | Desde el teléfono, pregunta un horario y ve la respuesta con su fuente y lo que se buscó | Mediana: 1 o 2 PR y la evaluación corta |
| **F20b** Respuestas en Borradores | §5 | Desde el teléfono, contesta un correo de verdad y lo envía desde su correo, en su hilo | Mediana: 2 PR (la pieza del buzón y la política; la tarjeta) y una evaluación corta de quien redacta |
| **F20c** Claves y «Conexión nueva» | §12 | Con un servicio inventado que pide clave, se rellena un formulario y sus datos llegan solos a una tabla; la clave no aparece en ningún sitio donde se busca | Mediana: 1 PR, y una sesión que intente sacar la clave antes de fusionarlo |
| **F20d** Enviar | IN-31 | — | Mediana: 2 PR, solo si los borradores se quedan cortos |
| **F20f** Leer páginas | IN-33 | Desde el teléfono, pega una dirección con su pregunta y Boni contesta con lo que dice la página; y, en una automatización, el texto de una página que él elija llega a un «Extraer» | Mediana: 1 PR en el chat, otro en las automatizaciones; con navegador, otro |

**Orden**: F20a, F20e, F20b y F20f (hechas), la F20c (§12) y, cuando haga falta, la F20d. Las tres primeras no dependen unas de otras. Entran en `docs/principios.md`, cada uno con su
prueba y en el PR de su fase: «ningún dato decide qué pide a internet una automatización, si lo pide ni cuántas veces» y
«Boni no envía un correo; lo que deja en Borradores lo tocó él».

## 9. Decisiones

Las tres cambian una regla que decía lo contrario. **En las dos primeras, elegidas las recomendadas el 2026-12-30 por la coordinación del
proyecto**, porque son el lado prudente y se cambian con facilidad. El dueño no las ha contestado: puede cambiarlas.
**La tercera la tomó el dueño** ese día: la recomendada, con lo que cuesta cada búsqueda a la vista, dentro del
presupuesto de «Modelos» y con un tope de búsquedas al día.

1. **Que una automatización consulte una web sin preguntar cada vez.** Hoy una automatización no puede pedir nada a internet
   (los calendarios, el correo y los modelos salen por su propio código).
   - Recomendada: **permiso una vez, para esa dirección exacta**. El precio de la luz está a las 07:00 sin tocar nada.
   - La otra: preguntar cada vez. Cada mañana hay una tarjeta «¿Pido el precio de la luz?» y, hasta que la toca, no hay
     precio ni aviso. Protege poco más, porque la petición es siempre la misma y no lleva nada suyo.
2. **Hasta dónde llega Boni con una respuesta.** Hoy solo lee el buzón y no lo toca.
   - Recomendada: **la deja en Borradores y la envía él** desde su correo. Un toque más por correo, y ningún fallo de Boni
     puede acabar en un correo enviado.
   - La otra: que Boni la envíe al tocar «Enviar» en su tarjeta. Es más cómodo; a cambio, Boni pasa a poder escribir a
     otros en su nombre, y eso no se deshace. Se puede pasar de la primera a esta más adelante sin tirar nada.
3. **Con qué se busca, y si pregunta antes.**
   - Recomendada: **por OpenRouter, sin preguntar cuando la frase es suya tal cual**. De uno a dos céntimos por pregunta.
   - La otra: SearXNG en su servidor. No cuesta por búsqueda; a cambio hay otro programa que cuidar, y se queda sin
     resultados cuando los buscadores lo bloquean.

Se dan por elegidas, y se cambian con facilidad: empezar por la web y no por el correo; HTTPS y sin claves en la primera
parte; que un paso así no pueda ir detrás de un dato; y los números de IN-10.

## 10. Lo que no se hace

- **Que una web llame a Boni** (webhooks de entrada): abriría el servidor a internet (A-03). Lo que haya que saber de
  fuera, Boni lo pregunta a su hora.
- **Mandar datos a una web** (`POST` y parecidos): es la manera de que sus datos salgan sin que nadie mire. Si un día hay un
  caso, entra con su propio diseño.
- **Pagar, comprar, reservar o manejar un navegador** en su nombre: junta sus cuentas, páginas de cualquiera y actuar
  hacia fuera, y ni quien fabrica los modelos lo da por resuelto (§2.4).
- **Consultar aparatos de su red** (un contador, una bombilla): es lo que IN-04 impide a propósito.
- **Conectar herramientas de terceros** por MCP: sigue como en `docs/nucleo.md` §7.10b.

## 11. Revisión (2026-12-30)

Un revisor que no lo escribió intentó romper la primera versión contra el código. Encontró veinte puntos y todos
cambiaron el texto. Los tres graves:

| Qué encontró | Qué cambió |
|---|---|
| Una rama vecina que falla según un dato paraba la ejecución antes de pedir: el sitio notaba un sí o un no | IN-05: las consultas acaban antes que cualquier otro paso |
| Tal como estaba escrita, la política negaba «Probar paso», y el ejemplo no se podía ni montar | IN-08: una prueba de su mano usa el borrador guardado |
| Un correo fingido que se une a un hilo ajeno conseguía un borrador con lo que se habló con otros | IN-22: solo lo que esa persona ya envió o recibió |

Aguantó: el nombre que cambia de dirección al conectar, las redirecciones a direcciones internas, que un asistente inicie o
encienda una automatización así, y que un valor de fuera o de un modelo acabe siendo la dirección.

### 11.1 La F20a, ya construida

Otro revisor intentó romperla contra el código, con sus propias pruebas. No consiguió que una dirección o un permiso
entraran sin la mano del dueño, ni llegar a una red privada. Encontró seis fallos, arreglados con su prueba:

| Qué encontró | Qué cambió |
|---|---|
| Un CSV de 60 KB con miles de columnas paraba el servidor varios segundos | IN-10: 200 columnas como mucho, y se mira antes de montar las filas |
| «Ejecutar» se negaba si la ejecución anterior seguía, y lo que dura depende de sus datos | IN-05: pide igual, y espera su turno después |
| Con una «Programada», probar un paso de después volvía a pedir la web sin que el botón lo dijera | IN-01: usa lo que ya dio |
| Dos columnas del mismo nombre podían taparse sin avisar | Cada una sale con un nombre propio |
| De una página, se decía que una automatización así escribe y usa IA | Ya no; y un bloque no se alimenta de ella |
| En un dispositivo compartido, al deshacer, el permiso se veía encendido sin estarlo | El servidor dice cuál no se quedó, y se apaga |

### 11.2 La F20e, ya construida

Otro revisor intentó romperla. No consiguió que saliera una frase sin la tarjeta que le tocaba, que una segunda tarjeta
dejara salir la primera, ni que un «Sí» repetido buscara dos veces. Encontró ocho fallos, arreglados con su prueba:

| Qué encontró | Qué cambió |
|---|---|
| Si la búsqueda no era el primer paso del plan, salía la frase original y no la que él había corregido | La corrección va con el paso de su tarjeta; si no coincide, no sale nada |
| La frase podía llevar letras que no se ven, y la tarjeta no lo decía, ni enseñaba entera una larga | Se quitan antes de enseñarla; se ve entera, con quién la escribió y sus avisos |
| Algo cerrado a los modelos podía llegar, con su «Sí», al modelo que busca | P33 lo niega (`kept-from-models`) |
| La frase buscada volvía del buscador como si fuera de confianza | Sigue siendo de quien era |
| Corregir una tarjeta caducada devolvía la frase sin corregir | La tarjeta nueva trae lo que él escribió |
| Una llamada rechazada por la clave o el saldo se repite y cuenta una | Se dice así: no se cobra |
| Entre las páginas cabía una dirección de la red de casa, y en la respuesta una escrita por el modelo | Solo sitios públicos por su nombre; la escrita se quita |
| Una frase demasiado larga enseñaba su tarjeta y fallaba después | Se dice antes de la tarjeta |

### 11.3 La F20b, ya construida

Otro revisor intentó romperla. No consiguió dejar nada sin el toque del dueño, ni que fuera a otra persona que quien envió
el correo. Encontró quince fallos, arreglados con su prueba:

| Qué encontró | Qué cambió |
|---|---|
| El título de la propuesta era la respuesta entera: un asistente sin permiso para el correo la leía | IN-26: el título lo pone el código, y sin permiso para ese correo no se dice ni que la hay |
| Una respuesta escrita desde un correo cerrado después a los modelos se le daba a quien redacta la siguiente | La propuesta guarda de qué correos salió, y se mira si siguen abiertos |
| Una dirección escrita dentro de un nombre contaba como que esa persona recibió el correo | IN-22: solo cuentan las direcciones |
| «Otra vez» con otro texto dejaba dos borradores | IN-24: se buscan todos los que se intentaron |
| Un intento que no llegó a mirar borraba el aviso «puede que ya esté en Borradores» | Solo se quita cuando se ha buscado |
| Si el servidor se paraba justo antes de mandarlo, la tarjeta se perdía | IN-24: vuelve, con el texto que él confirmó |
| Si la Bandeja se leía mientras se dejaba, se perdía lo que él había corregido | La tarjeta se queda donde estaba hasta que se sabe |
| Con una lista que firma como tal, la tarjeta decía «solo a quien lo escribió» | IN-21: avisa de que les llegaría a todos |
| Un remitente codificado de forma rara dejaba de leerse | Cada parte codificada es una pieza, y se lee cuando ya está separada |
| Un `Reply-To` ilegible no avisaba de nada | IN-21: dice que no se sabe |
| Un buzón que contestaba «hecho» sin haber pedido el borrador contaba como dejado | Es un error |
| Al cambiar de buzón, la respuesta iba al nuevo | IN-24: solo al suyo |
| «Ha llegado otro correo» salía por uno unido por el asunto o más antiguo | Solo por uno posterior que dice ser de esa conversación |
| «Tu buzón no ha aceptado el borrador» salía cuando fallaba otra cosa | Cada fallo dice el suyo |
| Quedaban letras invisibles, direcciones sin marcar y huecos escritos de otra forma | IN-22 e IN-23: listas más completas |

Una segunda revisión miró solo esos arreglos. Tampoco consiguió dejar nada sin el toque ni para otra persona. Lo que quedaba:

| Qué encontró | Qué cambió |
|---|---|
| Descartada y recuperada, la tarjeta olvidaba que podía estar en Borradores, y otro texto dejaba un segundo | IN-24: lo recuerda también descartada |
| Si dos dispositivos la tenían abierta y el otro no podía dejarla, aquí se perdía lo corregido o ponía «Decidida» | IN-24: se ve ocupada hasta que se sabe, y vuelve con lo suyo |
| De algunas listas, la tarjeta no avisaba de que la dirección era la de todos | IN-21: se miran las dos direcciones que da la lista; si no da ninguna, dice que se compruebe |
| Con dos `Reply-To`, solo se leía el primero | IN-21: dice que no se sabe |
| Quien puede cambiar la colección del correo podía escribir en él, y pasaba por palabra de quien lo envió (lo vio otra tarea) | IN-21: la tarjeta avisa, sus direcciones se marcan y no cuenta como parte del hilo |
| Más finales de dirección, huecos entre paréntesis, y un dato que faltaba tapado por el hueco de otro | IN-22 e IN-23 |

Queda sin resolver: si el buzón cambia el identificador del borrador, o tarda en enseñarlo, «Otra vez» puede dejar otro. Por
eso la tarjeta pide mirar el correo antes de repetir.

### 11.4 La respuesta que prepara una automatización, ya construida

Una sesión que no la construyó intentó que un correo, una fila cambiada, un modelo o un paquete eligieran a quién se
contesta, leyeran otro correo o dejaran algo sin el toque del dueño. No lo consiguió. Lo que cambió:

| Hallazgo (2026-12-31) | Dónde queda |
|---|---|
| Con el tope de su remitente agotado, el paso decía que ya se habían preparado las 20 del día | IN-25: dice cuál de los límites lo paró |
| «Probar» no escribía nada si ya esperaba una respuesta a ese correo, que es lo normal al ajustar las palabras | IN-25: la prueba la escribe siempre, y no recibe la que espera |
| La que paraba el presupuesto del mes contaba en los demás topes | IN-25: el presupuesto se mira antes |
| «Pedir a Boni» decía que podría hacer «Nada», y «Ejecuciones» que acabó «Sin cambios» | «Lo que podrá hacer» y la línea de la ejecución dicen lo de la respuesta |
| Seis protecciones no tenían prueba: quitarlas no hacía fallar ninguna | Cada una tiene la suya |

## 12. F20c · Claves y «Conexión nueva»

Diseño del 2027-01-01 (tarea 429, D-183), construido. Es el primer paso para que cualquiera añada una cuenta que va por API sin tocar
el código. **Una conexión no es una pieza nueva: es una automatización que consulta una web y guarda lo que trae.** El
formulario la monta entera con lo que ya hay (F20a y «Colección») y lo único que falta debajo son las claves. Así hereda los
permisos, los topes, los reintentos, «Ejecuciones» y los avisos de fallo, y quien quiera más la abre en el editor.

Lo mismo hacen otros: Airbyte monta un conector con un formulario y guarda la clave aparte, nunca en lo que se
comparte; n8n limita una clave a unos dominios y Home Assistant pide dirección, cada cuánto y qué valor sacar (§2).

### 12.1 Qué se ve

**Ajustes → Conexiones**: las que hay, cada una con su nombre, su sitio, cuándo trajo datos por última vez o qué le falla, y
su interruptor; debajo, «Conexión nueva» y «Claves». El correo, los bancos, los calendarios y la ubicación siguen donde
están: juntarlos aquí es otro paso, que el dueño ve antes.

**«Conexión nueva»**, en una sola pantalla que se va llenando. Con un contador de la luz inventado:

1. *Nombre* («Contador») y *Dirección*, con «Poner el día» como en el paso.
2. *Clave*: «Sin clave», una guardada de ese sitio, o «Clave nueva», que se pega una vez.
3. «Consultar». Enseña lo que llegó: las listas que trae y sus primeras filas.
4. *Una fila por cada…* y, por cada dato, a qué columna va o «No guardar».
5. *Guardar en*: una tabla suya o una nueva, con el nombre de la conexión y las columnas que salen de los datos.
6. *Qué distingue una fila de otra* («Día»), para que volver a leer no repita, y *Cada cuánto*: cada hora, cada día o cada
   semana.
7. «Crear», con una frase encima que dice lo que hará: «Consultará api.contador.example cada día a las 07:00 y guardará en
   Consumo».

### 12.2 Reglas

- **IN-30** (F20c) · **Una clave vale para un solo sitio.** Tiene un nombre, un sitio y cómo se manda. Se escribe una vez, se
  guarda sellada con la clave de la cuenta, como las de «Modelos», y no vuelve a ningún dispositivo. Va en una cabecera, nunca
  en la dirección. Solo su mano, desde un dispositivo personal, la crea, la cambia o la borra: ni Boni, ni una automatización, ni
  una herramienta del MCP (A-05).
- **IN-34** (F20c) · **Cómo se manda**: en `Authorization`, con `Bearer` delante o sola, o en una cabecera con el nombre que diga
  el servicio (`X-API-Key`). El nombre son letras, cifras y guiones, y no puede ser una de las que lleva toda petición ni de las
  que cambian adónde va (`Host`, `Cookie`, `Connection`…). La clave, signos visibles sin espacios ni saltos de línea.
- **IN-35** (F20c) · **El permiso es de la dirección y de la clave.** Cambiar una u otra lo apaga (IN-07). El paso guarda el
  identificador de la clave, nunca la clave. Justo antes de pedir se mira que existe y que su sitio es, letra a letra, el de la
  dirección; si no, no se pide. Lo que llega escrito por otro llega sin clave: un modelo no puede ponerla ni saber cuál vale, y
  un paquete no la lleva.
- **IN-36** (F20c) · **Con clave no se sigue ninguna redirección**, ni dentro del mismo sitio: el paso falla y dice adónde
  quería ir.
- **IN-37** (F20c) · **La clave no sale por ningún otro lado.** Ni ejecuciones, ni errores, ni el registro del servidor, ni
  una exportación, ni lo que ve un modelo o un asistente, que solo saben que el paso lleva una y su identificador, que no sirve para pedirla. Si la
  web la devuelve en su respuesta, se tapa con «***» antes de leerla y antes de cortar nada: tal cual, o con cualquiera de sus
  signos escrito para una dirección (`%2B`), para un JSON (`\/`) o para una página (`&#43;`). Lo que no se puede tapar es una
  clave que el sitio rehace a propósito (del revés, en base64): ese sitio ya la tenía. Por eso tiene 8 signos como mínimo: una más corta taparía
  datos de verdad.
- **IN-38** (F20c) · **El formulario monta una automatización y nada más**: «Programada», «Consultar una web» y «Colección: crear
  o modificar», en el formato de siempre, publicada con su mano al pulsar «Crear». El servidor no sabe de conexiones: la
  lista de Ajustes son las automatizaciones que consultan una web, también las montadas a mano. «Consultar» guarda ya el
  borrador, porque la política solo deja pedir lo que está en él (IN-08); «Cancelar» lo manda a la papelera. Al crearla
  consulta una primera vez, para que los datos estén ya, y puede guardar tantas filas como da una web (IN-10), por encima de
  las 1.000 de una ejecución. De una web que solo dice cómo está algo ahora (un saldo) se ofrece guardar además cuándo se
  consultó, que es lo que distingue una fila de otra. Una fila que vuelve como estaba no se escribe: leer lo mismo cada hora
  no llena el historial (AU-121).
- **IN-39** (F20c) · **Nada se adivina en silencio.** El tipo de cada columna nueva sale de todas las filas que llegaron (número, sí
  o no, día, fecha y hora, dirección, o texto si hay duda) y se puede cambiar antes de crear. Un texto con cifras («123,45») es texto hasta que él diga
  «Número»; entonces se ve cómo queda, y con uno que no se entiende no se puede crear y se dice cuál. Lo que distingue una fila
  tiene que venir en todas: se marca como campo necesario (IN-09).
- **IN-40** (F20c) · **Una clave que la web rechaza se dice por su nombre**: un 401 o un 403 con clave es «no acepta la clave», no se
  reintenta, y Ajustes → Conexiones pone al lado «Cambiar la clave». La que se escribe después en el formulario ocupa su sitio, no queda al lado. Borrar una clave en uso dice antes qué conexiones la usan; esas fallan
  diciendo que les falta.

### 12.3 Cuando falla (F20c)

- **Límites**: los de IN-10, sin otros para quien lleva clave. Además, 50 claves por cuenta, de 8 a 4.096 signos; el nombre, 60
  letras; 50 datos por fila en el formulario. Al llegar, el campo no deja escribir más y el servidor lo rechaza por su nombre.
  Un servicio que reparte sus datos en varias páginas solo da la primera: se dice junto al número de filas.
- **Errores**: si «Consultar» falla, se queda todo lo escrito y se dice qué contestó. «Crear» hace primero la tabla y después
  publica: si se corta en medio, la conexión queda en la lista como «Sin terminar» y se sigue desde ahí, sin hacer otra tabla. La
  clave se guarda antes de consultar, así que un fallo después no obliga a pegarla otra vez.
- **Conflicto**: una clave cambiada en otro dispositivo es la que usa la siguiente lectura. La borrada mientras se rellena el
  formulario falla al consultar y se elige otra. Si la conexión a medias cambió en otro sitio, se dice y no se pisa. Si la tabla o una columna se borra antes de «Crear», no se publica y se dice
  cuál falta.
- **Vacío**: sin conexiones, Ajustes enseña solo «Conexión nueva». Una respuesta sin filas no deja seguir, porque no hay datos
  de los que elegir; se queda la dirección para probar más tarde.
- **Móvil**: el formulario funciona entero en el teléfono, en una columna. Abrir la automatización para cambiar sus pasos sigue
  siendo del ordenador (AU-74).

### 12.4 Lo que encontró la revisión

Antes de entrar en `main` la leyeron dos que no la habían construido: uno contra esta sección y otro para sacar la clave.
Nadie consiguió mandarla a otro sitio. Lo demás se arregló con su prueba:

| Qué pasaba | Cómo queda |
| --- | --- |
| Una clave devuelta con solo algunos signos codificados (`/` sin tocar y `+` como `%2B`) no se tapaba, y un asistente podía leerla en una fila | Se busca signo a signo (IN-37) |
| Se cortaba a 100 o 200 letras antes de tapar, y quedaba casi entera (el sitio al que redirige, el título de una página) | Se tapa y después se corta |
| Una clave de solo cifras, o con comas dentro de un CSV, quedaba en trozos al leerla | Se tapa también antes de leer |
| Lo que el dueño cierra mientras una ejecución sigue se podía leer 2 segundos más | Se mira en cada lectura (A-15) |
| Un texto con espacios alrededor no se encontraba, y cada lectura añadía la misma fila | Se busca como se guarda (AU-121) |
| Una columna borrada antes de «Crear» se dejaba de guardar sin decirlo, y una respuesta vacía dejaba seguir | Las dos paran y lo dicen (§12.3) |
| Con un nombre de conexión de más de 60 letras no se podía guardar la clave | La clave toma su principio |

### 12.5 Lo que no entra

- **«Iniciar sesión con…» (OAuth)**: pide registrar Boni en cada servicio y renovar el permiso. Es el paso siguiente si una cuenta
  lo necesita.
- **Una clave que solo se admite en la dirección**, varias páginas de resultados, y pedir con `POST`: el servicio que lo exija
  no se puede conectar todavía, y el formulario lo dice cuando lo reconoce.
- **Juntar aquí el correo, los bancos, los calendarios y la ubicación, y compartir una conexión en un archivo**: los dos
  pasos siguientes, que el dueño ve antes de que se construyan.
