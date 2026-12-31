# Situaciones: qué está haciendo el dueño, y si quiere que Boni le interrumpa

Diseño (2026-12-31, tarea 419). La intención es la regla D-171, y cómo está hecha se cuenta en §5. **Decidido el mismo día:
se construye entero y se estrena de una vez** (§9). Aún no hay nada a la vista. Amplía `llamadas.md` §4 y §5, «Dónde has estado» (`datos.md` §6.5) y los disparadores
(`automatizaciones.md` §5.9), y cambia dos reglas, D-127 y D-99 (§8).

## 0. Índice

1. En dos preguntas · 2. Lo que hay hoy · 3. De fuera · 4. Contexto: las situaciones (4.1, como están hechas las señales y
los sitios) · 5. Intención: si interrumpe ·
6. Quién las usa · 7. Datos, modelos y batería · 8. Qué parte de Boni cambia · 9. Cómo se construye · 10. Cuando falla ·
11. Lo que no se toma · 12. Sin comprobar

## 1. En dos preguntas

- **Contexto: ¿qué está haciendo?** Lo contestan las **situaciones**, que define el dueño: un nombre y las señales que
  la dan por cierta. «En el coche» es una situación suya, y su señal, que el móvil se conecta al Bluetooth del coche.
- **Intención: ¿quiere esto ahora?** Lo contesta una sola pieza, a la que Boni pregunta antes de interrumpirle con una
  llamada o un aviso. Responde sí, luego, de otra forma o no, siempre con su motivo.

La segunda usa la primera; la primera no sabe nada de la segunda. Las dos son piezas de Boni. Lo que pasa por estar en
una situación (una llamada, un aviso, una fila nueva) es una automatización que monta el dueño.

Boni no trae ninguna situación, ningún sitio ni ninguna colección supuesta (D-14). Sin situaciones, todo sigue como hoy.

## 2. Lo que hay hoy (T-05)

| Pieza | Qué sabe | Qué le falta |
|---|---|---|
| «Dónde has estado» (`observations/`) | Estancias y trayectos, con puntos cada cinco minutos o más | Es un registro: llega tarde y no dice «ahora». Los sitios con nombre viven dentro de él: sin haberlo encendido, no hay sitios |
| «Cuándo estás libre» (`free.ts`, `busyNow`) | Si un evento con hora ocupa este momento | Solo lo miran las llamadas |
| Las llamadas (`calls.ts`) | Horas, tres al día, una hora entre dos, evento en curso, silencio y «No molestar» | Todo eso vale solo para ellas |
| Los avisos de Boni | Un tope de diez por hora (A-17); los del banco, además, solo de 9 a 22 | No miran el calendario ni qué hace. Salen por cuatro puertas (`notify`, `notifyOne`, `onPeople` y `health.ts`) y la mayoría no se guarda en ningún sitio |
| Los recordatorios del calendario | La hora que él puso | Nada: el móvil los programa y suenan sin red |
| Los disparadores | La hora, un cambio, un correo, su mano | Nada de lo que pasa alrededor |

Hoy cada función decide por su cuenta si molesta, y solo las llamadas lo piensan.

## 3. De fuera

| Quién | Qué hace | Qué se toma |
|---|---|---|
| Tasker | Un perfil es un estado con tarea de entrada y de salida. Con el Bluetooth y la wifi, sus usuarios cuentan que a veces no salta | Una situación empieza y acaba; las dos cosas pueden iniciar algo. Hay que prever la señal que no llega |
| Home Assistant | Sensores que se combinan; uno «bayesiano» suma probabilidades que pone el usuario | Combinar señales. Las probabilidades no: quien las pone no sabe qué número poner, y no explican un fallo |
| Apple, «Concentración» | Se activa a una hora, en un sitio, con una app o al conectarse al coche, y decide qué avisos pasan | Que una misma situación decida qué interrumpe |
| Android | Un modo «al conducir», por Bluetooth o por el ruido del vehículo, y el reconocimiento de actividad (andar, vehículo, quieto) | «No molestar» manda. El reconocimiento de actividad pide los servicios de Google, que la app no lleva: no se usa |
| Estudios sobre interrupciones | Al pasar de una actividad a otra es cuando menos molesta una interrupción | «Luego» es, por defecto, cuando acaba la situación |

## 4. Contexto: las situaciones

**Qué es.** Un nombre que escribe el dueño, una o varias señales y si hacen falta todas o basta una. Pueden estar en
curso varias a la vez: «En el coche» y «De vacaciones» no se estorban.

**Las señales** son una lista cerrada en el código; qué aparato, sitio o calendario es cada una lo elige él.

| Señal | De dónde sale | Clase | Cuándo se nota |
|---|---|---|---|
| La pone él («Estoy en…», hasta una hora o hasta quitarla) | Su mano | Vista | Al momento |
| Conectado a un aparato Bluetooth | El móvil | Vista | Al momento |
| En un sitio con nombre | El móvil | Vista | Minutos después |
| Un evento en curso, de los calendarios que elija y con sus condiciones | El servidor | Prevista | A su hora |
| Unos días y horas | El servidor | Prevista | A su hora |
| Una automatización suya la empieza o la acaba | El servidor | Vista | Al momento |

La última es la puerta a cualquier conector: lo que Boni aprenda a leer mañana puede empezar una situación sin tocar esta
pieza. No vale en una ejecución que haya leído algo de fuera (un correo, una web).

**Lo cierto y lo supuesto.** No hay porcentajes, sino tres palabras:

- **Vista**: un aparato suyo o su mano lo dicen ahora.
- **Prevista**: lo dice el calendario o la hora, que cuentan lo que iba a pasar. Si el evento se canceló, falla.
- **No se sabe**: el servidor lleva doce horas sin saber nada del móvil que la nota. Cuenta el último contacto, no el
  último cambio: un fin de semana en casa sigue siendo «En casa». No inicia ni calla nada, y suelta lo que esperaba.

Para que eso se cumpla, el móvil repite el estado de sus señales cada pocas horas y al volver la red. Al reiniciarse da
por acabadas las de Bluetooth, porque una conexión no sobrevive a un reinicio; si el coche sigue ahí, se conecta otra vez.

Boni no se inventa ninguna situación. Lo que nota que se repite lo propone (§5), y no actúa hasta que él dice que sí.

**Verla y corregirla.** Ajustes → Situaciones enseña cada una con su estado y su motivo: «En el coche · desde las 14:05 ·
lo dice el Bluetooth». «No es así» la acaba, y no vuelve a empezar hasta que su señal se vaya y vuelva. Lo que hace a
mano gana siempre a las señales. Lo que ya salió por error (una llamada) se corta donde salió.

**Quién la dice.** El móvil habla de señales, nunca de situaciones ni de llamadas: «la señal tal ha empezado hace dos
segundos». El servidor saca de ahí la situación. Solo se acepta del dispositivo personal donde se creó esa señal.

### 4.1 Señales y sitios, como están hechos (pieza 3, tarea 425, D-179)

Construido y sin encender (§9). La parte del coche y de su mano está en `llamadas.md` §12.

**Las señales de una situación** (`apps/server/src/situations.ts`): hasta cinco, y si hay más de una, «Basta con una de
estas» o «Tienen que darse todas a la vez». Sin ninguna, la empieza y la acaba él. Se quitan desde cualquier dispositivo
personal; el Bluetooth y los sitios se añaden en el móvil que los nota, y el calendario y las horas, desde cualquiera.

- **En qué orden pasó.** De cada señal se guarda cómo está y desde cuándo. La situación se saca comparando esos momentos,
  nunca el orden en que llegan las noticias: con «todas» empieza con la última que empezó, y acaba con la primera que
  acabó. Una que no se sabe no cuenta como un no: deja la situación en «no se sabe», salvo que otra ya la decida. Con una
  noticia atrasada se mira otra vez todo lo que pasó desde entonces, por si otra señal la empezó o la acabó después. La
  misma noticia dos veces cuenta una. Dos señales que cambian en el mismo minuto son un solo principio o un solo final.
  Tras «No es así», nada cuenta como un final hasta que vuelva a empezar. De cada señal, y de la situación, solo se guarda
  la última vez, para no tener un historial: si dos móviles distintos cuentan lo suyo tarde y cruzado, puede faltar algún
  principio, pero no cómo está ahora; y «Solo si también» no ve más atrás de la última vez que empezó y acabó la otra.
- **Cambiarle las señales** no la empieza ni la acaba: queda como dicen las que tiene ahora, y desde ahí cuenta.
- **Un sitio** («Este móvil está en un sitio»). El móvil compara dónde está con el sitio y solo dice que ha llegado o se ha
  ido, y hace cuánto (`Places.kt`). Está si queda a 150 m o menos. Para irse hacen falta dos posiciones seguidas fuera,
  porque una sola puede ser un salto; tras la primera, el móvil pide otra enseguida. Una posición que puede fallar por más
  de 200 m no dice nada. Si lleva más de una hora sin posiciones y aparece dentro, puede que ya estuviera: no cuenta como
  una llegada, solo corrige. Irse sí cuenta, con la hora de la primera posición fuera: el móvil quieto deja de tomarlas.
- **De dónde salen las posiciones.** Son las de «Dónde has estado» si está encendido. Apagado, el móvil las pide igual (cada
  cinco minutos, o cada quince a más de 30 km de todos), solo mientras una situación use un sitio, y no guarda ninguna. Sin
  los servicios de Google, como todo lo demás. Hace falta el permiso «Permitir siempre» y la ubicación exacta.
- **Un evento en curso** (`happening.ts`): los calendarios que él elija, también los de fuera; si quiere, solo los que lleven un texto
  en el título, y si cuentan los que tienen hora, los de día entero o todos. Una tarea hecha no cuenta. Dos eventos
  seguidos son uno. Un calendario que no se ha podido leer deja la señal como estaba, con lo último que se leyó de él, hasta
  doce horas; después no se sabe.
- **Unos días y horas** (`signTimes.ts`), en la zona de la cuenta. Un final que no va después del principio es del día
  siguiente, y el día es el del principio.
- **Cuándo mira el servidor** las dos últimas: cada minuto, y solo si alguna situación las tiene. Si estuvo apagado, lo que pasó
  mientras cuenta con su hora: hasta tres horas tarde inicia lo suyo, hasta un día se dice en «Ejecuciones» que se omitió, y
  de antes no se dice nada.

**Qué puede hacer sonar el móvil.** Su mano, el Bluetooth, un sitio y unas horas. Una situación con una señal de calendario,
aunque sea una de varias, no: publicar una llamada con ella lo dice, y se vuelve a mirar antes de sonar, porque la situación
se puede cambiar después. Lo mismo vale para la que se pide en «Solo si también está en curso».

**«Solo si también está en curso»**, en el disparador «Cuando empieza o acaba una situación»: otra situación suya, que
tiene que estar en curso en ese momento (o empezar en los cinco minutos siguientes, porque el móvil nota tarde que se ha
ido de un sitio) o haber acabado hace 30 minutos como mucho. Aunque se sepa después, cuenta cómo estaba entonces. Así «al salir de la oficina, si voy en
el coche» es: «Cuando acaba» la de la oficina, y «Solo si también» la del coche. Si no se cumple no empieza, y la primera
vez del día queda por llegar: volver a salir, en coche, sí la empieza. Si no se sabe cómo está la otra, tampoco empieza.

**Más de seis principios en una hora** y no inicia nada hasta la hora siguiente: se dice en ella, en Ajustes. Sigue
diciendo si está en curso.

**Los sitios son una lista de la cuenta** (tabla `places`, `packages/store/src/observations.ts`; `places.ts`), en Ajustes →
Situaciones → «Sitios». Se añade uno estando allí, desde el móvil («Poner nombre a donde estoy ahora»), o poniendo nombre a
una estancia de «Dónde has estado», como antes. Se cambia de nombre o se olvida desde cualquier dispositivo personal, y al
olvidar uno que usa una situación se avisa. Coordenadas y nombres son sensibles: la lista solo la ve él, desde un dispositivo
personal, y ningún modelo ni asistente, tampoco con las situaciones abiertas. Si él abre «Dónde has estado» a la IA, como
antes, cada estancia va con el nombre de su sitio. Cómo se mudaron, qué pasa al borrar un tramo y
qué pasa al volver a una versión anterior: `datos.md` §6.5.

**Cuando falla (pieza 3)**

- **Límites**: cinco señales por situación, 50 calendarios y 100 letras de título en una de calendario, y 500 sitios de 60
  letras. En «Sitios», dos no se llaman igual ni están a menos de 150 m; poner nombre a una estancia, o recuperar un tramo
  con el suyo, puede dejar dos juntos, y él olvida el que sobre. Con cinco señales ya no se ofrece otra; con 50 calendarios,
  los demás no se pueden marcar; de los sitios, se dice, y lo escrito se queda.
- **Errores**: si el móvil no sabe bien dónde está (más de 100 m de margen), no se añade el sitio y se dice qué hacer. Sin el
  permiso, la situación dice qué falta, con «Permitir». Sin red, lo del móvil espera y llega con su hora; lo escrito en
  Ajustes se queda en el formulario. Si los calendarios no se pueden leer al elegirlos, se dice, con «Volver a mirar».
- **Conflicto**: dos móviles con el mismo sitio son dos señales, cada una con el suyo. Un sitio olvidado desde otro
  dispositivo deja su señal en «un sitio que has olvidado», que no se sabe nunca, y su móvil deja de mirar. Cambiado de
  nombre en dos sitios, vale el último.
- **Vacío**: sin sitios, dice que no hay ninguno y cómo se añade. Sin calendarios, lo dice.
- **Móvil**: en el ordenador se ve de qué móvil es cada señal y se puede quitar. Al cerrar la sesión, el móvil olvida los
  sitios que miraba (A-61); al volver a entrar, los pide otra vez al abrir Ajustes → Situaciones.

### 4.2 Lo que se apoya en ellas, como está hecho (pieza 4, tarea 426, D-180)

Construido y sin encender (§9).

**«Hoy»** (`GoingOn.tsx`). Arriba, en el ordenador y en Inicio del móvil, una línea por cada situación en curso, con desde
cuándo y su botón: «No es así» si la dice una señal o una automatización, «Acabar» si la empezó él. Sin ninguna en curso no
sale nada. Se lee al abrir, al volver a la app y cada minuto mientras está a la vista, y solo si tiene situaciones.

**El paso «Empezar o acabar una situación»** (`packages/automations/src/situationSet.ts`, `apps/server/src/automations/situationPort.ts`).
Una automatización dice que una situación suya empieza, por unas horas o hasta que algo la acabe, o que ha acabado. Qué
situación, qué se hace y cuánto dura son fijos en el paso.

- **Quién manda.** Su mano, siempre: lo que él empezó, una automatización ni lo acaba ni lo acorta, y lo que él acabó sigue
  acabado hasta que pase algo nuevo: una señal que se va y vuelve, o el siguiente paso de una automatización, aunque su
  ejecución empezara antes. La automatización va antes que las señales. Acabada su hora, quedan las señales: si
  alguna sigue diciendo que sí, la situación sigue, ya como suya. Acabar por este paso acaba lo que empezó otro paso, no lo que dicen
  las señales.
- **Nada de fuera la empieza.** Una situación decide quién puede interrumpirle, así que el paso se niega si la ejecución ha
  leído algo de otros (un correo, una web, un archivo que llegó, una respuesta dicha con el móvil bloqueado), en la rama que sea y también
  antes de una espera; si un modelo decidió el camino; y si la inició algo así, aunque sea a través de otra automatización
  (que la llama, o que cambia el registro que inicia esta) o de una situación con un calendario donde escriben otros. Un
  cambio que hizo el chat, un asistente u otra persona tampoco la empieza; uno de su mano, sí, y también lo que aceptó en
  la Bandeja. Su mano es la de un dispositivo solo suyo: lo que se contesta, se escribe o se deja sin contestar desde uno
  compartido es de otros (`hands.ts`). Cuando ya se sabe al publicar (detrás de «Llega un correo», de
  un archivo o de una web), no se publica.
- **Lo que no se puede saber cuenta como de fuera.** De una ejecución vieja se olvidan los pasos, y con ellos si leyó un correo:
  lo que empezó por ella se niega, salvo que ya se supiera que no leyó nada. Vale también para «Reintentar», que mira quién
  la llamó la primera vez, y para un registro que hizo un asistente y una automatización completó días después.
- **En una página**, una automatización con este paso pide su «Sí» para correr al abrirla, como la que escribe.
- **Un evento de un calendario suyo que puso otro** (una automatización que leyó un correo, un asistente, un dispositivo
  compartido, Boni por su cuenta) vale como señal, pero como la de un calendario de fuera: calla y no retiene. Decide quién
  escribió lo último que cuenta en él: el título, las horas, la repetición, que ya no esté hecho o lo que lo pone en ese
  calendario; y quién lo movió ahí o lo sacó de la Papelera. Los que el servidor añade a una serie son de quien la escribió.
  Lo que él aceptó en la Bandeja es suyo.
- **Nunca es un modo de hacer sonar el móvil.** Lo que empieza porque una automatización empezó una situación no llama: deja
  su aviso; ni lo que empieza porque acabó ella, por su paso o a su hora, aunque la hubiera empezado una señal. «Llamar también durante…» tampoco cuenta una situación empezada así, y una
  llamada que frenaba la misma situación que la inició se queda en aviso si quien la acabó fue una automatización. Lo que sí puede es callar, que es lo que él ha montado.
- **Las noticias que llegan tarde.** Lo que hizo una señal mientras una automatización la tenía en curso no es un principio ni
  un final nuevo, y una noticia de antes no quita que lo último lo hizo ella. Un «No es así» sigue valiendo si después se
  sabe que otra señal estaba desde antes. Al volver a arrancar el servidor, los calendarios se leen antes de atender lo que
  cuenta el móvil, y lo que acaba una automatización espera a esa lectura: un evento que empezó mientras tanto la mantiene.
- **Empezar lo que ya está en curso** no inicia nada otra vez. Más de seis principios en una hora se paran como los demás.
- **Lo que queda en la ejecución**: que empezó o acabó una situación y hasta cuándo, sin cuál. «Probar» no cambia nada, y desde un
  dispositivo compartido tampoco dice si ya estaba en curso.

**El chat** (`doingNow` en `situations.ts`). En Ajustes → Privacidad, «El chat sabe qué estás haciendo», cerrado hasta que él
lo abre. Abierto, un turno que él inicia desde un dispositivo personal lleva al modelo el nombre de cada situación en curso
y desde cuándo, con una frase que dice para qué: contestar en una o dos frases y ofrecer dejar el resto. Nunca la señal, el
aparato, el sitio ni las que no están en curso. No lo llevan el chat de una página, lo que corre solo, un dispositivo
compartido ni un asistente conectado. Al cerrarlo, lo que Boni contestó mientras estuvo abierto deja de dársele al modelo
(él lo sigue viendo): puede nombrar lo que hacía. Qué se le dijo no se guarda: en el registro de lo que se pide a cada modelo, con su
hora, sería un historial, así que ahí falta, y un turno que se queda esperando un «Sí» tampoco lo conserva. Sin nada en
curso, o cerrado, el modelo no recibe ni una palabra de esto.

Medido con Haiku 5.5 y datos inventados (2026-12-31, `apps/server/eval/chat.ts --doing=…`, una a tres repeticiones, así que
es orientativo), por el camino que mira antes de contestar:

| Situación | Mensajes como se pidió | Palabras (mediana) |
|---|---|---|
| Ninguna | 35 de 36 | 41 y 43 |
| «De vacaciones» | 35 de 36 | 37 y 48 |
| «Dando clase» | 14 de 14 | 25 |
| «En el coche» (otra conversación) | 10 de 12 | 28 |

Los dos fallos del coche fueron de la comprobación, que exigía la palabra «transporte»; se amplió después y no se repitió.
En el coche, «Qué tengo esta semana» aún salió como lista una de tres veces. La frase va al final, junto a la petición:
puesta antes de los datos, las respuestas del coche tenían 73 palabras de mediana.

**Lo que propone** (`situationHabits.ts`): en §5, «Cómo aprende».

**Lo que hay que saber**

- El paso mira lo que la ejecución ha leído **hasta ese momento**. Con dos ramas a la vez, si la de fuera va después, el paso
  ya se hizo.
- «Probar» una automatización que otra llama puede decir que sí donde la ejecución de verdad se niega: en la prueba no hay
  quien la llame.
- Un evento con el título y las horas escritos en el paso, de una automatización que empezó por un correo, cuenta como suyo: en
  el registro no queda nada del correo. El paso que empieza una situación sí lo nota, porque mira la ejecución.
- Un evento de una serie suya vuelve a salir si otro quita su día de los que se saltan, y cuenta como suyo. Y si de una serie de
  otro ya no queda ninguno de los que escribió, los que añadió el servidor cuentan como suyos.
- Con el servidor parado unos minutos, si en ese rato pasa la hora que él o una automatización le puso y además empieza una
  señal, puede no contarse ese final o contarse dos veces el principio. Cómo está ahora sí queda bien.
- Un dispositivo compartido que se borra de la cuenta deja de saberse compartido: lo que escribió cuenta desde entonces como suyo.
- «Hasta que algo la acabe» es eso: sin otro paso, una señal suya que diga que acaba, o él, sigue.

## 5. Intención: si interrumpe

**La pregunta.** Antes de sonar o vibrar, Boni pregunta a esta pieza: qué quiere hacer (llamar o avisar), por qué
automatización o función y hasta cuándo tiene sentido. La respuesta es una de cuatro:

| Respuesta | Qué pasa |
|---|---|
| Sí | Suena |
| Luego | Espera a que acabe la situación que lo frena. Si antes se pasa su plazo, queda un aviso sin sonido |
| De otra forma | Una llamada se queda en aviso; un aviso, en aviso sin sonido |
| No | No suena; queda en la lista de lo que no sonó |

Nada se pierde en silencio. Lo que no sonó queda en una lista, «Lo que no sonó», con su motivo («No te llamé a las 11:20:
estabas en clase, según tu calendario»). Hace falta porque hoy la mayoría de los avisos no se guarda. Lo que espera
aguanta un reinicio del servidor, caduca a las doce horas si quien avisa no dijo otro plazo, y al acabar la situación
llega junto, en un solo aviso: «4 avisos mientras estabas en clase».

**Quién manda**, de arriba abajo; gana la primera línea que diga algo:

1. **El móvil**: con «No molestar», en silencio o en otra llamada, no suena nada. Boni no se lo salta nunca.
2. **Lo que él ha dicho para ahora**: «No me interrumpas hasta las 18:00», o «Ahora sí».
3. **Lo que él fijó en esa automatización**: «Llamar también durante…», con las situaciones que elija.
4. **Lo que él fijó en la situación**: «Mientras dura», llamadas (luego, aviso o no) y avisos (sin sonido, luego o no).
   Entre varias en curso gana la que más calla. Una situación sin regla no dice nada: nunca abre lo que otra cierra.
5. **Lo general de las llamadas**: sus horas y «no durante un evento», como hoy. Los avisos no tienen nada de esto.

Los topes de cantidad (las llamadas al día que él eligió, diez avisos por hora) valen siempre, también con «Ahora sí».

**Lo que viene de fuera casi no puede callar.** Un evento que escribió otro (un calendario de fuera, una colección
compartida) puede parar una llamada, como hoy, y dejar un aviso sin sonido, pero nunca retenerlo. Un calendario que aún no
se ha podido leer solo cuenta para las llamadas. Y tres avisos no esperan nunca, solo pueden ir sin sonido: algo de Boni
ha dejado de funcionar, el banco pide renovar el permiso y el gasto llega a su límite.

**No decide ningún modelo.** Son reglas que él ve en una pantalla. Así la respuesta es siempre la misma, se explica en
una frase, no cuesta y no saca de casa dónde está.

**Cómo aprende.** Boni cuenta, por situación, cuántas llamadas atiende, aplaza o deja pasar: números, sin horas ni
sitios. De los avisos no cuenta nada, porque el móvil no dice si se han leído. Con cuatro seguidas en el mismo sentido
propone una regla en la Bandeja: «En el coche has aplazado las últimas cuatro llamadas. ¿Espero a que llegues?». «Sí»
cambia la línea 4, a la vista; «No» calla esa propuesta. Es la clase 5 de `preferencias.md` §4, y se para con «Aprender». Tres «No es así» de la misma situación proponen revisar sus señales.

Como está hecho (pieza 4, D-180; `situationHabits.ts`): cuenta la situación que empezó la última de las que hay en curso.
Atendida es que habló; aplazada, que dijo cuándo; sin coger, que nadie la tocó o dijo «Ahora no». La que no llegó a sonar no
cuenta, ni la de una pregunta que puede sonar también durante esa situación. Aplazadas, propone que esperen; sin coger, un
aviso. No propone lo que su regla ya dice o lo que diría menos, y la tarjeta se va si él pone la regla antes. Como los demás
aprendices, una propuesta al día entre todos. Contestada, vuelve a contar desde cero; un «No» es para siempre en esa
situación, y solo para esa propuesta: tras un «No» a la de las llamadas, la de los «No es así» aún puede salir. Sus «No es así» cuentan cuando lo decían sus señales, no si la empezó una automatización; cambiarle las señales los pone a cero. Las últimas veinte se ven en la situación, en Ajustes:
«Últimas llamadas: 3 cogidas, 4 aplazadas, 1 sin coger». No van en la copia diaria, y se borran con la situación, también con «Aprender»
apagado.

### Cómo está hecha (pieza 2, tarea 424)

Apagada, como todo lo demás, hasta la pieza 4. `apps/server/src/intention.ts` contesta si algo puede sonar y guarda lo que
no sonó; `noticeDoor.ts` es la única puerta de los avisos, los del móvil y los del ordenador; `calls.ts` pregunta por las
llamadas, y se queda con los topes. En la app: Ajustes › Avisos («Interrumpirme ahora» y «Lo que no sonó»), Ajustes ›
Situaciones («Mientras dura») y «Llamar también durante» en «Añadir opción» de un «Preguntar» con «Llamada».

Lo que el diseño dejaba abierto, y cómo se ha resuelto:

- **Una llamada que espera** suena cuando acaba lo que la frenaba. Si la empezó una situación, suena solo si esa sigue en
  curso, o si era la que la frenaba: «al subir al coche» con «En el coche: esperan a que acabe» suena al bajarse. A las doce
  horas deja su aviso, sin sonido. Se mira otra vez cuando el móvil dice que va a sonar. Si varias esperaban a lo mismo,
  suena una y las otras dejan su aviso: los topes valen siempre. Si preguntar falla, deja su aviso.
- **Lo que esperó y nadie recoge** (sin móvil ni ordenador) se intenta otra vez cada diez minutos, hasta su plazo. Si el
  servidor se para justo al decirlo, lo repite después; en el móvil sustituye al primero.
- **Otra situación que dice «no»** mientras algo espera no lo tira: sigue esperando a que acaben las dos. Si su plazo se
  pasa así, se queda solo en la lista.
- **Varios que esperaban** llegan en uno, que abre «Lo que no sonó». El nombre de la situación solo lo lleva en un
  dispositivo personal. Una pregunta que mientras tanto se contestó, o caducó, no se dice, y la lista lo cuenta.
- **Los tres que no esperan** incluyen el aviso de que algo ha vuelto a funcionar y el de una automatización que falló.
- **Su palabra para ahora** dura como mucho hasta la misma hora del día siguiente. «No me interrumpas» hace esperar; «Ahora
  sí» suelta lo que esperaba y se salta también las horas y los eventos de las llamadas.
- **«Llamar también durante»** la elige él y nadie más: un modelo o un asistente conectado ni la ven ni la cambian. No se salta «No me
  interrumpas», que va antes. No vale con una situación que en ese momento diga un calendario escrito por otros.
- **El aviso sin sonido** va, en el móvil, por un canal propio («Avisos sin sonido»), y en el ordenador sin sonido y con
  urgencia baja. Cada app dice al servidor que sabe enseñarlo; a la que no lo dice no se le manda.
- **Lo que se guarda**: las reglas de cada situación, con su id, y aparte, fuera de la copia diaria, su palabra para ahora
  y lo que no sonó: siete días y 200 como mucho; al pasar de ahí se olvida antes lo más viejo que ya no espera, y si
  todos esperan, el más viejo. Qué llamada espera tampoco va en la copia. Al
  borrar una situación se van su regla y su nombre de la lista.

**Lo que no pasa por aquí.** Un recordatorio suena a la hora que él puso, aunque no haya red. La respuesta a algo que
acaba de pedir en la pantalla tampoco es una interrupción.

## 6. Quién las usa

- **Automatizaciones.** Un disparador, «Cuando empieza o acaba una situación», con sus días, sus horas y si solo la
  primera vez del día; y una condición: «Solo si está en curso…».
- **Llamadas.** Las puede empezar una situación si todas sus señales son su mano, un aparato suyo, un sitio o unas horas.
  Una con señal de calendario no, porque en un calendario propio también escriben otros (alguien con quien se comparte, un
  asistente); y tampoco una que empieza una automatización. Se mira al publicar y otra vez al ir a sonar, porque la
  situación se puede cambiar después.
- **«Al salir de la universidad, si voy en el coche».** Es el disparador «Cuando acaba» de un sitio con la condición
  «Solo si está en curso, o lo ha estado en los últimos 30 minutos» del coche. Lo trae la pieza 3; la 1 llama al
  subir al coche, sea donde sea, con sus días y sus horas. Al salir de un sitio se conserva la excepción de `llamadas.md`
  §5: el evento que acaba en los 30 minutos siguientes no cuenta.
- **Chat.** Si él lo abre, Boni sabe qué situaciones hay en curso y contesta más corto o deja algo para luego.
- **«Hoy».** Una línea arriba con lo que hay en curso y «No es así», solo si tiene alguna.
- **Calendario.** Más adelante, un recordatorio «al llegar a casa» en vez de a una hora.

## 7. Datos, modelos y batería

| Dato | Dónde está | Cuánto dura | Quién lo ve |
|---|---|---|---|
| Qué aparato Bluetooth es | Solo en el móvil | Hasta quitar la señal | Nadie más; al servidor va un número de señal, sin el aparato |
| Los sitios: nombre y coordenadas | En el servidor, con la etiqueta sensible de hoy, y en el móvil los que vigila | Hasta borrarlos | Él. Ningún modelo, tampoco con las situaciones abiertas |
| Las situaciones y sus reglas | En su cuenta del servidor | Hasta borrarlas | Él |
| Qué hay en curso y desde cuándo | En el servidor, fuera de la copia diaria | Lo de ahora y cuándo acabó la última vez: cada cambio pisa el anterior | Él, desde un dispositivo personal |
| Que una automatización empezó por ella | En su ejecución | 30 días, y en las copias diarias hasta 14 más; después la ejecución queda sin el motivo | Él; a un asistente conectado se le dice «una situación», sin cuál |
| «Lo que no sonó», con su motivo | En el servidor | 7 días | Él, desde un dispositivo personal |
| Cuántas veces atendió o aplazó | En el servidor | Las últimas veinte, sin hora | Él, en la situación |

- **Todo nace apagado y vacío.** Sin una situación creada, el móvil no escucha nada ni pide ningún permiso.
- **No hay historial propio.** Sería un registro de sus movimientos. Quedan dos rastros con fecha, los de la tabla, y los
  dos caducan; el nombre que él ponga a una automatización se queda en la suya. Borrar una situación, o el tramo de «Dónde has estado» de donde salió, los quita también. Si algún día
  quiere un historial, será una serie más de `datos.md` §4.6, que se enciende aparte y se borra por tramos.
- **Modelos y asistentes conectados: nada**, hasta que él lo abra en Privacidad. Abierto, un modelo ve el nombre de lo que
  está en curso y desde cuándo, en un turno que él inicia; nunca la señal, el aparato ni el sitio.
- **Nadie más.** No salen en un dispositivo compartido, en un altavoz, en la entrada pública ni para un invitado.
- **Batería.** El Bluetooth avisa él solo: no hay nada encendido esperando. Para los sitios, con «Dónde has estado»
  encendido se usan los puntos que ya se toman; apagado, el móvil vigila solo los sitios que usa una situación.

## 8. Qué parte de Boni cambia

| Parte | Cambio | Qué se gana | Qué se tira | Tamaño |
|---|---|---|---|---|
| Disparadores | Uno genérico, en vez de los dos que `llamadas.md` preveía (sitio y Bluetooth), y su condición | Vale para cualquier situación, no solo para llamar | Nada: no se habían construido | Pequeño |
| Llamadas | Sus horas y «no durante un evento» pasan a la pieza de intención. Se quedan los topes, el sonido y las preguntas | Una regla sirve para llamadas y avisos | Unas cien líneas de `calls.ts` y parte de su pantalla | Medio |
| Avisos | Sus cuatro puertas pasan a ser una, que pregunta antes, también para el ordenador; y una lista de lo que no sonó | Dejan de sonar en clase sin tocar cada automatización, y se puede ver lo que Boni quiso decir | Nada | Grande: las usa todo Boni, y el aviso sin sonido pide una versión nueva de las apps |
| Sitios | Salen de «Dónde has estado» y son una lista de la cuenta, que la serie lee | Hay sitios sin guardar por dónde ha ido | La lista de dentro de la serie, con una migración | Medio, con migración |
| Lo que Boni recoge (D5) | Nada más | — | — | — |
| «Cuándo estás libre» | La señal lee el calendario como él, por la misma puerta. `busyNow` sigue aparte, solo para las llamadas: mira todos los calendarios que ocupan, no los que él eligió para una situación | Los mismos eventos en los dos | Nada | Pequeño |
| Chat | Una entrada más para el modelo (A-12), con su evaluación | Sabe si está ocupado | Nada | Pequeño |
| «Hoy» | Una línea | Ver y corregir | Nada | Pequeño |
| Recordatorios | Nada por ahora; al final, por situación | «Al llegar a casa» | Nada | Grande: los programa el móvil |

**Las reglas que cambian**, cada una en el PR de su pieza y con su prueba:

- **D-127** (pieza 1): a una llamada la puede empezar también una situación, con los límites del §6. (Pieza 2): «dentro de
  sus horas» y «nunca durante un evento» se los puede saltar él con «Ahora sí» o «Llamar también durante…»; nadie más.
- **D-99** (pieza 3, hecho): el nombre de un sitio se olvidaba al borrarse su última estancia, porque seguiría diciendo que
  estuvo allí. Con los sitios fuera de la serie, al borrar el tramo Boni pregunta cuáles de esos sitios olvida también.

- **D-179** (pieza 3, hecho): qué señales hay, quién las dice, cuáles pueden hacer sonar el móvil y quién ve los sitios.
- **D-180** (pieza 4, hecho): quién más puede decir que una situación empieza, qué sabe el chat y qué propone Boni.

**La elección de fondo** es quién sabe y quién decide:

- **Dos piezas de Boni y automatizaciones encima** (recomendada). Cada función pregunta en el mismo sitio, y se ve y se
  corrige en uno.
- **Todo con automatizaciones.** Menos código, pero cada una tendría que mirar si molesta, y «No es así» no tendría dónde
  estar.
- **Un modelo que lo deduzca.** Pide menos configuración, pero cuesta en cada cambio, manda fuera lo más privado y no se
  puede explicar por qué falló.

## 9. Cómo se construye: todo junto

El dueño eligió estrenarlo de una vez, y no por pasos: llamadas, avisos y sitios cambian en la misma versión, y la llamada
del coche espera a que esté todo. Por dentro son cuatro piezas, cada una con su PR, que entran en `main` **apagadas**.

**El interruptor.** Es uno, en el código del servidor, y no un ajuste. Apagado, la app no enseña Ajustes → Situaciones, ni
el disparador, ni «Lo que no sonó», y ninguna regla nueva se mira: una versión que salga a medias se comporta como la
anterior. Las pruebas lo encienden. Lo enciende para todos el último PR, cuando las cuatro piezas están en `main`.

| Pieza | Qué trae | Hecha cuando |
|---|---|---|
| 1. El coche | Ajustes → Situaciones con el Bluetooth y a mano, «No es así», el disparador y la llamada (`llamadas.md`, fase 2); el último contacto y el olvido a los 30 días (§4, §7) | Sube al coche, Boni le llama una vez, y «No es así» la acaba |
| 2. La intención | Una sola puerta para llamadas y avisos (§5): «Mientras dura», «No me interrumpas hasta…», el motivo, lo que espera, «Lo que no sonó» y el aviso sin sonido en el móvil y en el ordenador | Un aviso que llega durante una situación callada no suena, se ve después y dice por qué. Sin situaciones, todo suena como antes |
| 3. El contexto | Los sitios fuera de la serie, con su migración; las señales de sitio, de calendario y de horas; «todas» o «basta una»; la condición en las automatizaciones | Al salir de un sitio en coche le llama, y en autobús no |
| 4. Lo que se apoya en ellas | La línea de «Hoy», el chat si él lo abre, lo que Boni propone y el paso «Empezar una situación». Enciende el interruptor | Se corrige desde «Hoy», y una propuesta aceptada se ve como una regla |

La 2 y la 3 se construyen a la vez: solo comparten la lista de situaciones de la 1. La 4 va detrás de las dos y pide una
evaluación con un modelo real. **Fuera de este estreno** quedan los recordatorios por situación («al llegar a casa»): los
programa el móvil sin red, y es un cambio aparte.

Antes de encenderlo, una sesión que no lo haya construido intenta romper el conjunto, porque aquí se juntan quién puede
callar un aviso, quién puede hacer sonar el móvil y quién sabe dónde está.

## 10. Cuando falla

Vale para todas las piezas; cada una añade lo suyo antes de su primer PR.

- **Límites**: 30 situaciones, cinco señales en cada una y 60 caracteres de nombre; al llegar al tope, el botón lo dice.
  Una que empieza y acaba más de seis veces en una hora deja de iniciar nada hasta la hora siguiente, y se dice en ella.
- **Errores**: sin red, el móvil guarda la señal un día y la manda con el tiempo que hace; lo que llega más tarde del
  plazo de una automatización no la inicia, y queda dicho en «Ejecuciones». Si el móvil calla, a las doce horas es
  «No se sabe», que no cuenta como un final: no inicia nada. Sin permiso de Bluetooth o de ubicación, la señal dice qué
  falta y la situación no empieza. Si la pieza de intención falla, una llamada se queda en aviso y un aviso sale como
  siempre: nunca se pierde.
- **Conflicto**: dos señales desordenadas se ordenan por su momento, y la misma dos veces cuenta una. Lo corregido a mano
  en un dispositivo vale en todos. Justo antes de sonar se vuelve a preguntar si interrumpe; y si la llamada empezó
  porque una situación empezaba y ya ha acabado, queda el aviso. Una app anterior no conoce el aviso sin sonido: a ella,
  lo que iría sin sonido no se le manda y queda en la lista. Borrar una situación que usa una automatización lo avisa antes, y esa automatización se para y lo dice.
- **Vacío**: sin situaciones, la pantalla explica qué son y ofrece «Nueva situación»; no hay ejemplos ya creados. Sin
  ninguna, no sale nada en «Hoy» ni cambia ningún aviso.
- **Móvil**: el Bluetooth y los sitios solo se eligen en el móvil que los nota; en el ordenador se ve cuál es y se puede
  quitar. Al cambiar de móvil, la situación queda «No se sabe» y pide elegir otra vez. Al cerrar la sesión, el móvil deja
  de escuchar y borra lo que esperaba (A-61).

**De la intención (pieza 2):**

- **Límites**: su palabra para ahora, 25 horas; lo que no sonó, siete días y 200. La lista enseña diez y «Ver los N».
- **Errores**: si «No me interrumpas» o una regla no llega al servidor, se dice y queda como estaba. Sin red no se enseña
  la lista y se puede reintentar. Un motivo que la app no conoce no se inventa: se dice solo cómo quedó. En un
  dispositivo que no es solo suyo no se enseña nada de esto.
- **Conflicto**: lo dicho en un dispositivo se ve en los otros al volver a la app. Cambiar las llamadas de una situación no
  pisa lo que otro dispositivo cambió de sus avisos. Una situación borrada mientras se le ponía una regla: «Ya no existe».
  En «Llamar también durante», una borrada se ve como «Ya no existe» y se puede quitar.
- **Vacío**: «Nada en los últimos siete días».
- **Móvil**: el aviso sin sonido sale por su canal, que él puede cambiar en Android sin tocar el de los demás; una app
  anterior no lo recibe. La pantalla se lee entera a 360 px, y en el paso «Preguntar» se ve sin poder cambiarla.
- **Deshacer**: su palabra para ahora se quita con «Quitarlo», y una regla con «Como siempre». Lo que ya sonó, no.

**De lo que se apoya en ellas (pieza 4):**

- **Límites**: una propuesta al día; las últimas veinte llamadas de cada situación; en el paso, de una a 24 horas o sin fin.
- **Errores**: en «Hoy», si «No es así» no llega se dice y la línea se queda; si no se puede leer qué hay en curso, no sale
  nada, porque podría ser de antes. En la tarjeta, se dice y sigue ahí. En el paso, una situación que ya no existe o algo
  leído de fuera lo paran, y «Ejecuciones» dice por qué; «Si falla» decide como en cualquier paso.
- **Volver a la versión anterior** y otra vez a esta no repite «la primera vez del día» ni pierde qué empezó cada ejecución: se
  guarda con un nombre que la anterior no conoce (`situations-began`) y por tanto no borra.
- **Conflicto**: acabada desde otro dispositivo, la línea se va al volver a la app. Una propuesta contestada en otro, o que él
  ya puso a mano, dice «Esta sugerencia ya no hace falta» y se va. Un «No es así» mientras una automatización la empieza: vale lo suyo.
- **Vacío**: sin nada en curso no hay línea. Sin situaciones, el paso ofrece «Crear en Ajustes».
- **Móvil**: la línea está en Inicio, entera a 360 px con un nombre largo; la tarjeta, en su Bandeja.
- **Deshacer**: lo que se dijo por error en «Hoy» se vuelve a empezar en Ajustes → Situaciones. La regla de un «Sí» se quita
  ahí con «Como siempre». Deshacer una ejecución no vuelve atrás una situación, como no recoge un aviso. Un «No» a una propuesta no se deshace, pero la regla se puede poner a mano ahí
  mismo. El interruptor de Privacidad se vuelve a pulsar.

## 11. Lo que no se toma

- **Micrófono, mensajes, otras aplicaciones y sensores de movimiento**, como ya dice `llamadas.md` §4.
- **Adivinar qué va a querer hacer.** «Intención» es solo si quiere esto ahora. Lo que se repite («los martes, al salir,
  apuntas tareas») se propone como una automatización, una vez.
- **Situaciones de serie** («Trabajo», «Dormir»): supondrían una vida que Boni no conoce.
- **Encender los modos de Android desde Boni.** Son suyos; Boni los respeta.

## 12. Sin comprobar

- **En un teléfono**: que el aviso de Bluetooth llegue con Boni cerrada y el móvil dormido, cuánto tarda en notar un sitio
  sin los servicios de Google y qué gasta vigilarlo. La documentación de Android dice que el aviso de Bluetooth se entrega
  con la app cerrada, y cuenta de dos a seis minutos para los sitios, pero con sus servicios.
- **«No molestar» al conducir.** Muchos móviles lo encienden solos, y entonces Boni no llama: deja el aviso. Android no deja
  saberlo de antemano, así que solo se verá al probarlo.
- **Los números** (doce horas, seis veces, cuatro seguidas) son una primera elección, sin datos detrás.
- **De fuera**: las páginas de Android se leyeron enteras. Lo de Apple, Tasker, Home Assistant y los estudios sale de
  resúmenes de búsqueda, algunos de terceros.

Fuentes: [excepciones de los avisos del sistema](https://developer.android.com/develop/background-work/background-tasks/broadcasts/broadcast-exceptions),
[zonas geográficas](https://developer.android.com/develop/sensors-and-location/location/geofencing),
[reconocimiento de actividad](https://developer.android.com/develop/sensors-and-location/location/transitions) y
[modos](https://developer.android.com/reference/android/app/AutomaticZenRule) de Android;
[Home Assistant, sensor bayesiano](https://www.home-assistant.io/integrations/bayesian/);
[Concentración de Apple](https://www.macrumors.com/guide/apple-focus-mode-tips);
[Tasker, conexión y desconexión](https://groups.google.com/g/tasker/c/PjGvXt9qjes);
[estudio de sistemas que gestionan la atención](https://ar5iv.labs.arxiv.org/html/1806.06771).
