- **An automation can call another.** Mark «Otras automatizaciones» in «La pueden iniciar» of one, publish it, and add
  «Llamar automatización» to the other: it fills the fields the first asks for and goes on with the rows that reach its
  «Devolver». Each does its own with its own «Permiso», three deep at most and never in a circle, and undoing the caller
  undoes all of it. The one called lists who calls it, and «Ejecuciones» goes from one run to the other.
- **An automation can wait.** «Esperar» stops a run for a time or until an hour, 30 days at most, and it goes on where it
  was even if the server was restarted.
- **An automation can start when another fails.** «Falla una automatización», for all of them or a list, gives which one
  failed, in which step and why. A failure never makes a chain.
- **«Por tandas»** runs the steps after it once per group of rows, one group after another.
- Still to come of this phase: starting on a change in a collection and on an uploaded file, and the assistant running
  the ones that let it.

Needs:
- The server first, then the desktop app: an older server offers none of these steps and does not publish them.
- An older app shows an automation that has them and cannot edit those steps, so update the desktop app before using them.
- Before going back to an older server, turn off the automations that use these steps: it does not run them.
