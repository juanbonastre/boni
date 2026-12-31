# Rules for Boni Calendar (`apps/calendar-web`, `packages/calendar`)

For agents, read with the root `AGENTS.md` before changing the calendar. These rules keep it correct and at 60 fps;
tests guard most of them.

## Data

- **Rows are the truth.** The store keeps `collections`, `views` and `rows`; `data.events`, `data.calendars` and
  `data.projects` are derived (events are rows projected through each calendar's mapping, memoised per row object).
  Never write them: edit through the store actions, which turn event changes into row changes (`reconcileRows`) and
  hand them to the `CollectionProvider`. `isTask` and `done` come from the calendar's task column (`supportsTasks`): a
  box with a value is a task, an empty one only by `task.all` (D-140); a server's are the collection's (`ticks`, D-173);
  «Descripción» and «Lugar» are offered only where the mapping has a place for them (`supportsDescription`,
  `supportsLocation`), and an edit that changes no row is no undo step. A step of the undo history is what an edit
  changed in the rows (`history.ts`), taken back on the rows as they are now: what arrived from elsewhere since is never
  written, and a change the server refused leaves no step (task 209). A toast's `undo` is such a step, and goes when the
  step leaves `past`. An event that a snapshot takes away while its detail is open is kept in `lost` until he answers.
- **Two times on a clock become an event through `timedSpan`** (`packages/calendar/src/shift.ts`), never through two
  `fromLocal`: each end alone moves out of the hour March skips, and the event would be left with no length.
  A time that October's clock says twice is the first of the two (`fromLocal`, as RFC 5545 reads it, task 245); a record
  with its day and hours apart cannot say the second one.
- **A calendar is a view of a collection with a date** (`docs/clases.md`): nothing in the code names a user's
  collections or fields. Which collections show is the user's choice (D-23): the server offers every collection with
  a day and no calendar yet (`GET /api/collections/candidates`), «+ Añadir calendario» adds one
  (`POST /api/collections/add`) and «Quitar calendario» takes the view away (`POST /api/collections/remove`), never
  the records; the server's stream then brings a new snapshot. A definition **split by a field** (D-24) is one kept
  definition the server reads as a view per value: each view carries `group` (the definition and the field) and
  `split` (the field and the choices); `POST /api/collections/split` sets it, `POST /api/collections/color` keeps a
  colour. `POST /api/collections/definition` saves its name, its properties (the definition's columns) and the column that
  links a record to an external event, whole or refused with a reason (`calendarEdit.ts`). What the collection has is
  changed in Boni; the calendar only changes what is its own: its day, times and tasks are the collection's roles (D-64),
  and so is a property with a live field of its name in the collection or in a daughter the calendar reads (the snapshot's
  column says `field`; `withFields` in `calendarStore.ts`): its name, type and options are shown and not changed, and it is
  only added or taken out, its field and its values staying as they are. A property with no field yet is the calendar's,
  whole; its first value makes the field. A column and its field are joined by name, and the server keeps which field each
  one shows (setting `calendar/fields`, beside the definitions: an action's Undo compares a definition's text), so a field
  renamed in Boni gives its column its new name as the definitions are read (`followed` in `calendarStore.ts`, task 215).
  One added by the calendar (its id is `p-…`) shows its field's type and options as
  Boni has them; an older definition's column stays as written. While an edit is on its way only the properties screen
  shows it (`edits` in the store, `definitionEdits.ts`): everything else uses the definitions a snapshot brought, so
  nobody writes in a property the server does not have, and no write waits for one. A snapshot whose columns or mapping
  changed clears the undo history, which keeps values in their old form (`sameForms`).
  The sidebar folds a group's views under its name (`CalendarList.tsx`); their properties are the
  definition's (`Modals.tsx`). A colour by a field without splitting was built and taken out the same day (2026-11-03,
  decided: only «Separar por», the colours from the swatches). The server reads the calendars (`calendarDefs`) from
  memory while the schema, the kept definitions and the records they read (a split collection's branch and its
  values' collections) do not change; a split collection's records are listed once per read, for all its nodes. The
  calendar asks every second and on every request (A-15).
- **Repetitions** come in two kinds, and a calendar maps one or the other:
  - A master that expands (`recurrence`, `exdates`). It is never rendered directly: `expandAll` turns it into
    occurrences (`id = "<master>~<day>"`, `seriesId`, `occurrenceDay`) for the window the views publish (`store.win`,
    with hysteresis). Edits and deletions go through `editOccurrence` with a scope (`this` / `following` / `all`) via
    the store (`editEvents`, `removeEvents`, `finishDrag`), which ask the user. Never write to `data.events` with an
    occurrence id; keep occurrence objects stable (`OccurrenceCache`): segments and layouts are cached on identity.
  - A rule kept in another zone's clock says the days between (`Recurrence.offset`, `rule.ts`). Move one with `moveRule`:
    `nth` does not move all its days alike. A new kind goes up in `RULES_READ` (older apps: `olderApps.ts`, D-107).
  - A series kept as one row per occurrence (`series: { id, rule }`, `series.ts`), made up to 12 months ahead
    (`makeSeries`). The server tops up open-ended ones (`extendSeries`, no gap refilled) on the days their last rows
    follow (`goesOn`); a device's change that reaches the last row it knew takes the newer ones (`dropToppedUp`, D-82).
    `editSeries`: the same scopes; «all» deletes only the rows from today on; the end deleted, it ends at the last row left.
- **An event's own zone** (`CalEvent.zone`, D-141, `seen.ts`): `toldIn` tells it, `patchFrom` and `zoneChange` change it.
- **Reminders** (`reminders.ts`): for all in two preferences of the account (`REMINDER_PREFS`), a calendar keeps only its own
  (the rest in `follows`, D-134), an event a text column («1h, 10m», «none»; empty = the calendar's). `upcomingAlerts`
  (core) and `noticesFor` (web, server) make the notifications; each host remembers what it showed (`reminders.cjs`, D-97).
- **External calendars** (`src/external.ts`): read-only iCal subscriptions. The address is a secret (device storage,
  or the account's, encrypted); the last copy is in IndexedDB. They are merged into `data` (`withExternal`) but are
  never rows: `reconcileRows` never sees them (`isExternalEvent`), so nothing of them reaches a provider. With a
  server, the server downloads them (its copy, on disk, serves for ten minutes unless asked `fresh`; D-96) and logs each
  (`external <id>: N KB in M ms`); the app asks fresh at start, every ten minutes and when its window comes back
  (`needsRefresh`, task 60), and `loadExternal(id)` is «Actualizar». Boni opens one with `?event=<id>` (`openAsked`). They are an account's (task 209): the device records whose
  (`ACCOUNT_SYNCED_KEY`) as it shows them, before sending anything, so a sync that fails half-way still marks them;
  another account logging in, or a logout, takes them off (`forgetAccountExternals`).
  Each tab saves its whole settings, so a tab whose account another tab changed takes the account's part from storage
  first (`catchUpAccount`) and never writes the old one back, nor sends one account's calendars over the session of
  another (`server.key`). An account that another one replaces gets first what a sync could not send it.
  A session is this device's only while the device's stored token is its own (`following`, asked before each request
  and after each wait): a logout without a connection leaves it valid on the server, so another tab or a late answer
  would bring the account back. A logout keeps the device's own calendars that no account got (`own` in
  `ACCOUNT_PENDING_KEY`).
- **A record linked to an external event** (task 50, `link.ts`): a text column mapped as `external` holds the
  external event's id (`ext:<calendar>:<uid>`, `~<day>` for one occurrence). `withExternal` applies `linkExternals`:
  the record shows at the external event's time and carries it as `linked`, the external event is absorbed (an
  occurrence becomes an exception of its master) and nothing is written; a link whose event is gone from a calendar
  that is here is `linkLost`, one whose calendar is not here is left alone. `isTimeLocked` keeps the grid from moving
  a linked record and the detail from editing its when. An external event's detail offers «¿Es «X»?» (`suggestLink`:
  the same moment and a like title, code only, never linked alone), «Enlazar» (`candidatesFor`, the records near it)
  and «Crear nota»; the record's detail has an «Enlace» row naming that calendar, with «Quitar enlace». The column is added the
  first time (`ensureLinkColumn` in the store; `POST /api/collections/link-column` on the server).
- **Writes go through `ServerWriter`** (`src/serverWriter.ts`): shown at once, queued on the device and sent in
  order. Each window has a queue of its own on the device (D-77, task 246); what a window that is gone left is taken by
  the next to open or, within a minute, by a connected one (`leftOutboxes`, `adopt`), and goes as that window's (`by`;
  `over`: those whose waiting changes were under it), never two windows' in one request. The queue is written at once
  in localStorage (synchronous) and then in IndexedDB; localStorage's copy, when there is one, wins (`remote.ts` says
  why): a window closed while the batch before waits for its answer must find it on the device (task 98). A batch
  carries the version the device had, and the server refuses it (409) only when one of its records changed
  elsewhere after that version. The queue waits while there is no connection, no session, the
  server is on its way (502, 503, 504: a deploy, the proxy) or it says too many (429); any other failure drops the batch
  and says so (2026-11-04: a deploy's 502 dropped a new event). A queue that waits is sent by whichever comes first (task
  215): its own tries (2 s, twice as long each time up to a minute), the stream live again, or the browser's `online`
  (`networkChanged`, which also lets go of a stream and of a request left from before the cut; a request with no answer
  in 30 s is let go anyway). `unsent` in the store is how many changes wait after a send that failed, never one on its
  way. A new row whose answer was lost is taken once: the server keeps the ids devices gave to the last 1,000 rows made
  (setting `calendar/made`, in the row's own transaction). When a
  request of several batches is refused, they go again one per request, in order, and only the refused one is dropped
  (task 209: one stale removal used to drop every change queued with it); the server answers 400 `invalid` for a
  text over its limit (any other value its field cannot keep is left out alone and told in the answer's `left`, by row
  and property, which the app says if it was changed here: `sayLeft`), writes nothing of that request, and
  takes a removal of what is already removed. After a conflict, the waiting batches on the same records take the refused one's version (`staleSince`): they were made on
  top of it. Batches of two versions never share a request. A record removed and brought back by an undo is taken
  out of the trash, the same record, and a device's own removal is no conflict for it.
  A move to another calendar leaves the queue as `diffRows` makes it (a removal, then the row in its new
  collection, same id); the server takes a batch's changes one per record, the last of each, so that pair is one
  move and a row made, titled and moved before the server answered is one record (2026-11-04: it went to the
  trash, or was made twice).
- **A change of a repeated event still being asked about as the window closes** (`pagehide`) is kept with its account
  (`keepHalf`, `HALF_KEY`; of the properties, only the one typed), and asked again once a snapshot has its event;
  answered, cancelled or logged out, it goes (task 215).
- **Every version is told to who follows the stream** (`pollNow` in `calendarStore.ts`). A change of the calendars'
  definitions goes as `full`, and the devices take a new snapshot. A change of the schema alone (a new event that
  brings a column, a field added in Boni) reads every record again once and tells only the rows that came out
  different, none if none did; only those count as changed for conflicts (task 209), less the ones that differ only
  in the words of options renamed or taken out (`unchanged`): an old word sent for them is read as the option it was
  (`chosen`, task 210).
- **No vault mode**: the data is a server's; signed out, only `SignIn.tsx`. The invented one: `?sample` (`askedSample`, A-64).
  The desktop shell only says where an event's note opens (`window.boniNotes`: Boni, or its own peek); Android has none.

## Hosts

The app runs on its own (browser tab, desktop shell, Android WebView) or inside another page. Everything it needs from
where it runs comes through `src/host.ts` (`mountApp` in `mount.tsx`): storage for settings and UI state, whether it
owns the window, notifications and downloads (`host.fetchText`). In UI code: no `localStorage` (use the host), no
`document.querySelector` or `elementFromPoint` (`findInApp`, `elementsAt`), `eventTarget(e)` instead of `e.target` in
window listeners (shadow roots retarget it), keyboard listeners only through `onKeys`, overlays positioned inside
`appRect()`, and `cqh`/`cqw` instead of `vh`/`vw`. An outside address (an event's video call) opens through
`openUrl` in `host.ts` (the desktop's `shell.openExternal`, Android's intent, a browser's new tab; http(s) only):
the app never navigates away, and its windows deny `window.open` (task 49). `styles.css` is scoped at build time (`scopeCss.ts`): `:root` there
means the app's root. `e2e/embed.spec.ts` mounts the app inside a stand-in host page.

## The grid at 60 fps

- Wheel input only moves targets in `Viewport`; per-frame work writes `transform` / `height` to a handful of elements
  directly (no React state, no CSS variables that cascade over the events).
- Event and label positions are percentages of the column height, never `calc(var(--hh) ...)` per element.
- Zoom is a compositor `scaleY` while animating and one real re-layout when it settles (`ZOOM_STRETCH_LIMIT`). Text
  (`.ev-body`, hour labels, the now label) is counter-scaled with `--inv` and sits on its own layers
  (`will-change: transform`) so letters keep their size during the animation.
- Only a few days around the viewport are rendered (`BLOCK` in `TimeGrid.tsx`).
- Month rows are positioned relative to an epoch (`EPOCH_WEEKS`) so scrolling never moves existing rows; keep row props
  stable so `WeekRow` stays memoised.
- After touching the grid, run `make bench-chrome` and compare with `bench/results/` (`docs/rendimiento.md`).

## Sharp text

Anything on a GPU layer sits on whole device pixels, or its text is resampled and looks soft: strip translations are
snapped (`snapPx`), column width and month row height are whole device pixels, the committed hour height is a multiple
of `HH_STEP` (4 px, so a 15-minute slot is whole pixels), boxes centred with `translateY(-50%)` have an even explicit
height, popover positions are rounded, and text layers (`will-change`) exist only while zooming (`.zoom-armed`).
`e2e/interactions.spec.ts` («layout sits on whole pixels») guards it.

## Text, tests and trying it

- Labels of controls never wrap and nothing sticks out of its box: fix it with the general layout rule in `styles.css`
  (rows wrap the control under the label; controls ellipsize), never with a per-element patch. `e2e/overflow.spec.ts`
  walks every surface in both languages and at a narrow window: a new surface goes there.
- Pure logic in `packages/calendar` and `src/engine` gets unit tests; user-visible behaviour gets a Playwright test and,
  when the look changes, a screenshot checked by eye.
- The desktop shell loads `apps/calendar-desktop/web/` (the copy from the last `make package`) when it exists: run
  `node scripts/copy-web.mjs` there before trying the desktop app from the repo. `make e2e-calendar-desktop` drives it
  for real, on a virtual screen here and in CI (I-06, T-08).
