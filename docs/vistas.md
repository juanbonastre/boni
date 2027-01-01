# Vistas propias: las que el dueño construye hablando con Boni

Tarea 418, elegido el 2026-12-31: Boni pinta siempre con sus piezas, y el JavaScript solo calcula. Extiende el Lienzo
(`extensiones.md` §6), el motor de vistas (`nucleo.md` §8) y la interfaz generada (`nucleo.md` §7.14). La regla es D-170.

| Fase | Qué trae | Estado |
|---|---|---|
| 1 | El chat cambia, mueve y quita los bloques de una página, y pone botones (`sistema.md` §4.6, punto 8) | Hecha |
| 2 | Vistas propias: piezas y huecos, verla con los datos de verdad antes de guardarla, en una colección y en una página | Hecha, §2 |
| 3 | «Tus vistas»: dónde se usa cada una, volver a una versión, cambiarla en todas partes o «Solo aquí»; también por el MCP | Hecha, §3 |
| 4 | Cálculos en JavaScript y botones que cambian su fila | Hecha, §4 |
| 4b | Botones que arrancan una automatización con su fila | Hecha, §5 |
| 5a | Una vista propia en un widget del ordenador | Hecha, §6 |
| 5b | Vistas propias en un paquete | Hecha, §7 |
| 6 | Una vista propia en el widget del teléfono | Hecha, §8 |

## 1. Qué es una vista propia

Un dibujo de una fila que vale para cualquier colección. Dice qué piezas lleva y en qué orden, y nombra **huecos**
(«Portada», «Nota», «Leído»), nunca columnas. Cada sitio donde se usa dice qué columna llena cada hueco. Así la misma
vista enseña libros en una colección y juegos en otra, y nada de ella supone una colección concreta (D-14).

- **Dónde vive:** es un registro del tipo de sistema `view`, en el almacén del dueño, como una página: con su registro de
  operaciones, sus versiones, su Deshacer y su sitio en la copia (D-02).
- **Dónde se usa:** es una disposición más de una vista de colección (`DatabaseView`): `layout: "own"` y
  `own: { view, slots: { <hueco>: <columna> } }`. El filtro, el orden, las pestañas de una colección y la tabla de una página
  siguen siendo los de siempre: no hay otro motor.
- **Qué no puede hacer:** no lleva HTML, ni estilos, ni direcciones, y su único código son los cálculos de §4, que nunca pintan. Una pieza que no está en la lista no se
  guarda; Boni dice que no la tiene.

## 2. Fase 2: hacerla, verla y guardarla

### 2.1 Las piezas

La lista cerrada está en `packages/views/src/ownView.ts`, con lo que comprueba cada una.

| Pieza | Qué enseña | Qué columnas valen |
|---|---|---|
| `title` | El título de la fila, que la abre | La del título, sin hueco |
| `image` | Una imagen de la fila, baja, media o alta | Archivo, o relación con una colección de archivos: su primer archivo |
| `value` | Un valor como en cualquier otra vista, con su nombre delante o sin él | Cualquiera |
| `stars` | Un número en estrellas, de 3 a 10 | Número |
| `bar` | Un número como parte de otro: uno fijo o el de otro hueco | Número, importe o duración |
| `note` | Unas palabras fijas | — |
| `line` | Una raya | — |
| `button` | Un botón que cambia valores de su fila (§4), o que arranca una automatización con ella (§5) | Las que se escriben a mano, menos las imágenes y las relaciones; o una automatización |
| `row` | Varias piezas, una al lado de otra | — |

Una vista lleva un `title` y solo uno: es lo que abre la fila. Lo que un modelo escribe y solo puede querer decir una cosa se
arregla al leerlo: sin título, se pone detrás de la foto; un cálculo dicho también como hueco es el cálculo; una columna
que su código lee por su nombre, sin hueco, lo tiene; y un hueco o un cálculo que nada usa no está.

La vista es de fichas (`cards`, pequeñas, medianas o grandes) o de filas a lo ancho (`rows`, con las
imágenes a la izquierda, salvo las que van dentro de un `row`, y lo demás al lado). Un valor se cambia en su
sitio como en la galería; las estrellas y la barra solo enseñan.

### 2.2 Cómo se hace

1. El dueño la pide en el chat. El modelo escribe el dibujo con `screen.draft_view`: sus piezas, sus huecos, la colección y qué
   columna llena cada hueco. Es una acción de pantalla (P22): **no guarda nada**, solo vale en un turno del dueño, y lo que
   eligió un correo o una web se para.
2. El servidor comprueba el dibujo y que cada columna valga para su hueco. Lo que no encaja se dice y no se enseña.
3. La conversación la enseña con las primeras filas de verdad de esa colección, y dice «Aún no se ha guardado». Las filas las
   pide la app con la sesión del dueño: al modelo no le llegan.
4. «Guardar vista» la guarda **con la mano del dueño**: nace el registro y una pestaña en la colección. Para cambiarla antes,
   se le dice a Boni; la columna de cada hueco se cambia en la misma tarjeta.
5. Al pedir otra, el modelo ya sabe las que hay: van en lo que se le cuenta del turno (`viewsTold`: hasta 40, con el
   dibujo entero de las que se nombran, o de todas si son tres o menos), y `views.list` las trae enteras. Si una vale, la
   enseña en la otra colección con sus huecos ya puestos, y se guarda solo la pestaña (`POST /api/views/:id/tab`). Si se pide
   cambiar una guardada, se elige «Guardar cambios», que la cambia allí donde se usa y dice en cuántos sitios, o «Guardar como
   otra». Un hueco nuevo queda vacío en los demás sitios hasta que se elige su columna en «Huecos».

Sin el chat también se usa: el selector de diseño de cualquier vista lista las propias bajo las de siempre. Al elegir una, los
huecos se llenan solos con la columna que se llama igual y vale, y si no, con la única que vale; «Huecos», en los ajustes
de la vista, los cambia. En el móvil una colección es siempre una lista, así que ahí es un botón junto al filtro, «Tus
vistas»: la que se elige se abre en su pestaña, al lado de la lista, y el mismo botón enseña sus huecos.

### 2.3 Cuando falla

- **Límites:** los pone `ownView.ts`, en el campo y en el servidor: 12 huecos, 30 piezas, filas de hasta 4 piezas y ninguna
  fila dentro de otra, 40 letras un hueco y 80 una nota; 60 el nombre (a uno repetido que no deja sitio al número se le quita el final). 100 vistas por cuenta. Pasarse se rechaza, no se recorta.
  La vista previa trae 4 filas.
- **Errores:** si guardar falla, el dibujo se queda en la conversación, se dice por qué y el botón sigue ahí. Un dibujo de una
  Boni más nueva, o estropeado, no se pinta ni se pisa: se enseña la galería y se dice.
- **Conflicto:** la pestaña nueva va al lado de las que hay, y de la tabla que la colección enseña cuando no tiene ninguna guardada. Dos vistas nuevas con el mismo nombre se distinguen con un número detrás. «Guardar cambios» lleva la versión que se vio. Si otro dispositivo la cambió, no se guarda, y se dice. Las
  pestañas de una colección se juntan como siempre (`mergeViews`).
- **Vacío:** una colección sin filas enseña la línea de siempre; en la conversación, que aún no tiene filas que enseñar. Un hueco sin columna, o una fila sin ese valor, no deja sitio
  vacío: la pieza no sale; una imagen que falta deja su fondo, para que las fichas no bailen. Si se borra la columna,
  igual. Si la vista ya no está, o no se ha podido leer, se enseña la galería (en el móvil, la lista) con una
  línea que lo dice.
- **Móvil:** las fichas van a una o dos por línea según su tamaño, y las filas a lo ancho. Se guarda y se elige igual. Una app
  de antes de esta fase no conoce la disposición: no enseña esa pestaña ni la página que la lleva.
- **Lo cerrado a los modelos:** una vista dice, por su nombre y sus huecos, cómo es la colección para la que se hizo. Si esa
  colección se cierra a los modelos, para ellos la vista no está, ni en el chat ni por el MCP. Un valor cerrado no puede ser su
  nombre, y un hueco que el modelo no puede juzgar se queda como estaba. Solo la mano del dueño quita una vista.
- **Deshacer:** guardar una vista sale en «Auditoría», donde se deshace; su pestaña se queda, enseña la galería y lo dice, y se
  quita como cualquier otra.
- **La copia:** las vistas van en la copia de la cuenta y vuelven con el mismo id, así que las páginas que las usan las
  encuentran. Las pestañas de una colección, estas o las de siempre, no van en ella todavía.

## 3. Fase 3: «Tus vistas»

### 3.1 Qué se ve

- **«Tus vistas» es una ventana, no otra sección.** Se abre con «Ver todas» al pie de sus vistas en el selector de diseño (en el
  móvil, en el botón junto al filtro), con «Ver «…»» en «Huecos», desde «Buscar» y pidiéndosela a Boni. Lista a la izquierda, la
  elegida a la derecha; en el móvil, primero la lista y después la vista, a pantalla entera.
- **La lista:** cada vista con su nombre y «Se usa en 3 sitios» o «No se usa».
- **La elegida:** dibujada con las primeras filas de verdad del primer sitio que la usa o, si no hay ninguno, de la colección para la
  que se hizo. Debajo, **dónde se usa** (cada sitio se abre), sus **versiones** (la fecha y lo que cambió, con «Volver a esta»), y
  cambiarle el nombre o llevarla a la Papelera.
- **«Solo aquí»:** separa un sitio de los demás. Nace otra vista igual con otro nombre, y ese sitio pasa a usarla; los otros no
  cambian. Está en «Huecos», y en la tarjeta de un cambio cuando la vista se usa en más de un sitio y la colección tiene ya su
  pestaña: «Cambiar en los 3» o «Solo en Libros».

### 3.2 Cómo se hace

- **Versiones:** no se guarda nada nuevo. Salen del registro de operaciones de la vista, que ya tiene cada dibujo anterior. «Volver a
  esta» escribe ese dibujo como un cambio de ahora, con la versión que se vio: también se deshace y también se rechaza si otro
  dispositivo la cambió. Se pueden mirar antes de volver.
- **Los huecos de cada sitio no se pierden:** si un cambio quita un hueco, el sitio guarda qué columna lo llenaba (hasta 12 en total). Al volver a la
  versión que lo tenía, se llena solo.
- **Papelera:** como una página. Vuelve con el mismo id, así que los sitios que la usaban la enseñan otra vez.
- **Rutas:** `GET /api/views/:id` (la vista, sus sitios, sus versiones), `DELETE /api/views/:id`, `POST /api/views/:id/restore`, y
  «Solo aquí» en `POST /api/views`: con `instead`, desde la conversación, la pestaña que usaba esa vista pasa a la nueva en la
  misma escritura; desde «Huecos» se guarda solo la vista, y el sitio la toma como cualquier otro cambio suyo.
- **Boni las tiene en cuenta** desde la fase 2: van en cada turno. Un asistente conectado las lee con `views_list` y puede usar una
  que ya existe en una pestaña o en una página, que se deshace. No crea, cambia ni borra ninguna: una vista nueva se ve antes de
  guardarla, y eso pasa en la conversación con Boni.

### 3.3 Cuando falla

- **Límites:** se enseñan las 50 últimas versiones y los primeros 100 sitios, y se dice cuántos quedan. Una vista en la Papelera no
  cuenta para las 100.
- **Errores:** si la lista no llega, se dice y se reintenta ahí. Si falla borrar, volver o separar, no cambia nada y se dice por qué.
- **Conflicto:** «Volver a esta», el nombre y borrar llevan la versión que se vio. Si otro dispositivo la cambió, se dice y se
  enseña la de ahora. Borrada en otro sitio mientras se mira, la ventana lo dice y vuelve a la lista.
- **Vacío:** sin vistas, la ventana cuenta en una línea cómo pedir la primera. Una que no se usa se dibuja con la colección para la que
  se hizo; si ya no está, solo se dicen sus huecos por su nombre.
- **Móvil:** el botón de atrás va de la vista a la lista, y de la lista a donde se estaba.
- **Borrar una que se usa:** la pregunta dice en cuántos sitios, que están escritos encima. Allí se enseña la galería y la línea que
  lo dice, y el aviso trae «Deshacer».
- **Una copia es tan cerrada como la vista de la que sale:** lleva su nombre y sus huecos, así que guarda también para qué colección
  se hizo aquella. Lo mismo una que se cambia sobre otra colección.
- **Lo cerrado:** `views_list` y lo que se cuenta del turno callan la vista hecha para una colección cerrada a los modelos o, para un
  asistente, de menos de «lee». Dónde se usa cada una solo lo ve el dueño, en su app.

## 4. Fase 4: cálculos y botones

### 4.1 Qué se ve

- **Un cálculo** es un valor que ninguna columna tiene: los días que quedan, las tardes que faltan, qué parte es de otra. Sale donde
  saldría una columna: como valor, en estrellas o en una barra. Se pide hablando («que ponga cuántos días faltan»).
- **Su código se ve** antes de guardar, plegado en «Cálculos» bajo el dibujo de la conversación, y después en «Tus vistas».
- **Un botón** cambia hasta cuatro valores de su fila: uno fijo («Terminado»), hoy, o lo que da un cálculo («+10 páginas»). Avisa con
  «Deshacer», que los devuelve todos. Está atenuado cuando no tiene nada que cambiar, y en la conversación, donde solo se mira.

### 4.2 Cómo se hace

- **El dibujo** lleva `calcs: [{ id, name, code }]`, y una pieza nombra el `id` donde nombraría un hueco. `code` es una expresión de
  JavaScript sobre una fila: `$json.<hueco>`, `$json.title`, `$now`, `$today` y `$date(…)`, los de las automatizaciones. Recibe
  valores sencillos: el número de un importe, el nombre de una opción, el título de lo que enlaza, `null` si está vacío.
- **Se calcula solo en la caja** (`apps/sandbox`, AU-160), sin red, archivos ni nada de Boni. La app manda los valores de las
  filas que enseña (`POST /api/views/calc`), de 200 en 200, y el servidor no lee ningún dato. Lo que vuelve es un número, un texto
  de hasta 200 letras o sí o no, y la app lo escribe como texto: un cálculo no puede pintar, ni guardar, ni leer otra fila.
- **Se vuelve a calcular** cuando cambia lo que lee, o el día. Lo que no ha cambiado no se pide otra vez.
- **El código se comprueba al enseñarlo y al guardarlo** (`calcErrors`): que sea una expresión, que cada nombre sea un hueco de la
  vista, y que no lea nada más. Lo que está mal se le dice al modelo, que lo corrige.
- **Un botón es la mano del dueño:** cambia cada valor por el camino de su celda, con sus reglas, su versión y su cola sin conexión. Una
  opción se busca por su nombre en la colección donde está.

### 4.3 Cuando falla

- **Límites:** 6 cálculos de 1.000 letras, 4 valores por botón, 30 letras su nombre. Uno que no acaba se para a los 5 segundos,
  con todas las filas que iban con él (hasta 200), y no se repite en un minuto: la línea del pie dice que tarda demasiado, con «Reintentar». Van de
  uno en uno por cuenta, para no quitarle la caja a las automatizaciones; con 30 esperando, el siguiente se rechaza y se ofrece
  «Reintentar».
- **Errores:** si un cálculo falla en alguna fila, ahí no sale y una línea al pie dice cuál y por qué; los demás siguen. Si no hay
  conexión, o el servidor no tiene la caja, la línea lo dice con «Reintentar» y el resto de la vista se enseña igual.
- **Vacío:** una fila sin alguno de los valores que lee no tiene ese cálculo, y no es un fallo, salvo que el código diga qué hacer
  entonces (`$json.leido ?? 0`). Dividir por cero, tampoco. Mientras llega,
  su sitio dice «…», también el de las estrellas y el de la barra.
- **Varios valores:** van en una sola escritura: si el servidor rechaza uno, no cambia ninguno, se dice por qué y no se dice «hecho».
  «Deshacer» los devuelve todos, y también el fin que se movió con su comienzo.
- **Cambio de día:** a medianoche se calcula otra vez, porque el código puede leer `$today`.
- **Conflicto:** un botón parte del valor que se ve. Si cambió en otro sitio, pasa como al cambiar la celda: no se pisa, y se dice. Si
  eran varios, los demás sí cambian, y Ctrl+Z los devuelve.
- **Un botón que ahí no puede:** si a su hueco le falta la columna, la columna no se cambia a mano, la colección no tiene esa opción, o
  el valor no es de esa columna (un texto en un número, una relación, un archivo), el botón no sale en esa fila.
- **Una serie:** en un día de un evento repetido pregunta, como la celda, si es para ese día o para todos.
- **Móvil:** igual que en el ordenador: los botones se pulsan con el dedo, y sin conexión lo que cambian espera como cualquier celda.
  Los cálculos no se guardan en el aparato: sin conexión no salen.
- **Una Boni de antes** no lee una vista con cálculos o botones: enseña la galería y lo dice (§2.3).
- **Lo cerrado:** a un modelo no le llega ningún valor calculado. El código va con el dibujo, y se cierra con él.

## 5. Fase 4b: botones que arrancan una automatización

### 5.1 Qué se ve

- **Un botón que hace algo más que cambiar su fila:** «Preparar la visita», «Pedir más». Al pulsarlo arranca una automatización con esa
  fila, como «Ejecutar automatización…» en su menú (AU-138), y el mismo aviso dice qué hizo, con «Ver».
- **Cuál arranca lo elige siempre el dueño,** en «Huecos»: la lista trae las que piden una fila de esa colección y nada más, y se
  dejan iniciar desde páginas. Boni dibuja el botón y le dice que la elija; en la tarjeta, «Huecos» sale abierto, también si ya la tenía.
- **La vista sigue valiendo en otras partes:** el botón es un hueco («Preparar»), y cada sitio elige la suya.

### 5.2 Cómo se hace

- Un hueco puede ser de clase `automation`, y la pieza dice `{ type: "button", label, run: <hueco> }`. El sitio guarda en ese hueco la
  automatización, donde guardaría una columna. Un botón cambia valores o arranca una automatización, no las dos cosas.
- **No hay otra manera de arrancar:** es la de AU-138, con su permiso, su espera a que se guarde lo escrito, su palabra `once` y sus
  «Ejecuciones». El botón no le presta nada.
- **Un modelo no la elige:** si da una para ese hueco, se le rechaza. Ningún hueco de estos se llena solo, tampoco por el nombre. Un
  cambio de la vista pedido en el chat deja la que el sitio tenía.
- **De dónde se inicia:** un botón en la tabla de una página sale en «La inician desde tus páginas» y en el Mapa, por su nombre
  (`pageUsesOf`). El de la pestaña de una colección no sale todavía, como tampoco el menú de una fila.

### 5.3 Cuando falla

- **Límites:** una automatización que pide algo más que la fila no se puede elegir: para esas está el menú de la fila, que lo pregunta.
- **Errores:** apagada, sin publicar, eliminada, cerrada a páginas o sin conexión: no arranca, y el aviso dice cuál. Si ya no pide una
  fila de esa colección, dice que se elija otra en «Huecos».
- **Conflicto:** mientras corre, sus botones están atenuados en todas las filas: va una cada vez, y «Ya está en ejecución» si la
  empezó otro dispositivo. Una fila borrada mientras tanto: «La fila ya no existe».
- **Vacío:** sin elegir ninguna, el botón no sale; en la conversación sale atenuado, para que se vea el dibujo. Si no hay ninguna que
  valga, «Huecos» lo dice.
- **Móvil:** igual, con el dedo. Las automatizaciones no se crean ahí (AU-74).
- **En una colección con otras dentro,** el botón arranca con una fila solo si la automatización pide una fila de la colección de esa fila.
- **Una Boni de antes** no lee una vista con uno de estos botones: enseña la galería y lo dice (§2.3).

## 6. Fase 5a: una vista propia en un widget del ordenador

### 6.1 Qué se ve

El widget «Vista guardada» de una pestaña con una vista propia enseña sus fichas, con sus piezas, en vez de una línea por
fila. Se añade donde los demás (Ajustes → Escritorio → «Añadir widget» → «Vista guardada»). Es para mirar: un clic en
cualquier parte de una ficha abre su fila en Boni. Los botones de la vista no salen, porque un widget se pulsa sin querer;
están al abrirla.

### 6.2 Cómo se hace

- `viewFirst.ts` (servidor) elige las filas y su orden, como con las demás vistas. Con una vista propia añade su dibujo
  (`own`) y, de cada fila, el título y las columnas que llenan sus huecos. La línea de siempre va también, para una app de
  antes. El widget no pregunta nada más de la colección. La imagen de un archivo relacionado va aparte, ya como ese archivo. La marca de la respuesta cambia con el dibujo.
- `ViewCard.tsx` pinta con `OwnCards`, el mismo de las colecciones, sin botones ni lo que solo ellos calculan
  (`withoutButtons`). Los cálculos y las imágenes se piden como en la app.

### 6.3 Cuando falla

- **Límites:** 30 filas, y luego «Se muestran 30 de 42». En un widget estrecho va una ficha por línea.
- **Errores:** sin servidor se queda lo último, también al reiniciar, y dice de cuándo es. Sin la caja de los cálculos, su
  sitio enseña «…», se dice una vez y el resto se ve.
- **Conflicto:** no lo hay: solo lee.
- **Permisos:** como los demás: en un dispositivo compartido no enseña nada ni guarda nada, y al salir de la cuenta se
  borra lo que guardaba.
- **Vacío:** sin filas dice «No hay nada en esta vista.» Una pieza sin valor no sale.
- **Borrado:** con la vista propia en la papelera, el widget enseña las líneas de siempre, y las fichas vuelven con ella.
- **Versiones:** una app de antes, o un dibujo que esta no sabe leer, enseña las líneas de siempre.
- **Móvil:** el del teléfono es «Una lista de Boni» (§8).

## 7. Fase 5b: una vista propia en un paquete

### 7.1 Qué se ve

Al crear un paquete (`docs/automatizaciones.md` AU-145) se pueden elegir también vistas propias, y las que usa una página elegida
van solas. Antes de instalar uno se ve cada vista dibujada con una fila inventada, donde cada valor es el nombre de su hueco; el
código de sus cálculos, y lo que cambia o inicia cada botón. Después sale en «Tus vistas» con «De: nombre del paquete».

### 7.2 Cómo se hace

- **El archivo** gana `views`: identificador, nombre y dibujo. Un dibujo nombra huecos, no colecciones, así que una vista puede ir
  sola. Con vistas se escribe con el formato 2, para que un Boni de antes diga que es de uno más nuevo. Sin ellas sigue siendo el 1.
- **Al leerlo** pasa por las mismas comprobaciones que lo que dibuja un modelo (`ownViewErrors`, `calcErrors`), y ningún texto suyo
  puede esconder controles ni darse la vuelta. Mirarlo no hace ningún cálculo.
- **Una página del paquete** solo puede unir un hueco a una columna que el archivo dice; si no, se rechaza. Si un botón de la vista
  cambia filas, se dice en la página, como con sus demás botones.
- **De lo que va escrito en el dibujo** se quita el identificador de una fila o de una automatización, y se dice.
- **Qué automatización inicia un botón** no va en el archivo, y si va se quita: la elige el dueño (D-170, AU-116). Al crearlo se dice.
- **Sus textos son de fuera.** Ningún modelo ni asistente sabe de una vista de un paquete, ni de una copia de ella, ni del nombre de la
  pestaña que la usa, aunque luego cambie de diseño: por ese nombre, para ellos no hay ninguna. El dueño la elige a mano. Lo recuerda `f_for` (`VIEW_FROM_OUTSIDE`), que una copia hereda.
- **Instalar y quitar** siguen siendo todo o nada, con «Deshacer», y piden un dispositivo personal.

### 7.3 Cuando falla

- **Límites:** 20 vistas por paquete. Si con ellas se pasa de las 100 de la cuenta, no se instala nada y se dice. Tampoco vuelven con
  «Deshacer» si ya no caben.
- **Errores:** una vista que no se sabe leer hace que el archivo cuente como dañado y dice cuál es.
- **Conflicto:** una vista con el mismo dibujo que una del dueño es la suya. Con el mismo nombre y otro dibujo llega con otro nombre. Si
  algo cambia mientras lo mira, no se instala y se vuelve a enseñar.
- **Permisos:** no puede traer un botón que inicie algo del dueño, ni leer más que la fila donde se ponga.
- **Vacío:** un paquete puede ser solo una vista.
- **Borrado:** «Quitar» lleva a la Papelera las vistas que no usa ninguna pestaña ni página de las que quedan, ni otro paquete que
  traiga la misma. Las demás se quedan, y se dice. Al crear un paquete, una página cuya vista ya no está deja fuera ese bloque, y también se dice.
- **Versiones:** con un servidor de antes no se ofrecen vistas al crear.
- **Móvil:** se ven y se usan las instaladas. Crear, instalar y quitar siguen solo en el ordenador (AU-74).

## 8. Fase 6: una vista propia en el widget del teléfono

### 8.1 Qué se ve

El widget «Una lista de Boni» de una pestaña con una vista propia enseña sus fichas en vez de líneas. Se pone y se cambia
como antes, y uno ya puesto pasa a fichas solo. La cabecera sigue igual: el nombre, la hora y actualizar. Debajo van las
fichas que caben enteras, una al lado de otra si hay sitio, y «7 más». Tocar una ficha abre su fila; los botones de la
vista no salen (§6.1).

### 8.2 Cómo se hace

Android no deja poner en un widget las piezas de una app, ni que se desplace una página. Se sigue el camino de las
gráficas: la página de la app pinta fuera de la pantalla y el widget enseña la imagen. Rehacer las piezas con las de
Android se descartó: serían dos dibujos que mantener iguales.

- **La lista** la pide el teléfono como siempre (`ListWorker.kt`) y la guarda. La página (`OwnShot.tsx`, abierta con
  `?picture=@view:<colección>:<vista>`) lee ese archivo; ni pide la lista ni la escribe. Pide solo las imágenes y los
  cálculos, con el mismo `OwnCards` de la app, y espera 20 s como mucho.
- **El corte:** cuando no falta nada, la página dice dónde está cada ficha, y el teléfono corta la imagen en una por ficha
  (`ListCards.kt`). Cada una es un botón con el texto de su línea para un lector de pantalla. Se pinta una vez, con el
  ancho del teléfono de pie; tumbado se colocan las mismas fichas, más en cada fila.
- **Cuándo se pinta:** si cambian la lista, el día, el tema, el idioma, el tamaño de la letra o el del widget. Con la
  mismas filas no se vuelve a pintar, para no gastar batería, aunque cambie otra cosa de la colección. Al tocar la hora,
  sí: la portada de otra fila puede haber cambiado. Si el teléfono cambia solo de claro a oscuro, en la ronda siguiente.
- **Mientras se pinta** quedan las fichas de antes con su hora, no con la de la lista nueva. Si no hay, o eran de otro
  tema, idioma o letra, las líneas.

### 8.3 Cuando falla

- **Límites:** las fichas enteras que caben, de las 30 primeras filas. Una primera ficha más alta que el widget se corta
  por abajo. El sitio de «7 más» se reserva siempre. Si no cabe ninguna (muy bajo, o tumbado), las líneas.
- **Errores:** si no se puede pintar (Android actualiza su navegador, falta memoria, pasa un minuto), quedan las líneas y
  se vuelve a intentar en la ronda siguiente, cada 30 minutos. Si falta una imagen o un cálculo se enseña el resto y
  también se vuelve a intentar, nunca antes de 25 minutos si el servidor contestaba; una imagen incompleta no sustituye a una completa de la misma lista. Sin conexión queda lo
  último con «Sin conexión» y su hora.
- **Conflicto:** no lo hay: solo lee. Un dibujo que llega tarde, de otra lista, otra vista u otra cuenta, no se pone.
- **Permisos:** las imágenes se guardan en la carpeta privada de la app, fuera de las copias de Android. Al salir de la
  cuenta, aunque se cierre desde otro sitio, se borran con la lista (A-61).
- **Vacío:** sin filas, «No hay nada en esta vista.», como antes.
- **Borrado:** con la vista propia en la papelera vuelven las líneas y se borran las imágenes; con la pestaña borrada, o
  cerrada a este teléfono, lo dice el widget y también se borran.
- **Versiones:** con un servidor de antes, o un dibujo que esta app no sabe leer, las líneas de siempre.
- **Móvil:** es esto. Se abre también tras reiniciar el teléfono o actualizar la app, con las imágenes guardadas.
