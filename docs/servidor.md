# Boni Calendar Server

Servidor propio para que todos los dispositivos usen el mismo calendario, como Notion Calendar (plan aprobado el
2026-10-17). Codigo en `apps/server`.

> **Sin vault (2026-10-28, PR «Fuera el vault»).** El servidor ya no lee ni escribe ninguna carpeta de notas: el calendario
> de una cuenta son sus colecciones en Boni (`calendarStore.ts`, definiciones en `calendar/defs`), el dinero de la API v1
> también (`v1/storeMoney.ts`; «Apuntar gasto» crea el movimiento en Boni), y se fueron el espejo Markdown, la importación
> del vault, el modo `core` y los comandos `mirror` de `cli.ts` (`add-user <nombre>` ya no lleva carpeta; mover las
> categorías es `money <nombre>`). Las copias diarias son solo de `system.db` y de cada almacén. Las apps de Boni Calendar
> tampoco tienen ya modo sin servidor (parte B): sin sesión solo está la pantalla para entrar (tarea 360, A-64). Lo que
> sigue describe cada fase tal como se hizo: donde habla del vault o del espejo, es historia.

## Principios
- **La verdad son las notas del vault.** El servidor lee y escribe el vault con las mismas reglas que las apps (reutiliza
  `packages/calendar`, el lector del vault de la web y el acceso a archivos del escritorio). No hay base de datos paralela de eventos.
- **SQLite solo para lo que no son datos del calendario:** cuentas, sesiones y, mas adelante, ajustes y secretos por cuenta.
- **El modo local sigue existiendo:** las apps pueden trabajar con una carpeta del vault sin servidor.
- **Cuentas creadas por el administrador** (sin registro abierto). Primero solo por Tailscale; Funnel en la fase 6.

## Fases
1. Servidor de solo lectura: cuentas, foto del calendario, cambios por version y en vivo, app web servida (hecho).
2. Clientes en modo servidor (Ajustes, Datos), con copia sin conexion (hecho).
3. Escritura a traves del servidor (cola de cambios, conflictos) (hecho).
4. Ajustes y calendarios externos por cuenta en el servidor (hecho).
5. Avisos: los muestra la app; el servidor la mantiene al dia (sincronizacion en segundo plano y UnifiedPush; el telefono puede recibirlo sin otra app, D-114).
6. Funnel, limites de intentos, copias de SQLite (en marcha; varios usuarios: no por ahora, decision del dueño).

## API (fase 1)
Todo en JSON bajo `/api`; salvo el inicio de sesion, con `Authorization: Bearer <token>`.

| Llamada | Que hace |
|---|---|
| `POST /api/login` `{ user, password, device }` | Inicia sesion en un dispositivo: `{ token }`. Dos con el mismo nombre son uno: se quitan juntos. En un movil las dos apps proponen su modelo (tarea 329), asi que Boni y Boni Calendar del mismo movil son un dispositivo |
| `POST /api/logout` | Cierra esa sesion |
| `GET /api/snapshot` | El calendario ahora: definiciones, filas, `version`, notas que no se pueden colocar |
| `GET /api/changes?since=N` | Filas cambiadas o quitadas despues de la version N (o `full: true`: pedir foto nueva) |
| `GET /api/stream` | Eventos en vivo (Server-Sent Events): un `changes` por version nueva |
| `GET /api/me` | `{ user, write }`: la cuenta y si el servidor escribe en el vault |
| `POST /api/apply` `{ base, changes, by }` | Escribe cambios de filas (fase 3, con `BONI_WRITE=1`): `{ version, aliases }`, 409 `{ conflict }` si alguna nota cambio en otro sitio despues de `base`, 403 si el servidor es de solo lectura. `by`: las ventanas que los hicieron (tarea 245); sin el, cuenta la sesion entera |
| `GET /api/account` | Lo que la cuenta comparte entre sus dispositivos: `{ prefs, externals, updated }` (fase 4) |
| `PUT /api/account/prefs` `{ prefs }` | Guarda las preferencias de la cuenta |
| `PUT /api/account/externals` `{ externals }` | Guarda la lista de calendarios externos (cifrada) |
| `GET /api/external?id=X[&fresh=1]` | Ese calendario externo, descargado por el servidor: `{ text, at }` |
| `PUT /api/collections/reminders` `{ collectionId, reminders?, eventColumn? }` | Avisos de un calendario, escritos en su definicion (fase 5, con `BONI_WRITE`) |
| `GET /api/reminders?tz=&hours=&locale=&h24=` | Los avisos de la cuenta de las proximas horas, ya redactados para el dispositivo (fase 5) |
| `GET /api/push` | `{ own }`: con qué recibe la app de Boni para Android sus avisos sin otra aplicación (D-114): `{ server, key, alerts }`, o `null` si el servidor no lo tiene puesto. Solo por la tailnet |
| `PUT /api/push` `{ endpoint }` / `DELETE /api/push` | Direccion UnifiedPush de este dispositivo (solo en los hosts de `BONI_PUSH_HOSTS`); `{ endpoint, for: "notices", keys: { p256dh, auth } }`: la de la app de Boni para sus avisos, con las claves de Web Push del dispositivo (sin ellas, 400) |
| Cualquier otra ruta | La app web (para abrir el calendario desde un navegador) |

Una cuenta sin ningun calendario en Boni tiene lo suyo como cualquier otra (tarea 338): su sesion, sus preferencias, sus
calendarios externos y sus avisos, la direccion de sus dispositivos, `/api/stream` (le dice lo que cambia de la cuenta, y
su primer calendario cuando llega) y `/api/collections/candidates` y `add`, para añadirlo. Solo lo que es de un
calendario (`snapshot`, `changes`, `apply` y el resto de `/api/collections/...`) contesta 403 `no-calendar`;
`noCalendar.test.ts` tiene la lista.

Una nota sin cambios conserva la misma fila, asi que el servidor sabe exactamente que cambio comparando filas. El vigilante del
vault (el mismo del escritorio) detecta lo que llega por Syncthing. Las versiones parten del reloj al arrancar, asi que siguen
creciendo tras un reinicio: un dispositivo con una version anterior pide una foto nueva.

## Funcionamiento
- Arrancar en local: `make server` (vault y base de datos segun las variables de `apps/server/src/main.ts`).
- Cuentas: `node apps/server/src/cli.ts add-user <nombre> <carpeta del vault>` (pide la contrasena, 12 caracteres o mas),
  `users`, `devices <nombre>`, `revoke <nombre> [dispositivo]` (cierra las sesiones de ese dispositivo o todas, por ejemplo
  si se pierde un movil).
- Quien lleva el servidor (D-125): la primera cuenta, y no las que se hacen después. Solo ella ve y empieza la
  actualización, y solo sus llamadas van con las claves de modelos del entorno. `keeps-server <nombre> on|off` lo cambia;
  `users` dice cuáles no lo llevan. Las cuentas que ya había al llegar esta versión lo llevan todas: si una es de otra
  persona, `keeps-server <nombre> off`.
- **Contraseña olvidada, o que otro conoce:** `cli.ts password <nombre>` pide una nueva (12 caracteres o mas) y cierra todas
  las sesiones: hay que volver a entrar en cada dispositivo. Lo que un dispositivo tuviera sin enviar espera en el y sale al
  entrar. No hace falta saber la anterior ni reiniciar el servidor.
- Contenedor: `docker build -f apps/server/Dockerfile -t boni-calendar-server .` desde la raiz del repo. Datos en `/data`
  (SQLite); el vault se monta donde diga la cuenta. En el NAS va detras de su propio nodo de Tailscale, como el resto de
  servicios; los ficheros de despliegue viven en el vault (`wiki/infra/configs/`), no en este repo.

## Clientes (fase 2)
- Ajustes, Datos: con carpeta del vault (escritorio, Android) se elige "Origen: Carpeta local | Servidor"; en un navegador
  solo hay servidor; el plugin de Obsidian usa siempre su vault. Con servidor: direccion, usuario y contrasena; el
  dispositivo guarda solo su token de sesion (nunca la contrasena), en su propio almacenamiento; en Android, cifrado con una
  clave del telefono (D-147).
- La app muestra la ultima copia al abrirse (IndexedDB del dispositivo) y luego la del servidor; sigue los cambios en vivo y,
  si se corta la conexion, se reconecta sola (esperando cada vez mas, hasta un minuto) y pide lo que se perdio.
- Si la sesion se revoca (`cli.ts revoke`), la app lo dice y pide volver a iniciarla. "Cerrar sesion" deja solo la
  pantalla para entrar (A-64).
- El servidor admite peticiones de cualquier origen (CORS): las apps de escritorio y Android no se sirven desde el.

## Escritura (fase 3)
- Solo si el servidor arranca con `BONI_WRITE=1` (y el vault montado con escritura); si no, los calendarios llegan de solo
  lectura y `POST /api/apply` responde 403.
- El servidor escribe con el mismo escritor que las apps (`apps/calendar-web/src/vault/provider.ts`): solo las propiedades cambiadas,
  notas nuevas con el nombre de la definicion, mover entre calendarios, papelera `.trash` del vault, nunca encima de una
  nota que cambio en disco desde que se leyo.
- Conflictos: cada lote lleva la version que tenia el dispositivo (`base`). Si una de sus notas cambio despues por otra via
  (Obsidian por Syncthing, otro dispositivo), no se escribe nada y responde 409; lo que escribio la propia ventana no cuenta (dos pestanas son dos, y lo de antes de
  un reinicio del servidor tambien se mira: tarea 245, D-75).
  Limitacion: lo que cambio mientras el servidor estaba parado no se detecta asi (solo la comprobacion de disco).
- El cliente (`apps/calendar-web/src/serverWriter.ts`) aplica el cambio en pantalla al momento y lo guarda en una cola del
  dispositivo, una por ventana (D-77); la envia en orden, en una sola peticion, ahora o al volver la conexion (tambien
  tras cerrar y abrir la app, y lo que dejo otra pestaña cerrada). Lo pendiente se sigue viendo encima de lo que manda el servidor hasta que llega su version. Un evento
  nuevo se conoce por un id temporal hasta que el servidor dice la ruta de su nota (`aliases`); mientras no tiene titulo
  no es nota, asi que vive solo en el dispositivo (no desaparece al responder el servidor).
- Si el servidor rechaza un lote (conflicto u otro error), la app lo dice ("La nota cambio fuera de la app...") y recarga
  la foto del servidor; ese cambio se pierde.
- Cerrar sesion intenta enviar lo pendiente; si no hay conexion, queda en el dispositivo para la proxima vez.
- Las series abiertas (una nota por repeticion) las prolonga el propio servidor, con la misma regla que la app en modo
  carpeta (hasta unos 12 meses, sin rellenar huecos): cada vez que cambia el vault y cada pocas horas. Asi ningun
  dispositivo en modo servidor tiene que hacerlo y dos de ellos nunca crean las mismas notas.

## Cuenta: preferencias y calendarios externos (fase 4)
- Con servidor, los calendarios externos y algunas preferencias son de la cuenta, no del dispositivo: se ven y se cambian
  igual desde todos. Preferencias de la cuenta: idioma, reloj de 24 horas, primer dia de la semana, segunda zona horaria,
  numeros de semana, duracion por defecto e intervalo al arrastrar. Se quedan en cada dispositivo: tema, densidad y zona
  horaria (un movil y un portatil, un viaje).
- Las direcciones de los calendarios son secretas: el servidor guarda la lista cifrada (AES-256-GCM) en SQLite. La clave es
  `BONI_SECRET_KEY` (32 bytes en base64) o, sin ella, `secret.key` junto a la base de datos, creada al primer arranque
  (permisos 600). **Guarda una copia de la clave aparte de las copias de la base de datos**: sin ella no se pueden leer.
- El servidor descarga los calendarios (los dispositivos solo hablan con el): guarda una copia unos minutos y el boton de
  actualizar pide una nueva. Solo descarga direcciones publicas: nunca la red local, el NAS ni la tailnet (comprobado tambien
  en cada redireccion), con limite de tamano y de tiempo. Desde el 2026-10-19 (`packages/net`) la comprobacion se hace al
  conectar, con la misma resolucion del nombre que usa la conexion: un nombre no puede pasar la comprobacion y despues
  apuntar a una direccion interna (DNS rebinding). Una IPv4 escondida dentro de una IPv6 cuenta como esa IPv4.
- La primera vez que un dispositivo se conecta a la cuenta, sus propios calendarios externos se unen a los de la cuenta
  (por direccion; la app avisa de cuantos), y si la cuenta no tenia nada toma sus preferencias. Despues manda la cuenta,
  salvo lo cambiado sin conexion en ese dispositivo, que se envia al volver.
- Los cambios llegan en vivo a los demas dispositivos (evento `account` del flujo).

## Avisos (fase 5, en marcha)
- Los avisos de todos los calendarios (una lista para eventos con hora y otra para los de todo el día) son dos preferencias
  de la cuenta, `timedReminders` y `allDayReminders`: textos como «10m» o «none»; sin elegir, ninguno avisa. Un calendario
  guarda en su definición solo lo suyo (`reminders: { timed: "10m" }`): la lista que no está sigue a la de todos, y «none»
  es un valor propio (tarea 380, D-134).
- El servidor manda cada calendario con los avisos que tiene en vigor, y `follows` dice qué listas siguen a la de todos: así
  una app anterior avisa bien, y al devolver la lista de calendarios externos no convierte en propio lo que seguía a todos.
  En `PUT /api/collections/reminders`, una app que conoce esto dice en `follows` qué listas siguen a la de todos; de una
  anterior, que manda las dos (o `null`, «Sin avisos»), la que seguía y vuelve igual no se hace propia. Lo que no es una
  lista de avisos no cambia nada. Una app anterior que guarda sus preferencias no borra estas dos.
- Un evento puede tener los suyos en la
  propiedad `avisos` de su nota ("1h, 10m", "none"); la columna se anade a la definicion la primera vez.
- Los calendarios externos guardan los suyos en la cuenta (junto a su direccion), con la misma regla.
- Hecho: configuracion (Ajustes, Avisos; detalle del evento), notificaciones en la app de escritorio mientras esta abierta.
- El servidor calcula los avisos de la cuenta de los proximos dias (`GET /api/reminders`), redactados en la zona horaria e
  idioma del dispositivo, incluidos los calendarios externos que avisan (los descarga el).
- UnifiedPush: cada sesion de un dispositivo puede registrar la direccion que le dio su distribuidor (la propia app de
  Boni, «Sin otra aplicación en el teléfono» más abajo, o la app ntfy). Cuando
  cambia el vault o la cuenta, el servidor publica ahi un mensaje corto ("reminders") y el dispositivo pide sus avisos otra
  vez. Solo se aceptan direcciones de `BONI_PUSH_HOSTS` (el servidor ntfy); `BONI_PUSH_TOKEN` es el token de una cuenta de
  ntfy con permiso de escritura en los temas `up*`. Si el distribuidor responde 404 o 410, la direccion se olvida.
- App de Android: los avisos son alarmas exactas del sistema que muestran una notificacion aunque la app este cerrada
  (canal "Avisos"; pide permiso de notificaciones la primera vez); al tocarla se abre el calendario en ese evento. Con
  carpeta local, la pagina le pasa la lista de las proximas 48 h. Con servidor, la app la pide ella misma
  (`GET /api/reminders`, 7 dias): al llegar un mensaje UnifiedPush (por la app de Boni o por la de ntfy, si hay alguna),
  al reiniciar el movil y cada pocas horas por si se perdio alguno. Las alarmas se vuelven a poner tras reiniciar.
- Para UnifiedPush en el NAS: `BONI_PUSH_HOSTS` con el host de ntfy y `BONI_PUSH_TOKEN` (cuenta de ntfy con escritura en
  `up*`); en ntfy, la cuenta del movil necesita lectura en `up*`.
- **Sin otra aplicación en el teléfono** (D-114, tarea 358): la app de Boni para Android recibe sus avisos, y los de Boni
  Calendar, con una conexión propia al mismo servidor ntfy, sin la app de ntfy y sin pasar por Google.
  - En el servidor: `BONI_PUSH_READ_TOKEN`, el token de una cuenta de ntfy que solo lee `up*` (nunca el de
    `BONI_PUSH_TOKEN`, que escribe), y, si se quiere, `BONI_PUSH_ALERTS`, los temas de ntfy donde la máquina avisa de que
    algo suyo se ha caído (cinco como mucho), que esa cuenta también lee: con uno que no pueda leer, ntfy rechaza la
    conexión entera, y la app lo dice como una clave que no se acepta. La app los pide con `GET /api/push`, solo por la
    tailnet. Sin la clave, o con un servidor de antes, el teléfono sigue necesitando la app de ntfy.
  - La app pregunta qué le da el servidor al arrancar, al abrir Ajustes › Avisos y al volver a Boni (como mucho una vez
    por minuto mientras no le da nada, y una por hora después): una clave recién puesta se nota sin cerrar la app.
  - Se elige en el teléfono, en Ajustes › Avisos, «Recibir los avisos sin otra aplicación». Con la app de ntfy
    instalada está apagado hasta que se encienda; sin ella, se enciende solo. Boni Calendar pasa a recibirlos por Boni la
    próxima vez que se abre.
  - Cómo se mantiene (`OwnPushService.kt`, `OwnPushConnection.kt`): un servicio en primer plano, que Android obliga a
    enseñar con una notificación fija, y una sola conexión para todos los temas. Entre mensaje y mensaje el teléfono
    duerme: lo despierta la señal que manda ntfy cada `keepalive-interval` (45 segundos si no se cambia), a la que la app
    se adapta sola, y un despertador cada cuarto de hora que mira si la conexión sigue viva. Con un `keepalive-interval`
    más largo gastaría menos batería, pero la app de ntfy no aguanta más de 77 segundos: solo cuando ya nadie la use, y
    comprobando antes que nada por el camino corta una conexión callada tanto rato. Al cortarse, vuelve al cambiar de red
    y, si no, cada vez más de tarde en tarde (hasta quince minutos), y pide lo que llegó mientras tanto, que ntfy guarda
    (`cache-duration`), aunque se corte otra vez a la mitad. Arranca también al reiniciar el teléfono.
  - Lo que falta por saber solo lo dice un teléfono de verdad: cuánta batería gasta y si llega en hora con el
    teléfono en reposo toda la noche. Hasta entonces, no se quita la app de ntfy.
  - Cuando falla:
    - **Límites**: dos aplicaciones, Boni y Boni Calendar, con una dirección cada una; diez avisos por hora y cuenta (A-17);
      lo que llega mientras el teléfono no está se recupera hasta donde guarda ntfy (doce horas si no se cambia).
    - **Android los tapa**: con los avisos de Boni apagados en el teléfono, lo que llega no se enseña y se pierde, aunque
      haya conexión. Ajustes › Avisos lo dice y lleva a la página de Android, y dice también cuándo llegó el último: así
      se sabe si no llegó o si no se vio.
    - **Errores**: sin conexión, la notificación fija y Ajustes dicen desde cuándo, y lo que se perdió llega al volver, una
      sola vez. Si ntfy no acepta la clave, las dos lo dicen, y la app prueba otra vez al minuto, a los cinco y luego cada
      quince, preguntando antes al servidor de Boni si ya da otra. Si el sistema para la app, el despertador la vuelve a
      poner en marcha en un cuarto de hora, pero desde Android 12 solo si se la dejó fuera del ahorro de batería; si no,
      al abrirla. Parada a mano en los ajustes de Android, no llega nada hasta abrirla.
    - **Conflicto**: lo elegido es de ese teléfono, y los demás no cambian. Con las dos aplicaciones a la vez, cada aviso
      de Boni llega por una sola: la última que dio su dirección. Los de la máquina llegan por las dos si la de ntfy
      sigue suscrita a ellos.
    - **Vacío**: si el servidor no da la clave, el interruptor no aparece y todo sigue como antes. Apagado y sin otra
      aplicación, Ajustes dice que no llega ninguno, y el servidor deja de contar con el teléfono: lo que es para un solo
      dispositivo va al ordenador. Al apagarlo, o al cerrar la sesión en Boni, Boni Calendar se queda sin quien le avise
      hasta que se abre otra vez; mientras, pregunta cada pocas horas, como sin distribuidor.
    - **Móvil**: solo existe en el teléfono; en el ordenador los avisos llegan por la conexión de la app de escritorio.
- **Quién dice que el servidor se ha caído:** no puede ser él. Lo dice la máquina donde está, si se le ha puesto algo que
  lo vigile y lo publique en un tema de ntfy; el teléfono lo enseña por la app de ntfy o, con `BONI_PUSH_ALERTS`, por la
  de Boni (canal «Avisos del servidor»; lo que ntfy marca con prioridad baja, en «Novedades del servidor», sin sonido). Con la máquina apagada o sin
  internet no lo dice nadie.
- **Avisos de Boni** (tarea 62, A-17): lo que Boni avisa por su cuenta (el `notify` del agente, el «Avisar» de un flujo,
  el presupuesto del mes) sale de `AgentHost.notify`: el evento «notify» de `GET /api/agent/events` (lo tiene abierto la
  app de escritorio, con su ventana o solo en la bandeja, y se sirve aunque los modelos estén apagados) y, a la vez, un
  mensaje UnifiedPush a cada dirección de la cuenta registrada «para avisos» (la app de Boni en Android). Ese mensaje sí
  lleva el texto, pero cifrado para ese dispositivo con las claves que dio al registrarse (Web Push, RFC 8291,
  `webpush.ts`): ntfy guarda bytes que no puede leer, y el móvil lo enseña aunque no llegue a la tailnet (con Mullvad,
  por ejemplo). Las direcciones de Boni Calendar siguen recibiendo solo «reminders». Como mucho diez avisos por hora y
  cuenta; los que no caben se cuentan en uno en cuanto la hora lo permite (tarea 253), y ese también ocupa su sitio; el log dice a cuántos dispositivos fue cada uno (`push 1: notice sent to 1 of 1 devices`). `system.db` guarda
  de cada dirección para qué es (`kind`), la clave pública del dispositivo (`p256dh`) y su secreto (`auth`).
  Dentro de lo cifrado, el aviso de una ejecución lleva además `about` (la automatización y la ejecución que abre al
  tocarlo) y, si es una pregunta que cabe en botones, `ask` (el paso, sus opciones y quién pregunta), solo para un
  dispositivo que puede contestarla (AU-102, AU-247; tarea 148). La respuesta no pasa por el distribuidor: va de la app
  al servidor con su sesión. Una app de antes no mira esos campos y enseña el texto.

## Abierto a internet (fase 6)
Decidido el 2026-10-17: Funnel con protecciones, un solo vault (sin varios usuarios por ahora).
- **Limites al iniciar sesion** (`limits.ts`): 5 fallos de un usuario en 15 min hacen esperar 15 min a los nuevos inicios
  de ese usuario (las sesiones ya abiertas siguen funcionando: el movil no se queda fuera); 10 fallos desde una direccion
  en 15 min, lo mismo para esa direccion; como mucho 30 intentos por minuto en total, todo ello en cada entrada por separado
  («Dos entradas», mas abajo). Responde 429 con `retry-after`. La
  direccion es la de `X-Forwarded-For` solo si la peticion llega del proxy local (Tailscale serve); cada fallo queda en el
  log con su direccion, para comprobar que Funnel la pasa.
- **Sesiones:** una sesion que no se usa en 90 dias deja de valer. `cli.ts revoke <usuario>` cierra todas al momento;
  con el nombre de un dispositivo detras, solo la de ese (da igual en mayusculas mientras solo uno se llame asi; un nombre
  que no es de ninguno falla y dice los que hay). Lo que ese dispositivo estuviera enviando ya no se escribe, y lo que
  estuviera bajando se corta (tarea 328); lo que ya habia pedido no se le contesta, y un mensaje a Boni a medias se para
  (tarea 395, D-148). El dueño lo hace sin la consola en Boni, Ajustes › Cuenta › «Dispositivos», desde
  un dispositivo personal (tarea 383, D-137). Un móvil perdido sin conexión sigue enseñando su copia hasta que vuelve a
  hablar con el servidor (`docs/datos.md` §11.4). Los avisos de Boni dejan de salir hacia el al momento; los de la maquina
  (`BONI_PUSH_ALERTS`) le llegan de ntfy, con una clave que la app borra al enterarse. Si no va a volver, dos cosas mas a
  mano: quitarlo de la tailnet y cambiar `BONI_PUSH_READ_TOKEN`.
- **Cabeceras:** CSP estricta para la app web (solo sus scripts; no se puede incrustar en otra pagina), `nosniff`,
  `no-referrer`, HSTS. Tiempo maximo para recibir una peticion (30 s).
- **Copias de la base de datos** (`backups.ts`): una al dia en `backups/` junto a la base de datos, coherente aunque el
  servidor este escribiendo (`VACUUM INTO`), se guardan las ultimas `BONI_BACKUPS` (14). La clave `secret.key` no se copia
  ahi: guardala aparte (Vaultwarden). Volver a poner Boni desde ellas: «Recuperar Boni desde sus copias», mas abajo.
- Revision de seguridad hecha antes de abrirlo: tokens solo como hash y comparacion en tiempo constante; mismas respuestas
  y tiempos para usuario inexistente o contrasena mala; CORS abierto pero sin cookies (token bearer); el servidor nunca
  descarga direcciones privadas (tampoco tras redirecciones) ni publica en hosts no permitidos; los cambios de filas solo
  tocan notas que el indice conoce o notas nuevas en la carpeta de su coleccion, siempre dentro del vault y nunca en
  `private/` ni `restricted/`; consultas SQL preparadas; tamano maximo de peticion 8 MB. Riesgo residual: un fallo de
  Node o del servidor seria alcanzable desde internet; mantener la imagen al dia.

## Un asistente desde fuera (2026-12-22)
Un asistente que corre en una maquina ajena y temporal (un hilo en la nube) puede usar el MCP (`/api/mcp`) sin abrir el
servidor a internet: la maquina entra en la tailnet y llega a la entrada de siempre, asi que A-03 no cambia. Dos llaves,
cada una con lo justo:
- **La red:** una clave de Tailscale reutilizable, efimera (la maquina desaparece al desconectarse), con caducidad y con
  una etiqueta propia. En la politica de la tailnet esa etiqueta solo es origen de una regla: hacia la etiqueta del nodo
  de la entrada completa, `tcp:443`. Los permisos se suman y no hay reglas que nieguen, asi que ninguna otra regla puede
  tener `*` como origen: `*` incluye la etiqueta nueva. Un bloque `tests` en la politica (`accept` ese destino, `deny` los
  demas) hace que Tailscale rechace guardar un cambio que abra mas. El cliente entra con `--shields-up`, y nadie de la
  tailnet puede conectarse a esa maquina.
- **Boni:** un token con nombre propio, `cli.ts token <usuario> <nombre> --scope read,write` (se enseña una vez). Alcanza
  todo lo que la IA puede ver en Boni: `--scope` limita lo que hace, no que colecciones ve. Con `--scope` solo sirve
  para `/api/mcp`: las demas rutas contestan 403. Sin `--scope` es igual, con todas las herramientas; `--app` crea uno
  para un programa propio que usa las demas rutas, y no sirve para un asistente. Se anula con
  `cli.ts revoke <usuario> <nombre>`; sin el nombre cierra las sesiones de todos los dispositivos.

## Dos entradas (2026-10-20)
Decidido el 2026-10-19: el nucleo entero por la tailnet y, por Funnel, solo una lista blanca. El servidor puede
escuchar por dos entradas que comparten todo (los cambios en vivo tambien) menos los fallos al iniciar sesion, que cada una
cuenta aparte con los mismos limites: quien falle a proposito desde internet no impide entrar desde la tailnet (tarea 328):
- `BONI_PORT` / `BONI_HOST` (por defecto `127.0.0.1:8787`): todas las rutas. Es la entrada de la tailnet.
- `BONI_PUBLIC_PORT` / `BONI_PUBLIC_HOST` (opcional; por defecto `0.0.0.0`): solo las rutas que `apps/server/src/routes.ts`
  marca como publicas. Cualquier otra responde 404 antes de mirar la sesion. Es la entrada para Funnel.
Hoy todas las rutas son las del calendario y estan marcadas como publicas, asi que sin `BONI_PUBLIC_PORT` el servidor hace
lo mismo que antes. Las rutas del agente seran solo de la tailnet; antes de que existan, el NAS tendra que llevar Funnel a la
entrada publica (se prepara en el PR de despliegue).

Desplegado en un contenedor con su propio espacio de red (2026-12-21), `BONI_HOST` y `BONI_PUBLIC_HOST` son las
direcciones del servidor en dos redes Docker internas, una por entrada; en cada una solo está además el sidecar del nodo
que le hace de proxy (`docs/nucleo.md`, 11, y `BONI_TRUSTED_PROXIES` más abajo).

## Cuenta unica (2026-10-20)
Las cuentas, dispositivos y sesiones viven en `system.db` (`@boni/identity`, la cuenta unica de todas las apps de Boni),
junto a la base antigua (`BONI_DB`; o donde diga `BONI_SYSTEM_DB`), asi que `secret.key` se sigue encontrando donde
estaba. El primer arranque con `system.db` vacio importa las cuentas, sesiones, datos de cuenta y direcciones de push de
`boni-calendar.db` y lo dice en el log ("accounts moved to ..."); la base antigua no se toca. Los dispositivos siguen
conectados con su mismo token. La CLI tiene los mismos comandos y, ademas, `devices <usuario>` y `revoke <usuario>
<dispositivo>` (cerrar solo un dispositivo). Una cuenta sin carpeta del vault (solo Boni) recibe 403 en el calendario.


## API v1 de Boni (2026-10-20)
El servidor habla tambien la API v1 del primer Boni (`/api/v1/*` y `/healthz`, `src/v1/`), asi las apps de Boni
(escritorio y Android) pasan a este servidor sin cambiar nada: mismas rutas, mismos cuerpos y los mismos mensajes de
error. Solo en la entrada tailnet (como el servidor de Boni, que nunca fue publico): en la entrada publica no existe.
- Las graficas se calculan con `@boni/views` sobre las notas de dinero del vault de la cuenta
  (`registros/finanzas/movimientos`, `deudas`, `categorias.md`, `registros/personas`), leidas con `vault-fs.cjs` (nunca
  `private/` ni `restricted/`).
- "Apuntar gasto" escribe la nota del movimiento con el mismo formato que antes, sin pisar nunca otra (`-2`, `-3`...), una
  sola vez por `client_id`; si el vault no responde queda en cola y se escribe al minuto. Necesita `BONI_WRITE=1`.
  Lo que se dijo guardado y despues no se pudo escribir (su categoria se borro, el almacen lo rechaza) no se pierde ni se
  reintenta sin fin: queda como `refused` y `GET /api/v1/actions/refused` lo devuelve con su motivo al dispositivo que lo
  envio (a cualquiera, pasado un dia), que lo guarda entre lo suyo sin enviar y lo quita de aqui
  (`DELETE /api/v1/actions/:id?refused=1`). Corregido, vuelve con el mismo `client_id`. Uno al que el servidor contesto
  con un fallo puede estar escrito o no: corregido, va con otro `client_id` y con `replaces`, los de aquellos, que se
  quitan si estan (a la papelera) antes de escribir el nuevo (tarea 346). Una categoria renombrada mientras
  esperaba es la misma, y va por su registro, no por su titulo (tarea 332).
  El formulario pide ademas cada relacion que la coleccion de movimientos tenga con otra (las que no son ya del dinero), y
  el filtro `related` de las graficas las lee (tarea 236).
- Graficas, atajos, widgets (por dispositivo), preferencias y capturas viven en `system.db`, por cuenta.
- `BONI_TZ` (por defecto `Europe/Madrid`): el "hoy" de las graficas, de las reglas que cierran registros a la IA
  por su fecha y de la exportación, el mes del gasto en modelos y la hora de una captura. También es la zona de las
  horas de un evento que no guarda la suya (D-74): Boni Calendar las enseña en la que se elija en cada dispositivo.
  Cambiarla mueve esos eventos; no se cambia al viajar.
- Traer lo del servidor antiguo: `node src/cli.ts import-boni <boni.sqlite3> <usuario>` ensaya y dice que moveria;
  con `--apply` lo mueve (cuentas y sesiones, asi los dispositivos siguen conectados, y graficas, atajos, widgets,
  preferencias y capturas). Repetirlo no duplica nada.
- Al desplegarlo: el nodo con Funnel tiene que llevar a la entrada publica (`BONI_PUBLIC_PORT`) y las apps de Boni a la
  completa por la tailnet; si Funnel llevara a la completa, la API v1 quedaria en internet (con sesion, pero publica).

## Agente (2026-10-20)
La API de conversacion del agente (`/api/agent/*`, `src/agent.ts`) solo existe en la entrada tailnet. Cada cuenta tiene su
propio almacen (`users/<id>.db` junto a `system.db`) y su propio agente; el nivel de confianza del dispositivo (personal,
compartido, ambiental) es el origen de cada turno, asi que una confirmacion solo vale desde un dispositivo personal.
- Turno: `POST /api/agent/turn { text }`; responder a una pregunta, confirmar o rechazar: `/answer`, `/confirm`, `/decline`;
  bandeja: `GET /api/agent/proposals` y `/proposals/<id>/accept|reject`; registro: `GET /api/agent/runs`; deshacer lo que
  hizo una peticion: `POST /api/agent/runs/<id>/undo`; avisos en vivo: `GET /api/agent/events`.
- Se enciende solo con `ANTHROPIC_API_KEY` (la clave, con limite de gasto, en el `.env` del NAS y en Vaultwarden; nunca en
  el repo). Modelos: `BONI_PLANNER_MODEL` (por defecto `claude-opus-5-5`) y `BONI_READER_MODEL` (por defecto
  `claude-haiku-4-5`). Sin clave el log dice "agent off" y las rutas responden 503 `agent-off`.
- Evaluación con el modelo real (fuera del CI, con datos inventados, a mano y con un tope de gasto: `--max-cost=<dólares>`;
  pasado el tope no sale ninguna llamada más): el planificador, `ANTHROPIC_API_KEY=... node packages/agent/eval/eval.ts`;
  la conversación sobre el agente de este servidor (C1 «antes te he dicho…» con `turns.undo` y cada clase de pregunta,
  la 27), `ANTHROPIC_API_KEY=... node apps/server/eval/conversation.ts` (`--dry` mide cada petición sin llamar a ningún
  modelo, para estimar el gasto; `--only=<texto>` y `--times=<n>` repiten un caso, y uno que falla imprime su plan).
- La app web de Boni (`apps/boni-web`, compilada) se sirve en `/boni/` solo en la entrada tailnet (`BONI_BONI_WEB`; la
  imagen Docker la lleva). En el navegador habla con este mismo servidor: la API v1 (gráficas, atajos, apuntar gasto) y la
  del agente (la conversación). El calendario sigue en `/`, y tambien en `/calendar/`, para enlazarlo desde Boni
  en un navegador (tarea 236; en las dos entradas, como `/`).

## Espejo Markdown (2026-10-20; retirado 2026-10-28)
Para los tipos en modo `core` el núcleo es la verdad y escribe sus notas en el vault de la cuenta (`src/mirror.ts` sobre
`@boni/mirror`; diseño en `docs/nucleo.md`, 9.2 y 9.4). Solo con `BONI_WRITE=1` y el agente encendido (las propuestas van a su
bandeja). Corre después de cada petición del agente y cada 30 s.
- Cambiar un tipo de modo lo lanza el dueño, con informe previo (sin `--apply` no escribe nada):
  `node src/cli.ts mirror <cuenta>` lista los tipos y su modo; `node src/cli.ts mirror <cuenta> <tipo> [--profile generic|vault]
  [--folder <carpeta>] [--apply]` lo pasa a `core`; `--stop` deja de reflejarlo (las notas se quedan como están).
- Perfil `vault`: las notas se quedan donde las encontró la importación, con sus propiedades de siempre. Perfil `generic`:
  `Boni/<Tipo>/<título>.md`, una propiedad por campo con su nombre. Cada nota gana `boni_id`, `boni_integrity` y, si algo no
  cabe en Markdown, `boni_omitted`. El texto de un modelo o de fuera se escribe con los recursos remotos neutralizados (P17).
- Solo se escriben las líneas que cambian. Una nota que no es la última que escribió el espejo no se pisa: el cambio hecho a
  mano (en Obsidian, por Syncthing o por otro agente) va a la bandeja como propuesta, comparado con lo último que escribió el
  espejo (así nunca deshace un cambio más nuevo del núcleo); una nota nueva en la carpeta del tipo propone crear el elemento y
  una borrada, borrarlo. Rechazar devuelve la versión del núcleo. Las notas que la importación no lee (`private/`, `restricted/`,
  `_system/`, carpetas con punto, `README.md`) nunca se proponen.
- Estado del espejo: `users/<id>.mirror.db` junto al almacén (qué tipos, qué nota tiene cada elemento y su último texto).
- Probado en solo lectura sobre el vault real (2026-10-20): de 4.122 notas, 4.121 quedarían exactamente igual (solo ganan las
  líneas `boni_*`); la otra es una nota con un secreto de acceso que la importación deja fuera.

## Exportación (2026-10-20)
Todo lo de una cuenta en un `.zip` de formatos abiertos (`@boni/export`; diseño en `docs/nucleo.md`, 9.3): `json/<tipo>.ndjson`
(la copia fiel, con la procedencia de cada valor), `schema.json` (los tipos y un JSON Schema de cada uno), `<tipo>/*.md` (como el
espejo genérico, se abre en Obsidian), `csv/<tipo>.csv`, `views.json` (gráficas y atajos) y, si se pide, `log.ndjson`.
- `GET /api/export` (solo tailnet y solo desde un dispositivo personal; `?log=1` añade el registro). En la web de Boni:
  Ajustes → Tus datos → Descargar .zip.
- `node src/cli.ts export <cuenta> <archivo.zip> [--log]`.
- Volver a importarlo: `node src/cli.ts import-export <archivo.zip> <cuenta> [--apply] [--trust-labels]` (sin `--apply` es un
  ensayo; lo que ya está no se toca). Por defecto la procedencia que trae el archivo queda como mucho en `imported` (un archivo
  se puede editar); `--trust-labels` la conserva tal cual, solo para una exportación propia que no ha salido de tus manos.
- Una copia puede pasar de 4 GB (ZIP64) y llevar archivos de hasta 1 GB: se escribe y se importa a trozos. Al importar
  dice cuántos archivos vuelven, cuántos ya estaban y cuáles faltan, con los registros que los usan (tarea 101, A-27).
- Vuelven también las páginas, las conversaciones, la memoria y las extensiones (tarea 274; hasta entonces el ensayo las
  contaba y la importación las rechazaba). Las páginas y extensiones de Boni que el servidor ya hizo y nadie tocó toman lo que
  llega; una página tocada aquí se queda, y la que llega es otra. Sin `--trust-labels`, una página no trae la palabra del
  dueño para iniciar lo que escribe o avisa (AU-116), y las extensiones llegan apagadas y nunca sobre una que ya está (se
  dice cuál); un turno que esperaba respuesta llega terminado. No van las automatizaciones, los ajustes ni la papelera.
- Vuelve lo que ve la IA de cada colección y de cada parte suya, y lo que puede cada asistente (tarea 303). Un límite de la
  exportación que la cuenta no tiene después sale en una línea «NOT LIMITED HERE», con el motivo: hay que ponerlo a mano.
- `files/<sha256>` son los archivos, sin nombre ni extensión: lo dicen `boni_files` en su nota y su `csv`, y una nota o página
  que enseña uno lleva a él.
- En una hoja de cálculo, una celda que empieza como una fórmula (`=`, `+`, `-`, `@`) se guarda como texto.

## Listo para el NAS (2026-10-20)
- **Copias:** además de `system.db`, cada día una copia de cada cuenta (`backups/user-<id>-<día>.db.sealed`, su almacén:
  elementos, procedencia, registro y diario del agente) y del estado de su espejo (`mirror-<id>-<día>.db.sealed`), cifradas
  con la clave de datos de la cuenta, que se guarda envuelta en `system.db` y se abre con `secret.key`. Sin `secret.key` no
  se pueden abrir: guárdala aparte (Vaultwarden). Se conservan `BONI_BACKUPS` (14; `0` las apaga y el registro lo dice).
- **`BONI_TRUSTED_PROXIES`:** con una entrada detrás del sidecar de su nodo por una red interna de Docker, la conexión
  llega desde la IP de ese sidecar y no desde 127.0.0.1. Esa IP se pone aquí para que el servidor se fíe de su
  `X-Forwarded-For` y los límites de inicio de sesión vean la IP real de cada cliente. Desde 2026-12-21 las dos
  entradas van así, cada una por su red, y aquí van las IP de los dos sidecars.

## Recuperar Boni desde sus copias (2026-12-24, tarea 259, A-58)
La carpeta `backups/` y `secret.key` bastan para tener Boni entero en una máquina vacía. Las dos hacen falta, y cada una tiene
que estar también **fuera de la máquina del servidor**: si se pierde su disco, se pierden con él las copias que solo están ahí.

| En `backups/` | Qué es |
|---|---|
| `boni-calendar-<día>.db` | `system.db` de ese día: cuentas, dispositivos, sesiones, ajustes y la clave de cada cuenta (envuelta con `secret.key`). Su nombre es de cuando era otra base: vuelve como `system.db`, no como `boni-calendar.db` |
| `boni-calendar-<día>.db.sealed` | La misma, cifrada con `secret.key`: la única que sale de la máquina del servidor (D-115). La otra dice en claro las cuentas, sus dispositivos y lo que se apuntó por la API v1 |
| `user-<id>-<día>.db.sealed` y `….files` | El almacén de una cuenta ese día, cifrado, y la lista de los archivos que nombra |
| `user-<id>-files/` | Los archivos de esa cuenta, cifrados, una vez cada uno para todas sus copias: sin esta carpeta vuelve todo menos los adjuntos |
| `user-<id>-before-…-<día>.db.sealed` | La copia de antes de un cambio grande de los datos; se guarda 30 días |

**Saber si servirían**, sin tocar nada (se puede con el servidor en marcha; necesita sitio para un almacén más en la carpeta
temporal del contenedor): `docker exec <contenedor> node apps/server/src/cli.ts check-backups`. Abre todas las copias y todos
sus archivos como lo haría una recuperación, solo con esa carpeta y `secret.key`: una línea por copia (`ok` o `BAD` y por qué)
y una por cuenta, con el día de su copia entera más nueva (`BAD` si no tiene o es de hace más de dos días). Termina con error si
hay algún `BAD`. Lo de las copias de cada cuenta se ve también sin consola, en Ajustes → Servidor → «Medidas». Para otra carpeta (la copia que está en otro sitio, montada en el contenedor, aunque sea solo para leer) se
le da su ruta detrás.

**Desde cero**, en una carpeta de datos nueva que pueda escribir el usuario del contenedor (el 1000):
1. Poner en ella `backups/` y `secret.key` (o dar `BONI_SECRET_KEY` a cada orden). No arrancar todavía el servidor.
2. `cp backups/boni-calendar-<día>.db system.db`, con el día más nuevo. Si solo está la cifrada (`….db.sealed`, la que
   tiene la copia del ordenador): `docker run --rm -v <carpeta>:/data <imagen> node apps/server/src/cli.ts restore-system
   /data/backups/boni-calendar-<día>.db.sealed`, que la deja en su sitio y no escribe sobre otra.
3. `docker run --rm -v <carpeta>:/data <imagen> node apps/server/src/cli.ts users` dice las cuentas y su número.
4. Por cada cuenta: `docker run --rm -v <carpeta>:/data <imagen> node apps/server/src/cli.ts restore <cuenta>
   /data/backups/user-<id>-<día>.db.sealed /data/users/<id>.db`. Sus archivos van solos a `users/<id>/files`. Si se corta
   (falta sitio), se repite la misma orden: el almacén no recibe su nombre hasta el final.
5. Arrancar el servidor como siempre con esa carpeta. Los dispositivos siguen con su sesión.

**Volver una cuenta a un día anterior**, en el servidor de siempre: el paso 4 con el servidor parado, después de apartar (sin
borrar) `users/<id>.db`, `users/<id>.db-wal`, `users/<id>.db-shm` y la carpeta `users/<id>`. Se pierde lo escrito desde ese día.

`users/<id>/derived.db` (las estancias y trayectos, `docs/datos.md` DT-29) no está en las copias: `restore` quita la que haya y el
servidor la rehace. Los meses cerrados de lo que Boni recoge solo son archivos de la cuenta y vuelven con ellos.

Una copia se abre con la versión que la hizo o con una más nueva, que pone el almacén al día al arrancar; con una anterior, no.

**Cuando falla**
- **Límites**: hacer o abrir una copia necesita sitio para otro almacén mientras dura, junto a los almacenes y no en
  `backups/`: ahí nunca hay un almacén sin cifrar. Hacerla para al servidor lo que tarda; abrirla va en otro hilo, media
  hora como mucho.
- **Errores**: una copia recibe su nombre cuando está entera y en el disco, así que un corte o un disco lleno no dejan media
  copia con el nombre de una buena. La más nueva se abre como en una recuperación, con sus archivos, después de hacerse y en
  cada arranque (`backup checked …` en el registro). Si no vuelve entera se hace otra, una vez al día, y si tampoco, se avisa
  (A-53): «no se puede abrir», o «le faltan archivos» si no están bien tampoco en el disco del servidor. Las antiguas solo se
  borran cuando una nueva se ha abierto bien; si a la nueva le faltan archivos, se guardan el doble. Si al arrancar falta el
  almacén de una cuenta que tiene copias, el servidor abre uno vacío y se avisa al momento: hay que recuperarlo antes de que
  las copias del vacío echen a las buenas, `BONI_BACKUPS` días después del siguiente arranque. Al recuperar,
  un archivo dañado o que falta se nombra y los demás vuelven; la orden termina con error.
- **Conflicto**: `restore` nunca escribe sobre un almacén que esté, ni al lado del registro (`-wal`) de otro.
- **Vacío**: sin `system.db`, sin la clave de la cuenta o sin `secret.key`, `restore` dice cuál falta y no crea nada en su sitio.
- **Lo que el servidor no ve**: que `backups/` salga de la máquina. Lo hace la app del ordenador, que avisa si se queda vieja (abajo).

## Las copias, también en el ordenador (2026-12-30, tarea 359, D-115)
Con la app de escritorio de Boni abierta, las copias selladas de la cuenta se traen solas a una carpeta de ese ordenador
(`mirror.cjs`; el servidor las da con `copiesOut.ts`). Viene encendido; el interruptor, la carpeta y cómo va están en Ajustes →
«Tus datos».

- **Qué viaja**: `GET /api/backups` dice las copias de la cuenta (nombre, tamaño, instante y si se abrieron bien) y `GET
  /api/backups/part?name=&from=` da una parte de una, de 4 MB como mucho, con el sha256 de lo que leyó el disco. Solo a un
  dispositivo personal de la cuenta, y nunca por la entrada pública. La copia de `system.db`, que es de todas las cuentas, solo a
  la que lleva el servidor (DT-54). Todo va sellado: `secret.key` no está en `backups/`, no viaja
  y no se guarda en el ordenador, así que **hay que tenerla en otro sitio**: sin ella esa carpeta no se abre.
- **Cada cosa una vez**: un fichero que ya está, con su tamaño y su instante, no se vuelve a pedir. Un día nuevo trae el
  almacén de ese día y los adjuntos nuevos. Un adjunto no cambia bajo su nombre: el que está solo se cambia por uno más
  largo. Se mira cada seis horas; tras un fallo, a los diez minutos o a la hora.
- **Sin forzar el disco del servidor**: lee una parte cada vez para todos, y la app espera entre parte y parte el doble de lo
  que tardó la última (hasta un minuto): a un disco atascado se le pide menos. Atiende ocho peticiones a la vez entre todas
  las cuentas (cada una ocupa memoria hasta que se envía); a la novena le dice que espere.
- **Lo que se queda**: los últimos 14 días, y otros tantos con todos sus archivos si a los últimos les falta alguno. Las
  copias de antes de un cambio grande, mientras el servidor las tenga y 30 días. Se decide con lo que hay en el ordenador: que
  el servidor ya no tenga un día no lo quita de aquí. Cada servidor y cuenta tiene su carpeta,
  `servidor-<código>`, donde el código sale de la clave de la cuenta: uno hecho de nuevo empieza otra y no toca la de antes.

**Recuperar Boni desde el ordenador**: los pasos «Desde cero» de arriba, con `servidor-<código>/` como `backups/` y `secret.key`
de donde esté guardada. En un servidor con varias cuentas, la app de cada una trae solo las suyas: `check-backups` dice
`BAD` de las otras.

**Cuando falla**
- **Límites**: no empieza si después no van a quedar 5 GB libres, contando solo lo que va a traer. Un nombre que no es el de una copia no se da ni se
  escribe. Con una conexión que cobra por datos (lo que dice NetworkManager) espera, también a mitad, salvo con «Traer ahora».
- **Errores**: un fichero recibe su nombre cuando está entero, comprobado y en el disco, y una copia, después de su lista y de
  sus adjuntos: un corte, el disco lleno o el ordenador dormido no dejan media con el nombre de una buena, y sigue donde iba.
  Una copia que el servidor no pudo abrir no se trae, y una a la que le faltan archivos no ocupa el sitio de la que ya está. Un
  adjunto que el servidor no puede leer se deja para la próxima y lo demás viene. Ajustes dice por qué no se pudo; también
  que la última del servidor está dañada, o que no hace copias nuevas desde hace más de tres días. Tras siete días sin una
  copia nueva, con Boni abierto al menos dos horas seguidas, sale un aviso, y otro cada siete. Lo apuntado con el reloj
  adelantado no cuenta.
- **Conflicto**: si el servidor quita o rehace una copia mientras se trae, se deja y se pide la lista otra vez. La de un día
  rehecha ocupa su sitio junto con su lista, o ninguna de las dos. Una copia que tiene más del doble que la última (sin contar
  los 640 KB que ocupa una cuenta vacía) no se borra, ni la cambia la de ese mismo día: puede ser la de antes de perder el
  almacén o de borrar algo por error. Ajustes lo dice.
- **Vacío**: con un servidor sin copias o de antes de esto, no se borra nada y no hay aviso; Ajustes lo dice.
  Con la carpeta vacía donde ya había copias, su disco no está puesto: no se traen otra vez, salvo con «Traer ahora».
- **Móvil**: no aplica, la app del móvil no trae copias (ocupan gigas).
- **Lo que no ve**: que el disco del ordenador estropee después un fichero que llegó bien, ni un adjunto que el servidor dio dañado con su mismo tamaño. Lo dice `check-backups` con esa
  carpeta y la clave.

## Lo que ve la IA (2026-10-20)
Por colección: "La ve", "Solo sabe que existe" o "No la ve" (diseño en `docs/nucleo.md`, 7.3). `GET /api/agent/visibility` lista
las colecciones con su nivel; `PUT /api/agent/visibility/<tipo> { level }` lo cambia, solo desde un dispositivo personal (403
si no); `level: null` le quita el suyo. El de todas las que no tienen uno (D-134) es `PUT /api/agent/visibility { level }`;
si abre alguna contesta 409 `{ error: "opens", opens: n, which }`, y se hace al repetirlo con esa palabra en `opens`, que
solo vale para esas mismas colecciones; hecho, `was` y `back` son lo que hay que mandar para deshacerlo. La lista dice `all` y,
de cada una, su nivel en vigor, el suyo (`own`), el que tendría sin él (`rest`) y la colección en la que está (`under`);
`count` suma los elementos de las de dentro, como en el resto de la app. En la web de Boni: Ajustes → Privacidad. Quién más llega a cada una (asistentes conectados, automatizaciones,
extensiones, el correo) y con qué nivel: `GET /api/agent/access`, y `PUT /api/agent/access/<tipo> { actor, level }`, también
solo desde un dispositivo personal; `level: null` lo deja como al principio (`docs/datos.md` §6.4). Las cinco rutas
contestan también con los modelos apagados. La importación del vault deja Diario y Salud en "No la ve" si el dueño no
ha elegido antes; volver a importar nunca cambia lo que él eligió.


## Cuando algo deja de funcionar (2026-12-23, tarea 208, A-53)

Lo que Boni hace solo puede fallar sin que nadie mire. Un aviso lo dice cuando empieza y otro cuando vuelve, en el móvil
y en el ordenador, con qué es, por qué y qué hacer. Amplía los avisos de Boni (A-17) y el de una automatización que falla
(AU-102); la única manera de decirlo es `health.ts`, a la que cada parte cuenta cómo fue cada intento, con un código fijo.

| Qué hace solo | Qué pasaba al fallar | Cuándo se dice ahora |
|---|---|---|
| Traer el correo (cada 5 minutos) | Solo se veía en Ajustes → Correo | Usuario o contraseña rechazados: a la segunda revisión, cinco minutos después. «Traer correo» parada: cuando falla otra vez, en la siguiente revisión. Sin respuesta: tras una hora |
| Leer el correo («Leer correo») | Avisaba con un código si no podía empezar, y no al volver | Si no puede empezar: a la segunda revisión, y cuando vuelve. Apagada o en su tope del día, como antes: un aviso de esa automatización |
| Descargar los calendarios externos | Nada: se veía la última copia | Tras una hora; mientras fallan, el servidor los prueba cada diez minutos |
| Llamar a modelos | Fallaba cada automatización que los usa | Clave, saldo, límite de gasto o modelo retirado: al momento, si al preguntar otra vez a los dos segundos contesta lo mismo; una vez para todas. Sin respuesta, o un modelo que no deja usar: tras una hora |
| El presupuesto del mes | Avisaba al acercarse (D-53), no al gastarse | Al gastarse, aunque «Aviso del presupuesto» esté apagado; y cuando vuelve a haber |
| La copia diaria | Una línea en el registro | Disco lleno, o falta el almacén de una cuenta que tiene copias: al momento. Lo demás, también una que se hace y no se abre o a la que le faltan archivos (A-58): al fallar otra vez, 65 minutos después |
| Mandar los avisos al servidor de avisos (ntfy) | Una línea en el registro | En el ordenador: clave rechazada, si lo sigue estando a los tres minutos; sin respuesta, tras una hora |
| Una automatización con hora | Avisaba al fallar, una vez por racha | Igual, y además cuando vuelve a acabar bien (como mucho una vuelta cada seis horas) |
| Lo que queda del motor anterior de flujos y pasar los archivos al disco | Una línea en el registro | Igual: los flujos con hora ya son automatizaciones, y los archivos se siguen leyendo donde estaban |

- **Una vez.** Lo dicho no se repite en cada intento ni al reiniciar el servidor. La vuelta se dice donde se dijo el
  fallo, y lo que se dice tarde a un dispositivo es lo que sigue fallando entonces. Lo que vuelve a fallar en las seis horas
  siguientes a su vuelta tiene que durar más para decirse (tres horas; una, si es de lo que se dice al momento).
- **La causa, solo si es segura** (tarea 352, 2026-12-30). Lo que contesta otro servidor puede ser un problema suyo y pasajero:
  ntfy rechaza una clave buena mientras no puede leer sus cuentas, por ejemplo con el disco parado. Por eso, lo que
  manda a cambiar algo (una clave, una contraseña, una dirección, un modelo) solo se dice cuando se ha contestado lo mismo
  otra vez, con tres minutos entre medias (`sureMs`, `BLAMES`). Si pasa una hora sin estar seguro, el aviso dice lo que se sabe y que
  no es seguro que sea por la clave; cuando lo es, se dice esa causa, una vez.
- **El disco del servidor.** Si mientras algo falla un guardado, o dejar lo guardado en el disco, tardó cinco segundos o más
  (`slowDisk`, de lo que ya se mide), el aviso y el de la vuelta lo dicen: «puede ser por eso». No, si la causa es segura. Con el disco así, ntfy rechazando a Boni no cuenta como clave mala.
- **El aviso que se estaba mandando** cuando ntfy rechaza a Boni se intenta cinco veces más en tres minutos y no se ve dos veces
  en el móvil: un rechazo llega antes de repartirlo, y el mismo aviso ocupa su sitio. Con varios a la vez prueba uno y los demás esperan: ntfy bloquea
  a quien falla mucho. Lo que ya se manda otra vez por su cuenta (los avisos de esta sección, el de lo que quedó sin hacer) se
  intenta una vez, para que un fallo no llegue después de su vuelta. Otro fallo (sin respuesta, un error suyo) no se intenta otra vez, porque pudo haberlo repartido.
- **Un corte, un aviso.** Lo que cae por el mismo corte de red va junto, y su vuelta también. Si una parte no vuelve, a la
  hora se dice lo que volvió y lo que sigue sin funcionar. Es el mismo corte mientras nada de fuera contesta; si algo
  contesta, lo que falla se dice por separado.
- **Si cambia la causa** a una que no se arregla sola (el servidor de correo vuelve y ya no acepta la contraseña), se dice
  otra vez, porque lo que hay que hacer es otra cosa.
- **Si otro modelo contesta mientras tanto** (la cuenta de un proveedor rechazada y otro modelo evaluado por otra
  conexión, A-54), el aviso termina diciendo cuál y para qué clase de llamada, porque otra puede no
  tener ninguno. Lo que hay que arreglar es lo mismo.
- **Lo que quita o apaga** (el correo, un calendario) no es un fallo ni una vuelta.
- **En el registro**, una línea por fallo, aviso y vuelta, con la cuenta por su número: `health 1: mail is failing (auth)`,
  `health 1: told: mail stopped working (auth)`, `health 1: mail works again, after 95 min`.
- **El historial** (tarea 355, 2026-12-30). Un aviso dice lo que se sabe en ese momento; lo que pasó se pregunta después. Cada
  fallo se guarda 14 días, también el que pasó antes de merecer un aviso (`failures.ts`): qué fue, sus códigos, desde
  cuándo, hasta cuándo, cuántos intentos, si la causa es segura y si se avisó. Con él va lo que el servidor medía entonces, de
  lo que ya mide para «Medidas»: lo que tardó un guardado en el disco (`slowDisk`), cuánto estuvo el servidor sin contestar y por
  qué función, y lo que tardó de más, en los tres minutos de antes de cada intento y en el suyo. Son códigos, horas y nombres del
  código: de un calendario o una automatización solo su número, y el nombre se busca al enseñárselo a su dueño.
- **Preguntar por él**: «¿por qué falló a las 16:32?» en el chat de Boni (la acción `server.failures`, por día y por hora, con
  cinco minutos de margen; sin día, la última vez que fue esa hora), un asistente con `server_failures`, y Ajustes → Servidor →
  «Medidas», «Qué falló». Sin ningún fallo guardado, la acción no se ofrece al planificador, y así no alarga cada turno. A un modelo
  no se le dice el nombre de un calendario ni de una automatización, ni que algo de lo que Boni recoge solo iba lento (D-99).
- **Dónde se guarda**: en los datos de la cuenta (`health` y `failures` en sus ajustes), fuera del registro de operaciones. Los tiempos
  están en `HEALTH` y las palabras en `healthWords.ts`.

**Cuando falla:**
- **Límites**: diez avisos por hora al móvil (A-17); el que no cabe se intenta después. Un aviso tiene como mucho 500
  caracteres y nombra cuatro cosas; esperan como mucho veinte. Del historial, 200 fallos por cuenta, los más nuevos; un modelo recibe
  veinte y cuántos más hay. De lo que se quitó o que nadie probó en
  tres horas (un modelo que no se ha vuelto a usar) se dice que no se sabe cuándo acabó; una copia o una automatización con hora
  siguen fallando hasta su siguiente intento. Si el historial no se puede leer o escribir un momento, no se pierde lo que había y
  los avisos siguen igual.
- **Errores**: un aviso rechazado más de tres minutos, o que esperaba cuando el servidor se para, no llega al móvil. Si no se
  alcanza el móvil para decirle un fallo, se intenta cada diez minutos, y si se arregla antes no recibe ni el fallo ni la vuelta. Que los avisos al móvil no funcionan solo se dice en el ordenador; cada diez minutos se prueban con un
  mensaje que la app no enseña. Un disco lleno no impide avisar. Una automatización con hora que coincide con un corte
  corto avisa de su fallo al momento, porque ese trabajo se perdió; si algo ya avisado lo explica, no avisa otra vez. El
  servidor entero parado no lo ve esto, porque se para con él: lo vigila otra pieza, fuera de Boni.
- **Conflicto**: con dos móviles o dos ordenadores, basta con que le llegue a uno. Lo que se quita o se apaga mientras falla
  se olvida, también lo que esperaba para decirse.
- **Vacío**: sin móvil registrado se dice solo en el ordenador, cuando se conecte, si sigue fallando. Una cuenta sin datos
  no tiene nada que decir.
- **Móvil**: es un aviso del sistema, como los demás de Boni; no hay pantalla nueva.

## Medidas (2026-12-24, tarea 247, A-56)
Cómo va el servidor se ve sin entrar en su máquina: en Ajustes → Servidor, «Medidas», y por un asistente con `server_measures`
(también con un token solo de lectura). Sale de lo que ya había: las cuentas de `cli.ts diagnose` y la línea «slow in the last
minute» del registro, que siguen donde estaban.
- **Lentitud**: cada minuto lento se suma a su día en `slow-days.json`, junto a las bases de datos: qué tardó más de lo suyo
  (una petición por su ruta, más de 1 s; un guardado, más de 250 ms; la copia diaria; dejar el WAL en el disco o en la base; lo de
  otro hilo se cuenta también, y `server_measures` lo marca con `beside`: no para a nadie) y qué función tuvo parado al servidor más de medio segundo, con cuántas veces, lo peor y la
  última. Se guardan 14 días y sobreviven a un reinicio; `since` dice desde cuándo, así que un día que no está no tuvo
  nada lento. Son nombres del código y números.
- **Espacio**: cada colección con su historial, los ficheros, los textos de los modelos, la auditoría, los planes de los
  turnos (`runs`) y lo demás, donde van las ejecuciones de las automatizaciones;
  suman el almacén (DT-06).
- **Historial**: en qué paso va su cambio a hechos y si algo no cuadra (`docs/datos.md` §6.2): cuentas, nunca lo que dice un cambio. Lo
  dan `server_measures`, `diagnose` y la ruta de la app, que aún no lo enseña.
- **Qué falló**: lo de «Cuando algo deja de funcionar», «El historial». A un asistente se lo da `server_failures`.
- **Sus llamadas de prueba**: el registro de las de la última semana, con `call_trials`, y el sonido de las que él envió, con
  `call_trial_sound` (`docs/llamadas.md` §13). En Ajustes de la app del móvil, entero; aquí no se enseñan.
- **Copias**: cuántas guarda el servidor de la cuenta y si cada una volvería entera (A-58): las que no, por su día y con qué les
  pasa. Al arrancar, después de la más nueva, abre las demás una a una en otro hilo; hasta que acaba (unos minutos) dice cuántas
  quedan. Una antigua dañada se dice aquí y no avisa: el aviso es de la más nueva. A un modelo no se le dice cuántos
  archivos faltan. `check-backups` mira además los `system.db` de cada día y vale para una carpeta que esté en otro sitio.
- **Turnos**: los de 90 días, por el motor que les tocaría hoy y por qué (AU-256).
- **Qué partes se usan**: cuántas veces al día, en `used` (abajo).
- **Sin parar a nadie**: el almacén lo lee otro hilo (`measureWorker.ts`) con una conexión abierta solo para leer
  (`openUserStore` con `readOnly`, la primera de DT-36). Una lectura a la vez por cuenta, y la misma respuesta durante un
  minuto. Las lecturas pesadas que `diagnose` cronometra a propósito se quedan en el comando.
- **Lo que ve un modelo**: solo las colecciones abiertas del todo. De una opaca o cerrada, nada; sus bytes van en `rest` con los
  índices, y con los ficheros, que nunca se le dicen aparte: cuántos hay diría algo de los adjuntos de una cerrada.
- **Lo que no se cuenta**: una dirección que no es una ruta del servidor (puede ser el texto de cualquiera) y lo que una
  petición espera a que otro hilo mida.

**Cuando falla**
- **Límites**: 40 nombres por día, los peores. Los planes se leen de uno en uno, así que un año de turnos no pide más memoria. La
  app espera tres minutos, como un turno (los tres sitios de `requestTimeout`); medir tiene cinco y entonces falla.
- **Errores**: sin red, si el servidor se niega o si el hilo que mide falla, la app lo dice en su sitio con «Reintentar» y un
  asistente recibe el fallo; pedirlo otra vez mide de nuevo. No hay nada escrito que perder. Un `slow-days.json` que no se
  puede leer empieza de nuevo; uno que no se puede escribir se dice una vez en el registro y sigue en memoria.
- **Conflicto**: dos a la vez comparten la misma lectura; una colección que se cierra mientras se mide ya no se dice.
- **Vacío**: «Nada lento desde…», «Sin turnos». Un servidor de antes no tiene «Medidas».
- **Móvil**: las mismas listas en una columna.

### Qué partes se usan (2027-01-02, tarea 445, D-199)
Cuántas veces al día se usa cada parte de Boni, para decidir con ello qué se mejora, qué se simplifica y qué sobra. Lo dice
`server_measures` en `used`: las de 90 días (`parts`: veces, en cuántos días y el último), las de la lista que no usó nadie
(`never`) y los últimos 14 días uno a uno (`byDay`). No hay pantalla: `used` va también en la respuesta de «Medidas», que aún no lo enseña.
- **Solo palabras de Boni y números.** Nunca un título, un nombre, un texto, lo que se buscó ni de qué página, colección o
  automatización se trata. Las partes que cuentan las apps son una lista cerrada (`USE_PARTS`, `packages/views/src/useParts.ts`): el servidor
  no escribe una palabra que no esté en ella, y de las acciones del chat solo dice las que son de Boni, no las de un paquete.
- **Se queda en su servidor**, en el almacén de su cuenta (`budgets`, las cuentas por día que ya había, con la clave `use:<parte>`). Boni
  no lo manda a ningún sitio. Un asistente conectado con `server_measures` lo lee.
- **Lo que ya se sabía** se cuenta desde antes, de lo que el almacén guarda: los turnos del chat (`chat.turn`, también los de un
  botón de una página) y las herramientas que usaron (`chat.entities.query`), las propuestas aceptadas (`inbox.accepted`,
  también las que se aceptan solas), las de los asistentes conectados (`assistant.search`) y las ejecuciones de verdad de las
  automatizaciones por lo que las empezó (`automation.schedule`), con las de Boni aparte (`automation.boni`).
- **Lo demás cuenta desde que se instala** (`since`, el primer día que una app dijo que se abrió): lo apunta cada app en el dispositivo, por su día, y lo manda al minuto de abrirse y
  después cada cinco (`POST /api/data/uses`, `apps/boni-web/src/store/uses.ts`). Son las pantallas (`screen.*`), lo que se abre sobre ellas
  (`over.*`), la voz (`voice.*`), los widgets, lo que se hace sin conexión (`offline.*`) y abrir la app (`app.phone`, `app.desktop`,
  `app.browser`). Una pantalla cuenta al abrirla, también al pasar
  de una página a otra, y al volver a la ventana con ella delante; lo que estaba abierto encima no cuenta otra vez al volver.
- **Lo que solo ve el servidor** lo cuenta él al contestar bien: una llamada descolgada (`voice.call`), un cambio en Boni Calendar
  (`calendar.change`), quien abre una colección compartida (`share.guest`, en la cuenta de quien la comparte) y los widgets del móvil, que piden
  con `widget=1`.
- **Lo que pasa solo cuenta una vez al día** (`DAILY_PARTS`): un widget puesto o un invitado que mira. Cuántas veces preguntan no
  dice nada.
- **A un modelo no se le dice** que algo lo empezó una situación (`automation.situation`, D-99).

**Cuando falla**
- **Límites**: la app guarda 30 días sin enviar, y el servidor no acepta un envío de más de 32 ni guarda un día de hace más de 30. De cada parte y día, un envío cuenta 1.000 como mucho.
- **Errores**: sin red, lo contado espera en el dispositivo. Si la respuesta se pierde cuando pudo haber llegado, no se manda otra vez: se pierde
  esa cuenta antes que contarla dos veces. Un servidor de antes contesta que no lo conoce y no se le pregunta más hasta abrir Boni otra
  vez. Nada de esto se dice en la pantalla.
- **Conflicto**: dos ventanas del mismo ordenador que apuntan en el mismo instante pueden perder una. Los dispositivos suman.
- **Cuenta que se cierra**: lo contado y no enviado se borra con ella; nunca se manda a otra cuenta ni a otro servidor.
- **Lo que no cuenta bien**: lo primero que se escribe al quedarse sin red puede no contar en `offline.write`; en el móvil, `widget.open` cuenta
  también un gráfico puesto como icono; y de lo que empezó una situación solo se sabe lo del último mes, porque después Boni olvida que fue por ella (D-127).
- **Vacío**: `since` sin día es que ninguna app con esto se ha abierto todavía; entonces `never` no dice nada.
- **Móvil**: cuenta lo mismo que el ordenador, con sus pestañas como pantallas. Lo que apuntan sus widgets con la app cerrada sale al abrirla.

## Guardados (2026-12-24, tarea 174, A-60)
Un guardado escribe en el WAL del almacén de su cuenta y no espera al disco (`synchronous = NORMAL`). Lo hacía el primero después de cada vuelco del
WAL a la base: SQLite empieza entonces el WAL de nuevo y espera a que su cabecera esté en el disco. Con un vuelco cada
quince segundos le tocaba a uno de cada pocos guardados sueltos, y en el NAS esa espera es de 0,7 s, y hasta 1,5 s.
- **Cada quince segundos** `checkpoint.ts` deja en el disco el WAL que haya cambiado (`fsync`, en los hilos de Node), sin volcarlo.
  Un corte de luz pierde como mucho lo guardado en esos segundos. Antes, lo de un WAL de menos de 256 KB esperaba además a que
  lo escribiera el sistema.
- **A las 4.000 páginas** (16 MB, unos 130 guardados) un hilo propio lo vuelca, y cuando lo ha pasado todo, el guardado siguiente espera. Si
  alguien estaba leyendo o guardando, lo que falta se pasa en la vuelta siguiente, como antes.
- **Esa espera no se quita**: con el WAL a medio empezar, un corte de luz mezclaría páginas viejas y nuevas. En una
  simulación hecha a mano (no está en las pruebas), sin ella 12 de 300 cortes rompieron el almacén; con ella, ninguno de 700.
- **Un vuelco largo no alarga esos quince segundos**: en un disco lento, volcar 4.000 páginas repartidas por la base puede
  tardar más que eso. Por eso lo primero no espera al hilo de los vuelcos.
- **Cuando falla**: si el disco no puede escribir el WAL, Linux olvida esas páginas y el `fsync` siguiente contesta bien sin
  ellas; un corte de luz perdería entonces todo lo guardado después. Se dice en el registro («wal sync failed»), y otro
  hilo escribe ese WAL otra vez, igual, y lo deja en el disco («wal written again»); hasta que lo consigue no lo vuelca, porque un corte de luz
  mezclaría entonces lo viejo del WAL con lo nuevo de la base. Con menos de 256 MB libres en el disco se vuelca en cada vuelta: un WAL que
  no puede crecer rechazaría todos los guardados, y empezarlo de nuevo no pide sitio. Una cuota de carpeta no se ve así.
- **Lo que no cambia**: un archivo adjunto espera a estar en el disco antes de que se guarde su registro, y `system.db`
  (cuentas y dispositivos) hace sus vuelcos como antes.

Medido en una máquina de disco rápido, con un disco que tarda 0,8 s en cada `fsync` y guardados sueltos: esperaban 10 de 54,
y ahora ninguno de 66. Sin contar el disco, un guardado en un almacén del tamaño del real cuesta de 1 a 7 ms. En el servidor lo dice
`server_measures`: las veces de `commit` por día.

## El índice de «Buscar» (2026-12-25, tarea 310, D-93)
Cuando cambia lo que «Buscar» encuentra, las entradas de antes se rehacen solas al arrancar, en un hilo propio
(`indexWorker.ts`): pasos de unos 15 ms, los registros más nuevos primero, y tras cada paso un descanso de tres veces lo
que tardó. Es otro hilo porque rehacerlo entero llena el WAL cuatro o cinco veces, y cada vez un guardado espera al disco
(«Guardados»). Lo que aún no se ha rehecho se encuentra como antes.
- **Cuando falla**: parado a medias, o con el disco lleno, sigue donde iba al arrancar o en la vuelta de cada hora, y se
  dice en el registro (`search 1: …`). Ningún registro se escribe, solo su entrada.
- **Al volver a un servidor de antes** funciona con el índice como está; lo que él escriba se rehace al volver al nuevo.
- **Cambiar la regla** (2026-12-26, tarea 333): cada entrada dice con qué regla se hizo (`fts_rows.made`). Un número nuevo de
  `RULE` (`packages/store/src/searchText.ts`) y su migración la hacen de nuevo; nada se borra al arrancar.

Medido con un almacén inventado del tamaño del real (5.900 registros, 14 MB de textos): 7 s. Mientras, el servidor
contestó siempre en menos de 35 ms, y un guardado tardó como mucho 36 ms; con un disco que tarda 0,8 s en cada `fsync`,
22 y 22 ms.

Lo dicho en las conversaciones (tarea 333) usa el mismo índice. Con 10.000 turnos y 30.000 notas inventados, buscar una palabra
gasta de 1 a 6 ms de procesador. Lo peor son dos o tres letras por las que empiezan casi todas las palabras: 450 ms (la búsqueda
de notas, 244 ms con lo mismo). La migración tarda 13 ms al arrancar, y rehacer lo de antes, 0,9 s en pasos de 8 ms como mucho.

## Lecturas largas (2026-12-24, tareas 173 y 174, DT-36, A-59)
Lo que lee un almacén entero, o una colección entera, lo hace otro hilo con una conexión abierta solo para leer, y el
servidor contesta a los demás mientras tanto. Extiende lo que ya hacían las medidas (A-56) y abrir una copia (A-58).
- **Un hilo para cada una**: la copia diaria (`backupWorker.ts`), la exportación y «Comprobar registro» (`longWorker.ts`).
  Empieza, contesta y se acaba. La exportación llega al servidor en cuatro trozos de 1 MB que se usan otra vez cuando se han
  enviado, así que ni un hilo ni otro guardan más por lento que sea quien descarga.
- **Un hilo que se queda** (`readWorker.ts`), para colecciones enteras: las filas que pide la app y `query`, `search` y
  `read` por título de un asistente. Cargar su código tarda más que leer, por eso no se hace uno cada vez. Ocupa unos
  65 MB. La política y la auditoría siguen en el servidor: el hilo solo lee, y dice qué leyó.
- **Lo mismo que antes**: cada lectura ve el almacén en un solo momento (`UserStore.still`), con todo lo guardado hasta entonces.
  La limpieza de ficheros espera a que acaben la copia y la exportación (`files.hold`), porque los leen después que los registros.

Medido con almacenes inventados: uno del tamaño del real (5.900 registros, 25.000 cambios, 516 MB con ficheros) y otro del
triple. Cada fila dice lo más que esperó otra petición mientras tanto, pidiendo una cada 10 ms. Un NAS tarda unas quince veces
más que la máquina en la que se midió (una consulta parecida: 0,1 s aquí y 1,5 s allí).

| Mientras se hace | Antes | Después | Antes, el triple | Después, el triple |
|---|---|---|---|---|
| La exportación | 3,8 s | 11 ms | 11,1 s | 16 ms |
| La copia diaria | 3,8 s | 11 ms | 12,4 s | 34 ms |
| «Comprobar registro» | 6,3 s | 6 ms | 22,7 s | 5 ms |
| Las filas de una colección | 285 ms | 3 ms | 298 ms | 3 ms |
| Una consulta de un asistente | 69 ms | 3 ms | 239 ms | 8 ms |

Lo que se pide tarda lo mismo que antes; lo que cambia es que no espera nadie más. Sin medir: cuánto frena el disco de un NAS a
un guardado mientras el hilo de la copia lee y escribe en él.

**Cuando falla**
- **Límites**: una lectura del hilo que se queda tiene un minuto desde que le toca, y la copia tres horas. Pasado ese tiempo el
  hilo se acaba. Una exportación de la que no se descarga nada más en diez minutos se corta. Hacerla, y «Comprobar registro»,
  no tienen límite de tiempo; pedir la comprobación dos veces a la vez hace una, y exportar dos veces a la vez, dos.
- **Errores**: si el hilo que se queda no está listo, se acaba o no puede, el servidor lee él mismo, como antes, y nadie ve un
  error; lo dice en su registro, y si el hilo se acabó no empieza otro hasta un minuto después. Solo falla la lectura que lo dejó
  sin memoria o pasó de su minuto, también si se repite mientras no hay hilo: leerla en el servidor lo pararía entero. Una exportación que falla antes de empezar es un error, y una que se corta a medias se corta
  también para quien descarga, que no la toma por entera. Una copia que falla se dice y se repite como siempre (A-58).
- **Conflicto**: lo que se guarda durante una exportación o una copia no está en ella, tampoco en su registro de cambios; está en
  la siguiente. Una mudanza que necesita su copia espera a que acabe la que se está haciendo, hasta la hora siguiente.
- **Vacío**: una cuenta sin datos se lee igual.
- **Móvil**: nada cambia en las apps, ni hace falta una versión nueva.

## Actualizarse (2026-12-23, tarea 230, A-51)
Una versión publicada se instala desde la app (Ajustes → Servidor, también en el móvil) con el código de un solo uso del
dueño. Hasta entonces hacía falta un ordenador que subiera el código al servidor. No abre nada a internet: es la máquina
del servidor quien sale a buscar la versión.

**Las piezas.** El servidor no puede instalarse a sí mismo: su contenedor no tiene Docker, ni permisos, ni acceso a su
propio código. Lo hace `apps/server/updater/boni-update.py`, fuera del contenedor y como root (Python 3.8 y su biblioteca
estándar, lo que la máquina ya tiene):
- `boni-update X.Y.Z [commit]` instala esa versión. Es una acción de agent-sudo, el programa del dueño que ejecuta como root
  solo las acciones que él instaló y solo con un código suyo.
- `boni-update --watch` arranca con la máquina: mira cada hora si hay una versión nueva, recoge lo que pide la app y se
  lo pasa a agent-sudo con el código. Él mismo no instala nada.
- `boni-update --check` lee la configuración, la máquina y GitHub sin cambiar nada.

**Cómo se hablan.** Por dos carpetas del proyecto de Docker: `update/in`, donde el servidor deja `request.json`, y
`update/out`, que solo lee (`available.json`, `run.json`). El código está en un archivo que desaparece al segundo y no
se escribe en ningún registro de Boni; el de la máquina puede anotar la orden que se dio, con un código ya gastado. Si nadie recoge la petición en 8 s, el servidor la borra y lo dice: un código nunca queda para luego.
Lo que hay en `in` se trata como de fuera: ni enlaces, ni tuberías, ni nada de más de un minuto o con otra forma. Tampoco sin
límite: con cinco códigos malos en una hora, la pieza no prueba más hasta que pase, y a GitHub le pregunta como mucho diez
veces por hora a petición de la app.

**Por un asistente (2026-12-23, tarea 233).** El dueño también puede pedírselo a un asistente, que lo hace por el MCP con la misma
petición, la misma pieza y el mismo código; no hay nada más que instalar en la máquina.
- `server_status` dice la versión en marcha, la publicada con lo que necesita y su `ci`, y cómo va o cómo acabó la última
  actualización: lo lee de lo que escribe la pieza, así que sirve también después de que el servidor se pare y vuelva.
- `server_update` pide la versión publicada con el código que el dueño acaba de dar. Espera a saber si el código es bueno, un
  segundo o dos, y contesta; el resto se mira con `server_status`.
- **Lo que da permiso es el código, no lo que el asistente haya leído**: un correo, una página o una nota que pidan actualizar no
  traen uno bueno, y agent-sudo es el único que lo sabe. Con uno bueno, lo más que se puede instalar es la versión publicada
  con su `ci` en verde.
- El código no queda en la auditoría ni en ningún archivo del servidor. Un asistente tiene dos códigos malos por hora, para que
  uno confundido no gaste los cinco del dueño (la cuenta empieza de nuevo si el servidor se reinicia; la de cinco, no). Con un
  token solo de lectura se ve cómo va, y no se puede pedir ni hacer que se mire GitHub.
- **Cuando falla**: lo que no llegó a empezar se contesta como error, con su motivo; si en quince segundos no se sabe si el código
  era bueno, se dice así, nunca que se está instalando.

**Qué es una versión publicada.** La entrada más nueva del `CHANGELOG.md` de `main` que nombre al servidor: ahí solo
escribe una entrega (T-20), y a `main` solo se llega con las comprobaciones en verde. Se instala el commit que escribió esa
entrada, si su `ci` de `main` está en verde, y no otro posterior. GitHub escribe el commit dentro del archivo que da, y se
comprueba. La app manda la versión y el commit que el dueño vio; si ya no es esa, se rechaza.

**Node y Alpine, al día (2026-12-23, tarea 233).** Los dos `Dockerfile` nombran la imagen de Node por su versión exacta y su huella
(T-24). Construir no vuelve a buscar una etiqueta que la máquina ya tiene, así que con `node:24-alpine` se quedaba en el Node del
primer día; con una línea nueva en el repositorio, la siguiente actualización descarga esa imagen, y la pieza no cambia. `node
scripts/node-image.mjs` dice si hay una más nueva, y con `--write` la pone en los dos; cada entrega lo mira (`changelog.mjs collect`). Si la máquina no puede descargarla, la
construcción falla y el servidor sigue como estaba; si el script no llega al registro de Docker, lo dice y no escribe nada.

**Qué no protege.** Quien pudiera publicar en `main` publicaría aquí también: es la misma confianza que al desplegar a
mano. Y un servidor ya comprometido podría pedir la versión publicada con un código que el dueño escribiera para eso;
nunca otra cosa, porque la petición solo dice versión, commit y código.

**Pasos y cuando falla.**

| Paso | Si falla |
|---|---|
| Comprobar (versión, `ci`, Docker, espacio) y descargar | No se ha tocado nada; un corte aquí también se dice, y se puede pedir otra vez |
| Construir las imágenes, dos intentos; el servidor sigue funcionando | Vuelven `app/`, la etiqueta del compose y las imágenes; el contenedor ni se entera |
| Parar el servidor y copiar sus bases de datos a `update/before-<versión>` | Sigue o vuelve a arrancar el de antes |
| Arrancar, esperar a que diga su línea de arranque y conteste `/healthz`, y vigilarlo 30 s | Vuelve la versión anterior con la copia; lo que dejó la nueva queda en `update/failed-<versión>` |
| Se corta la luz | Al volver, `--watch` lee `update/journal.json`: si es la nueva la que está en marcha y funciona, la da por buena; si no, deshace, y repone los datos enteros aunque Docker haya arrancado la nueva por su cuenta |
| Tampoco arranca la anterior | Lo dice («broken») y no insiste ni instala nada más: hay que mirarlo en la máquina y quitar `update/journal-broken.json` |

Cuando falla, lo que ve el dueño:
- **Límites**: el código son 6 cifras; la petición, 4 KB y 60 s de vida; la espera a que arranque, 20 minutos (una migración
  larga cabe); una actualización a la vez. Se guardan la copia de la última
  actualización y lo que dejó la última que falló, y ninguna anterior.
- **Errores**: la app dice cuál de los pasos de arriba falló y qué versión funciona ahora. Sin conexión al pulsar, lo dice y sigue
  preguntando, por si la petición sí llegó.
- **Conflicto**: con otra actualización en marcha, desde cualquier dispositivo, no se puede pedir otra; si se publicó una
  nueva mientras miraba, se rechaza y se enseña esa. Lo que se escribiera en los segundos en que la
  nueva llegó a funcionar, si hay que volver, queda en `update/failed-<versión>` y no en Boni.
- **Vacío**: sin versión nueva, dice que tiene la última y cuándo miró; sin la pieza, que se actualiza a mano.
- **Móvil**: la misma pantalla en una columna, con teclado de números.

Los archivos de las cuentas (`users/<id>/files`) no se copian, ni la última copia de sus calendarios externos
(`users/<id>/feeds`), que se vuelve a descargar. Los primeros: se llaman por su contenido y una versión no los cambia. Una
versión que necesite algo hecho a mano antes (una variable nueva, un volumen) lo dice en «Needs:», que la app enseña
antes de actualizar.

**Instalarlo** (una vez, el dueño, como root; sus rutas están en sus notas, nunca aquí):
1. `/etc/boni-update.json`, de root y que nadie más pueda escribir: `{"dir": "<carpeta del proyecto de Docker>"}`. Lo demás
   tiene valores por defecto (`DEFAULTS` en el script).
2. `boni-update.py` como acción `boni-update` de agent-sudo, con su sha256 comprobado.
3. Las carpetas `update/` y `update/out` (de root, 755) y `update/in` (del usuario del servidor, 700).
4. En el servicio del servidor: `BONI_UPDATE=/run/boni-update`, `./update/in:/run/boni-update/in` y
   `./update/out:/run/boni-update/out:ro`.
5. Una tarea al arrancar la máquina, como root: el mismo archivo con `--watch`.

**Volver atrás.** Solo lo hace la pieza, y solo cuando la nueva falla. Una versión ya instalada no se deshace desde la app:
los datos de después ya son suyos; se arregla con otra versión.

Actualizar la app no cambia esta pieza: se instala a mano, a propósito.

## Las apps de escritorio (2026-12-23, tarea 232, A-52)
Boni y Boni Calendar se actualizan juntas desde Boni (Ajustes → Escritorio), con un botón y la contraseña del sistema una vez.

- **Qué versión.** `GET /api/data/server` dice en `desktop` las versiones de las dos apps que hay en el código del servidor:
  las de su misma entrega. Así una app nunca va por delante de su servidor, y el aviso sale solo cuando este ya está
  actualizado.
- **De dónde.** `.github/workflows/desktop.yml` construye los dos `.deb` en cada entrega (el único cambio que escribe el
  CHANGELOG) y publica cada versión una vez, y solo si es la que nombra el CHANGELOG: `boni-desktop-v…` y
  `calendar-desktop-v…`.
- **Cómo.** `apps/boni-desktop/update.cjs` los descarga, comprueba su SHA-256 con el que da GitHub y llama a `pkexec`, que pide
  la contraseña en la ventana del sistema. Como root se copian donde nadie más escribe, se comprueban otra vez y los instala
  `apt`. Boni se vuelve a abrir solo, en la bandeja si estaba ahí; con algo escrito que no se guarda en ningún sitio, espera
  a que se pulse «Reiniciar ahora». Si Boni Calendar estaba abierto, el programa nuevo se lo dice y también se reinicia,
  en cuanto no se esté escribiendo en él. Uno de antes de esta versión no lo entiende: la primera se instala a mano, las dos.
- **Volver a abrirse sin quedarse sin permiso** (2026-12-31, tarea 422, D-174). Un programa abierto con `app.relaunch` de
  Electron no puede pedir la contraseña hasta que se cierra: el núcleo no deja que nada de lo que abra pase a root, y
  `pkexec` acaba al instante. Así quedaba Boni tras cada actualización, y la siguiente fallaba al llegar al 100 %, salvo
  que se hubiera cerrado o reiniciado el ordenador. Desde la 0.4.122 se abre con un programa aparte que espera a que
  acabe el de antes. A uno que abrió una versión de antes la fila le pide que se cierre y se abra, sin descargar nada.
- **Si la ventana de la contraseña no sale** (D-174). La abre el escritorio, no Boni, y encima de
  todo. Pero la de Cinnamon necesita quedarse con el teclado y el ratón: si los tiene otro programa (un menú abierto, una
  máquina virtual) no se abre, y `pkexec` contesta lo mismo que si alguien la hubiera cerrado. En las primeras
  6.4, al momento; en las siguientes, tras dos intentos más, a un segundo uno de otro; desde la 6.8 es una ventana de otra clase, que no lo necesita. Boni
  lo distingue por lo que tardó: menos de medio segundo no la ha visto nadie, y la vuelve a pedir cada dos segundos, hasta
  ocho veces en total; menos de cuatro puede que sí, y la pide una vez más. Mientras, la fila dice que se cierren los
  menús abiertos. Si no hay manera, dice que no salió, o que el sistema no tiene quien la pida, y nunca que no se
  escribió. Lo descargado se queda hasta que se instala: al reintentar, también tras cerrar Boni, solo se comprueba.
- **Qué se dice.** Un aviso al abrir Boni o cuando su servidor vuelve, una vez por versión y ventana. Cómo va lo guarda la
  app, no la página: se puede cerrar Ajustes y volver, y cómo acabó se dice también con Ajustes cerrado. Si no se
  pudo pedir la contraseña con Boni detrás de otro programa, lo dice un aviso del sistema, que lleva a la fila.
- **Lo que no hace.** No actualiza sin que se pulse, ni una app que no esté instalada como paquete (el AppImage, una
  ejecutada desde el código).

Cuando falla:
- **Límites**: 400 MB por archivo (más no es el publicado, y se dice así), 60 s sin recibir nada (una conexión lenta tarda lo
  que necesite; pasado eso, «no se pudo descargar») y 60 s de espera a otro programa que esté instalando («el sistema no
  pudo»). La contraseña se pide ocho veces como mucho, dos si la ventana pudo verse. Lo descargado y no instalado ocupa
  sitio hasta la siguiente vez, o hasta que se instale a mano.
- **Errores**: sin conexión, sin publicar todavía, un archivo que no es el publicado, la ventana de la contraseña cerrada, una que no
  llegó a salir, nadie en el sistema que la pida, el permiso negado o `apt` que se niega: se dice cuál, y siguen las versiones de antes. Si `apt` falla con uno solo, vale lo que haya quedado instalado: se
  termina de configurar, se dice que falta el otro y el botón sigue. Una app a medio instalar se dice y se ofrece otra vez.
- **Conflicto**: una actualización a la vez, desde cualquier ventana, y todas ven cómo va. Lo que se estuviera escribiendo se
  guarda como al salir de la app; lo que no se puede guardar hace esperar al reinicio.
- **Vacío**: con las dos al día, solo sus versiones; con un servidor de antes, que no las dice, igual.
- **Móvil**: no aplica: solo está en la app de escritorio, también con la ventana estrecha; las de Android tienen su camino.

## El plan de Claude en el chat (2026-12-30, tarea 363, D-126)
Un contenedor más, opcional, donde corre Claude Code con la sesión del dueño: `docs/suscripciones.md`, «Instalarlo». Sin él, y sin
`BONI_SUBSCRIPTION`, nada cambia.
