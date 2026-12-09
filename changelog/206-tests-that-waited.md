- A scheduled automation now starts in the first second of its minute: the server looks at what is due on each minute
  of the clock. Before, it looked every 60 seconds counted from its own start, so «at 8:00» began at any second of
  8:00.
- Tests: the unit tests of every package run at once instead of in the order of their dependencies, the two longest
  tests of the server's «Código» do the same checks in a third of the time, the three groups of the desktop's
  «Publicar» file run at the same time outside CI, and three tests no longer wait out the six seconds of «Deshacer».
Needs:
- The server, for the scheduled automations' first second. Nothing to install in the apps.
