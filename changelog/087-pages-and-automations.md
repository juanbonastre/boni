- **Pages and automations** (task 87, first part of phase F17). In a page, a button starts an automation with the values
  of the page's controls, and what it computes shows in a block of the page. To try it:
  - In a page with a «Mes» and a «Categoría» control, add a button, open its panel and choose «Hace: Automatización» and
    «Nueva automatización». It opens in the editor with a field for each control.
  - Add «Contar o sumar», with «Mes» and «Categoría» in its conditions, and then «Mostrar en un bloque» (in
    «Actuar en una página») with a chart of the page. Publish it and press the button: the chart shows the result.
  - Another button with an «Agente» and «Mostrar en un bloque» over a text shows its answer under that text.
- A result says which automation gave it and when, and «Con otros valores» when the controls the
  button passes have changed since. «×»
  puts it away and the block shows its own data again. The page itself is not changed.
- «Disparado por el usuario» says who else may start it («La pueden iniciar»: «Páginas»; nobody else until it is ticked)
  and which buttons do. The button's panel says on which blocks it acts, and the page outlines them.
- «Contar o sumar» over an amount of money or a date gave no value to the next steps. Now it does.
- Left for later: reading and setting a page's values from an automation, opening a page, starting one when a control
  changes or a page opens, all the page's values at once (`$page`), blocks that take their data from an automation,
  starting one from a table's row, naming any block by hand, the pages in the map, the one list of what can start or be
  acted on, and saying which automations start another (phase F18).

Needs:
- The server of this release: with the one before, the apps offer nothing of this and work as they did. A store
  migration, by itself at the start: going back to the server before keeps every datum but these results.
