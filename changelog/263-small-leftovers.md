- A run that waits has «Cancelar la espera» in «Ejecuciones» also when it had saved something: it stops there and what it
  saved stays, with «Deshacer lo que hizo» beside it. Until now only undoing everything stopped it.
- A page that a called automation opens is opened, or offered, when the one you started ends. It was opened by nobody.
- The «Tiempo» limit of an automation that calls another no longer counts what the other one takes; the two together stop
  at 10 minutes.
- «Llamar automatización» inside «Por tandas» fails before calling when the other one has come to wait for something. It
  was called first, and what it did stayed.
- «Reintentar» pressed again because its answer was lost gives the run it had started, not a second one.
- A page shown as the device kept it, while the server is reached, starts its «Al abrir» even when that was set on another
  device since.
- «Duplicar» of «Aviso del presupuesto» gives a copy whose text finds its figures, asked for by name when it is run.
- «Comprobar registro» may take up to 3 minutes, as the server's measures; it was cut at 30 seconds.
Needs:
- The server of this release for all but «Comprobar registro» and «Al abrir»; with an older one, the apps work as they did.
