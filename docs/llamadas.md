# Boni llama

Diseño (2026-12-30, tarea 373, regla D-127). **Nada de esto está construido.** Boni llama al móvil a una hora o al salir
de un sitio, pregunta en voz alta lo que se le haya encargado y guarda lo que se le conteste. Se apoya en la
conversación hablada (tarea 81, D-124), las automatizaciones (`automatizaciones.md`) y la serie «Dónde has estado»
(`datos.md` §6.5).

## 1. En una frase

Una llamada es una forma más de preguntar de una automatización: el dueño decide cuándo empieza y qué se pregunta, y la
apaga donde apaga las demás. Boni no llama nunca por algo que él no haya encargado.

Ejemplo: «Al salir de la universidad, si voy en el coche, llámame y pregúntame qué ha quedado pendiente de las clases».

## 2. Lo que ya hay y lo que falta (T-05)

| Pieza | Hoy | Falta |
|---|---|---|
| A una hora | El disparador «Programada» | Nada |
| Preguntar y esperar la respuesta | El paso «Preguntar», que espera sin gastar y aguanta un reinicio (AU-203) | El valor «Llamada» en su «Por dónde» |
| Avisar al móvil con la app cerrada | Los avisos propios (tarea 358) | Uno que suene como una llamada, solo en el móvil elegido, y otro que la haga callar |
| Hablar y oír | La conversación hablada, que vive en la página y acaba al apagarse la pantalla o salir de Boni | Lo mismo fuera de la página: con el móvil bloqueado o el mapa delante. Es la pieza grande |
| Saber que sale de un sitio | Las estancias, que se calculan en el servidor con puntos de cada cinco minutos o más, y llegan tarde | Un disparador de sitio, detectado en el móvil |
| Saber que va en el coche | Nada | Un disparador de Bluetooth |
| Juntar los dos | Nada: cada ejecución empieza por un solo disparador | Una condición del disparador de sitio, que mira el móvil |

## 3. La llamada

- **Cómo suena.** Una llamada de las que Android ofrece a las aplicaciones (Core-Telecom): una pantalla con «Contestar»
  y «Ahora no», también con el móvil bloqueado. No usa la línea ni cuesta. El sistema trata su sonido como el de una
  llamada, y no pisa otra que esté en curso.
- **Qué se ve antes de contestar.** «Boni» y el nombre que él le ponga a la llamada, que nace como «Una pregunta». El
  nombre de la automatización no se enseña, porque ya dice algo («Al salir de…»).
- **Al contestar.** Boni dice que es una pregunta suya y si es buen momento. Con un «no» cuelga y ofrece llamar más
  tarde. Después pregunta, de una en una, y al final repite lo que ha entendido. No dice «guardado» hasta que lo está.
- **Con el móvil bloqueado**, que será lo normal en el coche, cualquiera puede haber contestado. Por eso Boni solo hace
  las preguntas y recoge las respuestas: no lee datos, no abre una conversación ni admite órdenes. Lo contestado lleva
  la etiqueta de algo oído alrededor (`ambient`), con la que nada se escribe solo: llega a la Bandeja como propuesta,
  para aceptarla después con un toque.
- **Con el móvil desbloqueado**, la respuesta vale como la escrita, y al acabar puede seguir hablando con Boni.
- **Conduciendo.** Nada de la llamada pide mirar o tocar la pantalla después de contestar. Lo que necesita un «Sí»
  espera en la Bandeja; una confirmación sigue sin darse hablando (D-124).

Contestar una pregunta con el móvil bloqueado es una excepción a A-45, y hablar con él bloqueado, a D-124. D-127 las
escribe con este límite: solo las preguntas del paso, y solo como propuesta.

## 4. Cuándo

- **A una hora**: «Programada». Si llega más de 15 minutos tarde, queda un aviso y no suena.
- **Al llegar o salir de un sitio**: los que él ya nombró en «Dónde has estado». El móvil vigila solo los que usa una
  automatización encendida; para eso recibe su posición del servidor, donde ya está. Avisa de vuelta con «ha salido
  de…», sin coordenadas. Android puede tardar unos minutos en notarlo.
- **Al conectarse a un aparato Bluetooth**, como el coche. Llega al momento y no necesita saber dónde está. Se elige
  entre los ya emparejados, y al servidor solo va el nombre que él le ponga.
- **Salir de un sitio, si va en el coche**: el móvil se conecta al coche antes de alejarse, y Android nota la salida
  después. Vale si está conectado al notarla o lo estuvo en los 30 minutos de antes. Lo decide el móvil. Es la opción
  recomendada para el ejemplo.

**Estimar lo que está haciendo** se hace con tres cosas: el calendario, el sitio y el coche. Sirve para callar (§5) y
para proponer (fase 3), nunca para llamar por su cuenta. Una propuesta llega a la Bandeja: «Los martes, al salir de la
universidad, sueles apuntar tareas. ¿Te llamo?». Aceptarla crea la automatización; rechazarla la calla para siempre. No
se usan el micrófono, los mensajes, las otras aplicaciones ni los sensores de movimiento.

## 5. Para que no moleste

Son topes del código, no consejos al modelo. Se cambian en Ajustes → Avisos, en «Llamadas».

- De 9:00 a 21:00, tres al día como mucho y una hora entre una y otra. Las que él aplaza no cuentan para esa hora.
  También cuentan entre los diez avisos por hora de A-17.
- No llama durante un evento con hora del calendario, en otra llamada, con «No molestar» ni con el móvil en silencio:
  deja un aviso. Si acaba de salir del sitio, el evento que termina en los próximos 30 minutos no cuenta: es la clase de
  la que sale.
- Si el móvil se pone solo en «No molestar» al conducir, no sonaría nunca. Al elegir el coche, el editor lo comprueba y
  lo dice.
- Suena 30 segundos y no insiste: queda el aviso. «Ahora no» ofrece «En 15 minutos», «Esta tarde» y «Hoy no».
- Tras tres seguidas sin contestar, la automatización se para y lo dice.
- El aviso que queda dice «Boni quería preguntarte algo». La pregunta se ve al desbloquear.

## 6. Qué datos usa y quién los ve

| Dato | Dónde se queda | Quién lo ve |
|---|---|---|
| Dónde está el móvil | En el móvil, para vigilar los sitios; en su servidor solo con «Dónde has estado» encendido, como hoy | Ningún modelo: la serie nace cerrada |
| «Ha salido de la universidad», con su hora | En la ejecución, en su servidor, también con la serie apagada | Él. Un modelo, solo si se abre la serie en Privacidad |
| Que va en el coche | En el móvil; en la ejecución, el nombre que él le puso | Lo mismo |
| El calendario | Donde está | El código, para saber si hay un evento. Ningún modelo |
| Lo que contesta | El sonido no sale del móvil ni se guarda; el texto, en la ejecución | Lo que haga la automatización con ello, como cualquier respuesta |

- **Verlo.** Las llamadas están en Automatizaciones con las demás, y «Ejecuciones» dice por qué empezó cada una.
- **Apagarlo.** Una, en su automatización o en la propia llamada («No me llames más para esto»). Todas, en Ajustes →
  Avisos → «Llamadas», que nace apagado; apagarlo también deja de vigilar los sitios y el coche.
- **Borrarlo.** Borrar un tramo en «Dónde has estado» borra también el sitio y la hora de las ejecuciones que empezaron
  por él (D-99). La ejecución queda sin su motivo.

## 7. Que nadie la use contra él

- **Quién puede iniciarla.** Un «Preguntar» con «Llamada» solo se publica si todos los disparadores de su automatización
  son la hora, un sitio o el Bluetooth, y si «La pueden iniciar» está vacío. Así un correo, una web, una fila que
  cambia, otra automatización o un asistente no pueden hacer sonar el móvil.
- **Qué pregunta.** Con «Llamada», la pregunta y sus opciones son texto fijo, sin expresiones. En las demás formas se
  admiten, y por ahí el asunto de un correo podría acabar dicho en voz alta.
- **Qué móvil.** Uno, personal, elegido en Ajustes. Solo ese suena, y solo de ese acepta el servidor un «ha salido de…».
- **La orden de llamar** va sellada para ese móvil, como los avisos (A-17), y no lleva la pregunta: el móvil la pide al
  servidor al sonar.
- **El sitio lo dice el móvil**, y quien lo controle podría mentir. Lo peor que consigue es una llamada que pregunta lo
  de siempre, dentro de los topes.

## 8. Cuando falla

- **Límites**: los del §5, y diez minutos por llamada.
- **Sin red**: el móvil comprueba el servidor antes de sonar. Sin él no suena; si vuelve en 30 minutos, llama, y si no,
  queda el aviso. Si se cae a mitad, lo contestado se guarda en el móvil, Boni lo dice («lo guardo aquí y lo mando
  cuando haya red») y se envía después.
- **Errores**: sin las voces descargadas o sin permiso de micrófono, queda un aviso y Ajustes dice qué falta. Si la
  llamada se corta con preguntas sin hacer, las hechas se guardan y las que faltan esperan en el aviso hasta el límite
  del paso (AU-203).
- **Conflicto**: si dos coinciden, suena la primera y la otra deja un aviso, porque una hora después ya no tendría
  sentido. Contestada desde otro dispositivo, el móvil deja de sonar.
- **Vacío**: si contesta y no dice nada, Boni repite la pregunta una vez y cuelga.

## 9. Fases

1. **A una hora.** «Preguntar» con «Llamada», hablar y oír fuera de la página, la pantalla de llamada, los topes y el
   interruptor. Lleva la parte difícil: el móvil bloqueado.
2. **Al salir de un sitio y con el coche.** Los dos disparadores y su condición.
3. **Propuestas.** Boni sugiere llamadas en la Bandeja, cuando las dos primeras lleven un mes de uso.

Cada fase entra con sus pruebas y su parte de la fila D-127 de `principios.md`: solo llama lo que él encendió, dentro de
sus topes; nada de fuera la inicia ni cambia lo que pregunta; con el móvil bloqueado no dice datos y lo contestado es
solo una propuesta.

## 10. Por comprobar en un teléfono

Que la llamada salga en la pantalla y los altavoces del coche, cuánto tarda en notar la salida de un sitio, la batería
de vigilarlos, y si Android deja la pantalla completa a una aplicación instalada fuera de su tienda. La documentación de
Core-Telecom y de los avisos de llamada dice que existe; nada de esto se ha probado.
