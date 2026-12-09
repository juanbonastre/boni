- A scheduled automation now starts in the first second of its minute: the server looks at what is due on each minute
  of the clock. Before, it looked every 60 seconds counted from its own start, so «at 8:00» began at any second of
  8:00.
- Tests: the unit tests of every package run at once instead of in the order of their dependencies, the two longest
  tests of the server's «Código» do the same checks in a third of the time, the three groups of the desktop's
  «Publicar» file run at the same time outside CI, and three tests no longer wait out the six seconds of «Deshacer».
- The way of working: `make check` runs the lint, the types and the unit tests that run at once; the tests that
  bound a time and the whole e2e suites run in CI on every pull request, each on machines of its own (Boni's suite in
  eight parts, the desktop's in three, the calendar's and the timed tests in two), and both are required to merge. A change of documents
  only runs the lint and the tests that read documents, here and in CI (T-25). Nothing in the apps changes.
Needs:
- The server, for the scheduled automations' first second. Nothing to install in the apps.
