# Los bancos en Boni: los movimientos llegan solos

Diseño y estado (tarea 371, 2026-12-30; la decisión, D-123 en `docs/principios.md`). Boni lee las cuentas del banco de
su dueño dos veces al día, solo para leer, y lleva cada movimiento a la colección en la que guarda su dinero una sola vez, lo
haya traído antes quien lo haya traído. Cuál es lo dicen sus papeles, no su nombre (D-169, `docs/clases.md` §6, paso 3c);
aquí se la llama Movimientos. Amplía la conciliación con extractos (`apps/server/src/money/`), que sigue valiendo.

## 0. Índice

1. Qué se decidió · 2. Las piezas · 3. El modelo neutro · 4. Enable Banking · 5. «Banco» y cómo no se repite nada ·
6. El servidor · 7. Lo que ve el dueño · 8. Darse de alta · 9. Cuando falla · 10. Sin comprobar y fuera

## 1. Qué se decidió

- **Un intermediario regulado, Enable Banking.** Entrar en los bancos por cuenta propia pide una licencia; él la tiene y
  es gratis para las cuentas de uno mismo. Los movimientos pasan por sus servidores.
- **Solo lectura.** Boni no puede mover dinero: el cliente rechaza cualquier petición que no esté en su lista, y en la
  lista no hay pagos.
- **Vale para cualquier banco** de los que él tiene, no para unos concretos.
- **Los extractos siguen**, para un banco sin conexión o si el servicio deja de ser gratis.
- **Traer y apuntar son dos cosas.** Lo que da el banco se guarda siempre, tal cual, en «Banco». Entra en Movimientos
  cuando el dueño lo dice, o solo si él lo enciende.

## 2. Las piezas

| Pieza | Qué hace |
|---|---|
| `packages/banks` (`@boni/banks`) | El modelo neutro, el cliente de Enable Banking y la traducción de cada movimiento. Sin red propia |
| `packages/net` (`requestJson`) | Una petición JSON a una dirección pública por https, con límite de tamaño y de tiempo, sin seguir redirecciones |
| `apps/server/src/banks.ts` | Las claves, los permisos, la vuelta del banco, el horario, los avisos |
| `apps/server/src/money/bankLines.ts` | «Banco» y el camino a Movimientos |
| `apps/server/src/money/reconcile.ts` | Las reglas de unir, las mismas que para los extractos |
| `apps/boni-web/src/components/BankSettings.tsx` | Ajustes → Bancos |
| `apps/server/src/standInBank.test-util.ts` | Un banco inventado para las pruebas y para probar a mano |

## 3. El modelo neutro

Un banco (nombre, país, cuánto dura su permiso), un permiso con su fin, una cuenta y un movimiento. Nada fuera de
`enableBanking.ts` sabe de quién vienen: otro intermediario sería otra implementación de `BankProvider`.

- **Una cuenta** se reconoce por una clave que no cambia de un permiso a otro. Del IBAN se guardan las cuatro últimas cifras.
- **Un importe** va en céntimos exactos, nunca por un `float`. Su signo sale del lado en el que está.
- **Un día** es el del movimiento; si falta, el de valor, y si falta, el de contabilizarlo. Uno a más de diez días del de
  contabilizarlo no se cree, y se usa este. Es un día civil, sin hora ni zona.
- **Solo lo contabilizado.** Lo pendiente cambia después y daría dos.
- **Lo que no se entiende** no se inventa: se cuenta, y la cuenta lo dice en Ajustes.
- **La referencia** sale de la que da el banco, con el día y el importe, porque algunos la repiten. Sin ella, una huella de lo que dice el movimiento, con un contador
  para dos iguales del mismo día. Todas empiezan por `eb-`, y ninguna de un extracto empieza así.

## 4. Enable Banking

- **Quién pide.** Cada petición va firmada con la clave de la aplicación del dueño, y la firma vale una hora.
- **Lo que se pide:** la lista de bancos, un permiso solo para movimientos (sin saldos), los movimientos página a página, y
  retirar el permiso. Nada más sale: `D-123` lo vigila en el cliente y en el código.
- **Conectar.** Se abre la web del banco, el dueño dice que sí allí, y el navegador vuelve a la dirección de vuelta con un
  código de un solo uso. Enable Banking no llega al servidor: es el navegador del dueño quien abre esa dirección, y el
  servidor sigue sin estar en internet.
- **El permiso** dura lo que diga el banco, 180 días como mucho.
- **Sus errores** se distinguen por su código, no por su número, y salen de aquí como una lista cerrada: nunca las palabras
  del banco. Quedarse sin lecturas por hoy no es un permiso acabado.

## 5. «Banco» y cómo no se repite nada

**La colección «Banco»** se crea con la primera lectura, junto a la de sus movimientos. Tiene una fila por movimiento, como lo dio el
banco. En la app es de solo lectura y es sensible. No tiene papeles, y por eso ninguna gráfica de dinero lo cuenta dos
veces. Su texto es de fuera: se pinta como texto y es dato, nunca una orden.

**De una línea a un movimiento**, en este orden:

1. **Ya está.** Un extracto ya trajo el mismo: misma cuenta, importe y moneda, a tres días como mucho. Se atan y no se crea nada.
2. **Es uno apuntado a mano:** se unen, y se queda el título, el día y la categoría del dueño.
3. **Podría ser más de uno:** es dudosa, y el dueño dice cuál es o que es otro.
4. **La cuenta se llama de otra forma.** El mismo nombre con otras mayúsculas o tildes es el mismo. Si ningún movimiento suyo usa el nombre dado a la cuenta y hay otros iguales con
   otro nombre, tampoco se crea: es dudosa, y Boni pregunta si es esa cuenta. Con un «sí», se unen solos.
5. **Es nuevo:** se crea pendiente, con la regla del dueño que le toque.

**A medio leer, nada.** Mientras a una lectura le falten páginas, no se une ni se crea nada de esa cuenta: con la mitad de
las líneas se ataría un movimiento a la que no es.

Al revés vale lo mismo. Un extracto importado después no trae lo que el banco ya dio, y dice qué líneas solo están en él.
Importarlo de verdad (`finanzas_import` sin ensayo) apunta antes las líneas del banco que esperaban, y si las dos cuentas
se llaman distinto, la línea que podría ser la misma sale como dudosa y no se crea.
Si algo se apunta a mano cuando ya había entrado, sale como repetido y se une con un botón.

**Desde qué día.** Cada cuenta entra desde un día, contado por el de contabilizarlo: el siguiente al último que trajo un extracto suyo, o el primero del mes.
Lo anterior se guarda en «Banco» y no se apunta. El dueño puede cambiarlo.

**Deshacer.** Apuntar es una ejecución, y «Deshacer» la quita entera. Lo deshecho, y lo que se tira a la papelera, no vuelve
a entrar solo. Si se deshace la importación del extracto que lo trajo, la línea vuelve a esperar. Si algo deshecho se apunta
otra vez y luego se saca de la papelera, sale como repetido.

**Si se borra «Banco»**, la siguiente lectura la saca de la papelera, con lo dicho de cada línea y con sus columnas. Borrada
para siempre, se hace de nuevo y «Apuntar solo» se apaga. Para que Boni deje de leer un banco, se desconecta.

**Cerrar el mes** (`finanzas_close`) dice cuántas líneas del banco de ese mes están sin apuntar, y qué movimientos de una
cuenta leída no tienen línea, solo desde el día en que entra.

### Cerrar un mes hablando con Boni (tarea 89, D-152)

«Cierra noviembre» en el chat, o el botón «Cerrar noviembre» de Ajustes → Bancos, que abre una conversación nueva con esa
petición. «Buscar» lleva a ese botón. En una sola conversación, y en este orden:

1. **Mira el mes** (`money.month`): cuántos movimientos están listos, cuáles no y qué le falta a cada uno, y qué falta
   por traer, de los extractos guardados y de lo que Boni lee solo. Un extracto que el dueño suelta en el chat cuenta
   como uno más, y con su primer «Sí» se guarda con los otros.
2. **Apunta lo del banco** (`money.bring`), con el «Sí» del dueño en una tarjeta que dice cuántos son nuevos y cuántos
   ya estaban, los cinco primeros y lo que suman. Si algo de eso cambia antes de ese «Sí», la tarjeta vuelve con lo que
   hay.
3. **Pregunta lo que no sabe**, hasta cinco preguntas por petición, primero la que resuelve más movimientos: la
   categoría (de una vez para varios movimientos del mismo comercio); cómo se reparte un gasto con otras personas; y de
   un ingreso, qué devuelve o, si no devuelve nada, su categoría. Cada respuesta (`money.settle`) se guarda al momento.
4. **Pregunta por una línea dudosa** (`money.line`), con su tarjeta. Las que parecen repetidas van al final, y si el
   dueño dice que son dos distintas no se le vuelve a preguntar.
5. **Cierra** (`money.close`): pone como conciliado lo que está completo, deja lo demás y dice cuánto queda, también del
   banco, y qué deben al dueño. Con más de veinte movimientos, pide su «Sí».

Todo es una ejecución y «Deshacer» la quita entera.

**Por qué acciones del chat y no un paquete.** El código de la conciliación trabaja con las colecciones de dinero de Boni, y
las preguntas necesitan a alguien que conteste. Un paquete añadiría un manifiesto y una copia del mismo código sin que el
dueño ganara nada. La función de `docs/extensiones.md` (E4a) sigue como está.

**Quién decide qué.** Las cuentas, las preguntas y las respuestas posibles las hace el código. El modelo solo las lleva
de una acción a otra por su id y no lee lo que escribió el banco. Traer lo del banco y decir qué es una línea son del
dueño (`touch`): un texto de fuera no puede pedirlo, ni ser la respuesta a una pregunta sin el «Sí» del dueño. Con los
movimientos, las deudas o «Banco» cerrados a los modelos, el chat no ofrece nada de esto. Con solo una parte cerrada (un
movimiento, un campo, los nombres de las personas) sí se ofrece y el dueño lo ve entero, pero nada de lo que dice llega
a un modelo. Una automatización no puede cerrar un mes, porque no tiene a quién preguntar.

## 6. El servidor

- **Las claves** (la de la aplicación y las de cada permiso) van selladas con la clave de datos de la cuenta, en
  `ext/bancos/settings`, como las del correo. No salen hacia ninguna app, modelo, registro ni asistente.
- **El estado** (cuentas, nombres, última lectura, código del último fallo, y lo dicho de cada cuenta de un banco
  desconectado, para cuando se conecte otra vez) está en `ext/bancos/state`, sin sellar y sin
  ningún movimiento.
- **Cuándo lee.** A las 7:30 y a las 19:30, y al pulsar «Leer ahora». La primera vez pide dos años y el banco da lo que
  tenga; después, desde diez días antes de lo último leído, porque un banco contabiliza tarde. Si falla, una vez más
  a la hora y media: por sí solo, dos lecturas a cada hora de esas, cuatro al día, que es lo que dan los bancos.
- **Cada página se guarda al llegar**, entera o nada. Si se corta, la siguiente lectura termina sin repetir.
- **Las rutas** (`/api/agent/banks…`) solo existen en la entrada privada y solo desde un dispositivo personal. La vuelta del
  banco va sin sesión porque llega del navegador: la valida una clave de un solo uso que dura quince minutos.

## 7. Lo que ve el dueño

**Ajustes → Bancos.** Sin aplicación, los cuatro pasos de §8 con la dirección de vuelta para copiar. Con ella, la lista de
bancos de su país. Con un banco:

- si una cuenta parece llamarse de otra forma en sus movimientos, la pregunta, lo primero;
- lo que espera, con «Apuntar N», cuáles son, los dudosos y los repetidos;
- «Apuntar solo», apagado al empezar;
- cada banco con los días que le quedan, «Renovar» y «Desconectar», y cada cuenta con su interruptor, su nombre y desde
  qué día entra;
- «Cerrar un mes», con el último mes entero (§5); también sin ningún banco, para quien guarda extractos;
- «Leer ahora», otro banco, y la aplicación, con «Cambiar la clave» (con otra clave de la misma aplicación, los bancos
  siguen conectados) y «Quitar».

**Los avisos** llegan al teléfono como los demás de Boni y nunca dicen un importe ni un comercio:

- el permiso acaba en siete días y en uno, entre las 9 y las 22;
- el permiso ha acabado: en el momento;
- la clave no vale o el banco pide entrar en su web: cuando lo ha contestado dos veces, con unos minutos entre las dos;
- el banco no responde: solo si dura;
- hay movimientos esperando: una vez al día como mucho, y no si ya los tuvo delante en Ajustes.

## 8. Darse de alta

Todo esto lo hace el dueño, una vez, desde un dispositivo que llegue a su Boni:

1. Crear una cuenta en enablebanking.com con su correo y abrir «Applications».
2. Registrar una aplicación. Su formulario, visto el 2027-01-01, pide:
   - «Production», no «Sandbox»;
   - «Generate in the browser»: viene marcada la otra, «Generate outside the browser», que pide un certificado propio;
   - «Allowed redirect URLs»: la dirección de vuelta que enseña Ajustes → Bancos;
   - un nombre, una descripción y «Email for data protection matters», el correo del dueño;
   - «Privacy URL» y «Terms URL»: vale la página de este repositorio en las dos.

   Con «Register», el navegador descarga un archivo «.pem»: es la clave.
3. La aplicación sale como «Inactive». Activarla con «Activate by linking accounts», no con «Request activation»: entrar
   en cada banco y elegir las cuentas. Así es gratis: solo lee las suyas. Un banco con varias monedas puede dar una cuenta
   por moneda: no están repetidas.
4. En Ajustes → Bancos, elegir el «.pem» y guardar. Luego, borrarlo de Descargas: queda sellado en Boni.
5. Elegir el banco y «Conectar». El banco pide entrar otra vez.
6. Renovar cuando Boni avise, con «Renovar»: los nombres y los días se quedan.

La dirección de vuelta tiene que ser https.

## 9. Cuando falla

- **Límites**: el nombre de una cuenta, 60 letras, en el campo y en el servidor. Un día de comienzo, hoy o antes. Cinco
  conexiones a medias a la vez, quince minutos cada una. La pantalla enseña 50 líneas de cada clase y cuenta las demás.
  Si el banco no da más lecturas por hoy, se espera seis horas y la cuenta dice cuándo es la siguiente.
- **Errores**: lo que el servidor rechaza se dice con su motivo, y lo escrito se queda en su sitio. Sin red con el banco se
  prueba tres veces y luego a los 90 minutos, sin pasar de cuatro lecturas al día. Una lectura cortada guarda las páginas
  que llegaron. Desconectar funciona aunque el banco no conteste, y entonces dice que se quite también en su web.
- **Conflicto**: una línea resuelta en otra pestaña no se escribe encima: se dice, y la pantalla se pone al día. Si se apaga
  una cuenta o se desconecta el banco en mitad de una lectura, no se guarda nada más. Un movimiento apuntado a mano
  mientras se lee se une al apuntar, porque se mira en ese momento. Si se renueva mientras se lee con el permiso anterior,
  lo que ese conteste no cuenta y se lee otra vez con el nuevo.
- **Vacío**: sin aplicación, los pasos; sin bancos en un país, se dice; sin nada que apuntar, «Nada por apuntar». Sin una
  colección con «Dinero», las líneas se guardan en «Banco» y se dice que no se apuntan.
- **Móvil**: la misma pantalla en una columna, con botones de dedo. La web del banco se abre fuera de la app, y al volver
  Boni lo ve solo.

### Cuando falla (cerrar un mes, D-152)

- **Límites**: cinco preguntas y una línea dudosa por petición. Lo que queda se dice, y pidiéndolo otra vez se sigue
  por ahí. Más de veinte movimientos de una vez piden el «Sí» del dueño. Una pregunta ofrece
  ocho respuestas como mucho; de categorías, las veinte que más usa.
- **Errores**: sin red, la petición y la respuesta se quedan y se puede reintentar. Lo ya contestado está guardado aunque
  el resto se corte: al pedirlo otra vez no se vuelve a preguntar. Un archivo que no es un extracto se dice y no se guarda.
- **Conflicto**: si entra otra cosa del banco antes del «Sí», la tarjeta vuelve con lo que hay. Un movimiento, una deuda o una línea
  resueltos o cambiados en otro sitio después de la pregunta no se escriben encima: se dice, y se pide otra vez. Algo que ya
  se devolvió no se devuelve dos veces, y un reparto que no cuadra con lo que ya está apuntado no se ofrece ni se escribe.
- **Vacío**: sin una colección con «Dinero» o sin «Deudas», ni el botón ni las acciones. Un mes sin movimientos, o ya cerrado, lo dice.
- **Móvil**: el botón abre la pestaña de Boni, y las respuestas son botones que caben enteros.

## 10. Sin comprobar y fuera

**Sin comprobar** con un banco de verdad:

- que la referencia de un movimiento siga siendo la misma de una lectura a otra (cada uno trae la suya, sin repetirse);
- que la lista de bancos salga antes de activar la aplicación;
- que el texto del banco case con las reglas que ya hay. Para verlo, un ensayo de importar el extracto del mismo mes: las
  líneas «SOLO EN EL EXTRACTO» son las que difieren.

**Comprobado el 2027-01-01**, con los dos primeros bancos de verdad:

- Enable Banking registra una dirección de vuelta https de una red privada;
- la primera lectura puede traer unos dos años; se apunta solo desde donde acaba lo que ya había, y cada línea va a un
  movimiento;
- un movimiento escrito a mano en una cuenta con otro nombre no se empareja con el del banco, y queda dos veces: es lo único
  que pareció repetido.

**Límites que se conocen:**

- lo que está en otra moneda no se convierte: entra en la suya, y los totales en euros lo dejan fuera y dicen cuántos son;
- un cambio de moneda, o un paso entre dos cuentas del dueño, son dos movimientos: el que sale cuenta como gasto hasta que
  tiene una categoría que no lo sea, o una regla que se la ponga;
- la vuelta del banco vale para quien la empezó, pero no se comprueba que sea el mismo navegador: la clave de un solo uso y
  los quince minutos son lo que la protege;
- el mismo movimiento con más de tres días de diferencia entre el banco y el extracto se toma por dos;
- un asistente al que el dueño deja escribir en sus datos puede escribir en «Banco», como en cualquier colección, y se deshace
  igual.

Lo que se sabe de Enable Banking viene de su documentación y de su ejemplo público, vistos el 2026-12-30.

**Fuera, a propósito:** los saldos, que no hacen falta para apuntar; herramientas del chat para leer o conectar un banco;
conciliar por los papeles de las colecciones, no por sus nombres; hacer una regla con lo que el dueño contesta (la categoría
de un comercio se vuelve a preguntar); y recordar solo que hay un mes por cerrar.
