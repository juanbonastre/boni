# Vistas propias: las que el dueño construye hablando con Boni

Tarea 418, elegido el 2026-12-31: Boni pinta siempre con sus piezas, y el JavaScript solo calcula. Extiende el Lienzo
(`extensiones.md` §6), el motor de vistas (`nucleo.md` §8) y la interfaz generada (`nucleo.md` §7.14). La regla es D-170.

| Fase | Qué trae | Estado |
|---|---|---|
| 1 | El chat cambia, mueve y quita los bloques de una página, y pone botones (`sistema.md` §4.6, punto 8) | Hecha |
| 2 | Vistas propias: piezas y huecos, verla con los datos de verdad antes de guardarla, en una colección y en una página | Hecha, §2 |
| 3 | «Tus vistas»: dónde se usa cada una, volver a una versión, cambiarla en todas partes o «Solo aquí»; también por el MCP | Por diseñar |
| 4 | Botones y cálculos en JavaScript dentro de una vista | Por diseñar |
| 5 | Widgets y paquetes | Por diseñar |

## 1. Qué es una vista propia

Un dibujo de una fila que vale para cualquier colección. Dice qué piezas lleva y en qué orden, y nombra **huecos**
(«Portada», «Nota», «Leído»), nunca columnas. Cada sitio donde se usa dice qué columna llena cada hueco. Así la misma
vista enseña libros en una colección y juegos en otra, y nada de ella supone una colección concreta (D-14).

- **Dónde vive:** es un registro del tipo de sistema `view`, en el almacén del dueño, como una página: con su registro de
  operaciones, sus versiones, su Deshacer y su sitio en la copia (D-02).
- **Dónde se usa:** es una disposición más de una vista de colección (`DatabaseView`): `layout: "own"` y
  `own: { view, slots: { <hueco>: <columna> } }`. El filtro, el orden, las pestañas de una colección y la tabla de una página
  siguen siendo los de siempre: no hay otro motor.
- **Qué no puede hacer:** no lleva código, ni HTML, ni estilos, ni direcciones. Una pieza que no está en la lista no se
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
| `row` | Varias piezas, una al lado de otra | — |

Una vista lleva un `title` y solo uno: es lo que abre la fila.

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
  quita como cualquier otra. Borrarla desde su lista llega con la fase 3.
- **La copia:** las vistas van en la copia de la cuenta y vuelven con el mismo id, así que las páginas que las usan las
  encuentran. Las pestañas de una colección, estas o las de siempre, no van en ella todavía.
