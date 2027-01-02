# Los planes de IA del dueño, en el chat

Tarea 363. Boni puede contestar en el chat con el plan de Claude que el dueño ya paga (Pro, Max), a través de
Claude Code, el programa oficial de Anthropic, en su propio servidor y con su sesión (2026-12-30, regla D-126 de
`docs/principios.md`), mirando antes sus datos si él lo enciende (regla D-191), y con su plan de ChatGPT, por «Sign in with ChatGPT» (2027-01-01, regla D-185). Las primeras secciones
son del de Claude; el de ChatGPT tiene [la suya](#el-plan-de-chatgpt).

Índice: [qué es](#qué-es) · [qué permiten las condiciones](#qué-permiten-las-condiciones) · [las piezas](#las-piezas) ·
[qué no puede hacer](#qué-no-puede-hacer) · [quién gasta el plan](#quién-gasta-el-plan) ·
[mirar antes de contestar](#mirar-antes-de-contestar) · [instalarlo](#instalarlo) · [cuando falla](#cuando-falla) · [el plan de ChatGPT](#el-plan-de-chatgpt) · [lo que queda](#lo-que-queda)

## Qué es

En el chat, el modelo se elige en la barra (AU-242). Con el plan encendido, su menú ofrece también Claude Opus 5.6, Sonnet
5.6 y Haiku 5.5 «de tu plan». Boni sigue siendo Boni: el modelo solo escribe el plan de cada turno, o lo que pide para él, y el código
decide qué se hace (A-01). Claude Code pone la conexión con el plan y nada más.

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

Lo que escribe es un plan, o una petición, como los de cualquier modelo: `validatePlan` lo comprueba, cada paso pasa por las reglas y lo que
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

## Mirar antes de contestar

Tarea 435, regla D-191. El chat puede mirar los datos antes de contestar (`conversacion.md` §3.10), pero eso pide
un modelo con herramientas, y la caja no las da ni las va a dar. Lo que se hace es escribírselas: las herramientas de Boni van
como texto en las instrucciones, la conversación como JSON, y el modelo pide una escribiéndola en su respuesta
(`packages/agent/src/chatInText.ts`). A la caja le sigue llegando un texto y de ella sale otro, con las mismas seis claves: lo de
«Qué no puede hacer» no cambia. Quien hace lo que pide es el agente, con la misma comprobación, las mismas reglas y las mismas
tarjetas que con cualquier modelo.

Su respuesta se lee entera o no se lee: un solo objeto, `{"calls": […], "text": "…"}`, sin más campos que los suyos (solo se le
perdona ir en un bloque de código o en una etiqueta de llamada), o solo palabras. Una llamada en medio
de una frase puede ser algo que el modelo cita de una nota, así que ni se hace ni se enseña: se le pide otra vez, y a la
segunda el turno acaba y lo dice. Las llamadas van antes que las palabras a propósito: al revés, decía haber hecho lo que no había pedido.

**Apagado hasta que el dueño lo encienda**, con un interruptor suyo en «Tu plan de Claude», que solo se ve con el plan encendido.
Además tiene que estar encendido el del chat. Medido por la API, no con un plan (`apps/server/eval/chat.ts --looks --by-text`, con
mensajes inventados): el 2027-01-02 Haiku 5.5 hizo lo pedido en 40 de 41, unos 4 s de mediana; el día antes, escribiendo un plan como
hasta ahora, en 29 de 38. Sonnet 5.6, con un fallo del bucle que ya no está, 11 de 15; Opus no se ha probado. Una vez de las 41, hecho ya
el cambio, Haiku se quedó escribiendo hasta su límite de 16.000 tokens: 46 s y sin respuesta. Con el plan puede tardar más, porque
Claude Code reintenta una respuesta cortada.

Lo que cuesta: cada mensaje son varias peticiones al plan en vez de una, y la respuesta sale entera al final, porque la caja
no la da según se escribe.

## Instalarlo

Una vez, el dueño, en su servidor; con el servidor ya actualizado:

1. En el compose, un servicio nuevo: `build` con `dockerfile: apps/subscription/Dockerfile`, `read_only: true`,
   `tmpfs: [/tmp]`, `cap_drop: [ALL]`, `security_opt: [no-new-privileges:true]`, `mem_limit: 1g`, `pids_limit: 200`,
   `restart: unless-stopped` y una red solo suya. Dos volúmenes: una carpeta en `/run/boni-subscription`, y uno propio en
   `/config`. Los dos, del mismo usuario con el que corre el servidor: el socket solo lo abre quien lo creó. Si ese no es el
   1000 de la imagen, el servicio lleva además `user: "<uid>:<gid>"`, igual que el del servidor, y `HOME=/tmp`.
2. En el servicio del servidor: la misma carpeta en `/run/boni-subscription` y `BONI_SUBSCRIPTION=<su usuario de Boni>`.
3. Arrancarlos e iniciar la sesión: `docker exec -it <contenedor> claude auth login`. Da un enlace que se abre en cualquier
   navegador y un código que se pega.
4. En Boni, Ajustes → Modelos → «Tu plan de Claude», encender. En el chat, elegir el modelo.

Al estar en el compose, cada actualización del servidor construye también esta caja: tarda algo más, y la sesión se queda en
`/config`.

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
  Mirando antes, una respuesta que no se entiende se pide una vez más; si tampoco, el turno para, y lo ya hecho queda con su Deshacer.
- **Conflicto**: el interruptor es de la cuenta: apagado en un dispositivo, el turno que esté en marcha en otro no vuelve a
  usarlo, y las conversaciones que lo tenían siguen con el modelo de la cuenta (que puede costar), como si se quita
  cualquier modelo elegido en el chat; lo mismo desde un dispositivo compartido. Un turno que esperaba una respuesta
  cuando el servidor se reinició sigue también con el de la cuenta, como con cualquier modelo elegido en el chat.
  El de mirar antes vale desde el mensaje siguiente. Un turno que miraba y esperaba una tarjeta cuando el servidor se
  reinició no pasa a otro modelo: sigue con el plan o, si para entonces está apagado, para.
- **Vacío**: sin `BONI_SUBSCRIPTION`, nada de esto se ve. Sin la sesión iniciada, el interruptor no se puede encender y se dice
  qué falta.
- **Móvil**: se elige en el chat como los demás modelos; el interruptor se ve pero se cambia en el ordenador, como todo
  «Modelos» (AU-243).

## El plan de ChatGPT

OpenAI ofrece «Sign in with ChatGPT» para que una app de código abierto use el plan de quien inicia sesión. Aquí no hay caja
ni programa: el servidor pide directamente a la API de OpenAI, con un permiso del dueño en lugar de una clave.

**Qué permiten las condiciones.** Leídas el 2027-01-01, las páginas en extractos del buscador (desde donde se construyó
no se abren) y el ejemplo oficial entero; se vuelven a leer antes de ampliar esto:
[condiciones](https://openai.com/policies/sign-in-with-chatgpt-terms/),
[servidores propios](https://developers.openai.com/siwc/token-sharing-open-source/self-hosted-vms),
[lo que no admite](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations) y
[el ejemplo](https://github.com/openai/sign-in-with-chatgpt-devkit), cuya licencia no deja copiar su código: se tomó de él
cómo se habla con OpenAI, nada más.

- Las peticiones salen de la máquina del usuario o de una remota que solo él controla. **Por eso** solo lo tiene una cuenta que
  lleva el servidor (D-125).
- Son para quien inició sesión y nacen de lo que él hace; lo que corra solo pide un permiso expreso. **Por eso** solo contesta
  mensajes escritos en el chat. Las automatizaciones serían otra decisión.
- Hace falta un plan que lo permita: la ayuda de OpenAI nombra Go, Plus y Pro, leída en extractos. **Por eso** la pantalla lo
  dice antes de iniciar sesión. Un espacio de trabajo o de una universidad puede tenerlo cerrado, y entonces lo dice la página
  de OpenAI.
- No se reparte ni se revende. **Por eso** cada cuenta inicia la suya, y nadie usa la de otra.
- Gasta los límites del plan. Los créditos de después están apagados hasta que el dueño se los da a esta app en ChatGPT.
- **Lo que no se encontró escrito**: cuánto guarda OpenAI lo que llega por aquí y si entrena con ello. Lo dice la pantalla,
  junto al interruptor, antes de iniciar sesión. Las peticiones van con `store: false`, que no es una respuesta a eso.

**Las piezas.** `apps/server/src/chatgpt.ts` (la sesión y quién puede gastar el plan), `packages/agent/src/chatgpt.ts` (la
llamada, con herramientas: vale para el chat que mira antes de contestar, D-176) y `ChatGptSettings.tsx`.

**Iniciar sesión.** OpenAI devuelve el navegador a una dirección del ordenador que lo abre (`127.0.0.1`), nunca a un servidor.
Ahí no hay nada escuchando, así que la página no carga, y el dueño copia su dirección y la pega en Ajustes. Es lo que hacen
otros programas sin pantalla. La dirección lleva un código de un solo uso que no vale sin el secreto que
guardó el servidor (PKCE), y solo sirve para el intento que empezó esa cuenta (`state`): pegar la de otra persona no le deja en
la sesión de ella. OpenAI propone iniciar sesión en el ordenador y copiar luego las credenciales al servidor; así no salen nunca
de él. Los permisos se guardan cifrados con la clave de datos de la cuenta, como las claves de «Modelos», y ninguna ruta los
devuelve.

**Cuando falla.**

- **Límites**: el del plan se comparte con lo que se use en ChatGPT; al llegar, el turno lo dice. Una llamada tiene 5 minutos y 8 MB
  de respuesta; esta vía no admite un tope de tokens. 15 minutos para pegar la dirección.
- **Errores**: sin red, con OpenAI caído, rechazado o sin modelos, cada uno se dice con sus palabras, nunca con las de OpenAI,
  salvo el nombre corto de su error al iniciar sesión (`invalid_grant (400)`), para poder buscarlo.
  Ningún otro modelo contesta en su lugar, tampoco cuando OpenAI cierra la sesión o retira el modelo elegido: cada mensaje lo
  dice hasta que el dueño inicia sesión otra vez o elige otro. Con el plan apagado, sin sesión porque él la cerró o desde un
  dispositivo compartido contesta el modelo de la cuenta, que puede costar, como con el plan de Claude.
- **Conflicto**: cada renovación gasta la anterior, así que hay una a la vez por cuenta y se guarda antes de usarla. Lo último
  que dice el dueño manda: si cierra la sesión, la apaga o empieza otra mientras OpenAI contesta, lo que llega no se guarda y
  se le devuelve a OpenAI. Una cuenta que deja de llevar el servidor queda sin sesión. Dos servidores
  con la misma copia de los datos se la quitarían el uno al otro: el que se quede sin ella inicia la suya.
- **Vacío**: sin sesión no se ofrece nada en el chat ni se pregunta nada a OpenAI.
- **Móvil**: se elige en el chat; en Ajustes solo se lee, como todo «Modelos» (AU-243).
- **Cerrar sesión**: se borra aquí lo primero y luego se avisa a OpenAI; si no lo confirma, se dice dónde quitarla.

## Lo que queda

- **Encender de fábrica el mirar antes con el plan de Claude**: cuando se haya visto con un plan de verdad, y Haiku no se quede
  escribiendo sin fin.
- **Probar el de ChatGPT con una cuenta de verdad**: se construyó contra una imitación de OpenAI hecha con lo que dicen sus
  páginas y su ejemplo oficial. Hasta la primera sesión no se sabe si acepta cada campo que se le manda.
- Leer enteras las páginas de OpenAI que aquí solo se vieron en extractos.
- Las automatizaciones y el correo, con el plan: no, mientras las condiciones no lo digan claro.
