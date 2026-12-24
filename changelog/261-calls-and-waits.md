- What an automation called from a page's chat would write now waits for your «Sí», as everything else that chat does; it
  was saved without asking.
- «Reintentos» on «Llamar automatización» no longer repeats what the other one had already saved, proposed, told or
  asked before it failed, nor calls again one you cancelled.
- While an automation that was called is still running, undoing or repeating the one that called it says «En ejecución»;
  it said it was undone and the rest was saved after.
- «Reintentar» on a run that waits cancels that one: both went on, and did the rest twice. One that another automation
  called and waits for is not repeated apart.
- A run that waits and has saved nothing has «Cancelar la espera» in «Ejecuciones».
- In «Por tandas», rows that reach a step from outside the groups, beside the group's own, go through once, not once per
  group.
- An automation you start from a page that waits, or calls another that waits, opens its page when it goes on, or offers
  it when it took more than ten minutes.
- An automation no longer stays waiting for one that was cancelled meanwhile, and «Esperar» until a day that does not
  exist fails and says so.
Needs:
- The server of this release for all but «Cancelar la espera» and the pages that open; with an older one, the apps work as
  they did.
