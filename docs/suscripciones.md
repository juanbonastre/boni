# El plan de Claude del dueño, en el chat

Tarea 363, 2026-12-30. Boni puede contestar en el chat con el plan de Claude que el dueño ya paga (Pro, Max), a través de
Claude Code, el programa oficial de Anthropic, en su propio servidor y con su sesión. Lo que manda es la regla D-126 de
`docs/principios.md`.

Índice: [qué es](#qué-es) · [qué permiten las condiciones](#qué-permiten-las-condiciones) · [las piezas](#las-piezas) ·
[qué no puede hacer](#qué-no-puede-hacer) · [quién gasta el plan](#quién-gasta-el-plan) ·
[instalarlo](#instalarlo) · [cuando falla](#cuando-falla) · [lo que queda](#lo-que-queda)

## Qué es

En el chat, el modelo se elige en la barra (AU-242). Con el plan encendido, su menú ofrece también Claude Opus 5.6, Sonnet
5.6 y Haiku 5.5 «de tu plan». Boni sigue siendo Boni: el modelo solo escribe el plan de cada turno, y el código decide qué
se hace (A-01). Claude Code pone la conexión con el plan y nada más.

La idea es la de T3 Code, que usa el Claude Code ya instalado y con la sesión de cada uno. La diferencia: T3 Code
es una herramienta para programar y le deja actuar sobre los archivos; aquí no actúa sobre nada.

Quien prefiera pagar por uso tiene lo de siempre: su clave en «Modelos» y «Añadir modelo» (D-122).

## Qué permiten las condiciones

Leídas el 2026-12-30 en `code.claude.com/docs/en/legal-and-compliance` y `…/data-usage`; pueden cambiar, y se vuelven a leer
antes de ampliar esto:

- La sesión de un plan es para el uso normal de Claude Code por quien está suscrito. Nadie más puede recoger, guardar ni
  hacer de intermediario de esas credenciales, y la sesión se inicia siempre con el proceso de Anthropic. **Por eso** el
  dueño inicia la sesión dentro del contenedor, con el programa oficial, y Boni no la ve ni tiene dónde pedirla.
- El programa no se modifica, ni se le quitan formas de iniciar sesión. **Por eso** se instala el paquete oficial, por su
  versión exacta y su huella, y solo se le pasan opciones documentadas o suyas.
- Los límites del plan cuentan con un uso normal, de una persona. **Por eso** solo contesta mensajes que el dueño escribe:
  un servicio que llama solo, a todas horas, es lo que piden que se haga con una clave.
- Los datos van con la cuenta de Claude: Anthropic los guarda 30 días, o 5 años si la cuenta deja que se usen para
  entrenar. Con una clave es distinto (30 días, sin entrenar). «Modelos» lo dice junto al interruptor, con un enlace a
  donde se cambia.

No está escrito en ninguna parte que un programa propio, para uno mismo, pueda llamar así a Claude Code desde un chat: lo
de arriba es lo que lo hace un uso normal, y si Anthropic dice otra cosa se apaga con el interruptor.

## Las piezas

| Pieza | Qué hace |
|---|---|
| `packages/subscription` | El protocolo: una línea JSON por petición y otra por respuesta, y la lista cerrada de lo que puede decir cada una |
| `apps/subscription` | La caja: un contenedor propio con Claude Code; escucha en un socket Unix y arranca el programa una vez por petición |
| `apps/server/src/subscription.ts` | El lado del servidor: quién puede usar el plan, y el proveedor del planificador |
| «Tu plan de Claude», en Ajustes → Modelos | El interruptor y su estado (`PlanSettings.tsx`) |

Una petición dice el modelo (de una lista de tres), las instrucciones del planificador y los datos del turno. La respuesta es
un texto, qué modelo lo escribió y cuántos tokens, o un código fijo. Ni el correo de la cuenta, ni el token, ni lo que
Anthropic escriba al negarse salen de la caja.

Claude Code no ofrece un modo que solo complete un texto con la sesión del plan: `--bare` no la lee. La caja consigue lo
mismo con sus opciones, y `apps/subscription/test/real.ts` comprueba con el programa real que lo que llega a Anthropic son
las instrucciones de Boni, los datos del turno y nada más: ninguna herramienta, ni la carpeta, ni la máquina, ni el día (el
de la caja puede no ser el del dueño).

## Qué no puede hacer

El modelo recibe textos de fuera (el título de un evento, lo que dice una nota), así que se da por hecho que alguno
intentará que Claude Code haga algo:

- **Actuar.** Va sin ninguna herramienta, ni servidores MCP, ni skills, ni hooks, ni ajustes, ni memoria, ni sesión guardada,
  con una sola vuelta.
- **Leer archivos.** Aun sin herramientas, Claude Code cambia `@/una/ruta` por el contenido de ese archivo, esté donde esté
  en el texto (visto con la 2.1.358); un correo que dijera `@/config/.credentials.json` habría mandado la sesión al modelo.
  Están apagados los adjuntos y, además, ninguna `@` le llega: los datos van en JSON con cada una escrita como `\u0040`,
  que para el modelo es lo mismo.
- **Cobrar a otra cuenta.** Su entorno es una lista cerrada: una clave de la API en el contenedor no le llega. Y una sesión
  que no sea de un plan cuenta como no iniciada: se mira antes de cada petición, no solo al encenderlo.
- **Llegar a los datos de Boni.** El contenedor no tiene su volumen, ni sus claves, ni su red; solo la carpeta del
  socket y la suya, donde Claude Code guarda la sesión.
- **Quedarse.** Una conexión que se cierra («Parar»), una petición que pasa de su tiempo o la caja al pararse matan el
  proceso y lo que haya arrancado.

Lo que escribe es un plan como el de cualquier modelo: `validatePlan` lo comprueba, cada paso pasa por las reglas y lo que
hay que preguntar se pregunta.

## Quién gasta el plan

Lo decide el servidor, no la pantalla:

- **Una cuenta**, la que dice `BONI_SUBSCRIPTION` (su nombre de usuario), y solo mientras lleve el servidor (D-125): la caja es
  de la máquina, como las claves de modelos de su entorno. A las demás no se les enseña ni se les ofrece.
- **Encendido por ella.** Apagado de fábrica, y solo se enciende si la caja contesta y tiene la sesión iniciada.
- **Desde un dispositivo personal.** En uno compartido, esa conversación contesta con el modelo de la cuenta.
- **Un mensaje escrito en el chat.** Sus modelos no son de ninguna conexión de «Modelos» (`claude-code:…`), así que un paso
  de una automatización, una etiqueta, «De la cuenta», una evaluación y la lectura de correos los rechazan como a
  cualquier id que no existe. Además, el proveedor solo contesta como planificador.

Leer un texto dentro de un turno (resumir una nota, clasificar) lo sigue haciendo el modelo de «Lectura»: hace falta
tener uno, como hasta ahora. En el gasto del mes cuenta 0 €, no «sin precio». Hay
un caso en que sí cuesta y Boni no lo sabe: si el dueño tiene encendidos los créditos de uso en su cuenta de Claude,
pasado el límite Anthropic los gasta; el texto del interruptor lo dice, y se apagan en `claude.ai/settings/usage`. No pasa por la puerta de la evaluación
(AU-235): una evaluación son decenas de llamadas que hace Boni solo, justo lo que el plan no paga; lo prueba el dueño
al hablarle.

## Instalarlo

Una vez, el dueño, en su servidor; con el servidor ya actualizado:

1. En el compose, un servicio nuevo: `build` con `dockerfile: apps/subscription/Dockerfile`, `read_only: true`,
   `tmpfs: [/tmp]`, `cap_drop: [ALL]`, `security_opt: [no-new-privileges:true]`, `mem_limit: 1g`, `pids_limit: 200`,
   `restart: unless-stopped` y una red solo suya. Dos volúmenes: una carpeta en `/run/boni-subscription`, y uno propio en
   `/config`, los dos del usuario 1000.
2. En el servicio del servidor: la misma carpeta en `/run/boni-subscription` y `BONI_SUBSCRIPTION=<su usuario de Boni>`.
3. Arrancarlos e iniciar la sesión: `docker exec -it <contenedor> claude auth login`. Da un enlace que se abre en cualquier
   navegador y un código que se pega.
4. En Boni, Ajustes → Modelos → «Tu plan de Claude», encender. En el chat, elegir el modelo.

Se deja de usar con el interruptor; `docker exec <contenedor> claude auth logout` cierra la sesión.

**Subir de versión** (`apps/subscription/cli/package.json` y su `package-lock.json`): se pasa antes
`pnpm --filter @boni/subscription-runner real <ruta de claude>` con la nueva. No corre en CI: el programa son unos 300 MB.

## Cuando falla

- **Límites**: el del plan lo pone Anthropic y se comparte con lo que el dueño haga en Claude; al llegar, el turno lo dice y
  se puede elegir otro modelo y pulsar «Reintentar». Dos respuestas a la vez, y la tercera se niega; 5 minutos y 16.000
  tokens por respuesta; 4 MB por petición y 2 MB por respuesta. Una respuesta que se queda sin sitio la reintenta
  Claude Code hasta tres veces, y las tres gastan plan.
- **Errores**: sin sesión o caducada, sin caja, sin internet en ella o con un fallo de Anthropic, el turno para y dice cuál
  de ellos fue; lo demás (se quedó sin tiempo o sin sitio) se dice como con cualquier modelo. Ningún otro
  modelo contesta en su lugar sin que se elija: costaría dinero, o mandaría los datos a otro sitio. Si el servidor se
  reinicia a mitad, el turno queda como cualquier otro cortado. «Parar» corta la llamada; lo ya pensado gasta plan.
- **Conflicto**: el interruptor es de la cuenta: apagado en un dispositivo, el turno que esté en marcha en otro no vuelve a
  usarlo, y las conversaciones que lo tenían siguen con el modelo de la cuenta (que puede costar), como si se quita
  cualquier modelo elegido en el chat; lo mismo desde un dispositivo compartido. Un turno que esperaba una respuesta
  cuando el servidor se reinició sigue también con el de la cuenta, como con cualquier modelo elegido en el chat.
- **Vacío**: sin `BONI_SUBSCRIPTION`, nada de esto se ve. Sin la sesión iniciada, el interruptor no se puede encender y se dice
  qué falta.
- **Móvil**: se elige en el chat como los demás modelos; el interruptor se ve pero se cambia en el ordenador, como todo
  «Modelos» (AU-243).

## Lo que queda

- **ChatGPT**, por Codex, con la misma caja y el mismo trato: antes hay que leer las condiciones de OpenAI en sus páginas, que
  desde donde se construyó esto no se abren.
- Las automatizaciones y el correo, con el plan: no, mientras las condiciones no lo digan claro.
