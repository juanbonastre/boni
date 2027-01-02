# Boni design and interaction guide

## Index

One line per section, so a reader opens one section and not the whole file. Each line starts with the section's title
as written: find it (`grep -n '^## 4b\. ' docs/design-guide.md`) and read from there to the next title. Section 6 is
most of the file: a list of entries, each a bullet that starts with its label, almost always in bold. An entry is found
by its label (`grep -n '^- \*\*Peek' docs/design-guide.md`) and read to the next line that starts with `- `. Whoever
adds, removes or renames a section or an entry of section 6 changes its line here.

- **Before 1** (what follows this index): Boni Calendar on the desktop is the reference for every Boni app, and which sources are authoritative.
- **1. Principles**: calm and dense, direct manipulation, Undo instead of confirmation dialogs, keyboard first but never keyboard only, easy to use before complete, smooth, text that never jumps.
- **2. Visual tokens**: the colour tokens (dark and light), the calendar palette, the app icon, type, radii, sizes, icons, the event card, today and hidden calendars.
- **3. Patterns**: the top bar, the sidebar, the event detail, context menus, the calendar properties dialog, day headers, the command palette, toasts, and text that never wraps inside a control.
- **4. Interaction rules**: how Boni Calendar behaves: wheel and zoom, views, shortcuts, dragging, reminders, drafts, selection, series and recurrence, tasks, read-only and external calendars, data from a server, optimistic edits.
- **4b. Quality (learned 2026-10-21)**: cognitive load, the states of a control, counts, motion, waiting, copy, worst realistic data and the review before a pull request that changes a screen.
- **5. Language and copy**: Spanish first and English second through `src/i18n.ts`, names in one or two words, no explanations in the app, and the established software term for a state, a label or a button.
- **6. Adapting it to other platforms**: Boni's own screens, one entry each; the lines below name the entries in the order they are written.
  - The platforms and the window: Boni desktop (and later its Android app) · Boni on a phone («El móvil») · Desktop widgets · Boni's notices outside the app · Boni's call · Boni's main window
  - Pages: A page is a Notion page · The page's grid and the block catalogue · Buttons · A page's values · A page's chat · Boni's template pages · Boni's own collections
  - Databases and notes: Databases as Notion's · Notes as pages · Editing as a document · Inline format · Relacionado · Files in a note's text · Images in a note · Peek · Speed · More of Notion
  - Widgets and charts: This computer's desktop widgets (its label is not at the start of the line) · Charts look as Notion's · Chart controls
  - Boni on the screen and the conversation: Boni over the screen · What Boni acts on, lit · Pointing · The conversation with Boni's agent
  - Settings and dashboards: Settings · Dashboards
  - Automations, the list and what runs: «Automatizaciones» · An automation's editor · Publishing, in the editor's header · «Versiones» · «Eliminadas» · «Funciones» · The conversion · «Ejecuciones» · The proposal of a run · An automation the assistant proposed
  - Automations, the canvas and the steps: The canvas · The step's view · «Probar» · «Preguntar», «Avisar» and «Responder» · «Avisar» and «Preguntar» as one step · What Boni learns of a cell, on screen · What «Revisar instrucciones» suggests · «Fijo» or «Expresión» · «Código» · A «Código»'s connections · «Agente» · «Leer correo»'s steps
  - The map and the Registro: The map · A run drawn in the conversation · A run in the Registro
  - Models, logs and data: Ajustes → Modelos · Registro · Auditoría · «Mis datos» · «Mis datos» as a diagram · Historial · System columns · «Mis datos» (a second entry, the tiles under its block)
- **7. Keeping it consistent**: when this file is updated, where a new component is designed first, and the screenshots that are the visual reference.

**Boni Calendar (desktop) is the reference.** Every Boni app (Boni desktop and its widgets, the Android clients, the
Boni Calendar mobile app, the Obsidian plugin) must look and behave like it. When something is not specified here, copy
what Boni Calendar does. Changes to the look or the behaviour start in Boni Calendar, are recorded here in the same pull
request, and then propagate to the other apps. A deviation needs a written reason in the deviating app's docs.

Authoritative sources: this file, the tokens in `apps/calendar-web/src/styles.css` (`:root` and `:root[data-theme="light"]`), and the
behaviour covered by `e2e/`. Validated by the owner on the desktop app up to version 0.3.2; the mobile section is a proposal for later.

## 1. Principles
- Calm and dense: graphite surfaces, one accent colour, thin lines, no decoration. Colour means *which calendar*.
- Direct manipulation: drag to create, move and resize, with a live preview while dragging. `Esc` cancels any gesture.
- No confirmation dialogs. Destructive actions happen at once and offer **Undo** in a toast (and `Ctrl+Z`). In Boni that
  toast waits while the pointer or the focus is on it; another one covers it and, undone, uncovers it; once gone,
  `Ctrl+Z` out of a field still undoes the last ones, on the screen they were made (task 221). The only
  question we ask is the "this / this and following / all" scope for a recurring event.
- Keyboard first, but never keyboard only: everything also has a visible control or a context menu. Nothing is
  hover-only. And never a trap: where Tab indents (a page's text, the code editor), `Esc` lets go of what is being
  written and `Tab` then goes on to what comes after it, `Shift+Tab` to what comes before. In code one `Esc` does; in a
  page's text two, since the first selects its blocks, which Tab still nests.
- Easy to use before complete (decided 2026-10-21): group options into sections, show the common things first and put
  the rest behind a disclosure (a group that opens, with a one-line summary of what is inside, or "Más opciones"); one
  task per screen or panel; no long flat lists of controls; a choice among several values on many rows is a select,
  not a row of buttons. Judge each new surface on its screenshot as someone new to it would.
- Smooth: 60 fps while scrolling, zooming and dragging is a requirement, not a nice-to-have (`docs/rendimiento.md`).
- Text never stretches or jumps when the layout moves (zoom keeps letter sizes), and it is always pixel-sharp: boxes, offsets
  and column or row sizes are whole device pixels (see `AGENTS.md`, "Sharp text").

## 2. Visual tokens
| Token | Dark (default) | Light |
|---|---|---|
| `--bg` | `#16171a` | `#ffffff` |
| `--surface` | `#1d1e22` | `#ffffff` |
| `--surface-2` | `#232429` | `#f5f5f7` |
| `--sidebar` | `#121316` | `#f3f3f6` |
| `--line` / `--line-soft` / `--line-strong` | `#25262b` / `#1f2024` / `#34363d` | `#e6e6ea` / `#efeff2` / `#d4d4db` |
| `--control` (Boni: a field's edge, an empty switch) | `#34363d` | `#8a8a94` |
| `--text` / `--muted` | `#e9eaed` / `#8b8f99` | `#1b1c20` / `#666a75` |
| `--accent` / `--accent-soft` | `#7b8cff` / 16 % accent | `#4b5ce0` / 12 % accent |
| `--now` (current time, today) | `#ff5f5f` | `#e5383b` |
| `--hover` | white 6 % | black 5 % |
| Shadow (menus, popovers; `--shadow-drag` under a dragged event) | `0 12px 40px #0008, 0 2px 8px #0006` | softer, bluish |

In Boni's light theme `--muted` is `#5f636d`, `--now` `#c92a2d`, `--good` `#167535` and `--bad` `#c13030`: its small texts
reach 4.5 to 1 on every surface, hints (`::placeholder`) are `--muted` whole, and in the dark a dialog's lines are one step
lighter (`#303138`), or they would not be seen on it (task 225, measured by `core/palette.test.ts`).
A field's edge and a switch that is off are `--control` (`--control-soft` where the dark theme's is fainter), never a
line's colour: 3 to 1 in the light theme on every surface; the dark theme's are as they were (decided 2026-12-23).

Calendar palette (colour of a calendar, always from this list): violet `#a78bfa`, orange `#fb923c`, coral `#f87171`,
amber `#fbbf24`, green `#4ade80`, teal `#2dd4bf`, sky `#38bdf8`, blue `#60a5fa`, pink `#f472b6`, red `#ef4444`,
slate `#94a3b8`.

- **App icon:** the owner's logo (a graphite frame with a star, on a cream edge `#FFFCF3`): `apps/calendar-desktop/icon.png`
  (512 px), the web favicon (`apps/calendar-web/public/favicon.png`) and Android's adaptive icon (the logo inside the safe zone on a
  cream background). Generated from one source image; keep the three in step.
- **Type:** Inter, then the system stack. Base 13 px / 1.4. Month title 22 px, weight 650, year in `--muted`. Small text
  11 to 12.5 px. Times and numbers use tabular figures.
- **Radii:** 6 (small controls, event cards), 7 to 8 (buttons, pills, inputs), 10 (menus, cards), 12 (popover), 14 (modals).
- **Sizes:** controls 28 to 30 px high, icon buttons 28 px square, menu rows 30 px. Sidebar 252 px (in Boni its right edge changes it, 200 to 480 px: below), top bar 62 px, event
  popover 340 px, side panel 352 px (in Boni, a row beside its table 34 % of the window, 400 to 620 px; Boni's all start at the top of the window, their head 62 px high with its ✕ 14 px
  from the edge, as Ajustes' and Boni's window's), hour gutter 64 px.
- **Icons:** Lucide, 14 to 16 px, stroke 1.8, `--muted` until hovered. No product or brand icons.
- **Event card:** background = calendar colour mixed into `--bg` at 24 % (dark) or 20 % (light); text = calendar colour
  mixed into `--text` (30 % dark, 40 % light: every small text on a card reaches 4.5 to 1); 3 px solid left border in the calendar colour; hover +8 % tint; selected =
  2 px `--accent` ring; done tasks struck through, at 60 % opacity in dark and over a paler card (10 %) in light; recurring events carry a small repeat icon.
- **Today:** day number in an `--accent` circle, column tinted 4 %; the current time is a `--now` line with a dot and a
  label in the hour gutter.
- **Hidden calendars:** hollow swatch, muted name, struck eye icon.

## 3. Patterns
- Top bar: title (month in bold, year muted), view picker, "Today", previous/next, detail-panel toggle. Its buttons never
  shrink: the title gives way, the year first; beside the detail's panel in a narrow window the month is in short (task 218).
- Sidebar: mini month whose highlighted band is exactly the visible days, calendars grouped by account with colour
  swatch, eye (and a properties gear on hover), search and new-event buttons on top, settings and help at the bottom, as
  in Boni. Its titles, squares and icons start on one line, 16 px in (task 224). The small month is one Tab stop: the
  arrows, `Home`, `End`, `PageUp` and `PageDown` go over its days.
- Event detail header: (open note in Obsidian, only for events that have a note), more, expand, close. The detail is a popover anchored to the event; the expand button turns it into a right side panel. Fields in order:
  title, date and times, repeat, calendar, the Event / Task selector (with no name beside it: a person's own event has a
  «Tipo» of its own, task 236) and done (only when the calendar maps a task column),
  calendar properties, location, description (only when the calendar maps one, or an external event brings it),
  read-only id and timestamps. An event with hours has its last day beside the first one, muted while it is the same; it is
  chosen like an all-day event's, never before the start (task 218). A proposal of Boni's inbox has no id row and has «Abrir en
  la Bandeja de Boni», which opens it there. The title, the location and a text property
  take at most what the server keeps (10,000 characters): past it the field says «Máximo 10.000 caracteres» under it,
  nothing of it is saved, and **the detail holds the text until it is shortened** (task 209): `Esc`, the phone's back, a
  click elsewhere, another event, a notification, «Ampliar» and the shortcuts do nothing but go back to that field, with
  the text and its warning as they were. The ways out without it are the detail's own cross and «Eliminar»; then the
  event keeps its last saved text. A reload or closing the window does not keep a text over the limit. A record made
  from an external event («Crear nota») takes its title and location cut to that, and so does a copy («Duplicar») its
  title with « (2)»; the palette offers no «Crear evento» for a title over it and says the limit under the box. When the
  location or the description carries a video call's link (Zoom, Meet, Teams, Webex, Jitsi, Whereby), one «Unirse»
  button sits under the head,
  outside the fields a read-only calendar locks, and every http(s) link of the event is a pill by its host in a
  «Enlaces» row before the id; both open through the host (the system's browser), never painted as HTML. In the
  day's grid the event's block carries a camera pill from ten minutes before its start until its end, as Notion
  Calendar does (task 49). An external calendar's event offers, under the head, «¿Es «X»?» with «Sí» when a record
  of the user's shares its moment and title, «Enlazar» (the records near it, the closest first) and «Crear nota» (a
  calendar of the user's); a linked record is one item in its own colour with the external calendar's colour on its
  right edge (half the month's dot), its time is the external event's and is not edited or dragged, and an «Enlace»
  row names the calendar it follows (the event's title and place as the tooltip), with «Quitar enlace» (task 50).
- **The detail has two left edges** (task 224): the names (and the date's lines) 42 px in, what they are worth 153 px in,
  whatever draws it. What is read only is one line, cut with «…». A task's head says «Tarea», and its whole «Hecha» line ticks
  it. A date opens the app's own month (`DayPicker`, over the same `MonthGrid` as the sidebar's), on a phone the phone's own.
  An address without «https://» is completed; a text that is no address stays, and is said.
- Context menus (right click or long press) on events, empty time slots, month cells and calendars; the same actions as
  the detail where they exist; a calendar's has «Mostrar todos los calendarios» while another one is hidden (task 375). Several selected events: actions apply to all and show how many each line changes, "(n)": of an
  event and a task, one turns into a task and one into an event. A proposal's menu only opens it (task 224). With an event selected or with
  the focus, `Shift+F10` or the menu key opens its menu.
- Calendar properties dialog (sidebar gear, context menu): name, colour, **Calendar view** (which column of each row plays
  date, start and end time, end date and tasks; a status column also asks "Done when"), then **Other properties** (the
  columns the view does not use, each with its type and options). Mapped columns never appear twice: they are controls of
  the event (date, times, task), not properties. A calendar is a view of a collection of rows; rows are the truth.
- Day headers show the weekday and the number; when a column is too narrow for both (a side panel, a pane of
  another app) only the number stays.
- **A day is never under 70 px wide** outside the phone: where the view's days do not fit (a narrow window, more so with the
  side panel), fewer are shown, the open event's among them, and the arrows go over the week in parts without skipping a
  day; with room again the week is whole (task 218). Under 940 px the panel is 320 px wide, and under
  860 px it takes the sidebar's place while it is open.
- **Titles that do not fit:** an event so narrow that no word fits (several at once, under 56 px) has its title written down its
  card, under 110 px it takes up to three lines (the repeat icon goes to the card's corner), beside its hour the hour goes
  first, and every event has it whole in its tooltip; a bar that began before the days in view has its title where it starts being seen. In
  the month a day shows what fits in its week and «+N más», whole-day events too (task 218). It shows six weeks, or in a
  low window (a phone on its side) the three or four that leave each day up to three lines, with the day gone to among them;
  the rest is a swipe away, and the arrows still go by months (`monthRowsIn`, task 291).
  A done task of one whole day comes after the day's hours there, and after the other bars in the week's whole-day row: what
  is over takes no line from what is to come (in the month, with no room under the hours, it uses a line its day's bars leave
  free). In the week's row what lasts several days goes first, for one full day not to hide it on the others, and what is
  dragged, just made or selected is always seen. That row has five lines at most, and a day with more gives its last one to
  «+N más», whose menu lists the rest (`fitSpans`, task 375).
- **Many events at once** (task 224): none is under 26 px wide; the ones that do not fit go in a «+N» box in the last
  column, whose menu lists them in time order; what is dragged, just made or selected keeps a column. **An event over midnight** has its real hours on both days, and on the second a
  bent arrow says that it goes on.
- **The hours:** the current time's label takes the place of an hour's that it would touch, and the grid opens with its first
  hour whole. The days take whole pixels; what is left over at the right stays empty, never a strip of the next day.
- **The week's number** (a setting) is that of most of its days, also with weeks from Sunday; it is in the corner of the
  hours, in each row of the month (only the number on a phone) and in the small month (task 224).
- Command palette (`Ctrl+K`), the same box as Boni's «Buscar» (12 % from the top, a line of 48 px with the glass and 16 px
  text, rows of 36 px; task 224): commands, event search, "go to date" and natural-language quick create
  ("clase FUP manana 10-12 #docencia"). "12/31" is read in the order of the app's language (month first in English); a
  date that does not exist stays in the title; the preview gives the year of a day that is not in this one. It reads an
  hour, a day, a length and a repetition as they are said («21h», «a las 5 de la tarde», «en 3 días», «todos los lunes»,
  «22:30-01:00» over midnight), makes exactly what the preview says (there is none while `Enter` would open an event found), and names a «#calendario» that does not exist
  (task 218; every form in `quick.test.ts`). The half of the day may be said apart («esta noche a las 9», «mañana por la
  tarde a las 5»), twelve at night is the next day's 00:00 and «las 12 de la mañana» noon; a comma or a point after a
  word changes nothing, the words that lead to a date («para el lunes») go with it, and a number of the title («mesa
  para 4 a las 21:00») stays in it (D-151). How long is read in words too («media hora», «una hora y cuarto») beside an
  hour, and «del 28/12 al 3/1» or «del lunes al viernes» is one all-day event of all those days, over the year's end
  too, which the preview gives as «Lun 28 dic – Dom 3 ene 2027»; an hour said with several days stays in the title. What
  can be read in two ways («de lunes a viernes», «cada media hora», «de 3 a 5 de marzo») stays whole in it (D-162). Opened to look for something (the lens, `Ctrl+K`, `/`), the events found come
  before «Crear evento», so `Enter` opens one instead of making another; opened with `N`, to make one, «Crear evento» is
  first. The sidebar's pencil makes the event at once, as the phone's «+» does (task 375), in the days in sight: today
  when it is one of them, else the first (task 384).
- Toasts at the bottom centre with an Undo action; one stays 6 s, as in Boni, and while the pointer or the focus is on it (task 218). In Boni Calendar the one whose step is already taken back
  (`Ctrl+Z`, or something undone after it) goes with it: its «Deshacer» never takes back anything else (task 216). A floating selection bar appears with two or more selected events.
- **Text never wraps inside a control** (buttons, segmented options, chips, menu items, selects) and never sticks out of
  its box. Layout makes room instead: a row that pairs a label with a control (settings, properties) puts the control under
  the label when both do not fit, and a control that still does not fit cuts its label with an ellipsis. Menus align to stay
  inside their popover; in Boni Calendar one that would be cut by it opens over the app instead, whole: under its
  control, or over it when it fits only there (task 216, `useMenuPlace`). A long list (calendars, options) scrolls inside
  its menu; the reminders, few and always the same, show all at once. One rule in `styles.css`, guarded by `e2e/overflow.spec.ts` on every surface, in both languages
  and at a narrow window.

## 4. Interaction rules
- **Wheel:** vertical scroll; `Ctrl` + wheel zooms the hours around the pointer; `Shift` + wheel moves across days and
  settles on a whole day. Motion is exponentially smoothed (about 70 to 85 ms time constants) and never snaps.
- **Views:** day, week, N days (2 to 14), month. First weekday and 12/24 h are settings (default Monday, 24 h).
- **Switching views keeps the place:** to day or N days, today when it is on screen (from the month: in the month
  shown), otherwise the first visible day (from the month: the month's first day); to the week, today's week when today
  is in the month shown (from the month), otherwise the week in the middle of what was shown; to the month, the month of
  the middle of what was shown, or that of the day asked for (a date gone to, the small month), also at the month's end or
  its start (task 224). Days of two months are titled by both («Dic 2026 – Ene 2027»; «Dic–Ene ’27» in little room). A window of 860 px or less folds the sidebar (under 640 px it is a drawer, which `Esc` closes);
  wide again, the sidebar is as it was.
- **Going to other days** (task 218): every press of an arrow counts, also while the grid is still moving. What is no longer in
  sight is left behind: its detail closes, it is not selected any more, and `Delete` only acts on what is on screen.
  Midnight moves today in every view.
- **What is opened is in view:** choosing an event in the search, a notification or making one from the palette moves the
  grid to its day and, when its first half hour is out of view, to its hours (a third of the way down). While its detail
  is open, a new start out of view takes the grid along, with the detail; scrolled away by hand, the event stays away and
  its detail hides until it is back.
- **Time zone** (task 239): an event keeps its real moment. In another zone («Ajustes» › «Zona horaria») it shows at the
  hour it is there, on the day it falls there, in every view, in its detail and in its reminders; the detail says the
  zone its hours are told in. An hour typed or dragged is of the zone chosen. An all-day event is the same day everywhere.
- **An event's own time zone** (task 388, D-141): the zone beside «Todo el día» is a button, muted, and in the text's
  colour when it is the event's own. Its menu starts with a search (city, country or the zone's own name; Enter takes the
  first found; with a finger the keyboard waits to be asked for) over «Tu zona (Madrid)», which takes it away, and the
  usual ones; the list keeps its height whatever is found. The hours stay and are that place's. With one, the detail tells
  that place's hours and, muted under them, «En Madrid: Jue 18 sept, 00:00–02:00»; the grid's block adds a line «18:00 en
  Nueva York» where it fits, the phone's list says it after the hours, and so do its name and its reminder. Where both
  clocks say the same nothing is added. With no connection, or a server from before, it says so and changes nothing. In
  Boni's Bandeja the day's list and a proposal with a zone are at the hour of here, as in the grid, and what the proposal
  says itself (its hour there and «Zona») is under it (task 397).
- **Second time zone:** its hours sit on the lines of the first's from the moment it is added; both zones' offsets are
  those of the days in view (today's when today is), so the weeks between two changes of hour read right.
- **Shortcuts:** `T` today, `D` `W` `M` views, `1` to `9` N days, arrows or `J`/`K` previous and next, `N` or `/` palette,
  `Ctrl+Z` / `Ctrl+Shift+Z` undo and redo, `Delete` delete selection, `Ctrl+A` select visible, `[` sidebar, `Ctrl+,`
  settings, `?` help, `Esc` closes or cancels. After typing in an event's detail or in the palette,
  or a press inside them, `Delete` and `Backspace` do nothing outside a field (one key too many never deletes the event,
  task 216); a click on the event, or a key that moves on (`Esc`, `Tab`, an arrow, a shortcut with `Ctrl`), gives them back.
- **The events from the keyboard** (task 213): in every view they are one Tab stop (the selected one, the last one with the
  focus, or the first on screen). With the focus on one, ↑ and ↓ go over its day in time order, the all-day ones first;
  ← and → go to the nearest in time of the previous or next day that has any, and the view goes along at once, without
  animation. `Enter` or `Space` opens the detail with the focus in it, and `Esc` comes back to the event; `Ctrl`+`Space`
  adds or removes it from the selection and `Shift`+`Space` adds the range, as with a click. `Delete` deletes the one with
  the focus, or the selection when it is in it or holds several. Deleted, the nearest takes the focus. Its ring is in the text's colour (the accent's is the selection's). A click never leaves the focus on an event:
  the arrows then move the dates. A screen reader hears each whole, «Dentista, lunes, 22 de diciembre, de 10:00 a 11:15»,
  and the small month's days too («lunes, 22 de diciembre»).
- **Menus** take the focus on their chosen line or the first: the arrows, `Home` and `End` go over them, → and ← open and
  leave a menu inside, and `Esc` or a choice gives the focus back to the button (task 218). So do the right button's, in
  the sidebar, the tables, the pages' blocks, the maps and the Bandeja (task 221, `PointMenu`'s `focusBack`). A field saved with `Enter` keeps
  the focus, and so does the button or the choice that was used. Every field and control says its name to a screen reader.
- **Dialogs** (Settings, help, a calendar's properties, the palette, a series' question) take the focus when they open, keep
  `Tab` inside and give the focus back to where it was. The last one opened is on top, and `Esc` closes only that: a menu
  before its dialog, the palette before the Settings under it. The `Enter` that saved a field never answers the question it
  opens.
- **Dragging:** drag on empty space to create (default 15-minute snap, setting), drag a card to move, drag its top or
  bottom edge to resize. Edges follow the pointer in both axes, so dragging into the next or previous day's column
  makes an event cross midnight. All-day events move and resize by whole days, in the all-day row and in the month.
  Dragging between the two zones changes the kind (decided 2026-11-02): an event dropped on the all-day row becomes
  all day on the day under the pointer (as many days as it spanned); a bar dropped among the hours gets the time
  under the pointer with the default duration, on that day. The preview follows the pointer into the other zone.
  Dragging near the top or bottom edge auto-scrolls; half a second against the left or right one, the next day comes, and
  then one after another. A double click on an empty day of the month makes a whole-day event (task 218).
- **Where he has been, in Boni Calendar** (task 272, docs/datos.md §6.5; `WhereDetail.tsx`, `where.ts`): a lane at the left of
  each day of the grid, 11 px wide with several days in view and 132 px (84 on a phone) with one, and the events take the
  rest. A stay is a block of the text's colour at 18 %, of the accent's at 24 % once its place has a name; a trip, a 2 px
  line. With one day in view they say their name («Gimnasio», «Trayecto · 2,4 km») where 14 px are free; else the tooltip
  does, with the hours. One Tab stop per day, ↑ and ↓ between them. A click opens a dialog: day and hours, «Nombre del
  sitio» and «Convertir en evento» (title and calendar). «Dónde has estado», a row after the calendars with their same
  eye, hides it on that device. The month and the phone's week, a list, have no lane; nor does a calendar with nothing recorded.
- **Boni Calendar on a phone** (narrower than 640 px; task 218). In the bar, the detail, the menus and
  Settings what is touched is 48 px tall and text is 16 px (explanations, 14). The bar: the
  month in short, the view, «Hoy» and the two arrows, whole at 360 px. A tap anywhere on an event, its edges too, opens its
  detail: a sheet at the bottom, 60 % of the height at most, whose head stays in sight with «Cerrar» and is pulled down by
  its handle to close it, saving what was being typed. The grid moves so that the event is seen over the sheet, also past
  the end of the day. A long press on an event opens its menu, with «Seleccionar»: from then a tap adds an event or takes it
  out, and the bar at the bottom counts them, deletes them and ends it. Menus say no keys, and the calendars of «Mover a
  calendario» open inside theirs. Settings takes the screen, a section at a time under a tab each. The month's days show
  each event's title without its hour, «+N» is 28 px tall and the last week ends over the «+» button. A notice is one line
  across the screen with a button of 48 px, the whole corner of the hours opens the time zones, in Settings all choices are as
  wide as each other, and the help tells the gestures instead of the keys (task 224).
- **The week on a phone is a list of its days** (task 235; `WeekList.tsx`): seven columns there leave a letter per event. The
  date is at the left, in sight while its events pass; at its right, the whole-day events first and then by hour, each a
  card in its calendar's colour of at least 48 px, with its title at 16 px in up to two lines and under it its hours and its
  place. An event of several days is in each, with the bent arrow where it goes on, and one of a day or more says the days it
  begins and ends on («Mar 16 10:00–Jue 18 12:00», task 245); a day with none says «Sin eventos». It
  opens on today when today is in that week, and an event opened stays in sight over its sheet. A finger up and down
  scrolls, sideways goes to another week; a tap on the date opens that day with its hours; a long press on a day offers
  «Nuevo evento aquí», at 09:00. Nothing is dragged there: the day and the hour are changed in the detail. Turned wide it is
  the seven columns again, on the same week. The other views (day, N days, month) are as they were.
- **In the hand** (task 273): the drawer, the search and a calendar's colours are for fingers too (48 px; a day of the small
  month 40, a colour 36), and the search says no keys. Android's Back closes the thing on top, a menu and the drawer
  included, and only with nothing open leaves the app (`back.ts`). Over the hours the zone's name is read whole
  («GMT+5:30»), its «+» above it. On its side with the keyboard up, the detail being written stays in sight, over the bar.
  Wider than 640 px but under a finger (a phone on its side, a tablet; `.app.touch`, task 286) it keeps the computer's
  layout, the week's seven columns too, with these same sizes, a detail of 380 px, no keys said and the
  calendars to move an event to inside its menu; with little height
  the sidebar scrolls whole. If Android ends the process that draws the page, the app makes its window again when it is
  looked at instead of closing (`Renderer.kt`, in Boni too); after three times in two minutes it stops, and says what
  happens and what helps, over «Volver a abrir» (`Stopped.kt`, task 291).
- **Reminders** (like Notion Calendar): one list for timed events ("When it starts", 5/10/15/30 min, 1/2 h, 1 day before)
  and one for all-day events ("On the day at 09:00", "The day before at 09:00 / 18:00", "2 days before at 09:00"), chosen
  once for all the calendars in Settings → Reminders; by default none reminds. Under them only the calendars that are
  different («Distintos»), each with an ✕ that takes it back to the rest, and «Otro calendario» to add one: a calendar that
  follows the rest has no line there (task 380, D-134). A calendar's own are in its properties, each list with «Como
  todos» and what that is today; its menu's "Reminders…" opens them with the focus on the first. An external calendar has
  the same properties: name, address, colour, its copy and its reminders, saved as each is left; the form in Settings only
  adds one. **A setting that repeats thing by thing is done so: one value for all, the ones that differ, and what is of one
  thing in that thing's own properties.** An event's detail has a Reminders row:
  "Same as the calendar" with which ones under it, "No reminders", or its own list. The desktop app shows them as system notifications while it runs
  (a click brings the window up on that event; with Settings → Desktop → "Keep running in the background", on by
  default, closing the window leaves it in the system tray, and "Open at login" starts it there); the Android app as notifications even when closed (exact alarms; a tap
  opens the calendar on that event; it asks for the notification permission the first time there is something to remind).
  One that came due while the computer or the phone was off or asleep, or with the app closed, shows on coming back while its
  event has not ended, and never twice (task 278). A record linked to an external event, in a calendar with no reminders,
  keeps the external calendar's own (one it only has as all the calendars does not count over a «Sin avisos»): its «Same as the calendar» says them.
- **A new event is a draft until it has a title** (like Notion Calendar): however it is made (drag, double click, menu,
  the phone's button), the grid shows only its range, lightly tinted in its calendar's colour with no text, and its detail
  opens on the title (it looks like that from the first moment of the drag). It can be moved or resized with the detail
  still open. A title typed and then a click elsewhere is kept (no Enter needed: any press outside the detail first saves
  what is being typed). Closing the detail without a title (`Esc`, a click elsewhere, the close button, another
  selection) drops it with no undo step; with a title it becomes an ordinary
  event (and, with a server, an entry of its collection). One with something else written in it (a place, a
  description, reminders, a repetition, a property the person filled) is not dropped: it stays as «Sin título» (task
  209). So an entry without a title is made only when it holds something, and notes are never renamed.
- **Typing in a detail's field** (title, place, description, times, properties): Enter (not in a text of several lines)
  or leaving the field saves, `Esc` discards what was typed and closes the detail (a new event's first title is kept, as
  the event would go with it; a text over its limit stays, as said above). A change of the event from another device does
  not replace what is being typed; if that very field changed, saving over it says «También cambió en otro sitio», with
  «Deshacer» to bring the other value back.
  A text typed in one event is saved in it and never shows in the next one opened. Closing or reloading the window with
  a text being typed saves it too, as if its field were left.
- **Selection:** click selects one and opens its detail; `Shift`+click adds the range from the anchor in chronological
  order; `Ctrl`+click (also with `Shift`) adds or removes one event. Dragging one selected event moves all of them. Click on empty space
  or `Esc` clears. Several are chosen only of what can be changed: a proposal or an event of a read-only calendar stays out and
  a notice says so (task 224). While `Ctrl`/`Shift` is held the popover lets clicks through, except while typing in a field (`Shift`
  for a capital letter must not fade it).
- **An event's note opens** from its right-button menu and its detail («Abrir en Boni»), and with a double click in
  its peek. `Ctrl`+click selects (decided 2026-11-03: it should select it); from 2026-10-16 to then it opened the
  note like a link. Boni goes straight to that note, open or closed (task 169): while it loads, its
  place shows the wait (`.page-loading`), never the page that was open or the last one kept; Boni closed, the window
  takes the link before its first paint (`shell:take-launch`), so the last page kept is not painted first.
- **Series:** repeating an event creates one entry per occurrence (up to 12 months ahead; the server tops up open-ended
  series). The same "this / this and
  following / all" question applies; "all" on a deletion keeps the past notes (the dialog says so); marking a task done only
  changes that note; changing the repetition rule replaces the later notes with the ones the new rule makes. The server
  makes each note of a series once: the last ones deleted, in Boni too, or moved to an earlier day are not made again,
  and «This and following events» moved to another calendar ends the series in the one they leave (task 244).
  Under «Repetir», only «No se repite» ends a series: the repetition it has, picked again, changes nothing, and
  «Personalizado…» always opens its dialog. Changing only when it ends keeps the later events, with what was written in
  each (task 254). A series that ends, or ends sooner, says how many events went, with «Deshacer», as a deletion does
  (task 258).
- **Recurrence:** editing, moving or deleting an occurrence asks "Only this event / This and following events / All
  events" (cancel is always possible), or, with several chosen, "Only the selected events" and so on; the notice says how many
  went when a series is deleted (one with no end has no number). Several of one series dragged with «…and the following of
  their series» move it once, by the earliest (task 244). A repetition cannot end before its event starts (task 224). Changing the repetition rule itself applies to the whole series.
- **The same question in Boni** (task 390, D-143): deleting or changing a day of a repeated event from a table, its page,
  its panel, «Hoy» or the phone asks it with the calendar's words (`SeriesDialog.tsx`), under the event's name and day. The
  first answer has the focus; Esc, the ✕ or a press outside leaves everything as it was, also the cell just written. With
  several rows chosen it asks once for all of them. On the phone it comes from the bottom. One notice says what went, with
  one «Deshacer». The done box, the row's own text, «Mover a» and an event that does
  not repeat ask nothing.
- **Every second Tuesday** (task 306): beside «Cada mes», «Repetir» offers the weekday of the month by the
  event's own day: «Cada mes, el segundo martes», and «el último martes» when it is the last one (a fifth one only as
  the last). In the dialog, «Cae» chooses among the same for a repetition by months. One of these put on another day goes
  on by the weekday and the week of that day, and one that is «the day after the second Tuesday» (another zone's clock)
  says so and is kept. In the detail the repetition is read whole, on two lines where one is not enough (the phone).
- **Several days of the month** (task 365, D-116): under «Cae» there are two more, «varios martes» and «varios días». The
  chosen one opens its buttons under it: «1.º» to «4.º» and «Último», or a grid of the numbers, seven to a row, and
  «Último» (36 px under a finger). The event's own day is on and cannot be taken off; a line under them says so, and that
  a month without a 29th, 30th or 31st skips it. It reads «Cada mes, el segundo y el cuarto martes». The event put on
  another day takes the others with it («el segundo y el cuarto miércoles»).
- **Tasks:** an event can be switched to Task in the detail or the context menu; tasks show a checkbox in the card,
  also a task of the whole day (its bar in the week's all-day row and in the month) and a month chip, where the box
  takes the place of the colour dot; a click on the box marks it done or not (task 44). A
  calendar offers this only if its view maps a task column: a checkbox column (empty = event, unchecked = open task,
  checked = done) or a status column with chosen done states. Calendars without one show no Event / Task controls.
- **«Marcar como hecho»** (task 421, D-173), in a calendar's properties, with a server: a line says it is for the whole
  collection and for Boni too. «Casilla» is a select: «No se marcan», the collection's checkboxes and «Casilla nueva»,
  which makes one called «Hecha». With a box chosen there are two rows of pills under it: «Cuáles son tareas» («Todas»: an
  unticked one is still to do; «Solo algunas»: each one is an event or a task) and «Una vez hecha» («Tachada», «Atenuada»:
  faded and not struck; «Igual»: only its box says it). Each choice is saved at once. A box that the mother collection
  gives is shown disabled, with where it is chosen. How a done one looks is the same in the grid, the month, the phone's
  week, Boni's «Hoy», Inicio and the lists (also a list view that goes by the box that means done; a calendar over several collections paints the look of the one its tasks are
  made in; a guest of a shared collection still sees them struck; the class `look-dim` or `look-plain` beside `done`); the date and the hours stay
  disabled there, and a line says they are chosen on the collection's page in Boni.
- **Read-only calendars** can be selected but not edited or dragged: their detail shows every field disabled, and
  `Delete` on them only says "Read-only calendar" (no scope question).
- **Calendars** (the sidebar's first group, «Calendarios», whatever account the definitions carry; decided 2026-11-02,
  D-23): every collection of Boni with a day is a candidate (its `date` or `start` role, docs/clases.md §6). «+ Añadir
  calendario» under the group opens a menu of the candidates (name and count; «Ninguna colección con fecha» when none
  is left) and one click makes the collection a calendar with its title, its day and the first free colour of the
  palette (its roles give the times, the end and the task box). «Quitar calendario» in a calendar's properties takes
  the calendar away, never its records, and a toast's «Deshacer» or adding it again brings it back with its colour and its split. Only with a server (the invented calendar
  of the tests has no collections to offer), and also with no calendar at all: the first is added there, and the account's external
  calendars show meanwhile (task 338). One with dates and none chosen as its day is offered too: with one date it is
  added by it, and with several the menu asks which (task 421, D-173). **A collection of tasks that is no calendar** (it has its done box and at least one task) is
  offered under the calendars, one at a time, in a box with a `--line` border: ««Tareas» no está en el calendario» with
  «Añadir», which does the same as the menu, and a cross, «Ahora no», that puts it away on this device; with no day
  chosen, «Añadir» goes by its only date, or there is a button for each of them (D-173). It is never added by itself, and one taken away with «Quitar
  calendario» is not offered again (task 236). A definition can be **split by a field** (D-24; «Separar por» in its properties: the
  collection's lists and single relations, or «Ninguno»): the sidebar shows it as a folded row with its name and the
  field («Agenda · por área») and one calendar per value inside, indented, each with its colour and eye, plus «Sin
  área» while some record or proposal has no value. The folded row is the definition's, like a folder: its own gear opens the
  definition's properties (its name, «Separar por», «Calendarios por área» with a row of swatches per calendar,
  the mapping, «Quitar calendario», which takes the whole definition) and its eye shows or hides every calendar
  inside at once. A calendar inside has its own gear and properties: its colour, its own «Separar por» (any field
  no node above uses: a value split again is a node of its own, with the values found among its records, nested as
  deep as wanted; decided 2026-11-02: as many subcalendars as wanted), and «Ajustes de Agenda» to the
  definition's. A colour chosen anywhere is kept by the server, for a whole calendar too. The colour is always the
  swatches row: a calendar's own, or one per calendar a split made (a colour by a field without splitting was built
  and taken out the same day, 2026-11-03: there is to be one way, «Separar por» and the swatches). While the server
  sends the calendar back after a change of the split or of a colour (seconds on the NAS), the select is disabled
  and «Guardando…» shows beside it; the name and the properties say it beside what is saving and stay in use (a name saved
  by clicking the next control never loses that click). Until it is saved only this screen shows a change; the sidebar and
  the events follow when it is. One the server refuses or does not answer goes back to what it has, with a toast («Nombre
  repetido», «Se cambia en Boni», «No se pudo guardar: se ha recargado»). With a server, what is the collection's is shown disabled, as it is
  changed on its page in Boni: the day, the times and the tasks of «Vista de calendario», and the name, the type and the
  options of a property it has a column for (that one can still be taken out). There a name takes 80 characters (its field
  takes no more); Enter, `Tab` or a click elsewhere, also outside the dialog, saves it, and `Esc` closes the dialog without
  what was being typed. A name that replaces another one given meanwhile in another tab or device says which: «También
  cambió en otro sitio: se llamaba «Clases»» (task 215). These changes have no Undo: `Ctrl+Z` is the events'. Under a finger (the phone's drawer), the row buttons are always visible and
  36 px wide, the rows 40 px tall.
- **External calendars** (Settings → External calendars, or "Add external calendar" under the sidebar's calendars):
  other services' calendars (Google Calendar...) by their iCal address, read-only, in their own sidebar group with
  colour and eye like any other. Each row in Settings shows how many events came and when, or why the download
  failed (refresh, edit, remove next to it); the sidebar has a warning beside its name that leads there. The reason is in
  words («no se encuentra example.com»), never a code (`problems.ts`, task 218). The last copy shows without a connection, and when the service
  fails or answers something that is no calendar (task 278); they are downloaded anew when
  the app opens, every ten minutes while it is open, and when its window comes back after five minutes away (the
  desktop window hides in the tray); a calendar's context menu has «Actualizar» and the state of its copy (task 60).
  The address of a private calendar is a secret: it stays on the device or in the account,
  encrypted. A repetition the app cannot repeat (e.g. "second and fourth Tuesday") shows once and Settings says how many.
  An account takes 50 of them, with names of 200 characters and addresses of 2000: the form says the limit that is
  passed, under its field, and does not save; when the server refuses the list all the same, a toast says that the
  calendars are only on this device (task 216). «Añadir» can always be pressed and says what is missing; where to find the
  address is folded under one line; «Quitar» has «Deshacer» (task 224). A description that comes as HTML is shown as its
  plain text, with its lines and its links' addresses (`plainText.ts`).
- **Data from a server** (the screen to sign in; once in, Settings → Data): address (a missing `https://` is added),
  user, password, and this device's name, filled in with the phone's model (Android), «navegador» or «Escritorio», or the one it logged in with last (task 329: two of one name are one device for the server); «Conectar» says what is missing and goes to its field, or why it did not connect and what to look at; the device keeps only a session token. The calendar opens on the last copy kept on the device, then follows the
  server live; Settings says "Live", "Offline: showing the last copy" or "The session ended: log in again". When the server
  writes, the gestures change its entries, also offline: changes show at once and wait on the device until the connection
  is back, and then go by themselves. While it is cut (for over a second), or changes could not be sent, a muted line under
  the month says so: «Sin conexión · 2 cambios por enviar»; Settings adds the count to its state (task 215). A value its
  property cannot keep goes back to what it was and a toast says it: «No se guardó «seis»: no vale para «Créditos»»
  (several at once: «No se guardó lo escrito en: Créditos, Enlace»). A change the server refuses (the entry changed elsewhere) shows a conflict toast and the server's copy; only
  that change is dropped, the others waiting with it are sent, in order, and removing what another device already
  removed is no conflict (task 209). A later change of the same entry, made on top of the refused one, is refused with
  it, so it never passes over what the other device wrote; a deletion undone leaves the entry as it was, out of the
  trash. A read-only server sends its calendars read-only. External calendars and the
  shared preferences (language, clock, first day, second timezone, week numbers, default duration, snap) belong to the
  account: every device shows the same, changes reach the others live, and the server downloads the calendars (the form
  to add one says so). Theme, density and timezone stay per device. The first time a device joins, its own
  external calendars join the account's, with a toast saying how many. «Cerrar sesión» takes the account's external
  calendars and their copies off the device; an account that logs in where another one was starts with only its own,
  and nothing of the other one is sent to it, also when the other's first sync failed half-way or another tab still
  shows the other's calendars (task 209). Logging out without a connection still takes them off, and a change to them
  or to the account's preferences not yet sent is said lost: «Sesión cerrada sin conexión: los cambios de la cuenta
  que faltaban por enviar (calendarios externos, preferencias) no se han guardado». The device's own calendars that no
  account ever got stay on it. A server that does not answer holds the logout ten seconds at most. Another tab open
  on that account, or a device whose session is closed from elsewhere or ends, shows nothing of it: the grid is empty under
  «La sesión ha terminado: vuelve a iniciarla» and «Abrir ajustes», and the device's copy goes too (task 328). What was
  being typed and what was not sent wait there, unseen, and go when that account signs in again; a text over its limit
  is saved as far as it fits. Its external calendars are not listed either: with a change to them still to be sent,
  Settings says «Los de tu cuenta vuelven cuando inicies sesión otra vez.», and otherwise one added then is the device's
  own and joins the account's. Logging out can not be undone: logging in again brings the account's calendars. A device
  that logged out with an
  app from before this forgets the external calendars it kept when the app starts, and a toast says it.
- **Nobody signed in** (`SignIn.tsx`, task 360, A-64): on a device's first start and after «Cerrar sesión» there is only the
  way in, in the middle of the window: «Boni Calendar», «Entra en tu cuenta para ver tu calendario», the same form as
  Settings and the language, which whoever cannot read the screen needs first. No calendar, invented or the device's
  own, is drawn or downloaded, and no shortcut opens anything; the device's own external calendars wait and join the account's.
  A toast about what logging out lost still shows. Signing in shows the account's calendar at once, empty until it comes.
- **An event deleted elsewhere while its detail is open** closes it, and a toast says so («“Reunión” se borró en otro
  sitio») with «Conservar», which makes it again with what was typed in it (of a repetition, that occurrence, as an event of its own), and a cross
  to let it go. It waits for one of
  the two; another toast shows first and gives it its place back (task 216).
- **«Todo el día» unticked** gives the event the last hours it had, on the day it is on now; the device
  remembers them until the app is closed (then, or with none, 9:00 and the default length; task 216).
- **An event over the hour that spring's clock change skips** is moved by that hour and keeps its length: 2:30 to
  3:30 is, in Spain, 3:30 to 4:30 that day, in the grid, in quick create and in its preview (task 216).
- **A repeated event being typed as the window closes** (task 215): what was typed is kept, and when the calendar opens
  the detail is open on that event with the same question («¿A cuáles afecta el cambio?»), under «Al cerrar quedó sin
  guardar: «…»» (three lines at most). «Cancelar» lets it go. If the event is deleted meanwhile, its toast
  offers it back («Conservar») with that text, or says what was not saved where there is no copy of it.
- «Lugar» shows only in a calendar with a place for it, as «Descripción» does (task 215).
- Every edit is optimistic and undoable; one gesture is one undo step, and one that ends where it began is none. Undo and redo
  leave the detail open on its event (task 224). In Boni Calendar undo and redo change only what
  that gesture changed: what arrived from elsewhere since stays, also a value it changed that changed again there. A
  change the server refused leaves no step to undo (task 209).
- **What is typed in Boni is never lost by closing it** (task 100, D-65): a page's text and name, a note's text,
  title and properties, and the draft to Boni are there when the app opens again, however quickly it was closed (the
  window, «Salir», the system's log-out). A title or a property being typed is saved as the window goes, as if it
  were left. Without a connection, or with a server that fails (5xx), what is typed stays on the screen and on the device: one toast says «Sin conexión:
  lo escrito queda en este equipo y se guardará al volver la red», the page or note opens with it on that device
  (offline too), and it reaches the server when the app opens again or as the server is reached again.
  In a browser with no room left for it, the toast is «Lo escrito no cabe en este navegador: no cierres esta pestaña hasta
  que se guarde» (task 267). Nothing returns to the server's version. Quitting waits a second at most for answers in flight. A write the server
  keeps failing (5xx to five resends in a row, at the start and each minute; the saves made while typing do not count)
  gets a second toast, once, naming it: «El servidor no guarda «Reunión»: queda en este equipo» (no name at hand: «El
  servidor no guarda lo escrito: queda en este equipo»); from then on it is tried once an hour and at every start,
  never every minute, and stays on the screen and on the device (task 106, D-68). These notices, and the line under the
  name of a page the server refused, offer «Reintentar» when the server is there (task 220); without a connection
  what is kept goes by itself. With the session over nothing typed
  is lost either: it stays and goes once signed in again, never as another account's. A value the server refuses is
  the only one lost of what was kept with it, and one toast says so (task 211). Writing the same note from somewhere else (the peek, ticking it in «Hoy») never drops what was typed there.
  On the phone the same holds with the app hidden or ended by the system: what was left unsent reaches the server once
  there is a network, even if Boni is not opened again (a new page first, then what was typed in it), and coming back
  to the app never sends again what went meanwhile (task 109, D-70). A page changed on another device meanwhile is not
  written over: what was typed stays on the phone and is merged when Boni opens (task 209).

## 4b. Quality (learned 2026-10-21)
Distilled from pbakaus/impeccable (Apache 2.0) and emilkowalski/skills (MIT) at the owner's request; the general version for
any interface is the vault note `wiki/temas/diseno-de-interfaces.md`. Here, what it means for Boni.

- **Boni is an "operate" product:** someone doing a task. Familiar controls, one family of type, a tight scale, colour for
  state and selection only, the same vocabulary on every screen. Character lives in details, never in invented controls.
- **Cognitive load:** at most about four visible choices per decision; more go behind a select or a closed group with its
  summary. Groups of four or fewer. Where you are is always marked. No ids or keys in front of the user ("imap" → "un
  buzón de correo (IMAP)").
- **States:** every control has normal, hover, keyboard focus, pressed, disabled, loading, error and empty. An empty
  list says what to do next.
- **Counts:** a translation key with a count has a `.one` form when "1 …" reads wrong ("1 elemento", "1 correo"); both
  translators use it. Never "(s)". Four-digit numbers stay unseparated in Spanish (1284), as Spanish usage has it.
- **Motion:**
  - Whether to animate depends on how often it is seen: keyboard actions and things done many times a day are never
    animated; occasional ones (a panel, a toast) get a short transition.
  - Easing `var(--ease-out)` (`cubic-bezier(0.23, 1, 0.32, 1)`) for what enters, leaves or answers a press; never
    ease-in. 100-160 ms for a press, 150-250 ms for a menu, at most 300 ms for a panel; exits faster than entries.
  - Never from `scale(0)` (from 0.95 with opacity); menus grow from their trigger; transitions, not keyframes, for
    anything that can be interrupted; only `transform` and `opacity`; never `transition: all`. An entry animation
    fills **backwards**, never forwards or both: a transform kept after it makes the element the containing block of
    the fixed menus inside, which then open far from the pointer (2026-11-03, task 39: 252 px off in a table).
  - Buttons (`.btn`, `.pill`, the ↗ of a list line) answer a pointer press with `scale(0.97)` in 120 ms.
  - **What enters, rises** (decided 2026-11-02: pleasant animations, as Apple's): a request, each block of an
    answer, a question card, the side panel (12 px from the right) and a toast come into place from 6 px below with
    their opacity, in 200-240 ms with `var(--ease-out)`; a list's sections follow each other 50 ms apart, four at
    most. The same rule, everywhere else (task 28, 2026-11-03; I-14): what the main area shows (a page, a record,
    a table; the same node rises again when another page takes its place), each card of the inbox (50 ms apart,
    four at most), a dialog, the pane of Settings when its tab changes, and a screen of the phone. Menus and
    popovers grow from their trigger (from 0.95 with opacity, 160 ms). The phone's sheets keep sliding up from the
    bottom, as the platform's do. Nothing animates on every keystroke or on hover beyond colour and a 1 px lift. References read for it:
    Apple's HIG «Motion» (purposeful, it communicates, optional with Reduce Motion, never on frequent interactions,
    nothing at the edge of the field of view) and Material 3's scale (about 200 ms for a control, 250-400 ms for
    something entering, decelerate curves for entries).
  - **"Reduce motion"** (`prefers-reduced-motion`) is respected in both apps: transitions and animations collapse, and the
    calendar's viewport lands jumps and zooms at once (its smoothing time drops to 1 ms).
- **Waiting** (decided 2026-11-03: in general, an animation or some sign that the system is loading something;
  I-15). What the guidelines say, and what Boni takes from them:
  - Nielsen Norman Group, «Response Times: The 3 Important Limits» and «Progress Indicators Make a Slow System Less
    Insufferable»: 0.1 s feels instant, 1 s keeps the flow of thought, 10 s is the limit of attention; under 1 s no
    feedback is needed; a looped animation for 2–10 s; a percent-done, or the amount done, past 10 s; feedback matters
    most when the time varies; a flash is worse than nothing (display inertia).
  - Material Design 3, «Progress indicators»: nothing under 200 ms; a loading indicator from 200 ms to 5 s; a progress
    indicator over 5 s; one indicator for a group, on the top edge of the page or container, never one per item; linear
    on an edge, circular centred where the content will appear; the same variant everywhere.
  - Apple HIG, «Progress indicators» and «Loading»: show the screen at once with placeholders and let the content
    arrive; prefer determinate when the duration is known and switch to it when it becomes known; keep the indicator
    moving (a stationary one reads as frozen); one consistent place; a label only when it adds something («loading»
    adds nothing); let people halt what can be halted.
  - Boni: **the line at the top** (`.wait-line`, the top edge of the top bar, or of the phone's screen): a thin accent
    segment sliding along the width while anything is in flight (a request of either app to the server or to a model,
    the calendar's connection and the calendar itself coming); it shows after 250 ms and stays at least 500 ms; one
    line for everything, never one per element. **In place**, what is loading keeps its room with the pulsing
    placeholder (`.page-loading`; `.short` in a section of Settings) and no word says «Cargando»; a control that
    saves disables itself and says «Guardando…» (the calendar's properties) or shows its busy state (the inbox's
    buttons). **Long waits** (a model's turn, the mailbox's check) say what is happening as it happens (the
    conversation's live steps; «Comprobando…» with its count) and can be stopped («Parar»). **"Reduce motion"** keeps
    the line and the placeholders but stops their motion. A wait never ends in silence: an error replaces it with its
    state (a toast, «Sin conexión»). **What comes after the first load** (`components/Later.tsx`, task 225): the editors
    of automations and the diagrams are one file apart, asked for when the app is idle; opened before, their place
    pulses, and one that cannot be read says so with «Reintentar».
  - **Without a connection** (task 220). One place knows whether the server can be reached (`core/reach.ts`): the
    network's events and a request that failed raise the doubt and a small question to the server settles it, so one
    address that fails alone, a slow server (below) or one that answers with an error is never «Sin conexión». While it
    cannot be reached the top bar says «Sin conexión», in the browser too and on every screen of the phone, and the server is asked
    every 3 s. What could not load says so in its place (`LoadFailed.tsx`: a page and a collection with their name, a
    row, a page's table, the sections of Ajustes, «Buscar», the Bandeja, the conversations, «Registro»; task 225): «Sin
    conexión», the bar's own words, or as the start of what it adds («Sin conexión: …»), «El servidor no respondió
    en 30 s» or «No se pudo cargar», with «Reintentar»; it asks again by itself when the server is back. Never another
    cause («El agente está apagado…» only when the server says it), nor «Sin resultados». A page already seen
    opens as the device has it (this window's, or the last one opened), is written in as usual and is read again when the
    server is back. In a browser a row made or deleted is not kept for later: «Sin conexión: no se ha hecho nada».
  - **What is kept on the device** (task 284, D-104; the desktop app and Android, never a browser). Without the server, a
    collection, a row, a page, a page's tables and figures and «Buscar» come from the device's copy. One quiet line under the
    top bar says it once for the screen: «Guardado en este equipo hoy, 18:40» with «Reintentar» (`KeptNote.tsx`); «Buscar»
    says it at its foot. What is not in the copy says «No está en este equipo» in its place, with «Reintentar», never an empty
    table nor a figure of what is there; «Buscar» adds «Sin Recetas, Conversaciones: no está en este equipo» (what was said to Boni is
    never in the copy, task 333). The line goes as the server answers, and what was read from the copy is read again.
    With the server there and slow (task 322, D-110), what is kept is drawn where nothing was yet after 40 ms, with no line
    nor mark, and the server's takes its place without moving anything that did not change: no fade, no placeholder in
    between, and never under a cell being written in.
  - **What waits to be sent** (task 305, D-106; `Waits.tsx`). Where there is a copy, a row is made, changed and deleted without
    the server as with it, «Deshacer» too, and the bar counts it: «Sin conexión · 3 cambios por enviar», on the phone «3
    cambios por enviar» beside the icon. Pressed, it opens the list (a sheet on the phone, its buttons 44 px): one line for
    each page or row, its name over what changed, muted («Nueva en Libros», «Borrada», «Fecha, Texto»), with «Copiar lo escrito»
    and «Descartar», which asks «Pulsa otra vez»; of a deleted one, «No borrarla». What the server refused says why in
    `--now` («No enviado: la colección está en la papelera»), with «Restaurar» when what is in its way is in the trash, and
    it alone keeps the button in the bar once the server is back («1 cambio por enviar»). Back, nothing has to be done: one
    toast when all has gone, «Enviados 12 cambios», or «Enviados 12 cambios · 2 en la Bandeja» with «Ver». A row moved
    elsewhere says what of it did not go in in the notice of a tab that is behind: «No enviado: la fila está ahora en Evento».
    A value of a list is always said by its name, also when the list lost it.
    Signing out with something to send asks first: «Quedan 3 cambios por enviar», with where they stay; the expenses that
    wait count too (task 343).
  - **A tab that is behind** (task 211). What is typed over something deleted or changed elsewhere (another tab, Boni
    Calendar) is never lost nor written over it. One line for each, in its own room under the top bar (`.stale-notice`),
    stands until the person decides: «Página en la papelera · Notas» or «Fila borrada · Rayuela» with «Restaurar» (back
    from the trash with what was typed in it), and «Cambiado en otro sitio · Páginas: 612» with «Sobrescribir»; the cell
    shows its new value and its editor opens with what was typed. A column deleted meanwhile says «Columna borrada ·
    Páginas: 612» with «Restaurar»: the column comes back with its values and what was typed (task 217). «Descartar»
    («×») lets go of it; of a page or a row with something typed, pressed twice («¿Perder lo escrito? Pulsa otra vez»).
    **Deleted for good** (task 244), it says «Página borrada para siempre» or «Fila borrada para siempre», with no
    «Restaurar»: «Guardar como página nueva», and of a row «Copiar lo escrito» (each property by its name, then its
    text). «Restaurar» in «Papelera» saves what was typed meanwhile too. An open table shows
    what changes elsewhere within 4 s (and as the window comes back), never while a cell is being written in. So do a
    page's numbers, bars and charts, its blocks fed by an automation and the list of what one counts, open beside it
    (task 279; `core/screenReads.ts`, `components/useOnScreen.ts`), with no sign that they are asked: no spinner, no
    word, no movement but the new value's; when that fails they keep what they had, say nothing and ask again later, further apart
    each time. The field being written in stays at the same height on the screen, with its caret, whatever grows or shrinks above it; with words
    of a figure or a list selected, nothing changes until they are let go.
    **The rest is learnt as the window comes back to the front** (task 220): one question says whether anything changed
    since, and only then the names of pages and collections, what is new or deleted, «Recientes», «Papelera» and the
    open page or row are read again; never over what is being typed (an open page is joined by its blocks). What is
    open and was deleted elsewhere says so in this same line, with nothing typed too, until it is left; a page or a row
    opened after that says «Página en la papelera» or «Fila borrada» in a toast and leaves what was open.
    The cells of the notice are kept on the device until decided, also when «Sobrescribir» is refused. In a browser,
    closing or loading the page again asks first while something typed is kept nowhere (`core/leaving.ts`): a form's
    panel, a cell that does not read, an automation changed elsewhere, a proposal being corrected, a file still going up
    (task 274: a table's, the conversation's or one pasted into a text).
  - **Over a limit** (task 217). No field cuts in silence. A paste or a drop that does not fit in a field with a limit
    says «Texto cortado: aquí caben 120 caracteres» in a toast (`core/cutPaste.ts`, one listener for every field, now
    and later). Where cutting would lose what was meant (a message to Boni, 8,000; a note, 1,000,000; a collection's
    name in «Mis datos», 80) nothing is cut: how long it is stands beside the field («8509 de 8000 caracteres»,
    `OverLimit.tsx`), what is there is kept and it is sent once it fits; in a browser, a reload with a note like that asks first. The server refuses a name over 80 characters,
    never cuts it, and takes two names that differ only in capitals or accents as the same one («Categorias»,
    «Categorías»; an «ñ» is a letter of its own). What it finds too large as a whole (a page over 8 MB) it answers so,
    and the page says «Sin guardar: la página pasa de 8 MB»: what was typed stays here, with no «Reintentar», and it is
    sent again when it changes, not each minute (task 223).
  - **A slow server** (task 175, I-44; decided 2026-11-30, after the app took 30 seconds processing to open). A request that
    answers in under a second (a read, a save, a page) and has not answered after **5 s** shows one notice, centred
    under the top bar (on the phone, under its bar), over the content so nothing moves: «Servidor lento · 12 s» and
    under it «La app sigue disponible». The seconds count from the oldest slow request; one notice for any number of
    them; it stays 2 s at least, then goes by itself when the last answers. A request cut at its limit (30 s; the
    hosts' `requestTimeout`, `timeoutFor`, `Paths.timeoutMs`) turns it into «Tiempo de espera agotado» / «El servidor
    no respondió en 30 s», with a «×», for 10 s; the place that asked says «El servidor no respondió en 30 s», not
    «Sin conexión» (a chart: «Tiempo de espera agotado · datos de hoy, 14:30»; a page's data block: «… · últimos datos guardados»; what falls
    back to the device, the offline queue, still says «Sin conexión»). Long work that shows its own
    progress never raises it: a turn of the conversation, a page's button, an automation run or tried, the
    mailbox's check, review and reread, the models' evaluation, the server's measures, «Comprobar registro» (up to 180 s,
    as a turn: task 263), anything sent with `live`. Taken from: Nielsen
    Norman Group (10 s is the limit of attention; feedback matters most when the time varies; a flash is worse than
    nothing), Material 3 (past 5 s, more than a moving line), Apple HIG (an indicator that stands still reads as
    frozen: the seconds move), web.dev's offline UX guidance (say the state and what can still be done) and the
    «stalled» state of search UIs, apart from error and success. Boni departs from Gmail's «Still loading…»: it names
    the server, so a slow answer is not read as the app hanging. The same in the desktop app, the browser and Boni
    Android (its WebView runs this app).
  - **A server out of reach is not a slow one** (task 353, I-51; on the phone). Behind a VPN, airplane mode or no signal refuses
    nothing: requests are left waiting. One with no answer after 1 s makes the app ask whether the server is there, and if
    it is not, the bar says «Sin conexión» and what the device has is shown, before «Servidor lento» would come (with a
    network that is there but takes nothing, that notice may be seen for a moment first); with
    «Sin conexión» in the bar that notice is not shown. A new row opens to be written half a second after it is asked
    for, answered or not, and waits as any other change («1 cambio por enviar»). On a device with no copy nothing is
    made and a toast says it: «Sin conexión: no se ha hecho nada». A form's lists (an expense's categories) are kept on
    the device, so it can be filled in with the app opened without network.
  - **When the server fails or refuses** and gives no words for a person, the app has them: «No se ha podido: el servidor de
    Boni ha fallado» or «…no lo ha aceptado», never a code nor a piece of a proxy's page. What was saved or deleted is
    shown done though the list could not be read again after it (D-159).
- **A part that failed** (task 330, I-50; `components/Part.tsx` of each app). A fault in the code that draws a part
  takes only that part: a page's block, a table, a row's panel and each of its properties, a field of a form, an
  editor, a card of the Bandeja, a dialog, the calendar's view, its detail and each property of it. In its place, a
  quiet box with a line round it (`.fault`): «Esta parte ha fallado» and «Volver a intentar»; the buttons are 44 px on
  the phone. What lies over the screen (a dialog, a panel) says it over the screen too, with the focus on «Volver a
  intentar», «Cerrar» beside it and Esc closing it; closed, the focus goes back to where it was. It says no cause nor
  code: that goes to the page's errors. What has no place of its own on the screen (a light, a menu, Boni's circle, a
  notice) goes without a word and is back with what is shown next. A file of the app that could not be read is not a
  fault: it goes on saying «Reintentar» (I-15). Tried again, the focus stays where the part was; it tries by itself
  when what it shows is another (the next row, another week). What is written is kept above the part that draws it
  (the store, a form), so it is still there; what is in no store keeps it with `useKept` in Boni, and Boni Calendar's
  fields save it as if they had been left. In Boni Calendar the detail stays in sight although the view under it
  failed. Above every part, or when the app cannot start, the whole window says «Algo ha fallado y Boni no puede
  seguir.» with «Volver a cargar» (`.stopped`), never a blank one; inside another app's page only the calendar is made
  again. **A new piece of a screen gets its `Part`** where the rest can go on without it.
- **Surfaces nobody draws:** text selection in the accent's soft tint (`::selection`), a visible focus ring
  (2 px on a field as on a button; a page's name only when Tab brings the focus to it, until a key or a press; a table's
  cell draws its own, whole and inside its edge, whatever kind it holds, and so do the buttons of a table, whose box would
  cut it, task 242), styled scrollbars, tabular numerals in
  figures.
- **Chosen and focused never look the same** (Boni, task 221): what is chosen in a segmented control, a chip or a list is
  a tint of the accent (`--chosen`) with no frame of its own, a chosen colour has a dot inside; the keyboard's focus is a
  2 px frame in the text's colour (`--focus`), as in the calendar. A control with both has the tint and the frame.
- **On the accent** (Boni) text and icons are `--on-accent`: dark in the dark theme (6 to 1), white in the light one.
  Never a white written by hand.
- **The theme is there from the first paint** (Boni): `public/theme-first.js` sets it before the page is drawn, from what
  `theme.ts` kept last time.
- **Copy:** a button names its action; an error says what happened and how to fix it, never a code.
- **Worst realistic data:** `e2e-boni/worst-case.spec.ts` fills Settings and the inbox with long hyphenated accented
  names, a 70-character address, one-letter values, counts of 1 and of thousands, a long collection name, through the
  fake server; every section with its groups open must fit. (It found the guide's rule select overflowing with a long
  collection name: a select in a row of controls now shrinks and ellipsizes.)
- **Review before a PR that changes a screen:** look at the screenshot as a first-time user (does every word make sense?
  what do I do on an empty screen?) and as a daily user (keyboard? how many clicks for the main task?); Nielsen's ten
  heuristics and the cognitive-load list; the worst-case data.

## 5. Language and copy
Spanish first, English second, all through `src/i18n.ts` (no hard-coded text). The UI uses proper Spanish with accents
(the "no accents" rule belongs to generated vault notes and chat, not to the product). Labels are short and imperative;
dates put the day first and the month as a word, small in Spanish (`Mié 17 sept ’25`, `Wed 17 Sep ’25`; the year whole when
it is not this one: `Lun 1 ene 1900`), a moment is `17 sept 2025, 18:44`, and twelve hours are `6:44 p. m.` and `6:44 PM`,
never broken over two lines (`dateText.ts`, task 224); durations are `45min`, `1h`, `1h 15min` in both apps, with no zeros.

**One order and one search for records** (task 309; `core/sameEverywhere.test.ts` has the cases). A table's rows, its
groups, the phone's list, a chart by name and what an automation sorts (task 335) put words as a dictionary has them
(`compareWords` of `packages/entities`): capitals and accents aside, «ñ» after «n», «Tema 2» before «Tema 10». A table's search and the phone's list's find the rows with every word typed, in any
order, in any of their cells (`foundRows`): «ana cena» finds «Cena de Navidad» with «Ana». The conversations' search and
the pickers of a question and of a relation look for the words the same way.

**One format per language** (task 221): money, numbers and dates are written by `core/format.ts` in tables, charts,
figures and records alike («1.234,50 €» in Spanish, «€1,234.50» in English, thousands always grouped), and change with
the language, with no reload. A day is «7 ene 2027», an instant «7 ene 2027, 09:05» (the hour always in two figures,
never ISO); a list of what happened leaves out this year's year («21 dic, 18:11»), and only today's heading says the
day in full («Lunes, 21 de diciembre»; task 223). Only a plain number in a cell that can be typed in has no thousands, so it reads back the
same (task 219); in Boni's own tables, which nobody types in, it has them, and so do the numbers of Boni's answers,
whose amounts are money and never as they are stored (task 309). There a number that is a name stays as it is (a chart's
label, a group's heading, an option), and so does a year, never «2.026»: told by its column's kind and name, the numbers
beside it or a unit; with nothing known, a whole number from 1900 to 2099 (`core/years.ts`). Amounts shown together (a bar list, a
chart's values, a legend's percentages) have the same decimals, a duration is said in hours and minutes, as in a cell («36h», «1h 30min»), and a
value axis uses the language's short form («2,5 mil», «1 M»; «2.5K», «1M» in English) (task 223). **Boni's own names** (its pages, collections, columns, options, blocks and automations)
are said in the app's language by the app (`core/ownNames.ts`, texts «own.…»), never rewritten in the store; what the
user named or renamed keeps his name, and a block made in English is born with its English name (task 225). A **moment**
is `moment()` where the app says when («Hoy, 21:40», else «21 dic, 21:40», with its year when it is not this one: the month in letters, never «21/12/26»;
task 225). A browser's other tabs follow the language and the theme chosen in one. What Boni writes on its own (a notice, «Nueva colección», «Título») is in the
account's language, which the app tells the server.

**Names in one or two words, as a person says them** (decided 2026-11-01: long phrases such as "Lo que
ve la IA" read oddly and sound machine-generated). A place, a tab, a section, a column or
a mode is named with a word or two («Privacidad», «Calendario», «Dinero», «Conciliación»), never with a phrase that
explains it.

**No explanations in the app** (decided 2026-11-02, raised several times: explanations inside the app are
redundant, get in the way and sound machine-generated; the one that triggered it: «Solo lectura: es lo que
llegó.» on a mail). A screen shows the thing and its state, never a sentence saying what the thing is, what Boni does
with it or what Boni learns from it. A state is a word or a number («Apagado por Boni el 3 nov», «2 decisiones»); a
setting may have one short line under it saying its effect, nothing more; a tooltip on a button is fine. What needs
explaining goes in the docs, not on the screen. The last ones removed (2026-11-02): «Solo lectura: es lo que llegó» under a mail and «Boni nunca te pedirá una
contraseña ni un código aquí» under a question.

**A state, a label or a button says the established software term** (decided 2026-11-18, task 153: no
conversational phrases such as "Ya no vale"; a term such as "Ejecución abortada" instead). A noun or a participle,
never conversation: «Caducada», not «Ya no vale»; «Completada», not «Bien»; «En cola», not «En cola, detrás de otra»;
«Manual» and «Programada», not «Iniciada por ti» and «A su hora»; «Sin cambios», not «No hizo nada»; «Decidido por un
modelo», not «Lo decide la IA». **The same state has the same word everywhere**: a proposal or a question past its time
or left by a change is «Caducada» on its card, on its run and in the toast; a waiting run he cancels is «Cancelada»; a
run that ended well is «Completada» and a step «Completado»; a run that waits for his answer is «Esperando respuesta».
A reason may follow the word after a colon («Caducada: una fila cambió después»), short and with no «tú».

## 6. Adapting it to other platforms
- **Boni desktop (and later its Android app):** since 2026-10-17 the same architecture as this app (a React web UI in
  Electron, a WebView on Android), so it uses the same tokens, controls (buttons, pills, segmented options, menus, the
  settings modal, toasts) and the "text fits its box" rule, with its own overflow test. Its `styles.css` copies the tokens
  of section 2 (the repos are separate): change them here first, then there. Charts add their own colours (a categorical
  palette checked for colour blindness on these surfaces) and draw in SVG: hairline grid, 4 px rounded data ends, the
  latest value as a label and the rest in a hover tooltip (`--surface-2` box, 8 px radius).
- **Boni on a phone («El móvil»)** (narrower than 640 px, a phone held sideways — a touch screen under 500 px high,
  `PHONE_QUERY`, the same in every `@media` of the phone's (task 221) — and its Android app; decided 2026-10-31: not an adaptation of the
  desktop's screens): made for the phone, from Material 3 (navigation bar, FAB, bottom
  sheets), Apple's HIG (a tab bar holds places, not actions; large titles) and NN/g (visible navigation, less text).
  - **A window that crosses 640 px** (task 217) keeps its place, the text and the caret in both directions: a page, a
    collection or a record is in «Páginas», the conversation in «Boni», a proposal in «Bandeja» (`core/otherLayout.ts`,
    `layoutSwitch.ts`). Written in Boni's window, its conversation goes on, and the screen under it is back when the
    window is wide again.
  - **Four places at the bottom, always in view:** Inicio, Páginas, Boni and Bandeja (its count on a badge). Capturing
    is not a tab: it is the **+ button** (56 px, `--accent`, 18 px radius, bottom right above the bar) on every place's
    own screen but Boni's, where the action is to write. Inside a collection it makes a record there and opens it (in
    one of files, the phone's own picker: what is chosen is added there, its lines over the list; in the money's, the
    form of «Apuntar gasto», D-144);
    what it made and is left with nothing written goes to the trash unsaid (task 225); anywhere else it opens **«Crear»**: «Apuntar» first (the server's capture buttons, then the shortcuts, each with
    its menu by ⋮ or a long press: edit, on the launcher, delete with Undo) and «Nuevo» (a page, a record in a
    collection, one of the sample tables, a file kept in Boni). With no collection in the «+» (D-177), «Apuntar» says in muted text how to put one
    there, and «Nuevo atajo» is not offered; with several, a new shortcut asks «Qué apunta» first, as chips. A collection's
    form shows all it asks for, with nothing folded. From «¿En qué colección?» Back returns to it; the cross closes both.
    What is captured is said with its concept and amount («Guardado: Café, 1,60 €»), or «Sin conexión: se enviará al
    volver», with «Deshacer» on the computer too, which takes it back wherever it is by then: still on the device it is
    never sent. On the phone «Guardar como atajo» is beside it (task 223).
    **It is there once, or Boni says why not** (task 332). It is on the device before it leaves, so Boni closed before
    the answer sends it when it opens. One cut on its way may be on the server, so with no network «Deshacer» does not say
    «Deshecho»: it goes on waiting (task 343). Corrected after the server failed on it, in its form or from the refused
    ones, it takes the place of the one the server may have (task 346). A shortcut that saves at once, tapped again before the answer or twice in half a
    second, is one («Apuntando «Café»…» after 0.4 s); «+», one row. The day of the form is today's until one is chosen: left
    open over midnight, it follows it. Refused with its form closed, or with another one being written, it goes to
    «1 sin enviar» with its notice and «Corregir»; so does one the server said it kept and refused later. On the phone,
    what the launcher or a notice opens over a form with something written asks first («Descartar», «Seguir editando»),
    and what was asked for opens after «Descartar». What answers late closes only its own form, and never takes him from
    where he went meanwhile.
    The form asks also for each relation the movements' collection has with another one (a «Proyecto», by the name its
    column has), before the date and never required, but to a collection of files; its list brings the first 500 by
    name, as the people's. **A list with more options than it shows says so** (200 at once; task 242): under them, always in
    sight, «Hay más de 200: escribe para buscar». Of one with 500 or more, what is typed is asked of the server, once it
    rests 200 ms, which looks in all of them («Buscando…»); without it, «Solo se ha buscado en las 500 primeras». An expense that waited without connection while its project or its column went is not saved
    without it: a notice says so wherever one is, and it stays in «1 sin enviar» (then in `--bad`: pressed, it lists each
    one refused and why, as Inicio and the foot of a page do) with «Corregir» (its form, filled in and what is wrong
    marked), «Reintentar» and «Descartar», which has «Deshacer» (task 244). A chart's «Proyecto o evento» filters by them (task 236),
    each by its record: renamed or in the trash, it is still that one. In a list, Enter with a name typed that was not
    taken never sends the form, and one taken leaves the box empty (task 244).
  - **Large titles:** a place's screen starts with its title (32 px, 700) in its content; the top bar is slim (48 px)
    and only there when it has something to do: Back and «…» deeper in a place, the collection's name over a record,
    the conversations and a new one in Boni. The settings are the account's initial (a 40 px `--accent-soft` circle)
    on Inicio, not a gear on every screen.
  - **Sample tables** (D-181, `SampleTables.tsx`): while he has no table of his own, Inicio (over «Seguir con») and
    «Páginas» (after his pages) have «Empieza con una tabla de ejemplo»: a group of rows, each with its icon, its name, its columns under it in muted text and a
    `+`; under them, in 13 px, that they come empty and are ordinary tables. One touch adds it and opens it, with «Deshacer». One
    called as a table he has is at 55 % and says so. On the computer the sidebar has «Tablas de ejemplo» in muted text, which opens
    «Mis datos», where they are cards of 260 px or more under its table; with tables of his, behind the small button «Añadir una
    tabla de ejemplo».
  - **Inicio is the day:** the date over its title, what waits in the Bandeja (an `--accent-soft` banner), «Seguir con»
    (a row of 136 px tiles of what was open last), «Hoy» (what the calendars hold today, as Boni Calendar reads them,
    and the tasks of today that are in none, D-167, below: all day first, then by the hour, done last; a task with its box, and the events of his
    external calendars among them, task 386, below; at midnight it changes with the date on top, and a list of another day never shows, task 220), «Sin hacer de días anteriores» when there is any (task 323, below: each
    with its box, its day under its name and «Pasar a hoy» in `--accent`, 48 px high) and the charts kept on Inicio (each with its
    total; its menu takes it off or puts it back; those off it wait folded under «Fuera de Inicio (2)», each with a
    pin that brings it back; with none at all, «Todavía no tienes ninguna gráfica.»).
  - **Lists for a thumb:** grouped lists (16 px radius, `--surface`, a hairline between rows); each row two lines
    (its title on one line, cut with «…»; its date and its first choice below in `--muted`), at least 56 px high. A
    collection with a box that means done (its role `done`, whatever it is called), or a view that chose one (D-168; with
    «Ninguna», none), shows the box in the row and chips to see what is to do, done or all; ticking one says so in a notice with Undo, as on Inicio. Where it keeps events too (D-140) an event has
    no box, there, in its swipe or in its menu, it is neither to do nor done, and the list opens on all of it; «+» with
    «Pendientes» on makes a task. Dragged left a row shows its actions (done
    in `--good`, delete in `--bad`, with Undo); held for half a second it opens its menu from below («Abrir», «Duplicar», «Eliminar»; «Duplicar» is in an open
    record's «Más» too, task 242). No sentence says so.
    What tells a record apart is chosen by its fields' types, never their names (task 221, `recordSays`): its money,
    then its choice, relation or text, then its day, with the year when it is not this one; where the title is only a
    code, that leads and the code is left out («−106,46 € · comida/super»). Over the rows, a box that searches them, beside
    it «Filtrar» (the view's filter and order as the computer's chips; in the accent while there is one), and the
    collection's saved views as chips, each with its filter and its order. With no order of its own, a collection with
    a day opens at today: «Próximos», the soonest first, then «Anteriores», the latest first, and «Sin fecha»; one
    without a day goes by title.
  - **«Páginas» ends in «De Boni»**: «Automatizaciones», Boni's own pages and **«Papelera»**, the same dialog over the
    whole screen, with «Restaurar» (task 221).
  - **A collection inside a page is its list** here too (task 221): a table there has room for its titles alone. Its
    filter, its order and «Nuevo» stay in its head, 48 px high; its columns are changed on a wider screen.
  - **Sheets from below** for menus and choices: a grabber, a 22 px title and a close button; a tap outside or Back
    closes them, as the tap ends, so that nothing under the sheet is pressed (task 354), and saves first what is being written in one («Propiedades»); Back does the same with a title or a cell. Forms and editors stay full-screen sheets with their buttons fixed at the bottom; optional fields fold
    under «Más detalles».
  - **A record or a page reads first:** its properties as chips under its title, each with its field's name in
    `--muted` («Importe −106,46 €», a day with its hour as «24 dic, 9:30», never as it is stored; a ticked box is a tick
    and its name, one not ticked has no chip; one just made also shows its empty days, «Terminado: Vacío», and opens on
    its name). **A tap on a chip changes that property alone** (task 354), never by way of the others: a box is ticked
    or unticked at once; an option, a relation or several days open their own list; a day or an hour, the phone's
    calendar or clock over a sheet with only its field, and what is chosen there is taken at once (on Android, whose
    calendar gives it whole; elsewhere, as a number); a number or an amount, that sheet with its field ready to write
    (leaving the field saves and closes it: Enter, Back, Tab or a tap elsewhere; Esc does not save). Each says «Has cambiado
    «Hecha»» with «Deshacer», but where several are chosen in a list, which stays open to take one back; and a chip that was there stays
    while the record is open, also unticked (an empty box and its name) or emptied («Estado: Vacío», dashed), so the same
    tap puts it back. One nobody can change opens its value, to read, a relation's names to open them (the records of one
    that can be changed open from «Propiedades»). «Propiedades», the last chip,
    opens them all to edit: its name and
    «Ocultar» or «Mostrar» in words on one line, its value below with the whole width, 16 px and at least 48 px high; a
    list opens as a sheet over it, and Back leaves only the value or the list on top (a value is saved, Esc lets go of
    it; tasks 219 and 221). A phone number, a mail or a link is a chip that calls, writes or opens («Llamar», «Escribir
    un correo», «Abrir la web»), and a file's record shows its picture, or its name to open it, never its code; «…» has
    its History and the trash (a page: duplicate and the trash). While writing, the tab bar and the + button step aside
    and a bar sits on the keyboard: a block, a heading, a list, a to-do (each turns the block being written into it, and
    back to text if it already is one, keeping the cursor where it was), undo, redo and «Listo»; in a list, or a line inside another, «Quitar sangría» and
    «Sangrar» take the heading's place, so that all fit in 360 px at 40 px each (any text has both in its block's menu;
    task 220). What does nothing now is dimmed. The line being written always stays above that bar: typing, Enter and the
    arrows bring the page up when it would go behind it, and move nothing while it is in view. «Añadir un bloque» opens
    the blocks in a sheet over that bar (rows of 48 px, no keyboard shortcuts), with the line above it. Closed with nothing chosen (Back, ×, a tap elsewhere) the
    page, its Undo and its Redo are as they were (the «/» that opens it is never saved), the caret too unless the tap put
    it on another line; words typed to filter it stay as text.
  - **Boni's conversation is the whole screen** (as Claude's and ChatGPT's): its bar docked at the bottom, its
    conversations in a drawer from the left (84 % wide over a scrim) with «Registro» and «Auditoría» at its foot; an
    empty one greets with things to try. Sending keeps the keyboard up. «Adjuntar» on its bar opens the phone's own
    picker, and what is chosen goes up as a file dropped on the desktop's conversation does (task 114).
  - **Small things:** a notice sits above the + button, above the bar to write in Boni's conversation, and at the top
    of the screen while a sheet is open, never on it; that of a deletion names what went («Borrado: Dentista»); no greeting toast (Inicio says the day); dates in
    the account's language; one chart on the whole screen with period chips; a tap on a chart shows the value and a
    second tap opens the detail. Same tokens and card recipe; written deviation for the thumb: 16 px text (a row's second line and a label, 13 to 14), 48 px touch targets (what is drawn smaller, a box or a circle, takes
    the finger as far, a to-do in a page included: its line is 48 px too), 20 to
    24 px icons. A computer's small button, tab, filter or switch is that tall here too (task 273); an option to choose, an
    automation's name and a page's button are read whole, in the lines they take, since no pointer rests on them; no block
    shows its handle over a button (held down, it opens its menu); what a keyboard leaves of the screen holds the box
    being written in, its list and its button («Probar» of an automation asks its fields in a sheet), and on its side,
    with some 170 px left, a form's buttons scroll with its fields. A collection's view settings, layout, order and
    filters are sheets as tall as what they hold, a rule's value on a line of its own (task 286). Back (and Android's button) closes the top thing, then returns to the screen visited before, as it was
    left (its scroll, its filter), passing over what was deleted; one of the four places by its button starts afresh,
    with Inicio behind it (`core/places.ts`, task 221). A record Boni Calendar opened goes back to it.
    In a phone's browser its own Back does the same, by the same path («¿Descartar lo que has escrito?» included), and
    from Inicio it leaves Boni as any site; while something is typed in a sheet the browser asks too before the page goes.
    Wider than the phone's layout, the browser's Back (the mouse's in the desktop app) returns to the screen before,
    after closing Ajustes, «Buscar» or «Papelera», and Forward goes to the next; from the first one Boni is left. No
    screen has an address, and a sideways swipe that reaches an edge is not Back. What a component opens over the screen and
    closes on Esc says so with `useBackLayer` (`core/back.ts`).
- **Nobody in** (task 221; `core/account.ts`): signed out, here or in another tab, or with a session the server no
  longer takes, the screen keeps nothing of the account, nor does the device: «Sesión cerrada» or «La sesión ha terminado»
  and «Entrar», the only step there is: no places in the sidebar, no tabs, no Boni over it (task 225).
  Once in, the window it was asked in goes and the app is there (task 384); refused, it stays and says why. What was typed and not sent is put aside and is back when the same account is, never shown to another.
  A message that was on its way as the session ended, the words of an answer to a card and a message being corrected are
  back in their conversation's bar, and that conversation is the one open. An automation with something unsaved goes on
  with it when it is opened, and a toast says it when it is not on the screen: «“Libros” tiene cambios sin guardar» with
  «Abrir», or with several «“Libros” y 1 más tienen cambios sin guardar» (task 328); changed elsewhere meanwhile, it is «Cambiada en otro sitio».
- **Desktop widgets** (Boni): a chart card alone in a small transparent window that sits on the desktop, below every
  window (on X11 a "dock" window kept below by the window manager; it survives "show desktop"). It keeps the card look
  (`--surface`, 10 px radius, `--line-strong` border) and is fully interactive: hover for values, click for a detail;
  dragging anywhere moves it, the bottom-right corner resizes it; on hover it shows its period and its menu (the chart
  controls below, compact), and right click opens the same menu (open or edit in the app, refresh, hide here, remove).
  Task 317: each keeps its place when others are hidden or Boni starts again, a new one goes where there is room, and
  one on a screen that is unplugged comes to the one left and goes back with it. A change made elsewhere is in it in
  about four seconds (A-63). What it could not do is said along its own foot, in a toast of its own.
- **Numbers that are not of now** (task 317; a chart card, a widget, Android's): under the chart, in `--muted`, why and
  since when: «Sin conexión · datos de hoy, 14:30», «No se ha podido actualizar · datos del 23 dic, 18:30». A widget
  under 300 px wide has one line and says only since when, with the reason as its hint. A chart that was deleted shows
  «Esta gráfica ya no existe», never its last numbers. A chart too low for the names of its axis shows those that fit.
- **Android's chart widget** (`ChartWidget.kt`, `WidgetRules.kt`; task 317) is a picture of the same card, drawn again
  on leaving Boni, on a change heard while it is open, and every 30 minutes, also without network. A drawing that fails
  leaves the last good picture, with «Datos del 24 dic, 18:30» along its foot when it is not of today. Signed out, or
  with the session closed from elsewhere, it says «Entra en Boni para ver tu gráfica» and keeps which chart it was;
  pinned shortcuts are greyed out as «Boni» until their account is back (A-61).
- **«Cuándo estás libre»** (`FreeTime.tsx`, task 372) opens from a button at the head of «Hoy» and of Inicio's «Hoy», on
  every device. Its window goes from what he does each time to what he sets once: which days (this week, the next one,
  others), the text in a box he can write in, «Solo lo ves tú» in `--muted` with what the text leaves out, and «Horas,
  días y calendarios» folded with what they are now. «Copiar» stays at the foot, with «Compartir» beside it on Android.
  In the conversation, a text he is to send stands in a box of its own (`.reply-send`, a 1 px `--line-strong` border) with
  the same buttons (`SendText.tsx`); what is only for him goes under it, outside the box.
- **The widget of «Hoy»** (task 325) is the day on the computer's desktop and on the phone's home screen, to look at and
  tick without opening anything. The same card and the same line in both: the date; what «Hoy» has, in
  its order; and «Sin hacer de días anteriores» under it, when there is any. One line each: its box, or a 3 px
  `--accent` bar for an event; its name, cut with «…»; one of an external calendar, that calendar's name in `--muted` (task 386; on
  the computer with the sign of what opens elsewhere, on Android after its own, the first to be cut); and at the right its hour, or its day for one left undone. Done,
  it is struck and in `--muted`. A name opens its note in Boni, an external event in Boni Calendar. A press on a box shows at once, and without a
  connection it is kept on the device and sent when it is back, once (on the computer, not one time of a task kept in one
  record that repeats: it goes back and says so). A list of another day never shows.
  - **On the computer** (`TodayCard.tsx`) it is added in Ajustes → Escritorio → «Añadir widget» → «Hoy», first in the
    list and only once: 340 × 380 px, and it scrolls, with the heading of those left undone held at its foot. A change made elsewhere is in it in about four seconds. What it
    shows without the server says so along its foot, as a chart does.
  - **On Android** (`TodayWidget.kt`, `TodayRules.kt`) it is «Hoy» in the launcher's list, 4 × 3 cells and resizable, in
    the app's theme and language. It is drawn by the system and not by the page: lines of 44 dp with a 48 dp box, as
    many as fit, and under them «3 más hoy · 1 más sin hacer», which opens Boni. When not all fit, what is over goes first
    (done, or an event that has begun), and one left undone always keeps its line. A launcher shows nothing live, so it
    always says the hour it is of, beside the date; that hour is its button to ask again, its icon in `--accent` while it
    does, and «Sin conexión · 18:40» when it could not. Too narrow for that, or with large letters, the reason is only
    heard and the date is never what is cut. It asks on leaving Boni, on a change heard while Boni is open, every 30
    minutes and at midnight. What was just ticked stays struck a few minutes, to be unticked. A box the app has still to
    send is only shown: two lists asking for one box would leave it as the last to arrive. A tick not yet sent does not
    hold signing out back: it waits on the phone, with nothing but which box it is, for its account to come back.
  - Signed out it says «Entra en Boni para ver tu día» and nothing of the list stays on the device (A-61).
- **The widget of a saved view** (task 336, `ViewCard.tsx`; on the phone, task 364) shows the first rows of a view he saved,
  the same and in the same order as its table: the card, size and lines of «Hoy»'s, to look at and not to tick. On the
  computer it is added in Ajustes → Escritorio → «Añadir widget» → «Vista guardada», which lists the views by collection («Pagos · Lo
  que vence»), each once; a calendar or a diagram is no list of rows and is not there. Its title is the view's name, with
  its collection's under it in `--muted`; the other way round while the view is still called after its layout («Tabla»).
  - A line is one button, that opens the row in Boni: its name, cut with «…», and at the right its amount and its day,
    of several the one the view goes by, or a word of it when it has neither. Under 240 px of card the amount goes and
    the day stays whole. Its hint and a screen reader have it all. A row of a collection with a box «hecha» is struck
    when done, or as its collection says (D-173). A hidden column says nothing.
  - Of a table that is grouped, each group's name over its rows, in the table's words, held at the top while they go by;
    of a board, its columns one after another, as the board has them. What Boni proposes and is not yet accepted is not
    there: it is in the table and in the Bandeja.
  - 30 rows at most, and then «Se muestran 30 de 42». None: «No hay nada en esta vista.»
  - One drawn with a view of his own (task 418, D-170; docs/vistas.md §6) shows its cards, 130 px or wider, as many as fit
    beside one another, instead of lines. A press anywhere in one opens its row; the drawing's buttons are not there.
  - What it shows without the server says so along its foot. A view that was deleted leaves only its name and «Esta vista
    ya no existe»; on a device made a shared one, «Solo se ve en un dispositivo personal».
  - **On Android** (`ListWidget.kt`, `ListRules.kt`) it is «Una lista de Boni» in the launcher's list, 4 × 3 cells and
    resizable, as many as he wants. Putting it asks which view, from the same list as on the computer, asked of the
    server then; without it, it says so with «Volver a intentar». Holding the widget changes it. What each line says and
    the groups' names are the computer's; the head is «Hoy»'s: «Próximos pagos · Pagos», the collection in `--muted` and
    the first to be cut, and the hour it is of, which is its button to ask again, with its day when it is not of today.
    It does not scroll: the lines of 44 dp that fit, and «12 más» under them. A line opens its row in Boni; the head and
    «12 más», the view. It asks when «Hoy» does, so a change made elsewhere is in it at the next of those. A server that
    fails leaves the last list with «Sin actualizar · 18:40» («No se ha podido actualizar» when there is none), and a
    view gone or closed says so until the server says another thing. With no view saved, choosing one says how to save
    it on the computer. One drawn with a view of his own (task 418, D-170; docs/vistas.md §8) has its cards under the same
    head, 130 px or wider with 8 px between them and 12 at the sides: pictures that the app draws, in its theme, each a
    button that opens its row. Those that fit whole, and «7 más»; its lines while there is no picture. Signed out it says «Entra en Boni para ver tu lista», nothing of it
    stays on the device, and which view it was does (A-61).
- **Boni's notices outside the app** (task 62, A-17): what Boni says on its own (an automation's «Avisar», the agent's
  `notify`, the month's budget) is a system notification on the phone and on the computer even when Boni is closed,
  so the summary of 08:00 is seen at 08:00. From Material 3 («Notifications»: short, timely information from an app
  that is not in use) and Apple's HIG («Notifications»: timely, useful, never a flood): only what the owner drew or asked
  for notifies, at most ten an hour (the server stops there), and NN/g's warning that interruptions cost attention.
  - **Android:** channel «Avisos» (high importance, it shows over the screen), the bell as its small icon, no title
    (the system's header already says «Boni»), the text as it came on one line and whole when expanded, its time; a
    tap opens the run it is about, over whatever was open (a form half typed asks before it goes; Back returns), or
    Boni. **A question** (AU-247, task 148) has the automation that asks as its title and, when one line holds their
    words whole, a button per answer: «Sí» and «No», or up to three options. The system asks to unlock the phone before
    a button counts. Touched, the buttons go and a line under the question says «Enviando «Sí»…», then «Respondido:
    «Sí»», and the notice leaves by itself; if Boni does not answer, it sounds again, says so and has its buttons back;
    one closed meanwhile says «Pregunta cerrada». With more options, a text or several questions there are no buttons:
    a tap opens the run to answer there. «Viene de fuera» in its header when something of it did. The permission is asked once (Android 13 and later), the first time the app opens with a session.
  - **Desktop:** while Boni runs, its window open or only in the tray, «Boni» as the title and the text; a click opens
    the main window (that of what was left undone, on «Hoy», there and on Android, task 331). Nothing inside the app: a notice is not a toast.
  - **Signed out**, there or from another device, its notices leave the screen and the system's list, and so do Boni
    Calendar's reminders, those set for later too (A-61). An answer that was on its way and could not go leaves one line
    that names nothing: «Sin enviar: toca para entrar en Boni».
  - **The text is text:** at most 500 characters (the server cuts it), never bold or a link (on Linux its markup shows
    as it was typed), and it travels sealed for each device (the distributor never reads it).
- **Boni's call** (task 373, D-127; `CallActivity.kt`, `CallOrb.kt`; docs/llamadas.md §11): the phone rings with its own
  ringtone and shows Boni's screen, also over the lock, in the app's dark tokens. From top to bottom: «Boni» (20 sp) and the
  name he gave the call («Una pregunta» at first; never the question); the talk, which grows from its foot; the answers; the
  voice with whose turn it is under it (15 sp, `--muted`); and, always in sight where the thumb is, two round buttons of 72
  dp with their name under them.
  - **The talk is read as it goes**, as a conversation: what Boni says (24 sp, from the left); what it is hearing him say,
    while he says it, in a bubble at the right (20 sp, `--surface-2`, 18 dp corners); and over them, in `--muted` at 16 sp, the
    last question with its answer, when the screen is 600 dp high or more. So he sees that he is heard, and what was understood.
  - **The voice says whose turn it is**, with no reading: 35 thin bars whose last moments go out from the middle to both
    sides (136 dp, 84 on a low screen). In the accent, over a glow of it, Boni speaks; in white, he is listened to. In a
    quiet room they are a row of dots, which run for «Un momento…» and go out when it is over. As it rings, Boni's bubble in
    a disc (260 dp, 64 at the least) from which circles go out. With the phone's animations off nothing moves.
  - **It rings:** «Boni te llama», with «Ahora no» (a clock) and «Contestar» (the accent). With the phone in use it is
    Android's own call notice, with the same two. «Ahora no» turns the screen into «¿Te llamo más tarde?» with «En 15
    minutos», «Esta tarde», «Hoy no» and, quieter, «No me llames más para esto», which asks to unlock.
  - **In the call:** «Boni habla» and «Te escucho», with the question and, from when it is asked, its answers as pills (52 dp,
    `--surface-2`): two short ones side by side, as «Sí» and «No», any others one under the other. «Altavoz», on from the
    start (the accent over its soft tint), and «Colgar», in `--bad`. With the phone locked, only Boni's fixed phrases, «Sí»
    and «No» are seen. What went wrong takes the place of «Te escucho» («Hay mucho ruido»), what he can do the place of the words
    («No te oigo bien. Dilo más cerca o tócalo aquí.»), and the question stays under it in `--muted`.
  - **At the end**, «Llamada terminada» with «Seguir en Boni», and it goes by itself in 6 s. When it could not go on, the
    reason is read there, for 30 s, or in a quiet notice when its screen is not open.
  - At the end of a try, how long Boni took to answer, on average.
  - On its side, the voice goes beside the words. Nothing of it has to be read or touched while he talks. From Android's
    «Call style» notices and Apple's CallKit, a call is answered as any other; from the voice modes of today's assistants, the
    talk written as it goes, with the voice at its foot.
- **A row beside its table** (task 231, I-45; Notion's side peek and Linear's are the model). In Boni, pressing a row in
  a table, a board, a list, a gallery or a calendar opens its page in the right side panel, and the table stays where it
  was, the open row marked in it (`--beside`, a faint accent, and an accent
  line at its start; a card, the same tint and its edge in the accent) and a card brought into view. The next row pressed takes the
  panel's place at once, with what was written in the one before kept. It is the row's own page: its name (28 px), its
  properties, «Relacionado» and its text, all written in place, each text with its own caret and `Ctrl+Z`. The head has the
  collection's icon and name, at the edge of the row's name, then «Agrandar» (⤢: the row in full, with what was being
  written; Atrás returns to the table), «…» (Historial, Ver en el mapa, Copiar enlace, Borrar) and ✕. Esc, ✕ and Atrás
  close it, and the focus goes back to its row. A mention or a related row pressed in the panel opens there. What needs the
  same place gives the row the page: its Historial, a block's settings, a new chart, asked for from its text; asked for from
  the page, it takes the panel. The panel is 34 % of the window, 400 to 620 px, and the sidebar gives way as beside any
  other panel. **At 860 px or less** there is no room for both: it lies over the page, whole, with «‹» (Atrás) in
  the place of ⤢ and ✕, and the table is where it was when it closes. **On the phone** a row takes the screen, with «Atrás». A window narrowed to the phone's layout goes on
  with the row in full. The sidebar, «Buscar», a link and the conversation open a row in full, as before, and so do the
  collections whose rows stand for something else (automations, runs). **When it fails:** what the server refuses is said and
  the text stays, to go with the next letter; a note over the limit says so in the panel; with no network the row says
  it could not be opened, with the table still there, or what is typed waits and goes later; a row deleted elsewhere says
  so, with «Restaurar» and «Descartar».
- **A view of his own** (task 418, D-170; docs/vistas.md): a row drawn from Boni's own pieces, as cards or as wide rows,
  with the look the gallery already has: the same tokens, the same values written in place, the title that opens the row.
  Stars and a bar only show, and say their number to a screen reader. **In the conversation** Boni shows it as a card
  («Vista nueva: «…»») with the first four real rows, «Huecos» folded under them (which column fills each) and «Aún no se ha
  guardado. Para cambiar algo, dilo.», with one accent button, «Guardar vista»; a change of one saved says in how many places
  it is used, with «Guardar cambios» and, quieter, «Guardar como otra»; one he has, for another collection, only «Usar en …».
  Saved, the card says where and opens it. **Everywhere else** it is one more layout: «Tus vistas», by their names, under
  the usual ones in the layout's list, and «Huecos» («3 de 4») among the view's settings, where a slot offers only the columns
  that fit. An empty slot or value leaves no gap; a missing image keeps its background, so the cards stay level. One deleted,
  unread or of a newer Boni is a gallery with a line that says so. On the phone, one or two cards a line by their size, and a collection's list has «Tus vistas» beside its filter (a sheet: his views, and the slots of the one open).
- **«Tus vistas»** (task 418, D-170; docs/vistas.md §3, `YourViews.tsx`): a window over any screen, opened by «Ver todas» under
  his views in the layout's list, by «Ver «…»» under «Huecos», by «Buscar» and by asking Boni. On the left his views, each
  with «Se usa en 2 sitios» or «No se usa»; beside it the one chosen: drawn with three real rows, **«Dónde se usa»** (a press
  opens the place and closes the window) and **«Versiones»**, the one of now first, each with what it changed. An older one is
  only looked at until «Volver a esta», the window's one accent button. «Borrar vista» asks in its own place, saying in how many places
  it is used, and its notice has «Deshacer». On the phone the list and then the view, each the whole screen, and Back a step
  at a time. **«Solo aquí»** (under «Huecos», while others use it too) gives that place a view of its own; in the
  conversation a change of a view used in several places offers «Cambiar en los 3» and, quieter, «Solo en Libros».
- **What a view works out and its buttons** (task 418, D-170; docs/vistas.md §4, `ownCalcs.ts`): a calculation is drawn as a column's
  value would be, with «…» in its place until it comes. One that fails is a quiet line under the rows, with its name and why; so is the
  server not making them, with «Reintentar». Its code is folded under «Cálculos», in the conversation's card and in «Tus vistas». A
  button is a small one, never an accent; at half strength (`aria-disabled`, so the focus stays) when it has nothing to change. One that starts an automation (§5) looks the same, and waits (`aria-busy`) in every row while it runs; which
  one it starts is picked in «Huecos», open by itself in the conversation until it is.
- **Boni's main window** is laid out as this app: the sidebar, the main area and the right side panel. The sidebar
  (decided 2026-10-28; docs/clases.md §2.7): Buscar, «Hoy», the conversation, «Mis datos» and «Automatizaciones» at the top,
  always in view (only what is under them scrolls: task 225); then two
  sections, each folded and unfolded by a click on its name (a chevron beside it on hover; kept on this device):
  «Recientes» (the last five pages, collections and notes opened here, newest first, a page just made too, each by its name of now, hidden while there are none) and
  «Páginas», only to open, add and delete: the user's pages as a tree (each row's "…": «Cambiar nombre», add a
  subpage, duplicate, delete with Undo; "+" by the name of the section makes a page), then the collections, each
  inside its mother and folded by default, with its records that have a note under it when it is told to (on hover:
  two chevrons beside a list, apart to show its notes and together to hide them, since an eye crossed out read as «hidden»: task 392; "…" with «Nueva nota», «Nueva colección dentro» typed in place, «Cambiar nombre», «Ver en el mapa» and
  «Borrar colección», each with its icon, the verb «Mis datos» uses (task 223), off while it has something inside, which is said under it («45 elementos», «3 colecciones dentro»; D-145); "+" makes a note; notes by name, «Artículo 2» before «Artículo 10»; a note's "…": «Cambiar nombre», «Copiar enlace», «Mover a la papelera»), then
  «Boni», folded: Boni's template pages and its own collections, read only. **The right button** on a row (task 42,
  as Notion's) opens the same menu as its "…", where the pointer is, the row lit while it is open; «Cambiar nombre»
  writes the name in place, all of it chosen (Enter or leaving it keeps it, Esc does not; a collection's name is used
  once, its key stays). Boni's own things have no menu. Every choice of these menus has its
  Lucide icon, and Boni's own pages and collections one line icon wherever they are named (`ThingIcon.tsx`: here,
  «Recientes», «Buscar», their own page); an emoji that a person chose stays (task 225). What is open is lit there (decided
  2026-10-30): opening a page, a collection or a note (from anywhere: Recientes, a table, a link, the search) unfolds
  «Páginas» and the pages or collections above it and scrolls to it; a note whose collection does not show its notes
  lights its collection. A branch (of pages too) or a section folded by hand stays folded until something inside it is opened,
  also after a reload. **With the keyboard**
  (task 221, `treeKeys.ts`) «Páginas» is one stop of Tab, the row of what is open, and then that row's own buttons; ↑ ↓,
  Inicio and Fin go through the rows, → unfolds or goes in, ← folds or goes out, F2 renames, Supr deletes with its
  «Deshacer». The first stop of all is
  «Saltar al contenido», seen only then. Hidden or shown from the keyboard, the focus goes to the button that undoes it.
  Its right edge changes its width (`SidebarEdge.tsx`, task 225: dragged, ← →, Inicio and Fin; 200 to 480 px, a double
  click goes back to 252; kept on this device). With a panel on the right, or a wide sidebar, it is hidden while the
  page would have less than 640 px (`sidebarOver.ts`); its button or `[` then brings it over the page, until
  something is opened in it, a click outside or Esc. A window of 860 px or less folds the sidebar by itself, and unfolds
  it when there is room again; its button opens it meanwhile (task 219). What is deleted leaves «Recientes». The trash,
  settings and the user at the bottom. **«Papelera»** lists everything deleted, the latest first (task 211): pages, the views he built,
  rows, notes, files, conversations, automations and collections (D-145), each with its title, in `--muted` where it was and when it went («Tareas · hoy,
  09:12»; a file whose contents are no longer kept adds «sin contenido») and «Restaurar», which puts it back where it
  was (its collection with it, when that was deleted too, and the notice says so; task 244); fifty at a time, with
  «Cargar más». **«Borrar para siempre»** (a bin at each row's end) and **«Vaciar»** (by the
  cross) have no «Deshacer» (task 238, D-73), so each is pressed twice: the first press turns the button, in its place,
  into the question in `--bad` («¿Para siempre? Pulsa otra vez»), with nothing else to press in that row (an automation
  and a collection have no bin and «Vaciar» leaves them, so its notice is then «Borrado para siempre»); a double click
  and Enter held down are one press; leaving it (Tab, a press elsewhere) takes the question back. They are not there on
  a shared device nor with a server of before. Deleting never asks (the notice has «Deshacer», and `Ctrl+Z` does the same,
  also once the notice is gone, on the screen that the deletion left, while no text is being written: task 220), except
  a file that pages show: «Fichero en uso», «En 2 páginas», «Cancelar» and «Borrar». **Every dialog over the
  page** (these two, «Buscar», «Ajustes», an image, an automation's windows, the phone's sheets) takes the focus as it
  opens («Fichero en uso» on «Cancelar»), keeps Tab inside, keeps the focus when what had it goes, and gives
  it back where it was (`dialogFocus.ts`). **Nothing on screen is fixed by the app** (decided 2026-10-21): no home of charts, no "Apuntar
  gasto" button, no list of charts. The window opens on the last page seen on this device (else the first), and a reload comes back to the
  screen it was on, with Back as it was (`placeKept.ts`, task 225; on the phone too); with no
  pages, a welcome with "Nueva página" and "Hablar con Boni". Every account gets Boni's template pages once («Uso de
  la IA», «Actividad», «Registro»); an account that used the first Boni got, once, a page "Gastos" with what its home
  showed, as data it can change or delete. «Automatizaciones», with its map, is a section of its own under «Mis datos»
  (F8; «Flujos» until F14b, AU-60); the conversation also keeps the detailed run log.
- **A page is a Notion page** (`components/PageView.tsx`, docs/extensiones.md 6; measured on Notion on 2026-10-21):
  always editable in place, no edit mode. A reading column of 708 px centred (kept so beside the tables and the canvas, which start further left: decided 2026-12-23) with 64 px above (or the window's whole
  width, from the top bar's "…": "Ancho completo", where charts sit side by side); the name is the first line (40 px,
  700; "Sin título" as its hint), and the top bar shows only the path (parent pages, small; what is long is cut, never the buttons), its own name
  once the large one is scrolled away (`titleInView.tsx`: a name is on the screen once, 14 px from one left edge, 48 px,
  that dashboards and the lists that fill the width share; task 225), and "…" (full width, add a
  subpage, delete). Blocks from a closed catalogue: text (16 px, line 1.5), headings 1-3 (30/24/20 px), list, to-do,
  divider, chart (a card, 340 px high) and button (a screen of the server or a saved shortcut; consecutive buttons
  share a row). Writing: Enter makes the next line (a list or a to-do continues; Enter on an empty one ends it),
  Backspace at the start joins the line to the one above (or turns a heading or list back into text), "# ", "## ",
  "### ", "- ", "[] " and "---" turn a text line into that block, "/" opens the block menu under the line (grouped "Para
  escribir", "Gráficas", "Botones", filtered by what follows the "/", arrows and Enter, Esc closes; each with its icon,
  `BlockIcon`, and the text tells a screen reader which one is chosen, task 223): over the line when
  there is more room there, whole in the window, and what is called as typed goes before what only its group is
  ("/gráf": «Gráfica», then the rest of «Cifras y gráficas»; task 220). «Imagen» and «Archivo» open the system's file
  chooser and put what is chosen as if it were pasted there. The hint "Escribe,
  o «/» para elegir un bloque" shows only on the empty line with the caret, on the phone too: it is the only one, and
  an empty page nobody writes in shows none (task 223). A page on its way shows its shape, a title and lines
  (`PageLoading`). On hover every block shows in its left gutter
  "+" (the block menu with a box to filter it, no "/" to type; the block goes after this one) and its handle (its
  menu, an icon on each row and the block tinted while it is open: turn into, «Modificar…», duplicate, up, down, delete
  with Undo, which puts back that block and keeps what was written since, and opens its page again from another one; on the phone a sheet from below as tall as its rows, «Convertir en» last, task 223; drag it to move it, as
  deep as the line that shows where it lands: into a toggle or a nested list, or after all of it from the block that
  holds it, task 220); side by side, a chart's gutter sits above its top left corner. A click under the last block
  writes at the end. Changes show at once and go to the server together half a second later (and before the window
  closes or another page opens). A new page (sidebar "+", a row's "+" for a subpage) opens at once, untitled, with the
  caret in its name. Sidebar rows: page icon, which turns into a chevron to fold its subpages on hover; "…" and "+"
  on the right on hover; a row is dragged to move the page (top quarter: before, bottom: after, middle: inside).
  Capturing or editing a chart happens in the side panel with the page in view. What a kind does not use (a «Cifra» has
  no axis, detail or reference line) is kept while the panel is open: another kind that uses it has it again (task 217).
- **The page's grid and the block catalogue** (decided 2026-10-24/25; `packages/views/src/catalogue.ts`,
  `components/BlockPanel.tsx`, `DataBlockView.tsx`, `core/grid.ts`): a page is rows of columns on a grid of 12 (a block
  on its own is a row of its own, the whole width), and in each column the blocks go one under another (Notion's
  columns). Dragging a block onto another's side (its outer 15 %) makes a column there, with the block's own width when
  the row has room, else half of the other's; above or below puts it in that column; a row left with one column becomes
  the whole width again. "+" after a block in a row of several columns adds into its column; after a block alone, on
  a row of its own. On a window narrower than 640 px the columns go one under another. Numbers («Cifra»), bar lists
  and charts («Gráfica») of any collection: what they count (rows, a sum or an average of a number field), grouped
  by time (por día / semana / mes, the axis with dates) or a select field, in a period, only the rows of one option.
  A collection's roles come first (D-20): a new block over one with an amount sums it, a bar list goes by its
  category, and its day places the rows unless «Fecha que cuenta» names another; the panel's lists put those fields
  first. «Desde siempre» counts every row, those later than today and those without a date too; a chart over time, which
  has no place for these, says how many they are after its period («Desde siempre · 3 sin fecha»). A period is written
  one way everywhere, the whole of it, as it is counted: «diciembre 2026», «2026», «22 nov 2026 - 21 dic 2026»; only
  beside what it is compared with does it add « - hasta hoy», since there both stop at the same day; and the money's charts,
  when some movement of it is in another currency, « - sin contar 2 en otra moneda» (task 257); a page's
  number or chart is in the currency most of its rows are in, and says the same of the rest (task 277). A number is always
  read whole: in a narrow column it is written smaller, never cut, and a bar list puts each label over its bar (task
  223). «Fecha que cuenta»
  shows the field in use, never «—» when there is one. A page computes 50 of them: the ones after say «Máximo 50
  bloques de datos por página.», and the rest have theirs (task 220). A row edited here (a cell, a new one, the trash, its Undo, what
  Boni does when asked) changes at once the numbers and charts that count it, dimmed in place meanwhile (task 213).
  A click uses a block (design audit, 2026-10-25): a number, a bar list or a chart opens «Lo que cuenta» in the
  side panel (the rows it counts, each with its day, its group by name and its amount
  as the app writes them, never a code; with its filter and period, picked by the same engine, so they add up to it; a
  bar or a chart's point lists only its own; a row of the user's opens as its page); buttons and text are used with
  the click. A bar list's and a chart's title is a button that lists every row, as the click on the block does, for the
  keyboard, a finger and a screen reader (task 242; a number is one whole, task 228); it stays on one line, cut with an
  ellipsis, and its tooltip says it whole. Every block's menu comes from its handle ⋮⋮ and the right click, the same in all. «Modificar…» opens the
  block's panel on the right (as putting in a block of data does), the focus in its first field (on the phone, in
  the sheet: no keyboard) and the block still in sight, however the page beside it grows; Esc or «Cerrar» closes it
  and the block has the focus again, selected (task 220). It is drawn from the catalogue: «Datos», «Aspecto» (shape, colour, «Con fondo», «Ancho»,
  «Altura») and «Solo algunas filas» folded; a setting that depends on another follows it (another collection, its
  fields); where a value can come from a control, the page's controls are listed apart, under «Controles», and «Sin
  color» is a ring struck through, in sight whatever the colour (task 223). Every setting an AI may set has its control
  there (the AI is given the same list). Dragging a number's or
  chart's right edge changes its width in columns (a chart's corner, also its height: low, medium, high). An amount
  below zero has its bar in a bar list too, hollow, as long as its size says. A «Control» other blocks follow keeps
  its «Tipo», «Colección» and «Campo»: under it, «No se puede cambiar: lo usa «Por cuenta». Quítalo antes de ahí.»
  (task 219). A value that is not in the user's data (a field removed, an AI's mistake) is shown in the block («No se
  puede mostrar: …», «Modifícalo») and in the panel as it is, marked, never as another value.
  **A new number, bar list or chart has no collection chosen** (task 384): in its place, quiet (`--line-strong`, never
  `--bad`), «Sin datos elegidos» and «Elegir datos», which opens its panel; there, what depends on the collection waits
  for it. Over a collection with nothing to group by it says so («Lecturas» no tiene nada por lo que agrupar). A new
  «Control» takes the first collection with a list. The page is saved with a block like that (D-138); what a page cannot
  keep at all (a name emptied, a button with nothing to start) waits in the open panel, and the page keeps what the
  block had.
- **Buttons** (decided 2026-10-24; the catalogue's «Botón»): «Nombre», «Qué abre» (the form
  of any collection, those in the «+» first, D-177; with none chosen, pressed it says «Este botón no tiene formulario:
  elígelo en sus ajustes»), «Al pulsarlo»
  (Abrir vacío / Abrir con datos / Apuntar al momento), «Con estos datos» (the capture's own form, as the phone's
  shortcut editor; «Guardar los datos») and «Color». A button of the first pages that ran a saved shortcut keeps its
  data as its own once modified. «Apuntar al momento» is sent at once, so the numbers and charts that count it change
  at once; its notice says ««Café» apuntado» with «Deshacer», which takes it out again (the same device, within 10
  minutes); without a connection it waits in the queue for its Undo as before. Buttons one after another share a row,
  each only as wide as it needs. Opening a form puts the caret in the first field still to fill (the amount).
  «Hace» (task 87, F11, D-60; `components/PageView.tsx` `ActionButton`, `RunButton`, `components/BlockPanel.tsx`
  `ArgsControl`; `docs/sistema.md` §4.6 point 5) picks what it does: «Formulario» (all of the above, the default, so
  the first pages' buttons stay as they were), «Acción» («Acción»: Crear / Cambiar / Borrar; «Colección»; «Registro»,
  an option control of the page over a relation to that collection; «Con valores»), «Flujo» («Flujo», those run by
  hand; «Con valores», one row per input of its form) or «Página» («Lleva a», «Con valores» as a link's). Each row of
  «Con valores» is a field or an input with a select: «—», the page's controls by name, or «Valor», which shows a box
  for a value saved with the page. The panel shows only what fits what the button does. Pressed, an «Acción» or a
  «Flujo» button is dimmed with a small spinner in its place until the server answers (I-15), and while Boni is busy
  with another turn it is disabled («Boni está con otra cosa»); an automation's button has a small play icon, a page's an
  arrow. Done at once, the notice says ««Café» hecho» with «Deshacer»; a confirmation (deleting), a question, a reply
  or an error opens Boni's floating window on it, a new conversation named after the button. The phone has no window
  (task 301): the conversation opens in «Boni», as the «Chat» block's does, and Back returns to the page; somewhere
  else or writing by then, nothing is put before him and a notice says it («Boni ha contestado en «Resumir»», «Abrir»).
  An automation that asks says so in a notice there too, and its «Ver» opens the run with the question.
- **A page's values** (task 87, F11, D-59; `components/ControlView.tsx`, `components/DataBlockView.tsx`,
  `components/BoniBlocks.tsx` `LinkBlock`, `components/BlockPanel.tsx` `PassControl`, `components/DatabaseBlock.tsx`
  `PageControls`; `docs/sistema.md` §4.6): a «Control» block (in «Cifras y gráficas» of «/» and «+») is one value of
  the page, its name over a control as wide as its column: «Opción», a list with «Todas» first (a select's options,
  or the records a relation points to, by title); «Mes», a month picker; «Periodo» (task 102, D-63), two date inputs
  «Desde» – «Hasta» on one line, the second under the first when the column is narrow (a phone): set once both are
  days, emptied when both are; what cannot be is said under it and changes nothing («Desde» after «Hasta», a year
  before 1900 or after 2100); «Número» (written as Boni's language does, «2.345,67») and «Texto», a box kept on Enter
  or when it is left (Esc puts it back), «Cualquiera» while empty. Its panel names it and picks «Tipo», «Colección»
  and «Campo»; its value is changed on the page, never in the panel. A number, bars or a chart name it in «Filtro»
  (the field's options and then the page's controls of that field) and a month control in «Periodo» (empty: «Desde
  siempre») a month or period control; a table's rule picks «Valor de»: «Fijo» or a control that fits its field (a
  relation, an option control over a relation to the same collection; a date, a month or a period; a list, that
  field's option control; a number, a number control; the rest, a text control), and its chip says the control's name
  in «comillas». A rule on a relation is «es» or «no es» a record, picked from all its collection's records by title,
  those of one title with what tells them apart after it (task 334)
  (its chip says that title, «un registro» before they are loaded). A change dims the blocks that read it in place
  (`aria-busy`) until the server answers; it never empties them. A page's table is the server's rows (task 102): asked
  again when a value or a rule changes, its rows dimmed in place meanwhile, «Cargando…» only before the first
  answer. A link's panel has «Con valores»: for each control of the page it opens, a select with «—», this page's
  controls of the same kind and «Valor»; with «Valor», that control's own input beside it (under it for a period),
  saved as the link's own value.
- **Automations that call, wait or hear a failure** (task 88, F18, AU-112, AU-118, AU-119, D-84, D-85;
  `components/AutomationCalls.tsx`). An automation is chosen from a plain select by its name, «Abrir» beside it, as wide
  as the column; in a list («Falla una automatización») its name goes over it. Only what can be chosen is listed, and
  with none the select gives way to one muted line that says how to have one. What the other one asks for is painted as
  its fields, by their names, each with «{ }»; one it no longer asks for says so with «Borrar». A limit is a muted line
  under its field («Como mucho, 30 días»). SALIDA says what was called, how many times and a link to each run; the run
  called says who called it on its third line, with «Ver esa ejecución» in its bar. A run that waits says for what:
  «Esperando · hasta …», «Esperando a otra automatización». Its bar has «Cancelar la espera», beside «Deshacer lo que
  hizo» when it saved something: that stays, to be undone or not; its notice is «Espera cancelada», or «Ya no esperaba» when
  it went on meanwhile (tasks 261 and 263). A server from before offers none of these steps.
- **An automation the assistant runs** (task 88, F18, AU-142, D-89; `components/Chat.tsx`). «La pueden iniciar» has «El
  asistente» as its third box. Its card in the conversation is the confirmation of always: «¿Ejecutar automatización?», the
  first row «Automatización» with its name alone (never its id), then each field by its own name, a row by its title, a day
  and a moment in words with their year («mar, 17 nov 2026, 10:00»), and a box, here and on any confirmation, as «Sí» or
  «No». A card that no longer waits says so in a sentence. The
  automation's question is a card of the turn with only its own answers (no «Otra…»), and its answer is the turn's. A turn
  that waits for an hour or for another automation says «En espera: la respuesta saldrá aquí.» and is read again by itself
  (each minute, and as the run ends in the desktop app). One that ends with nothing to show says «Hecho.», muted: a turn is
  never empty. Why one was not run is a sentence that says what to do («marca «El asistente» en «La pueden iniciar»…»),
  never a code. In «Ejecuciones» its third line says «La ejecutó el asistente». Deleting a conversation where one waits, or
  a page's chat, takes its question to the Bandeja, and the notice says it after «Conversación en la papelera ·», with
  «Deshacer»; one that asks for a file takes it on its card there too (task 275).
- **Automations that a change starts** (task 88, F18, AU-113, AU-117, D-90; `components/AutomationStepView.tsx`,
  `components/AutomationTest.tsx`). The trigger asks for its collection first, then when, and its conditions are the
  table's filter («Solo estas filas») with fixed values only. What a field held before is dragged as «Importe (antes)»,
  below the fields of now. ENTRADA has «Fila», a plain select of the collection's rows by their title, to try it with
  one; with none chosen, the latest that would count. «Publicar» says in one muted line each automation that what this
  one writes can start, and says it when it comes back to this one; it warns and never refuses. A run says what happened
  on its third line («Fila nueva en Compras») and its bar has «Ver la fila»; rows left out by a flood are one line that
  says how many, never one each.
- **A page and its automations** (task 87, F17, AU-111 to AU-134, D-78; `components/BlockShown.tsx`,
  `components/BlockPanel.tsx` `ButtonAutomation`, `components/AutomationPages.tsx`, `automations/pagePress.ts`). A button's
  «Hace: Automatización» lists the automations open to pages; choosing one fills «Con
  valores» from the controls called as its fields. Under it, «Abrir» and «Nueva automatización», which makes one from the
  page (a field for each control), names it in the button and opens its editor; then «Actúa sobre»: the blocks it shows
  something in, each a small button with a dashed accent frame that brings its block into sight, and while the panel is
  open the page outlines those blocks with the same dashed line. Not published yet, the button's list says «Calcular · sin publicar».
  Pressed, only that button waits (dimmed, spinner) and the page goes on being used. A result takes its block's
  place, in the block's own look (a chart, bars, a figure, a plain table that scrolls inside itself), and under a text
  block's words, behind a thin line, as plain text. Its foot is one small muted line, in two when it does not fit: the
  `Workflow` icon and the automation's name (opens that run), when, «200 de 350» with more rows than are shown, «Con otros
  valores» in the text's colour while the controls the button passes no longer hold what it was made with, and «×» («Quitar resultado», which gives the block its own data back). A click on a result lists no rows:
  it has none behind it. A notice «Calcular: …» with «Ver» comes only when the run wrote, replied, failed or waits
  for an answer, or did not start («Automatización apagada», «la página había cambiado en otro sitio», «la página tiene
  cambios sin guardar»): what is seen in the page is not said again. Back in front, the page
  asks for its results again only when the one question the window asks says that some result changed (A-15); with figures,
  charts or fed blocks on it, also while it is open (task 279). In the editor,
  «Disparado por el usuario» has «La pueden iniciar» («Páginas») with «La inician desde tus páginas» under it, each a link to
  its page; «Mostrar en un bloque» (`PanelTop`, in «Actuar en una página») has «Página», «Bloque» and only what that
  block takes, its card says «Gastos · Gasto por tipo», and a test says «Mostraría en «…»». On the phone the buttons
  and the results are the same, one column wide; the step is looked at only (I-42).
  **What a page starts by itself** (second part, AU-131, D-79; `components/PageEventPanel.tsx`): a control's panel has a
  section «Al cambiar» after «Aspecto», and the page's «⋯» (on the phone, «Más») has «Al abrir» (`Zap`), which opens the side
  panel with that title. Both are the same rows: «Iniciar una automatización» («Ninguna» first), «Valores», «Abrir» and «Nueva
  automatización», and «Actúa sobre», with the page's dashed outlines over blocks and controls. Only when what is chosen
  changes his data, uses the AI, or tells or asks, a switch «Iniciarla sin que yo pulse nada» comes under it, off, with
  one muted line that says why («Esta automatización cambia tus datos y usa la IA. Sin marcarlo, no se inicia.»). While it
  runs, a small spinner beside the control's name; the control is never disabled. A notice comes only when it wrote,
  replied, failed or did not start, never for opening a page with no connection; a control whose change could not be saved
  says «Mes»: «sin guardar, así que no ha iniciado su automatización». In the editor, «Leer valores»
  (`SlidersHorizontal`) has «Página», and «Poner valor» (`SquarePen`) «Página», «Control» and «Valor», set with the control's
  own input or «{ }»; its card says «Gastos · Mes · 2026-12», its test «Pondría en «Mes»», its run «Puesto en «Mes»» or «Mes»
  se quedó como lo cambiaste.
  **A block that takes its data from an automation** (third part, AU-135, D-81; `components/BlockFeed.tsx`,
  `components/BlockShown.tsx` `usePageFeeds`). The panel of a chart, bars, a figure or a table has a choice of two,
  «Una colección · Una automatización». With the second, the settings of the collection go and in their place come the
  automation (only those that fit; with none, one muted line says what one needs), its «Valores», «Abrir» and «Nueva
  automatización»; the first brings the settings back as they were. The block looks as with a result, with the same foot, but
  has no «×»: its data is the automation's. What stops it is one muted line under the last data, «Automatización apagada»
  with «Modifícalo», which opens the panel; there is no notice, and nothing moves while it is asked.
  **A block's name** (AU-130): «Nombre» is the first field of the panel of a block that shows one, over the sections, so the
  panel opens with the focus in it. It is the title, the label or the name the block already shows; a table's shows
  in its head, in the place of its collection's. Another block called the same: a muted line under it, «En las listas se llama «Total 2»: …».
  **From a table's row** (AU-138; `components/RowStart.tsx`): «Ejecutar automatización…» (`Workflow`) after «Mover a…» in a row's menu
  changes the menu for the list of those that take a row of that collection (what was just written in the row is saved before one starts, task 258) and, last, «Nueva automatización»; one that asks for
  more shows its fields there, as wide as the menu, with «Ejecutar». On the phone it is one more row of the sheet of a record held
  down, only with something to run. The links are asked for as the menu opens, never by the table.
  **«Abrir página»** (AU-134) opens the page as a click on it would. If he went elsewhere or is writing, or had to answer a question first, a notice «Página
  preparada: «Detalle»» with «Abrir» instead: a page never goes from under his hands. Its card says the page's name, a test
  «Abriría «Detalle»», a run «Abrió «Detalle»», both links. In the map its arrow says «abre».
  **A page this version cannot read** (D-80, task 252; `components/PageView.tsx`): in place of its blocks, one muted line that says
  it was saved with a newer Boni, that nothing is lost and that updating shows it; no «+», no empty-page suggestions and
  nothing to press; its name stays above. The same on the phone.
- **A page's chat** (task 87, F11, D-61; `components/PageChatBlock.tsx`, `components/Chat.tsx` `ChatMode`;
  `docs/sistema.md` §4.6 point 6): «Chat de la página» in «/» and «+» puts a «Chat» block on the page, a quiet card as
  wide as its column: a speech-bubble icon and the chat's name, with «Cambiar este chat» (sliders) at the right, its
  welcome (with none, what it is for in its owner's words, three lines at most), its buttons in a row (each writes its
  text as the owner's message; the text is its tooltip) and a bar with «Escribe a este chat…» and a send arrow.
  **It is for one thing** (D-113, task 361): just put, the card has in place of the welcome and the bar the question
  «¿Para qué es este chat?», a box of three lines with the caret in it and an example as its placeholder, one line of
  help, «Nombre», «Guardar» and «Ahora no». Without an answer it says «Este chat aún no tiene instrucciones: contesta sobre
  lo que muestra la página.» with the link «Decir para qué es», and the bar works. Writing there opens a new conversation in Boni's floating window (on the
  phone, which has no window, in «Boni»: Back returns to the page; task 297; one that could not be sent stays written
  in the block), in the chat's mode: over the composer a chip with the chat's name (its page is the tooltip) and «×»
  («Salir del modo de este chat»), and the conversation goes on there. Its panel (the sliders, or «Modificar…» in the
  block's handle, as any block's) has «Nombre», «Para qué es», «Bienvenida», «Botones» (each in a frame, what it says and
  what it writes, up to six, «Añadir botón»), «Lo que puede ver» (a list per collection of the page: «No la lee», «La lee»,
  «La lee y propone añadir o cambiar»; «Lo que dice su automatización» when its editor set something finer; one
  closed to the AI has no list, only «Cerrada a la IA: no la lee»; under them, one line says that the page's figures go with
  «Leer sus cifras») and «Lo que
  puede hacer en la página» (three switches, and «Nada cambia sin un «Sí» en su tarjeta.»); then «Guardar», disabled
  until something changed and fits (and saying what is still to be written, on a line over it), with «Descartar cambios» beside it meanwhile, and «Abrir la automatización» for the
  rest. Why it could not be saved goes over the buttons, in red; a text over its limit says how long it is under its box.
  Closed with Esc, what was typed is there when it opens again. Switched off in «Automatizaciones», it says
  «apagado» and its bar and buttons are disabled; its automation gone, the block says «Este chat ya no existe.». In
  «Automatizaciones» it shows as any other, its trigger «Mensaje de chat» fixed and its step named «Agente». Every word of it, and of what
  it answers, is plain text. A figure in its answer that is a block's total or count (D-62; «Gastaste 312,40 € en 14
  movimientos») is a quiet button: dotted underline, solid on hover, tooltip «Ver las filas»; a click opens the page
  and the rows panel with the values the figure was read with, whatever the page holds now. A block the chat would add
  comes first as a confirmation card, «¿Añadir bloque?», its settings by their names, one row each («Bloque: Cifra»,
  «Colección: Movimiento», «Qué cuenta: La suma», «De: Importe», «Periodo: Desde siempre»), never a text of code; «Sí,
  añadir bloque» adds it, and the run's Undo takes it away.
  **It is an automation** (F16 S2c, AU-137): the block's words, buttons and on/off are what its published version says. A
  message looks as before; what its run would
  change comes as the same confirmation card in the conversation (a value of the page included, titled «Cambiar valor»),
  which «Sí» accepts only from a personal device and «No» declines; the chat is in the list of automations, and each
  message is a row of its «Ejecuciones».
- **Boni's template pages** (design audit, 2026-10-25; `packages/views/src/templates.ts`,
  `components/TemplatePill.tsx`): «Uso de la IA» (spending, calls, what the AIs read and changed, spending by day, by
  model, calls by use), «Actividad» (reads and changes, by day, who, in which collection, the table of Boni's activity,
  a link to «Registro») and «Registro» (runs, their duration and cost, a daily chart and the table) come with every
  account as ordinary pages of ordinary blocks, over Boni's own read-only collections («Llamadas a modelos», «Actividad
  de Boni», «Ejecuciones»). A run opens to its steps in words (task 52; task 90: each step by the editor's name, what came of it and what it does, never a rule's code), then «Leyó», «Hizo», «Propuso», «Decisiones» and «Modelos» as short lists; «Copiar» puts it all in the clipboard as text, headed as carrying text of his data; «Recorrido» draws it on the map (as from a turn of the chat and from a proposal's page). Nothing in it is a link or markup. A link block opens only a real page and says if its destination is gone. Under the page's
  name, «De Boni»; once changed, «Modificada», which opens the list of changes (+ added, − removed, ✎ changed, ⤢ another
  size, ↕ where the blocks are) and «Restaurar la de Boni» (Undo in the notice and Ctrl+Z). Removed, a template stays
  removed (the trash brings it back).
- **Boni's own collections** (`apps/server/src/systemCollections.ts`): in a database block they carry «De Boni · solo
  lectura» instead of a level of what the AI sees (no AI sees them): no «Nuevo», no editing, no opening a row but a run's,
  which opens what it did (an automation's in its editor, any other on the map; its name says what it was about, and its
  state tells «Falló» from «Parada» and says «Deshecha»). «Actividad» tells «Borró» from «Cambió», what a person accepted is
  «Tú»'s, and «Cambios de las IAs» leaves out what a person did or accepted; a call to a model that failed is in «Llamadas
  a modelos». An empty table says why in one line («Nada con estos filtros», «Ningún modelo llamado aún»; task 225). They
  are counted like any collection. «Mis datos» is the one a person changes (its rows are his collections and pages:
  the item «Mis datos» below), so it has no pill.
- **Databases as Notion's** (plan PR 19, `components/DatabaseBlock.tsx`, its head in `DatabaseHead.tsx`): "/" + a
  collection's name puts it on a page; «Tabla nueva», the first of «Bases de datos», makes a collection («Tabla», «Tabla
  2»…) and puts it there with its name open to be written (task 222). **The head as Notion's** (task 69; decided 2026-11-05, with Notion's «Tareas BD»
  as the reference: cleaner, less text): on the left a collection's **views as tabs** (its own page and «Mis
  datos»), each its layout's icon and its name, the open one lit; a click opens one, a double click renames it in
  place (Enter or leaving keeps the name, Esc does not), the right button opens its menu (each with its icon: Cambiar
  nombre, Duplicar vista, Mover a la izquierda or a la derecha, Eliminar vista in red: never the last one, and
  «Deshacer» brings it back whole, where it was); a tab dragged onto another takes its place; «+» («Añadir vista») shows the layouts as tiles
  (Tabla, Tablero, Lista, Galería, Calendario, Diagrama) and makes a view of that one, named after it and opened. A
  view still named after its layout takes the new one's name when its layout changes. The account keeps a collection's
  views (`rowUi.views`, at most 20: one more is «Máximo 20 vistas»), the same on every device: changed in two tabs or devices at once, what each one
  added or changed stays, setting by setting (`mergeViews`, task 217); which
  one is open is this device's. A page's block keeps one view (in the page): its name, then that view's tab, which
  opens the layouts' tiles. On the right, **icons**: Filtro, Ordenar, Buscar (it turns into a field; the rows with the
  words in their title or in any of their
  values, accents or not, nothing kept; Esc closes it), the view's settings
  (Ajustes de la vista), then «Nuevo»: the new row opens with the caret in its name, holding what the view's filter
  asks for («Estado es Leído»: it is «Leído», so it is seen; task 219), and where the view still does not show it (a
  filter that names no one value, a search, a calendar) its page opens, on its name (task 217). **In the collection of the
  money «Nuevo» opens the form of «Apuntar gasto»** in the panel (D-144, task 391), Gasto or Ingreso first, with the day
  and the account set and what the filter or the calendar's day asks for: an empty row took 14,50 as income. So do the
  row under the table, the tree's «Nueva nota» and the phone's + inside it. With something typed in the form, «Nuevo» leaves it as it is; saved,
  it is a row of the table, and its notice has «Deshacer». An icon
  whose part of the view is on (a filter, an order) is in the accent's colour. Filtro and Ordenar show **the bar**
  under the head, Notion's: the order on the left with a vertical line after it, then the filters and «+ Filtro» (at
  the table's edge when there is no order, and with only the table's own line under it; task 223), each a
  chip (the order's says its columns; a filter's says itself, «Estado es Leído»). Ordenar shows it with
  the order's chip open: each column it sorts by, in the order they count, with Ascendente or Descendente and its
  cross, and «Ordenar también por» for one more, which breaks the ties of those before (task 219); a list sorts by its
  values' own order. While its rows are being used they stay where they were seen, so one edited in a column of the order
  does not leave from under the next click: they are put in order on pressing anywhere else (its head and its bar
  too; task 277); in the phone's list, as well (a row ticked in one that goes by its box: task 285). Filtro with «+ Filtro» open (the
  properties): a property chosen adds its rule and opens its chip for the condition and the value; a rule without
  its value yet filters nothing. Under the properties, after a line, **«Filtro avanzado»** (Notion's «Add advanced
  filter»; task 75): a filter of several rules in one chip, «2 reglas» (its rules in words on hover and for a screen
  reader, «Título contiene ray o Estado es Leído»). It starts with one rule on the title, open: «Donde Título
  contiene…»; each next rule has «y» or «o» before it, chosen on the second (a select) and said on the rest, the same
  for all, as Notion's; «+ Añadir regla» adds one, each rule's bin is «Quitar regla», and «Quitar filtro» takes the
  whole group (so does its last rule). A filter or a rule taken off says «Filtro quitado» with its «Deshacer» (task
  223). The plain rules and each advanced filter all hold together. One level only:
  Notion nests groups inside a group, Boni does not yet (a group of «y» or «o» rules covers what was asked, and a
  nested one is hard to read in a chip). The editor's rows keep a narrow first column (52 px) for «Donde», «y», «o»
  so the three fields still fit a phone. Following Material 3's chips (a filter chip says its state in a word or a
  count, its editing in a menu) and Nielsen Norman Group on advanced search (the and/or shown in words, next to the
  rules it joins, never as a symbol). The bar stays while the view has an order or a filter, and goes when they go.
  **A list that ticks** (task 416, D-168; `ListShown.tsx`, `core/listBox.ts`): in any collection with a checkbox column, a
  view with the «Lista» layout goes by one of them. The box is before the row's name (in a 32 px place, named
  «Comprado: Leche»); pressed, it marks the row done, which is struck and goes, with «Hecha: Leche» and its «Deshacer»,
  and the focus goes to the next box. Over the rows, «Pendientes», «Hechas» and «Todas», the same as the phone's chips;
  it opens on what is to do, or on all of it where the collection keeps events too (D-140: an event has no box). «Casilla»,
  in the view's settings, says which: each checkbox by its name, or «Ninguna». A view made a list takes the one its
  collection says that means done (its role `done`), else its first; a list from before ticks nothing until one is chosen.
  With no order of its own it goes as the phone's (`listSections`): what is to do, the soonest first; done or all, from today
  on and then what is past, the nearest first; without a day, by title. The same rows, in that order, are its widget's.
  What it shows is chosen for that list and that box, and lasts until its collection is opened anew. A table never
  changes for having a box.
  **The view's settings** (its icon) are Notion's «⋯» of a view (decided 2026-11-03, task 41): the view's name (a field,
  on a collection's page), then a short list, each row saying what it is now on the right («Tabla», «5 visibles»,
  «Título ↓») with a chevron, and opening its panel in the same box (its head, «‹» and its name, goes back): Diseño
  (the layouts as tiles, the view's marked), Propiedades (each shown or not, with a grip
  that moves it by dragging or with ↑ and ↓), Filtrar (the view's rules, as the
  bar's, each advanced filter with its rules, and «Añadir filtro», «Filtro avanzado»), Ordenar (the same list as
  the bar's), Agrupar (a board's list), Casilla (a list's, D-168), Fecha and «También en el
  calendario» (a calendar), Columnas de sistema (a table); under a line, the collection's notes in the sidebar (its
  eye), Duplicar vista and Eliminar vista. It opens on the list again. Table: the title column first, 34 px rows,
  hairline grid, each cell edited where it is (text and numbers as a field, Enter or leaving saves, Esc does not;
  a date left half written keeps the one it had, one emptied is emptied;
  selects as Notion's coloured pills from a menu; checkboxes at once; relations from a picker: the target's rows by
  title, filtered as one types, one with «Ninguno» or several with a click each, the ones it names that are gone first,
  ticked, to be taken off («Ana (en la papelera)», «Borrado para siempre»; task 244), as is one moved to a collection
  the relation is not to («Ana (ahora en Familia)»; task 334); the box to write a title has the focus as the list opens
  (on a phone, once tapped), the list has every record, coming in parts, and those of one title say under it, in small
  muted words, what their fields say, or the day they last changed: Enter picks none of them, a press does. While parts are missing it says how many are here («Cargando: 2.000 de 2.203»;
  «Solo se ha mirado en…» when the rest did not come), and Enter waits for them; a related
  record is called «un registro» while its title is not here, and «Sin título» only when it has none; decided
  2026-11-02: every property but the system's is editable, D-21; Boni Calendar shows the same relation by the same title, without the vault's
  brackets), delete on hover with Undo. **What a relation names opens** (task 344): in a table, on a card and in a
  row's page, the name of a related record is a link to it (underlined under the pointer; always where there is none),
  and the rest of its cell, with a pencil at its right (under the pointer, or always on a phone), opens the list to
  change it. With the keyboard, `Tab` stops at the cell, which changes it, and then at each name, which opens it. From
  a table, a card or the side panel it opens in the panel and the table stays; from a row in full it takes its place,
  with «Atrás» to return. In a table or a card the names stay on one line: those that fit,
  whole, and then «…» (a first one longer than the line is cut); one with no room shows while the keyboard is on it.
  Where there is room for them all (the row's page, a column with «Ajustar texto») each is whole, 20 of them and then «y 280
  más», which on the page is a press that gives the rest. A relation nobody can change
  there still opens. It opens in the collection it is in now. When it fails, what is open stays (on a phone, the properties too) and a line says why:
  «Esa fila se borró…» with a way to «Papelera», «Borrado para siempre», «No está en este equipo» with no
  network and no copy of it, or «No se pudo cargar». **Several days** in a cell (task 223) read «16 oct 2026, 23 oct 2026»; a click
  opens a box with a field for each, its cross and «Añadir un día», saved as one change when it closes. A value too
  long for its cell ends in «…». **On a card** (board, gallery) a value that does not say what it is (a date, a
  number, a box, a text) has its column's name before it, muted; a list's pill, a link or a file has none. A row with
  no name is «Sin título», muted, in every view. The calendar's month has the weekdays over it.
  Each column is as wide as its kind of value (title 280 px, text 200, number 110, date 140, select 150, relation
  190, checkbox 72…), or as its own name asks for when that is more, up to a text's (task 223), never stretched to fill the page (decided 2026-10-30): dragging a column's edge widens or
  narrows it (an accent line under the pointer), a double click on the edge brings the usual width back, and the
  account keeps each width per collection on every device; a table wider than the page scrolls sideways, its scroll
  bar at the window's bottom however many rows are left, and its head stays at the top while the rows go by (task
  219). While columns are left on the right, that edge has a line and a shade of the text's colour, 20 px, over the head
  and the rows; at the end it goes (task 242). A column dragged by its head onto another takes its place in this view («Mover a la izquierda» and «a la
  derecha» in its menu). Numbers are written as Boni's language does, a column's all with the decimals of the one that
  has most (four at most); an amount of money with its «€».
  **By the keyboard** (task 219; a spreadsheet's keys, `gridKeys.ts`): the arrows go from cell to cell, a letter or a digit starts writing in place of the value (in a list, it searches), Enter opens
  it, F2 renames a title; Enter and Esc leave the focus on the cell, and Esc on a cell stays in the collection. Back
  from a row's page, that row has the focus. A menu or a list goes by its arrows too, Home and End to its ends. A cell
  is heard as «Estado: Leyendo», «Estado: vacío».
  `Tab` in a row's last cell goes to the next row's title, never to the bin at its end, which has no stop of Tab: the
  arrows, the row's menu and the bar of the ticked ones reach it (task 384). In the row just written, when no other
  follows it, `Tab` saves the cell and makes the next row, its title being written, as «Nuevo» does, and what is typed
  while it comes goes in that title; one only gone through makes nothing, and Tab goes on out of the table. A group's
  head and «Cargar más» are stops of Tab as any button. If the new row cannot be made, it is said and the cell stays
  open with what was typed.
  **Ctrl+Z** (and Ctrl+Shift+Z) takes back what was changed here last, after its notice is gone too: a cell, a row
  made or deleted (and a page, task 220: from where its deletion left the user), a view, a column, what «Mis datos»
  changed, a chart; each place its own, so nothing changes where
  the user is not looking (`core/steps.ts`). While a text is being written, the key is that text's. On a row's page,
  with nothing of its text left to undo, the key does not go on to the row's title or values changed before it.
  A row open as
  a page has a page's «…» in the top bar (task 220): «Historial», «Ver en el mapa», «Copiar enlace» and «Borrar», which
  goes back to where it was opened from; «Deshacer» opens it again. Over its name there is only «Historial»: its
  collection is said once, in the top bar (task 242). A row's
  title opens it with a click and is renamed in place with a double click (the whole name chosen, as a file's). Rows
  are chosen as in a file manager: a box before the first column (shown under the pointer, and on every row once one
  is chosen), or a click just left of it; on a collection's own page the boxes sit in the page's margin, the first
  column under the title, and the whole strip up to the sidebar chooses a row and lights it under the pointer. Ctrl
  adds or takes out one, Shift takes the run from the last one chosen, Ctrl+click on a title chooses instead of
  opening; the box in the head chooses all, those not drawn yet too, and the bar says how many. Chosen rows are tinted
  with the accent's soft colour, and a bar over the page's bottom (above a toast) says how many, with «Abrir» (one),
  «Borrar» / «Borrar N» and ✕, so nothing in the head or the table moves; the head keeps its options, and a click on
  one of them, Esc or a click outside the table lets go, and so does starting to edit any cell; Supr or Retroceso
  alone (with Ctrl, Alt, Meta or Shift, never), with the focus in the table, deletes them (one Undo for all; where the server
  fails at one, a single toast says «Borrados 2 de 3.» and why, and its Undo brings back those that went). The
  right button on a row opens its menu (each with its icon: Abrir, Cambiar nombre, Duplicar, «Mover a…», Copiar
  enlace, Borrar; with several chosen, «Borrar N»); a row not chosen is chosen alone first. «Duplicar» (task 223)
  makes «X (copia)» with its values and its text, which keep saying where they came from. A row brought back is where
  it was among the rest: a deletion is no change of it.
  **Where the rows are files** (task 213; `TableFiles.tsx`, `store/newRows.ts` `newFiles`) a new row is a file: every
  «Nuevo» opens the system's chooser, several at once, and each is a row already filled, one after another; closed
  without choosing, nothing is made (in one that keeps notes beside its files, a new row is a note as ever, and files
  are dropped). Files dragged over the table outline it as the conversation does («Soltar») and
  are added where they are dropped. Between the head and the rows, a 34 px line for each on its way: its name, «N %»
  and the 2 px `--accent` line. One that does not go in stays on a 12 % `--bad` tint with why («Pasa de 1 GB», «Está
  vacío», «Sin conexión: añádelo otra vez») until its «×» or the next ones added; the others go on.
  «Mover a…» turns the menu into the list of the owner's other collections (never Boni's own), with the focus on the first; a click moves the note
  there, out of this table, with a toast «Movida a X» and its Undo; with values that have no column there it names them,
  «Movida a X. Sin sitio allí: Estado, Páginas», and they come back with Undo (task 327). A card of the
  board, the gallery or the list opens the same menu where the pointer is (task 42), lit while it is open; its
  «Cambiar nombre» writes the card's title in place. **A collection of thousands of rows** (task 213) comes in parts
  of 2,000, the latest changed first, and the table reads them all by itself, up to 10,000, a row brought back with «Deshacer» where it was (task 329); under it a line says what
  is not here yet, never passing a part off as the whole: «Cargando: 2.000 de 5.000», and stopped (no connection, or
  more than those) «Se muestran 2.000 de 5.000» with «Cargar el resto»; with a search or a filter, «Solo se ha mirado
  en 2.000 de 5.000». With every row here it says nothing. A page's table (the
  latest 5,000) and the phone's list (the latest 2,000) say so the same way, and while any is missing a column's
  calculation says of how many it is, «Suma de 2.000 filas» (task 257). A board draws each column's first 50 cards, with «Cargar más». **A column's menu**
  (tasks 40 and 76; Notion's property menu, its entries in Notion's order): a click on its name opens it under the
  name, the right button where the pointer is. At its top the name, written in place (focused; Enter keeps it). Then,
  each with its icon (Lucide's, as the rest of the app's menus): «Editar propiedad» (a panel with the name, «Tipo»
  and, for a list, «Valores»: each with its colour, one of nine, a grip that moves
  it, its name in place, and ✕, which takes it out of the rows that have it too, «Valor «Leyendo» quitado de 3 filas»
  with «Deshacer»; «Añadir un valor» at the end; a name empty or already there goes back to the one it had, saying
  why) and «Cambiar tipo» (the kinds: Texto, Texto largo, Número, Lista, Lista múltiple, Fecha, Fecha y hora, Casilla,
  Enlace, Correo, Teléfono; also for a relation while it is empty, trash included: with links it says «No se puede: la
  columna tiene enlaces. Vacíala antes, también en la papelera», task 298); a line; what this view does with it, saved with the view (on the server, the same on
  every device): «Filtrar» (a rule on the column in the bar, its editor open for its value; the column's rule if it
  has one, moved last, never a second), «Ordenar» (Ascendente, Descendente, the empty ones last in both, task 220;
  Quitar orden), «Agrupar» (the rows under each of its values, in a list's order, a ticked box first, the empty last
  as «Sin X»; a date asks how, «Por día», «Por semana» from Monday or «Por mes», kept with the view, task 220;
  each group's head with how many, shut and opened with a click, its first 50 rows and «Cargar más»; also
  under «Agrupar» in the view's settings, with «Sin agrupar»; a view has one grouping, so a table and a board of the
  same view share it, and Shift takes a run of the rows as they are on the screen, group by group), «Calcular» (a panel with «Ninguno» and what its kind
  can calculate: every column counts — Contar todo, Con valor, Vacíos, Valores distintos and their percentages —;
  numbers sum, average, median, minimum, maximum and range; dates the oldest, the latest and their range in days;
  boxes the ticked and unticked; amounts in several currencies give «—», also when the currency is a column of its own and it is the collection's amount
  (task 285); the result at the table's foot, over every row the view keeps, its short name in
  grey and the value; a click on the foot opens the same panel, and an empty foot says «Calcular» under the pointer),
  «Fijar» (the columns up to it stay while the rest scroll sideways; a line marks where they end), «Ocultar» and
  «Ajustar texto» (its values over several lines); a line; what the collection does, through the store with Undo:
  «Insertar a la izquierda» / «Insertar a la derecha» (a text column «Propiedad» beside it, whose menu opens to name
  it), «Duplicar» («X (copia)» right of it, with its values and their origin; «Deshacer» in the toast; undoing an
  insert or a duplicate archives the column with its values, as «Borrar» does, not wiped) and «Borrar»
  (its values kept, «Deshacer» in the toast; later, «Papelera» lists the deleted columns under «Columnas», each with
  its collection and «Restaurar», which says so when its name is another column's now). A tick marks what is on (sorted, grouped, calculated, pinned, wrapped).
  The title column renames and has Filtrar, Ordenar, Calcular, Fijar, Ajustar texto and «Insertar a la derecha»
  (nothing goes left of it); a mother's column is not edited, retyped or deleted from a daughter (its view entries,
  inserting and duplicating stay); Boni's own collections and the mail's have no column changes. The menu follows
  Notion's property menu and the menus guideline the app keeps (Apple HIG, «Menus»; Material 3, «Menus»: an icon per
  entry, groups split by lines, destructive last and in red; NN/g, «Contextual menus»: the same entries on a click
  and on the right button). A column's kind changes with its values, converted: a text's «12,5» into a number, its
  words into a list's
  values, any of them into text (task 219); a column its collection works by (its day, its amount) keeps a kind that role
  can have: a toast says so. A change that would empty some, those that cannot be
  read as the new kind, asks first in the kind's own row, in red, «¿Vaciar 3 valores? Pulsa otra vez», with why under
  it (a second click on it changes it, not the second of a double click: one in the first half second is not heard;
  nothing is asked when nothing is lost; the trash's values count too; a value written meanwhile asks again with the
  new number; Esc changes nothing and gives the focus back to the column's name); done, the focus is back on the name
  too, the table shows it at once and a toast says «Tipo cambiado: 3 valores vaciados» (or «Tipo cambiado») with
  «Deshacer», which brings back the kind and every value; once a value of the column was written since, or the column
  changed again, it would overwrite or empty it, so the toast says «No se puede deshacer: la columna ya cambió»
  instead (another column's change is not in its way; the Undo of what Boni or an assistant did keeps the same rule,
  in its own words); one that fails is offered again. While it is sent the row says «Cambiando…» and no kind can be
  picked; the row keeps the keyboard's focus through both (Enter says yes, Esc puts the menu away); a
  failure, or no answer in 30 s, puts the menu away and a toast says how it ended (task 209). A «+» at the head's end («Nueva columna»): a
  name and a kind (the kind's name when left empty, «Texto 2» when there is one). A list starts with no values (task 213): its cell's menu has a
  box, «Buscar o añadir», where Enter picks the value found or makes the one typed («Añadir «Alta»»), so the first
  value typed makes the first option; one that could not be added stays typed under its toast. A list gives each
  property its column, as wide as its values, so they line up from row to row and none is cut half way through a word.
  On a collection's own page, in every layout, the page is centred and as wide as what it shows (decided 2026-10-30; a list,
  a calendar and a diagram, the whole window, as a wide table does, so its title and head stay where they are from one
  to another: task 219): a table's columns, a
  board's columns, a gallery's cards (220 px each), a list's rows, from 560 px up to the window's width (then a table
  or a board scrolls sideways, a gallery wraps); what is narrower than 560 px is widened to it, and a calendar fills
  the width. The title sits over the first column (a table's boxes in the margin), the head's options end where the
  content ends, and the views' tabs keep only their icons when the head is narrow.
  Boni's own tables have no boxes, menu or delete column; their widths and their views are kept too.
  A table of more than 150 lines draws only those near the screen, in blocks of 25 (`TableLines.tsx`, task 222): the
  rest keep their height, and what is being written stays drawn. A filter by a related record says its title wherever it
  is read, asked for alone when that collection is not on screen, never «un registro».
  What is typed in a cell is never lost or changed in silence (task 211): numbers and amounts are read and shown by
  Boni's language, not the browser's («2.500» and «2,5» in Spanish, «2,500» and «2.5» in English), a duration as its
  cell writes it or as people do («1h30», «1:30», «2h», «1,5h»; a bare number is minutes), a year of two digits is this
  century's, and «ejemplo.com» becomes a link with its https://. What does not read is not sent: a number, a day, an
  hour or a duration goes back to the value before with a toast («Número no válido», «Fecha no válida», «Hora no
  válida», «Duración no válida: escribe «1h 30min»»); a link, an e-mail, a phone or a text over the limit stays in its open
  field, outlined in `--bad` with why under it and the form it needs («Correo no válido: escribe «nombre@ejemplo.com»»,
  «Máximo 10.000 caracteres»), and so does the title of a row's page. A day with its hour is written in the device's
  hour, the one its cell shows. **A day is also typed in words** (task 222): a letter in a day's cell turns it into a
  text, read as the calendar's quick create does («mañana», «el viernes», «3 mar»). **A start and its end go together**
  in every place a record is edited (a cell, its page, the calendar, a correction): a start or a day that moves takes
  its end with it, and an end before its start is not taken, with «Fin anterior al inicio»; an hour taken away takes the
  end's too. Left open and taken off the screen (another place opened, its
  row gone from the view) it says the same in a toast, and its field opens again with what was typed. Only an emptied
  field clears the value; Esc always goes back. A long text, or one with lines, is written in a box of lines: Enter
  saves, Shift+Enter adds a line. Enter and Esc leave the focus on the cell's value; Tab saves and goes on to the next
  control. A cell or a title that opens with what was typed over a value changed elsewhere writes it with Enter, never
  by being left untouched.
  Board: a column per option (and "Sin X" when used), cards dragged between columns change the select. Calendar: a
  month from Monday, today marked, "+" on a day adds a row on it; what lasts several days is on each of them, its
  hour on the first (what ends at 0:00 does not take that day, task 220); "Semana" shows seven tall days with every item
  (its start time over its title); "También en el calendario" (the view's settings) adds other collections, each with
  its colour and a legend. A filter (Notion's): a property, a condition that fits its type (es, contiene, está vacío,
  antes de / después de a date, hasta / desde with that day in it, mayor que…) and a value. A date's value is «—» (no
  filter yet), «Hoy», «Esta semana» (from Monday), «Este mes», «Próximos 7 días» and «Últimos 7 días» (today in both),
  «Una fecha» or «Entre dos fechas», the ranges counted from the day it is looked at (task 220). «Hoy» and the day and hour of a «Fecha y hora» are
  the person's zone's everywhere: the cell, the filter, the order, the groups (one per day) and the calendar say the
  same. A save that is refused says why in its toast («Máximo 10.000 caracteres», «Fecha no válida», «Ya hay un valor
  con ese nombre»): `core/refusal.ts` reads the server's code for pages, cells, rows, columns and collections, and
  «Inténtalo de nuevo» is only said when nothing was answered or the server failed (task 220); a list's value whose
  new name is refused shows again the one it has. On a page, the view (layout, sort, grouping, hidden
  properties) is the page block's; on a collection's page and «Mis datos», the collection's saved views; the rows are
  the collection's (`/api/data/*`, a personal device only).
  Every collection's head has a quiet pill with what the AI sees of it (Visible, Opaca, Restringida, Privada, each
  with its icon); it opens «Como todas (Visible)», or «Como «Diario» (Restringida)» in one inside another, and the four
  levels with a line of help each (D-134). Privada is locked: elsewhere its menu only says
  where to unlock it; a level chosen says so, ««Libros» ahora es Opaca», with
  «Deshacer», and Privada how to go back («desbloquéala en su página») instead of it; on the collection's own page
  (its name in the tree) "Desbloquear…" opens a dialog that asks for the new level and its name typed. A collection's
  page shows its mother above its name and in the crumbs, which go up to it. Esc on a collection's page only closes what
  is open (a menu, a panel, the ticked rows): it never leaves for its mother nor «Mis datos» (task 384). From a row,
  Esc goes back to its table.
  "Una parte con otro nivel…" (in the pill's menu) opens the collection's rules: each is Notion's filter editor and a
  level, listed in words ("Título contiene Tutoría · Restringida"); the pill shows "+N" when there are rules. One whose
  column was deleted, made another kind or lost the option it asks for says under its words, small and muted, never cut,
  what it does until it is changed: «Una columna suya ha cambiado: vale para todos los elementos hasta que cambies esa
  condición o quites la regla.», or «…: no abre ningún elemento…» for one that opened a part (task 298); an option or a record that is gone
  reads «algo que ya no está», never its id. On a phone each rule's words go over its controls. Whatever
  would lower something private asks for the collection's name, and only on its own page; another condition of a private
  rule too, with no level to choose and its own help («Esta regla es privada: con otra condición, los elementos que ya no
  cumplan lo que pide pasan al nivel de la colección…», task 303). The open window follows what another device does to
  the columns, and keeps the rule being edited.
  Beside the pill, a collection's page shows what it can do as tags (2026-11-13, `docs/clases.md` §6): Calendario,
  Tareas, Dinero, one word each, filled when it has it and faint (an outline) when it only could (it has a date, a
  checkbox, or a number and a date; Tareas also with a date alone, as its box can be made there, task 421). A tag opens its roles, a row each with its field on the right (Día, Hora, Hora de
  fin, Día de fin or Fin; Hecha; Importe, Categoría), each row a panel of the fields that can play it («Ninguno» for
  the optional ones; without «Hora», «Hora de fin» goes with it, said in one line, task 222); a role its mother gives shows «…, de Madre» and is not a row to open. «Quitar» takes the tag
  away at once with «Deshacer» in a toast; if that hides something (the collection from Boni Calendar, its tasks) one
  line under it says so before the click, and a field list whose choice moves its records in Boni Calendar says that
  in one line under the fields. No dialog. **Tareas** has two rows more once it has its box (D-173): «Cuáles son tareas»
  («Todos», «Solo algunos», each with a line of what it means) and «Una vez hechos» («Tachados», «Atenuados», «Igual»); and
  the list of its boxes ends with «Casilla nueva», which makes a column «Hecha» and gives it the role. «Deshacer» takes
  back the choice, and the column it made.
  After them, **«Formulario rápido»** (D-177, `components/QuickFormTag.tsx`), filled while the collection is in the «+»: a line
  on what it is for, «Mostrar en el «+»», its name there in a box (its own collection's until it is changed) and, under
  «Qué pregunta», its columns, ticked those it asks for; the last one ticked cannot be taken out. In the money's, a line
  on what an expense asks, in place of the columns. Two ticks in a row are two changes, and neither undoes the other. On
  the phone, «Poner en el «+»» and «Quitar del «+»» in the collection's «…», each said in a toast. The desktop's tray has each form by its name; with several, «Apuntar»
  unfolds into them; with none, nothing.
- **Notes as pages** (2026-10-22): a row's text is edited with the page's block editor (headings, lists, to-dos,
  quotes, code, dividers; "/" offers text blocks only), saved as Markdown; what it does not paint yet (an Obsidian
  embed that found no file) shows as written. **A Markdown table** in the text of a note or a page (GitHub's: a line of
  cells and one of dashes under it; task 220) is painted as a table while the caret is elsewhere: 14 px, 1 px lines, its
  head on `--hover`, each column aligned as it says, its cells with their inline formats, a cell broken between words
  past 280 px, and scrolled sideways when it is wider than the text. A click or a tap in a cell, or the arrows, show its
  text to write in (the caret at that cell's end); it is a table again when the caret leaves, once the pointer that took it lifts (nothing moves under a press). Its bytes stay (D-66). A note is titled by its first `# Heading`, never its file's slug.
  Its properties start unfolded (decided 2026-11-02: they are what the page is about); folded ("Ocultar propiedades",
  a chevron; "12 propiedades" to unfold) they stay so for that collection. Each property hides with the eye that shows on hover (as Notion's); hidden ones
  wait, dimmed, under "N ocultas" at the end, where the same eye shows them again. The account keeps both per
  collection (Boni, Boni Calendar's peek, every device). A note opens with its properties over its text (decided
  2026-11-02: they are what is changed from the calendar), folded only where he folded them. Its lines start at one
  edge, the title's: the collection's name, "Ocultar propiedades" (its chevron after the words), each property's name
  and the text; a property's name and its value are both 14 px (task 223).
- **Editing as a document** (decided 2026-10-30; phase 1 of the Boni note «Boni: el editor de páginas»; task 2g, its
  engine, 2026-11-13). The text of a page or a note is one document, as Google Docs': a drag from one block's text
  into another's, or Shift+click, selects loose text across blocks, Shift+arrows grow it line by line, and typing,
  Supr, Retroceso, Enter, Ctrl+X or a paste replace it, the blocks it began and ended in becoming one. Ctrl+C copies it:
  plain text within one block, Markdown across blocks (Boni gets the same blocks back). Supr at a block's end brings
  the next one up into it, as Retroceso at a block's start joins it to the one above. That is only for a Retroceso
  pressed with the caret already there: one that deletes the first letter, or Ctrl+Retroceso the first word, leaves the
  line a block of its kind, and Ctrl+Retroceso stops at the line's start. The arrows cross between the name
  (a page's or a row's) and the text: ↓ or → at the name's end, or ↓ anywhere in a name of one line, go to the text's
  start (a first block that is not text is selected, an empty page gets its first line), and ↑, ← or Retroceso at the
  text's start go to the name's end; Retroceso held down stops at the text (task 220). Whole blocks are selected as
  Notion's: Esc (the blocks the selection touches; a second Esc lets go, and from there Tab goes on to what comes after
  the text and Shift+Tab to what comes before it; a third leaves, as the peek's), Shift+↑ or
  Shift+↓ past the text's first or last line, Ctrl+A twice (its block's text, then every block). Selected blocks are
  tinted with the accent's soft colour, one that is not text (a «Cifra», a chart, an image) over its card and with a
  2 px accent line around it (task 220). On them: Ctrl+C copies them as Markdown, Ctrl+X cuts, Supr or Retroceso
  deletes, Ctrl+D duplicates (the copies stay selected), Ctrl+Shift+↑/↓ moves them, Tab and Shift+Tab nest them, ↑
  and ↓ move the selection (Shift: grow it), Enter edits the first one (its text, or «Modificar…» where it has one), typing puts what is typed in their place;
  Ctrl+Z undoes any of it. Pasting several lines makes a block of each line, heading, list item or to-do (the
  text before the caret joins the first, the text after it the last; a table's lines and a callout's stay together, as
  do the lines of a paragraph when the page would pass its 1,000 blocks, and
  what was copied in Boni comes back as the blocks it was: task 217; those of the page's grid on rows of their own
  where they are pasted, side by side as they were, or in the column they are pasted in: task 220). **What is copied
  elsewhere keeps its format** (task 238, D-67; `core/pasteHtml.ts`): headings, lists with their nesting, boxes to tick,
  quotes, code, tables and lines come in as blocks, and bold, italics, struck words, code and links as Markdown; its
  colours, fonts and pictures do not (an emoji drawn as a picture is its emoji). A number or label its list would not
  show here («1936.», «Artículo 1.», «1.2.3.») stays in its line as text, and in a heading. Pasted in a table's cell it
  is one line of that cell; at the end of a closed toggle it goes after what the toggle holds (task 244). One Ctrl+Z
  takes it all back, over several lines selected and in a title too. What another editor made with Boni's engine copies
  keeps its format as any other's; a sheet's hidden rows and columns stay out, and a button's words come in (task 245). **Ctrl+Mayús+V** pastes the text alone, as do a
  code block and the inside of a format. A picture
  or a file pasted or dropped is kept in Boni (where the account keeps such files: asked once when there are several
  collections of files) and shown where it fell. Those that could not be kept are named in one notice, each with its
  reason («No se guardaron 2 ficheros: «vacio.txt» (está vacío); …»), with «Reintentar» when it was the connection
  or when the question of where they go was let go (task 220);
  a name Boni does not take (a dot before, a slash, too long) is changed for one it does, keeping its extension, and one
  already there gets a number («acta (2).pdf»): nothing is written over (task 223), and the same in a table of files
  and in a message to Boni (task 238);
  one alone over 5 MB names the collection that does take it, up to 1 GB, with «Abrir» to go there (on a phone, only
  one whose «+» is a file; task 213).
  A key pressed the moment the text takes the focus (↓ from the page's name, Tab, a menu that closed) does its work: the
  caret goes on from where that key left it (task 271). The arrows go from block to block as in a document; a block that is
  not text (a line, a picture, a page) is selected on the way, outlined in the accent (2 px), and what is typed or
  pasted then goes in a line after it, never in its place (Supr and Retroceso delete it). Retroceso at the start of the
  line after one, and Supr at the end of the line before, select it first; with Ctrl, at a line's edge, they do the same
  as without it (task 223). A line in Arabic or Hebrew goes from right to left, with its marker and its nesting.
  Markdown typed at a line's start («# », «- », «[] », «---») turns it only as it is typed: a paragraph that already
  begins so (a note as it was written) stays as it is. The «/» menu opens under the line being written only. A long note
  (thousands of paragraphs) opens at once and shows each letter within a frame or two (A-15, `e2e-boni/editor.spec.ts`).
  The text is saved when it is left for anything else (a title, a property, another screen), as a field is, and shortly
  after typing stops. What changed with the engine (task 2g), against the textarea per block before it: a drag or
  Shift+click selects text, not whole blocks (those are Esc and Shift+arrows); Supr at a block's end joins the next one;
  the «/» menu shows only in the block being written; a block's length is no longer cut while typing; a Markdown
  shortcut turns a line only as it is typed; the text is one field for a screen reader («Texto»), not one per block
  named by its kind.
- **Inline format** (task 2f, 2026-11-13; Obsidian's live preview as the reference). Bold, italic, strikethrough,
  code, links, addresses and mentions of notes are painted in the text: the text stays the Markdown a person writes
  (`**negrita**`, `__negrita__`, `*cursiva*`, `~~tachado~~`, a backtick, `[palabras](dirección)`, `<https://…>`, a bare
  `https://…`, `[[Nota]]` and `[[Nota|alias]]`), read as CommonMark reads it, and saved as it was written, byte for
  byte (D-67). Its marks are hidden, except in the format the caret or a selection's end is in, where they show dimmed
  (a click shows them after the pointer lifts, so nothing moves under it; with the text not focused, none show).
  A backslash before a mark keeps it as it is (`5\*3`, `\[a](b)`) and hides as the marks do (task 220).
  Bold weighs 650; code is monospace on a soft box; links and addresses are the accent, underlined; a mention is the
  accent on its soft colour. A code block and an image's words are never formatted. Each format comes on by its
  Markdown typed, by its keys or by the menu over selected text, and the same key or button takes it off:
  **Ctrl+B** bold, **Ctrl+I** italic, **Ctrl+Shift+X** strikethrough (Slack's; Ctrl+Shift+S is a browser's
  screenshot), a **backtick** typed over words makes them code (Ctrl+E is Boni's window), **Ctrl+K** with words
  selected (or the caret in a link) asks for a link's address; elsewhere Ctrl+K is still the search. Ctrl+U does
  nothing (Markdown has no underline). With no selection a key puts its marks with the caret between them, or, inside
  a format of its kind, takes it off. Over several blocks, each block's words take it. Each is one step of Ctrl+Z.
  **The menu** (`FormatBar`): a row of buttons (Negrita, Cursiva, Tachado, Código, Enlace), each pressed when the
  selection has it, over the selection, below it on a touch screen (the phone's own bar is above it), its buttons
  40 px there; a press keeps the text's focus and selection, and acts on the selection the screen shows (task 117: a
  key moved it before the engine read it, and the menu formatted one letter less). The same for every update the
  editor makes on its own (the marks repainted when a pointer lifts or a word is composed): it reads the screen first,
  so a key pressed right after a click is never undone. «Enlace» opens a field for the address
  («Dirección del enlace»: `example.com` becomes `https://example.com`; what is no web address says «No es una
  dirección»; Enter applies, Esc leaves). With the caret in a link the menu shows its address as plain text, «Abrir»
  (web addresses only), «Cambiar» and «Quitar» (its words stay). **Ctrl+click** on a link opens it; a click alone
  puts the caret in it. An address pasted over words makes them its link; what is pasted inside a line keeps
  its bold, italics and links as Markdown, HTML never painted. **A mention opens what it names** (task 110, D-71): **Ctrl+click** on `[[Título]]` (as on a link)
  opens the record or page of that exact title, case and outer spaces aside (as the MCP's `read` and a relation by
  title find it), in any collection; a mail opens as a mail does. With the caret in a mention (a click alone, or a tap
  on the phone) the menu shows its title as plain text and «Abrir». It never guesses: with no record of that title
  the menu says «No existe» (without the server, «Sin conexión»), and nothing opens; with several it lists them in
  place («N con este título»), each by its collection («Página» for a page), the day it last changed (with its time when
  two read the same) and, under them, what is its own: what its fields say and how its text starts, or a page's path
  (task 223); a press on one opens it; past twenty it says «20 de N». Without the server and with some
  collection not on the device, the only one found is listed too, over «Sin Evento: no está en este equipo», and not
  opened by itself: there may be another (task 334). «Buscando…» while the server answers. Typing
  inside a mention edits its text and never opens anything; the note is not written by any of this (D-66).
  **A mention of a record renamed since shows its name of now** (task 341), in the text and in its tables, as any
  mention; with the pointer over, «En el texto: …» says what is written, and with the caret in it that is what shows,
  with «Ahora: …» in its menu. An alias stays. In the list of several, one that had that title goes by its name of now,
  with «Se llamaba así» under it. One that may not be the only one is offered in the list and not opened, saying why:
  «Hay otro en la papelera que se llamó así», or, with no network or while the server still reads its history, «Puede haber otro que se llamó así». When it fails (no network, an older server, an error) the mention says what is
  written, nothing is said, and it is asked again (an older server, when something changes). A note's first 2,000 titles
  are asked.
- **Relacionado** (decided 2026-10-30): under the properties' line, one more quiet line with what points to the row
  from other collections, by count ("Relacionado · Deuda 1 · Movimiento 3 · Proyecto 2"), folded; unfolded, one group
  per collection and field ("Movimiento · en «Con quién»"), its rows newest first with their first date on the
  right, a click opening one. Each group folds by its name, with the same chevron (decided 2026-10-30); the collection
  keeps the line and its groups open or folded for all its rows, on every device, as the properties. Made from the
  relations alone, for any collection (a person's projects and debts, a project's tasks); it takes the place of
  Obsidian's views. Nothing points to the row: no line at all. A
  group comes with its first 50 and, under them, «Cargar más (851 más)» (task 344): each press gives four times as many
  (50, 200, 800…, 20,000 at most), and they are still there when something changes or on coming back to the row while
  the app is open. When more do not come, those that were there stay and a line says why, and the button asks again;
  with a server from before it that press brings none, and «y 851 más» takes its place, with nothing to press.
  A record moved to another collection keeps its links, and
  this line says them all. Open, in the panel or in full, the row follows what changes elsewhere or in another window
  within seconds: its values, this line and the names of what it points to (task 334, A-63); nothing being written
  moves.
- **Files in a note's text** (decided 2026-10-30): a file of the user's alone on its line (`![name|width](boni:<row id>)`
  in the Markdown) is a block: an image shows in place, at its width (never wider than the text), rounded; its name
  (the title of its record in the files' collection, what finds it there and in the search) shows over its corner
  only under the pointer (decided 2026-10-30); any other file (an image too big to show, or a file that is no image
  for all its name says; task 220) is a card with a clip, its name and "Abrir", with nothing to crop. It
  comes through the app's own channel to the server, so it shows the same on the desktop, the phone and the web.
  A file no longer there says so ("Este fichero ya no está"), only when the server says it: one that could not be read
  waits in its room without a connection and shows when it is back, or says «No se pudo cargar» with «Reintentar»
  (task 220). An image is asked for when it is a screen away from being seen, and once: the window keeps those seen (48
  million characters of them), and the browser and the desktop app keep them on the device for their session, since the
  address is the file's hash; never one of a collection whose reads are recorded (Restringida, Privada).
- **Images in a note** (task 2h, the owner's mockup, 2026-10-30): everything an image gets is written in its own link
  and never touches the file: its width (`![name|440](boni:<id>)`), its crop (`|crop=x,y,w,h`, in % of the image,
  shown with `object-view-box`), and a row (images on one line, separated by spaces). An image that never had any of
  it keeps its bytes; a note opened and left is not written (D-66).
  - **Size:** a corner (bottom right) grows or shrinks it under the pointer, from 48 px to the text's width; on a
    phone (no hover) the corner is always there and larger. Let go, it is written at once (task 100) and is one Undo
    step.
  - **Rows:** an image dragged beside another (a mouse drags after 6 px; a finger after a hold of 400 ms, so a quick
    move scrolls the page) makes a row, at most 8; a line shows where it goes, Esc cancels, the page scrolls near
    its edges. A row starts even (one height, each image cropped to fill its cell); each one then changes size in the
    row by its corner and is dragged on its own, inside the row, to another row or out of it above or below a block.
    The part of each that its cell shows is chosen by cropping it: the box starts on what is seen and keeps the cell's
    shape (task 220).
    A row left with one image is a single image again.
  - **Look:** one click (a tap) shows the note's images large, in their order in the text, with their name, "n de N",
    arrows (the keys ← → too, and a swipe), and Esc or a click outside to close, the focus back where it was, or on the
    image when nothing had it (task 223). With the block selected (↑ from the
    text), Space opens it. It takes no shortcut of Boni's: a key pressed elsewhere (the search box) is that box's.
  - **Crop:** the crop button under the pointer, the block's menu, or "Recortar" in the large view: the image whole with
    a box (drag it, or its corners; arrows nudge 1 %, with Shift 10 %), "Sin recorte", "Cancelar" (Esc) and "Hecho"
    (Enter). Each corner is a stop of Tab where the arrows resize the box from it, and a slider that says its name and
    the box's size to a screen reader (task 228). The original stays; "Quitar el recorte" takes it off, and Undo gives back the crop whole. A small image is
    enlarged there, and on the page its button and its name are beside it, so that a click on it shows it large (task
    220). On a phone the crop is in the large view and the block's menu.
  - **Block menu** (⋮⋮): "Ver en grande", "Recortar", "Quitar el recorte" and "Tamaño original" for an image;
    "Recortar «nombre»" of each and "Separar las imágenes" for a row. Its name shows only under the pointer, as before.
- **Peek** (2026-10-22): a note opened from another app, or a mail from the conversation or a Bandeja card (tasks 30
  and 74; a mail shows as the mail client view) (a double click on an event in Boni Calendar; its "Abrir en
  Boni", in the right-button menu and the detail, opens the note in Boni's main window instead). In Boni Calendar it is always the calendar's own window (I-48) with Boni's note page, from
  Boni's address (Settings → Escritorio) or, with none, from the calendar's own server. It asks once for the user and
  password (no address field: it is the page's own) and hides at once on a click in the calendar, and with it; it sits
  above the calendar's window only, never over other apps. A page that does not load is said («No se pudo abrir la nota»). Signed out of the calendar's server, or
  with another account in it, the peek asks for its user and password again (A-63). A single click waits 300 ms before the event's detail where a double click
  opens the peek, so a double click never flashes the detail. It shows in a small frameless
  window, centred where the pointer is: a thin head (its collection, "Abrir en Boni" to take it to the main window,
  ×) that moves the window, and the row as a page below. Esc, × or a click in Boni Calendar put it away (it stays,
  on top, while the owner works in another app); the next note never shows the last one for a moment. On the phone
  there is no peek: in Boni Calendar for Android an event's detail has «Abrir en Boni», which opens Boni's Android app
  on that record (a `boni://note?id=` link) as a page in Boni's tab, titled by its collection, across the screen with a
  smaller title; Back goes back to the calendar.
- **A page or a collection in a window of its own** (2026-12-24, task 170, I-47; `docs/sistema.md` §4.9), on the desktop
  only: «Abrir en una ventana», an icon button of the top bar (after «Bandeja», before «⋯») on a page and on a collection, and a row
  of its menu in the sidebar, before «Ver en el mapa». The window has a normal frame, the name of what it shows, and
  1000 × 760 px the first time, then the size of the last one closed; each opens 32 px off the one before. Inside, the same page with its top bar: the
  place on the left and, on the right, «Abrir en Boni» (`.btn.ghost.small`, as the peek's) where the main window has
  «Bandeja» and the icon. No sidebar and no button for it, no circle, no Bandeja; `Ctrl+E`, `Ctrl+,` and whatever opens the
  conversation bring the main window up with it. Esc on its collection does nothing, as in the main window. A
  page's chat whose answer failed stays in it, with «Reintentar»: Esc or the page's name in the bar go back, and «Abrir en
  Boni» says that something is saved nowhere else instead of closing.
- **Speed** (2026-10-22): formatters (dates, money) are made once, never per cell; the server counts and finds by
  SQL and lists a type in two queries. Measure with an invented vault of the owner's size (~4,000 notes) in the real app. An attachment is a small chip "Abrir archivo"
  with a clip (never a link): the desktop app opens it with the system's viewer, a browser downloads it; a kind no
  viewer opens is shown in its folder, with a toast saying so.
- **More of Notion** (2026-10-22): blocks numbered list (numbers follow on), toggle (its line folds the blocks
  nested under it; Enter at its end writes inside it), quote (a 3 px bar), callout (an emoji you can change, a
  `--surface-2` box), code (monospace, Enter is a new line, Ctrl+Enter leaves it; Tab puts the lines the selection touches two
  spaces in and Shift+Tab takes them out, `Esc` twice and Tab leaves the text as anywhere in it: task 220) and a link to a subpage ("/Página"
  makes the subpage and opens it; in a row's note, which is no page to be under, the page goes at the top of «Páginas» and
  its link stays in the note, and «Chat de la página» is not offered there: task 234). **Nesting** as Notion's Tab: Tab puts a line one level under the one above (26 px
  each, up to 4), Shift+Tab takes it out; an empty nested list item comes out with Enter before it ends the list; a
  block moves, is dragged and deleted with what is nested under it; blocks selected whole take with a closed toggle all it
  folds (copied, cut, moved, duplicated, deleted; typed over, what is typed goes after it). A done to-do turned into another kind comes back done (task 223).
  Markdown also "1. ", "> " (toggle), `" ` (quote) and "```" (code). **In a note's text** (Markdown; task 245) a toggle is
  a bullet with its triangle («- ▸ », open «- ▾ »), what it folds two spaces in under it, and a callout «> [!callout|💡] …»:
  any other program shows an item of a list and a quote, and copied to one they go without those marks. A paragraph's line
  that starts as another block does («- 3 grados», «# x») is written with a `\` before it and read back without, and so
  is a quote that starts as a callout of other programs does («[!note]»: task 251). **Ctrl+Z / Ctrl+Shift+Z** undo and redo the page's
  changes (typing in one block for a moment is one step, deleting there another, and a paste one of its own), wherever
  the focus is but in a field with its own undo (the title, a field, the chat's box), a table, a
  row's properties or a dialog; the browser's never reaches the title from outside it. The caret goes with them (task 220):
  undone, to where it was before the change; redone, after what was written, also with the whole page written over. An
  image or a file that comes back is chosen; a chart, or another block outside the text, leaves a caret in the text where
  it was and is selected when there is none. A line inside a closed toggle leaves the caret in the toggle, blocks selected
  elsewhere are let go of, and with the focus in a panel it stays there. After a block's menu changes the page the keys stay in it: the
  block moved or duplicated, the text next to the one deleted. **Saved or not** (task 209): a page past a limit of `PAGE_LIMITS` (5,000 characters in a text, 200 in a
  heading, 20,000 in a code block, 80 in a button, 120 in the name, 1,000 blocks) is never cut, is not sent and what was
  written stays, also after a reload or after closing Boni;
  under its name, in `--bad`, «Sin guardar: un texto pasa de 5000 caracteres» (or the heading's, the code's, the
  button's, the name's, the blocks'), and the block past it marked at its left edge with «5001 de 5000» at its
  corner; any change that brings it back within them saves it and both go. A save the server refuses leaves the text
  too, «Sin guardar» under the name, until the next change saves; a page in the trash keeps it with its notice («Página en la papelera»). The
  same page changed in another tab or device meanwhile is merged by its blocks (each side's changed blocks, added
  and removed; a block both changed stays as this one wrote it with the other's version right after it) and saved,
  with a toast «Página combinada con otros cambios»; Undo starts again from the merged page, and from a page opened
  again that changed elsewhere, so it never takes the other side's text out. What is typed while the page is still
  being read (the app opening on the device's copy, a reconnection), and what a closed tab of the browser left unsent,
  are merged the same way (an open tab sends its own). «Duplicar» of a page not saved makes no copy and says «Sin
  guardar». A save with no answer never holds up opening, making, duplicating or deleting another page.
  **A note's text** (a row's) changed in another window, device or by the assistant while it was being written here is
  joined the same way, by its blocks, with a toast «Texto combinado con otros cambios» (task 245): neither side's words
  go, a paragraph both changed is there twice, this window's first, and the caret stays where it was.
  **Ctrl+K** (and "Buscar" at the top of the sidebar; in the text, with words selected or the caret in a
  link, it is the link's address instead) opens Notion's search: a box over the window, arrows and Enter. With a window
  open over everything (Ajustes, «Publicar», the trash, a picture) it does nothing, nor does Ctrl+E: it would open behind (D-194). It finds
  the pages (at once, from the device: every word typed somewhere in the title, accents and case aside, with their
  path) and the **records of every collection** and pages of any depth (task 169: from the server's index,
  `GET /api/data/search`, 150 ms after typing pauses; those with every word in the title first, then those with them
  only in their text, each with its collection's name; titles of mail and anything written by others as plain text).
  Their text is all they say (D-93): the phones, addresses and webs of a record, its options by their names, its numbers
  and amounts (as a table writes them or plain), and every word of a page's blocks, also one with a format in a part of it.
  It finds the **collections** and **Boni's own screens** too (task 221), and Enter opens them; also each section of
  Ajustes by its name, with «Ajustes» beside («Privacidad», «Avisos»), and «Exportar todo» where it is (task 384). The best first: the whole
  title, the start of it or of a word, the rest; pages and collections before a record whose title is a code. Last,
  ten at most, the **conversations** (task 333): those with it in the title alone, then those where it was said,
  «Conversación · Boni: …» beside the title, opened at the message. Two
  records with one title say what tells them apart («Agenda · 12 nov»; else the first words of their text, or when they
  changed). A title of signs only is found written whole; a search takes 200 characters and says when a paste is cut.
  The field is a combobox: the arrows move the marked result (`aria-activedescendant`), which is no stop of Tab. The name keeps its width and the path is what is
  cut. On the phone it is the whole screen: rows of 56 px, the path under the name, a cross; a notice has room of its own
  under the list.
  While they are being asked for, the place they will appear shows the wait (`.find-loading`, after 250 ms; «Nada»
  only once the answer is in); the last answer stays until the next one, so the list does not jump. Until task 169
  Ctrl+K only filtered the pages on the device by the whole query as one piece of their title. While typing, the **actions** that match come first («Nueva página», «Abrir la Bandeja», «Recordar algo (Memoria)», «Nueva automatización (Automatizaciones)», «Ajustes del correo», «Activar o quitar extensiones»: `FIND_ACTIONS`, each with its `find.action.*` words and its action's icon, read from the definitions, `GET /api/agent/actions`, task 95); every control that runs an action says which with `data-boni-action` (a menu row's `boniAction`), the name Boni over the screen will point at (docs/sistema.md §4.7; F10's `actions.test.ts` holds it). After a turn that changed something, and after Undo, the sidebar's pages and the Bandeja are read again (a page Boni made shows at once; one undone closes to the start). **Papelera** at the bottom of the sidebar lists deleted pages
  with "Restaurar"; the block of a subpage in the trash says so and has it too (task 223). Deleting a page moves its
  subpages one level up; «Deshacer» and "Restaurar" put it back with them under it, in their order, except one moved
  since, which stays where it was put. "Duplicar" is in a page's "…" (sidebar and top bar): the
  copy has its subpages, goes right below the original and takes the first number free («Curso (2)»), with «Deshacer».
  «Mover a…», there too, lists the pages as «Buscar» does, with «Al primer nivel», and leaves out those so deep that the
  sidebar would not draw it there (seven levels); a page moved, also by dragging, says
  so with «Deshacer». Deleting the open page opens the one above it, or the next; deleting the open collection, the
  one above it or «Todas las páginas» (task 221). A record's path starts at its collection; only one opened from inside a
  page has that page before it. A new page shows at once (made on the
  server behind it, keeping what was typed). Without a connection it stays, as an edit does: the same notice once
  («save.offline»), in the sidebar and kept on the device with what is typed in it, and made on the server when it is
  back (task 109, D-70); only a server that refuses it takes it away, with «page.error». **AI** is a placeholder for now: "/Pedir a Boni" says it is coming.
- This computer's **desktop widgets** are listed in Settings → Escritorio (eye = shown here, X removes, "Añadir widget":
  «Hoy», «Vista guardada» with a list of its own, and the charts).
  Settings has «Privacidad» (what the AI sees) after the account (one row per collection with its count and a three-way segmented
  control: "La ve", "Solo sabe que existe", "No la ve"; each option's tooltip says what it means) and "Tus datos": one button that downloads everything as a .zip
  (where the host can save a file; a toast says how it went). In the desktop app, "Tus datos" is the **daily copy on
  this computer** (decided 2026-10-23): the switch "Copia diaria en este equipo" with what it does and how many are kept,
  then "Última copia" (date · size, "Haciendo la copia…", or why the last try failed, in `--bad`) with "Hacer copia
  ahora", then the folder in a closed disclosure whose summary is the path. Under it, with the same three parts, «Copias
  del servidor en este equipo» (task 359, D-115), on from the start: its line says «hoy, 18:40 · la última es del 30 dic
  2026 · 11,2 GB», «Trayendo 3,2 GB de 11 GB» or why not, in `--bad` only when it does not pass by itself, with «Traer
  ahora». Above the daily one, in the desktop app and on Android,
  «Disponible sin conexión» (task 284): the switch with «Actualizado hoy, 18:40 · 13 MB», «Guardando · 3 de 20 colecciones»
  or why it could not («Sin espacio en este equipo · actualizado el 24 dic», with «Reintentar»), and a closed disclosure
  with each collection, its tick and what it takes; what does not fit says «No cabe».
- **Charts look as Notion's** (studied in the owner's Notion, 2026-10-21): on a page a chart has no card around it (its
  title, period and total over it), a dotted grid, the value over each column or point ("Data labels") only where it
  fits (never over another, a neighbour's column or a line: the newest first, then the average's name, then from the
  highest; `core/chartLabels.ts`, task 223), what is negative drawn from the zero line down (to the left in horizontal
  bars, with its value at the line's right; stacked under it in a stack, whose value is all it adds up to; task 245), a band behind
  the column under the pointer (no dimming of the rest), a 1.75 px line with a soft gradient under it, a thin donut
  ring with the total big in its centre (what is negative has no slice, unless nothing is over zero: then each has its own,
  by its size; task 277). Horizontal bars with nothing over zero go by their size too, the largest first (task 285). Its **style** (`ChartStyle`, `@boni/views`, kept in the chart's definition
  only when it differs from the defaults): height S/M/L/XL (240/340/440/560 px), grid lines (horizontal, vertical,
  both, none), axis names, data labels, colour (one from the palette, painted by its name's token, `--tone-amber`: the
  light theme has darker tones, 3 to 1 at least, and the picker shows them; or "Colorido", one per bar), running total
  ("Acumulado"), zero values left out, and the average as the reference line. The **settings** (the side panel) are
  laid out as Notion's view settings: name, «Colección» (D-178, below), the chart type as five icons (bar, horizontal bar, line, donut, number;
  the rest under a chevron), then sections of rows with the name on the left and the value (a menu) or a switch on
  the right: Eje X (what to show, by, sort, the N largest, omit zero values, detail on click), Eje Y (what to show,
  series, cumulative, compare, reference line), Periodo, Filtros, Estilo (colour swatches; "Más opciones de estilo":
  height, grid, axis names, data labels). Every change shows at once on the chart. What is wrong is said beside its
  field («Falta el título», «Entre 1 y 60», «Faltan las fechas») and «Guardar» waits until it is right.
  **Of any collection** (D-178, task 417; `core/anyChart.ts`): a new one has no collection chosen, as a page's blocks (D-138):
  its card and the field say «Elige una colección», and what depends on it (axes, period, filters) is not there until then.
  The list has every collection, and first «Gastos e ingresos (Movimientos)» while there is one of the money. Its columns are
  then the rows' choices: «Cuántas filas», «Suma de Páginas», «Media de Páginas»; «Fecha que cuenta» only with more than one
  day; no «Periodo» nor «Comparar» with none. Another collection starts its settings again but for the name, the kind and
  the style. A column that went reads «Ya no está», and its card says what is missing, never its last numbers. A point opens
  «Lo que cuenta» at once, with no «ver su detalle» to switch on. A change is green or red only in the money's: of anything
  else it has the text's colour. In a page's «/», «Gráfica para Inicio y widgets…» makes one, apart from the block «Gráfica».
  **By the keyboard** (task 219): a chart takes the focus with Tab, the arrows, Home and End go through its values as
  the pointer does, each heard with its name and its amount, and Enter opens its detail. In a detail, a point opens
  «Lo que cuenta» with its movements; on the phone the one «Volver», in the header, goes back a step at a time (task 223).
- **«Hoy» on the computer** (task 236): Boni opens on the page it was left on, and «Hoy», under Buscar, is the day as
  Inicio says it on the phone (`TodayView.tsx`, the same list and the same rows): the date over the title, all day
  first, then by the hour, done last, a task with its box; a row opens its record, and Esc or its crumb comes back.
  Empty says «Nada para hoy.», only once it was read: a list that could not be
  read says so, with «Reintentar». What changes elsewhere while it is on the screen shows by itself in seconds.
  Ticked without a connection it stays ticked and says «Hecha, y se guardará al volver la red», with «Deshacer», here
  and among those left undone (task 325). Of a task kept in one record that repeats only that day is ticked: that needs
  the connection in the app, and it says so.
- **A task is in «Hoy» though it is in no calendar** (task 415, D-167): one of today, and one left undone, of any collection
  with a day and a done box (its «Calendario» and its «Tareas»), whatever its name, in every place that shows «Hoy» and in
  the notice of each day. It is drawn, ticked and put on today as the others, and nothing says that it is in no calendar:
  Boni Calendar still shows only the collections added to it. An event of a collection that is no calendar is not there.
- **The events of his external calendars** (task 386, D-140) are in «Hoy», in Inicio's and in both widgets, each in its
  hour: no box, and where a record says its collection, its calendar's name with a 12 px «opens elsewhere» sign. It is
  read only: pressed, it opens in Boni Calendar on that event (its page in a browser, its app on the computer and the
  phone), and a toast says when that app is not there or did not open. One linked to a record (D-36) is there once, as
  the record. A calendar whose events have not come is said under the list, by its name, and they show by themselves
  when they do; Android's widget says it in its last line. Inicio opened with nothing of the day to show says why, as
  «Hoy» does, with «Reintentar». «Buscar» has them after his own records, with a calendar's sign and «30 dic · 20:00 · Conciertos» at the
  right, one line for a series (its next time, or its last); without a connection it says those calendars are not on
  this device.
- **«Sin hacer de días anteriores»** (task 323, `LeftUndone.tsx`): under «Hoy», here and on the phone's Inicio, the tasks
  whose day passed with their box unticked, the latest first; never an event, nor a task with no day.
  Each says its day where the hour is, and its hour by its collection; its box ticks it and «Pasar a hoy» puts it on
  today at its hour, one press each, with «Deshacer», and the focus goes on to the next one. Pressed, its line dims and it leaves once the
  server has it: refused it stays and says why, as «Pasar a hoy» does when it is not reached, and one that changed elsewhere is read again. A task that
  repeats is there once, for its last time only: that one ticked, moved or deleted, no older one takes its place, and the
  rest of the series is not touched. One at the time of an outside event has no «Pasar a hoy». Five are shown and the
  rest wait behind «Ver 7 más» (the server gives 30 and how many there are); with none, nothing is said.
- **«Recibir los avisos sin otra aplicación»** (task 358, `PhoneNotices.tsx`, D-114): only on the phone, first in Ajustes ›
  **Avisos**, and only when the server gives what it needs, which the phone asks as «Avisos» opens and as Boni is seen
  again: never only as the app starts. A switch with what it costs in its help (a fixed, silent
  notification) and under it, apart from it and heavier, how it is, with a dot before the words: «Conectado» in `--good`;
  «Conectando…» with a grey dot; «Sin conexión desde: Hoy, 20:30», or that the notices server does not take the key, in
  `--bad`. As one more grey line of the help it was not seen. Off, with no dot, who brings them now, or that nobody does.
  Under it, in `--muted`, «Último aviso recibido: Hoy, 08:00», seen or not. Connected is not seen: while Android hides
  Boni's notices a row says so in `--bad`, or plain when it only leaves them without sound (he may want it so), with
  «Permitir», which opens Android's page for it. While Android's battery
  saving can stop it, a row under it says so with «Permitir», which opens the system's own question; allowed, the row goes.
  Outside the app: a fixed notification of the lowest kind Android allows (channel «Conexión de los avisos», no sound, at
  the end of the list) that says only whether it is connected, and a channel «Avisos del servidor» for what the server's machine
  says (what it marks as minor, silent, in «Novedades del servidor»), with its own title and text as plain text.
- **«Dispositivos»** (task 383, `Devices.tsx`, D-137): in Ajustes › **Cuenta**, under the account, who has a session on it:
  this one first («Boni · Este dispositivo», with no button) and then by last use, each with its name and, in `--muted`,
  which app it is and since when it is not used: «Boni y Boni Calendar · 2 sesiones · Último uso: Hoy, 13:20» (task 395; a
  phone gives both apps its one name, so it is one row; a computer is a row for each). A session of before says no app
  until that app opens again. An assistant's key says «Asistente» first. «Cerrar sesión» of a row is pressed twice
  («¿Cerrarla? Pulsa otra vez»), as there is no Undo; the row goes, a toast says whose it was, and the focus goes to the
  list's title. Refused or with no connection the row stays and the toast says why. A server of before, or a shared
  device, has no list. The row keeps the room of the button's question from the start: one that changes height as its
  button asks moves the next row, and the press on it is lost.
- **«Avisarme de lo que quedó sin hacer»** (task 331, `NoticesSettings.tsx`, A-17): in Ajustes › **Avisos**, a switch, off
  until it is turned on, and under it, once on, «Hora» (every half hour; 09:00 at first) with «Siguiente: Hoy, 20:30» in
  `--muted`, and whose hour it is when the server is in another zone («Es la hora de Asia/Tokyo»). It is the account's, the same on
  every device. At that hour one notice says how many and the first three names, in the order of the list above: «Quedaron
  7 tareas sin hacer: «Regar las plantas», «Llamar al taller», «Pagar el seguro» y 4 más.» Pressed, it opens «Hoy», which
  asks for the list again. One a day in all, on the phone used last or, if it cannot be reached, on the computer; a day
  with nothing left says nothing. Refused or with no connection, the switch and the hour go back to what the server has,
  and a toast says why.
- **«Que Boni me llame para preguntarme»** (task 373, D-127; `CallSettings.tsx`): under the one above, a switch, off until
  it is turned on, and only from the phone that rings: elsewhere it is disabled and says where it is done, and once on it
  says «Llama a pixel» and can be changed or turned off. On that phone, first what it still needs, one thing at a time with
  the button that gives it (the microphone, the notices, the download of the voices with its «%», the screen over the lock),
  then «Probar una llamada», which rings in a few seconds. Then the hours, how many a day and the time
  between two. A server or an app from before shows none of it.
- **«Llamadas de prueba»** (task 430, D-186; `CallTrialList.tsx`), last of Avisos, on the phone that made them and only while there is
  any: a line says that they delete themselves after 7 days and where the sound is. Each: when it was, with the bin at its right, pressed twice; what heard him and the voice that spoke («TinyASR · Voz 3»); how long it lasted and its
  average wait; «Entendió: «…»», or «No entendió nada.»; and under that, in one row that wraps, «Bien · Regular · Mal» (a segmented
  control; the one pressed again is taken back), ▶ that turns into ■ while it is heard (one at a time), «Enviar», which gives way to
  «Enviada». «Borrar todas» at the end, also twice. After deleting, the focus goes to the list's name.
  The call's own screen asks «¿Cómo ha ido?» as a try ends, with the same three, and waits 30 seconds for it.
- **«Voz»** (task 431, D-187; `VoiceSettings.tsx`), a section of its own in Ajustes after Modelos, in the desktop and Android apps
  that can choose. Two lists with a radio in each row, whose whole label is pressed. «Para entenderte»: each recogniser's name and,
  muted under it, what it is best at and its size («El que mejor entiende · 488 MB»). One that is not here cannot be chosen: at its right «Descargar»,
  which while it comes is «Parar» with its percent beside (the same button, so the focus stays), and once here it is the one in use. Why one did
  not come is said under its name, in `--bad`. One that is here and not in use has the bin, pressed twice; after it, the focus goes to the
  list's name. «Para hablarte»: «Voz 1» to «Voz 10», each with ▶, which says a sentence in that voice without choosing it
  and turns into ■ meanwhile (one at a time); before they are here, one row with their size and «Descargar».
- **«Situaciones»** (task 373, D-127; `SituationSettings.tsx`, docs/llamadas.md §12; shown only where the server has them
  turned on, `SITUATIONS`): a section of its own in Ajustes, after
  Avisos. A line says what they are for; then each one with its name, what begins it («Al conectarse este móvil a: …», or
  «Lo nota «pixel»» from elsewhere, or «La empiezas y la acabas tú») and how it stands with who says so («Ahora sí. Desde:
  Hoy, 14:03. Lo dice el Bluetooth», «Ahora sí. La empezaste: … Acaba: …», «Ahora no…», «No se sabe si está pasando»). What
  stops its sign takes the place of that last line, in `--bad`, with the button that mends it, but for one begun by hand, which keeps both.
  Its first button is the one that corrects it, always one alone: «Empezar», «Acabar» (begun by hand) or «No es así» (by its sign;
  the line then says when it would begin again). «Empezar» opens under the row «Hasta cuándo» (until he ends it, an hour, or
  a set time) and closes with Esc. «Cambiar» opens the form in the
  row's place, Esc leaves it, and the focus goes back to what opened it. «Con ella empieza: …» names its automations, and
  «Eliminar», pressed twice, says there while it asks what will not start any more.
  «Nueva situación» everywhere. The form: the
  name, then each of its signs in a box of its own (what kind it is, an × that takes it away from any device, and its
  fields), and a list, «Qué dice que empieza y que acaba», that adds one; with none he begins it and ends it, and the form
  says so. Taking one away leaves the focus on that list. With two or more, «Cuándo cuenta»: one is enough, or all at once.
  The phone's two are offered only on the phone; a computer says where they are added. Of Bluetooth: before Android's question, one line says what it is for and that the choice stays on the
  phone; after it, the devices paired for calls or music as boxes, each a whole line of 44 px. Of a place: his places in a
  list and «Poner nombre a donde estoy ahora», whose name is kept with Enter without sending the form. Of the calendar: its
  calendars as boxes, a text of the title, what counts, and a line that such a one never makes the phone ring. Of hours: the
  seven days as buttons and two hours, which say when the end is of the next day. «Crear» waits for a name and whole signs. In the row, a sign that is alone
  is not said to be on or off, since the line below says it; with several, each says «ahora sí», «ahora no» or «no se sabe».
  A situation begun more than six times in an hour says that it starts nothing for a while.
  In an automation, the trigger's «Situación» is a list with «Ver en Ajustes» beside it; with none, «Crear en Ajustes»; and
  «Solo si también está en curso», the same list with «Siempre» first.
- **«Interrumpirme ahora» and «Lo que no sonó»** (task 424, D-171; `Intention.tsx`): at the top of Ajustes › Avisos, only
  where the server has situations turned on and on a device of his alone. First his word for now: two buttons, «No me
  interrumpas» and «Ahora sí», each opening under the row «hasta cuándo» (an hour, or a set time; `UntilForm.tsx`, the same
  form as «Empezar»), which Esc closes; said, the line tells what it does and until when, and one button, «Quitarlo»,
  takes the place of both. Then the list, the last first, ten at once and «Ver los N»: what it said, as plain text (a call,
  «Llamada: Clases»), and in `--muted` when, why and how it was left, in whole sentences: «Hoy, 11:20. Estaba en curso
  «Estudiando». Llegó sin sonido.» One of a run has «Ver», which opens it. Empty, it says «Nada en los últimos siete días».
- **«Mientras dura»** (task 424, D-171): under each situation, two lists, «Llamadas» and «Avisos», both «Como siempre» until
  he chooses; with any chosen, «Ver lo que no sonó» goes to the list above. In a «Preguntar» with «Llamada», «Añadir opción»
  has «Llamar también durante»: his situations as boxes, and a line that says what it passes over and what it never does.
- **A notice with no sound** (D-171): on Android, a channel of its own, «Avisos sin sonido», of low importance: in the
  phone's list, never over the screen. On the desktop, a notification without sound and of low urgency.
- **What he is doing, in «Hoy»** (task 426, D-180; `GoingOn.tsx`): under the date, and on the phone's Inicio over «Seguir
  con», a line for each situation that goes on: «Ahora: En el coche», «Desde: Hoy, 14:03» in `--muted`, and at the right the
  one button that corrects it, «No es así», or «Acabar» for one he began. Nothing at all with none, not even its room. As
  its line goes, the focus stays in the screen.
- **What Boni proposes of a situation** (D-180; `HabitCard.tsx`): a card of the Bandeja like the other suggestions, with the
  lightbulb and «Sugerencia»; its title says what he did and asks («Has aplazado las cuatro últimas llamadas durante «En el
  coche». ¿Espero a que acabe para llamarte?»), a line where to change it, and [Sí] (primary) [No]; of its signs, [Revisar]
  (primary) opens Ajustes › Situaciones. In that section a line under each one says how he took its last calls.
- **«El chat sabe qué estás haciendo»** (D-180; `Intention.tsx`): one switch in Ajustes › Privacidad, off until he turns it on,
  with a line of what the model gets and what it never does.
- **«Sitios»** (D-179; `SituationPlaces.tsx`): folded under the situations, his places by name with «Cambiar el nombre»
  (a box in the row's place; Enter keeps it, Esc leaves it, and the focus goes back to the button) and «Olvidar», pressed twice, which says that there is no undo
  and whether a situation uses it. No coordinates and no map are shown. On deleting a stretch of «Dónde has estado», the
  places where he was then are boxes, none ticked, under how many points there are (`Recorded.tsx`).
- **Boni Calendar from a browser** (task 236): beside «Hoy»'s title, and at the end of the phone's Inicio, «Boni
  Calendar» opens `/calendar/` of the same server. Only there: the desktop and Android have an app of its own.
- **Chart controls** (Boni; like a Notion view's): when the pointer is over a chart card, a small bar of controls appears
  in its header before the total: period (a menu of usual periods), filters (a box, saved when it closes; one with no value
  yet is left out), order and "only the N largest", kind, colour (the calendar palette) and "…" (edit, duplicate, on the desktop, delete).
  A 28 px bar on one line, Lucide icons, `--surface` with a `--line-strong` border, 8 px radius; the period's label is cut
  before anything else. A card narrower than 480 px (half a page) shows only the period and "…" (whose "Edit…" has
  the rest), so the bar never covers the card's title. Each change applies at once with Undo in the toast; deleting
  is done at once and leaves no empty box on the page; its «Deshacer», or Ctrl+Z, brings the chart back where it was,
  the desktop widgets that showed it too (task 219).
- **Boni over the screen** (F9, task 85; `BoniWindow.tsx`; docs/sistema.md §4.7, docs/conversacion.md C4): a 44 px
  `--accent` circle at the bottom right of every desktop screen but the conversation's own (its tooltip «Boni ·
  Ctrl+E»), and `Ctrl+E` in Boni's windows, typing or not, open the conversation over what is open: a 400 × 600 px
  window with a 12 px radius and the shadow of a popover, growing out of the circle in 200 ms (none with reduced
  motion), the same conversation as always in its compact form, with what the owner types going to its box. Its head says
  «Boni» with three icons: «Llevar a la derecha» (it becomes a side panel in the Bandeja's place, and the button turns
  into «Que flote sobre la pantalla»; docked, it gives way to any other panel on the right, floating beside it until
  that closes, what was being written kept), «Ampliar» (the Conversación screen) and «Cerrar · Esc». A menu opened beside
  it opens over it (D-194). `Esc` with the
  focus in it closes it before anything under it goes back; with the focus elsewhere `Esc` is that place's. Closed, the focus and the caret go back to
  where they were, or to the circle when that is gone (task 222). `Ctrl+E`
  does nothing under Ajustes, the search or the trash. Where the page is under 900 px wide the circle is 40 px, 8 px from
  the edge, and the page leaves it that room at its right (`.app.snug`, task 225). With a panel on the right (the Bandeja, a record), the circle
  and the window stay beside it, never over its cards, and the window is narrower (280 px at the least, while they fit) so
  that some of the page is seen on its left. Each message goes with what is on the
  screen, by reference (what is open, the Bandeja's cards in its order when it is seen, the rows chosen, what was
  pointed at), with the filter of the moment and what is looked for in the table; on the phone the conversation is the Boni tab, and the circle is on the home screen (below).
  **When the conversation fills the screen** (the phone's Boni, «Ampliar», «Conversación»; task 351, D-113) it goes with what was
  there before: a line over the box says it, «Sobre «Libros»», 12.5 px in `--muted` with no background, as it is not one of the
  chips he put there, and its «×» (18 px, 36 px on the phone; «Escribir sin esto») takes it off for what he writes next. None from
  Inicio, «Hoy» or a list of places, and none in the window, where what it is about is in sight. What is
  being written to a conversation (its text and its chips) is its
  draft: it stays when the window closes, widens or docks. When Boni opens something («ábreme Libros», I-30) the main area is outlined in `--accent` (2 px,
  10 px radius) for 1.4 s, fading, never in the way of a click; the conversation says «Abierto: Libros» in `--muted`;
  from the Conversación screen it goes on in the window, over what it opened.
  - **On the phone** (task 115; `Bubble.kt`, `ChatWidget.kt`; I-39). Boni's circle over the other apps is Android's
    own bubble (decided 2026-11-13: option A, the bubble): touch and hold Boni's icon, choose the bubble, and Boni floats as
    a circle that moves over any app and opens Boni in a small window. Boni asks for no permission to draw over other
    apps and keeps no notification of its own. Opened as a bubble, Boni opens on the conversation, the last one:
    when it starts in the bubble and when an open Boni is floated, once (what is opened inside the bubble after that
    stays). The window is the phone's layout as it is, tabs at its foot: on the owner's phone (2026-11-13) the bubble is
    997 × 1794 px of 1080 × 2424, inset on every side, and Boni reads well in it with nothing changed. The Boni tab
    keeps its own top bar (its conversations, «Boni», a new one) when the app comes back or floats and reads
    everything again: it never gets a page's Back and «…» over the conversation. From Android 17's bubbles (any app
    can float from its icon; an app meets them by working well in multi-window).
    Boni's own circle always on top (with that permission and a fixed notification) is not built: a possible next
    step if the bubble falls short.
    The widget is «Conversación» in the launcher's list: one cell, a 56 dp circle in the dark theme's `--accent`
    with the conversation's icon in white (Lucide's `message-circle`, as the desktop's), and nothing else: no text,
    no frame, nothing of the owner's, so it never refreshes. A tap opens Boni on the Boni tab, the last conversation, over whatever was open: the settings, a chart
    on its own, a record from another app and the conversations' drawer close; a record's text is sent first, and a
    panel with something typed in it asks before it goes (the page's `chat` target). From Android's widget guidelines
    (a control widget puts an app's frequent action on the home screen, one tap away) and Material 3's FAB (the
    screen's main action in one shape, here the circle the owner knows from the desktop).
  - **Moved by its bar** (sixth part; `core/boniWindow.ts`; I-35). Floating, the window is dragged by its head, never
    by its buttons: the pointer over the head is `grab`, `grabbing` while it moves, and dragging selects no text. It
    follows the pointer exactly and stays where it is let go, measured from the bottom right (the circle's corner):
    on every screen, closed and opened, docked and floated back. It never leaves the app's window: 8 px from each
    edge however far it is dragged, and when the app gets smaller it comes in with it and goes back to its place
    when it grows again; with a panel on the right it still keeps beside it. Docked, the head does not drag. The
    edges are macOS's own rule for windows, which never lets a window's title bar be dragged out of reach, applied
    inside the app; the corner is the circle's, so the window grows from where it was opened (§3.2 of
    `conversacion.md`); beside a panel, by the rule above for the circle and the window (never over its cards).
    Apple HIG, «Windows»: people move a window by dragging its title bar, and a window keeps its size and place
    when it is reopened; Microsoft, Windows app design, «Title bar»: the bar is the drag region, and the buttons in
    it are excluded from it; NN/g, «Drag–and–Drop: How to Design for Ease of Use»: a cursor that changes on hover
    and while dragging says what can be moved. Boni departs from a desktop window in one way: it cannot be resized
    (the size is the compact conversation's; «Ampliar» is for more room).
  - **After a restart** it opens as it was left: open or closed, floating in its place or docked, with the last
    conversation and each one's draft, kept on the device (`boni-window.json`), never in the account. A conversation
    that cannot be read back (deleted meanwhile, the server out of reach) starts a new one, silently, with what was
    being written to it. Apple HIG, «Windows»: restore windows to their previous state when an
    app relaunches. The caret goes after the draft, so typing goes on where it stopped; the same in every field
    that opens with text in it (a sent message being corrected, a conversation being renamed; `core/caret.ts`,
    task 97: Chromium puts it at the start).
  - **Dropping files on it** (task 85, seventh part; `Chat.tsx`, `core/uploads.ts`, `store/uploads.ts` `dropFiles`;
    docs/sistema.md §4.7; A-24, I-36): files dragged over the conversation outline it with a 2 px dashed `--accent`
    border, 6 px in, and one word in the middle, «Soltar» (it takes no clicks). Each file dropped goes up at once,
    not when the message is sent, as a chip where its chip will be (I-15): its name, «N %» in `--muted` tabular
    numerals and a 2 px `--accent` line along the chip's bottom edge that grows as it goes (no animation with less
    motion). Meanwhile the send button says «Subiendo» and is disabled, and `Enter` sends nothing: the message waits
    for its files. Once the server has it, the chip is like a pointed row's, with the word of what Boni will not
    read: «Demasiado grande» or «Sin leer», in `--muted`. A file over 1 GB never goes: its chip says «Demasiado
    grande» on a 12 % `--bad` tint, as «Falló» does, and its «×» takes it off. A file dropped and never sent stays in
    Archivos (`conversación/<año-mes>`). No sentence explains any of it: the chip, its percent and its word do.
    Material Design 3, «Progress indicators»: a determinate linear indicator for a known amount, shown where the
    thing will appear; NN/g, «Drag–and–Drop: How to Design for Ease of Use»: the drop zone is highlighted while
    something is dragged over it; Apple HIG, «Drag and drop»: show where the item will go and accept it where it is
    dropped.
  - **«Adjuntar» on its bar** (task 114; `Chat.tsx` `Composer`, `store/uploads.ts` `attachFiles`; docs/sistema.md §4.7,
    octava parte; A-24, I-36): a paperclip icon button, the first thing of the row under the text (before the model,
    as §3.6 of `conversacion.md` orders it), 28 px (48 px on the phone), its tooltip and name «Adjuntar». It opens
    the system's own chooser, several files at once: on the desktop and in a browser the file dialog, on the phone
    Android's picker (photos, Downloads, Drive), which needs no permission. What is chosen goes exactly as a dropped
    file does (its chip with «N %», «Subiendo», then its word), and the writing box keeps the focus, so on the phone
    the keyboard comes back where it was. A cancelled chooser leaves the bar as it was. Material Design 3, «Icon
    buttons»: a supplementary action of a bar as a standard icon button with its tooltip; Android developers,
    «Access documents and other files from shared storage»: the system picker chooses a file without the app asking
    to read the phone's storage; Apple HIG, «File management»: let people choose files with the system's own browser.
  - **The microphone on its bar** (task 81, D-124; `Dictation.tsx`, `voice.ts`; docs/conversacion.md §3.7): an icon button
    beside «Enviar», 28 px (48 px on the phone), «Dictar». Pressed, it is lit as the pointer's button is, its icon is a
    square and its name «Terminar de dictar», a ring of up to 6 px grows with the voice it hears, and the time it has
    been goes on its left («0:07», `--muted`, tabular figures). What he says is written in the box at each rest; closed, «Escribiendo…»
    stands in its place until the last words are there. Meanwhile «Enviar» is disabled, and `Enter` and `Escape` end the dictation.
    What stops it is one line over the box, as «Sobre «…»» is: «Dictado · 488 MB» with «Descargar», then its percent and
    «Preparando…»; or what is missing in two or three words («Micrófono sin permiso», with «Permisos» on the phone;
    «Sin conexión», «Sin espacio», «Faltan palabras», with «Reintentar»), and a «×». Only the installed apps have it. Material
    Design 3, «Icon buttons»: a toggle shows its selected state; Apple HIG, «Privacy»: make it plain when the
    microphone is on, and ask for it when it is first used; NN/g, «Visibility of system status».
  - **Talking with Boni** (task 81, D-124; `Dictation.tsx`, `talk.ts`; docs/conversacion.md §3.7): with nothing written, the
    round button of «Enviar» is «Hablar», its icon the bars of a sound, in the same place and size; with a letter in the box
    it is «Enviar» again. While they talk, the microphone's button is lit and named «Dejar de hablar», and one line over
    the box says whose turn it is: «Te escucho», «Pensando…», «Hablando» with «Callar», and «· Sin voz» when Boni's
    voice failed. What he says is seen in the box before it goes; `Enter` or «Enviar» send it at once and `Escape` ends;
    what is typed or corrected by hand waits for them. What
    is missing is offered in one download, «Hablar · 617 MB». Only the installed apps have it. Apple HIG,
    «Playing audio» and NN/g, «Visibility of system status»: who speaks is always seen, and one touch makes it quiet.
  - **«Oye Boni»** (task 81, D-124; `Wake.tsx`; docs/conversacion.md §3.7): a group of its own in Ajustes → Privacidad, only on
    a phone that can. Closed, it says «Apagado», «Escuchando», «En pausa» or «Falta un paso»; inside, the switch, what the phone still
    needs with the button that goes there, and the last times it was heard, so that one that wakes by itself is noticed.
- **What Boni acts on, lit** (F9, task 85, fifth part; `App.tsx` `ScreenLight`, `store/screen.ts` `screenActs`;
  docs/sistema.md §4.7; I-34): what `screen.highlight` or `screen.scroll` names (rows, blocks, an automation's steps, paragraphs), and the
  step that stopped a run opened over the map, get a 2 px `--accent` outline, 2 px away, held for half the time and
  faded to nothing in 2.4 s (`[data-boni-lit]`, `ease-out`); the first is brought into view (`nearest`, or the centre
  for a scroll). It is an outline, never a layer: everything under it keeps its clicks. With «menos movimiento» it is
  shown still and goes at once at the end, with no fade or smooth scroll. The conversation says it («Resaltado:
  Pedro Páramo», «Filtrado: …») with «Ver» to light it again; the turn's steps say it while it acts
  («Abriendo Agenda», «Filtrando Movimientos», «Resaltando en tu pantalla»).
  - **What a turn wrote lights by itself** (task 104, I-46), with the same outline and at the same time as what the plan
    lights: rows, a page's blocks, a new collection, wherever they are already drawn, the sidebar too. Nothing opens
    for it. The page moves (`nearest`) only when 0.6 s later none of it is in view, and never while he writes in it.
    What the plan lights waits for him to stop writing too, for the 3 s it is looked for (task 258).
    Said once per change: a confirmation or an answer lights only what came after.
  - **A control lit** (task 167, A-57): «¿qué puedo hacer aquí?» and «pulsa Nuevo» outline the buttons themselves, the
    same way; the conversation names them by the words they carry. The same button on several cards lights on
    all of them, and the page stays when one is already in view.
  - **A record is named, never numbered** (task 437, D-193; `CallRows`): a confirmation card says a record by its title and,
    muted, its collection and its own day («Llevar el coche · Tareas · jue 22 oct»), which tell two of one title apart. Its id is
    shown only when its title came from outside (a mail's words, which the card does not say as his). Where a value came from is said once («Lo escribió el modelo»). A table's columns carry the names of the
    properties («Fecha límite»), or the ones its answer gives, never their keys.
  - **What was not looked in** (task 437, D-193): when its searches found nothing and a collection is closed to the models, the
    notice under the answer names it: «No he mirado en lo que tienes cerrado a los modelos: «Diario».».
  - **What code saw and the answer may not say** (task 439, D-195): a notice under the answer, by title. «Ya estaba apuntado, sin
    hacer: «Leche». Ahora está dos veces.», «Sin mover, por ser una cita: «Dentista». Si también quieres moverla, dímelo.» A card
    asked again closes the earlier one («Te lo he vuelto a preguntar más abajo.»): one question, one card.
  - **«Elegir»** (task 439, D-195; `Chat.tsx` `TurnUndo`): beside «Deshacer lo que hizo», in its same quiet type, when the turn did
    something to more than one record. It opens, under the two, a framed list in the Registro's words («Creó «Leche» en
    Tareas»), a box each and none marked; its one button counts what is marked («Deshacer 2») and is off with none. What
    changed since can't be undone: how many there are is said in muted type («1 más ha cambiado después y se queda como está»). Esc, the
    phone's Back or «Elegir» again closes it, and Esc gives the focus back.
  - **«¿Aceptar?», told in words** (task 256; `ChatValues.tsx` `CallRows`): the card names what his «Sí» accepts: «Propuesta»,
    then a run's in the words of its card in the Bandeja («Ordenar tareas: modificar 4 filas en Tareas») and, muted,
    its first three rows by their titles («y 2 más»), and the word its card has now («· Pasado», task 258). One that can no longer be accepted says so in the
    turn, in `--bad`, never only in the Bandeja: «Esa propuesta había caducado: los datos cambiaron después. No se ha
    hecho nada.» The Bandeja and what is open are read again with his answer, whatever came of it.
  - **Brief, and only for what changed.** Nielsen Norman Group, «Animation for Attention and Comprehension»: motion
    draws the eye to what changed, so it must be brief and rare, or it becomes noise; Apple HIG, «Motion»: make motion
    optional and honour Reduce Motion. A light that goes on its own, never one to dismiss.
  - **Boni's filter** shows as a bar over the table (`.boni-filter`, `role="status"`): «Filtrado por Boni:» and its
    rules in the view's own words, its caption in `--muted`, «Guardar en la vista» (a link button) and × («Quitar el
    filtro de Boni»). It is temporary: it leaves the view as it was, goes with ×, or when the collection changes, and
    «Guardar en la vista» adds its rules to the view through the owner's own action.
    On the phone the same bar goes under the list's search (`BoniFilterBar.tsx`, task 293): what it says on its own
    line, its two controls under it, 48 px high. The list shows the rows the computer's table would: «Por hacer»,
    «Hechas» and «Todas» wait while it is on, every row of a large collection is looked at, and a record opened from it
    comes back to it (there it covers the list, where the computer has it beside).
- **Pointing** (F9, task 85; `ScreenPointer.tsx`, `core/pointing.ts`; docs/sistema.md §4.7; I-31): `Ctrl+Shift+E`, or
  «Señalar» in the window's bar (a 28 px icon button beside the model, `--accent` on a 14 % tint while it is on; not on
  the phone, where the conversation covers the screen),
  makes the pointer one that marks what the next message is about: a block of a page, a row in any view, a card of
  the Bandeja; a row of «Mis datos» is the collection or the page it names; since the fourth part (A-22, I-33) also a card or a step of the map, a step of an automation's canvas («Paso: …», «Disparador: …»), a
  paragraph of a note («Párrafo: …»), the chart on its own screen, an open record's header and the sidebar's rows.
  - **A mode, shown twice.** Nielsen Norman Group, «Modes in User Interfaces: When They Help and When They Hurt»:
    the active mode must be clearly indicated, with at least two visual indicators (a highlighted mode control and
    a cursor change). So the pointer is a crosshair over the screen (Apple HIG, «Pointing devices»: the cross says a
    precise rectangular selection is possible; people expect a change of the pointer to be useful), and the bar's
    «Señalar» is lit or, with the window closed, the circle shows the pointer's icon inside an `--accent` ring (a
    click on it stops).
  - **What it would take is outlined** under the pointer: 2 px `--accent`, 2 px away; a table's row inside it, over a
    10 % tint. A click takes it. A drag draws a rectangle (1 px `--accent` over a 12 % tint) and takes what it holds:
    a thing wholly inside it as one (a table, not its rows), and one it only crosses gives way to what it has inside
    (three rows, not their table).
  - **Nothing else answers the pointer** meanwhile but Boni's own window: no click opens, no drag moves, no menu
    comes, and a block's handles and a chart's controls stay away. **With the keyboard** (task 222): `Tab` and
    `Shift+Tab` go through what can be pointed at in the order it is read, from where the focus was, each outlined,
    brought into view and said to a screen reader; `Enter` takes it. The wheel scrolls; a click on nothing keeps
    pointing; `Esc` stops and does nothing else. A gesture that began pointing is the pointer's to its end: the
    click that takes something, the second click of a double click (for half a second, within 10 px) and the
    release after an `Esc` in the middle of a drag reach nothing under them; a click anywhere else is heard at once.
  - **Chips** above the text of the bar (Material Design 3, «Chips», input chips: a discrete thing the person added,
    as a contact in a mail's «To», taken off from the chip itself): «Gráfica: Gasto del mes», its kind and its name
    cut to a line, 12.5 px on a 14 % `--accent` tint with a 6 px radius and an 18 px «×». Each thing once, twenty at
    most; they go with the message.
  - **A sent message keeps its chips** (I-33): over its bubble, aligned with it on the right, at most 80 % of its
    width, the same chips without their «×» and a little tighter (1 px × 8 px), labelled «Señalado en este mensaje».
    They come back when the conversation is opened again. What Boni was told is what the server read; the chips are
    only how the owner sees what he pointed at.
  - **Where Boni departs:** NN/g prefers a mode held with a key (spring-loaded) where it fits. Dragging across rows
    with `Ctrl+Shift` held is a strain, so this one is a toggle that ends by itself as soon as something is taken.
- **The conversation with Boni's agent** (Boni; `apps/boni-web/src/components/Chat.tsx`, docs/nucleo.md 7.14): a
  "Conversación" row at the top of the sidebar (with the number of proposals waiting), the third tab on the phone.
  **Its history as other AIs show it** (docs/conversacion.md 3.1; decided 2026-10-31): on the left of the conversation, a
  240 px column (task 92: widened by dragging its edge, 180–440 px, or with the arrow keys on its grip, and folded with
  the button beside «Nueva conversación» to a narrow rail that shows it again; both kept on the device) with «Nueva
  conversación», a search and the conversations by when they were used («Hoy», «Ayer», «Los
  últimos 7 días», «Este mes», «Antes»); the open one is shaded, and a row, the open one too, shows its pencil (rename in place: Enter or
  leaving saves it, Esc does not; one that cannot be saved stays open as typed) and its
  bin (to the trash, with «Deshacer» in its notice; it comes back with its turns and with what was being written to it on
  this device) on hover or with the focus in it, each named with its conversation («Eliminar: Viaje a Lisboa»); «Nueva
  conversación» puts the caret in the bar; the search does without accents and capitals, as «Buscar», and says «Sin resultados» (task 222).
  **The search looks in what was said too** (task 333, D-93): from two letters, a conversation where every word was
  said in one message and its answer is listed with the line under its title (12 px, `--muted`, two lines at most, 13.5 px on
  the phone; «Tú: …» or «Boni: …», cut near the word), in the same groups. Opening it goes to that message, a third down the
  screen, its block outlined as what Boni lights is. The titles are found at once; the rest shows «Buscando en lo que se
  dijo…», then whether there are more, or «Solo se ha buscado en los títulos.» with why and «Reintentar».
  **While Boni answers** (task 222) the list is used as ever: the conversation it answers in has a small spinner in the
  place of its buttons («Boni está contestando») and is the only one not deleted; an answer that comes where he is not
  looking is a toast, «Boni ha contestado en «Viaje a Lisboa»» with «Abrir». Before a row's buttons a pin («Fijar»): a pinned conversation goes to a «Fijadas» group above
  the dates and keeps its pin shown in `--accent` («Dejar de fijar» takes it back among the rest); the pin is the
  conversation's, kept on the server, so it is the same after a restart and on the phone (task 27; ChatGPT's and
  Slack's pinned chats, a group of their own on top). A new conversation starts empty and is made with its first message, whose first words
  are its title. On the phone the list is a drawer from the left. Where the window or a panel beside it
  (Bandeja) leaves the chat under 330 px, the list gives way: narrower first, then folded by itself to its rail, whose
  button brings it over the chat as the phone's drawer (`Esc`, a click outside or choosing one puts it away). Its width
  and whether he folded it are not changed by this, and come back with the room. **A turn as it happens**
  (3.5): «Pensando…», then each step in the owner's words, worded by the app from what the server says it works on (decided
  2026-10-31: the steps explain themselves): «Buscando «pan» en Tareas», «Contando en Tareas · Prioridad: Alta»,
  «Leyendo «Rayuela»», and once done what it found in `--muted` («· 2 resultados», «· 9»); a box's value in words
  («Hecha: no»), never as the code writes it; a tool the app does not word (an extension's) keeps its own title. Each step of an action starts with its action's
  icon (12 px, `--muted`; its definition's, task 95: the same one «Buscar» and «Añadir paso» show). The one going on has a pulsing
  `--accent` dot on its left (still with reduced motion) and the done ones with a tick; once it answered, its steps fold
  into a quiet «Pasos (n)» above the answer. With the chat that looks before it answers (D-176) «Pensando…» comes back under the steps done
  each time it thinks over what they gave, and its answer is painted under them as it is written, as plain text in the
  answer's own type and place, so that nothing moves when it ends. **The bar** (3.6): one rounded box (16 px) whose text grows with what is
  written, up to about eight lines, with no resize grip; inside, below the text, the model the conversation plans with, by its name
  («Claude Opus 5.5»; `calledModel`, wherever a model is named; one the code does not know is said by its id)
  (a quiet chip; its menu lists «El de la cuenta» with the model that answers it and the models offered for «Agente»,
  never a tag, then those of the owner's own Claude plan where it is on, each with a muted «de tu plan», the chip then saying
  «Claude Opus 5.6 · tu plan» (D-126), and on a personal device off the phone ends in «Añadir modelo», which opens Ajustes → Modelos; §5.16
  AU-242; what it offers follows a change in Modelos with the chat left open, as a step's «Modelo» does) and a round
  button on the right: an arrow that sends, or a square that stops the turn («Parar»; the turn then says «Parado.» in
  muted text, never as an error). **What is sent while Boni answers waits its turn** (task 222): its bubble at 65 %
  with «En espera» and an «×» («No enviar») that takes it back to the bar; each message is a turn of its own, in order,
  never joined to the next. It goes with what was on the screen as it was written. When a turn fails, is stopped or asks something, what
  waited in its conversation goes back to the bar, each on its own line; another conversation's messages go on. One
  written in a new conversation waits there, and those of a conversation deleted become its draft. **A message that
  failed** has «Reintentar» (small button) under its error, unless the model's key has no credit or is refused: the same message again in its place, only the last try kept
  on screen (a failure that changed something stays, with its «Deshacer lo que hizo»); a correction is tried again as a
  correction, and when only the answer was lost it is shown and nothing is sent; one that never arrived keeps it with
  another device's messages under it, stays when another conversation is opened, and is in the bar when the app is opened
  again. **On several devices** (task 324; `core/talk.ts`): what is said on another shows in seconds, with «Boni está
  pensando…» while it is answered there; a question answered there goes, its half-written words to the bar. The
  conversation follows its end only while he is at it or as he sends: reading further up, nothing moves. One deleted
  there leaves a new one with what he was writing, and the notice «Esta conversación se ha eliminado en otro
  dispositivo» with «Recuperar». The model's menu closes with `Esc`, the phone's Back or a press
  outside, and nothing else closes with it. The owner's turns on the right in an `--accent-soft` bubble; the answers are painted by the code from the reply components
  (text with slots, a big number in tabular figures, a list, a table, and a chart: bars across, label, bar and value on
  one line, or a line with its first and last values, of numbers the tools gave, never the model's). The planner is
  asked to answer as a person would: a sentence first, then what helps see it. «Deshacer lo que hizo» follows an
  answer only while its turn changed something not undone yet: a question that only read has nothing to undo, and once
  undone the link goes. **Text is only text**: no HTML, no Markdown, no
  links, no images; what came from outside (an e-mail, a page) looks like any other text and says where it came from
  on hover: nothing marks it visually (decided 2026-11-02, raised twice: an amber line, per value or per block, looked odd
  everywhere; the protection is in how it is painted, not in a mark). An instant or a day in a reply reads as a date
  in the owner's language and zone («19 oct 2026, 9:28»), never in ISO form. A **list** may have sections (its `group`
  field: a small upper-case label with the count, in the items' order, 10 px apart) and its items (line height 1.5,
  2 px of air between them: short lines in a dense block read best around 1.4-1.5) show their fields with « · »
  between them, never their id or type; an item that carries the id and type of a record as the code wrote them ends
  with a small ↗ button («Abrir»; the text itself is never a link) that opens it: a mail as the mail client shows it,
  in a window of its own in the desktop app (the peek, which stays while the owner works elsewhere; task 30) and elsewhere
  in the side panel (the type's name as the panel's title, «Agrandar» takes it to its page), anything else as its
  page. A mail's line has a second small button, «Proponer tarea» (a list with a plus): the mail is read now by its
  plan, a spinner meanwhile, and a toast says what came of it («2 propuestas en la Bandeja»; «En la Bandeja» or
  «Apuntada» when the mail's tasks already wait or were taken; «Una pregunta en la Bandeja» when it asks where one goes
  first (task 253); «Sin tareas para ti» when the reader found none;
  or where to choose the collections when there are none); when nothing new came of it, the toast's button «Otra
  vez» reads the mail afresh, the waiting ones giving way (task 54, 2026-11-04: the user can have it
  proposed again).
  When a request hits one of its limits (too many model calls, steps or text, P12), the error says in plain words that
  there was too much to do or to read at once and what to ask instead («Pregúntame por menos, por ejemplo solo lo de
  esta semana.»), never the limit's name nor «una regla de seguridad». The chat that looks first does not get there: it
  answers with what it has (D-192).
  A question shows its options as rounded buttons with a surface and a shadow (one line, cut with an ellipsis; the
  first, the one the plan puts first, tinted with the accent; they lift under the pointer and shrink a touch when
  pressed) and never asks for a password: there is no password field, and nothing says so (§5; the line «Boni nunca
  te pedirá una contraseña» is gone, 2026-11-02). Answering it leaves the answer as it was and adds what the run did
  next, never the same blocks twice. **Its free ways out** (task 27, §3.4 rule 2; the «Other» of Claude Code's
  `AskUserQuestion`, which always lets the person type instead): after the options, quieter pills with a dashed border,
  «Otra…» and, when every option is a row of one collection the owner can write to, «Nueva…» before it; each opens a
  line below with «Responder» (Esc closes it). His words end the question and are his next message, run as a turn;
  «Nueva…» shows the collection's name as its placeholder, makes the row with what he typed («Guardando…» on its
  button meanwhile) and answers with it. A yes or no and a confirmation have none. An answered question stays as one
  line of text: the question in `--muted` and what he chose after it. **The other kinds of question** (task 27, second
  part, §3.4; the code draws each from the plan's `control`, never the model): *several*, a box per option (32 px rows,
  40 px on a phone, the box in the accent), then «Responder (n)» tinted and a quiet «Ninguna» (answering with none is an
  answer); *a property's options*, the ones the plan suggests (all of them when eight or fewer), then the dashed «Más…»,
  a line that finds the rest as he types («No hay ninguna con eso»), and «Nueva…» with the property's name as its
  placeholder, which adds the option as the column's menu does (with its Undo) and answers with it; *a number*, a line
  that reads it as he writes it in his language («1.250,5»), saying «Número no válido» beside «Responder» and sending
  nothing when it is not; *a day*, the system's date field; *a file*, «Subir un archivo…» with «o arrástralo aquí», the
  card taking a dashed accent border while a file is over it, the file going up as a dropped one does («Subiendo N %»
  where «o arrástralo aquí» was) and never as a chip in the bar; on the phone «Subir un archivo…» opens its own picker,
  as «Adjuntar» does, with nothing to drop on; where the device cannot upload, a muted line says so and «Otra…»
  stays; *yes or no*, two pills, neither tinted. Number, day and file keep «Otra…». **A rehearsal** shows what
  the rest of the plan would write, «Cambios que haría: 2», folded under «Revisar» («Ocultar el detalle»): each change a
  small surface card with its action as a heading and the rows of its card, a muted «· requiere confirmación» on what
  still asks, «· irá a la Bandeja» on what proposes; «Guardar» (tinted) goes on, «Descartar» saves nothing and the turn
  says «No se ha guardado nada.»; it fits a 390 px phone without scrolling sideways. **An old card changed since**
  (rule 3a): answering it answers nothing, and it comes back made again with the state word «Modificada» after its prompt.
  **«Antes te he dicho X, pero es Y»** (§3.1) is a confirmation, «Deshacer lo que hizo» with «Mensaje» and the old
  message beside it; said yes, the old turn keeps «Corregido» as when he edits it. **A sent message is corrected by editing it**
  (task 27, §3.1; the pencil ChatGPT and Claude show on a sent message, without their «1/2» branches): a pencil
  appears beside his bubble on hover (always a little on touch), and opens his words in a box with «Cancelar» and
  «Enviar»; sent, what the old turn did is undone and the new words run as a turn after it, the old one keeping a
  quiet «Corregido» and losing its «Deshacer lo que hizo» and its pencil. When a later change is in the way nothing is
  done: the box stays open with his words and a state word, «No se puede deshacer» (or «Ocupado» while a turn runs). A
  **confirmation** is a card with an `--accent` border holding only the code's components: the action as a question,
  each argument with its real value in full (scrolling, never cut), a calendar by its name beside its id («Quitar
  calendario»: «Viajes»; task 95), a proposal of the Bandeja with its day and time after it in `--muted`
  («· jueves, 20 de noviembre, 21:30», the code's words from the proposed record), a new collection's columns one per line
  under «Propiedades», each with its kind in `--muted` as a table's menu names it and a list's options after it («Color ·
  Lista: Tinto, Blanco»; task 374, D-128), where it came from ("Viene de fuera · un correo")
  and its warnings in `--bad` (invisible or direction-changing characters, shown as `⟦U+202E⟧`, as in a file's name wherever it is read, `core/fileName.ts`, mixed alphabets, an
  international domain with its real name, long text). Its accept button waits 0.7 s and changes side with every
  confirmation, so nothing is accepted out of habit. One asked again (task 276) says why: «Modificada» after its title when
  what it shows changed; under the title, in `--bad`, «Esta confirmación había caducado. Revísala y responde otra vez.» or
  «Solo desde un dispositivo personal.». One that can no longer be done leaves the turn's line «Lo que iba a tocar ha cambiado
  o ya no está, así que no lo ha hecho. Pídeselo otra vez.» in its place. **Questions from background work** (decided 2026-10-24, the panel of
  requests, option A) share the inbox's one queue, in the order things arrived; every card says what it is on a small
  muted line on top ("Pregunta · caduca en 7 días", "Propuesta"). A question card: the prompt as its title, where it
  came from (the mailbox, the sender and the subject, outside text with its mark, and the mail's two icons), its options as
  pills or a line to type in with "Enviar", and a quiet "Descartar" (Boni does nothing more with it). The clicked
  answer turns into the same spinner as deciding a proposal; one that no longer waits (answered elsewhere, expired)
  says so on the card with "Quitar". **An automation's «Preguntar»** (F15 S2, AU-125, AU-203) is the same card: the
  automation's name on the muted line under the prompt, and its control by «Respuesta»: «Sí» and «No» as two pills of
  the same weight (neither first, neither tinted), the options as pills, several ones as pills that stay pressed
  (`.on`, `aria-pressed`) with "Enviar", or the line to type in («Un número» with the phone's decimal keyboard and
«Número no válido» in `--bad` under it when it does not read as one; «Una fecha» with the date picker; F16 S2c,
AU-222). Who answers it or puts it away is what the server
  says (`mayAnswer`, decision 26, below in F15 P2); past its limit it says «Pregunta caducada», and once its run was
  cancelled «Pregunta cancelada» (decision 27). Its run's row says «Esperando respuesta»
  meanwhile (not in `--bad`), and «Cancelada · 0,4 s» when turning the automation off, deleting it or undoing the run
  ended it. The counts (top bar, sidebar, conversation) are proposals and questions together,
  and a new question opens the panel as a new proposal does. The **inbox** (decided 2026-10-22) is a panel on the right
  (the top bar's "Bandeja (N)"; it comes out by itself when a new proposal arrives, checked every minute; in a narrow
  window the sidebar gives it room), its one entry, and the same cards over the main area with its «Ampliar». Opened by the user (its button,
  Ctrl+K) the panel takes the focus, and Esc, wherever the focus is, or its cross closes it and gives the focus back to
  the button, the page behind it as it was (task 222)
  (in a field of a card, Esc leaves the field first, and a proposal opened from its card closes before the panel);
  come out by itself it never takes the focus. A card answered gives the focus to the next one, the last one or «Sin
  propuestas» (task 225), and one that is back takes it; `Ctrl+Z` with the inbox in sight is the last decision's
  «Deshacer», which ends in «Deshecho». A card is titled by the
  proposal («Revisar actas») and under it says where it goes and when («Docencia · jue, 29 oct, 12:00–13:00»; decided
  2026-11-02: «Añadir tarea a Tarea» said nothing; «Añadir a Tarea» only without a title; a change or a deletion
  as the view names it; a task the mail gave no time for has, after the day, a small «Hora propuesta: 16:00» with the
  first free hour of its day: one tap puts the time on the line and sends it with the acceptance; once Boni has
  earned it the line says the time already; when a reply in the same thread of mail moved it, «Antes: jue, 29
  oct, 12:00» in `--muted` after the day: the earlier card is gone and this one says what it was, task 46; when the
  calendar already has the same thing, «En el calendario: Clase IPM, 17:00–18:00» in the text's colour and, if
  it is an external calendar's event, the primary button reads «Enlazar» and the record is made linked to it; an
  entry at the same moment with another title may be it: «Posible duplicado: «Quedada cafe, 16:00–17:00»» and a button «Unir»
  before «Aceptar» that puts into that record what the proposal adds (nothing of it overwritten; an external
  event's: the record linked to it), and the toast says «Unida a «Quedada cafe»», task 58, also on the card of an
  automation's row, whose toast opens its run (task 314); another entry at the same time is «Se solapa con X» in `--muted`,
  task 51). **The card is checked again each time it is seen** (task 73, D-57): its day by name and number, with
  «Hoy», «Mañana» or «Ayer» in front when it is one of those («Docencia · Hoy, jue, 29 oct, 12:00»), and one word
  in the text's colour when something changed since the mail: «Hecho: Clase IPM, 17:00–18:00» (the same task,
  already ticked), «En el calendario: …», or «Pasado» (its hour ended; a task without a time, its day).
  The words are the state, never a sentence; nothing leaves the Bandeja by itself. «Aceptar» on a card whose word
  changed since it was drawn is not taken: «Modificada» under the buttons, and the card read again shows its
  word; pressed again, it goes. The proposal's own page says the same line under its title. A mail that asks for
  something done in a website the user has told Boni of has, under the mail's line, a small button with the outside
  link's icon and the site's name, «Abrir asistencia.example.org» (D-142, `docs/correo.md` §9), on the card small or
  whole and on its page: one line, a long name cut at its end, the whole address in its title. It opens the site and
  decides nothing: the card stays. The mail's line ends
  in «· Leído» (never cut by a long sender) once the owner opened that mail in his mailbox. Where it came
  from once (the mailbox and the sender, or the note's path; never "Viene de fuera" on every row), its day and times,
  and a mini calendar: the day (detailed) or the day before, the day and the day after (compact), each a short list in
  time order with the proposal drawn with a dashed `--accent` border among what is there. Compact when the source said
  everything and the owner accepted two like it before, detailed otherwise (the subject and the mail's words, clamped to
  three lines, and the fields that the card's line does not already say); "Más detalles" / "Menos" switches. On
  the inbox's own page (more room) a detailed card from mail is two columns: the mail (up to twelve lines) and the
  fields on the left, the three days on the right (titles on two lines); one column when the card is narrow. A
  changed note's text shows as reading text (headings, lists, to-dos), never raw Markdown. Accept and Reject on each
  card (never "accept all"). A card from mail (a proposal's and a question's) ends its source line with two icons that
  a long sender never hides (tasks 68 and 74; decided 2026-11-05), 28 px buttons with an 18 px drawing whose mark is part
  of it at the same stroke, never a tiny badge (a mini icon was too small to see and looked odd): the
  mail kept in Boni (an envelope with an arrow down beside it), which opens it without leaving the inbox: in the
  desktop app in the peek, its window of its own, as the conversation opens a mail (task 30); elsewhere in the side
  panel (closing gives the inbox back as it was; «Agrandar» there opens it whole); and, when the mailbox is Google's,
  Gmail's envelope in its colours with ↗ at its upper right («Abrir en Gmail»), which opens that very mail in its account (its Gmail
  thread, `authuser`; the server finds it, by IMAP's thread id for a new mail and once by its Message-ID for an older
  one; Gmail's search only when it is no longer in the folder). Their names are their tooltips. When the proposal also
  comes from earlier mails of its thread (a reply that moved it), «+1 correo» (accent text) unfolds them under the line,
  one per row: who, the subject and the day, each opening the same way. The line carries no amber mark: it says itself
  it is a mail (decided 2026-11-02). Detailed, "Por qué: «…»" (the reader's quote; in « » only when the code found those
  words in the mail). **Corregir** (the pencil): the title and the collection on two lines and, folded under
  «Propiedades» (decided 2026-11-02: there, but not all at once), the chosen collection's other properties, each with
  the same cell the table edits it with (an option from its menu, a relation from its picker, a box); accepting
  sends only what he changed, by the field's key. A value shows as its field holds it, a proposed «sí» as a ticked
  box, and in the card in words: options by their names, an amount with its currency, «Sí» or «No» (task 249). What is being corrected is kept while the proposal waits: Back,
  another place or a folded card, and it is there again, until «Deshacer cambios» or deciding it (task 217). The card
  follows it while it is typed (task 222): its title, its day and hours, «Se solapa con» and the day drawn are those it
  would be accepted with. The day, the hours and the end day (or the two ends) are always in
  view: a start that moves takes its end with it, seen at once, as in Boni Calendar, and an end before the start is
  not taken: the cell keeps what it had, with «Fin anterior al inicio» under it (`.field-error`); a proposal that came
  that way says it there and is not accepted until corrected (problem 26). In a card every correction not taken says why
  under its cell, never in a toast, and while one is there «Aceptar», «Unir» and «Hecha» accept nothing: the
  focus goes to that cell. The end is moved from the last start and end he set or the proposal gave, so one cut at 23:59
  or a start emptied for a moment changes nothing of how long it lasts. **«Ver correo»** opens the mail as a mail client shows it
  (`MailView.tsx`; D-22): the subject as its title, under it «En Gmail» with Gmail's mark when the mailbox is Google's
  (tasks 55 and 68: that very mail in its account), a
  header of labelled lines (De: name <address>; Para; Cc;
  Fecha in full; Adjuntos as pills that open the file, the mail's own names, the last its original «Asunto.eml»,
  which a mail app opens whole: task 26) and the text as it came, paragraphs
  kept, never as markup; after it the mail's own images (its files as `data:` addresses, never anything from the
  net) and a reply's quoted part folded behind a «···» pill (`--muted`, `--line` border) that opens it in place, as
  Gmail and Apple Mail do (task 48); its one action is «Preparar respuesta» (D-146, below); nothing
  on it edits, and nothing says so (no explanations in the app, §5); the mail's collection is read only in every
  table and page (its cells plain text). Its ⤢ button opens the **proposal's page** (decided 2026-10-23), read only, like a row's page:
  the "Propuesta" tag and what it does, the title large, then sections (small upper-case labels): Propiedades (every
  value, the title and day too), Nota, Por qué, Origen (source line with "Ver correo", subject, the mail's words),
  Esos días (three days); Aceptar / Rechazar at the end go back to where it was opened from, as Esc and the crumb
  "Bandeja / Propuesta" do. A proposal to create something can be **corrected** before accepting (decided
  2026-10-23): the ✎ button beside ⤢ (on its page, beside the title) opens a small boxed form under the card's
  content: Título (a text field), Colección (Boni's searchable list, the one of relations and forms: the chosen
  collection as a chip, typing filters, the collections under Tareas, Eventos and Otras by what each keeps, a done
  box or a day (one with an amount is under Otras, and one that may last days is an event though it has a box; task 222), so «tarea o evento» is that one choice, and a last row «Crear «nombre»» makes a collection that does
  not exist yet and leaves it chosen; tasks 47 and 53, 2026-11-04: as elsewhere in Boni, with a search
  bar and an option to create a collection), then the chosen collection's
  day and hours as its own rows (each a cell, like a table's), the rest folded under «Propiedades», and "Deshacer
  cambios"; no sentence explains it (§5). Another collection keeps the day and the hours, each under the field that
  plays its role there. Aceptar then sends the changes and the toast says Boni will learn from them. **Deciding** (decided 2026-10-23): the clicked Aceptar / Rechazar keeps its size and turns into a spinner
  (both off meanwhile) while the server answers; decisions queue in order, so the next card can be decided at
  once; a decided card leaves and the toast says «Aceptada» / «Rechazada» with «Deshacer» for a while (decided
  2026-11-02): taking it back undoes the acceptance's run and the card returns, pending again (the next decision's
  toast replaces it), as does «Deshacer lo que hizo» of that run in the Registro (task 217), and there each rejected one
  has «Restaurar» for as long as it is listed: «De vuelta en la Bandeja», with «Ver» (task 384); a failed one says why under its buttons in `--bad`
  ("Caducada…" for a stale one, "Decidida") with "Quitar", and stays until taken out. The buttons are one row in the
  panel and on a phone. **"Hecha"** («Marcar como hecha» for its tooltip and a screen reader; decided 2026-10-23), between Aceptar and Rechazar, only on a proposal to create something in a collection whose
  calendar has a task column, and not for an appointment that has not started, by its hour or its day (in a collection
  of things to do only, D-140, it is always there; task 392): it is saved already done (struck through in the calendar), with the same spinner;
  the toast says "Marcada como hecha". **"Aceptación prevista"**: a quiet muted mark with a small sparkle,
  beside the actions (and on the proposal's page next to its headline), when the code's rule says Boni would have
  accepted it alone; the Registro says on top, in one muted line, how often it would have been right («Aceptación
  prevista: 14 de 60 · acierto 13 de 14»). With «Solo»
  on for «Aceptar propuestas» (Settings › Decisiones, docs/fiabilidad.md §3.4) those proposals are accepted alone:
  they leave the inbox, and the Registro lists each as «Propuesta aceptada sola» with its Undo; undoing it, or
  deleting what it made, is the owner's «no», and leaving it a week his «sí». **Ghost rows**: a pending proposal to create an entry also shows in its collection: in
  the table, first, read only, in muted text with a solid "Propuesta" tag and ✓ / ✕ beside its title (no dashed
  border on rows: decided 2026-10-23, dashed only in calendars); in the calendar layout, a dashed item; a click on its title (table) or on it (calendar) opens the proposal's page. **In Boni Calendar** (plan b2) the same proposal is an event with a dashed outline in its calendar's colour over a faint fill, no resize handles, read only (no drag, edit, duplicate or delete; it never reminds); one click opens its page in the peek (Boni's address set: the calendar's own peek; otherwise Boni's, `boni://proposal?id=`), where Aceptar or Rechazar puts the peek away. Where there is no peek (a browser, Android) its detail opens read only, titled "Propuesta", saying it is decided in Boni's inbox. They are proposals, not entities: nothing counts them; an entity's values are one row per field, labelled with the field's name, and an entity is shown by its title with its id beside it, and a collection by its name alone ("Docencia"; names and titles that came from outside are not used: the key and the id instead); the **log** (Registro) lists every run with what it was, on one line (the request in quotes; "Correo «asunto»"; "Cambio en Obsidian" for a run of the retired mirror, never its path; "Propuesta aceptada"; the review of the mail guide) and under it, muted, when and what came of it (the sender and mailbox, its proposals by how they were decided, what it made or changed by title and collection, "(deshecho)", or "Nada que hacer"; decided 2026-10-22: "Segundo plano · Hecho" said nothing); readings in a row that did nothing are one line ("3 lecturas sin nada que hacer") that opens; Undo only where something is left to undo (a stopped run too); a click on one opens, under it, the request as the owner wrote it and each step of its plan (the tool, what the policy decided or where it stopped, and the arguments as the plan wrote them), all as text. The only exception to "no confirmation
  dialogs" (section 1): these confirmations are the policy engine's, not the interface's.
- **Settings** (Boni): one section at a time, chosen in a column on the left (tabs along the top on a phone or a narrow
  window, in as many lines as they take, so every one is seen; the arrows, Home and End go through them and Tab stops at
  the open one). Every tab's title is as tall and its rows at least 44 px, every field is the app's `.input`, and no tab
  opens with a sentence (task 225): Cuenta, Modelos, Voz, Privacidad, Decisiones, Correo, Bancos, Avisos, Tus datos,
  Apariencia, Escritorio (only those that apply).
  It opens on Cuenta, which asks for the server's address on the desktop and Android only: in a browser it is the page's
  own. **Apariencia**: the theme, the language and, in the desktop app only, «Tamaño» (−, the
  percentage, +: the windows' zoom in tenths from 70 % to 200 %, kept per computer; Ctrl+= / Ctrl+- / Ctrl+0 do the
  same from anywhere in the app; the browser and the phone have their own). **«Acierto»** (docs/fiabilidad.md §3.3): under that line, a card with one row per area of decisions
  Boni takes alone («Colecciones», «Campos»): its last decisions counted (alone, asked, left) and, of the ones alone,
  how many the owner kept as they were, as «acierto 19 de 20 (95 %)»; «Por nivel» opens the same count by level of
  confidence («0,9–1: 10 de 10»); an area with «Solo» on says so after its numbers. Nothing shows until there is a
  decision. **Decisiones** (Settings, docs/fiabilidad.md §3.4): first «Aprender», a switch (on by default; off, no learner
  suggests anything on its own, docs/preferencias.md §5; only a personal device turns it); then one row per area, as the Registro's card (its name,
  «acierto 20 de 20 (100 %)») and under it, muted, where it stands: «Dentro de una propuesta que decides tú.» for
  the areas decided inside a proposal (no switch); for «Aceptar propuestas», «Solo» with a switch at the right,
  disabled until earned, with one line that says when it is, read with the switch («Solo» se activa con 20 juzgadas y un
  acierto del 95 %, the numbers from the server), and its decisions counted as the Registro does (task 225); when Boni
  turned it off itself, «Apagado por Boni el 3 nov 2026». Only a
  personal device turns it. Last, under the small heading «Automatizaciones» (`LearnedCells.tsx`, AU-209, task 129), one
  row per cell of an automation with its count from 5 decisions on, its pause or an answer to undo: the cell as the
  Bandeja's card titles it («Ordenar tareas: Analista en Tareas»), under it, muted, the action and the count as in its
  step («Crear · 19 de 20 aceptadas», «Crear · Sí · en pausa») and its last answer («Sugerencia rechazada el 12 dic
  2026»); at the right one button that is «Quitar pausa» or «Deshacer» (it changes its word in place and keeps the
  focus, which goes to «Abrir» when nothing is left to undo; none on a shared device) and «Abrir», which closes Settings on that cell. **Modelos**: below.

  An extension with a version before the active one has «Volver a la versión N» under it: one click, both ways.
  **Privacidad**: after its switches, two headings as strong as each other: «Lo que Boni recoge solo» and, under it, «IA»,
  over what the AI may see. The section is not called «IA»: with that name nobody looked there for the places Boni records.
  «IA» has «Todas las colecciones» with one select (no «Privada»: that is one by one) and, under «Distintas», only the
  collections with something of their own: another level, or less for one of those who reach them. «Otra colección» finds
  any other by its name. Each select starts with «Como todas (…)» or «Como «Diario» (…)», and one inside another does not
  offer a level more open than its mother's; what is put back to follow the rest stays in sight until that tab is left. A
  level for all that opens some asks under it, «Se abren 50 colecciones a la IA», «Cancelar» and «Abrir»; one that only
  closes is done at once, with «Deshacer», which asks only if it would open others than the ones it closed. A private
  one has «Desbloquear…», which goes to its page, or to that of the one it is in that locks it. With a server from
  before, one row per collection as then (task 380, D-134). A select's tooltip says what its level means. Under it,
  with no line between, a closed disclosure «Quién llega» (docs/datos.md §6.4, D-92) whose summary names who else reaches
  it, with «1 con menos ·» before the names when the owner lowered someone; none when nobody does. Inside, one row for each: its
  name, what it is («Asistente conectado», «Automatización», «Extensión», «Conexión») and a select from the most it does
  there to «Nada». The first choice is how everyone starts. What it can do now, when something above holds it back, is said
  in its second line («Ahora: Nada, por lo que ve la IA de esta colección»). On a phone the disclosure's line is 44 px high.
  Before the select, a quiet button «Partes…» («1 parte», «2 partes» when there are) opens the dialog «lector en «Libros»»
  (docs/datos.md §6.6, D-100): one line of help, then one row for each part, what it is («Campo Páginas», or the filter in
  words, «Estado es Leído»), a select from «Propone» to «Nada» that saves at once, a pencil for a filter and the bin that
  takes the limit away; under them «Limitar un campo» and «Limitar con un filtro», which open one form in place (the field, or
  the views' filter editor, then «Qué puede hacer» with its meaning under it, «Cancelar» and «Guardar», disabled until every
  condition says what it compares with). The title has no «Nada». A part counts in «1 con menos», and one that takes away the
  right to change columns is said in the second line («Ahora: Escribe, porque tiene partes limitadas»). A filter that holds
  for every record says so under its words, in the small muted text («Una columna suya ha cambiado: limita todos los
  registros hasta que cambies esa condición o quites la parte.», «Pregunta por algo que no ve: limita todos los registros.»). Esc closes the dialog
  alone and the focus goes back to its button. On a phone it fills the screen, each part's words over its controls, 44 px
  high.
  First of all in it, the disclosure «Lo que Boni recoge solo» (docs/datos.md §6.5), whose summary names what is being
  recorded («Nada ahora»); open by itself on the phone that could start and has not. A series is a switch with, under its
  name, who records it, how many points and since when; then a select for what the AI sees, one for how much is kept, the
  closed disclosures «Quién llega» and «Borrar un tramo» (two dates with their hours; what is in it is counted before
  «Borrar»), and the deleted stretches, each with the days left and «Recuperar». Keeping less deletes for good: «Guardar
  menos», then «¿Para siempre? Pulsa otra vez». What the phone does not allow is said with a button to its permissions.
  **Bancos** (docs/bancos.md §7): with no application, the four steps as a numbered list, the return address with
  «Copiar» in the second and under it the rest of the provider's form by the names it has there, the key's file in the last; a file with no id in its name asks for it. With it, the country and
  the bank as two selects and «Conectar»; the bank's site opens outside, and a row says it waits («Dejar de esperar»)
  until the consent is seen by itself. With a bank, in this order: whether an account is the one his movements call
  otherwise («Sí, es esa»); what waits, «Abrir «Banco»» and «Apuntar N» (a toast with «Deshacer»), «Ver cuáles» closed,
  «Dudosos» and «Repetidos» open, each line with its words, day, account, amount on the right and its buttons under it;
  «Apuntar solo»; with several collections of money, «Dónde va tu dinero», a select of them (D-169; also with no bank); «Cerrar un mes» with «Cerrar noviembre» (the last whole month; also with no bank, for whoever keeps
  statements), which closes Ajustes and asks for it in a new conversation (D-152); each bank with the days its consent has left (in `--bad` from seven), «Renovar» and «Desconectar»; its
  accounts, each with its name, the last four of its IBAN and its currency when it is not the euro, its switch, its last reading (and how many movements were not understood) or why there was none, and
  «Cómo se apunta» closed; «Leer ahora»; «Conectar otro banco» and «Aplicación y clave», closed. «Cambiar la clave», in the
  last, opens the key's file under it with the focus there, and keeps the banks. What cannot be taken back («Desconectar», «Quitar») asks once
  more in its own place, with the focus on the one that does it, and «Cancelar» gives it back. The bank's words are
  always plain text.
  **Conexiones** (docs/internet.md §12, D-183; `ConnectionSettings.tsx`, `ConnectionForm.tsx`), after «Bancos», only on a
  personal device: one muted line on what a connection is; a row per automation that asks a web, with its name, its site
  and how its last time went («Última consulta: hoy, 07:00», «Falló hoy, 07:00: …» in `--bad`, «Sin terminar»), «Abrir» (its
  editor) or «Seguir» (the form), «Eliminar», which asks once in its place and has «Deshacer», and its switch; when the
  web does not take its key, «Cambiar la clave». Then «Conexión nueva» and, if there is any, «Claves»: name, site and who
  uses it, «Cambiar» (the fields open in its row; the key empty keeps the one there is) and «Eliminar». «Conexión nueva» opens
  in place of the list, under «‹ Conexión nueva»: one column of fields, filled downwards. Name, address and key first; what
  depends on the answer (the list, the table, the data, what tells a row from another, how often) is not there until
  «Consultar» brings one. Each datum is a row: its name in the answer with its first three values beside, muted, and under it
  its column and kind; in a table of his, one select with «No guardar» first. Over the buttons, in a box, the sentence of
  what it will do; beside «Crear», while it cannot be pressed, what is missing. «Consultar» is the primary button until there
  is an answer, and then «Crear» is. While it asks, the fields are disabled and the focus comes back to the button. Esc goes
  back to the list and keeps what was written, in memory only, as does another section; a key that was typed is never
  shown again, and one that the web refused leaves its field empty and ready for another.
  **Correo**: not connected, server (empty, «imap.example.com» as its example), folder, user and app password, and "Conectar", which
  tries the connection before anything is kept (a wrong password, or a folder that is not there, is said under the form); on a phone one field per row,
  the user's with the keyboard for addresses; what is typed stays, in memory only, until
  it connects or «Cancelar». Connected: who, the last
  check and how many mails, and "Comprobar ahora"; then «Autenticación» (AU-250), a row with a select: «Ninguno» (the
  default) and the servers seen on top of the Authentication-Results of his last 200 mails, each as «id · count»
  (plain text, at most ten), with what it does under its name, muted; until he picks one, every sender asks as before;
  a picked server no longer among those mails stays selected, disabled in the list, and a muted line says that until
  it appears again Boni always asks; with no server in his mail the select is disabled and a line says so; a pick
  saves at once with a toast «Autenticación guardada»; under it three closed groups, each with a summary on its right:
  "Colecciones de destino" (the marked ones, or «Sin guardar: …»; open when none is marked, as it needs doing): one switch per
  collection tasks from mail may go to, never "Correos" itself nor a hidden one (with none, one line says so and «Mis
  datos» goes to where they are made, task 421), and one primary button that sends them
  all at once, «Empezar a leer» the first time and «Guardar colecciones» after (D-117; what is typed in the guide and not
  saved goes with them); what is marked or typed and not sent outlives another tab and closing Ajustes, in memory; "Guía de lectura" (docs/nucleo.md 7.4b; summary
  "Con indicaciones · Reglas: n · Ejemplos: n"): "Tus indicaciones" (a textarea over the whole row, "Guardar" enabled
  only when it changed), one row per rule (sender, what it does, "Quitar"; a long address breaks rather than overflow)
  and a row to add one (address or @domain taking the room; the action select and "Añadir" wrap under it when
  narrow), the examples kept from the owner's decisions (subject, what he wanted, "Quitar"; never written here), and "Revisar
  ahora" (the reviewer on demand; a toast when there is nothing clear). A **suggestion of the reviewer** waiting opens
  the group by itself (its summary says so) and comes first, as a card in the accent tint: what it would add (rules,
  examples), how it measured ("acertaría 37 de tus últimas 40 decisiones (ahora 31)"), "Descartar", "Cambiarlo…" (the suggestion, said as a person would, goes to the end of "Tus
  indicaciones", focused, for him to rewrite and save; no rule is added and it is not suggested again) and "Añadir a
  la guía"; "Más
  opciones": "Volver a leer" (a days select, 1 to 30, and "Leer": that mail is read again and its pending proposals
  are replaced; a toast says how many mails) and the mailbox with "Cambiar" and "Desconectar", pressed twice («¿Seguro?
  Pulsa otra vez», D-73). The password is never shown again. While the first check goes on, or the one that starts «Leer
  correo», the pane reads the mailbox every 3 s for a minute at most, so what came of it shows by itself. A mailbox
  disconnected from another device is said («El buzón ya no está conectado.») and the form comes back. Once «Leer correo» is an automation (F16 S2b, AU-249), the collections and the guide are its steps'
  panels: under who and the last check one row «Leer correo» with «Abrir» (it opens the automation;
  `automations.read`) takes the place of "Colecciones de destino" and "Guía de lectura", and "Más opciones"
  stays as it is.
- **Dashboards** (Boni: «Registro», «Auditoría»; decided 2026-10-24: short names, the models and the numbers
  large, not the whole width, charts, detail on click). A page column of at most 1200 px, centred; the title large with
  its period beside it (a segmented control where the period can change). First a row of four number tiles (label,
  a 26 px number, a muted note that takes a second line on a narrow tile rather than losing its end, as
  «22 nov 2026 - 21 dic 2026» would; a tile that opens more is a button, outlined in `--accent` while open; a limit is a thin
  bar in `--accent`, amber past the warning, `--bad` at the limit). Then two columns (one when the page is narrower
  than ~900 px, also when a side panel takes room): cards on the left, charts on the right. Charts are Boni's own
  (`Chart.tsx`) at 200 px with the legend in HTML above them (a square per series); comparisons of a few things are
  bar lists (a label up to 11rem, ellipsized with its full text on hover, a bar per series and its value written
  beside it, a click on a row filters or opens what it is about). Colours follow the thing, never its position:
  per actor, the Agente `--c1`, the Lector `--c2`, the Revisor `--c3`, the Decisor `--c4`, the MCP `--c7`, people
  muted, Boni's code `--compare`.
- **«Automatizaciones»** (the sidebar, under «Mis datos»; `docs/automatizaciones.md` §5.7, F14b, AU-60, AU-61, AU-151;
  before, «Flujos»: `docs/flujos.md`, F1; `docs/sistema.md` §4.4, F8): one of Boni's collections, like «Mis datos»: a
  page with any collection's head (its views as tabs with «+», filter, sort, search, its settings and «Nueva», the
  feminine of the word in this collection only), starting with two views: **«Tabla»** and **«Mapa»** (below). Every word
  on the screen says «Automatizaciones» and «automatización» (the sidebar, the page and its crumbs, «Buscar», the
  conversation, the map, the MCP's texts); «flujo» is read nowhere.
  **«Tabla»** has six columns: Nombre · Se inicia (what starts it as it is said everywhere: «Llega a Correos», «Cada
  día a las 08:00», «Disparado por el usuario»; «—» for an automation with no trigger) · Estado («Encendida»,
  «Apagada» or «Sin publicar») · Última ejecución · Ejecuciones · De («Tú», «Boni», «Boni tiene una versión nueva» while a version Boni added waits in «Versiones» over a drawing he changed (AU-221), or «Página «Gastos»»). The
  newest come first. What starts an automation is kept at save, so the list never
  reads a draft (1,000 automations are listed in 8 ms of the server's CPU). An automation's row
  opens, runs («Ejecutar», not on one that only Boni starts, as «Aviso del presupuesto») and is deleted («Nombre»
  eliminada, with «Deshacer»); its menu has no «Cambiar nombre», which is its editor's (task 222); one of
  Boni's is turned off, never deleted. **«Nueva»** (in the head and under the table; «Buscar» has
  it as «Nueva automatización (Automatizaciones)») opens the new editor on an empty canvas and asks the server for
  nothing: the automation is made by its first step, named «Nueva automatización» until the owner renames it. Under the
  triggers its panel lists **«Plantillas»** (AU-146), under a heading like theirs: each its name and, under it in 12 px `--muted`, its steps joined by
  «·»; the search and the arrows go through them too. One chosen puts its steps in order, takes its name and marks what is
  left to choose as soon as each step opens; no step is opened by itself. With nothing
  in it, the page says what any empty collection says: its columns, no row and its «Nueva». An automation not
  published does not run and is not on the map (F14d). A row's name opens it in its editor (below). Its row in «Mis datos» opens «Automatizaciones». No «Modelos» tab (decision 3 of F8): what configures the
  models is Ajustes → Modelos, what they do and cost is on the map. On the phone «Páginas» lists «Automatizaciones»
  under «De Boni», its table drawn as a list (task 222): the name, and under it in `--muted` what starts it and its
  state; there the map is looked at, never changed (no «Nueva», in the
  header or under the table; its rows only open, nothing chosen, renamed, deleted or edited in a cell); the map opens no smaller than half its size, so its cards can be read, the rest a
  finger or a pinch away.
- **An automation's editor** (F14b C1, `docs/automatizaciones.md` §5.7, AU-62; the sketch `docs/maquetas/automatizaciones.html`,
  screen 2): the window's width but the list's margins (48 px), a header over the canvas and nothing else: no bar under it and no button to save.
  The header, left to right: back («Volver a Automatizaciones», to the list), the name edited in place (it saves itself
  like any change; an empty box changes nothing and gives the name back when it is left; Intro or Esc leave it),
  one state in `--muted` and, at the right, «⋯» with Duplicar and Eliminar. «Guardado» says «Guardando…» while a
  change is on its way, «Guardado» when the server has the last one (once there is a version to say, that takes its place: below), and «Sin guardar · Reintentar» (in `--text`, the
  link retries now) when it could not: Boni tries again by itself, 2 s, then 4 s, up to a minute, as before
  does (D-55); a refusal (a shared device, an automation gone) waits for the next change. One past the 200,000
  characters kept says by how many, «Sin guardar: 1.234 caracteres de más (máximo 200.000)», with no «Reintentar»
  (task 220). Saved meanwhile in another tab
  or device, «Cambiada en otro sitio · Recargar · Sobrescribir» (in `--text`): what is here stays and nothing is sent until
  one is chosen (deleted there, «Eliminada en otro sitio · Restaurar», which brings it back with what is here); left without choosing, a notice says it with «Abrir», and opened again it asks the same. With nothing
  unsaved there is no notice: looking at the tab again loads the current version. Each change goes out 0.8 s
  after the last one and at once on leaving the editor or hiding the window, one request at a time. On the empty canvas
  of «Nueva» there is no «Guardado» and no «⋯» (there is nothing saved yet); its panel «Añadir un paso» asks «¿Cómo
  empieza?» with a row per trigger of the catalogue («Disparado por el usuario» in F14b; «Programada» from F14d S3,
  whose panel is a list «Cuándo» of rules, each «Repetir» (Cada hora, Cada día, Cada semana), «A las» (the
  browser's hour field; with «Cada hora» only its minutes count) and «Día» (asked only with «Cada semana»). Each rule
  is a row that says itself in words («Cada día a las 08:00», «Cada lunes a las 09:00»,
  «Cada hora», «Cada hora a y 15»; F14d P3), and opens to its fields; «Borrar» is off while it is the only one, and
  with none «Probar paso» says «Falta: Cuándo». Its card says the first rule, «Cada día a las 08:00 y 1 más» when there
  are more, and once published the list's «Se inicia» says them all, from the hours kept at publishing), and choosing
  one makes the automation. «Duplicar» makes «<nombre> (copia)», with the same steps and places, and opens it (a trigger only Boni's own can have, such as «Llega correo al buzón», is «Disparado por el usuario» in the copy, AU-220); «Eliminar» does not
  ask: it goes back to the list without the row, and its notice says «Nombre» eliminada with «Deshacer». «Probar» is
  at the bottom of the canvas (E, below). Once it exists, the header has the tabs «Editor | Ejecuciones» (the
  app's `.segmented`, first of what goes at the right, on the phone too); «Ejecuciones» is below. In a narrow window
  what goes at the right takes a second line, whole; the name, cut with an ellipsis, keeps at least 150 px, and the
  canvas is as much shorter: nothing leaves the window (task 213).
- **Publishing, in the editor's header** (F14d P1, `AutomationEditor.tsx`, `AutomationPublish.tsx`; AU-17, AU-95 to
  AU-97, AU-182, AU-194; the sketch's screen 10). Saved, the header's one state is what runs, in `--muted`: «Sin publicar», «Versión 4» (the draft is the document that
  runs) or «Con cambios»; «Guardado» and the whole of it are its tooltip. Then,
  once published, the switch «Encendida» / «Apagada» (the app's `.switch`), and «Publicar», a small primary button
  with the upload icon. Once published, «Ejecutar» with the run arrow is at its right and is the one primary button of the editor,
  «Publicar» a plain one from then on (D-188): what runs for real is in sight, and never looks like «Probar». «⋯» gains
  «Ajustes» above a separator, then Duplicar and Eliminar; under «Versiones», published only as it, «Ver en el mapa» (I-25, task 292). The phone shows none of them but the switch and «Ejecutar», primary there too, once published: the name has its
  own line and they go under it, the tabs on the left and the switch and «Ejecutar» on the right (AU-74, decision 15:
  there it is looked at, tested, run, turned off or on and published, never edited; one tap on the switch is all it
  takes, so its notice says «Encendida» or «Apagada» with «Deshacer», task 222). While the draft is not what runs, a line of
  the phone's header under all that, on `--accent-soft`, says so with a small «Publicar» at its right (D-190): «Sin
  publicar: aún no está en marcha», «Sin publicar: sigue en marcha la versión 2» or, turned off, «Cambios sin publicar»;
  published, the line goes. There the modal below is the whole screen, its buttons at its foot. **«Publicar»** saves what is
  owed, then opens a 600 px modal titled «Publicar «nombre»»: «Será la versión 5.» («Será la versión 1 y quedará
  encendida.» the first time); «Qué cambia respecto a la versión 4», one line per change (a step added or changed is
  a link that closes the modal and opens it, in the editor's tab when «Ejecuciones» was open); «Antes de publicar», what stops it first in `--bad`, then what is worth
  a look, each with its step as a link («Sin problemas» with nothing); «Lo que podrá hacer», one line per collection and
  action («Crea filas en Tareas · las guarda · con datos de fuera»; «Nada» with no step that reads or writes). Opening
  it marks the empty required parameters on the cards, as a test that could not start. The button says «Publicar
  versión 5», or «Sin cambios» disabled when the draft is the version that runs; something that stops it
  disables it too. The header's «Publicar» rests then too (half its strength, «Sin cambios» in its tooltip; it keeps the
  focus). Leaving the editor with changes over a version that runs says «nombre»: cambios sin publicar» with
  «Publicar», which opens this screen; the same changes are said once (task 392), and the list has «Con cambios» in small
  `--muted` letters beside the state, on the phone too. Published, the notice says «Publicada la versión 5» with «Ejecutar». **«Ejecutar»** runs the
  published version: with «Campos que pide», a modal with the same fields as «Probar» and «Ejecutar»; with changes
  not published, the modal says «Versión publicada: 4» first; off, the notice says «Apagada» with
  «Encender»; one in progress, «En ejecución». With several triggers the modal asks «Ejecutar desde» first (the
  triggers as radios). **«Ajustes»** is a modal of the automation's limits: «Tiempo»
  (seconds) always, «Filas escritas» when a step writes, each a number with «Por defecto 1000 · máximo 20.000» under
  it; over its ceiling it says «Como mucho 20.000» in `--bad` and keeps the last value. A test that stopped at a limit
  says «Cambiar el límite» in «Registro», which opens «Ajustes» on that field. From a shared device «Publicar», the
  switch and «Ejecutar» say «Solo desde un dispositivo personal» and change nothing. A «Eliminar filas» with «Sí»
  says «A la papelera · sin preguntar» in each row of «Haría esto». Esc closes «Publicar», «Ejecutar», «Ajustes» and
  «Eliminadas» and nothing else: the editor stays open (an open menu inside one closes first, also one opened with
  the mouse, whose button keeps the focus). The window takes Esc from the moment it shows: «Publicar» appears when its
  view arrives from the server, and an Esc pressed right then is still its own (task 186; the listener is put in the
  same commit as the window, `useLayoutEffect`, not in an effect the browser may run after the key).
- **«Versiones»** (F14d P3b, `AutomationVersions.tsx`, `automations/versions.ts`; AU-98, decision 12; the sketch's
  screen 8 as a model). «⋯» has «Versiones» under «Ajustes» once it is published (not on the phone); pressed in the tab «Ejecuciones», it goes to
  the editor's (task 311). It takes the canvas's place, laid out as «Ejecuciones»: on the left, 330 px, «Volver al editor» (a button of one line) over the versions, the newest
  first, each a row of two lines: «Versión 3 · hace 2 días» and whose, «Tú» or «De Boni», with «La que corre» in a pill
  of `--accent-soft` on the one that runs. On the right the one chosen (the one that runs at first): a bar with «Versión 3»,
  its date in full · whose, «Comparar con» (a small select, «Ninguna» and the other versions) and «Volver a esta» (not
  on the one that runs); under it its canvas, the editor's own over its document, looked at and never changed (no
  «Probar», no «+»). Compared, «Qué cambia de la versión 1 a la 3» lists the changes in the lines of «Publicar», and
  the two canvases go side by side, the older on the left: a card added has a `--good` border, one removed
  `--bad` and dashed, one changed `--warn`, each with a small pill «Añadido», «Quitado» or «Cambiado» on its top.
  Only the documents shown are asked (200 versions list at once). **«Volver a esta»** opens «Publicar» about that
  version's document: «Qué cambia» against the one that runs, what stops it with today's collections, and «Publicar
  versión 4», which publishes it as a new version and leaves the draft as it was, so the header says «Con cambios». From a shared device it says «Solo desde un dispositivo personal.» and changes nothing.
- **«Eliminadas»** (F14d P3b, `AutomationDeleted.tsx`; AU-191). The list's page has «⋯» beside its title (not on the
  phone) with «Eliminadas»: a modal «Automatizaciones eliminadas» saying «Cada una vuelve apagada, con su borrador,
  sus versiones y sus ejecuciones.» over one row per deleted automation, the latest first, its name (plain text, cut
  with an ellipsis) and «Restaurar» (small button, the Papelera's word). Restored, it leaves the modal and comes back to the list as
  «Apagada» (or «Sin publicar»), the notice saying «Nombre» restaurada y apagada; with none, «No hay ninguna
  eliminada». From a shared device «Restaurar» says «Solo desde un dispositivo personal.».
- **«Funciones»** (F19, task 89, `AutomationFunctions.tsx`; AU-147). In the «⋯» of the list and of an automation's editor,
  not on the phone. A modal of 880 px with two parts. On the left (200 px), «Nueva función» in `--muted` and each one by
  its name, with «Sin guardar» beside it when it has something written and not saved. On the right, the one chosen: «Nombre»,
  «Para qué sirve», «Entradas» (the rows of an «Agente»'s code tool: name, type, trash), «Código» in the editor of a
  «Código» with its marks and, under it, «Para usarla: `$fn('iva', { importe: … })`»; then «Pruebas», each a box with a field
  per input, «Debe dar» and how it went under them («Superada» in `--good`; «Fallida: 2,6» or the failure's words in
  `--bad`), «Añadir prueba» and «Probar»; and «Se usa en», each automation as a link that opens it, with
  «Versión anterior: cambios sin publicar» in `--muted` when what runs is older. The foot stays on the screen: «Eliminar» on the left
  (with «Deshacer» in its notice, which brings back what was not saved too), the state, «Descartar cambios» (with its «Deshacer») and «Guardar» on the right. It saves with a button, unlike
  a draft, because what it says is what the next publish takes: so what is written stays on closing it, on choosing another
  one and over a reload. Saved elsewhere meanwhile, a band says «Cambiada en otro sitio» with «Recargar» and
  «Sobrescribir». One that changes while «Publicar» is open stops it: «Sin publicar: cambió en «Funciones» «iva»», and the
  screen comes again with what changes (task 267). With none, «Sin funciones» and «Nueva función» in the middle. A missing name or code is said after «Guardar» or «Probar», under its field. Numbers are typed and shown
  as his language writes them.
- **«Pedir a Boni»** (F19, task 89, `AutomationAsk.tsx`; AU-141). A small button with `Sparkles` at the end of the bar of
  «Probar», at the foot of the canvas: the header keeps to its own things (AU-62). Not on the phone, nor in one of Boni's own. A modal of 520 px: a
  field of four lines (Intro asks, Mayús+Intro is another line), «Cancelar» and «Pedir»; while it waits, «Preparando la
  propuesta…» in `--muted` and only «Cancelar»; with no proposal, why in `--bad` under the field, whose words stay.
  The proposal takes the place of the canvas, laid out as «Versiones». On the left (a column) «Propuesta», his words in
  `--muted`, then each change with a checkbox, ticked: «Añade «…»», «Cambia «…»: texto», «Quita «…»», «Cambia las flechas»; under it
  what it touches, each value whole with «Antes» and «Después», one condition, field or permission a line («Gastos · Modificar»: «No»,
  «Preguntar»), a code with its lines, an empty one «Vacío»; of a new step, what its card says and then what the card only counts. Then «Lo que podrá hacer», as «Publicar»
  says it, and at the foot, always seen, «Descartar» and «Aceptar» (primary, off with nothing ticked). On the right the draft «Aceptar»
  would leave, with the pills «Añadido», «Cambiado» and «Quitado» of two versions compared; unticking one changes it at
  once. Esc closes a step looked at, then is «Descartar», whose notice «Propuesta descartada» has «Deshacer». A
  part that needs another change says «Incompleta: falta otro cambio en «…»» in `--bad` over the buttons, and «Aceptar» is off. A draft
  changed meanwhile: «Caducada: el borrador cambió después» in `--bad`, the boxes off, and «Pedir otra vez» in the place of
  «Aceptar».
- **What a web gives** (task 413, D-165; `docs/internet.md` IN-33). «Qué trae» is a select of the step's panel under its
  «Permiso»: «Datos (JSON, CSV o texto)» or «El texto de una página». With a page, «Una fila por cada…» and «Campos
  necesarios» are not there (what they held goes, with the notice «Se quitó: … · Deshacer» of a changed action), and the step's summary says «El texto de una página» after the site. «Lo que consultó» adds
  «la página entera» or «solo el principio: la página es muy larga» to its line, and an «Extraer» that cut one says how much
  it read, in the line of what its model did. A server without it offers no select.
- **«Escribir con IA»** (F19, task 89, `AutomationWrite.tsx`; AU-39). A text button with `Sparkles` under the code of a «Código»
  and under a value in its expression mode. It opens in its place, never a window: a field of two lines, «Cancelar» and «Pedir»; then the
  code proposed as text in a box of its own and, for a «Código», «Lo que podrá hacer» with it, over the buttons «Descartar», «Pedir otra
  vez» and «Usar» (primary; gone when it is «Caducada»). Esc leaves the box and not the step's view. The code that is
  there does not change until «Usar», which is one «Deshacer» and says «Permisos de «Código»: «Preguntar»» when a «Sí» came down.
- **«Paquetes»** (F19, task 89, `AutomationPackages.tsx`; AU-145). In the «⋯» of the list, and from «Buscar»; a modal of
  640 px whose head and foot stay on the screen. On top «Instalar paquete…» (the system's file dialog) and «Crear paquete»;
  then «Instalados», each with its name, when, «Quitar» on the right and what it brought that is still here by kind, in two
  columns (the kind in `--muted`, each automation, page and collection a link that opens it); then «De Boni». Headings are
  13 px and 600, what is under them of normal weight. «Quitar» acts at once, and its notice has «Deshacer» and says
  where its automations and pages went, and what stays and why; coming back, it says when they are off.
  Each of the next two is a window in its place, and closing it goes back to the list:
  - **«Crear paquete»**: name, «Para qué sirve», his automations, pages and own views with a box each, and «Como plantilla» beside an
    automation chosen. «Continuar» shows «Contenido de «…»» by kind, «No se incluye» and «Cambios» when there are, and a
    note on `--surface-2` that what is written in the steps goes; «Atrás» keeps what he chose, and «Guardar archivo» is the
    system's own way to keep a file.
  - **«Instalar «…»»**: all it will do, before anything is done: the automations with what starts each and «Lo que podrá
    hacer», under «Llegan sin publicar…»; the templates; each collection with «Usar la mía» / «Crear otra» when his would
    do, or why it will not; the pages, each with what its buttons change («Con un botón: Crea filas en …»); his own views (D-170), each drawn over a made-up row whose values are
    the names of its slots, with its code folded and a line per button; the functions.
    An automation with a «Acción de Boni» says so under what it could do. A choice asks the server again, and «Instalar» waits for it. What is
    wrong is said in the foot in `--bad`: with «Reintentar» when nobody answered, with «Elegir otro archivo» when the file is no good.

  **«De Boni»** (docs/extensiones.md; Ajustes → Extensiones until task 89): per one, its name (14 px, 600) and what it does in one line with its
  switch, and under it, with no line between, a closed "Qué usa" group whose summary says whether it is
  as it came ("Viene con Boni (versión 1)") or changed; inside, in plain words (never ids): where it brings data from,
  what it reads, what it looks for, whether it proposes, its daily budget. Above them, each version an assistant
  proposed through the MCP waits as a card (docs/extensiones.md §11, E3; decided 2026-10-30), with an accent border and
  a «Propuesta» pill:
  - who proposed it and when, and whether it is new or which version is active;
  - «Lo que pide que no pedía la versión N», in the account's names (new code, what it reads and writes field by
    field, making or changing rows, asking);
  - what it reads that is private: in large red when it does, a green «No lee nada privado ni restringido» when not;
  - its tests with ✓ / ✗, and the dry run on his data, function by function;
  - its code, folded, as plain text with its sha256;
  - «Activar la versión N» (only when every test passes) and «Rechazar», and the note that only a device of his
    activates it, never the MCP.
  On the phone the «⋯» has «Paquetes» alone: what is installed, its links 48 px tall, and the switches; no creating, installing nor «Quitar».
  On an empty canvas, the templates of his packages are under Boni's, in «Plantillas de tus paquetes», with the package's name first in the small line.
- **The conversion** (F16 P1, `AutomationConversion.tsx`; AU-225, AU-221, AU-229, decision 21). Over the list, under
  its title, a band of `--accent-soft` with radius 10: «Convertidas en automatizaciones» (14 px, 600) and an X
  «Cerrar» on its right; under it one row per flow the conversion reached, by name: the name (500, plain text, cut
  with an ellipsis; a button that opens it, plain for one kept as a flow), a muted pill with its state when it is not
  «Convertida» («Apagada»), and «3 ejecuciones desde la conversión · 1 falló» (12 px,
  muted; «Sin ejecuciones desde la conversión» with none); on the next line «Hace lo mismo» (muted) or «Lo que cambia»
  folded (`details`), its lines a list; for one that could not be converted (AU-150, task 187), instead, its reason
  in the same muted 12 px: «No se puede convertir: un paso no sabe en qué colección está su registro» (each reason
  once, joined by «; »). At the end, once for all, «2 versiones de antes no se pudieron convertir».
  The rows scroll past half the screen. «Cerrar» closes it for the account (no device shows it again), and the list's
  «⋯» gains «Conversión» under «Eliminadas»: a modal with the same rows. The app gives one notice, once per device,
  wherever it opens but on the list: «Convertidas en automatizaciones» with «Ver», which opens the list (on the
  phone, under «Páginas»). In «Versiones» a version that came from the flow's has a muted pill «Convertida» beside
  whose, and « · Convertida» in its bar. There is no way back to a flow (AU-152). One of
  Boni's says «De: Boni» in a muted pill after its name, has no «Eliminar», and «Volver al de Boni» while the one that runs is not Boni's last: it opens «Publicar» about that
  version, as «Volver a esta». From a shared device «Cerrar»
  says «Solo desde un dispositivo personal.» and changes nothing.
- **«Ejecuciones»** (F14d P2, `AutomationRuns.tsx`, `automations/runs.ts`, `automations/runWords.ts`; AU-18, AU-93,
  AU-97, AU-99 to AU-101, AU-103, AU-190; the sketch's screen 8). «Ejecutar» (the header, the notice of
  publishing, and a ▶ in the list's row of a published automation, which opens it and asks its fields) goes to this
  tab with the run it started. On the left, 330 px, «Todas | Fallos | Pruebas» (`.segmented`) over the runs, the
  newest first and fifty at a time with «Ver más»: each a row of three lines, when («hoy, 09:12», «ayer, 19:44»,
  «9 nov, 10:05»), how it ended in `--bad` when it failed («Completada · 4,1 s», «Falló en «Filtrar» · 2,0 s», «Interrumpida
  en «Si»», «En ejecución: «Buscar»», «En cola», «Esperando respuesta», «Cancelada · 0,4 s»), and who with which version, muted («Programada · versión
  3 · reintento», «Prueba del borrador»; one started by its schedule is «Programada · versión 3», and an hour it
  missed is «Omitida: Boni estaba apagado», with neither «Reintentar» nor «Deshacer»). A mail's of «Leer correo» that
  found 20 questions without an answer is «En espera», muted, and once it is read again «Esperó y se volvió a leer»; its
  bar says what it waits for, not in `--bad`, its «Preguntar» on the canvas is not painted as failed, and «Fallos» leaves
  it out (task 242). What of a model's answer Boni could not use is said in the line of a mail's run, after what it
  proposed: «dejó fuera 2 cosas que no valían: un título llevaba un enlace, una hora que no existe», in the app's words and
  never the answer's; a failed one says the same after «La respuesta del modelo no valía:». The bar of a run that a mail
  started has «Abrir el correo», a link beside its line (task 345). How long it took is said of every run that ended; «Completada» is the word of a
  step that ended well on the canvas, so a run and a step say it alike. On the right the run chosen (the newest when none is): a bar with the date
  in full, its line («Completada · 0,9 s · Manual · versión 2 · Creó 1 fila en Tareas · Propuso modificar 3 filas
  en Libros · con datos de fuera»; a collection gone is «una colección eliminada»), why it failed in the app's
  words (`automations/failure.ts`, the same as the editor's «Probar» says: an AI step's or a Boni piece's own reason,
  never its general «Este paso falló»; task 189: a key the provider refused says it and whose, «La clave del proveedor
  no vale (caducada, retirada o mal copiada): la tuya, en Ajustes › Modelos» or «…: la del servidor», and so do no
  credit, a spend limit and too many requests; a code it has no words for is said with the code, «Modelo sin
  respuesta (model-http-418)», «Este paso falló (boni.no-mailbox)»; a page chat whose run stopped so says
  «La automatización de este chat no ha terminado.» and the same reason), «Deshecha hoy, 10:20» once undone, and what the run told, as the server wrote it and painted as plain text
  («Avisó: …»: a streak of failures, or a run that saved alone; decision 17: nothing pops up for what a «Programada»
  saved, it is said here, «Deshacer lo que hizo» beside it), its «Responder»'s reply before it, whole and plain, which
  scrolls past 30 % of the window's height (AU-202); then «Ver cada paso», «Ver en el mapa» (I-25, task 300; not for a test), «Deshacer lo que hizo» (only when it wrote and is
  not undone), «Reintentar» (not for a test), «Cambiar el límite» (stopped at a limit: the editor's «Ajustes» on that
  number) and «Abrir en el editor con estos datos» (the editor, its trigger open with that run's output pinned).
  Under the bar the run's canvas: the editor's own over the document it ran, each step with its pill and its rows on
  the arrows, looked at and never changed; a step opens its view, whose rows are asked when it opens. A run of which
  only its summary is left says «De esta ejecución solo queda el resumen: sus pasos y sus filas ya no se guardan.»
  instead. «Reintentar» runs at once when it runs the same
  version and wrote nothing; else a 600 px modal says «Correrá la versión 5, no la 4.» or «Empieza desde el
  principio, con los datos de aquella.», and what that run saved, with «Deshacer y reintentar» (primary when it can
  be undone) and «Reintentar». A run under way is followed by the server's events on the desktop; elsewhere it is
  asked again every 2.5 s only while it is under way and the window is seen. On the phone the list comes first, and a
  run opens over it with «Todas las ejecuciones» to go back; there it has no «Abrir en el editor con estos datos» and
  no «Cambiar el límite» (AU-74). From a shared device undoing, retrying and pinning say «Solo desde un dispositivo
  personal.» and change nothing.
  A run that asked (F14d P3b, AU-193) says where its proposal is in its bar, muted: «Pendiente en la Bandeja · Ver en
  la Bandeja» (which opens the proposal), «Propuesta aceptada», «Propuesta rechazada», or «Caducada · Ejecutar otra
  vez» (which runs it again, from a personal device). A notice of a run that failed alone opens that run here when
  pressed: in the app by the screen `run:<automation>:<run>`, on the desktop and the phone by the system notification (AU-102); a
  run that is not there opens nothing.
- **The proposal of a run** (F14d P3b, `RunProposalCard.tsx`, from `InboxCards.tsx`; AU-193, AU-170). In the
  Bandeja, the same card as every proposal, painted by code from the server's `view.run`, every value as plain text
  (HTML, Markdown or a link is read letter by letter): «Propuesta de automatización» as its kind; its title
  «Revisar pendientes: modificar 3 filas en Libros y mandar a la papelera 125 filas de Libros»; a muted line
  «versión 2 · Programada · Pendiente en la Bandeja» («Caducada: una fila cambió después» once stale);
  then its first twenty rows, each ««Rayuela» en Libros», «Nueva fila en Libros» or «A la papelera: «Rayuela» de
  Libros» over its fields, «Título: antes → después», what came from outside marked «de fuera»; «Ver todo (128)» reads
  the rest fifty at a time. Its buttons: «Aceptar» (primary), «Rechazar» and «Ver la ejecución»; stale, «Ejecutar otra
  vez» and «Quitar». Accepted, the toast says «Propuesta aceptada: Revisar pendientes» with «Ver la ejecución» and
  no «Deshacer»: what it saved is undone with its run's «Deshacer lo que hizo». From a shared device it is read, and
  «Aceptar» says «Solo desde un dispositivo personal.» under it and the proposal keeps waiting (decision 15). On the
  phone it is in the Bandeja's tab, whole within the screen's width. A change of a page's chat (AU-137) is counted by
  its page, «Chat de Ventas: cambiar «Ventas»» («hacer 3 cambios en «Ventas»»), and its row is «Mes en «Ventas»» over
  «Valor: 2026-10», or «Un bloque nuevo en «Ventas»» over «Bloque». **One card per row** (F16 S2b, AU-251): a run
  that only creates, five rows or fewer, is not this summary but one card per row, each the card of every proposal to
  create (its title and values, each value from outside with the summary's «de fuera» pill after it, the mail it came
  from with «Ver correo», the day around it, its «Antes» when its thread changed it), accepted, corrected and rejected
  alone while the others wait; «Ver en la Bandeja» of its run opens the first row's page. Corrected, it
  keeps its collection (no collection picker: only a «Crear» cell of the step lets it write there); its menu adds
  «Ver la ejecución»; accepted, the toast says «Propuesta aceptada: Leer correo» with «Ver la ejecución» and no
  «Deshacer», as the summary. A question of a run that began with a mail («Duda» of the «Decisora», AU-252) says that
  mail under its prompt, as a mail's proposal does.
- **«¿Lo recuerdo?»** (task 157, `MemoryProposalCard` in `InboxCards.tsx`; A-11): what the model wants to remember, in
  the Bandeja and under the turn it comes from, the same card in both. «¿Lo recuerdo?» with a brain is its kind on the
  small line on top; the words are its title, whole however long, with their line breaks and as plain text, and «Por
  qué» under them when the plan says why. Its buttons, in one row: «Sí» (primary), «No» and «Cambiarlo…» (ghost), which
  turns the words into a box, «Qué recordar», with the caret at the end; the third button is then «Deshacer cambios».
  What he writes is kept while the card waits, as a correction is, and comes back with «Deshacer»; `Esc` only leaves the
  box, in both places, and over 2,000 characters the card counts them under it and «Sí» takes him back to it. The toast
  says «Recordado» or «No se recuerda», with «Deshacer», which makes the question wait again. The same words refused
  before are not asked again: the turn says so in its notice. Over its buttons, «Se guarda en» and a small segmented
  control with the part of «Memoria» it goes to, «Sobre ti» or «Hechos», on «Hechos» unless he picks the other (task 241); «Deshacer» brings back
  what he picked. What comes from a collection he closed to the models says under it that it will be kept and not used.
  A server from before the parts shows neither.
- **A web page Boni read** (task 401, `PageReply` in `Chat.tsx`; docs/internet.md IN-33, D-154). A reply of its own before the
  one with what it says: «Página leída» as a caption, the page's title as a link that opens outside, and its site beside it,
  muted, said by the code from the address. Of one longer than is read, «Es muy larga: Boni solo ha leído el principio.» in a
  muted line. It is asked by writing its address; there is no button nor box for it. The card of one he wrote before is
  the usual confirmation, its address whole over the card's width, never under a scroll, and not to be edited. Why one was not read says what to do next (paste the
  address it leads to, copy the text here, upload the PDF).
- **The answer to a mail** (task 393, `ReplyCard.tsx`; docs/internet.md §5, D-146). On a mail, beside «En Gmail», the
  button «Preparar respuesta», only with a mailbox connected; it opens a box in its place, «¿Qué quieres decirle?», with
  «Preparar» (`Ctrl+Enter` too) and «Cancelar» (`Esc`, which closes the box and never the mail; his words are there when
  he opens it again, also after going elsewhere in the app). What comes of it is one card, the same on the mail, in the Bandeja and under the turn where he
  asked for it; asked on the mail, the Bandeja counts it and does not come out. The card: «Respuesta a un correo» with the
  reply arrow on its small line; «Para», the name in bold and the whole address, on a line of its own where both do not
  fit, never cut; «Asunto»; the text in a box, always open to be corrected, that grows with it. What is odd goes in 12 px
  lines, in `--bad` what he should look at (nobody proved who sent it, the mail was changed here since it came, the mail asked for another address, addresses in the
  text that nobody gave, a gap, a list that is itself the sender, that it may be in the drafts already) and muted what he should only know (a list, a mail from before the other address was kept,
  a later mail of the conversation, what the mail asks for that he did not say): what is about whom it goes to over the text, what is about the text under it.
  «Dejar en Borradores» (primary), «Copiar», «Descartar», under the text also on the phone. With a gap («[falta: la
  hora]») the first one leaves nothing and selects the gap. What could not be left says why under the buttons, the text
  stays, the one he had corrected on any device, and the first button is «Otra vez». While it is being left the card stays where
  it was, on every device: busy, with nothing to press, until it is known. Left, the card goes and the toast says «Está en tus Borradores. Envíala desde
  tu correo.» with «En Gmail» where there is one, and no «Deshacer»: it is deleted in the mail. Discarded, «Deshacer»
  brings it back with what he wrote.
  One that an automation prepared (task 404, D-157) says so under its small line, muted, over «Para»: «La preparó la
  automatización «…»». Its step, «Preparar respuesta» (`AutomationPeople.tsx`, reply arrow), is among «Preguntar o avisar»;
  it and «Llega un correo» are offered only with a mailbox, and an empty canvas, which asks the server nothing, says «Antes
  hay que conectar un buzón en Ajustes › Correo» when one is chosen without it. Its panel: its cap, a muted line that says
  where the answer waits and that Boni sends nothing, and «Qué contestar», a box of several lines with no «{ }». What starts
  the automation besides a mail, and too many letters, are said under that box in `--bad`. «Salida» says «Dejaría una
  respuesta en la Bandeja», whom it is for and the whole text after a test; «Dejó una respuesta en la Bandeja» in a run;
  «Sin respuesta» and why when there is none, which is no failure. «Publicar» says it among «Lo que podrá hacer».
- **«Memoria»** (task 241, `MemoryView.tsx`; docs/preferencias.md §8): what Boni remembers, a page as «Hoy» is, opened
  from the pills over the conversation (on the phone, from the foot of its list) and from «Buscar»; no row of the
  sidebar. Under its title, one muted line says what it is for and how to have something remembered. Then its groups,
  each a title of 18 px, a muted line and its rows between thin lines, the newest first: «Esperan tu «Sí»», only while
  something waits, then «Sobre ti» and «Hechos», there also when empty. A row is the memory whole, as plain text, and
  under it, muted at 13 px, where it comes from: «Boni te preguntó y dijiste que sí», «Con tus palabras» or «Lo escribió
  Boni sin preguntarte» («Lo escribió Boni y dijiste que sí» once he did), its day, «lo cambiaste: …», and «Dijiste: «…»», a link to its conversation while it is there.
  Its «⋯», always in sight, has «Cambiarlo…», «Pasar a «…»» and «Quitar» (a sheet on the phone); one that waits has
  «Sí», «No» and «Cambiarlo…» as the card has. «Cambiarlo…» turns it into a box with «Guardar» and «Cancelar»
  (Ctrl+Enter saves, `Esc` only leaves the box). Every change says so in a toast with «Deshacer», which is Ctrl+Z too, and
  leaves the focus on that memory, or on the one beside it once it is taken out. `Esc` goes back to the conversation.
- **A collection shared with somebody** (task 385; docs/datos.md §12.3).
  - *Who shares it*: «Compartir…» in the collection's menu in the sidebar, and in its «…» on the phone, opens a window
    (`ShareDialog.tsx`): with whom, «Ver», «Proponer» or «Cambiar» as a segmented control with one line that says what the
    chosen one means, and a box for each column, the text's unticked. What is never shared and what is not yet is said under
    them. Who has it already is listed on top with «Cambiar» and «Dejar de compartir», which has «Deshacer». Beside the
    collection's name, «Compartida con …» in `--accent`, only while it is.
  - *Who receives it*: «Compartido contigo» in the sidebar over «Páginas» (in «Páginas» on the phone), only when there is
    something, each with its owner's name in `--muted`. Its screen (`SharedView.tsx`) says under the name whose it is and
    what one may do. A box to write in adds by name alone, Enter after Enter, and keeps the focus; «Con más datos» opens the
    form. The computer has a plain table and the phone two-line items, with the boxes ticked where they are; a name opens the
    form (`SharedRowForm.tsx`), one control for each column. In the collection of the money that box is not there: «Añadir…»
    opens the form, which asks Gasto or Ingreso first, Gasto chosen, and that gives the amount its sign (D-144, task 397).
    One there is with no amount asks it too (task 406).
  - Closing the form (`Esc`, ✕, Atrás) loses nothing: what is written stays, its line says «Sin guardar», and
    «Descartar» throws it away. In a browser a reload asks first. What somebody else changed meanwhile is said under its
    control and what was written stays; saving again puts it.
  - What was written and has no place any more (it stopped being shared, its record went) is under the list, to be copied or
    thrown away (`SharedLeft.tsx`); until then the collection stays in «Compartido contigo».
  - Every value is another person's: plain text, an address too, never a link.
- **Two values at once** (task 262, `ClashCard` in `InboxCards.tsx`; docs/datos.md DT-16). What an automation or an
  assistant wrote in a field the owner changed at the same time: his stays and the other waits here, the same card as
  every proposal, every value as plain text painted by code. «Dos valores a la vez» as its kind, the record's title (a
  link to it when it is a record of a table), who wrote it and that his stayed, and per field its name with two boxes one under the other, «Lo
  tuyo» and «Lo suyo», a long text scrolling in its box and an empty one saying «Vacío» in `--muted`. «Poner lo suyo»
  (primary) writes it, «Dejar lo mío» takes the card away; both have «Deshacer» in their toast. Changed again since, the refusal
  under it says so and the card stays. **Written without the server** (task 305, D-106), both values are his, so the words name
  neither: «Se escribió sin conexión en portátil, y al llegar ya había otro valor», «Lo que hay» and «Sin conexión», «Poner
  el otro» and «Dejar el que hay». A row deleted without the server that changed since is «Borrar sin conexión»: its title, why it
  is still there, «Borrar» and «Dejar».
- **An invitation that changed** (task 288, `FollowCard` in `InboxCards.tsx`; D-101). A later mail moves or calls off
  an event he already has: «Invitación cambiada» or «Invitación cancelada» as its kind, the event's title (a link to
  it), one sentence with the collection it is in, and the two boxes of «Two values at once»: «Como lo tienes» and «Como
  quedaría» (only the first when it is called off; the old and the new title in them when it changes too). For a whole
  series, a line with how many days move, are removed or added. When its place or its link changes (task 306), a second pair of boxes, «Dónde
  es», the place and the link in one line («Sala 4 · https://…», plain text, «Sin lugar» when there is none); what does
  not change («Cuándo es») is said once, with no pair. Then the mail it comes from and the days around it.
  «Cambiarlo» or «Quitarlo» (primary) does it and «Dejarlo como está» takes the card away; both have «Deshacer».
- **An invitation of several days or that repeats** (task 288, D-102), on the card to create: its line goes on to the day
  it ends («jue 12 nov, 22:00 – vie 13 nov, 01:30»), and under it, muted, how it repeats and what the collection does
  not keep («Esta colección no guarda series: solo se guarda el primer día.»). Before them, «Lugar: …» with its place and
  its link as plain text, and the hour a collection of days alone loses («Esta colección no guarda la hora (17:00–18:00):
  solo se guarda el día.», task 306).
- **An automation the assistant proposed** (F16 C1b, `AutomationProposalCard` in `InboxCards.tsx`; AU-140, AU-144).
  In the Bandeja and under the turn that proposed it, the same card as every proposal, painted by code from the
  server's `automation` view, every word a model wrote as plain text: «Automatización propuesta» as its kind (and a
  «Caducada» tag in `--bad` once the draft it changes changed since); its title, the name or «Cambio en «Revisar
  pendientes»»; its steps in order, each its type's words with its name after it, muted; «Lo que podrá hacer» as
  «Publicar» says it («Lee Libros», «Elimina filas en Libros · pregunta»). No line explains what accepting does: the
  button names it. Its buttons: «Abrir borrador» (primary), which opens the draft in the canvas with a toast
  «Borrador abierto, sin publicar» and, on the computer, «Publicar» (on the phone the editor's own line has it, D-190),
  and «Rechazar». Stale, the «Caducada» tag shows and «Abrir borrador» is disabled; if the draft
  changed after the card was painted, the refusal under it says «Caducada». From a shared device «Abrir borrador»
  says «Solo desde un dispositivo personal.» under it and the proposal keeps waiting. Under a finished turn of the
  conversation, beside «Deshacer», a link-styled «Guardar como automatización» (the workflow icon) saves what the
  turn did as a draft named after the first line of the request and opens it; a turn whose plan cannot become one
  says «No se puede guardar como automatización. Pídele en el chat una que lo haga.» under it, and so does one that
  looked before it answered (D-176) and did nothing but look: its answer was that day's.
- **The canvas** (F14b C2 and D, `AutomationCanvas.tsx`; AU-05, AU-63, AU-65, AU-66, AU-68, AU-69, AU-86, AU-87; the
  sketch's screens 2 and 3), on React Flow like the map, on a dotted `--surface`: it reads left to
  right. A step is a card of 220 px: its type's icon in a rounded square of `--hover` (the app's choice per type: the
  catalogue has none), its name in 13 px semibold, two lines at most, and one line of summary in `--muted`, each cut with an ellipsis and
  whole in its tooltip. The summary is the parameters in sight that have a value, in their order, joined by « · »
  («Libros · Límite 10»; a collection by its name, a citation alone by its field's name as its chip says it, from what
  the draft knows of each step and never from a test, so the card and the view's header say the same; a number with
  its parameter's name, a list by how many). Inputs are dots on the left (Combinar's say A and B), outputs on the right with their names
  (none when the only one is «Salida»; a rule of «Elegir rama» by its own); an output with no arrow has a small «+»
  beside its dot. Under the summary, one line of labels for what is not at its default (AU-79: «Si falla: seguir»,
  «Reintenta 2 veces», «Sigue sin filas», «Solo la primera fila», «Nota», «Apagado», an option by its name), small
  pills in `--hover`; the ones that do not fit are one «+2», which says them on hover. A step with a required
  parameter marked empty (AU-83) has a 16 px dot of `--bad` on its top right corner. Selected, a card has the accent's
  border and ring; an off step is dimmed with a dashed border.
  Nothing appears on hover. One step selected shows a bar above it: Probar paso («Probando…» while one runs) · Apagar
  («Encender» on an off step) · Eliminar · «⋯» with Cambiar nombre · Duplicar · Copiar; a selected arrow, in the
  accent, «+» and a cross («Quitar la flecha») at its middle. The right click on a step: Abrir · Probar paso · Apagar ·
  Cambiar nombre · Duplicar · Copiar · Eliminar (danger). Cambiar nombre edits the name on the card (Intro keeps it,
  Esc or an empty box leaves it); Duplicar puts the copy one box below. Bottom left, in one small bar: zoom in, zoom
  out, fit and «Ordenar» (it places every box again, columns by the longest way from a trigger, and fits); top right,
  «+». A box dropped is saved where it is, on the server, apart from the draft and without «Guardando…»: it is there
  after a reload, in the desktop app opened again and on another computer of the account. One that does not arrive
  says «Sin guardar · Reintentar» in the header, and «Guardado» once the server keeps it (unless a change of the draft
  is still owed); one the server refuses stays where it was dropped and is not sent again. A step is added four ways, which open the same panel: the «+» of the top, the «+» of an output with no arrow
  (or dragging from it and letting go on the canvas), the «+» of a selected arrow (the step goes between its ends)
  and a right click on the canvas (its box goes there). The panel, 300 px at the right, beside the canvas from 1100 px
  and over it below that: the search on top («Buscar un paso», focused), then the three categories of F14b by what
  one wants to do, each a small uppercase `--muted` header over its rows (icon and name; «Colección» as its actions,
  «Buscar filas», «Crear una fila»…), and «Añadir otro disparador» last, in the accent; the search looks in every
  category at once, by the name of a step and of its actions, and with nothing says «Nada con «…»»; the arrows go through what is listed, the row marked in `--hover`, and Intro adds it, the first found if none was. The step chosen
  is selected, hangs from where it was asked and is named by what it does («Buscar filas», «Filtrar 2» when the name
  is taken), and opens in its view. A box is placed once, as it is added (to the right of the one it hangs from, below if taken), and then
  only moves when the owner drags it: dropped, it goes to the server on its own (never per pixel, never «Guardando…»).
  Keys: Ctrl/⌘+Z and Ctrl/⌘+Mayús+Z (or Ctrl+Y), Ctrl/⌘+C, X, V (pasted at the pointer, with the arrows between the
  steps), Ctrl/⌘+A (every step), Supr, Intro (the selected step opens; a double click and «Abrir» too) and Esc (the menu, the panel, the
  step's view, then what is selected; with nothing of those, the
  app's Esc leaves the editor); a key typed in a field is the field's. Tab goes over the steps and the arrows: the one
  with the focus has a 2 px `--accent` outline (an arrow, a thicker accent line), Intro and Space open the step or
  select the arrow, and a step's view closed gives its step the focus back. A step is announced by its name, an arrow as
  «Flecha de «Buscar filas» a «Filtrar»», never by an id (task 213). Shift+click adds a step to what is selected. A
  step added or pasted out of sight is brought into it, at the same zoom.
- **The step's view** (F14b D, `AutomationStepView.tsx`; AU-70, AU-73 to AU-83, AU-85; the sketch's screens 4 to 7):
  over the canvas, 16 px inside the editor's window, on `--bg` with a 12 px radius and the canvas dimmed behind
  it (black at 28 %); a click on the dimmed canvas closes it, like Esc and the cross. No «Guardar»: every change is a
  change of the draft, saved and undone like the canvas's (in the view Ctrl+Z and Ctrl+Y are the draft's, inside a
  field too; a run of keys in one box is one step back). The header: the type's icon, the name edited in place («Nombre
  del paso», Intro or leaving keeps it, Esc gives it back) with the whole summary under it in `--muted`, wrapped and
  never cut; at the right «Probar paso» with why it cannot be pressed beside it in `--muted` («Falta: Colección», the
  names of the required parameters that are empty; «Probando…» while a test runs; or that no trigger reaches it) and the cross. Three columns from 1100 px, ENTRADA · «Parámetros |
  Ajustes» · SALIDA (1 : 1.3 : 1), each with its own scroll and its head on one line, 13 px with a rule under it, as the tabs between them, whose text starts where the fields do. ENTRADA before a
  test says «Sin datos de entrada»; a trigger's is «Datos de prueba», the fields it asks (or «No pide
  campos»). SALIDA says «Sin probar», with the labels that change the rows above it («Solo la primera fila», «Sigue
  sin filas», «Apagado»). The middle has two tabs, «Parámetros» and «Ajustes» («Ajustes (2)» counts what is not at its
  default). «Parámetros» is a row per parameter in sight, its name on the left (30 %, in `--bad` once marked) and its
  control on the right, seven rows at most (AU-75); an option added has «Quitar» at its end, and «Añadir opción»
  after the rows lists the ones not there yet (it is gone when none is left). The controls are the seven of the
  catalogue and no other (AU-80): a value (a box, «Fijo» or «Expresión»: below), a choice (a select), yes or
  no (a switch), a list (each entry one folded line saying what it holds, «Fila 1» while empty, opened to edit it, each
  name over its control where the entry is narrow, D-194), the conditions (the views' filter
  editor, «Propiedad · Condición · valor», «Añadir filtro», «Filtro avanzado» for one level of groups, the value
  fixed or an expression, on its own line under the other two so that each is read whole, D-194), the fields of a row («Campo · Valor») and a picker (the account's collections by name).
  «Ajustes» is the same six rows in every step (AU-78): Si falla (Parar, Seguir, Salir por error), Reintentos (veces
  and espera), Seguir sin filas, Solo la primera fila, Nota and Apagado. Changing a collection step's action keeps what
  the two share and says the rest above the rows, «Se quitó: Ordenar por, Límite · Deshacer» (AU-82). A required
  parameter left empty is not marked on opening; it is once it is left (AU-83), in `--bad`, and on its card. A field
  or an option that is no longer there (another collection chosen, here or in a step before) is marked at once, on the
  card too, with no test: under the parameter, in `--bad`, «Falta el campo «Estado» en las filas que llegan» or ««Tipo»
  no tiene la opción «Bloqueada»», and what was chosen stays in its select by its name, never taken out in silence.
  «Probar» and «Publicar» stop with the same words; a version already published goes on running as it did (task 213). Under
  1100 px: two columns, «Entrada | Salida» as tabs on the left and «Parámetros | Ajustes» on the right; in a
  column under 260 px (the app's sidebar beside the editor, near 640 px) each row's name goes above its control and
  the tabs wrap. A key typed in the view redraws only its step's card (A-15).
  **On the phone** (under 640 px, the app's phone layout; F14b G, AU-74; `PhoneContext` in `AutomationTest.tsx`) an
  automation is looked at and tested, never changed. The header is its name as text (the app's own bar goes back; no
  «Guardado», no «⋯»); the canvas fills what is left above the tab bar and opens never smaller than 80 %, so its
  names are read (task 222; its middle, the rest a finger away). One finger moves it, two zoom it (two quick taps do not: task 273), a finger on a step moves the canvas and not the
  step, and a tap on a step opens its view. Nothing that changes is drawn: no «+», no step bar, no arrow's bar, no
  «Ordenar», no menus. At the bottom «Probar» and «Registro» take the whole width, the zoom's three buttons just above
  them on the left. The step's view covers the canvas, one column with three tabs, «Entrada | Parámetros | Salida»
  («Parámetros» first; no «Ajustes»): the name is text, the parameters are drawn as on the computer but disabled
  (a disabled fieldset, and an expression's box is not editable) under a pill «Solo lectura», the cross at the top right
  in the name's line (task 222), each name above its control, which takes the whole
  width, and there is no «Probar paso»; an ENTRADA or a
  SALIDA with nothing tested says «Sin probar» and nothing else. A trigger's «Datos de prueba» can be typed: they are
  the next test's, never the draft's.
- **«Probar»** (F14b E, `AutomationTest.tsx`, `AutomationRows.tsx`; AU-64, AU-67, AU-71 to AU-73, AU-83, AU-84, AU-90
  to AU-94): at the bottom centre of the canvas, one small bar on `--surface`: the button «Probar», plain and with a
  flask (the primary one, with the run arrow, is «Ejecutar» in the header: D-188), and, beside it, the
  «Registro» folded in 12 px `--muted`, in one line, or in two where it does not fit: «Sin probar · no avisa ni guarda», then one
  state, «Prueba completada · no avisó ni guardó» (never cut: in a canvas under 760 px the bar takes its whole width with the
  zoom over it, and under 560 px the word «Registro» is only heard and the line may take three), or «Falló en «Si»» and «2 problemas»
  in `--bad`, underlined: a click selects that step (or the first with a problem; a step deleted since keeps its name,
  with no link). When it was, its steps, how long and what it would have written are its tooltip and the first line of
  what it unfolds. With several triggers «Probar»
  opens a menu, «Probar desde»; a trigger with fields asks them in a small box over the button, with those of the last
  test (or what was typed in its «Datos de prueba») filled in, and «Probar»; one with no fields starts at once. An
  automation that starts with «Llega un correo» (Boni's or his) has «Probar con…» right after «Probar» (AU-220): the
  icon button and list (`MailToTry.tsx`), whose chosen mail is tried instead of the latest. While
  it runs the button says «Probando…» and cannot be pressed, nor can any «Probar paso». A draft with problems is not
  tested: each step at fault has the `--bad` border and «Registro» says how many. After a test each arrow has a pill
  at its middle with what passed («128 filas», 10.5 px `--muted`), an output with no arrow its count beside its dot,
  and «0 filas» or a stale count is dimmed with its arrow. Each card has a small pill at its bottom right, «Completado» in
  `--good`, «Falló» in `--bad`, «Saltado» (no rows came to it) and «Parado» (the test stopped before it) in `--muted`;
  a failed card says why under its summary in `--bad`, two lines at most, whole in its tooltip. After «Probar» or
  «Probar paso» every required parameter left empty is marked, on its card too.
  After a test «Registro» has «Ver cada paso» (the list-tree icon): a 380 px pop-up with one line per step in the
  order it ran, its pill, its name, «128 → 3» and its seconds, and under it, muted, what it touched («Guardaría 3
  cambios», «Consola: 4 líneas»); a line opens its step. A run's «Ver cada paso» is the same, with «Guardó»,
  «Propuso»; both say what a step read («Leyó 128 filas de Libros»), and a «Código» that wrote in its «Consola» has it
  whole under its line, the step view's own lines (plain text, «línea 3 · fila 2», «y 340 líneas más»), at most 160 px
  and then scrolling. In SALIDA's head, «Fijar» (the pin icon; not on the phone) pins the last test's
  output that ended well: the card says «Salida fijada» (with «desactualizada» once the step changes), «Probar»
  gives that output without running it, and the same button, now «Soltar», lets it go.
  In the step's view, ENTRADA and SALIDA have a head with what they hold and «Ver como»: «Esquema» (each field with
  the first row's value cut to a line, a search over more than ten fields, a related row or a list unfolded one
  level), «Tabla» (its own sideways scroll, every cell one line with an ellipsis, whole in its tooltip), «JSON» and,
  in the SALIDA of a step that writes, «Haría esto» (first there): a row per row it would write, «Cambiaría» with
  the value before struck through and the one after in each field that changes, «Crearía» with only after,
  «A la papelera» with the row as it was. Rows come 50 at a time and «2950 filas más» brings 50 more; every value is
  plain text. ENTRADA says «De «Buscar filas en Libros» · 128 filas», lets an earlier step of the path be chosen
  in a small select, and «Combinar» has a tab per input («A (3)», «B (125)»); with nothing tested before it, «Prueba
  los pasos anteriores» with «Probar los anteriores». SALIDA has a tab per output («sí (3)», «no (125)»), its foot
  «probado hace 5 min · 0,2 s»; untested «Sin probar» with «Probar paso», skipped «Saltado: sin filas de entrada»,
  stopped «Parado: la prueba paró en «Si»», failed the reason with «Ir al parámetro» (it opens «Parámetros» with the
  focus in it), and a step changed since its test says «desactualizada» with «Probar paso» above its rows. Moving
  a box or renaming a step ages nothing. A failed step's arrows and its outputs with no arrow have no count. Wherever
  a row's value is shown («Esquema», «Tabla», «Haría esto», a chip, a preview), a choice is its option's name, never
  its id, and in the first three a related record is its title, a box «Sí» or «No», a day «31 dic 2026» and a list its
  values one after another (task 222); «JSON» shows the row as it is. In «Campo · Valor» each value is under its field,
  as wide as the row, and a card's summary says a text with citations by each one's name, never «{{ … }}».
- **«Preguntar», «Avisar» and «Responder»** (F15 P2, `AutomationPeople.tsx`; AU-125, AU-201, AU-202, AU-203): the
  category «Preguntar o avisar» of «+». «Preguntar» shows «Pregunta», «Respuesta» («Sí o no», «Una opción», «Varias
  opciones», «Texto», «Un número», «Una fecha», «Una fila de…», «Un archivo») and «Días de espera»; «Opciones» only with «Una opción» or «Varias opciones», one input per
  option («Opción 1»…) with «Borrar» beside it and «Añadir» below; «Colección» (the collections' select) only with
  «Una fila de…» (AU-222): its options are the rows of it that reach the step, by their titles, as radios in the test
  panel, the Bandeja and «Ejecuciones», at most 50. «Un archivo» is asked only in a chat: under any other trigger
  it is the problem ««Un archivo» solo se puede pedir en una automatización que empieza en «Mensaje de chat»», in a
  test the step fails with «Un archivo solo se pide en una conversación», and in the
  Bandeja and «Ejecuciones» the question has the chat's own control (`AskFile.tsx`): «Subir un archivo…» with «o arrástralo
  aquí» under it, which gives way to the
  upload's progress with the button disabled, and why it failed under them. «Se ejecuta» of «Preguntar» and «Avisar», and «Dónde» of «Avisar»
  («Ordenador y móvil», «Solo ordenador», «Solo móvil») are behind «Añadir opción». A test that reaches a «Preguntar»
  waits: «Registro» says «… · esperando respuesta», and the questions open in a 420 px box on `--surface` with
  `--shadow` just above the bar (the bar's whole width on the phone), never in the Bandeja: the step's name with
  «hasta 18 nov 2026, 09:12» in `--muted`, each question as plain text with its control («Sí» and «No» as buttons,
  the pressed one in `--accent-soft`; radios; checkboxes; a text box; a one-line input for a number, with «Número no
  válido» in 12 px `--muted` while it does not read as one; a date input), then «Enviar» (primary, pressable once every
  question has an answer) and «Sin respuesta» (ghost). A test the server no longer has says «Prueba caducada» in a
  toast. In SALIDA, under the head, the same small block as «Lo que hizo»: «Pregunta» with how it ended («Esperando
  respuesta · hasta …», «Respondida», «Sin respuesta») and its questions; «Avisaría» (or «Avisó») with one line per
  notice, «Archivados 3 · ordenador», the one that groups the rest «y 12 más · ordenador», or «Sin aviso» and «Texto
  vacío» when its text came out empty (its run says «Aviso vacío» where others say «Completada»); «Respuesta» with the
  test's answer whole, wrapped. In «Ejecuciones» a run that waits says «Esperando respuesta · hasta …», not in
  `--bad`. In the Bandeja an automation's question says under its prompt «De «Archivar leídos»» in `--muted`; its
  buttons are what the server says this device may do (`mayAnswer`): without the right, neither its controls nor
  «Descartar», and «Solo desde un dispositivo personal» in `--muted` in their place; a card of a cancelled run says
  «Pregunta cancelada» when answered, an expired one «Pregunta caducada». «Solo desde un dispositivo personal» of
  «Preguntar» and «Reintentar si el modelo falla» of «Agente» (0 when born, 1 or 2) are behind «Añadir opción». Every
  text of these (the question, the options, a notice, the answer, the automation's name) is plain text. So is
  «Esta página» of an «Agente» that starts with «Mensaje de chat» (AU-137, F16 S2c B2): a list of what it may do on the
  chat's page, «Leer sus cifras», «Poner un valor en un control», «Añadir un bloque»; under any other trigger it is the
  problem «Esta página solo existe en un «Agente» que empieza en «Mensaje de chat»». It names no page: the page is the
  trigger's. Behind «Añadir opción» too (F16 S2c, AU-222): «Memoria» of that «Agente», a number from 0 to 20 (10 when
  born), elsewhere the problem ««Memoria» solo existe en un «Agente» que empieza en «Mensaje de chat»»; and «Se ve
  como» of «Responder», «Texto» (born), «Número», «Lista», «Tabla» or «Gráfica». In a page's chat the reply is drawn
  by code with the chat's own components: «Texto» is the model's words with each figure in its slot (the figure keeps
  the rows it is, as the assistant's do), «Número» the big figure, «Lista» and «Tabla» the rows that came in with
  «Respuesta» as their caption, «Gráfica» bars of the two fields its step names. Under «Se ve como: Gráfica» the panel shows
  «Etiqueta» and «Valor», a select each with the fields of the rows that arrive; not chosen they say what is drawn,
  «Primer texto» and «Primer número» (task 185), and a label that is a number (a year) is written with no thousands. A «Preguntar» of the chat's
  run is the chat's own question card, the prompt as plain text, with only its own controls: no «Otra…», «Nueva…»
  or «Más…» («Una fila de…» its rows' titles as pills; «Un archivo» the chat's upload card, the file kept in
  «Archivos» and answered as its row); answered, the turn shows the question with its answer and then what the run said after. On a device
  that may not answer it there is no card.
- **«Avisar» and «Preguntar» as one step** (F15 P2 part C, decision 29; AU-246, AU-247, AU-248): both still sit by
  name in «Preguntar o avisar» of «+», and once on the canvas their first row is **«Acción»**, a select «Avisar /
  Preguntar» like «Colección»'s; changing it keeps the text, «Por dónde», «Dónde» and «Se ejecuta», and the toast
  names what went, as any other action. The first view is only «Acción», the text («Texto» or «Pregunta»), **«Por
  dónde»** and, for «Preguntar», «Respuesta» (with «Opciones» when it has them) and «Días de espera»: three rows for
  «Avisar», five for «Preguntar». «Por dónde» is a row of checkboxes, «Notificación» and «Bandeja», on one line
  (`.auto-many`, wrapping on the phone); the last ticked one is disabled, so one always stays. «Avisar» is born with
  «Notificación», «Preguntar» with both, and only «Preguntar» has a third, **«Llamada»** (D-127), with «Nombre de la
  llamada» in «Añadir opción»; under them, in `--muted`, that the calls are off and where they are turned on. What cannot
  go with a call (a date, several rows, who starts it) is said in `--danger` under what it is about, as it is chosen. In the card's summary they read «Notificación, Bandeja». In SALIDA a notice
  says where it would go, «Archivados 3 · ordenador · Bandeja». An «Avisar» with «Bandeja» leaves a **notice card**
  in the Bandeja: the muted line on top «Aviso» with a bell, its text as the title (plain text, as a question's
  prompt), «De «Archivar leídos»» in `--muted` and one quiet «Descartar»: nothing to answer. **A waiting run's
  questions** show in «Ejecuciones», in the run's detail between its bar and its canvas, in the test's question box
  laid in the flow (no shadow, no higher than a third of the screen, scrolling inside): each step's name with «hasta
  …», each question with its control, «Enviar» and «Sin respuesta»; an answered one says «Respondida» in `--muted`;
  a run this device may not answer shows the questions with «Solo desde un dispositivo personal» and no buttons. One
  answered elsewhere says «Pregunta cerrada» in a toast. The notification of a question opens that run, and on the phone it can be answered there (task 148); a form half typed stays beside it on the desktop.
- **What Boni learns of a cell, on screen** (F15 P2 part B, `LearningCard.tsx`, `connections.ts` `learnedWords`;
  AU-208 to AU-210): under a published cell of an «Agente»'s connections table, after «lo usa», its count from 5
  decisions on, in the same 12 px `--muted`: «18 de 20 aceptadas» with «Preguntar», «12 de 12 sin deshacer» with
  «Sí»; a paused one says «Sí · en pausa». Nothing under a cell whose mode the draft changed: the count is the
  published one's. The same count stands beside «Permiso» of a «Colección» («Crear o modificar» says each action's), and
  on a run's proposal, above its buttons, one 12 px `--muted` line per step: «Has aceptado 18 de las últimas 20 de
  «Analista» en Tareas» (on a card of one row, once opened). In the Bandeja, after the questions, a card per suggestion or pause: its kind on top with the
  lightbulb («Sugerencia», «En pausa»), the cell as its title («Ordenar tareas: Analista en Tareas»), one line («Has
  aceptado 19 de 20 propuestas de «Analista» en Tareas. ¿Quieres que guarde sin preguntar?», «3 seguidas deshechas,
  rechazadas o corregidas»), and its buttons: a suggestion
  [Abrir] (primary) [No], a pause [Quitar pausa] (primary) [Abrir]. «Abrir» opens the step on that cell: scrolled to
  the middle, lit as what Boni points at (`data-boni-lit`), the focus in its select; on the phone too, there to read
  (task 129). «No» and «Quitar pausa» leave a notice with «Deshacer» («Sugerencia rechazada», «Pausa quitada»), and
  Ctrl+Z does the same; undone, the card is back. On a device that
  may not decide (the server's `mayDecide`) no buttons, and «Solo desde un dispositivo personal» in `--muted`. Never a
  button that sets «Sí»; every name on the card is plain text. The Bandeja's count counts these cards too.
- **What «Revisar instrucciones» suggests** (F16 E2, `InstructionsCard.tsx`; AU-211): in the Bandeja, before the
  cells' cards, a card per suggestion: «Sugerencia» with the lightbulb, the automation's name as its title («Leer
  correo»), one line «Acertadas: 14 → 18 de 20» (published, with the change, of the cases repeated), and [Ver el
  cambio] (primary) [No]. «Ver el cambio» opens a modal (`Modal`, 600 px, the whole width on the phone) with «Antes»
  and «Después», each with «Reglas» and «Ejemplos» as lists of one line each («remitente · No leer», «remitente ·
  Tareas», «asunto · títulos»); in «Después» what is added comes first, marked «Nuevo» in 11 px `--accent`; an empty
  list says «Ninguno». A change of a model step's text (AU-211 part 2b) comes first on each side: «Texto de
  «Lectora»» as a heading and the text in a paragraph that keeps its line breaks; in «Después» the new text starts
  with the «de fuera» chip (`run-asked-outside`), since a model wrote it from someone else's mail, and stays so until
  he publishes it; no text says «Ninguno». A suggestion for an «Agente» (part 2b's second PR) has only its text:
  «Texto de «Ordenar»» (the step's name) before and after, the new one «de fuera», and no «Reglas» or «Ejemplos»
  (the server says `mail: false`). When it adds examples (D-118) each side has «Ejemplos de «Ordenar»»: every one whole,
  its day, «Llega» and «Debe guardar» as labels in 12 px `--muted` over plain text that keeps its line breaks, «Nada»
  when nothing is to be saved, the added ones first with «Nuevo». They carry no «de fuera»: code wrote them from what the
  step could already see, and «…» stands for a value it could not. Under them [Aceptar] (primary) [No]. «Aceptar» puts the change in the draft («Cambio en el
  borrador» in a toast) and opens the automation, where he publishes it himself; never a «Sí», never a publish. On a
  device that may not decide only [Ver el cambio], and «Solo desde un dispositivo personal» on the card and in the
  modal. Every sender, subject and title is someone else's text, painted as plain text.
- **«Fijo» or «Expresión»** (F14b F, `AutomationExpr.tsx`, `automations/cite.ts`; AU-20, AU-21): every value of the
  step's view, a parameter's, a field's of «Campo · Valor» and a condition's, ends with «{ }», small, always in
  sight. «{ }» closes every value's row, in one column: beside its control, with the same right edge, size and
  look whatever the value is, and a row of «Campo · Valor» ends with the same trash icon as a condition's; a condition's value has a line of its
  own with its trash beside it, and the trash stays on the value's first line when an expression wraps. Pressed it is in `--accent` and the value is an expression; it keeps what was written as the
  expression's text, and back to «Fijo» leaves the control empty (both undo with Ctrl+Z). Cut, copied and pasted, an expression keeps its
  citations (outside, their source: «{{ $json.titulo }}»), and a click on a chip puts the caret beside it (task 217). An expression is one line
  of text, not monospace, where each citation is a **chip**: a pill in `--accent-soft` with the step's icon (12 px)
  and the field's name («Páginas», «Suma de Páginas»; «Buscar filas en Libros › Título» when another step of the
  path has a field of that name), never the code; the caret steps over it and Backspace takes it whole. A citation of
  a step or a field that is gone is a red chip (`--bad`), its tooltip saying why («Ningún paso se llama «Paso
  borrado»»). A citation typed by hand becomes its chip when the box is left. Each field of ENTRADA's «Esquema» can be
  dragged (the grab cursor; a related row's fields once unfolded): over a value the box takes an `--accent` border;
  dropped on a text it goes in at the caret, on anything else it replaces the value and makes it an expression, and
  the caret stays after it. After a test, under an expression in 12 px `--muted`: «= 201 · con la fila 1 de 128», what
  it gives with the first row of the last test, as plain text; one that cannot be read says why in `--bad`; with no
  test, nothing. A citation alone follows each key with no call to the server; JavaScript (F14c, AU-22, AU-23) is
  the text of its `{{ }}` in the monospace font among the chips, and its line is asked of the server 300 ms after the
  last key, dimmed while it comes, the answer to an older text never covering a newer one. «‹ ›» (12 px, «Fila
  anterior», «Fila siguiente», off at the ends) go through the rows that reach the step. A step before not tested
  says «Sin probar: prueba antes «…»»; a failure says its line and message («El código falló en la línea 1: …»), and
  an expression too long says its length and the limit before any test, all in `--bad` and as plain text. Typing
  `{{` in a fixed text makes it an expression, the caret where it was.
- **«Código»** (F14c P2, `AutomationCode.tsx`, `CodeEditor.tsx`, `automations/code.ts`; AU-30 to AU-36): in «Añadir
  paso» under «Transformar» with the `Braces` icon (and found by «código»), born named «Código». Its view: «Se
  ejecuta» as two pills side by side, «Una vez con todas las filas» first and on by default, «Una vez por fila»
  (radios; the one on in `--accent`); then the code, a CodeMirror 6 editor loaded the first time one opens (an empty
  120 px box while it loads), from 120 to 420 px high and then scrolling, in the monospace font with 20 px lines and
  line numbers in a `--surface` gutter, its colours the app's own (`--bg` and `--text`, the selection in
  `--accent-soft`, `--line-strong` for its border, a 2 px `--accent` outline when focused), with
  `return $input.all();` as its hint. What it completes is the core's `completions`: the steps before by name inside
  `$('`, the connected collections inside `$col('`, the fields after `$json.`, `$input.first().` and
  `$('Paso').first().`, each written by its key and shown by its name. A field of ENTRADA dragged into the editor is
  written by its key where it is let go, a caret showing where while it is dragged: `$json.importe` (`$('Paso').item.importe`
  for a step before) once per row, `$input.first().importe` (`$('Paso').first().importe`) once for all, and the key
  alone right after a dot (a key that is not a name, in brackets in the dot's place: `fila["nombre completo"]`); a
  read-only editor takes no drop. Each problem of validation with a place is
  underlined where it is (an error in `--bad`, a warning in `--warn`) with its words on hover; under the editor in
  12 px `--muted` «1.234 de 20.000 caracteres», and below it what has no place (too long) in `--bad`. A collection
  cited and not connected: a notice «Conecta «Categorías» a este paso» with «Conectar» (small button), once per
  collection; it connects it to read only. A collection cited by a name it had when the version that runs was
  published and no longer has (AU-192, F14d P3b) is underlined and says, in a notice of the same kind, «Lecturas» es el
  nombre de antes: la colección ahora se llama «Libros», with «Cambiar a «Libros»» (small button), which rewrites every
  `$col('Lecturas')` of that code and nothing else; the phone and a version looked at show the notice with no button.
  While the code is empty, or has an error, «Probar paso» cannot be pressed
  and says why in `--muted` («Escribe el código para probarlo», «Corrige lo marcado en el código para probarlo»); a
  warning never stops it. In the ENTRADA of a «Código» each field's header says its name and its key, «Importe · importe» (the one
  place outside an expression where a key is seen). Keyboard: Tab indents, Escape first
  closes the completion list and stays in the editor (the view's Escape goes on only when the editor did not use
  it). Under the SALIDA, «Consola», a `<details>` folded while empty («nada escrito») and open when something was
  written: up to 240 px of lines in the monospace font at 12 px, each as plain text with «línea 7» and, per row,
  «fila 3» at its right in `--muted`, a warning in `--warn` and an error in `--bad`, and «y 340 líneas más» when the
  box cut them. A failure says its line and message under the output and marks that line in the editor. On the
  phone, the editor is read only (AU-74).
- **A «Código»'s connections** (F14c P3, `AutomationConnections.tsx`, `automations/connections.ts`; AU-40 to AU-44,
  AU-176 to AU-181, AU-189): in its view, «Conexiones», a table with one row per collection (its name as the row's
  head), «Leer» always «Sí» with its limits («Sí · con filtro», «Sí · 4 campos · hasta 200 filas»), and «Crear»,
  «Modificar», «Eliminar» each a small select «No / Preguntar / Sí», with «lo usa» or «sin usar» under it in 12 px
  `--muted`; «Desconectar» (ghost, small) at the row's end. A cell the code uses and does not allow is `--bad`, with a
  notice under the table «Permite modificar en «Gastos»» and «Permitir» (small button), which sets «Preguntar», never
  «Sí». Under it, one `<details>` per connection, «Límites de «Gastos»»: the views' filter editor, the fields as
  checkboxes, and a number «Límite de filas» (empty: no limit). Where the table is narrower than 640 px (the step's view between «Entrada» and «Salida»), each
  collection takes two lines, its name with «Desconectar» and under them its four cells, so nothing scrolls out of
  sight (task 251). Last, the sentence in `--muted` («Puede leer Libros (con
  filtro) y Autores. No puede crear, modificar ni eliminar nada.»). On the canvas, under the card, one chip per
  connection hanging from a dotted line: the collection's name and its words in `--muted` («Lee y modifica · pregunta
  antes»; a removal with «Sí» says «sin preguntar»): the chip says what the cell allows, «Haría esto» what the engine
  would do (it asks when the policy asks, whatever the cell says). A step that changes data, «Colección» or «Código»,
  has its mark
  first among its labels in its own colour («Modifica Gastos», «Cambia Gastos y Notas»). In SALIDA, «Haría esto»
  above «Consola», a `<details>` open after a test: one line per collection and action («Modificaría 3000 filas en
  Gastos»), «Al ejecutarse, preguntaría antes de guardar» when it would ask, then the first 100 rows as «Haría esto»
  shows them and «y 2900 filas más». On the phone the selects are disabled and there is no «Permitir» or
  «Desconectar» (AU-74).
- **«Agente»** (F15 P1, `AutomationStepView.tsx`, `AutomationConnections.tsx`, `automations/connections.ts`; AU-41,
  AU-48, AU-50, AU-52, AU-54, AU-166, AU-196, AU-199, AU-200): in «Añadir paso» under «Usar IA» with the `Bot` icon.
  Its view shows six rows in this order: «Instrucciones», «Modelo», «Conexiones», «Lecturas», «Respuesta», «Se
  ejecuta»; «Las hace este código» adds «Código» under «Lecturas», the editor of a «Código» (its marks, what it
  completes, «Ln», the button that connects what it cites); empty or wrong, «Probar paso» waits. Nothing about a
  model's keys or settings. «Respuesta» as «Campos» asks each field's «Nombre», «Tipo» and «Para qué es», and
  «Opciones», one input per option, only for the type «Opciones». «Herramientas de código» (`AutomationTools.tsx`,
  AU-58) is behind «Añadir opción»: a list of `<details>`, each summed up by its name and its inputs in `--muted`
  («contar_tareas · 1 entrada», «Herramienta sin nombre · sin entradas»), opened over «Nombre» (what is wrong with it
  under it in `--bad`), one row per input (name, type, a remove icon button), «Añadir entrada», its code in the same
  editor and «Borrar»; «Añadir herramienta» under the list, up to 8, and «Añadir de «Funciones»» when he has any (AU-147): one of those says «Funciones» in its line, opens to be read and is only taken away here. «Modelo» is a closed select, the same in an «Agente» and in the readers, asked by the
  step's kind of call (§5.16, AU-238): first «El de la cuenta · claude-…» (the account's row of that kind, by the
  model's name without the provider; in the «Revisora», the one that reviews, AU-245), then an optgroup «Etiquetas» (each «Barato · m-ejemplo», or disabled with
  «Sin modelo» or «Caducada», AU-241) and an optgroup «Modelos» (the models offered for that kind); a choice no
  longer offered reads «… · no disponible». «Conexiones» is the «Código»'s table with «Leer» a select «No / Sí», each cell's limits under
  its select in 12 px `--muted` («hasta 20», «1 campo · hasta 5»), and «Conectar» (ghost, small, a menu of the
  collections a model may read and the step does not hold: never a private one) under the table. A write cell taken out
  of «No» is born «hasta 20» and with every field of the collection («5 campos · hasta 20»); one that may write none says
  «ningún campo». Each `<details>` «Límites de «Tareas»» has one section per action that is not «No», its
  name as a small heading: «Leer» with the three of reading, «Crear» with the fields, «Modificar» with «Solo estas
  filas» and the fields, «Eliminar» with «Solo estas filas», and each write with a number «Como mucho». The fields are a
  list, one per row: the field's name and a select «No lo escribe / Decidido por un modelo / Expresión / Fijo»; a «Fijo»
  is followed by its value painted by the field's type, an «Expresión» by the expression's box with its value at the
  tested row under it, and one the model decides by a line «Para qué es». A day, an hour or both have the browser's
  field for it, a box made «Fijo» starts at «no», and one left blank under «Modificar» says what it does, in the place
  of an expression's line: «Deja «Día» vacío» (task 249). With every field fixed the cell says «2 campos fijos». What was written
  stays from «Fijo» to «Expresión». Each is under its field and select, with the whole width. The chip on the canvas says «decidido por un modelo» on what it may write («Lee y
  crea · pregunta antes · decidido por un modelo»); the sentence says what it reads and, per mode, what it may write
  («Puede leer Gastos (con filtro) y Autores, y proponer filas nuevas en Notas (como mucho 20), lo que decida la IA.
  No puede modificar ni eliminar nada.»: a «Sí» cell says «crear filas en», a «Preguntar» one «proponer filas nuevas
  / cambios / eliminaciones en», AU-200); who decides what it reads when that is not the same («Lee lo que hace su código
  en Tareas.», or «Lee lo que decida la IA en Tareas.» of one that writes nothing); and the fields with a fixed value («Valor fijo en Tareas: Día y Hecha.»). Under «Se ejecuta»'s select, one line in 12 px `--muted`: the rows of the
  last test and the run's cap of model calls («Llegaron 101 filas en la última prueba · hasta 100 llamadas a modelos por
  ejecución»; before a test, the cap alone), `--bad` when «Una vez por fila» needs more calls than the cap (AU-55,
  AU-206). In SALIDA, «Lo que hizo» above the answer: a small heading, its cost in `--muted` («2 rondas · 3 llamadas
  al modelo · claude-… · 3,6 s», and «recortó 2 textos» when it cut long texts; a reader's step says only this line,
  AU-57; a model that answered for the step's own has «(en lugar de …: why)» after its name, A-54),
  then each unit (with «Una vez por fila», «Fila 3» as a 13 px heading) with its lines as a list; at most 20 units,
  then «y 4980 filas más». Every line is plain text. In «Publicar», «Lo que podrá hacer» adds «· decidido por un modelo · como
  mucho 20» to the line. On the phone everything is disabled and there is no «Conectar» (AU-74);
  the code and the tools open to read.
- **The four that read a text** (AU-57): «Extraer datos» (`TextSearch`), «Clasificar» (`Tags`), «Resumir» (`AlignLeft`)
  and «Escribir texto» (`PenLine`), under «Usar IA» after «Agente». Each shows only its own: «Texto» or «Instrucciones»,
  «Modelo», and «Campos» (as an «Agente»'s) or «Opciones» (one input each); «Largo» of «Resumir» and «Reintentar si el
  modelo falla» are behind «Añadir opción». No connections.
- **«Leer correo»'s steps** (F16 E2, `AutomationMail.tsx`, `automations/mail.ts`; AU-249, AU-250, AU-253, AU-197):
  Boni's pieces show only their table's parameters; «Argumentos» and «Por qué» are rows only when they hold a value,
  and «Se ejecuta» is never a row, an option nor a label on their cards. Icons: `Mail` for «Llega un correo», `UserCheck`
  «Regla del remitente», `CalendarPlus` «Leer invitación», `ScanText` «Lectora», `FoldVertical` «Plegar hilo», `Scale`
  «Decisora», `TextCursorInput` «Rellenadora», `Link` «Buscar relaciones», `FilePlus` «Crear en la elegida».
  «Llega un correo» says «Tope» first, one line in `--muted`: «150 llamadas al día · 20 por remitente · 500 en cola»,
  with nothing to change (it is in the code); in one of his own, without the queue, which only «Leer correo» has. «Reglas» is a table «Remitente | Qué hacer | Colección», a text box, a
  select «No leer / A una colección» and a select of the «Decisora»'s collections (disabled under «No leer», «—» when
  none); a row is born «No leer»; «Borrar» at the row's end and «Añadir» under the table, up to 500; «Sin reglas» when
  empty. «Indicaciones» is a text box (72 px high, it grows by hand). «Ejemplos» (an option) is a list of pairs: «Correo» with the
  «de fuera» pill beside its name, and «Debe dar», each a plain text box, «Borrar» under the pair and «Añadir» under the
  list, up to 20. «Crear en la elegida» shows «Colecciones», the connections table with one column, «Crear» («No /
  Preguntar / Sí»), one row per collection of the «Decisora» (a collection with no cell reads «No»); under a published
  cell the count of his answers («18 de 20 aceptadas»), and under a «Sí» with «Solo conocidos» on, «Solo conocidos». No
  «Leer», no «Conectar» nor «Desconectar»; «No» takes the cell away. On the phone everything is disabled and there is no
  «Añadir» nor «Borrar» (AU-74).
- **«Ejemplos» of an «Agente»** (task 187, AU-211, D-118; `AgentExamples` in `AutomationMail.tsx`): an option, behind
  «Añadir opción», with the list of «Leer correo»'s «Ejemplos»: each one its «Día» (a date field), «Llega» and «Debe
  guardar» (plain text boxes; empty, the placeholder «Nada»), «Borrar» under it and «Añadir» under the list, up to 5. No
  «de fuera» pill and no «{ }»: they are the owner's fixed text.
- **The steps of Boni's other three** (task 130, AU-127; `automations/boni.ts`, `AutomationMail.tsx` `BoniCap`): each
  panel shows only what its step lets change, nothing else: «Cuando tus decisiones lo piden» «Cada cuántas decisiones» (a
  number, 10 to 500), «Medir repitiendo» «Cuántos casos repite» (up to 20), «Avisar», a step as anyone's, the notice's «Texto» with «Acción» and «Por dónde». A step whose
  cap is in the code says it first in «Tope», one line in `--muted` as «Llega un correo»'s («45 llamadas al día», «1
  sugerencia al día», «1 aviso al mes»). One with neither says «Nada que cambiar» in `--muted`. What a step hands to the
  next is never a row. A number out of its range marks its row and its card as it is typed and says the range («Un número
  entero de 10 a 500»). «Duplicar» on one of Boni's keeps its steps' cards, in red as any step with a problem, each saying
  «Este paso solo funciona en la automatización de Boni», and a toast counts them («9 pasos de Boni no funcionan en la
  copia»). The copy is his: no «De: Boni», off, never published, and it can be deleted.
- **The map** («Mapa», F8; dbt's and Dagster's lineage, Home Assistant's «Related» and Grafana's node graph as
  references): everything that brings, starts, reads and writes the account's data, computed by the server
  (`apps/server/src/boniMap.ts`, A-16) and never placed by hand: React Flow, dagre left to right (who acts, you, an
  assistant or the conversation, on the left with what they write, what they read coming back to them; where things come in
  first, where they end last; columns 150 px apart so an arrow's words fit between them), dots in `--line-strong`,
  the canvas taking the window's height. A card per node, 212 px: the mail connector («Correo · Conector», dashed), a
  collection («Tarea · 128 elementos», in `--surface`), a published automation (F14d P3b, AU-47: an `--accent` border, a lightning icon, its name, «De Boni» on one of
  Boni's, «Disparado por el usuario ·
  Programada · versión 2» and «4 ejecuciones» of the period; off, dimmed and tagged «Apagada»; «lee» and «escribe»
  arrows to each collection of the version that runs; «Abrir» in its panel opens it in its editor; a draft never
  published is never on the map; a chevron unfolds its steps, task 300),
  Boni's own work that is no automation («Conversación», `--accent`), **the Bandeja** («Bandeja ·
  3 esperan»: what an automation or the conversation proposes waits there), «Tú» («Desde tus apps»), an
  assistant («Asistente · claude-ejemplo · Por el MCP»), a page, and **«Dispositivos»** («Dispositivos · 3 avisos»,
  dashed, two devices as its icon: where what Boni tells arrives; it is drawn only when an automation has an «Avisar», when
  one or the conversation told something in the period, or for a run that told; nothing comes out of it). An
  arrow per verb, its words in a pill:
  «trae · 42»,
  «pone en marcha · 42», «lee», «escribe · 61», «propone · 12» (dashed, into the Bandeja), «aceptadas · 7» (out of it,
  to each collection), «decides · 11» (yours, in it), «tus decisiones · 11» (to «Revisar instrucciones»), «mejora»,
  «muestra», «avisa · 3» (from an automation's «Avisar», or from the conversation, to «Dispositivos»: the notices of the
  period, «avisa» alone when there were none; it changes no data, so «Solo lo que escribe» takes it away); one that carries a mail's words with a small mail in its words and a dotted line («Lleva texto de fuera»
  on hover; a colour of its own until task 91, read as something lit), its words keeping the mark when lit; one going
  back, right to
  left (what you or the conversation read, a lesson to an earlier automation), says its words only when it is lit, so they
  never cover a card's name. The Bandeja is crossed, not
  counted: «Profundidad: 1» of Evento shows the Bandeja and, in the same step, the automations that propose into Evento (not
  those that propose elsewhere), each «propone» with what went to Evento (not its total), so «who writes in Evento»
  still reads «Leer correo (propone · 3)»; «Profundidad: Todo» of the mail goes Correo → Correos → Leer correo →
  Bandeja → Tarea, Evento and → Revisar instrucciones → Leer correo. «decides» counts your decisions, not what Boni accepted alone;
  «tus decisiones» only those on the mail's proposals (the reviewer learns from nothing else), and the lens
  goes from the Bandeja to the reviewer only from «Leer correo». What you moved to another collection as you
  accepted it counts where it went. Without a centre
  it shows everything joined to something (a node alone says nothing), pages only with «Con páginas». Over it, one
  bar: **«Buscar en el mapa»** (by name; Enter takes the first) puts a node **in the centre**, then a chip «En el
  centro · Tarea ×» and **«Profundidad»**, one slider (140 px) from 1 to as deep as the centre reaches, its value said
  beside it, the deepest as «5 (máx.)» (arrows back and forth at once, dbt's `+model+`; task 90, 2026-11-06: a single
  slider, instead of «Antes» and «Después»; task 91: the number with a maximum; a depth saved by «Antes»
  is read as one);
  **«Agrupar»** (Sin agrupar; Por disparador, frames «Llega a Correos», «Disparado por el usuario», «De Boni», and an automation's by its trigger's name, «Varios disparadores» when its triggers are of several types (task 311); Por
  automatización, every one unfolded into its steps; Por colección, a frame for each collection that holds others; Por paquete,
  «Correo» round its connector, collection and automations); **«Filtros»** (Solo con IA, Solo lo que escribe, Solo
  lo encendido, Solo lo que pasó, an arrow with a number in the period; Con páginas), with a count on the button when
  any is on; and the period (7 días | 30 días). The lenses, the
  grouping and the period are kept on the device; «Automatizaciones»' own filter and search take automations off the map too.
  Hovering a card lights its arrows and quiets the rest; a click shows its panel docked on the right (300 px; a sheet
  at the bottom on the phone): its name and kind, its numbers («7 propuestas · 4 aceptadas», «21 llamadas a
  modelos», its models), **«Entra»** and **«Sale»** (each arrow's other end as a link that chooses it, with its verb
  and number), and «Poner en el centro», «Ver los pasos» / «Plegar los pasos» on an automation and «Abrir» (primary: an automation's
  editor, a collection's page, a page, the conversation); a double click opens it; the right button gives the same as a menu.
  A box chosen out of view is brought to the middle. An unfolded automation is a frame with its steps inside, laid out as
  its editor lays them out, **from what starts it** (a first box with ⚡, «Llega a Correos» and what it brings,
  «Correo · Texto», as the editor's trigger), its arrows leaving from the steps that make them; each step by the name the editor gives it («Lectora»,
  «Crear», «Regla del remitente»: never a tool's id), what it does in one line in its tooltip («Elige la colección; si
  duda, te pregunta en la Bandeja.»), and a model's step with its calls and their cost in the period («42 llamadas ·
  0,21 US$», also when its model is not known). A lane's name over its column is cut with «…» to its lane's width,
  the whole in its tooltip, so two lanes' names never overlap. **An unfolded automation** (task 300,
  `automations/onMap.ts`) is the same frame: its steps downwards in the order they run, 34 px between them, the branches
  of a step side by side in the order of its outputs, each arrow with its output's name («sí», «no», a rule's); a step
  is the flow's card with its type's icon and its name, the collection under it when the name does not say it,
  «Apagado» when it is off, its edge in `--accent` when it asks a model and dashed when it does not. Every box sits above every arrow, and an arrow's words
  show only where they cover no box and no other words: the rest when one of its ends is pointed at (a run's way
  too). What carries a mail's words has a small mail in its words («Lleva texto de fuera» on hover), never a colour of
  its own (task 91: the owner read the pink arrows as something lit). Under the map, on the right, whose numbers they are:
  «Las cifras son de los últimos 7 días» and, with a run on it, «En naranja, lo de esta ejecución» in `--c2` (beside a
  box's panel, never over it; on the phone, away while the panel is open, and under the map when a run's card stands
  above it). A click
  on a step opens its own panel: its name, «Paso de «Leer correo»», what it does, its model and «42 llamadas · 0,21 US$
  en 7 días». The map fits what it shows whenever its
  boxes move, never on a hover, and holds still while one of them is pressed: a fit under way stops, and goes on a
  moment after it is let go, so the press always opens what it was made on (task 337, `useHeldStill.ts`; the same in the
  diagram of «Mis datos», task 339). A canvas the person drags meanwhile stays
  where they leave it.
  **«Ver en el mapa»** (I-25), in the right-click menus of a collection, a page, a row,
  a block over a collection and an automation, opens it with that in the centre and its panel open. A block (a number, bars,
  a chart, a table, or a «Control» some block reads; §4.6 point 7) goes in the centre itself: a card with its kind's
  icon (a hash, bars, a table, sliders), its title (or its kind, «Cifra», when it has none) and its page's name under
  it, and before it the values that control it («controla»), the collection it paints («muestra») and who writes there;
  blocks are drawn only around one of their page in the centre, and «Abrir» on one opens its page (an Inbox card's menu has
  «Abrir propuesta» and «Recorrido»; text chosen in the card keeps the browser's own menu); a page put in the centre shows the pages while it is there; what the map does not have
  (a page none of whose blocks shows a collection) says «No sale en el mapa» and opens it whole, and an automation
  never published, or deleted meanwhile, «No sale en el mapa: sin publicar o eliminada». **A run's
  «Recorrido» is the map** (I-25, task 90; decided 2026-11-06: with the map, a separate route view makes no
  sense): from the Registro, an Inbox card's menu, a proposal's page and a turn of the conversation, the run is
  drawn on it, its whole way on the map whatever the depth, over the version of its automation it ran (an earlier one when
  it changed since): its automation unfolded from what started it, each step with what came of it («Hecho», «Propuesto», «No se
  ejecutó», «Parado: una regla de seguridad lo impide») and, in orange, its own calls and their cost («Hecho · 1
  llamada · 0,0021 US$»; the period's numbers leave the step while a run is on it), what did not run faded; **its way in
  orange** (`--c2`), from the mail's connector through the collection, what started the automation, each step that did
  something and, between two of them, the shortest way along the canvas's arrows (never another lane's: task 91, «se
  activan para todas las líneas»), the Bandeja after the step that proposed and the collection after it (what the
  run only read is not on its way). **A light goes along it again and again** (task 91: «una animación constante… de
  forma lenta… desde principio a fin»): each box and arrow glows in its turn, 0.7 s apart, the cycle as long as the
  way plus three steps, and the arrows' dashes move slowly (2.6 s); still when the system asks for less motion; the
  rest quiet. **What came out of each box**, in its panel, under «En esta ejecución» in an orange frame (task 91: «en
  la tarea, los datos de la fila generada; en la bandeja, esa tarjeta generada; dentro de algún paso, lo que ha enviado
  al siguiente paso de forma legible»): the mail (its subject and first fields) on the connector, the collection and
  the trigger; a step's line, its calls and cost, and what it gave the next one, said as a person reads it (a list as
  its items by title, a record as its fields by name, «Eligió: Gestiones», a day as «23 oct 2026», never JSON); the
  proposal a «Crear» made; the Bandeja's card for each proposal with its fields and what became of it; a
  collection's record as it was saved, its fields by name, or «espera en la Bandeja». A model's words stay text. A card
  over the top left corner, **«Explicación»** (task 91, formerly «Por dónde fue»), with «×» to hide it (kept hidden on
  the device; a chip «Explicación» brings it back, and the map fits below it while it is there), tells it in words («Empezó con «Reunión con secretaría el
  jueves» (Correos)», «Leer correo (v3) · 20 oct, 11:05», «Propuso «Preparar la reunión» · aceptada», «Escribió
  «Café» en Gastos»; three of each, then «y 2 más»), with one that stopped says so there in `--bad`, «Se paró en «Leer»: el modelo no respondió» («Se paró antes del primer
  paso: …» when nothing ran), and one opened from the conversation has «Volver a la conversación», as `Esc` does (task
  222); with **«Detalles»** (each step in the Registro's words and what it
  does, what a model answered, «Leyó», «Decisiones», «Modelos»; «Menos» folds it) and «Copiar»; and a chip «Ejecución · 6 nov,
  00:52 ×» that takes both away. **«¿De dónde viene?»**, in a
  row's right-click menu (not in Boni's own collections), asks the server who made the record: one an automation or the
  conversation proposed or wrote opens the map with that run drawn on it and the card titled «¿De dónde viene
  «Pedro Páramo»?»: the mail it started with, the run, «Lo propuso como «Pedro Páramo»» (and «y propuso 1 más»), and
  the «Aceptar» («Lo aceptaste · 20 oct, 13:30», or «Boni lo aceptó solo»); a run is drawn where the server says it
  belongs (its automation, the conversation, the Bandeja for an «Aceptar»; one of when the automation was a flow, that
  automation, folded); one
  written by hand, by an assistant, by an import or by the connector says so in a notice («Lo escribiste tú, en
  portatil, el 21 oct, 19:45»), with no map.
  **An automation's run on it** (task 300, `AutomationOnMap.tsx`): from «Ver en el mapa» in its bar in «Ejecuciones»
  (not for a test, nor one whose steps were let go) and from «¿De dónde viene?». The same map, orange and light:
  under each step how it ended and its rows («Completado · 128 → 3», «Saltado» and «No llegó» faded, «Falló» in
  `--bad`), every branch its rows went by, and the boxes in the direction of its way, whatever else joins them. The card
  «Explicación» has the words of «Ejecuciones» (when, who with which version, how it ended, what it did, what became of
  its proposal; in `--bad` where it failed and why), «Detalles» (the tree of «Ver cada paso»; a step pressed is chosen on
  the map) and «Abrir la ejecución». On the phone the map opens on its steps, the rest a finger away. «En esta ejecución», in a step's panel, has its line of that tree, why it failed and
  its rows in a table, asked when it is chosen; in a collection's, what it got; in the Bandeja's, where the proposal is.
- **A run drawn in the conversation** (task 92; decided 2026-11-06: the map view is drawn simply inside the chat, and its
  options are reached through an enlarge button): the reply
  component «run» (the planner gives it a run that `entities.origin` or `inbox.pending` named) draws its way as the
  map does, in a row that wraps: the mail's connector, the collection with «Reunión con secretaría el jueves», the automation
  with what came of it, the Bandeja with «Preparar la reunión» · aceptada, the collection where it went, each box in
  orange with an arrow before it and the same light going along them again and again (a proposal still waiting: the
  collection it would go to, dashed and still, «espera en la Bandeja»; words from a mail or a model dotted underneath,
  «Viene de fuera» on hover); «Ampliar» under it opens the map with the run on it. Only a run a tool gave is drawn,
  never an id a model wrote. Its names are the map's; who proposed something is said by its name («lo propuso Leer
  correo»), never by a code.
- **A run in the Registro** (task 90, I-27): in words only, with no drawing of its own (its drawing is the map's,
  «Recorrido»): «Recorrido» and «Copiar» on top, the request, then each step by the name the editor and the map give
  it, with the words of the request it took («Buscar «informe»»), what came of it («Hecho», «Propuesto», «No se
  ejecutó», «No llegó», «Acaba aquí», «Parado: una regla de seguridad lo impide», «Parado: lo paraste tú») and what it
  does in one muted line; a model's answer folded under its step, as text; then «Leyó», «Hizo», «Propuso»,
  «Decisiones» and «Modelos» («Planificador · m-ejemplo · 1200 → 80 · 0,004 US$», and «· en lugar de m-elegido: la
  cuenta del proveedor no tiene saldo» when it answered for the chosen one, A-54; the chat says it too, as a line of
  the turn's notices, also when the conversation is opened again; the same model through two connections says
  «(OpenRouter)» on that one). No tool id, `$` reference or
  rule code on screen: «Copiar» alone adds the code after why it stopped («(P2-untrusted-destination)»), to fix it,
  with each step's line of what it does under it and the run's own status in words on its first line. A stop says
  why in words: «una regla de seguridad lo impide» (the policy's rules and what a model may read), «se llegó al límite
  de gasto de hoy», «se llegó a un límite de la petición», «lo paraste tú», «un fallo al hacerlo».
- **Ajustes → Escritorio, «Las apps de este ordenador»** (2026-12-23, task 232, A-52; its first row, only in the desktop
  app installed as a package): the versions here, «al día con tu servidor». Older than the server's: «Versión nueva: Boni … ·
  Boni Calendar …», what will happen in one muted sentence (GitHub, the password once, they open again by themselves) and
  «Actualizar» as the primary; both apps go at once. While it goes, that sentence is the step («Descargando… 45 %»,
  «Instalando. Escribe tu contraseña en la ventana del sistema.»); an error is said under the row and the button stays.
  The password's window could not show (D-174, 2026-12-31): the sentence says that Boni asks again and to close any
  open menu if it is not seen; when it gives up, the error says that it never showed, or that the system has nothing to ask with, and
  that trying again downloads nothing. With Boni behind another program, a system notice says it too and opens this row.
  A Boni that a version before 0.4.122 opened after its update cannot ask at all: pressed, the error says at once to close
  it («Salir» in the tray) and open it, and nothing is downloaded.
  Installed, Boni starts again at once; with something typed that is saved nowhere, the sentence says so and the button is
  «Reiniciar ahora». Closing Ajustes does not stop it: opened again it shows the step, and closed, how it ended is a
  notice. A notice says once per version and window that there is one, with «Ver»; it never updates by itself, and there
  is no undo: an app is replaced by the next version.
- **Ajustes → Servidor** (2026-12-23, task 230, A-51; only linked to a server): first row, «Versión 0.8.131», under
  it muted «Es la última publicada · mirado el …», and «Buscar ahora». A newer one is a second row, «Hay una versión
  nueva: …», with the field «Código de 6 cifras» (`.server-code`: numeric keyboard, `one-time-code`, takes a pasted «123
  456») and «Actualizar» as the primary; while its tests run or if they failed, the row says so and has neither. Below,
  closed, «Qué necesita» (its changelog's «Needs:» as plain text, never Markdown). A wrong code is said right under that
  row and goes as soon as he types; it is never kept. While it installs, one row takes the place of both, `role=status`:
  «Actualizando a la …» and the step in words; the seconds without an answer are part of it, not an error. At the end one
  sentence stays (`.server-ended`): updated, muted, or in `--bad` back to the one before and why. Without the piece beside
  the server, one muted sentence says it is updated by hand. On the phone, the same rows in one column. Last, closed,
  **«Medidas»** (2026-12-24, task 247, A-56; only when the server says it has them): asked when it is opened, five short
  lists. «Qué falló · 14 días» (task 355, A-53): what fails still first, then the newest, six in all and «Ver más» for the rest, each in three lines: the thing as
  its notice names it («Los avisos en el móvil»), muted «30 dic, 16:32 · volvió: 30 dic, 16:46» (in `--bad` «Falla desde: …»
  while it fails) and, muted, why; with none, «Sin fallos desde: …». «Lentitud · 14 días»: «Servidor parado» and «Tardó de más», one line per thing whatever the day, the worst first,
  its name (a route or a function of the code in monospace, a word for the few that have one: «Guardar», «Copia diaria»)
  and muted «12 veces · hasta 1,7 s · 4 mar, 11:00»; with none, «Nada lento desde: …». «Copias · 14» (task 259, A-58):
  one line for each that would not come back, its day and in `--bad` «Faltan 3 archivos» or «No se puede abrir»; the rest
  in one muted line, «Se recuperan enteras: 13 · la última, 24 dic 2026», and «Por comprobar: 2» while they are opened. «Espacio · 412 MB»: the eight that
  take most as the bars of «Mis datos», the rest in «Otras». «Planes de los turnos» is the assistant's; the automations'
  runs are in «Índices, búsqueda y ejecuciones» (task 249). «Turnos · 90 días»: by engine, the old one by its reason's code.
- **Ajustes → Modelos** (again its place, 2026-11-06: the tab «Modelos» of «Flujos», task 59b, is gone with its declared
  canvas; what every model does and costs is on the map's automations and steps, `docs/sistema.md` §4.4; without uses since
  task 154, `docs/automatizaciones.md` §5.16): what configures the models, top to bottom. «Añadir modelo» beside the
  tab's title. Every box of Ajustes starts its text `--box-pad` (14 px) in and is `--box-gap` (18 px) from the next (a
  row's grip is in that margin). **«De la cuenta»**: one bordered row per kind of call («Agente», «Lectura», and «Decisión» only
  when a decision model is there), each its kind's name, the model or tag it holds and the model that answers
  («Barato · deepseek-v4.1-flash», «Del servidor · claude-…», or «Sin modelo» in `--bad`), and «Cambiar · Agente»;
  «Cambiar» opens under the row a select of what is valid for that kind (the same optgroups as a step's «Modelo»,
  with «Del servidor» first) and, muted, how many follow the row («La usan 6 automatizaciones»), with «Guardar» and
  «Cancelar». While a provider refuses the account and another admitted model answers (task 133, A-54), one muted
  sentence under the row says which, until when and why («Contesta deepseek-v4.1-flash hasta que Anthropic (directa)
  vuelva a aceptar la cuenta: la cuenta del proveedor no tiene saldo.»); the row keeps the chosen one, and nothing is
  pressed. **The list** («Modelos cargados»): one row per model in his order, each with a grip (drag a row onto
  another to move it) and a button that is the row: the model's name without its provider, its connection, the
  route's privacy pill (as before: `--good` «No guarda tus datos», muted «Borra lo que recibe en 30 días», `--bad`
  «Puede guardar tus datos»), its tags as small pills, the evaluation («22 de 24», with «Caducada» or «Parcial», or
  muted «Sin evaluar»; one that could not connect is «Fallida», or «22 de 24 · La última falló», never a count of 0)
  and this month's €; a menu «Mover» with «Subir» and «Bajar» at the right, with more than one of his. The server's models
  close the list as «Del servidor»: no grip, no tags, never removed. With none, «Sin modelos: el agente está
  apagado.» A click opens the model in place of the list (on the tab's own edges; Esc or its «‹», «Volver», goes back to the list, not out of
  Ajustes): its name, its connection and route with the pill; «Etiquetas» (each pill with an ×, and a field that
  offers his tags or takes a new name, «Añadir etiqueta»; up to 20, 24 characters; one it has already says «Ya tiene la etiqueta «Barato»»); «Evaluación» (the result, its
  date and cost, «Ver los casos» by part, «Agente · 14 de 15», «Lectura · 8 de 9», each case's text and a failed
  one followed by who failed and what, from fixed codes only, I-40; and «Evaluar», one model alone, the button busy
  while it runs, and why under it when it is refused); «Se usa en» (the rows it answers, «De la cuenta · Lectura», «3 automatizaciones», «2 conversaciones», or
  «Ningún sitio»); its month's €; and «Quitar». «Quitar», and a tag taken off or a key removed that leaves something
  in use without a model, asks first in place with where it is used («Se usa en 3 automatizaciones y en «De la cuenta
  · Lectura».», «Barato se queda sin modelo. La usan 2 automatizaciones.», the count left out when none uses it) and «Quitar» / «Cancelar». Removed, «Modelo quitado» offers «Deshacer», which brings it back with its tags, its place
  and the rows «De la cuenta» it had. A field opened in place («Poner tu clave», the budget) takes the cursor, and
  «Cancelar» gives it back to its button (task 225). «Añadir modelo» opens the finder as before
  (search; first «Claude, con tu clave de Anthropic», the newest Claude of each size with its price and «Anthropic
  (directa) · Borra lo que recibe en 30 días», there also when OpenRouter's list cannot be read, D-122; then «Por
  OpenRouter», its models some provider serves keeping nothing, a box each with its name, price
  per million tokens and providers; each group cheapest first; readers only those that answer a fixed form) and, the model picked, «Añadir»: it
  enters at the end «Sin evaluar», asking for its connection's key in «Claves» when missing. On the phone and on a
  shared device the page only reads: no grip, no «Mover», «Cambiar», «Quitar», «Evaluar», «Añadir modelo» nor tag
  field, and a muted «Solo lectura en este dispositivo» (AU-243). **«Chat»** (task 420, D-176), under «De la cuenta»: one
  switch, «Mirar tus datos antes de contestar», on until he turns it off, with what he gains and what he loses under it in
  muted text, both in the same breath; seen but not moved on the phone and on a shared device, and not there with a server
  from before. **«Tu plan de Claude»** (task 363, D-126), only for the
  account whose plan the server has and on a personal device: one box with a switch, «Contestar en el chat con mi plan de
  Claude»; under it, muted, what it spends and where it is used, what Anthropic keeps, with «Verlo en Claude», and its state in
  a line («Listo: Claude Code 2.1.358, con la sesión iniciada», «Falta iniciar sesión: …», «El contenedor de Claude Code no
  contesta en tu servidor»). Not ready, it cannot be turned on and «Mirar otra vez» asks again. While it is on, a second
  switch under it, «Mirar tus datos antes de contestar, también con mi plan» (task 435, D-191), off until he moves it, says what it
  needs and what it costs; seen and not moved on the phone. **«Tu plan de ChatGPT»** (task 363, D-185), for an
  account that keeps the server and on a personal device: the same box, with «Continuar con ChatGPT» in place of the switch until he
  signs in. Pressed, three numbered steps open under it, the first with the link «Abrir ChatGPT», and a field for the
  address the browser was left at, with «Cancelar» and «Terminar»; what was pasted stays while it can still be sent, its error
  under the field, and a sign-in that is over closes the steps and says to begin again. Signed in, it says with which account, and
  has the switch and «Cerrar sesión». In the chat's menu its models say «de tu plan de ChatGPT», and the chip «· tu plan». Then the month's spending against the budget (a
  tile with its bar; each model's € is on its row) and «Cambiar el presupuesto», by the line that says the budget and
  its warning («Presupuesto: 10,00 € al mes, aviso al 80 %»; with Boni's «Aviso del presupuesto» turned off, «…,
  aviso apagado»; with a budget of 0 €, «Sin presupuesto», and the tile's bar never in its warning colour: states in
  a word, §5; D-53; an amount is read as a cell reads a number, «1.500» or «12,50», and one that does not read or is
  out of its limits says why under its field, the form open with what was typed: task 217); «Claves» folded at the end (a password field in place; the key never comes back; one its
  provider refuses is «OpenRouter (rechazada)» in the folded line and, open, says why under its name in `--bad`). What the
  models did is the page «Uso de la IA». The tile's note says the budget only when there is one, and how many calls have
  no known price («de 10,00 € · 3 llamadas sin precio conocido, sin sumar», D-109). Left open, the page is read again on
  coming back to it and every 30 s in sight, never over a change just made; a read that fails leaves what was there. A
  change refused is said in words, and one refused because the list had changed elsewhere also shows the list there is; the budget's form sends only what
  was changed in it, so what another device set meanwhile stays (task 316).
- **Registro** (Boni): an ordinary template page over the read-only «Ejecuciones» collection, with total runs, time and
  cost, a daily chart and the runs table. «Actividad» links to that page. The conversation's «Registro» keeps the
  detailed run list with each step and Undo; it does not require access to the audit. Between the runs, where it was,
  what he refused («Propuesta rechazada · «Reunión»», task 222); on top, «Tus cambios» opens «Auditoría» on
  his own changes.
- **Auditoría** (Boni, from the conversation; crumbs «Registro / Auditoría»): as a collection, where only a change by hand is taken back: «Comprobar
  registro» (then `--good` «Registro intacto» or `--bad` «Registro alterado a mano»), filters (a segmented Todos / Modelos /
  MCP / Boni / Automatizaciones / Personas and a select of collections; «Una ejecución ✕» when it shows one run), and a table of actions
  (Cuándo, Quién with its colour dot, Acción in words — «Buscó «dentista»», «Leyó», «Descargó una web», a refused one
  in `--bad` «Intentó: …» — and Sobre: the collections and records it saw, «con la nota» when the text reached it, what
  it changed). **What a person changed by hand** is among them, by when, from the records' own history
  (tasks 220 and 222): «Creó», «Cambió · Título, Fecha»,
  «Borró», «Recuperó» or «Deshizo», the collection and the record (a link to it), and «Deshacer» at the end of the line
  while nothing changed it since; one undone says «(deshecho)» in `--muted`, never cut. The saves of one sitting are one
  line, unless Boni changed the record between them. What an import wrote is there too, with no «Deshacer», and what an automation's run
  wrote, under its name («Automatización · Cierre del mes»; «Una automatización» when it is gone for good) and never as «Tú» (task 312). A page («Páginas · «Título»») and a collection («Cambió la
  colección · Libros») are said whole, open their own place, and are undone there, not here. A proposal accepted says by whom («Creó,
  aceptado por ti», «aceptado por Boni solo»); an action that failed says it in its row in `--bad`, with why in words
  («Planificó: falló, el modelo no respondió»), never a code, nor a record's id for a title («Un registro»).
  At the right of the filters, «Deshacer lo que hizo…» (a ghost button with the undo icon) opens a dialog (docs/datos.md
  DT-17): «Desde» (the last hour, today, yesterday, seven days, or another moment, which shows a date and time) and «Quién» (who did something since, named as in the table,
  with how many changes), then what it would do in words («Se deshacen 12 cambios en 5 registros.») and, under «Esto se
  queda como está, porque se cambió después:», each record and field with who changed it. «Deshacer todo» is the
  primary button, off while it asks or when there is nothing; done, the dialog says the same in the past, with «Deshacer» beside
  «Cerrar». More than fits at once, or no network, is said there, never in a toast.
  Boni's pause of an automation's cell and his answers to it («Quitó una pausa», «Rechazó una sugerencia» and their
  «Deshacer») say the cell: «Ordenar tareas · Analista · Tareas» (task 129).
  Fifty at a time, «Cargar más». A row opens its panel: who and when, «Lo que le llegó» (each record's
  title, its collection and fields, «con la nota» in amber or «sin la nota» in `--good`, the fields seen only as their
  shape), «Lo que escribió» (a model's own answer as plain text, or the records it changed), «Argumentos», whether it
  was allowed, and «Ver toda la ejecución». On the phone the six filters are read whole and each row says who, whole (an automation's name may be long), and what was done
  and on what on lines of their own, whole (task 221).
- **«Mis datos»** (Boni, the sidebar's top; decided 2026-10-28: everything, with every way to manage it; «Todas las
  páginas» until 2026-11-04; a collection since 2026-11-05, F6b: the section behaves as a collection's
  page): the page of one of Boni's collections, «Mis datos» (`apps/server/src/myData.ts`), laid out as any
  collection's page: its title, then the head of its block, as any collection's (its views as tabs with «+», the
  diagram one of their layouts; Filtro, Ordenar, Buscar, the view's settings; «Nuevo»). A row per page of the user's (each after its mother), per
  collection (each mother before her daughters, by name), then Boni's own (its template pages and its records). Its
  columns: Nombre, Tipo (Página, Colección, De Boni), Padre («Madre» until task 77, as it read
  oddly; it offers only what the row can go inside: never itself, what is inside it, or another kind of thing), Nivel
  (the level's pill), Elementos, En la barra (its notes in the sidebar), Leída por, Escrita por and Origen
  (hidden at first). Nombre, Padre, Nivel and En la
  barra change in place and are done to what the row is, with their usual rules and toasts: a name used once, a
  private collection lowered only from its own page («Una colección privada solo se abre a la IA desde su página.»),
  only an empty collection deleted (one with others inside says them by name, since it may count none: «Tiene dentro
  «Dentro»: mueve o borra antes lo que tiene dentro.»), a new Padre said in a toast with «Deshacer», as the diagram
  says it (task 223); a name left empty stays as it was, saying «Hace falta un nombre: se queda
  el que tenía.»; what does not apply to a row is plain text (a page has no level nor «En la barra»; Boni's
  rows have no box and no bin, and choosing them all leaves them out); a level or an origin is the same pill where it
  is only read. «Nuevo» makes «Nueva colección» (then «… 2»); a row's bin deletes it, with
  «Deshacer», and is off, its tooltip saying what is inside, in a collection that has something, as in the right
  button's menu (D-145). A click on a row's name opens what it is: the collection's page, or the page. Its views (each its
  layout, filters, order, columns) are kept in the account as any collection's (task 69; until then, one view on the
  device, which became its first). Below the block, what the collections take (the last item of this list).
- **«Mis datos» as a diagram** (task 59a; decided 2026-11-04: the collections as a database diagram, how they relate
  and what the AI sees; the schema visualizer of Supabase Studio and n8n's canvas as references): a canvas (React
  Flow, dots in `--line-strong`, zoom buttons bottom left) with a card per collection, 220 px wide, in
  `--surface-2` with a `--line-strong` border: its icon, name, the eye of its level and its count on the head, then
  its own fields, one 20 px row each, the kind muted on the right and a relation as «→ Target» in `--accent`. A
  mother is a dashed frame around her own card and her daughters' (nested when they are mothers too), her name at
  its top left. A relation field is an arrow (a curve, closed head) from its card to the collection it points
  to, labelled with the field's name and «· varios» when it takes several; no arrow goes behind a card and every name
  has its own place, clear of cards and of other names (task 223). Dagre lays it out left to right, mothers kept
  together; «Recolocar» lays it out again after cards were dragged (not «Ordenar», the word of a table's rows, whose
  button is not in a diagram's head). It opens at its own size, whole and centred when it fits, else from its top left
  corner, never shrunk to fit; left closer or elsewhere, it is so on coming back while the app is open. Boni's own records are not in it. Computed
  from the schema, never drawn by hand (D-40).
  **Who reads and writes it, and editing it there** (F6, `docs/flujos.md` §4.7; «Ver como» is gone): under its
  fields each card has two muted 11 px lines, a pen with who writes it and an eye with who reads it (the automations
  whose published version does, on or off, then who did in the last 30 days, where what an automation wrote is its own: «Tú», «Asistente · …», a model's use, «Boni»; two names and «+N»).
  In «Mis datos» it is one more layout of its views: its filters fade what they leave out to 28 % (nothing moves),
  its «Nuevo» makes a collection, and the canvas's toolbar has only «Recolocar». In a collection's «Diagrama» the
  toolbar has filters as small lists, «Leída por», «Escrita por» and «Nivel», with the same fading, then «Nueva
  colección» (a name field under the toolbar, «Crear» and «Cancelar») and «Recolocar». A click on a card opens its
  panel on the right (its
  name and count, «Nivel» with the level's pill and menu, «Escrita por» and «Leída por» with each automation «automatización
  encendida/apagada/eliminada» and its runs under it, or how many times in the period, «Abrir» and «Nueva colección dentro»; Esc closes it and stays in
  the diagram). A drag from a card's
  right edge (a dot in `--accent` on hover, pressed anywhere in the 24 px round it) to another card draws a relation: a column of the first named as the
  second, said in a toast with «Deshacer»; the arrow lands wherever it is left on the card (a dot on each card's left
  shows while it is drawn; task 77, 2026-11-05: nothing could be connected: the dots to land on were a
  pixel), and left on the canvas it opens the new collection's name form, the first then pointing to it. A card at
  the top level dropped on another card or frame goes inside it, also with «Deshacer», which puts it back in the parent it had (task 327). One that does not fit
  stays, and the toast says which column, why and what to do («No cabe en «Obras»: la columna «Estado» de «Libros» es de
  otro tipo allí. Cambia antes el tipo de una de las dos.»), here, in Padre and in the sidebar. **The right button** on a
  card or a mother's frame (task 77) opens its actions where the pointer is: Abrir, «Abrir {padre}» (one inside
  another), Cambiar nombre (the name form, filled), Nueva colección dentro, «Sacar de {padre}» (to its parent's
  parent, with «Deshacer») and Borrar (only an empty one, with «Deshacer»; one that is not says why, as «Mis datos»' bin does: task 238);
  a collection a connector fills, only Abrir. An arrow released back on its own card relates nothing. What the diagram changes shows in «Mis datos»' table at once (its rows read again). **A collection's «Diagrama»** is one more of its layouts (Tabla, Tablero, Lista, Galería,
  Calendario, Diagrama): the same canvas over her branch, with the collections a relation joins to it as dashed
  cards without fields.
- **Historial** (a row's page, the button over its name, on the right): a panel on the right with «Quién hizo qué»,
  «Cambios» (newest first, a dot in each one's colour: who · what, then when and which fields, Boni's hidden fields
  left out; under an edit, what each of its fields held before it and «Recuperar», when it is not what it holds now,
  and «Texto» with its own: it is an edit of now, with «Deshacer» in its notice, task 220), its system columns (two columns, name muted), «Quién lo ha visto» («con la nota» amber, «sin la nota»
  `--good`) and «Ver la auditoría de la colección». While it is open the page itself shows who wrote what (decided
  2026-10-30): each block of the text, the title and each property carry a 3 px bar in the margin and a 9 % tint in
  the colour of who wrote it last (the owner on any device green, an MCP client violet, Boni's agents in their role's
  colour, the import grey, an automation pink, `--c5`, and named «Automatización · name», task 313); under the pointer a small label says who and when (and who else wrote part of it).
  «Quién hizo qué» lists each one with their colour and how much is theirs («4 líneas · 1 propiedad»); a click on one
  lights only theirs and brings it into view, a second click all again. Closing the panel leaves the page as it was.
  On the phone it is a sheet over the whole screen, with its own scroll and its Back (`Esc`, Android's button); the
  record behind keeps its shape and is not coloured, so «Quién hizo qué» only says how much is each one's.
- **System columns** (any table; decided 2026-10-24): Creado, Creado por, Modificado, Modificado por, Editores, Visto
  por, Último acceso de una IA, Origen, Versión, Tamaño. None shown by default; the view's settings have a «Columnas
  de sistema» panel to show each. Nothing filters, groups or sorts by them, so whom they name changes no view's
  rows. «Creado por», «Modificado por» and «Editores» say «Automatización · name» for what an automation wrote (task
  313). Their cells are muted 12.5 px text, ellipsized (full text on hover), never editable.
- **«Mis datos»** (under its block) ends with the tiles Registros, Almacenamiento, Ficheros (what the files weigh, on
  disk or still inside the database: docs/datos.md DT-06), Historial and Textos de los modelos (five across; three, then
  two, on narrower screens), Boni's storage advice when something grows (an amber-tinted line with a bulb; nothing is
  deleted by itself), and three bar lists: «Almacenamiento por partes» (Datos, Historial, Ficheros, Textos de los
  modelos, Auditoría, Índices y búsqueda: they add up to Almacenamiento, docs/datos.md DT-06; no click; above «Tamaño
  por colección», in its column), «Tamaño por colección» (data and history; a click opens the collection) and «Uso en 30
  días» (read and edited; a click opens its audit).

## 7. Keeping it consistent
- A pull request that changes look or behaviour in Boni Calendar updates this file.
- Another Boni app that needs a new component first looks here; if the component is missing, design it in Boni Calendar's
  language, add it here, then reuse it.
- Screenshots in `e2e/screenshots/` (generated by the e2e suite) are the visual reference.
