- **Pages that start automations by themselves** (task 87, second part of phase F17). To try it, in a page with a «Mes» control
  and a chart that an automation draws:
  - Open the control's panel and, in «Al cambiar», choose the automation. Change the month: the chart is drawn again, with
    no button. Several changes in a row start it once, with the last value.
  - In the page's «⋯», «Al abrir» does the same each time the page is opened.
  - In the editor, «Actuar en una página» has two more steps: «Leer valores» gives what the controls of a page hold, and «Poner
    valor» changes one of them.
- One that changes data, uses the AI, or tells or asks something does not start by itself until «Iniciarla sin que yo pulse
  nada» is ticked for it, in that control or page. The copy of a page or of a control is born without it. A control changed by an
  automation, by Boni or by Undo starts nothing.
- «Disparado por el usuario» lists the buttons, controls and pages that start it, and a run opened from «Ejecuciones» says
  what it showed in a page and what it put in a control.
- «Deshacer lo que hizo» does not put a control back: it is changed by hand.
- Left for later: opening a page from an automation, all the page's values at once (`$page`), blocks that take their data from an
  automation, starting one from a table's row, naming any block by hand, the pages in the map and the one list of what can
  start or be acted on.

Needs:
- The server of this release before the apps: with the one before, they offer nothing of this. A page set to start something
  by itself is not understood by an older app or server, which shows it empty, and an older server would save what is
  written over it: before going back, choose «Ninguna» in «Al cambiar» and «Al abrir».
