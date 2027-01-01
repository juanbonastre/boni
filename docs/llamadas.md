# Boni llama

Diseño (2026-12-30, tarea 373, regla D-127). **Construida la fase 1, a una hora** (2026-12-31, §11), sin probar aún en un
teléfono; **de la fase 2, la del coche** (2026-12-31, §12), tampoco probada; salir de un sitio y la fase 3 (§9), no. Boni llama al móvil a una hora o al salir de un sitio, pregunta en voz alta lo que se
le haya encargado y guarda lo que se le conteste. Se apoya en la conversación hablada (tarea 81, D-124), las automatizaciones (`automatizaciones.md`) y la serie «Dónde has estado»
(`datos.md` §6.5).

## 1. En una frase

Una llamada es una forma más de preguntar de una automatización: el dueño decide cuándo empieza y qué se pregunta, y la
apaga donde apaga las demás. Boni no llama nunca por algo que él no haya encargado.

Ejemplo: «Al salir de la universidad, si voy en el coche, llámame y pregúntame qué ha quedado pendiente de las clases».

## 2. Lo que ya hay y lo que falta (T-05)

Lo que había al diseñarlo. La fase 1 puso «Llamada» en «Por dónde», el aviso que suena y hablar y oír fuera de la página;
faltan las tres últimas filas.

| Pieza | Había | Faltaba |
|---|---|---|
| A una hora | El disparador «Programada» | Nada |
| Preguntar y esperar la respuesta | El paso «Preguntar», que espera sin gastar y aguanta un reinicio (AU-203) | El valor «Llamada» en su «Por dónde» |
| Avisar al móvil con la app cerrada | Los avisos propios (tarea 358) | Uno que suene como una llamada, solo en el móvil elegido, y otro que la haga callar |
| Hablar y oír | La conversación hablada, que vive en la página y acaba al apagarse la pantalla o salir de Boni | Lo mismo fuera de la página: con el móvil bloqueado o el mapa delante. Es la pieza grande |
| Saber que sale de un sitio | Las estancias, que se calculan en el servidor con puntos de cada cinco minutos o más, y llegan tarde | Un disparador de sitio, detectado en el móvil |
| Saber que va en el coche | Nada | Un disparador de Bluetooth |
| Juntar los dos | Nada: cada ejecución empieza por un solo disparador | Una condición del disparador de sitio, que mira el móvil |

## 3. La llamada

- **Cómo suena.** Una llamada de las que Android ofrece a las aplicaciones (`ConnectionService`, con una cuenta de la
  propia aplicación; Core-Telecom es una biblioteca más sobre lo mismo): una pantalla con «Contestar» y «Ahora no», también con el móvil bloqueado. No usa la línea ni cuesta. El sistema trata su sonido como el de una
  llamada, y no pisa otra que esté en curso.
- **Qué se ve antes de contestar.** «Boni» y el nombre que él le ponga a la llamada, que nace como «Una pregunta». El
  nombre de la automatización no se enseña, porque ya dice algo («Al salir de…»).
- **Al contestar.** Boni dice que es una pregunta suya y si es buen momento. Con un «no» cuelga y ofrece llamar más
  tarde. Después pregunta, de una en una, y tras cada respuesta repite lo que ha entendido. No dice «guardado» hasta que lo está.
- **Con el móvil bloqueado**, que será lo normal en el coche, cualquiera puede haber contestado. Por eso Boni solo hace
  las preguntas y recoge las respuestas: no lee datos, no abre una conversación ni admite órdenes. Lo contestado lleva
  la etiqueta de algo oído alrededor (`ambient`), con la que nada se escribe solo: llega a la Bandeja como propuesta,
  para aceptarla después con un toque.
- **Con el móvil desbloqueado**, la respuesta vale como la escrita, y al acabar puede seguir hablando con Boni.
- **Conduciendo.** Nada de la llamada obliga a mirar o tocar la pantalla después de contestar: tocar una respuesta es otra
  manera de darla, y Boni la nombra solo cuando no le oye y la pantalla está abierta. Lo que necesita un «Sí»
  espera en la Bandeja; una confirmación sigue sin darse hablando (D-124).

Contestar una pregunta con el móvil bloqueado es una excepción a A-45, y hablar con él bloqueado, a D-124. D-127 las
escribe con este límite: solo las preguntas del paso, y solo como propuesta.

## 4. Cuándo

- **A una hora**: «Programada». Si llega más de 15 minutos tarde, queda un aviso y no suena.
- **Al llegar o salir de un sitio**: los que él ya nombró en «Dónde has estado». El móvil vigila solo los que usa una
  automatización encendida; para eso recibe su posición del servidor, donde ya está. Avisa de vuelta con «ha salido
  de…», sin coordenadas. Android puede tardar unos minutos en notarlo.
- **Al conectarse a un aparato Bluetooth**, como el coche (hecho, §12). Llega al momento y no necesita saber dónde está.
  Se elige entre los ya emparejados, y al servidor solo va el nombre que él le ponga a esa situación.
- **Salir de un sitio, si va en el coche**: el móvil se conecta al coche antes de alejarse, y Android nota la salida
  después. Vale si está conectado al notarla o lo estuvo en los 30 minutos de antes. Lo decide el móvil. Es la opción
  recomendada para el ejemplo.

**Estimar lo que está haciendo** se hace con tres cosas: el calendario, el sitio y el coche. Sirve para callar (§5) y
para proponer (fase 3), nunca para llamar por su cuenta. Una propuesta llega a la Bandeja: «Los martes, al salir de la
universidad, sueles apuntar tareas. ¿Te llamo?». Aceptarla crea la automatización; rechazarla la calla para siempre. No
se usan el micrófono, los mensajes, las otras aplicaciones ni los sensores de movimiento.

## 5. Para que no moleste

Son topes del código, no consejos al modelo. Se cambian en Ajustes → Avisos, bajo «Que Boni me llame para preguntarme».

- De 9:00 a 21:00, tres al día como mucho y una hora entre una y otra. Las que él aplaza no cuentan para esa hora, y
  la que vuelve a sonar porque él la aplazó no la espera.
  También cuentan entre los diez avisos por hora de A-17.
- No llama durante un evento con hora del calendario, en otra llamada, con «No molestar» ni con el móvil en silencio:
  deja un aviso. Cuentan los calendarios marcados en «Cuándo estás libre» (DT-55); un evento que no ocupa, no. Si un
  calendario de fuera no se ha podido leer todavía, tampoco llama. Si acaba de salir del sitio, el evento que termina en los próximos 30 minutos no cuenta: es la clase de
  la que sale.
- Si el móvil se pone solo en «No molestar» al conducir, no suena y queda el aviso. Android no deja saber de antemano que lo
  hará, así que Boni no lo puede comprobar al elegir el coche.
- Las horas y los eventos se los puede saltar él, y nadie más: con «Ahora sí», o con «Llamar también durante» y una
  situación suya en esa pregunta. Y una situación puede hacer que la llamada espere, se quede en aviso o no suene
  (`situaciones.md` §5, D-171). Los topes de cantidad valen siempre.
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
| Una llamada de prueba (§13) | Su sonido, en el móvil una semana; en su servidor, solo el de la que él envíe. Lo que se entendió y lo que tardó, en los dos | Él. Un asistente conectado, lo que hay en el servidor, mientras esté |

- **Verlo.** Las llamadas están en Automatizaciones con las demás, y «Ejecuciones» dice por qué empezó cada una.
- **Apagarlo.** Una, en su automatización o en la propia llamada («No me llames más para esto»). Todas, en Ajustes →
  Avisos → «Que Boni me llame para preguntarme», que nace apagado; apagarlo también deja de vigilar los sitios y el coche.
- **Borrarlo.** Borrar un tramo en «Dónde has estado» borra también el sitio y la hora de las ejecuciones que empezaron
  por él (D-99). La ejecución queda sin su motivo.

## 7. Que nadie la use contra él

- **Quién puede iniciarla.** Un «Preguntar» con «Llamada» solo se publica si todos los disparadores de su automatización
  son la hora, un sitio, el Bluetooth o su propia mano, y si «La pueden iniciar» está vacío. Así un correo, una web, una fila que
  cambia, otra automatización o un asistente no pueden hacer sonar el móvil.
- **Qué la decide.** Si una condición de la automatización miró algo que vino de fuera (el texto de un correo) para llegar
  a la pregunta, tampoco suena: queda el aviso.
- **Qué pregunta.** Con «Llamada», la pregunta y sus opciones son texto fijo, sin expresiones. En las demás formas se
  admiten, y por ahí el asunto de un correo podría acabar dicho en voz alta.
- **Qué móvil.** Uno, personal, elegido en Ajustes. Solo ese suena, y solo de ese acepta el servidor un «ha salido de…».
- **La orden de llamar** va sellada para ese móvil, como los avisos (A-17), y no lleva la pregunta: el móvil la pide al
  servidor al sonar.
- **El sitio lo dice el móvil**, y quien lo controle podría mentir. Lo peor que consigue es una llamada que pregunta lo
  de siempre, dentro de los topes.

## 8. Cuando falla

- **Límites**: los del §5, diez minutos por llamada (se despide aunque esté a mitad de una pregunta) y 2.000 caracteres
  por respuesta.
- **Sin red**: el móvil comprueba el servidor antes de sonar. Sin él no suena; si vuelve antes de los 15 minutos del §4, llama, y si
  no, queda el aviso (con un sitio o el coche serán 30). Si se cae a mitad, lo contestado se guarda en el móvil, Boni lo dice («lo guardo aquí y lo mando
  en cuanto pueda») y se envía después.
- **Errores**: sin las voces descargadas o sin permiso de micrófono, queda un aviso y Ajustes dice qué falta. Si la
  llamada se corta con preguntas sin hacer, las hechas se guardan y las que faltan esperan en el aviso hasta el límite
  del paso (AU-203).
- **Conflicto**: si dos coinciden, suena la primera y la otra deja un aviso, porque una hora después ya no tendría
  sentido. Contestada desde otro dispositivo, el móvil deja de sonar.
- **Móvil**: si no cabe todo (un móvil pequeño, o la letra grande), lo que se dice se desplaza hasta la
  pregunta y sus respuestas; de lado, la voz va junto a las palabras. «Altavoz» y «Colgar» están siempre a la vista. El botón de atrás la
  quita y la llamada sigue, en su aviso. Bloqueado o no se ve lo mismo antes de contestar.
- **Vacío**: si contesta y no dice nada en 7 segundos, Boni repite la pregunta una vez y cuelga.
- **Ruido**: donde lo hay no se oye cuándo calla. Lo dicen las palabras: Boni lee varias veces lo que va oyendo, y termina
  cuando no llega ninguna nueva o cuando el ruido no tenía ninguna. A un «sí», un «no» o una opción les escucha 10 segundos como mucho; a una
  respuesta con sus palabras, 90. Dice que hay ruido y que se puede tocar la respuesta, y después repite la pregunta. Con
  otras personas hablando tan alto como él, no lo distingue de ellas: ahí queda tocar.
- **Dijo algo y no salió ninguna palabra**: a los 2 segundos de callar le pregunta otra vez, sin esperar más.
- **Sin micrófono**: con la pantalla de la llamada abierta y unas respuestas que tocar, lo dice y las espera 20 segundos.
  Si no, lo dice y cuelga. Tras un ruido, o si no le entendió, también tiene 20 segundos para tocarla.
- **Nunca muda**: lo que Boni dice se lee también en la pantalla, y si no puede hablar, no se le oye, no le llega el
  micrófono, no entiende, no llega al servidor, pasan los diez minutos o algo se corta, la pantalla dice cuál de ellas es,
  medio minuto o hasta que se cierre. Sin su pantalla delante, lo dice un aviso. Mientras espera a su voz o al servidor
  dice «Un momento…», y «Colgar» corta también entonces. Si su voz falla al repetirle lo que ha entendido, eso se guarda.

## 9. Fases

1. **A una hora** (construida, §11). «Preguntar» con «Llamada», hablar y oír fuera de la página, la pantalla de llamada, los topes y el
   interruptor. Lleva la parte difícil: el móvil bloqueado.
2. **Al salir de un sitio y con el coche.** Los dos disparadores y su condición. La del coche está construida (§12), como
   una situación que otras cosas también pueden usar; la de salir de un sitio, no.
3. **Propuestas.** Boni sugiere llamadas en la Bandeja, cuando las dos primeras lleven un mes de uso.

Cada fase entra con sus pruebas y su parte de la fila D-127 de `principios.md`: solo llama lo que él encendió, dentro de
sus topes; nada de fuera la inicia ni cambia lo que pregunta; con el móvil bloqueado no dice datos y lo contestado es
solo una propuesta.

## 10. Por comprobar en un teléfono

Que la llamada salga en la pantalla y los altavoces del coche, cuánto tarda en notar la salida de un sitio, la batería
de vigilarlos, y si Android deja la pantalla completa a una aplicación instalada fuera de su tienda. La documentación de
las llamadas propias y de sus avisos dice que existe; nada de esto se ha probado. De la fase 1 se sabe que suena y se
puede contestar (2026-12-31); esa llamada se quedó muda, y de ahí salen el altavoz, el ruido y los motivos del §8, que en
un teléfono están por probar. Falta además: que suene con el móvil dormido, que el micrófono se abra al contestar desde el coche o unos auriculares con Boni cerrado (si no se abre,
Boni lo dice, cuelga y la pregunta espera en su aviso), y cómo se oye. De la del coche: cuánto tarda en sonar desde que se
conecta, si el sonido sale ya por el coche, que la conexión se note con Boni cerrado y tras reiniciar el móvil, que lo repita
cada tres horas, y qué hace el modo de conducir: si pone «No molestar», no suena y queda el aviso, y Boni no lo puede saber antes. De la pantalla: la
onda con una voz de verdad, tocar una respuesta con ruido, girar el móvil a mitad y oírla con TalkBack. De cómo oye (§11): cuánto
tarda un teléfono en leer lo dicho, que al acabar la prueba se lee en la pantalla, cuánto de la voz de Boni vuelve por el micrófono con el altavoz, y si por Bluetooth se corta el
final de sus frases o se pierde lo primero que él dice.

## 11. La fase 1, como está hecha

- **En el paso «Preguntar».** «Llamada» es una casilla más de «Por dónde», con «Nombre de la llamada» en «Añadir opción»
  (40 caracteres; nace como «Una pregunta»). No deja publicar, y lo dice en el propio paso: otro disparador que no sea
  «Programada» o la mano del dueño con «La pueden iniciar» vacío; una pregunta, una opción o un nombre con expresiones;
  una pregunta de más de 300 caracteres o más de cinco opciones; otra respuesta que no sea «Sí o no», «Una opción» o
  «Texto»; «Una vez por fila»; y «Solo desde un dispositivo personal», que un móvil bloqueado no puede cumplir.
- **El aviso y la llamada a la vez.** Con «Notificación» y «Llamada», la notificación sale solo en el ordenador: en el
  móvil enseñaría la pregunta que la llamada calla. La tarjeta de la Bandeja, si la lleva, es la de siempre.
- **Quién decide que suena** (`apps/server/src/calls.ts`): el servidor, por este orden: encendido, a menos de 15 minutos
  de su hora, dentro de las horas, tres al día, una hora desde la anterior, sin otra en marcha y sin un evento con hora
  en el calendario. Las horas y el calendario los mira `intention.ts`, que vale también para los avisos (D-171), y se miran otra vez cuando el móvil dice que va a sonar. Lo que pregunta horas
  después de la suya, porque antes esperó otra respuesta, no suena. Si algo no deja, queda el aviso «Boni quería
  preguntarte algo». Al encenderla nace de 9:00 a 21:00,
  tres al día y con una hora entre dos; se elige de una a cinco al día y de 30 minutos a tres horas.
- **Qué decide el móvil** (`Calls.kt`): no suena en silencio, con «No molestar», en otra llamada, sin micrófono, sin las
  voces descargadas o con los avisos de Boni cerrados. Lo dice al servidor, que deja el aviso.
- **«Ahora no».** «En 15 minutos» y «Esta tarde» vuelven a llamar; con «Hoy no» la pregunta
  espera en «Ejecuciones» sin más avisos; sin elegir nada, o si cuelga, deja además el aviso. Espera hasta el límite del
  paso. Se puede decir también en voz alta, al
  «¿te viene bien ahora?». «No me llames más para esto» apaga la automatización y pide desbloquear.
- **La conversación** (`CallTalk.kt`) son frases fijas y las preguntas del paso; ningún modelo interviene, así que no
  cuesta nada. Tras un «Sí o no» o una opción dice «Has dicho…», y si él lo corrige mientras lo dice, no lo guarda y lo pregunta otra vez. Un «sí» o un «no» dichos con más palabras («sí, ya la he sacado»)
  y un texto los repite («He entendido…»): con un «sí» o callando se guarda; un «no», o una corrección, dichos como sea, hacen
  que lo pregunte otra vez; y si solo siguió con lo que estaba diciendo, se añade a ello. Si a eso contestó algo que no se entendió, pregunta «¿Es correcto?»: no lo toma por un silencio. Con un ruido que no para, callar no confirma un «sí» dicho con más palabras; un texto y un «sí» a secas, sí. Lo que no entiende lo pregunta dos veces.
- **Cómo oye** (`CallVoice.kt`, `CallHearing.kt`). El micrófono está abierto desde la primera palabra de Boni hasta que se
  cuelga: abierto en cada turno, se perdía un «sí» dicho enseguida. Lo que oye mientras no ha preguntado nada lo tira.
  - **Encima de Boni.** Una respuesta, o dos palabras, dichas sobre su pregunta la callan; antes de saber qué son, baja la voz.
    Aprende cuánto de su propia voz vuelve por el micrófono y cuánto ruido hay, y solo toma por él lo que suena claramente más;
    si lo oído son varias palabras seguidas de las que ella decía, o una que no contesta a nada, es su eco. Por eso una
    opción de varias palabras se dice cuando ella acaba, no encima.
  - **En español.** Al reconocedor no se le puede decir el idioma, y toma un «sí» suelto por un «see» inglés. Lo que
    tiene menos de un segundo de voz lo lee detrás de «Hola.», o «Hello.» en inglés, dicho por la voz de Boni y que
    después se quita (`VoiceLead`). Lo que dura más lo lee solo: detrás de la frase perdía frases enteras, y Boni
    pedía que se repitieran. Cada uno se lee también de la otra manera si no sale nada, o si, en una llamada en
    español, lo que se lee solo son pocas palabras y ninguna es claramente española. Leído solo, un soplido o un golpe sale como «Yeah» u «Okay», que es un «sí» que
    nadie dijo: eso no cuenta, salvo que la frase no esté hecha. Y antes de leerlo solo se iguala el volumen y se le pone debajo un ruido que apenas se
    oye, porque con el silencio total que deja el micrófono al quitar el ruido no sacaba palabras (detalle en
    [conversacion.md](conversacion.md) §3.7).
  - **Cuándo ha terminado.** A los 200 ms de callar ya lee lo dicho. Si es una respuesta, le bastan 500 ms; si no, o si tras ella va
    una coma («Sí, pero…»), 1,3 segundos, y 3 si acaba en una palabra que pide otra.
  - **Sin esperas.** La voz de toda la llamada se hace mientras suena, y en una prueba desde que se pide. Lo que Boni dice en
    cualquier llamada, que no lleva nada suyo ni de la pregunta, se guarda junto a la voz la primera vez y no se hace más
    (`Speech.call`; lo más común que falte, al acabar una llamada). Solo queda hacer sus palabras, tras «He entendido:», en cinco pasos en vez de ocho: la mitad de tiempo, y se entiende igual. Desde que él
    habla hasta que se le entiende no empieza ninguna voz que pueda esperar: el teléfono hace las dos cosas a la vez a la mitad de velocidad. Y donde
    leer tarda, se lee menos veces mientras habla, para que su última palabra no espere a la lectura de antes. A cada frase se le quita el silencio con que sale, casi un segundo.
  - **Medido** el 2026-12-31 con una voz simulada que habla con este mismo código en un ordenador, con silencio, ruido de
    coche y de calle, lejos del micrófono y con eco: antes entendía 2 de 9 llamadas; con esto, las diez (comprobado a mano, no en CI). Un «sí» se contesta en unos 0,7 segundos, antes 2,5.
    El 2027-01-01, con el ordenador seis veces más lento, cada respuesta tarda 1,7 segundos de media, antes 4,3. Soplidos, toses y golpes
    no dan ninguna palabra; un «sí» muy flojo de una de las cuatro voces se pierde, y se le vuelve a preguntar.
- **Por dónde se oye.** Por el altavoz, y por el auricular mientras el móvil está en la oreja, con la pantalla apagada
  para la mejilla. Unos auriculares, el coche y lo que él elija con «Altavoz» se quedan como están, y al quitar los
  auriculares no sale en alto por sí sola; si los hay y la llamada aún no va por ellos, espera segundo y medio a que vaya. Android empieza las llamadas por el auricular: con el móvil en la mano no se oía.
- **Qué se ve en la pantalla** (`CallActivity.kt`, `CallOrb.kt`). La conversación escrita, según va: lo que dice Boni, debajo lo
  que le va entendiendo a él mientras habla y, encima y más apagado, si la pantalla es alta, lo último que se preguntó y se contestó. Al pie, una
  onda con la voz de quien habla: la de Boni en color, con un resplandor; la de él en blanco, para que vea que se le oye.
  Con las animaciones del móvil quitadas, no se mueve. Con el móvil bloqueado, solo las frases fijas de Boni: ni la
  pregunta, ni las opciones, ni lo que ha entendido. Al acabar una prueba dice cuánto ha tardado de media en contestarle y en qué: esperar a que acabara, entenderle y preparar la voz.
- **Tocar en vez de decir.** Desde que pregunta salen las respuestas para tocarlas: «Sí» y «No», las opciones o cuándo
  volver a llamar. Tocada, es la misma respuesta que dicha, con la misma etiqueta de si el móvil estaba bloqueado; Boni dice
  «Has elegido…» cuando ya la ha enviado, así que colgar justo después no la pierde. Un toque vale solo para la pregunta en
  la que se dio, y el segundo de dos toques seguidos no cuenta: donde estaba «Contestar» aparece «Colgar». Con el móvil bloqueado salen «Sí» y «No», que no
  cuentan nada, y no sus opciones. Una respuesta con sus palabras se dice. Si hubo ruido o no le entendió, la pantalla lo
  dice y qué puede hacer, con la pregunta debajo.
- **Qué etiqueta lleva lo contestado.** Lo decide el servidor con lo que dice el móvil de si estaba bloqueado en algún
  momento de esa respuesta; si no lo dice, cuenta como bloqueado. Bloqueado, la respuesta es de algo oído alrededor
  (`ambient`), y desde ella toda la ejecución pregunta: cada «Sí» se lee como «Preguntar», también en otra rama, sin
  citarla, sin filas o en la automatización a la que llame, y queda como propuesta en la Bandeja. La marca va en la
  ejecución y no en las filas, porque una etiqueta se pierde con ellas o al juntarse con otra. Fuera quedan «Poner valor» y
  «Mostrar en un bloque», que no preguntan nunca: enseñan en una página lo que se dijo, con su etiqueta.
- **Una respuesta dada sin red**, o con la sesión caducada, se guarda en el móvil y se manda cuando se pueda. Se toma si su pregunta sigue
  esperando; si su límite ya pasó, no. Se borra al cerrar la sesión (A-61).
- **Contestada desde otro sitio**, o apagadas las llamadas, el móvil deja de sonar.
- **Encenderla** solo se puede en el móvil que va a sonar, que dice allí qué le falta y deja probar una llamada (siempre a la vista; si falta algo, dice qué), que no
  contesta a nada ni vuelve a llamar, y que se guarda una semana para ver cómo fue (§13). Desde cualquier otro dispositivo se ve, se cambia y se apaga. Un servidor o una app de antes no la enseñan.

## 12. Al subirse al coche: las situaciones, como están hechas

Que Boni sepa que él está en el coche es una pieza aparte: ni la llamada sabe del coche, ni la señal del coche sabe de
llamadas. En medio hay una automatización suya. Es la primera parte de
`situaciones.md`, que dice hacia dónde va lo demás; aquí, lo que hay.

**Está encendido.** Un interruptor del código del servidor (`SITUATIONS` en `apps/server/src/situations.ts`), y no de Ajustes, lo
tuvo sin encender hasta que estuvieron las demás partes de `situaciones.md`. Apagado, un servidor es como uno de antes: no hay
«Situaciones» en Ajustes ni disparador, sus rutas no existen, no se mira nada suyo y a ningún modelo se le cuenta.

- **Una situación es suya** (`apps/server/src/situations.ts`): el nombre que él le da («En el coche») y su señal, lo que
  dice que empieza y que acaba. La lista nace vacía y ningún código conoce ninguna por su nombre. En código solo están
  cerrados los tipos de señal; esta sección cuenta el primero, `bluetooth`, y los demás (un sitio, un evento, unas horas)
  están en `situaciones.md` §4.1. El móvil se conecta a un aparato, o a uno de varios, que él eligió
  entre los ya emparejados para llamadas o música, que son las conexiones que Android le cuenta. Empieza con el primero que
  se conecta y acaba al irse el último: un coche que solo corta la música sigue ahí. Se crea en Ajustes › Situaciones, en
  el móvil que la va a notar; desde otro aparato personal se le cambia el nombre, se le quita la señal o se elimina, y otro
  móvil puede añadir la suya. Sin ninguna señal, la empieza y la acaba él. Hasta 30, con nombres de 60 letras y sin repetir. Cada una
  dice qué automatizaciones empieza, y al ir a eliminarla avisa de que ya no empezarán.
- **Qué sale del móvil** (`Signs.kt`): que una señal empezó o acabó, y hace cuánto. Qué aparatos son, su nombre y su
  dirección se quedan en el móvil, y la dirección no llega ni a la página. Al cerrar la sesión se
  borran (A-61), y al volver a entrar hay que elegirlos otra vez.
- **El permiso.** Android pide «Dispositivos cercanos» (`BLUETOOTH_CONNECT`) solo cuando él va a elegir el aparato, con una
  línea antes que dice para qué. Boni no busca aparatos ni se conecta a ninguno. Sin el permiso, o si lo quita después,
  la situación dice qué falta y lo demás sigue igual. Mientras no haya ninguno elegido, la app no se entera de ninguna
  conexión.
- **Quién lo dice.** Solo el aparato personal donde se hizo la señal, con su sesión; la palabra de cualquier otro no cuenta. Lo
  que manda cualquier otra aplicación del móvil tampoco: esos dos avisos de Android solo los puede mandar el sistema. Cómo
  se llaman sus situaciones no se ve en un dispositivo compartido.
- **A mano**, desde cualquier dispositivo personal. «Empezar» pregunta hasta cuándo: hasta que él la acabe, una hora o hasta
  una hora concreta de las próximas 24 (el servidor acepta hasta 31 días). Llegada, acaba sola, salvo que su señal diga que sigue, aunque se sepa después.
  «Acabar» la acaba. Lo que dice él gana a la señal, que mientras tanto solo se apunta. Empezar y acabar a mano cuentan como
  los de una señal: empiezan lo que las espera, la primera vez de cada día.
- **«No es así»** acaba la que dijo su señal. No cuenta como un final, porque no estaba pasando: nada empieza por ello, y una
  llamada que aún no ha sonado se queda en aviso. No vuelve a empezar hasta que la señal se vaya y vuelva, y se lee por qué.
- **Qué guarda el servidor**: si está pasando, desde cuándo, quién lo dice y cuándo supo del móvil por última vez. Va aparte
  de la lista y fuera de la copia diaria (`LIVE`, en `packages/store/src/store.ts`). Nada de lo anterior, que sería un historial de sus movimientos.
- **Doce horas sin saber del móvil**, pasara o no, y ya «no se sabe», que no empieza ni acaba nada. Un final cuenta solo si
  se sabía que estaba pasando. Para que un viaje largo no se pierda, el móvil repite cada tres horas cómo está cada señal, y al
  volver la red si pasaron más. Repetir no empieza ni acaba nada: solo corrige lo que se perdió. De la que no sabe (aparatos
  recién elegidos que quizá ya estaban conectados, o sin el permiso) no dice nada. Al reiniciarse da por acabadas las que
  estaban pasando: ninguna conexión sobrevive a eso, y si el coche sigue ahí se conecta otra vez.
- **Qué recuerda una ejecución**: que la empezó una situación y cuándo, 30 días; o hasta que él elimina la situación. Después
  dice «Ya no se guarda qué la inició», y no se reintenta ni se abre con sus datos. Una abierta, que espera una respuesta, lo olvida al acabar. A un
  asistente conectado se le dice que fue una situación, nunca cuál.
- **El disparador** «Cuando empieza o acaba una situación»: cuál, si al empezar o al acabar, los días y entre qué horas.
  Empieza solo **la primera vez de cada día**, porque el coche se conecta otra vez en cada parada. Da la fecha, como
  «Programada». Con una situación que ya no existe no se publica. Lo que pasó antes de publicarla o encenderla no cuenta.
- **Sin red al arrancar**, el móvil lo guarda hasta un día y lo manda con la hora que fue. Hasta tres horas tarde, la
  automatización corre; más tarde, «Ejecuciones» dice que se omitió. Cada señal se cuenta en el orden en que pasó.
- **Lo que cambia en la llamada** cuando la empezó una situación: puede sonar hasta 30 minutos tarde; un evento que acaba en
  menos de 30 minutos es del que viene, y no la para; y al ir a sonar se mira otra vez, de modo que si ya se bajó del coche
  queda el aviso, aunque mientras tanto se haya cambiado el disparador. Si él la dejó para más tarde, suena a la hora que dijo. Todo lo demás del §5 sigue igual.
- **Qué señales pueden hacerla sonar**: su mano, el Bluetooth, un sitio o unas horas; nunca algo que venga del calendario,
  donde también escriben otros, ni de una automatización. Se mira al publicar y otra vez al sonar (`situaciones.md` §4.1).

Una automatización también la empieza y la acaba, y entonces no llama (`situaciones.md` §4.2, D-180).

**Cuando falla**

- **Límites**: 30 situaciones y 60 letras de nombre; al llegar a 30 se dice y no se crea, y el campo no deja escribir más. Un final o un principio de hace más de
  un día no se manda.
- **Errores**: sin red, el móvil guarda la señal hasta un día (arriba); en Ajustes se dice y queda lo que él escribió. Con el
  Bluetooth apagado al ir a elegir, se dice y se vuelve a mirar. Sin el permiso, la situación lo dice con «Permitir». Con la
  sesión del móvil cerrada, dice que ya no lo puede decir, y él puede empezarla y acabarla a mano. Si «Empezar» o «No es
  así» no llega, se dice y queda como estaba, con lo que él eligió. Con un servidor de antes, o apagado, no se enseña nada.
- **Conflicto**: eliminada desde otro dispositivo mientras se cambiaba, se dice «Ya no existe» y se ven las que hay. Lo dicho a mano en un
  dispositivo vale en todos, y los demás lo ven al volver a la app; una noticia de la señal anterior a eso, que llega después, no lo cambia. El
  mismo aviso dos veces (el coche conecta las llamadas y la música por separado) cuenta una vez.
- **Vacío**: sin ninguna, una frase dice para qué sirven y «Nueva situación»; en el disparador, «Crear en Ajustes». Sin
  aparatos emparejados, se dice dónde emparejar uno.
- **Móvil**: solo ahí se eligen los aparatos; lo demás se hace desde cualquier dispositivo personal.

## 13. Las llamadas de prueba, guardadas una semana

Para saber por qué una llamada no le entendió, o tardó, hace falta oír lo que oyó ella. Solo se guardan las de «Probar una
llamada», que no contestan a nada suyo; de una llamada de verdad no se guarda nunca el sonido (D-124, D-127, D-186).

- **Qué se guarda.** En el móvil (`CallTrials.kt`), todo lo que oyó el micrófono, hasta tres minutos, y un registro: con qué
  modelo se oyó y con cuál de las voces se habló (los que él eligió: [conversacion.md](conversacion.md) §3.7, D-187), qué dijo Boni y cuándo, cada lectura del reconocedor (el trozo, por su largo y su CRC, con la frase
  delante o sin ella, qué salió y cuánto tardó) y cómo acabó cada escucha, con el volumen de cada momento. Todo eso lleva
  su momento dentro del sonido; las esperas van aparte, en su orden.
- **Dónde está.** El registro va también a su servidor (`callTrials.ts`), sin el sonido. El de una llamada va solo si él pulsa
  «Enviar» en ella. Un asistente conectado lee los registros con `call_trials`, y el sonido enviado con `call_trial_sound`, por trozos.
  El sonido es un archivo junto al almacén, no dentro: dentro pesaría en cada copia diaria.
- **Cuánto dura.** Siete días desde la llamada, y veinte como mucho en cada móvil. Se borran solas en los dos sitios, se abra Boni o no, también las
  de un móvil del que no se sabe más; él puede borrar una o todas antes, y cerrar la sesión las borra del móvil y del servidor. Lo borrado en el móvil
  se borra en el servidor en cuanto hay red, con su sonido. No entran en la copia diaria.
- **Qué hace él.** Al acabar la prueba, la pantalla pregunta «¿Cómo ha ido?»: «Bien», «Regular» o «Mal». En Ajustes → Avisos,
  al final de «Llamadas», está la lista, también sin red: cuándo fue, qué entendió, cuánto tardó de media, su nota, oírla, enviarla y borrarla.

**Cuando falla**

- **Límites**: pasados los tres minutos no se guarda más sonido, y el registro sigue. Un registro muy largo pierde primero los
  volúmenes y luego lo último. El servidor no toma más de veinte, ni un sonido de más de tres minutos, ni el de una que no conoce.
- **Errores**: un disco lleno, o un fallo al escribir, no se nota en la llamada: se guarda lo que haya, o nada. Una llamada cortada a
  la mitad (la app se cerró) no se guarda, y lo que dejó se borra en unas horas. Sin red, el registro, o lo borrado, espera y «Enviar» lo dice y no cambia nada. Un servidor de antes no
  toma ninguna: se quedan en el móvil.
- **Conflicto**: borrada mientras se enviaba, su sonido se borra también del servidor.
- **Undo**: borrar se pulsa dos veces y no se deshace.
- **Vacío**: sin ninguna, no hay lista; al borrar la última, se dice que no queda ninguna.
- **Móvil**: solo existe en el teléfono que hizo la prueba.
