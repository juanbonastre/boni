import { compareWords, MAX_NAME } from "@boni/entities";
import {
  addDays,
  automationRowTarget,
  boxRules,
  type ControlBlock,
  DAY_GROUPS,
  DAY_RANGES,
  type DatabaseFilter,
  type DatabaseView,
  dataRowTarget,
  dayOf,
  type FilterGroup,
  type FilterItem,
  filterErrors,
  filterRulesOf,
  filtersBox,
  groupable,
  groupRows,
  isDayRange,
  isFilterGroup,
  isoWeekday,
  type ListShow,
  liveRules,
  mapNodeOfRow,
  matchesFilters,
  type OwnViewSpec,
  opensOn,
  opsOf,
  PAGE_LIMITS,
  rulesWithValues,
  runRowTarget,
  SPAN_KINDS,
  SYS,
  SYSTEM_COLUMNS,
  type SystemColumn,
  shiftMonths,
  sortRows,
} from "@boni/views";
import {
  ArrowUpDown,
  Calendar as CalendarIcon,
  Check,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Copy,
  FolderInput,
  Info,
  LayoutGrid,
  Link,
  List,
  ListFilter,
  Map as MapIcon,
  Maximize2,
  Network,
  PanelRight,
  Paperclip,
  Pencil,
  Play,
  Plus,
  Search,
  Shapes,
  SlidersHorizontal,
  Table2,
  Trash2,
  Workflow,
  X,
} from "lucide-react";
import {
  createContext,
  Fragment,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { optionName } from "../automations/lost.ts";
import { PUBLISH_STATES } from "../automations/publishing.ts";
import { DO } from "../automations/words.ts";
import {
  type DataField,
  type DataRow,
  type DataType,
  type DataValue,
  doneClass,
  fieldEditable,
  isGone,
  isPurged,
} from "../core/agent.ts";
import { numberText } from "../core/answers.ts";
import type { SystemColumns } from "../core/audit.ts";
import { useBackLayer } from "../core/back.ts";
import { rowDays } from "../core/calendarDays.ts";
import {
  cellText,
  keepsTyped,
  problemText,
  readCell,
  readDay,
  withCentury,
} from "../core/cellInput.ts";
import { groupText, showValue } from "../core/cellText.ts";
import { today as deviceToday, deviceZone, instantOf } from "../core/clock.ts";
import { titleShown } from "../core/fileName.ts";
import { dateFormat, day, localeOf, moment, money, tidy, wholeNumber } from "../core/format.ts";
import { fold, hasWords, wordsOf } from "../core/formLogic.ts";
import { useAskBeforeLeaving } from "../core/leaving.ts";
import {
  asList,
  boxesOf,
  eventsBy,
  keptBox,
  lookBy,
  phoneBox,
  rowBox,
  viewBox,
} from "../core/listBox.ts";
import { mothersFor } from "../core/mothers.ts";
import { newRowValues } from "../core/newRow.ts";
import { optionColor } from "../core/optionColor.ts";
import { isOwnType } from "../core/ownNames.ts";
import { firstRows, foundRows, phoneSections } from "../core/phoneList.ts";
import { chipTitle, pointAttrs } from "../core/pointing.ts";
import { linkedName } from "../core/recordLine.ts";
import type { RowsLeft } from "../core/rowParts.ts";
import { type CalcResult, calcValue, currencyIn } from "../core/tableCalc.ts";
import { forgetUnread, keepUnread, unreadOf } from "../core/unreadTyping.ts";
import { rowsAreFiles } from "../core/uploads.ts";
import { fieldsInOrder } from "../core/viewColumns.ts";
import { phoneLayout } from "../host.ts";
import type { T } from "../i18n.ts";
import { useCalcs } from "../ownCalcs.ts";
import { ownDrawn, useOwnViews } from "../ownViews.ts";
import {
  addFieldValue,
  addRow,
  agentApi,
  chosenShow,
  decideGhost,
  deleteRows,
  duplicateRow,
  editCell,
  forgetRowLeft,
  knowTitles,
  listFilters,
  loadDataTypes,
  loadRecordTitle,
  loadRest,
  loadRows,
  loadTableRows,
  moveRowTo,
  nameCollection,
  newByForm,
  newFiles,
  openFile,
  openLinked,
  openNewRowBeside,
  openProposal,
  openRowBeside as openRow,
  opensBeside,
  orKept,
  renameCollection,
  resetColumnWidth,
  rowJustLeft,
  setChosenRows,
  setColumnWidth,
  setNotesInTree,
  setTableNow,
  showAutomation,
  showMapOf,
  showOrigin,
  tableAsk,
  takesFiles,
  toast,
  useStore,
  watchRows,
} from "../store.ts";
import { BoniFilterBar, useBoniFilter } from "./BoniFilterBar.tsx";
import { useRowBeside } from "./beside.ts";
import { insideOf, RenameInput } from "./CollectionTree.tsx";
import { AddColumn, ColumnMenu, columnsEditable, FocusSoon } from "./ColumnMenu.tsx";
import { useRecordChoices } from "./ControlView.tsx";
import { bytes, whoName } from "./Dash.tsx";
import {
  type BarFocus,
  type Layouts,
  LayoutTab,
  LayoutTiles,
  ViewBar,
  type ViewsControl,
  ViewTabs,
} from "./DatabaseHead.tsx";
import { focusBack, gridKeys, isTyping, writing } from "./gridKeys.ts";
import { DataDiagram, FlowMap } from "./Later.tsx";
import { ListShown, tickRow } from "./ListShown.tsx";
import { LoadFailed } from "./LoadFailed.tsx";
import { tellApart } from "./mentionLines.ts";
import { OnlyHere, OwnSlots } from "./OwnSlots.tsx";
import { CalcsSaid, OwnPieces, ownClass } from "./OwnView.tsx";
import { PhoneRows } from "./PhoneRows.tsx";
import { BackRow, MenuRow, MenuSep, NextRow, PointMenu, PopButton } from "./Popover.tsx";
import { ProtectionMenu } from "./Protection.tsx";
import { RowStartList, useRowStarts } from "./RowStart.tsx";
import { useReorder } from "./reorder.ts";
import { SortEditor, sortWords } from "./SortEditor.tsx";
import { MoreRight, SideScroll, StickyHead } from "./StickyHead.tsx";
import { useSteadyRows } from "./steadyRows.ts";
import { TableFiles, useFileDrop } from "./TableFiles.tsx";
import { type TableLine, TableLines } from "./TableLines.tsx";
import { ThingIcon } from "./ThingIcon.tsx";
import { ViewProps, withColumnAt } from "./ViewProps.tsx";

/**
 * A collection of the user's as a Notion database (plan PR 19): its name, the layouts (table, board, list,
 * gallery, calendar), "New", and every cell edited where it is. Values are the user's (the server writes
 * them with the user's label and checks them against the field); a value from outside (a mail's) is shown
 * as plain text like any other, never as a link or HTML.
 */

const LAYOUTS: Layouts = [
  { id: "table", icon: <Table2 size={14} strokeWidth={1.8} /> },
  { id: "board", icon: <Columns3 size={14} strokeWidth={1.8} /> },
  { id: "list", icon: <List size={14} strokeWidth={1.8} /> },
  { id: "gallery", icon: <LayoutGrid size={14} strokeWidth={1.8} /> },
  { id: "calendar", icon: <CalendarIcon size={14} strokeWidth={1.8} /> },
  // One he built with Boni (docs/vistas.md): offered by its name, in the list of his own.
  { id: "own", icon: <Shapes size={14} strokeWidth={1.8} /> },
  // The collection with her daughters and what a relation joins to it, and who reads and writes each (F6).
  { id: "diagram", icon: <Network size={14} strokeWidth={1.8} /> },
];

/**
 * The controls of the page a table is on (D-59): a rule may take its value from one of them (`from`). Only a page's
 * table has them; a collection's own page and its saved views do not.
 */
const NO_CONTROLS: readonly ControlBlock[] = [];
const NO_IDS: readonly string[] = [];
const isList = (layout: DatabaseView["layout"]) => layout === "table" || layout === "list";
/** Why his view does not draw the rows, that go as a gallery meanwhile. */
export const NOT_DRAWN = {
  gone: "views.gone",
  newer: "views.newer",
  missed: "views.missed",
} as const;
export const PageControls = createContext<readonly ControlBlock[]>(NO_CONTROLS);

export function DatabaseBlock({
  source,
  name,
  view,
  onView: keepView,
  named = true,
  views,
  controls,
  table,
}: {
  source: string;
  /** What its page calls it, over its collection's name (AU-130). */
  name?: string;
  view: DatabaseView;
  /** `name`: the one of his own view it is drawn with, for a tab still named by its layout. */
  onView: (v: DatabaseView, name?: string) => void;
  /** The page's controls, when it is a page's table: its rules may read them. */
  controls?: readonly ControlBlock[];
  /**
   * A page's table («page/block»): its rows are the server's, picked with its rules and the page's values, never the
   * whole collection read to filter it here (docs/sistema.md §4.6, point 3; A-15). Boni's own collections, small,
   * are read whole as before.
   */
  table?: string;
  /** Its name and protection in its head (not on the collection's own page, whose title has them). */
  named?: boolean;
  /** Its saved views as tabs (a collection's own page and «Mis datos»; task 69). */
  views?: ViewsControl;
}) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const types = useStore((s) => s.dataTypes);
  const type = types?.find((x) => x.id === source);
  // Made a list, it goes by a box from the start (D-168).
  const onView = (v: DatabaseView) => keepView(v.layout === view.layout ? v : asList(type, v));
  const server = !!table && !!type && !type.system;
  const asked = useStore((s) => (server && table ? s.tables[table] : undefined));
  const whole = useStore((s) => s.rows[source]);
  // Until the server's first answer, «Cargando…», as for a collection read whole.
  const data = server ? (asked?.got ? asked : undefined) : whole;
  const failed = useStore((s) =>
    s.dataTypes ? s.notLoaded[server ? `table:${table}` : `rows:${source}`] : s.notLoaded.types,
  );
  const again = async () => {
    // Without the collections, what the table asks is not known: it asks by itself once they come.
    if (!types && !(await loadDataTypes())) return;
    if (server && table) await loadTableRows(table, source, filter, controls ?? NO_CONTROLS, true);
    else if (!table) await loadRows(source, true);
  };
  const allRows = useStore((s) => s.rows);
  // As Notion: the first rows, more on demand (a collection can hold thousands).
  const [limit, setLimit] = useState(50);
  // The table's chosen rows (decided 2026-10-30), here so the head can say what can be done with them.
  const [picked, setPicked] = useState<Set<string>>(new Set());
  // What is chosen is on the screen for Boni (F9): by this table, gone when it closes.
  const tableKey = useId();
  useEffect(() => {
    setChosenRows(tableKey, [...picked]);
    return () => setChosenRows(tableKey, []);
  }, [picked, tableKey]);
  // The bar of order and filters, shown by its icons (task 69), with the editor of the icon pressed open.
  const [bar, setBar] = useState<{ what: BarFocus; n: number }>({ what: null, n: 0 });
  // The head's search: rows whose title has these words (this device, this moment; nothing saved).
  const [query, setQuery] = useState<string | null>(null);
  // What it looks for is on the screen for Boni too: he sees those rows and no others (task 351).
  const looks = (query ?? "").trim();
  const drop = useFileDrop(source);
  const also = view.layout === "calendar" ? (view.also ?? []) : [];
  // Boni's filter (F9, `screen.filter`): over the view's while its collection is on screen, never saved.
  const boni = useBoniFilter(source);
  // A list that goes by a box (D-168) shows what is to do, what is done or all of it, unless its filter, or Boni's,
  // says it. It is one more rule of what is asked: a page's table asks the server for it, with the rest.
  const box = type && viewBox(type, view);
  const boxed = !!box && !boni && !filtersBox(view.filter, box.id);
  const events = !!type && eventsBy(type, box);
  const listKey = table ?? source;
  // Counted, not kept: the same choice in another view, by another box, is drawn again too.
  const [, setChosen] = useState(0);
  const show = boxed ? (chosenShow(listKey, box.id) ?? opensOn(events)) : "all";
  const onShow = (s: ListShow) => {
    if (box) listFilters.set(listKey, { box: box.id, show: s });
    setChosen((n) => n + 1);
  };
  const shownRules = useMemo(
    () => (box ? boxRules(box.id, show, events) : []),
    [box?.id, show, events],
  );
  const filter = useMemo(
    () => (shownRules.length ? [...(view.filter ?? []), ...shownRules] : view.filter),
    [shownRules, view.filter],
  );
  // What the table leaves out and its view does not say is on the screen for Boni too (task 351).
  useEffect(() => {
    if (!looks && !shownRules.length) return;
    setTableNow(tableKey, { type: source, search: looks, rules: shownRules });
    return () => setTableNow(tableKey, null);
  }, [looks, shownRules, source, tableKey]);
  // What changes elsewhere shows while the table is open (task 211), its calendar's other collections' too.
  useEffect(() => {
    const stops = [source, ...also].map(watchRows);
    return () => {
      for (const stop of stops) stop();
    };
  }, [source, also.join(",")]);
  useEffect(() => {
    if (!types) void loadDataTypes();
    if (!table) void loadRows(source, true);
  }, [source]);
  // A page's table waits for the collections to know whether its rows are the server's; asked again when what
  // its rules ask changes (a control set, a rule edited).
  // With as many rules as a filter takes, the server is asked for the view's alone: what the list shows is picked here.
  const ofServer = filterErrors(filter ?? [], true).length ? view.filter : filter;
  const ask = server ? tableAsk(source, ofServer, controls ?? NO_CONTROLS) : "";
  useEffect(() => {
    if (!table || !types) return;
    if (server) void loadTableRows(table, source, ofServer, controls ?? NO_CONTROLS);
    else void loadRows(source, true);
  }, [table, source, !!types, server, ask]);
  useEffect(() => {
    for (const a of also) if (!allRows[a] || allRows[a].left) void loadRows(a, true);
  }, [also.join(",")]);
  // The row «Nuevo» just made: what is typed next is its title (problem 74), in its cell; where the view does not show
  // it (a filter, a calendar, a folded group), in its page.
  const adding = useRef(false);
  /** Just made in its page (`/tabla`): its name is written here. */
  const naming = useStore((s) => s.naming === source);
  const [fresh, setFresh] = useState<string | null>(null);
  const section = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!fresh) return;
    const frame = requestAnimationFrame(() => {
      setFresh(null);
      if (!section.current?.querySelector(".db-edit .db-input"))
        void openNewRowBeside(source, fresh);
    });
    return () => cancelAnimationFrame(frame);
  }, [fresh]);
  const q = fold((query ?? "").trim());
  const all = data?.rows;
  const titles = data?.titles;
  // Once per change of what decides it, not at every render: with hundreds of rows it is felt (problem 96).
  const found = useMemo(
    () => (q && type ? foundRows(type, all ?? [], titles ?? NO_TITLES, q, lang) : (all ?? [])),
    [all, titles, q, type, lang],
  );
  // A rule from a control takes what it holds now; one holding nothing filters nothing (D-59).
  const own = filter && controls ? rulesWithValues(filter, controls) : filter;
  const rules = boni ? [...(own ?? []), ...boni.rules] : own;
  const kept = useMemo(() => {
    const some = filterRows(found, type, rules);
    // With no order of its own, a list that ticks goes as the phone's: what is to do, the soonest first; the rest from
    // today on, then what is past; or by its title.
    return type && box && !view.sort
      ? phoneSections(type, some, { todo: show === "todo" }).flatMap((s) => s.rows)
      : sortRows(some, type, view, titles);
  }, [
    found,
    titles,
    type,
    box?.id,
    show,
    JSON.stringify(rules),
    JSON.stringify(view.sort),
    deviceToday(),
  ]);
  // What was just added stays in sight, first, until the view asks for something else (task 219): a rule that says no
  // value («mayor que 10») would hide it, and an order could leave it below the rows loaded.
  const asks = JSON.stringify([source, filter, view.sort, view.layout, q, ask]);
  const [added, setAdded] = useState<{ asks: string; ids: string[] }>({ asks, ids: [] });
  const steady = useSteadyRows(section, kept, asks);
  const sorted = useMemo(() => {
    const news = (added.asks === asks ? added.ids : []).flatMap(
      (id) => found.find((r) => r.id === id) ?? [],
    );
    return news.length ? [...news, ...steady.filter((r) => !news.includes(r))] : steady;
  }, [added, asks, found, steady]);
  // Back from a row's page, that row is loaded, however far down it was, and has the focus (task 219).
  const left = useRef(rowJustLeft());
  const at = left.current ? sorted.findIndex((r) => r.id === left.current) : -1;
  // One hundreds of rows down (opened from a search, say) would draw them all.
  const leftAt = at < 500 ? at : -1;
  // A table grouped by a column (task 76): every row, each group showing its first ones.
  const groupBy =
    view.layout === "table"
      ? type?.fields.find((f) => f.id === view.group && f.id !== type.titleField && groupable(f))
      : undefined;
  const everyRow = view.layout === "calendar" || view.layout === "board" || !!groupBy;
  const rows = useMemo(
    () => (everyRow ? sorted : sorted.slice(0, Math.max(limit, leftAt + 1))),
    [everyRow, sorted, limit, leftAt],
  );
  const more = sorted.length - rows.length;
  const shown = type
    ? fieldsInOrder(type.fields, type.titleField, view.order).filter(
        (f) => !view.hide?.includes(f.id),
      )
    : [];
  const titleField = type?.fields.find((f) => f.id === type.titleField);
  // Drawn with a view of his own (docs/vistas.md): it, or why it is a gallery.
  const ownKnown = useOwnViews(view.layout === "own");
  const drawn = view.layout === "own" ? ownDrawn(ownKnown, view.own) : null;
  // Boni's own records have no diagram: they are not the user's data (F6); «Mis datos» is all of it, and «Flujos»'
  // diagram is Boni's map (docs/sistema.md §4.4).
  const flows = type?.id === SYS.flows.id;
  const layouts = LAYOUTS.filter((l) => l.id !== "diagram" || !type?.system || !!type.editable).map(
    (l) =>
      flows && l.id === "diagram"
        ? { ...l, icon: <MapIcon size={14} strokeWidth={1.8} />, name: t("flows.map") }
        : l,
  );
  // What can be added to: the user's collections, Boni's that a person changes; «Flujos» not on the phone, where a
  // flow is looked at and run, never made or changed (docs/sistema.md §4.4): its rows are read only there.
  const lookOnly = flows && phoneLayout();
  const canAdd = (!type?.system || !!type.editable) && !type?.readOnly && !lookOnly;
  /** Its rows are files: a new one is chosen, not written. */
  const filed = !!type && takesFiles(type.id) && rowsAreFiles(type.titleField, all ?? []);
  /** Whether there is a new row. */
  const add = async (values: Record<string, DataValue> = {}): Promise<boolean> => {
    // «Nueva» of «Automatizaciones» opens the empty canvas and saves nothing: its first step makes it (AU-61).
    if (flows) {
      showAutomation(null);
      return false;
    }
    // One at a time: a key pressed on «Nuevo» while the server answers makes no other row.
    if (adding.current) return false;
    adding.current = true;
    // Where rows are files, a new one is a file chosen (task 213): never an empty row nobody can fill.
    try {
      if (await newFiles(source, values)) return false;
      // It takes what the filter asks for (109): «estado es Bloqueada» makes a blocked one.
      const start = {
        ...(type ? newRowValues(type, rules, deviceToday()) : {}),
        // Made while «Pendientes» is what the list shows, it is a task there, though it keeps events too (D-140).
        ...(box && events && show === "todo" ? { [box.id]: false } : {}),
        ...values,
      };
      // Money is noted down with its form, which asks whether it is spent or earned (D-144).
      if (await newByForm(source, start, data?.titles)) return false;
      const row = await addRow(source, start, server ? table : undefined);
      if (!row) return false;
      setAdded((cur) => ({ asks, ids: [row.id, ...(cur.asks === asks ? cur.ids : [])] }));
      setFresh(row.id);
      return true;
    } finally {
      adding.current = false;
    }
  };
  const ready = !!type && !!data;
  useEffect(() => {
    if (!ready || table) return;
    forgetRowLeft();
    const id = left.current;
    const place = id && section.current?.querySelector(`[data-row="${CSS.escape(id)}"]`);
    const title = place
      ? place.querySelector<HTMLElement>(".db-title-open, .db-card-title .db-cell")
      : null;
    if (title && (!document.activeElement || document.activeElement === document.body))
      focusBack(title);
    // From here on what is drawn is what «Cargar más» says.
    left.current = null;
    if (leftAt >= limit) setLimit(leftAt + 1);
  }, [ready, table]);
  // Boni's own are not in what the device keeps, which may be all there is yet (DT-52).
  if (types && !type && !isOwnType(source)) return <p className="doc-gone">{t("db.gone")}</p>;
  const newWord = flows ? t("auto.new") : t("db.new");
  return (
    <PageControls.Provider value={controls ?? NO_CONTROLS}>
      <section
        ref={section}
        className={`db${drop.over ? " dropping" : ""}`}
        {...drop.on}
        aria-label={name ?? type?.name ?? t("db.title")}
        // The rows it had stay while the server picks the new ones (I-15).
        aria-busy={server && asked?.loading ? true : undefined}
      >
        {drop.over && (
          <div className="chat-drop" aria-hidden="true">
            <span>{t("drop.here")}</span>
          </div>
        )}
        <header
          className="db-head"
          // Its options stay with rows chosen; a click on one of them lets go of them (decided 2026-10-30).
          onPointerDownCapture={() => {
            if (picked.size) setPicked(new Set());
          }}
        >
          {named ? (
            <h3 className="db-name">
              <ThingIcon of={type} size={16} none={null} className="db-icon" />
              {type && naming ? (
                <RenameInput
                  name={type.name}
                  label={t("db.nameLabel")}
                  boniAction="schema.rename_type"
                  max={MAX_NAME}
                  onDone={(name) => {
                    nameCollection(null);
                    if (name) void renameCollection(type.id, name);
                  }}
                />
              ) : (
                (name ?? type?.name ?? "…")
              )}
              {type?.system
                ? !type.editable && <SystemPill />
                : type && <ProtectionMenu type={type} />}
            </h3>
          ) : null}
          {views ? (
            <ViewTabs type={type} views={views} layouts={layouts} />
          ) : (
            <LayoutTab type={type} view={view} onView={onView} layouts={layouts} />
          )}
          <div className="db-tools">
            {type && (
              <button
                type="button"
                className={`icon-btn${view.filter?.length ? " on" : ""}`}
                title={t("db.filter")}
                aria-label={t("db.filter")}
                data-boni-action="screen.filter"
                onClick={() => setBar((b) => ({ what: "filter", n: b.n + 1 }))}
              >
                <ListFilter size={15} strokeWidth={1.8} />
              </button>
            )}
            {/* Nothing in a diagram has an order: its own button arranges the cards (problem 401). */}
            {type && view.layout !== "diagram" && (
              <button
                type="button"
                className={`icon-btn${view.sort ? " on" : ""}`}
                title={t("db.opt.sort")}
                aria-label={t("db.opt.sort")}
                onClick={() => setBar((b) => ({ what: "sort", n: b.n + 1 }))}
              >
                <ArrowUpDown size={15} strokeWidth={1.8} />
              </button>
            )}
            {query === null ? (
              <button
                type="button"
                className="icon-btn"
                title={t("db.search")}
                aria-label={t("db.search")}
                onClick={() => setQuery("")}
              >
                <Search size={15} strokeWidth={1.8} />
              </button>
            ) : (
              <input
                className="db-search"
                // biome-ignore lint/a11y/noAutofocus: the search was just asked for
                autoFocus
                value={query}
                placeholder={t("db.search")}
                aria-label={t("db.search")}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === "Escape" && setQuery(null)}
                onBlur={() => !query && setQuery(null)}
              />
            )}
            {type && (
              <ViewOptions
                type={type}
                view={view}
                onView={onView}
                views={views}
                layouts={layouts}
              />
            )}
          </div>
          {canAdd && !flows && (
            <button
              type="button"
              className="btn primary small"
              data-boni-action="entities.create"
              onClick={() => void add()}
            >
              <Plus size={14} strokeWidth={2} />
              {newWord}
            </button>
          )}
          {canAdd && flows && (
            // It opens a screen and saves nothing: no action of the list (AU-61).
            <button type="button" className="btn primary small" onClick={() => void add()}>
              <Plus size={14} strokeWidth={2} />
              {newWord}
            </button>
          )}
        </header>
        {type && <BoniFilterBar type={type} view={view} onView={onView} />}
        {type &&
        (view.filter?.length ||
          bar.what === "filter" ||
          bar.what === "rule" ||
          (view.layout !== "diagram" && (bar.what || view.sort))) ? (
          <ViewBar
            type={type}
            view={view}
            onView={onView}
            focus={bar}
            onDone={() => setBar((b) => ({ what: null, n: b.n }))}
          />
        ) : null}
        <TableFiles type={source} />
        {typeof drawn === "string" && drawn !== "waiting" && (
          <p className="db-hint">{t(NOT_DRAWN[drawn])}</p>
        )}
        {boxed && <ListShown show={show} onShow={onShow} />}
        {view.layout === "diagram" && flows ? (
          // «Automatizaciones»: Boni's map; the ones its filter or its search leaves out are not on it.
          <FlowMap
            only={
              data && (view.filter?.length || q)
                ? new Set(sorted.flatMap((r) => mapNodeOfRow(r.id) ?? []))
                : undefined
            }
          />
        ) : view.layout === "diagram" && type?.id === SYS.data.id ? (
          // «Mis datos»: every collection, the ones its filter leaves out dimmed (docs/flujos.md §4.7, F6b).
          <DataDiagram
            only={
              data && view.filter?.length
                ? new Set(sorted.flatMap((r) => dataRowTarget(r.id) ?? []))
                : undefined
            }
          />
        ) : view.layout === "diagram" && type ? (
          <DataDiagram root={type.id} />
        ) : !type || !data ? (
          failed ? (
            <LoadFailed failed={failed} again={again} />
          ) : (
            <div className="db-loading">{t("chart.loading")}</div>
          )
        ) : table && !type.system && isList(view.layout) && phoneLayout() ? (
          // On the phone, the collection's own list: a table there has room for its titles alone (254).
          <PhoneRows
            def={type}
            sections={firstRows(
              view.sort || (box && show === "todo")
                ? [{ key: "all", rows: sorted }]
                : phoneSections(type, sorted),
              limit,
            )}
            titles={data.titles}
            hide={view.hide}
            box={phoneBox(type, view) ?? null}
            inside
          />
        ) : view.layout === "table" ? (
          <TableView
            type={type}
            lookOnly={lookOnly}
            rows={rows}
            ghosts={data.ghosts ?? []}
            fields={shown}
            titles={data.titles}
            system={view.system ?? []}
            columns={data.columns ?? {}}
            onAdd={canAdd ? () => void add() : null}
            // Where a new row is a file chosen or an empty canvas, a key that goes on opens neither.
            onNext={canAdd && !type.system && !filed && !type.form ? () => add() : null}
            more={more > 0 || !!data.left}
            made={added.asks === asks ? added.ids : NO_IDS}
            addWord={newWord}
            fresh={fresh}
            back={left.current}
            picked={picked}
            onPick={setPicked}
            kept={sorted}
            part={!!data.left?.n}
            groupBy={groupBy}
            view={view}
            onView={onView}
            onFilter={(f) => {
              // Its rule last, its editor open: the one it has (moved last; the rules all apply), or a new one.
              const rules = view.filter ?? [];
              const had = rules.find((r) => !isFilterGroup(r) && r.field === f.id);
              const rule = had ?? { field: f.id, op: opsFor(f)[0] ?? "not_empty" };
              onView({ ...view, filter: [...rules.filter((r) => r !== had), rule] });
              setBar((b) => ({ what: "rule", n: b.n + 1 }));
            }}
          />
        ) : view.layout === "board" ? (
          <BoardView
            type={type}
            rows={rows}
            view={view}
            titles={data.titles}
            onAdd={add}
            fresh={fresh}
          />
        ) : view.layout === "calendar" ? (
          <CalendarView
            span={view.span ?? "month"}
            onSpan={(span) => onView({ ...view, span })}
            sources={[
              { type, rows: [...(data.ghosts ?? []), ...rows], date: view.date },
              ...also.flatMap((a) => {
                const at = types?.find((x) => x.id === a);
                return at ? [{ type: at, rows: allRows[a]?.rows ?? [] }] : [];
              }),
            ]}
            onAdd={add}
          />
        ) : drawn && typeof drawn === "object" && view.own ? (
          <OwnCards
            type={type}
            rows={rows}
            spec={drawn.spec}
            slots={view.own.slots}
            titles={data.titles}
            fresh={fresh}
          />
        ) : drawn === "waiting" ? (
          <div className="db-loading">{t("chart.loading")}</div>
        ) : (
          <CardsView
            type={lookOnly ? readOnlyOf(type) : type}
            rows={rows}
            fields={shown.filter((f) => f.id !== titleField?.id && f.id !== box?.id)}
            titles={data.titles}
            box={box}
            looked={shownRules.length > 0 || !!q || liveRules(rules ?? []).length > 0}
            gallery={view.layout === "gallery" || view.layout === "own"}
            fresh={fresh}
          />
        )}
        {/* Boni's own records have no «Nuevo»: empty, they say why. */}
        {data && type?.system && !type.editable && !data.left && sorted.length === 0 && (
          <p className="db-hint">
            {t(
              data.rows.length
                ? "db.noMatches"
                : type.id === SYS.calls.id
                  ? "db.noCalls"
                  : "db.noRecords",
            )}
          </p>
        )}
        {more > 0 && (
          <button type="button" className="db-add-row" onClick={() => setLimit((l) => l + 100)}>
            {t("db.loadMore", { n: more })}
          </button>
        )}
        {data?.left && (
          <RowsLeftLine
            here={data.rows.length}
            left={data.left}
            looked={!!q || liveRules(rules ?? []).length > 0}
            onRest={server ? undefined : () => void loadRest(source)}
          />
        )}
        {/* Over the page's bottom, so nothing above or in the table moves when rows are chosen. */}
        {type &&
          view.layout === "table" &&
          picked.size > 0 &&
          createPortal(
            <SelectionInfo type={type} rows={sorted} picked={picked} onPick={setPicked} />,
            document.body,
          )}
      </section>
    </PageControls.Provider>
  );
}

/**
 * What a table says while some rows of its collection are not here (task 213): how many are, of how many; a search or
 * a filter says it looked only in those. Nothing when all are.
 */
export function RowsLeftLine({
  here,
  left,
  looked = false,
  onRest,
}: {
  here: number;
  left: RowsLeft;
  looked?: boolean;
  onRest?: () => void;
}) {
  const t = useStore((s) => s.t);
  const locale = useStore((s) => (s.settings.language === "en" ? "en-GB" : "es-ES"));
  if (!left.n) return null;
  // «2.000»: Spanish leaves four figures together unless told.
  const say = new Intl.NumberFormat(locale, { useGrouping: "always" });
  const words = { n: say.format(here), all: say.format(here + left.n) };
  return (
    <div className="db-left">
      <span role="status">
        {t(left.loading ? "db.left.loading" : looked ? "db.left.looked" : "db.left", words)}
      </span>
      {!left.loading && left.next && onRest && (
        <button type="button" className="link-btn small" onClick={onRest}>
          {t("db.left.rest")}
        </button>
      )}
    </div>
  );
}

/**
 * Notion's filter: the rows that match every rule and every group of rules (a rule on a field that is gone is left
 * out). «Hoy», and the day a date-time falls on, are the device's, as its cells show them.
 */
export function filterRows(
  rows: DataRow[],
  type: DataType | undefined,
  rules: FilterItem[] | undefined,
): DataRow[] {
  // A rule still waiting for its value filters nothing, as in Notion (one just added from the bar), in a group too.
  const live = liveRules(rules ?? []);
  if (!type || !live.length) return rows;
  const clock = { today: deviceToday(), zone: deviceZone() };
  const typeOf = (id: string) => type.fields.find((x) => x.id === id)?.type;
  return rows.filter((row) => matchesFilters(row.values, typeOf, live, clock));
}

/** The operators that fit a field, as Notion offers them. */
export const opsFor = (f: DataField): DatabaseFilter["op"][] => opsOf(f.type);
const NO_VALUE = new Set(["empty", "not_empty", "checked", "unchecked"]);
/** Whether a rule says something already: what it is compared with is chosen, when it needs it. */
export const ruleReady = (r: DatabaseFilter) =>
  NO_VALUE.has(r.op) || (r.value !== undefined && r.value !== null && r.value !== "");

/**
 * Whether a page's control can be a rule's value on a field (its «Valor de»): a relation, an option control over a
 * relation to the same collection; a select, an option control of that field; a date, a month or a period (its
 * days); a number, a number control; any other, a text control.
 */
export function controlFits(
  c: ControlBlock,
  f: DataField,
  type: DataType,
  types: readonly DataType[] | null,
): boolean {
  switch (f.type) {
    case "relation": {
      const of = types?.find((d) => d.id === c.collection)?.fields.find((x) => x.id === c.field);
      return (
        c.kind === "option" &&
        of?.type === "relation" &&
        !!f.relation &&
        of.relation?.target === f.relation.target
      );
    }
    case "select":
    case "multiselect":
      return c.kind === "option" && c.collection === type.id && c.field === f.id;
    case "date":
    case "datetime":
      return SPAN_KINDS.includes(c.kind);
    case "number":
    case "money":
    case "duration":
      return c.kind === "number";
    default:
      return c.kind === "text";
  }
}

/**
 * What paints a rule's value in place of the views' own control: the step's view of an automation (AU-81), whose
 * value may be an expression. `fallback` is the views' own control for that field and value.
 */
export type FilterValueSlot = (
  field: DataField,
  value: DatabaseFilter["value"],
  onChange: (v: DatabaseFilter["value"]) => void,
  fallback: ReactNode,
  /** Where the rule is in the whole filter: «2», or «1.rules.0» for a rule of an advanced filter. */
  place: string,
) => ReactNode;

/** Whether the rule at that place names something that is no longer there: it is painted wrong (an automation's). */
export type BadRule = (place: string) => boolean;

/** Notion's filter rules, edited: a field, an operator that fits it, a value; add and remove. */
export function FilterEditor({
  type,
  rules,
  onChange,
  single = false,
  lead,
  valueSlot,
  place = String,
  bad,
}: {
  type: DataType;
  rules: DatabaseFilter[];
  onChange: (next: DatabaseFilter[]) => void;
  /** One rule, its chip's in the bar (task 69): no «Añadir filtro» here, the bar has its own. */
  single?: boolean;
  /** A group's rules (task 75): what goes before each rule («Donde», «y», «o»); rules, not filters. */
  lead?: (i: number) => ReactNode;
  valueSlot?: FilterValueSlot;
  /** Where each rule is in the whole filter, for `valueSlot`; by default its index. */
  place?: (i: number) => string;
  bad?: BadRule;
}) {
  const t = useStore((s) => s.t);
  const types = useStore((s) => s.dataTypes);
  const controls = useContext(PageControls);
  const put = onChange;
  const fields = type.fields;
  return (
    <>
      {rules.length === 0 && !single && <p className="muted small">{t("db.noFilter")}</p>}
      {rules.map((r, i) => {
        const f = fields.find((x) => x.id === r.field);
        const ops = f ? opsFor(f) : [];
        const set = (patch: Partial<DatabaseFilter>) =>
          put(rules.map((x, j) => (j === i ? { ...x, ...patch } : x)));
        // The page's controls that can be its value; the one it reads stays offered even if it no longer fits.
        const fit = f
          ? controls.filter((c) => c.id === r.from || controlFits(c, f, type, types))
          : [];
        return (
          <div key={`${r.field}-${i}`} className={`db-filter-row${bad?.(place(i)) ? " bad" : ""}`}>
            {lead?.(i)}
            <select
              className="input"
              aria-label={t("db.filterField")}
              aria-invalid={bad?.(place(i)) || undefined}
              value={f ? r.field : ""}
              onChange={(e) => {
                const nf = fields.find((x) => x.id === e.target.value);
                if (nf) set({ field: nf.id, op: opsFor(nf)[0] ?? "is", value: undefined });
              }}
            >
              {/* Its column was deleted: said, and the rule can be taken out or given another. */}
              {!f && <option value="">{t("db.colGone")}</option>}
              {fields.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
            {f && (
              <select
                className="input"
                aria-label={t("db.filterOp")}
                value={r.op}
                onChange={(e) => set({ op: e.target.value as DatabaseFilter["op"] })}
              >
                {!ops.includes(r.op) && <option value={r.op}>{t(`db.ops.${r.op}`)}</option>}
                {ops.map((o) => (
                  <option key={o} value={o}>
                    {t(`db.ops.${o}`)}
                  </option>
                ))}
              </select>
            )}
            {!NO_VALUE.has(r.op) && f && fit.length > 0 && (
              <select
                className="input"
                aria-label={t("db.filterFrom")}
                value={r.from ?? ""}
                onChange={(e) => {
                  const { from: _f, value: _v, ...rest } = r;
                  const from = e.target.value;
                  put(rules.map((x, j) => (j === i ? (from ? { ...rest, from } : rest) : x)));
                }}
              >
                <option value="">{t("db.filterOwn")}</option>
                {fit.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
            {!NO_VALUE.has(r.op) &&
              f &&
              r.from === undefined &&
              (valueSlot ? (
                valueSlot(
                  f,
                  r.value,
                  (value) => set({ value }),
                  <FilterValue field={f} value={r.value} onChange={(value) => set({ value })} />,
                  place(i),
                )
              ) : (
                <FilterValue field={f} value={r.value} onChange={(value) => set({ value })} />
              ))}
            <button
              type="button"
              className="icon-btn tiny"
              aria-label={t(lead ? "db.ruleRemove" : "db.filterRemove")}
              title={t(lead ? "db.ruleRemove" : "db.filterRemove")}
              onClick={() => put(rules.filter((_, j) => j !== i))}
            >
              <Trash2 size={13} strokeWidth={1.8} />
            </button>
          </div>
        );
      })}
      {!single && (
        <button
          type="button"
          className="btn ghost small"
          onClick={() => {
            const f = fields[0];
            if (f) put([...rules, { field: f.id, op: opsFor(f)[0] ?? "contains" }]);
          }}
        >
          <Plus size={14} strokeWidth={1.8} />
          {t(lead ? "db.ruleAdd" : "db.filterAdd")}
        </button>
      )}
    </>
  );
}

/** A new advanced filter (task 75): one rule on the title, as Notion starts it («Donde Título contiene…»). */
export function newGroup(type: DataType): FilterGroup | null {
  const f = type.fields.find((x) => x.id === type.titleField) ?? type.fields[0];
  return f ? { join: "and", rules: [{ field: f.id, op: opsFor(f)[0] ?? "contains" }] } : null;
}

/**
 * Notion's advanced filter (task 75): its rules, «Donde» before the first, «y» or «o» before the next (chosen on
 * the second, the same for all), «+ Añadir regla» and «Quitar filtro». The last rule removed removes the group.
 */
export function GroupEditor({
  type,
  group,
  onChange,
  valueSlot,
  place = "0",
  bad,
}: {
  type: DataType;
  group: FilterGroup;
  onChange: (next: FilterGroup | null) => void;
  valueSlot?: FilterValueSlot;
  /** Where the group is in the whole filter: its rules are `<place>.rules.<i>`. */
  place?: string;
  bad?: BadRule;
}) {
  const t = useStore((s) => s.t);
  const lead = (i: number) =>
    i === 0 ? (
      <span className="db-filter-lead">{t("db.where")}</span>
    ) : i === 1 ? (
      <select
        className="input db-filter-lead"
        aria-label={t("db.join")}
        value={group.join}
        onChange={(e) => onChange({ ...group, join: e.target.value === "or" ? "or" : "and" })}
      >
        <option value="and">{t("db.join.and")}</option>
        <option value="or">{t("db.join.or")}</option>
      </select>
    ) : (
      <span className="db-filter-lead">{t(`db.join.${group.join}`)}</span>
    );
  return (
    <div className="db-filter-group">
      <FilterEditor
        type={type}
        rules={group.rules}
        lead={lead}
        valueSlot={valueSlot}
        place={(j) => `${place}.rules.${j}`}
        bad={bad}
        onChange={(rules) => onChange(rules.length ? { ...group, rules } : null)}
      />
      <button type="button" className="btn ghost small" onClick={() => onChange(null)}>
        <Trash2 size={14} strokeWidth={1.8} />
        {t("db.filterRemove")}
      </button>
    </div>
  );
}

/**
 * A view's whole filter, edited (the settings' «Filtro»): each rule, each advanced filter, and the ways to add one.
 * The conditions of an automation's step are this same editor (AU-81), with their value painted by `valueSlot`.
 */
export function FilterItemsEditor({
  type,
  items,
  onChange,
  valueSlot,
  bad,
}: {
  type: DataType;
  items: FilterItem[];
  onChange: (next: FilterItem[]) => void;
  valueSlot?: FilterValueSlot;
  bad?: BadRule;
}) {
  const t = useStore((s) => s.t);
  const put = (i: number, next: FilterItem[]) =>
    onChange([...items.slice(0, i), ...next, ...items.slice(i + 1)]);
  const f = type.fields[0];
  const group = newGroup(type);
  return (
    <>
      {items.length === 0 && <p className="muted small">{t("db.noFilter")}</p>}
      {items.map((x, i) =>
        isFilterGroup(x) ? (
          <GroupEditor
            key={`g-${i}`}
            type={type}
            group={x}
            valueSlot={valueSlot}
            place={String(i)}
            bad={bad}
            onChange={(g) => put(i, g ? [g] : [])}
          />
        ) : (
          <FilterEditor
            key={`${x.field}-${i}`}
            type={type}
            rules={[x]}
            single
            valueSlot={valueSlot}
            place={() => String(i)}
            bad={bad}
            onChange={(one) => put(i, one)}
          />
        ),
      )}
      <div className="db-filter-adds">
        <button
          type="button"
          className="btn ghost small"
          onClick={() => f && onChange([...items, { field: f.id, op: opsFor(f)[0] ?? "contains" }])}
        >
          <Plus size={14} strokeWidth={1.8} />
          {t("db.filterAdd")}
        </button>
        <button
          type="button"
          className="btn ghost small"
          onClick={() => group && onChange([...items, group])}
        >
          <Plus size={14} strokeWidth={1.8} />
          {t("db.filterAdvanced")}
        </button>
      </div>
    </>
  );
}

/** A filter's item in words: a rule's, or a group's rules joined by «y» or «o». */
export function itemText(
  type: DataType,
  x: FilterItem,
  t: T,
  controls: readonly ControlBlock[] = [],
): string {
  return isFilterGroup(x)
    ? x.rules.map((r) => filterText(type, r, t, controls)).join(` ${t(`db.join.${x.join}`)} `)
    : filterText(type, x, t, controls);
}

/** A record's title: from its collection's rows, or asked for alone; «un registro» while neither is here. */
function recordTitle(target: string, id: string, t: T): string {
  const s = useStore.getState();
  const tf = s.dataTypes?.find((d) => d.id === target)?.titleField ?? "";
  const v = s.rows[target]?.rows.find((r) => r.id === id)?.values[tf] ?? s.recordTitles[id];
  return typeof v === "string" && v ? v : t("db.aRecord");
}

/**
 * The records a filter names, asked for when their collection's rows are not here (problem 309: after a reload the
 * chip said «un registro»). Whoever writes the filter in words uses it, to say them once they come.
 */
export function useFilterTitles(type: DataType | undefined, items: readonly FilterItem[]) {
  const ids = filterRulesOf(items)
    .flatMap((r) => {
      const f = type?.fields.find((x) => x.id === r.field);
      return f?.type === "relation" && typeof r.value === "string" ? [r.value] : [];
    })
    .join(",");
  useStore((s) => s.recordTitles);
  useEffect(() => {
    for (const id of ids ? ids.split(",") : []) void loadRecordTitle(id);
  }, [ids]);
}
/** What a date's rule asks, in words: «Hoy», «Esta semana», a day, or the first and the last of some days. */
const dateWords = (v: string | number, t: T): string =>
  v === "today"
    ? t("db.today")
    : isDayRange(v)
      ? t(`db.range.${v}`)
      : String(v)
          .split("/")
          .map((d) => day(d))
          .join(" – ");

/** A filter rule in words: "Categoría es Salud", "Fecha antes de hoy". */
export function filterText(
  type: DataType,
  r: DatabaseFilter,
  t: T,
  controls: readonly ControlBlock[] = [],
): string {
  const f = type.fields.find((x) => x.id === r.field);
  if (!f) return t("db.colGone");
  // A rule from a control is said by the control's name, «Categoría es «Categoría»».
  const from = r.from !== undefined ? controls.find((c) => c.id === r.from) : undefined;
  if (r.from !== undefined)
    return [f.name, t(`db.ops.${r.op}`), `«${from?.name ?? t("db.gone")}»`].join(" ");
  const value =
    NO_VALUE.has(r.op) || r.value === undefined
      ? ""
      : f.type === "date" || f.type === "datetime"
        ? dateWords(r.value, t)
        : f.type === "relation"
          ? recordTitle(f.relation?.target ?? "", String(r.value), t)
          : (f.options?.find((o) => o.id === r.value)?.name ??
            // The id of an option that is no longer there, or of what a column that was a list or a link asked for.
            (/^[oe]_/.test(String(r.value)) ? t("db.filter.valueGone") : String(r.value)));
  return [f.name, t(`db.ops.${r.op}`), value].filter(Boolean).join(" ");
}

function FilterValue({
  field,
  value,
  onChange,
}: {
  field: DataField;
  value: string | number | undefined;
  onChange: (v: string | number | undefined) => void;
}) {
  const t = useStore((s) => s.t);
  const types = useStore((s) => s.dataTypes);
  if (field.type === "relation")
    return <RecordValue target={field.relation?.target ?? ""} value={value} onChange={onChange} />;
  if (field.type === "select" || field.type === "multiselect")
    return (
      <select
        className="input"
        aria-label={t("db.filterValue")}
        value={String(value ?? "")}
        onChange={(e) => onChange(e.target.value || undefined)}
      >
        <option value="">—</option>
        {value !== undefined && value !== "" && !field.options?.some((o) => o.id === value) && (
          <option value={value}>{optionName(types, String(value)) ?? t("db.optionGone")}</option>
        )}
        {(field.options ?? []).map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    );
  if (field.type === "date" || field.type === "datetime")
    return <DateValue value={value} onChange={onChange} />;
  const numeric = field.type === "number" || field.type === "money" || field.type === "duration";
  return (
    <input
      className="input"
      aria-label={t("db.filterValue")}
      type={numeric ? "number" : "text"}
      defaultValue={value ?? ""}
      onBlur={(e) => {
        const v = e.target.value.trim();
        onChange(v === "" ? undefined : numeric ? Number(v) : v.slice(0, 200));
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
      }}
    />
  );
}

/**
 * A date's rule's value: «Hoy», a range from today, a day or the days between two; empty until one is chosen, when the
 * rule filters nothing (problem 313). A day goes to the rule once it is whole, and two in their order.
 */
function DateValue({
  value,
  onChange,
}: {
  value: string | number | undefined;
  onChange: (v: string | undefined) => void;
}) {
  const t = useStore((s) => s.t);
  const v = typeof value === "string" ? value : "";
  const named = !v || v === "today" || isDayRange(v);
  const [from = "", to] = named ? [] : v.split("/");
  const put = (a: string, b: string | undefined) =>
    onChange(b === undefined ? a : a <= b ? `${a}/${b}` : `${b}/${a}`);
  return (
    <>
      <select
        className="input"
        aria-label={t("db.filterValue")}
        value={named ? v : to === undefined ? "date" : "between"}
        onChange={(e) => {
          const x = e.target.value;
          const day = from || deviceToday();
          onChange(
            x === "date" ? day : x === "between" ? `${day}/${addDays(day, 6)}` : x || undefined,
          );
        }}
      >
        <option value="">—</option>
        <option value="today">{t("db.today")}</option>
        {DAY_RANGES.map((r) => (
          <option key={r} value={r}>
            {t(`db.range.${r}`)}
          </option>
        ))}
        <option value="date">{t("db.aDate")}</option>
        <option value="between">{t("db.betweenDates")}</option>
      </select>
      {!named && (
        <DayInput
          label={t(to === undefined ? "db.aDate" : "db.ops.on_or_after")}
          value={from}
          fits={(d) => to === undefined || d <= to}
          onChange={(d) => put(d, to)}
        />
      )}
      {to !== undefined && (
        <DayInput
          label={t("db.ops.on_or_before")}
          value={to}
          fits={(d) => d >= from}
          onChange={(d) => put(from, d)}
        />
      )}
    </>
  );
}

/**
 * A day of a rule. It goes to the rule as soon as it is whole and `fits` (after the first day, before the last); one
 * that does not, when it is left, and left half written it shows again the one it had.
 */
function DayInput({
  label,
  value,
  fits,
  focus,
  onText,
  onChange,
}: {
  label: string;
  value: string;
  fits: (day: string) => boolean;
  /** Just asked for: written at once. */
  focus?: boolean;
  /** What is written so far, for what may close before it is left. */
  onText?: (text: string) => void;
  onChange: (day: string) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const leave = () => {
    const day = readDay(text);
    if (day && day !== value) onChange(day);
    else setText(value);
  };
  return (
    <>
      {focus && <FocusSoon target={ref} />}
      <input
        ref={ref}
        className="input"
        type="date"
        aria-label={label}
        value={text}
        onChange={(e) => {
          const day = e.target.value;
          setText(day);
          onText?.(day);
          // «0026», a year half written, waits for the rest.
          if (readDay(day) === day && fits(day)) onChange(day);
        }}
        onBlur={leave}
        onKeyDown={(e) => e.key === "Enter" && leave()}
      />
    </>
  );
}

/** A relation's rule's record: one of its collection's, by title. Also a step's row (`picker` of a row, AU-80). */
export function RecordValue({
  target,
  value,
  onChange,
  label,
}: {
  target: string;
  value: string | number | undefined;
  onChange: (v: string | undefined) => void;
  /** What it is of, where nothing else says it. */
  label?: string;
}) {
  const t = useStore((s) => s.t);
  // An automation names a collection by its key (a trigger's row, AU-138), a field by its id.
  const of = useStore((s) => s.dataTypes?.find((d) => d.key === target)?.id ?? target);
  const { choices, loading } = useRecordChoices(of);
  const v = typeof value === "string" ? value : "";
  const known = !v || choices.some((c) => c.id === v);
  return (
    <select
      className="input"
      aria-label={label ?? t("db.filterValue")}
      aria-busy={loading || undefined}
      value={v}
      onChange={(e) => onChange(e.target.value || undefined)}
    >
      <option value="">—</option>
      {!known && <option value={v}>{loading ? t("chart.loading") : t("control.unknown")}</option>}
      {choices.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </select>
  );
}

type OptionsPanel =
  | "main"
  | "layout"
  | "props"
  | "filter"
  | "sort"
  | "group"
  | "box"
  | "date"
  | "also"
  | "system"
  | "slots";

/**
 * A view's settings (its icon; «Opciones» until task 69), as Notion's «⋯» of a view (decided 2026-11-03, task 41:
 * a view has options): the view's name, its layout, and a short list
 * saying what each is now, each with its panel (the properties shown, the filter, the order, the board's grouping
 * or the calendar's date and what else it shows, the table's system columns), and the collection's notes in the
 * sidebar. It opens on the list again.
 */
function ViewOptions({
  type,
  view,
  onView,
  views,
  layouts,
}: {
  type: DataType;
  view: DatabaseView;
  onView: (v: DatabaseView, name?: string) => void;
  /** Its saved views (task 69): this one's name, duplicate and delete here too. */
  views?: ViewsControl;
  layouts: Layouts;
}) {
  const t = useStore((s) => s.t);
  const allTypes = useStore((s) => s.dataTypes);
  const inTree = useStore((s) => s.tree?.collections.find((c) => c.id === type.id));
  const [panel, setPanel] = useState<OptionsPanel>("main");
  const selects = type.fields.filter((f) => f.type === "select");
  // A table groups its rows by any column but its title and long texts (task 76); a board, by a list.
  const groupFields =
    view.layout === "table"
      ? type.fields.filter((f) => f.id !== type.titleField && groupable(f))
      : selects;
  const dates = type.fields.filter((f) => f.type === "date" || f.type === "datetime");
  const boxes = boxesOf(type);
  const props = type.fields.filter((f) => f.id !== type.titleField);
  const others = (allTypes ?? []).filter(
    (x) => x.id !== type.id && x.fields.some((f) => f.type === "date" || f.type === "datetime"),
  );
  const rules = view.filter ?? [];
  const chosen = (id: string | undefined, list: DataField[]) =>
    (list.find((f) => f.id === id) ?? list[0])?.name ?? "";
  const count = (n: number) => (n ? String(n) : "");
  const saved = views?.list.find((v) => v.id === views.active);
  const { list: owns } = useOwnViews(view.layout === "own");
  const ownSpec = view.layout === "own" && owns?.find((v) => v.id === view.own?.view)?.spec;
  const LABEL: Record<Exclude<OptionsPanel, "main">, string> = {
    layout: t("db.layout"),
    props: t("db.opt.properties"),
    filter: t("db.opt.filter"),
    sort: t("db.opt.sort"),
    group: t("db.opt.group"),
    box: t("db.opt.box"),
    date: t("db.opt.date"),
    also: t("db.alsoShow"),
    system: t("sys.title"),
    slots: t("views.slots"),
  };
  const head =
    panel === "main" ? null : (
      <BackRow label={LABEL[panel]} back={t("db.opt.back")} onClick={() => setPanel("main")} />
    );
  return (
    <PopButton
      className="icon-btn"
      title={t("db.settings")}
      width={panel === "filter" ? 420 : 260}
      sheet="fit"
      label={<SlidersHorizontal size={15} strokeWidth={1.8} />}
      onOpenChange={(open) => {
        if (!open) setPanel("main");
      }}
    >
      {(close) =>
        panel === "main" ? (
          <div className="menu-list" role="menu" data-boni-action="pages.set_view">
            {views && saved && (
              <input
                className="menu-input"
                key={saved.id}
                defaultValue={saved.name}
                aria-label={t("db.view.name")}
                maxLength={60}
                onBlur={(e) => views.onRename(saved.id, e.currentTarget.value)}
                onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
              />
            )}
            <NextRow
              label={LABEL.layout}
              value={
                (view.layout === "own" && owns?.find((v) => v.id === view.own?.view)?.name) ||
                (layouts.find((l) => l.id === view.layout)?.name ?? t(`db.layouts.${view.layout}`))
              }
              onClick={() => setPanel("layout")}
            />
            <NextRow
              label={LABEL.props}
              value={t("db.opt.shown", {
                n: props.filter((f) => !view.hide?.includes(f.id)).length,
              })}
              onClick={() => setPanel("props")}
            />
            <NextRow
              label={LABEL.filter}
              value={count(rules.length)}
              onClick={() => setPanel("filter")}
            />
            {ownSpec && (
              <NextRow
                label={LABEL.slots}
                value={t("views.slotsFilled", {
                  n: ownSpec.slots.filter((s) => view.own?.slots[s.id]).length,
                  all: ownSpec.slots.length,
                })}
                onClick={() => setPanel("slots")}
              />
            )}
            {view.layout !== "diagram" && (
              <NextRow
                label={LABEL.sort}
                value={sortWords(type, view, true)}
                onClick={() => setPanel("sort")}
              />
            )}
            {(view.layout === "board" || view.layout === "table") && groupFields.length > 0 && (
              <NextRow
                label={LABEL.group}
                value={
                  view.layout === "table"
                    ? (groupFields.find((f) => f.id === view.group)?.name ?? "")
                    : chosen(view.group, selects)
                }
                onClick={() => setPanel("group")}
              />
            )}
            {view.layout === "list" && boxes.length > 0 && (
              <NextRow
                label={LABEL.box}
                value={viewBox(type, view)?.name ?? t("db.opt.noBox")}
                onClick={() => setPanel("box")}
              />
            )}
            {view.layout === "calendar" && dates.length > 0 && (
              <NextRow
                label={LABEL.date}
                value={chosen(view.date, dates)}
                onClick={() => setPanel("date")}
              />
            )}
            {view.layout === "calendar" && others.length > 0 && (
              <NextRow
                label={LABEL.also}
                value={count(view.also?.length ?? 0)}
                onClick={() => setPanel("also")}
              />
            )}
            {view.layout === "table" && (
              <NextRow
                label={LABEL.system}
                value={count(view.system?.length ?? 0)}
                onClick={() => setPanel("system")}
              />
            )}
            {inTree && (
              <>
                <MenuSep />
                <MenuRow
                  label={inTree.notes ? t("tree.notesHide") : t("tree.notesShow")}
                  boniAction="schema.set_tree"
                  onClick={() => void setNotesInTree(type.id, !inTree.notes)}
                />
              </>
            )}
            {views && saved && (
              <>
                <MenuSep />
                <MenuRow
                  label={t("db.view.duplicate")}
                  onClick={() => {
                    views.onDuplicate(saved.id);
                    close();
                  }}
                />
                {views.list.length > 1 && (
                  <MenuRow
                    label={t("db.view.delete")}
                    danger
                    onClick={() => {
                      views.onDelete(saved.id);
                      close();
                    }}
                  />
                )}
              </>
            )}
          </div>
        ) : panel === "layout" ? (
          <div className="menu-list">
            {head}
            <LayoutTiles close={close} type={type} layouts={layouts} view={view} onPick={onView} />
          </div>
        ) : panel === "slots" && ownSpec && view.own ? (
          <div className="menu-list scroll">
            {head}
            <OwnSlots
              type={type}
              spec={ownSpec}
              slots={view.own.slots}
              onSlots={(slots) =>
                view.own && onView({ ...view, own: { view: view.own.view, slots } })
              }
            />
            <OnlyHere
              close={close}
              type={type.id}
              own={view.own}
              onOwn={(own) => onView({ ...view, own })}
            />
          </div>
        ) : panel === "filter" ? (
          <div className="menu-list">
            {head}
            <div className="pop-section db-filters">
              <FilterItemsEditor
                type={type}
                items={rules}
                onChange={(next) => onView({ ...view, filter: next.length ? next : undefined })}
              />
            </div>
          </div>
        ) : (
          <div className="menu-list scroll" role="menu">
            {head}
            {panel === "props" && <ViewProps type={type} view={view} onView={onView} />}
            {panel === "sort" && <SortEditor type={type} view={view} onView={onView} />}
            {panel === "group" && view.layout === "table" && (
              <MenuRow
                label={t("db.opt.noGroup")}
                on={!groupFields.some((f) => f.id === view.group)}
                onClick={() => onView({ ...view, group: undefined })}
              />
            )}
            {panel === "group" &&
              groupFields.map((f) => (
                <MenuRow
                  key={f.id}
                  label={f.name}
                  on={(view.group ?? (view.layout === "table" ? "" : selects[0]?.id)) === f.id}
                  onClick={() => onView({ ...view, group: f.id })}
                />
              ))}
            {panel === "group" &&
              view.layout === "table" &&
              dates.some((f) => f.id === view.group) && (
                <>
                  <MenuSep />
                  {DAY_GROUPS.map((by) => (
                    <MenuRow
                      key={by}
                      label={t(`db.group.${by}`)}
                      on={(view.groupSpan ?? "day") === by}
                      onClick={() => onView({ ...view, groupSpan: by === "day" ? undefined : by })}
                    />
                  ))}
                </>
              )}
            {panel === "box" &&
              [...boxes, null].map((f) => (
                <MenuRow
                  key={f?.id ?? ""}
                  label={f?.name ?? t("db.opt.noBox")}
                  on={viewBox(type, view)?.id === f?.id}
                  onClick={() => onView({ ...view, box: keptBox(type, f ?? undefined) })}
                />
              ))}
            {panel === "date" &&
              dates.map((f) => (
                <MenuRow
                  key={f.id}
                  label={f.name}
                  on={(view.date ?? dates[0]?.id) === f.id}
                  onClick={() => onView({ ...view, date: f.id })}
                />
              ))}
            {panel === "also" &&
              others.map((x) => {
                const on = view.also?.includes(x.id) ?? false;
                return (
                  <MenuRow
                    key={x.id}
                    label={x.name}
                    on={on}
                    apart
                    onClick={() =>
                      onView({
                        ...view,
                        also: on
                          ? (view.also ?? []).filter((y) => y !== x.id)
                          : [...(view.also ?? []), x.id].slice(0, 10),
                      })
                    }
                  />
                );
              })}
            {panel === "system" &&
              SYSTEM_COLUMNS.map((c) => {
                const on = view.system?.includes(c) ?? false;
                return (
                  <MenuRow
                    key={c}
                    label={t(`sys.${c}`)}
                    on={on}
                    apart
                    onClick={() =>
                      onView({
                        ...view,
                        system: on
                          ? (view.system ?? []).filter((x) => x !== c)
                          : [...(view.system ?? []), c],
                      })
                    }
                  />
                );
              })}
          </div>
        )
      }
    </PopButton>
  );
}

// ---------------------------------------------------------------- table

/** A system column's value in words (dates, who, origin, size); nobody edits it. */
export function systemText(
  t: T,
  col: SystemColumn,
  c: SystemColumns | undefined,
  locale: string,
  lang: string,
): string {
  if (!c) return "";
  const date = (at: number | null) => (at ? moment(at, locale) : "");
  const who = (by: string) => whoName(t, by, c.automations?.[by]);
  switch (col) {
    case "created":
      return date(c.created);
    case "updated":
      return date(c.updated);
    case "seenAt":
      return date(c.seenAt);
    case "createdBy":
      return c.createdBy ? who(c.createdBy) : "";
    case "updatedBy":
      return c.updatedBy ? who(c.updatedBy) : "";
    case "editors":
      return c.editors.map(who).join(", ");
    case "viewers":
      return c.viewers.map(who).join(", ");
    case "origin":
      return c.origin ? t(`sys.origin.${c.origin}`) : "";
    case "version":
      return String(c.version);
    case "size":
      return bytes(c.size, lang);
  }
}

/** How wide a kind of value is by itself, in px; a column the user widened keeps its own (decided 2026-10-30). */
const WIDTH_OF: Partial<Record<string, number>> = {
  checkbox: 72,
  number: 110,
  money: 120,
  duration: 100,
  date: 140,
  datetime: 170,
  time: 90,
  select: 150,
  multiselect: 190,
  relation: 190,
  file: 130,
  email: 200,
  url: 200,
  phone: 140,
};
const widthOf = (f: DataField, title: boolean) => (title ? 280 : (WIDTH_OF[f.type] ?? 200));
/** A table's column: never narrower than its own name, up to what a text's is (problem 486: «En la …»). */
const columnWidth = (f: DataField, title: boolean) =>
  Math.max(widthOf(f, title), Math.min(200, f.name.length * 8 + 8));
/** The automations' «Estado» has room for «Con cambios» beside it (`Unpublished`), taken from «Última ejecución». */
const FLOWS_WIDTHS: Record<string, number> = { [SYS.flows.state]: 178, [SYS.flows.last]: 156 };
const NO_TITLES = {};
const SEL = 36;
const TOOLS = 44;

/** One of Boni's collections as it is where nothing of it is changed: no box to choose, no menu, no cell to edit. */
function readOnlyOf(type: DataType): DataType {
  const { editable: _changed, ...rest } = type;
  return rest;
}

/** A calculation's result as the table's foot shows it, in the user's language. */
export function calcText(res: CalcResult, field: DataField, locale: string, t: T): string | null {
  if (!res) return null;
  const n = (x: number, digits = 2) =>
    // Spanish leaves four figures together unless told, and the cells above have their point.
    new Intl.NumberFormat(locale, { maximumFractionDigits: digits, useGrouping: "always" }).format(
      x,
    );
  switch (res.kind) {
    case "count":
      return n(res.n, 0);
    case "percent":
      return `${n(res.n, 1)} %`;
    case "days":
      return t("db.calc.days", { n: n(res.n, 0) });
    case "date":
      return showValue(field, res.value, locale);
    default:
      return res.currency
        ? showValue(field, { amount: res.n, currency: res.currency }, locale)
        : field.type === "duration"
          ? showValue(field, Math.round(res.n), locale)
          : n(res.n);
  }
}

function TableView({
  type,
  lookOnly = false,
  rows,
  ghosts,
  fields,
  titles,
  system,
  columns,
  onAdd,
  onNext,
  more: moreRows,
  made,
  addWord,
  fresh,
  back,
  picked,
  onPick: setPicked,
  kept,
  part,
  groupBy,
  view,
  onView,
  onFilter,
}: {
  type: DataType;
  /** Only to look at (Boni's «Flujos» on the phone): a title opens its row, nothing is chosen, renamed or edited. */
  lookOnly?: boolean;
  rows: DataRow[];
  ghosts: DataRow[];
  fields: DataField[];
  titles: Record<string, string>;
  system: SystemColumn[];
  columns: Record<string, SystemColumns>;
  /** «Nuevo» under its rows; null: nothing is added here. */
  onAdd: (() => void) | null;
  /** A row made by Tab, from the last value of the one just written (`gridKeys`); null: Tab makes none. */
  onNext: (() => Promise<boolean>) | null;
  /** Rows of the view that are not here yet. */
  more: boolean;
  /** The rows made here just now, first in the table. */
  made: readonly string[];
  /** The add row's word: «Nuevo», or «Nueva» in «Automatizaciones» (AU-61). */
  addWord?: string;
  /** The row just made: its title is written at once. */
  fresh: string | null;
  /** The row whose page was just left: it is in the page however far down it is, for the focus to go back to it. */
  back: string | null;
  picked: Set<string>;
  onPick: React.Dispatch<React.SetStateAction<Set<string>>>;
  /** Every row the view keeps (not only those shown): what a column's calculation counts. */
  kept: DataRow[];
  /** Some of the collection's rows are not here: a calculation says of how many it is. */
  part: boolean;
  /** The column its rows are grouped by (task 76), if any. */
  groupBy?: DataField;
  /** The view, changed from a column's menu (sort, group, calculate, pin, hide, wrap). */
  view: DatabaseView;
  onView: (v: DatabaseView) => void;
  /** «Filtrar» in a column's menu: a rule on it, its editor open. */
  onFilter: (field: DataField) => void;
}) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const locale = useStore((s) => (s.settings.language === "en" ? "en-GB" : "es-ES"));
  const widths = useStore((s) => s.dataTypes?.find((x) => x.id === type.id)?.rowUi.widths);
  const sys = SYSTEM_COLUMNS.filter((c) => system.includes(c));
  // A mother's table has her daughters' rows: each one's collection is a column (docs/clases.md §2.3; D-11).
  const names = useStore((s) => s.dataTypes);
  const mixed = rows.some((r) => r.type && r.type !== type.id);
  const collectionOf = (r: DataRow) =>
    names?.find((x) => x.id === (r.type ?? type.id))?.name ?? type.name;
  // The title column first, as Notion's.
  const ordered = [
    ...fields.filter((f) => f.id === type.titleField),
    ...fields.filter((f) => f.id !== type.titleField),
  ];
  // Each column as wide as its kind of value, or as the user left it: its edge dragged (moved here without React, kept
  // when let go), a double click on it back to the usual width.
  const table = useRef<HTMLTableElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const cols: { key: string; base: number; name: string; title?: boolean }[] = [
    ...ordered.map((f) => ({
      key: f.id,
      base:
        (type.id === SYS.flows.id && FLOWS_WIDTHS[f.id]) ||
        columnWidth(f, f.id === type.titleField),
      name: f.name,
      title: f.id === type.titleField,
    })),
    ...(mixed ? [{ key: "_collection", base: 150, name: t("db.collection") }] : []),
    ...sys.map((c) => ({ key: `_sys.${c}`, base: 160, name: t(`sys.${c}`) })),
  ];
  const width = (key: string, base: number) => widths?.[key] ?? base;
  // Numbers one under another (110): to the right, with as many decimals as the one of the column that has most.
  const numeric = new Set(ordered.filter((f) => NUMERIC.has(f.type)).map((f) => f.id));
  const decimals = useMemo(() => {
    const out: Record<string, number> = {};
    for (const f of fields)
      if (f.type === "number") out[f.id] = decimalsOf(kept.map((r) => r.values[f.id]));
    return out;
  }, [kept, fields.map((f) => f.id).join(",")]);
  // Boni's own tables are read only: no boxes, no menu, no tools (their rows have nothing to be done with); in
  // «Mis datos», a row is a collection or a page, opened and deleted as one.
  const pickable = !lookOnly && (!type.system || !!type.editable);
  // In «Mis datos», Boni's own collections stay: no box, no bin, and choosing all leaves them out (problem 397).
  const stays = (r: DataRow) => type.id === SYS.data.id && !!r.fixed?.includes(type.titleField);
  const choosable = useMemo(() => kept.filter((r) => !stays(r)), [kept, type.id]);
  // «Automatizaciones»: a published automation's row has «Ejecutar» beside its bin (AU-97).
  const runnable = type.id === SYS.flows.id;
  const tree = useStore((s) => (type.id === SYS.data.id ? s.tree : null));
  const insideHere = (row: string) => tree && insideOf(t, tree, dataRowTarget(row) ?? "");
  const tools = runnable ? TOOLS + 24 : TOOLS;
  const total = (pickable ? SEL + tools : 0) + cols.reduce((n, c) => n + width(c.key, c.base), 0);
  // «Fijar» (task 76, Notion's freeze): the columns up to the pinned one stay while the rest scroll sideways.
  const pinAt = view.pin ? cols.findIndex((c) => c.key === view.pin) : -1;
  const lefts: number[] = [];
  for (let i = 0, at = pickable ? SEL : 0; i < cols.length; i++) {
    lefts.push(at);
    const c = cols[i] as (typeof cols)[number];
    at += width(c.key, c.base);
  }
  // «Ajustar texto»: this view's columns whose values wrap over several lines.
  const wraps = new Set(view.wrap ?? []);
  const stick = (i: number, own?: string) => {
    const cls = [
      own,
      numeric.has(cols[i]?.key ?? "") && "num",
      i <= pinAt && "pinned",
      i === pinAt && "pin-edge",
      wraps.has(cols[i]?.key ?? "") && "wrap",
    ]
      .filter(Boolean)
      .join(" ");
    return { className: cls || undefined, style: i <= pinAt ? { left: lefts[i] } : undefined };
  };
  const selCls = `sel-col${pinAt >= 0 ? " pinned" : ""}`;
  const selStick = pinAt >= 0 ? { style: { left: 0 } } : {};
  // «Agrupar» (task 76): the rows by a column's value, each group shut or open and showing its first rows.
  const groups = useMemo(
    () => (groupBy ? groupRows(rows, groupBy, titles, deviceZone(), view.groupSpan) : null),
    [rows, groupBy, titles, view.groupSpan],
  );
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const [shownIn, setShownIn] = useState<Record<string, number>>({});
  const span = (pickable ? 2 : 0) + cols.length;
  // The rows in the order they are on the screen (by group when grouped): what Shift takes a run of.
  const onScreen = groups
    ? groups.flatMap((g) => (closed.has(g.key) ? [] : g.rows.slice(0, shownIn[g.key] ?? 50)))
    : rows;
  const groupLabel = (key: string) => {
    const f = groupBy as DataField;
    const text = () => groupText(f, key, titles[key], t, locale);
    if (!key && f.type !== "checkbox") return <span className="db-empty">{text()}</span>;
    const option = f.options?.find((o) => o.id === key);
    if (option)
      return (
        <span className="db-pill" style={{ ["--c" as string]: optionColor(f, key) }}>
          {option.name}
        </span>
      );
    return text();
  };
  // «Calcular» (task 76): each column's result over every row the view keeps, at the table's foot.
  const calcs = Object.keys(view.calc ?? {}).filter((k) => ordered.some((f) => f.id === k));
  const results = useMemo(() => {
    const out: Record<string, string | null> = {};
    for (const k of calcs) {
      const f = ordered.find((x) => x.id === k);
      const c = view.calc?.[k];
      if (f && c) out[k] = calcText(calcValue(c, f, kept, currencyIn(type, f)), f, locale, t);
    }
    return out;
  }, [kept, calcs.join(","), JSON.stringify(view.calc), locale]);
  const grab = (key: string, from: number) => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const el = table.current;
    // The table's own column, and the one of the head that stays at the top when it shows.
    const both = [...(el?.closest(".db-table-box")?.querySelectorAll<HTMLElement>("table") ?? [])];
    const cols = both.flatMap((x) => [
      ...x.querySelectorAll<HTMLElement>(`col[data-key="${CSS.escape(key)}"]`),
    ]);
    if (!el || !cols.length) return;
    const x0 = e.clientX;
    let now = from;
    el.classList.add("resizing");
    const move = (ev: PointerEvent) => {
      now = Math.max(48, Math.min(1600, Math.round(from + ev.clientX - x0)));
      for (const col of cols) col.style.width = `${now}px`;
      for (const x of both) x.style.width = `${total - from + now}px`;
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      el.classList.remove("resizing");
      if (now !== from) setColumnWidth(type.id, key, now);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  // Rows chosen (decided 2026-10-30): a row's box, or a click left of it; Ctrl adds or takes out, Shift a run.
  const anchor = useRef<string | null>(null);
  // Choosing a row where nothing takes the focus (the margin, the right button) gives it to the table: the keys
  // below act on the rows only from there. A frame later, once the browser has moved the focus for the click.
  const focusTable = () =>
    requestAnimationFrame(() => {
      const el = table.current;
      if (el && !el.contains(document.activeElement)) el.focus({ preventScroll: true });
    });
  const choose = (
    id: string,
    e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean },
    box = false,
  ) => {
    focusTable();
    if (!choosable.some((r) => r.id === id)) return;
    setPicked((cur) => {
      if (e.shiftKey && anchor.current) {
        const a = onScreen.findIndex((r) => r.id === anchor.current);
        const b = onScreen.findIndex((r) => r.id === id);
        if (a >= 0 && b >= 0) {
          const [from, to] = a <= b ? [a, b] : [b, a];
          const run = onScreen.slice(from, to + 1).filter((r) => !stays(r));
          return new Set([...cur, ...run.map((r) => r.id)]);
        }
      }
      anchor.current = id;
      if (e.ctrlKey || e.metaKey || box) {
        const next = new Set(cur);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      }
      return new Set([id]);
    });
  };
  // Rows gone (deleted, filtered out) leave the selection.
  useEffect(() => {
    setPicked((cur) => {
      if (!cur.size) return cur;
      const here = new Set(kept.map((r) => r.id));
      const next = new Set([...cur].filter((id) => here.has(id)));
      return next.size === cur.size ? cur : next;
    });
  }, [kept]);
  const remove = (ids: string[]) => {
    setPicked(new Set());
    // Files a page shows are asked about first: kept, they are chosen again.
    void deleteRows(type.id, ids).then((gone) => !gone && setPicked(new Set(ids)));
  };
  // Starting to edit a cell lets go of them: a later Supr would delete rows no longer in mind (problem 25).
  const letGo = () => setPicked((cur) => (cur.size ? new Set() : cur));
  const rename = (id: string, typed?: string) => {
    letGo();
    setRenaming({ id, typed });
  };
  // Esc lets go of them (before App's Esc, which leaves «Mis datos»); Supr or Retroceso alone (no Ctrl, Alt, Meta or Shift),
  // with the focus in this table, sends them to the trash: never while a cell is being written or a menu, a dialog
  // or the search is open (Esc is theirs then).
  useEffect(() => {
    if (!picked.size) return;
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el?.closest("input:not([type='checkbox']), textarea, select, [contenteditable='true']"))
        return;
      // In Boni's window (F9) Esc is the window's.
      if (el?.closest(".boni-window, .boni-docked")) return;
      if (document.querySelector(".pop-box, .modal, .find-box")) return;
      if (e.key === "Escape") setPicked(new Set());
      else if (
        (e.key === "Delete" || e.key === "Backspace") &&
        !(e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) &&
        table.current?.contains(el)
      )
        remove([...picked]);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  });
  // On a collection's own page the whole margin left of the table, up to the sidebar, lights the row beside the
  // pointer and chooses it with a click (decided 2026-10-30). Anywhere else, a click outside the block lets go.
  const [lit, setLit] = useState<string | null>(null);
  const beside = useRowBeside();
  useEffect(() => {
    const el = table.current;
    const block = el?.closest(".db");
    if (!el || !block || !pickable) return;
    const page = el.closest<HTMLElement>(".content.is-collection");
    const rowAt = (x: number, y: number) => {
      if (!page || x >= el.getBoundingClientRect().left || x < page.getBoundingClientRect().left)
        return null;
      for (const tr of el.querySelectorAll<HTMLElement>("tbody tr[data-row]")) {
        const r = tr.getBoundingClientRect();
        if (y < r.top || y >= r.bottom) continue;
        return choosable.some((x) => x.id === tr.dataset.row) ? (tr.dataset.row ?? null) : null;
      }
      return null;
    };
    const move = (e: PointerEvent) => {
      const id = rowAt(e.clientX, e.clientY);
      setLit((cur) => (cur === id ? cur : id));
    };
    const leave = () => setLit(null);
    const down = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const id = rowAt(e.clientX, e.clientY);
      const target = e.target as Element;
      if (id) {
        e.preventDefault();
        choose(id, e);
      } else if (
        picked.size &&
        !block.contains(target) &&
        !target.closest?.(".pop-box, .modal, .find-box, .toast, .db-selinfo")
      )
        setPicked(new Set());
    };
    page?.addEventListener("pointermove", move);
    page?.addEventListener("pointerleave", leave);
    document.addEventListener("pointerdown", down);
    return () => {
      page?.removeEventListener("pointermove", move);
      page?.removeEventListener("pointerleave", leave);
      document.removeEventListener("pointerdown", down);
    };
  });
  useEffect(() => {
    const page = table.current?.closest(".content");
    page?.classList.toggle("db-gutter-on", lit !== null);
    return () => page?.classList.remove("db-gutter-on");
  }, [lit]);
  // The cell the keyboard comes to is seen whole: the browser leaves one that shows in part as it is, cut by the
  // table's edge. The pinned columns stay over the rest, so it stops beside them.
  const pinnedWidth =
    pinAt < 0 ? 0 : (lefts[pinAt] ?? 0) + width(cols[pinAt]?.key ?? "", cols[pinAt]?.base ?? 0);
  useEffect(() => {
    const el = table.current;
    const wrap = el?.parentElement;
    if (!el || !wrap) return;
    const seen = (e: FocusEvent) => {
      const target = e.target as HTMLElement;
      const td = target.closest("td");
      if (!td || td.classList.contains("pinned") || target.closest(".pop-box, .db-input")) return;
      if (!target.matches(":focus-visible")) return;
      const [cell, box] = [td.getBoundingClientRect(), wrap.getBoundingClientRect()];
      const left = box.left + pinnedWidth;
      if (cell.left < left) wrap.scrollLeft -= Math.ceil(left - cell.left);
      else if (cell.right > box.right)
        wrap.scrollLeft += Math.ceil(Math.min(cell.right - box.right, cell.left - left));
    };
    el.addEventListener("focusin", seen);
    return () => el.removeEventListener("focusin", seen);
  }, [pinnedWidth]);
  // Every row the view keeps, loaded or not (167): what «Seleccionar todas» says.
  const all = choosable.length > 0 && choosable.every((r) => picked.has(r.id));
  const some = picked.size > 0;
  // The right button: the row's menu (a row not chosen is chosen alone first, as in a file manager).
  const [menu, setMenu] = useState<{ x: number; y: number; row: DataRow } | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; typed?: string } | null>(null);
  useLayoutEffect(() => {
    if (fresh) setRenaming({ id: fresh });
  }, [fresh]);
  // A column's menu (task 40): a click on its name opens it under the name, the right button where the pointer is.
  const [colMenu, setColMenu] = useState<{
    x: number;
    y: number;
    field: DataField;
    panel?: "calc";
  } | null>(null);
  /** The columns a column's menu can put it in the place of, on each side. */
  const besideOf = (id: string) => {
    const ids = ordered.filter((f) => f.id !== type.titleField).map((f) => f.id);
    const i = ids.indexOf(id);
    return i < 0 ? {} : { left: ids[i - 1], right: ids[i + 1] };
  };
  const fieldOf = (key: string) => (pickable ? ordered.find((f) => f.id === key) : undefined);
  // A column put beside another opens its own menu once it is in the table, to be named (Notion's).
  const [named, setNamed] = useState<string | null>(null);
  useEffect(() => {
    if (!named) return;
    const field = ordered.find((f) => f.id === named);
    const th = table.current?.querySelector<HTMLElement>(`th[data-key="${CSS.escape(named)}"]`);
    if (!field || !th) return;
    const r = th.getBoundingClientRect();
    setColMenu({ x: r.left, y: r.bottom + 4, field });
    setNamed(null);
  });
  // A column dragged by its name takes another's place (172); the title and Boni's own stay where they are.
  const movable = (key: string) => key !== type.titleField && ordered.some((f) => f.id === key);
  const drag = useReorder(
    cols.map((c) => c.key),
    (id, to) => movable(to) && onView(withColumnAt(type, view, id, to)),
  );
  const head = (key: string, base: number, name: string, i: number, title?: boolean) => (
    <th
      key={key}
      data-key={key}
      {...stick(
        i,
        [title ? "is-title" : key.startsWith("_sys.") ? "sys-col" : "", drag.mark(key)].join(" "),
      )}
      {...(movable(key) ? drag.place(key) : {})}
      onContextMenu={(e) => {
        const field = fieldOf(key);
        if (!field) return;
        e.preventDefault();
        setColMenu({ x: e.clientX, y: e.clientY, field });
      }}
    >
      {fieldOf(key) ? (
        <button
          type="button"
          className="th-name th-button"
          {...(movable(key) ? drag.grab(key) : {})}
          onClick={(e) => {
            const field = fieldOf(key);
            const r = e.currentTarget.getBoundingClientRect();
            if (field) setColMenu({ x: r.left, y: r.bottom + 4, field });
          }}
        >
          {name}
        </button>
      ) : (
        <span className="th-name">{name}</span>
      )}
      <span
        className="col-resize"
        title={t("db.resize")}
        aria-hidden="true"
        onPointerDown={grab(key, width(key, base))}
        onDoubleClick={() => resetColumnWidth(type.id, key)}
      />
    </th>
  );
  const rowLine = (r: DataRow) => {
    const on = picked.has(r.id);
    const name = titleOf(type, r) || t("page.untitled");
    return (
      <tr
        key={r.id}
        data-row={r.id}
        {...pointRow(t, type, r)}
        className={
          [on && "selected", lit === r.id && "lit", beside === r.id && "beside"]
            .filter(Boolean)
            .join(" ") || undefined
        }
        onContextMenu={(e) => {
          if (!pickable) return;
          e.preventDefault();
          if (!picked.has(r.id)) {
            setPicked(stays(r) ? new Set() : new Set([r.id]));
            if (!stays(r)) anchor.current = r.id;
          }
          // At once: the menu takes the focus from the table, and gives it back there.
          if (!table.current?.contains(document.activeElement))
            table.current?.focus({ preventScroll: true });
          setMenu({ x: e.clientX, y: e.clientY, row: r });
        }}
      >
        {pickable && (
          <td
            className={selCls}
            {...selStick}
            onClick={(e) => {
              if ((e.target as HTMLElement).closest("input")) return;
              choose(r.id, e);
            }}
          >
            {!stays(r) && (
              <input
                type="checkbox"
                className="db-check"
                checked={on}
                aria-label={`${t("db.select")}: ${name}`}
                onChange={() => {}}
                onClick={(e) => {
                  e.stopPropagation();
                  choose(r.id, e, true);
                }}
              />
            )}
          </td>
        )}
        {ordered.map((f, i) => (
          <td
            key={f.id}
            {...stick(i, f.id === type.titleField ? "is-title" : undefined)}
            // Where a record's values are written (F10): what Boni over the screen points at.
            data-boni-action="entities.update"
            // A value's button or box pressed starts its edit (a title's is `rename`: a click on it opens the row).
            onClickCapture={(e) => {
              if (f.id !== type.titleField && (e.target as Element).closest(".db-cell, .db-check"))
                letGo();
            }}
            // The same when it is written over or opened with F2; the cell itself keeps the key.
            onKeyDownCapture={(e) => {
              if ((isTyping(e) || e.key === "F2") && (e.target as Element).matches(".db-cell"))
                letGo();
            }}
          >
            {/* Boni's records: text; in «Mis datos» a title opens what it is, the rest as Cell says. */}
            {type.system && (!type.editable || lookOnly) && f.id !== type.titleField ? (
              <span className="db-ro">{readText(f, r.values[f.id], locale, decimals[f.id])}</span>
            ) : type.system && !type.editable && !runRowTarget(r.id) ? (
              <span className="db-ro">{readText(f, r.values[f.id], locale, decimals[f.id])}</span>
            ) : f.id === type.titleField ? (
              <TitleCell
                type={lookOnly ? readOnlyOf(type) : type}
                field={f}
                row={r}
                renaming={renaming?.id === r.id}
                typed={renaming?.typed}
                onRename={(yes, typed) => (yes ? rename(r.id, typed) : setRenaming(null))}
                onChoose={(e) => choose(r.id, e)}
              />
            ) : (
              <Cell type={type} field={f} row={r} titles={titles} decimals={decimals[f.id]} />
            )}
            {f.id === SYS.flows.state && <Unpublished row={r} />}
          </td>
        ))}
        {mixed && (
          <td>
            <span className="db-ro">{collectionOf(r)}</span>
          </td>
        )}
        {sys.map((c) => {
          const text = systemText(t, c, columns[r.id], locale, lang);
          return (
            <td key={c} className="sys-col">
              <span className="sys-cell" title={text}>
                {text}
              </span>
            </td>
          );
        })}
        {pickable && (
          <td className={runnable ? "row-tools two" : "row-tools"}>
            {runnable &&
              automationRowTarget(r.id) &&
              // One only Boni's code starts («El gasto llega al aviso») is not run by hand (AU-220; task 222).
              !r.byBoni &&
              r.values[SYS.flows.state] !== SYS.flows.unpublished && (
                <button
                  type="button"
                  className="icon-btn tiny"
                  data-boni-action="automations.run"
                  title={t(DO.run)}
                  aria-label={`${t(DO.run)}: ${name}`}
                  onClick={() =>
                    showAutomation(automationRowTarget(r.id) as string, { start: true })
                  }
                >
                  <Play size={13} strokeWidth={1.8} />
                </button>
              )}
            {/* A row that stays as it is (Boni's own, in «Mis datos») is not deleted either. */}
            {!r.fixed?.includes(type.titleField) && (
              <button
                type="button"
                className="icon-btn tiny"
                // Not where Tab leads from the last value: Enter there took the row away (task 384).
                tabIndex={-1}
                // A collection with something inside is not deleted: its bin is off and says why (D-145).
                disabled={!!insideHere(r.id)}
                title={insideHere(r.id) ?? t("db.delete")}
                aria-label={`${t("db.delete")}: ${[name, insideHere(r.id)].filter(Boolean).join(" · ")}`}
                onClick={() => remove([r.id])}
              >
                <Trash2 size={13} strokeWidth={1.8} />
              </button>
            )}
          </td>
        )}
      </tr>
    );
  };
  const lines: TableLine[] = groups
    ? groups.flatMap((g) => {
        const shut = closed.has(g.key);
        const max = shownIn[g.key] ?? 50;
        const headOf = {
          key: `g-${g.key}`,
          render: () => (
            <tr className="db-group-row">
              <td colSpan={span}>
                <button
                  type="button"
                  className="db-group-head"
                  aria-expanded={!shut}
                  onClick={() =>
                    setClosed((cur) => {
                      const next = new Set(cur);
                      if (next.has(g.key)) next.delete(g.key);
                      else next.add(g.key);
                      return next;
                    })
                  }
                >
                  <ChevronRight size={14} strokeWidth={2} className="db-group-chev" />
                  {groupLabel(g.key)}
                  <span className="db-group-n">{g.rows.length}</span>
                </button>
              </td>
            </tr>
          ),
        };
        if (shut) return [headOf];
        const more = {
          key: `more-${g.key}`,
          render: () => (
            <tr className="db-group-more">
              <td colSpan={span}>
                <button
                  type="button"
                  className="db-add-row"
                  onClick={() => setShownIn((m) => ({ ...m, [g.key]: max + 100 }))}
                >
                  {t("db.loadMore", { n: g.rows.length - max })}
                </button>
              </td>
            </tr>
          ),
        };
        // A record of several values is in several groups: its line's key says which.
        const own = g.rows
          .slice(0, max)
          .map((r) => ({ key: `${g.key}/${r.id}`, id: r.id, render: () => rowLine(r) }));
        return [headOf, ...own, ...(g.rows.length > max ? [more] : [])];
      })
    : rows.map((r) => ({ key: r.id, id: r.id, render: () => rowLine(r) }));
  const heads = (own: boolean) => (
    <>
      <colgroup>
        {pickable && <col style={{ width: SEL }} />}
        {cols.map((c) => (
          <col key={c.key} data-key={c.key} style={{ width: width(c.key, c.base) }} />
        ))}
        {pickable && <col style={{ width: tools }} />}
      </colgroup>
      <thead>
        <tr>
          {pickable && (
            <th className={selCls} {...selStick}>
              {choosable.length > 0 && (
                <input
                  type="checkbox"
                  className="db-check"
                  aria-label={t("db.selectAll")}
                  checked={all}
                  ref={(el) => {
                    if (el) el.indeterminate = some && !all;
                  }}
                  onChange={() => setPicked(all ? new Set() : new Set(choosable.map((r) => r.id)))}
                />
              )}
            </th>
          )}
          {cols.map((c, i) => head(c.key, c.base, c.name, i, c.title))}
          {pickable && (
            <th className="row-tools" aria-label={t("db.actions")}>
              {own && columnsEditable(type) && <AddColumn type={type} />}
            </th>
          )}
        </tr>
      </thead>
    </>
  );
  return (
    <div className="db-table-box">
      <StickyHead wrap={wrap} width={total}>
        {() => (
          <table className="db-table fixed" style={{ width: total }}>
            {heads(false)}
          </table>
        )}
      </StickyHead>
      <div className={`db-table-wrap${pickable ? "" : " no-boxes"}`} ref={wrap}>
        <table
          ref={table}
          tabIndex={-1}
          onKeyDown={(e) => gridKeys(e, { rename, add: onNext, more: moreRows, made })}
          {...writing}
          data-boni-action="entities.query"
          className={`db-table fixed${some ? " has-picked" : ""}`}
          style={{ width: total }}
        >
          {heads(true)}
          {/* Pending proposals first, dashed: read only, accepted or rejected here (decided 2026-10-22). */}
          {ghosts.length > 0 && (
            <tbody>
              {ghosts.map((r) => (
                <tr key={r.id} className="ghost-row" {...pointRow(t, type, r)}>
                  {pickable && <td className={selCls} {...selStick} />}
                  {ordered.map((f, i) => (
                    <td key={f.id} {...stick(i, f.id === type.titleField ? "is-title" : undefined)}>
                      <div className="ghost-cell">
                        {f.id === type.titleField ? (
                          <button
                            type="button"
                            className="ghost-text ghost-open"
                            title={t("inbox.open")}
                            onClick={() => void openProposal(r.ghost as string)}
                          >
                            {ghostText(f, r.values[f.id], locale) || t("page.untitled")}
                          </button>
                        ) : (
                          <span className="ghost-text">{ghostText(f, r.values[f.id], locale)}</span>
                        )}
                        {f.id === type.titleField && (
                          <>
                            <span className="ghost-tag">{t("ghost.proposed")}</span>
                            <button
                              type="button"
                              className="icon-btn tiny"
                              title={t("inbox.accept")}
                              aria-label={`${t("inbox.accept")}: ${titleOf(type, r)}`}
                              onClick={() => void decideGhost(type.id, r.ghost as string, true)}
                            >
                              <Check size={13} strokeWidth={2} />
                            </button>
                            <button
                              type="button"
                              className="icon-btn tiny"
                              title={t("inbox.reject")}
                              aria-label={`${t("inbox.reject")}: ${titleOf(type, r)}`}
                              onClick={() => void decideGhost(type.id, r.ghost as string, false)}
                            >
                              <X size={13} strokeWidth={2} />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  ))}
                  {mixed && <td />}
                  {sys.map((c) => (
                    <td key={c} className="sys-col" />
                  ))}
                  {pickable && <td className="row-tools" />}
                </tr>
              ))}
            </tbody>
          )}
          <TableLines lines={lines} span={span} keep={renaming?.id ?? back} />
          {calcs.length > 0 && (
            <tfoot>
              <tr className="db-calc-row">
                {pickable && <td className={selCls} {...selStick} />}
                {cols.map((c, i) => {
                  const f = fieldOf(c.key);
                  const calc = view.calc?.[c.key];
                  return (
                    <td key={c.key} {...stick(i)}>
                      {f && (
                        <button
                          type="button"
                          className={`db-calc${calc ? " on" : ""}`}
                          data-boni-action="schema.set_view"
                          onClick={(e) => {
                            const r = e.currentTarget.getBoundingClientRect();
                            setColMenu({ x: r.left, y: r.bottom + 4, field: f, panel: "calc" });
                          }}
                        >
                          <span className="db-calc-name">
                            {!calc
                              ? t("db.col.calc")
                              : part
                                ? t("db.calc.part", {
                                    calc: t(`db.calc.short.${calc}`),
                                    n: new Intl.NumberFormat(locale, {
                                      useGrouping: "always",
                                    }).format(kept.length),
                                  })
                                : t(`db.calc.short.${calc}`)}
                          </span>
                          {calc && <span className="db-calc-value">{results[c.key] ?? "—"}</span>}
                        </button>
                      )}
                    </td>
                  );
                })}
                {pickable && <td className="row-tools" />}
              </tr>
            </tfoot>
          )}
        </table>
        {onAdd && (
          <button type="button" className="db-add-row" onClick={onAdd}>
            <Plus size={14} strokeWidth={1.8} />
            {addWord ?? t("db.new")}
          </button>
        )}
      </div>
      <MoreRight wrap={wrap} width={total} />
      <SideScroll wrap={wrap} width={total} />
      {colMenu && (
        <ColumnMenu
          type={type}
          // As it is now: an answer on its way when the menu opened, or another device, may have changed it since.
          field={type.fields.find((f) => f.id === colMenu.field.id) ?? colMenu.field}
          view={view}
          onView={onView}
          onFilter={onFilter}
          onInserted={setNamed}
          onMove={(to) => onView(withColumnAt(type, view, colMenu.field.id, to))}
          beside={besideOf(colMenu.field.id)}
          start={colMenu.panel}
          x={colMenu.x}
          y={colMenu.y}
          onClose={() => setColMenu(null)}
        />
      )}
      {menu && (
        <RowMenu
          at={menu}
          type={type}
          row={menu.row}
          many={picked.size}
          stays={stays(menu.row)}
          inside={insideHere(menu.row.id) || null}
          onRename={() => rename(menu.row.id)}
          onDelete={() => remove(picked.size > 1 ? [...picked] : [menu.row.id])}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
}

/**
 * A row's menu where the pointer is: a right click on a table's row or on a card (task 42). With more than one
 * row chosen it is theirs: only deleting them.
 */
function RowMenu({
  at,
  type,
  row,
  many = 0,
  stays,
  inside,
  onRename,
  onDelete,
  onClose,
}: {
  at: { x: number; y: number };
  type: DataType;
  row: DataRow;
  many?: number;
  /** One of Boni's own collections, in «Mis datos»: it is not deleted. */
  stays?: boolean;
  /** What a collection has inside, in «Mis datos»: it is not deleted until it is empty (D-145). */
  inside?: string | null;
  onRename: () => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const t = useStore((s) => s.t);
  const types = useStore((s) => s.dataTypes);
  const [sub, setSub] = useState<"move" | "start" | null>(null);
  const starts = useRowStarts(row.type ?? type.id, many <= 1);
  // Where a record may go (F10, `entities.move`): the owner's other collections, never Boni's own.
  const from = row.type ?? type.id;
  const targets = (types ?? []).filter((x) => !x.system && !x.readOnly && x.id !== from);
  // The collections take the menu's place, and the keyboard with it, as the automations do (task 258).
  const places = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (sub === "move") places.current?.querySelector<HTMLElement>("button")?.focus();
  }, [sub]);
  return (
    <PointMenu x={at.x} y={at.y} label={t("db.rowMenu")} focusBack onClose={onClose}>
      {(close) =>
        sub === "start" && starts ? (
          <RowStartList starts={starts} row={row.id} close={close} />
        ) : sub === "move" ? (
          <div ref={places} className="menu-list" role="menu" aria-label={t("db.moveTo")}>
            {targets.map((x) => (
              <MenuRow
                key={x.id}
                label={x.name}
                onClick={() => {
                  close();
                  void moveRowTo(from, row.id, x.id);
                }}
              />
            ))}
          </div>
        ) : (
          <div className="menu-list" role="menu">
            {many <= 1 && (
              <>
                <MenuRow
                  icon={<Maximize2 size={14} strokeWidth={1.8} />}
                  label={t("db.open")}
                  boniAction="entities.get"
                  onClick={() => {
                    close();
                    void openRow(row.type ?? type.id, row.id);
                  }}
                />
                <MenuRow
                  icon={<Network size={14} strokeWidth={1.8} />}
                  label={t("map.show")}
                  onClick={() => {
                    close();
                    showMapOf(row.type ?? type.id, row.id);
                  }}
                />
                {/* Where a record comes from (docs/sistema.md §4.4): Boni's own records come from nowhere. */}
                {!type.system && (
                  <MenuRow
                    icon={<Info size={14} strokeWidth={1.8} />}
                    label={t("origin.ask")}
                    boniAction="entities.origin"
                    onClick={() => {
                      close();
                      const title = row.values[type.titleField];
                      void showOrigin(row.id, typeof title === "string" ? title : "");
                    }}
                  />
                )}
                {/* Not where its name is not changed (an automation's is, in its editor; task 222). */}
                {fieldEditable(type, type.titleField, row) && (
                  <MenuRow
                    icon={<Pencil size={14} strokeWidth={1.8} />}
                    label={t("db.rename")}
                    onClick={() => {
                      close();
                      onRename();
                    }}
                  />
                )}
                {!type.system && !type.readOnly && (
                  <MenuRow
                    icon={<Copy size={14} strokeWidth={1.8} />}
                    label={t("db.duplicate")}
                    boniAction="entities.create"
                    onClick={() => {
                      close();
                      void duplicateRow(from, row.id, titleOf(type, row), type.id);
                    }}
                  />
                )}
                {!type.system && targets.length > 0 && (
                  <MenuRow
                    icon={<FolderInput size={14} strokeWidth={1.8} />}
                    label={`${t("db.moveTo")}…`}
                    boniAction="entities.move"
                    onClick={() => setSub("move")}
                  />
                )}
                {/* The automations that ask for one of its collection (AU-138). */}
                {starts && (
                  <MenuRow
                    icon={<Workflow size={14} strokeWidth={1.8} />}
                    label={`${t("row.start")}…`}
                    disabled={starts.asking}
                    onClick={() => setSub("start")}
                  />
                )}
                <MenuRow
                  icon={<Link size={14} strokeWidth={1.8} />}
                  label={t("db.copyLink")}
                  onClick={() => {
                    close();
                    void navigator.clipboard
                      ?.writeText(`boni://note?id=${row.id}`)
                      .then(() => toast(t("db.linkCopied")))
                      .catch(() => {});
                  }}
                />
                {!stays && <MenuSep />}
              </>
            )}
            {!stays && (
              <MenuRow
                icon={<Trash2 size={14} strokeWidth={1.8} />}
                label={many > 1 ? t("db.deleteN", { n: many }) : t("db.delete")}
                sub={many <= 1 && inside ? inside : undefined}
                disabled={many <= 1 && !!inside}
                danger
                boniAction="entities.delete"
                onClick={() => {
                  close();
                  onDelete();
                }}
              />
            )}
          </div>
        )
      }
    </PointMenu>
  );
}

/** Beside an automation's state: its draft is not the version that runs (AU-95), in the editor's word. */
function Unpublished({ row }: { row: DataRow }) {
  const t = useStore((s) => s.t);
  return row.changes ? (
    <span className="db-changes" title={t("auto.pub.changes")}>
      {t(PUBLISH_STATES.changes)}
    </span>
  ) : null;
}

/**
 * A card's right button (the board, the list and the gallery; task 42): the row's menu where the pointer is, and
 * the card whose title is being renamed. Boni's own collections and those a connector fills have none.
 */
function useCardMenu(type: DataType, fresh: string | null) {
  const [menu, setMenu] = useState<{ x: number; y: number; row: DataRow } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  // The card just made: its title is written at once.
  useLayoutEffect(() => {
    if (fresh) setRenaming(fresh);
  }, [fresh]);
  const onMenu = (row: DataRow) => (e: React.MouseEvent) => {
    if (type.system || type.readOnly) return;
    // A value being written keeps the system's own menu.
    if ((e.target as HTMLElement).closest("input, textarea, [contenteditable='true']")) return;
    e.preventDefault();
    setMenu({ x: e.clientX, y: e.clientY, row });
  };
  const node = menu && (
    <RowMenu
      at={menu}
      type={type}
      row={menu.row}
      onRename={() => setRenaming(menu.row.id)}
      onDelete={() => void deleteRows(type.id, [menu.row.id])}
      onClose={() => setMenu(null)}
    />
  );
  return { onMenu, node, renaming, done: () => setRenaming(null), open: menu?.row.id };
}

/** The rows chosen in a table, in a bar over the page's bottom: how many, open one, delete them, let go (decided
 * 2026-10-30). */
function SelectionInfo({
  type,
  rows,
  picked,
  onPick,
}: {
  type: DataType;
  rows: DataRow[];
  picked: Set<string>;
  onPick: (s: Set<string>) => void;
}) {
  const t = useStore((s) => s.t);
  const one = picked.size === 1 ? rows.find((r) => picked.has(r.id)) : undefined;
  return (
    <div className="db-selinfo" role="toolbar" aria-label={t("db.selection")}>
      <span className="db-selinfo-count">
        {picked.size === 1 ? t("db.selectedOne") : t("db.selected", { n: picked.size })}
      </span>
      {one && (
        <button
          type="button"
          className="btn ghost small"
          onClick={() => void openRow(one.type ?? type.id, one.id)}
        >
          {t("db.open")}
        </button>
      )}
      <button
        type="button"
        className="btn ghost small danger"
        onClick={() => {
          onPick(new Set());
          void deleteRows(type.id, [...picked]).then((gone) => !gone && onPick(picked));
        }}
      >
        <Trash2 size={13} strokeWidth={1.8} />
        {picked.size === 1 ? t("db.delete") : t("db.deleteN", { n: picked.size })}
      </button>
      <button
        type="button"
        className="icon-btn tiny"
        title={t("db.unselect")}
        aria-label={t("db.unselect")}
        onClick={() => onPick(new Set())}
      >
        <X size={13} strokeWidth={2} />
      </button>
    </div>
  );
}

/** A row's title in a table (decided 2026-10-30): a click opens the row, a double click renames it in place. */
function TitleCell({
  type,
  field,
  row,
  renaming,
  typed,
  onRename,
  onChoose,
}: {
  type: DataType;
  field: DataField;
  row: DataRow;
  renaming: boolean;
  /** What was typed over the title, which starts its new name. */
  typed?: string;
  onRename: (yes: boolean, typed?: string) => void;
  onChoose: (e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }) => void;
}) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  // In Boni's own tables a name is what the row is: a page's has its limit; a collection's, an automation's, another.
  const named = type.system
    ? {
        ...field,
        max: row.values[SYS.data.kind] === SYS.data.page ? PAGE_LIMITS.title : MAX_NAME,
      }
    : field;
  const timer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  if (renaming)
    return (
      <TextCell
        row={row.id}
        field={named}
        value={row.values[field.id] ?? null}
        startEditing
        typed={typed}
        onDone={() => onRename(false)}
        onSave={(v, from) => void editCell(type.id, row.id, field.id, v, from)}
      />
    );
  const title = titleShown(type, showValue(field, row.values[field.id] ?? null, localeOf(lang)));
  return (
    <button
      type="button"
      className="db-cell db-title-open"
      title={fieldEditable(type, field.id, row) ? t("db.titleHint") : undefined}
      aria-label={`${field.name}: ${title || t("page.untitled")}`}
      onKeyDown={(e) => {
        if (!isTyping(e) || !fieldEditable(type, field.id, row)) return;
        e.preventDefault();
        e.stopPropagation();
        onRename(true, e.key);
      }}
      onClick={(e) => {
        // With Ctrl or Shift, a title chooses its row (as in a file manager) instead of opening it.
        if (e.ctrlKey || e.metaKey || e.shiftKey) return onChoose(e);
        if (timer.current) return;
        timer.current = window.setTimeout(() => {
          timer.current = null;
          void openRow(row.type ?? type.id, row.id);
        }, 240);
      }}
      onDoubleClick={() => {
        if (timer.current) {
          clearTimeout(timer.current);
          timer.current = null;
        }
        if (fieldEditable(type, field.id, row)) onRename(true);
      }}
    >
      {title || <span className="db-empty">{t("page.untitled")}</span>}
    </button>
  );
}

/** Instead of its protection: Boni's own records are read only and no model sees them. */
export function SystemPill() {
  const t = useStore((s) => s.t);
  return (
    <span className="collection-system-pill" title={t("collection.systemHint")}>
      {t("collection.system")}
    </span>
  );
}

/** Notion's "Open": the row's page beside the table, or in full where there is no panel, as its icon says. */
function OpenButton({ type, row }: { type: DataType; row: DataRow }) {
  const t = useStore((s) => s.t);
  const Icon = opensBeside(type.id) ? PanelRight : Maximize2;
  return (
    <button
      type="button"
      className="db-open"
      title={t("db.open")}
      aria-label={`${t("db.open")}: ${titleOf(type, row) || t("page.untitled")}`}
      onClick={() => void openRow(type.id, row.id)}
    >
      <Icon size={12} strokeWidth={2} />
      {t("db.open")}
    </button>
  );
}

/**
 * A ghost row's value as text (it is not edited): an option by its name, a check as ✓. `grouped`: a column nobody types
 * in writes its thousands as the figures do («2,928», problem 299); one typed in does not, so it reads back the same.
 */
export function ghostText(
  f: DataField,
  v: DataValue | undefined,
  locale: string,
  decimals = 0,
  grouped = false,
): string {
  if (v === null || v === undefined) return "";
  if (f.type === "date" && typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v))
    return day(v, locale);
  // An instant (a flow's last run): day and time as the device says them.
  if (f.type === "datetime" && typeof v === "string" && !Number.isNaN(Date.parse(v)))
    return moment(Date.parse(v), locale);
  if (f.type === "dates") return showValue(f, v, locale);
  // An option not read yet says nothing, never its id: its name comes with the collection, asked again (store.ts).
  if (f.type === "select") return f.options?.find((o) => o.id === v)?.name ?? "";
  if (f.type === "checkbox") return v === true ? "✓" : "";
  if (typeof v === "number")
    return grouped
      ? wholeNumber(v, locale, decimals)
      : numberText(tidy(v), locale === "en-GB" ? "en" : "es", decimals);
  if (typeof v === "object" && !Array.isArray(v))
    return money(v.amount, { currency: v.currency, locale });
  return typeof v === "string" ? v : "";
}

const titleOf = (type: DataType, r: DataRow) => {
  const v = r.values[type.titleField];
  return typeof v === "string" ? titleShown(type, v) : "";
};

/**
 * A row can be pointed at for Boni (F9, `Ctrl+Shift+E`) wherever a view shows it (a table's line, a card, a day's
 * entry): its reference, and a chip saying its collection and its name. A proposal drawn among the rows is the
 * Bandeja's card, pointed at as that. Not a row of Boni's own records (its calls, its activity): they are not
 * the owner's data, and nothing of them goes to a model. A row of «Mis datos» is the collection or the page it names,
 * as in the sidebar (task 225, problem 354).
 */
const pointRow = (t: T, type: DataType, r: DataRow) => {
  const names = type.id === SYS.data.id ? dataRowTarget(r.id) : null;
  if (names) {
    const page = r.values[SYS.data.kind] === SYS.data.page;
    const own = r.values[SYS.data.kind] === SYS.data.boni && !isOwnType(names);
    return pointAttrs(
      { kind: page || own ? "row" : "collection", id: names },
      chipTitle(t(page || own ? "point.kind.page" : "point.kind.collection"), titleOf(type, r)),
    );
  }
  return r.ghost
    ? pointAttrs(
        { kind: "proposal", id: r.ghost },
        chipTitle(t("inbox.kind.proposal"), titleOf(type, r)),
      )
    : type.system
      ? {}
      : pointAttrs({ kind: "row", id: r.id }, chipTitle(type.name, titleOf(type, r)));
};

// ---------------------------------------------------------------- a cell, edited in place

/** A value drawn as a chip: its button's class and what it says. */
type ChipLook = { className: string; label: ReactNode };

/** The rows seen here with their box never touched, where a collection keeps events too: they were events (D-140). */
const EVENTS_HERE = new Set<string>();

export function Cell({
  type,
  field,
  row,
  titles,
  decimals,
  empty,
  onSave,
  onProblem,
  onOpen = onSave ? undefined : openBeside,
  whole = false,
  chip,
  onWritten,
}: {
  type: DataType;
  field: DataField;
  row: DataRow;
  titles: Record<string, string>;
  /** A record a relation names, pressed: in a table, beside it. None (a card of the Bandeja): its names open nothing. */
  onOpen?: OpenLinked;
  /** With room for all its links (a row's page), not one line of them. */
  whole?: boolean;
  /** How many decimals its column's numbers show. */
  decimals?: number;
  /** What it says with nothing in it (a card's title: «Sin título»). */
  empty?: string;
  /** `from`: the value its editor started from. */
  onSave?: (v: DataValue, from?: DataValue) => void;
  /** What was typed and not taken, told instead of said in a toast (`TextCell`). */
  onProblem?: (why: string | null, open: boolean) => void;
  /** Drawn as this in place of its value: what opens its list (RowChips.tsx). */
  chip?: ChipLook;
  /** Alone in a sheet: written at once, and told when it is left (RowChips.tsx). */
  onWritten?: () => void;
}) {
  const t = useStore((s) => s.t);
  const locale = useStore((s) => (s.settings.language === "en" ? "en-GB" : "es-ES"));
  const value = row.values[field.id] ?? null;
  // An event ticked by mistake and unticked is an event again, not a task to do (D-140): its box holds nothing.
  // Known while the app is open, also once the table is left.
  if (type.events && type.done === field.id && value !== true)
    if (value === null) EVENTS_HERE.add(row.id);
    else EVENTS_HERE.delete(row.id);
  const off = type.done === field.id && EVENTS_HERE.has(row.id) ? null : false;
  const save =
    onSave ??
    ((v: DataValue, from?: DataValue) => void editCell(type.id, row.id, field.id, v, from));
  // A collection a connector fills (the mail's) is shown, never edited (D-22); in «Mis datos», what is computed.
  if (!fieldEditable(type, field.id, row)) {
    // An option is its pill here too, as in the rows of the same column that are changed (problem 486).
    const ids = Array.isArray(value) ? value : typeof value === "string" ? [value] : [];
    const named = field.options?.length ? ids.filter((id) => optionOf(field, id)) : [];
    if (field.type === "relation" && ids.length)
      return (
        <div className="db-rel-cell">
          <LinkedNames {...{ field, titles, onOpen, whole }} picked={ids} />
        </div>
      );
    return (
      <span className="db-ro">
        {named.length ? (
          <OptionPills field={field} ids={named} />
        ) : (
          ghostText(field, value, locale, decimals, true) ||
          (empty && <span className="db-empty">{empty}</span>)
        )}
      </span>
    );
  }
  switch (field.type) {
    case "checkbox":
      return (
        <input
          type="checkbox"
          className="db-check"
          checked={value === true}
          aria-label={field.name}
          onChange={(e) => save(e.target.checked || off)}
        />
      );
    case "select":
      return (
        <OptionPicker
          type={type}
          field={field}
          picked={typeof value === "string" ? [value] : []}
          chip={chip}
          onPick={(ids) => save(ids[0] ?? null)}
        />
      );
    case "multiselect":
      return (
        <OptionPicker
          type={type}
          field={field}
          many
          picked={Array.isArray(value) ? value : []}
          chip={chip}
          onPick={(ids) => save(ids.length ? ids : null)}
        />
      );
    case "relation": {
      const ids = Array.isArray(value) ? value : typeof value === "string" ? [value] : [];
      return (
        <RelationPicker
          field={field}
          row={row.id}
          picked={ids}
          titles={titles}
          onOpen={onOpen}
          whole={whole}
          chip={chip}
          onNamed={(named) => knowTitles(type.id, named)}
          onPick={(next) =>
            save(field.relation?.many ? (next.length ? next : null) : (next[0] ?? null))
          }
        />
      );
    }
    case "file": {
      if (typeof value !== "string") return <span className="db-ro" />;
      const name = titleOf(type, row) || t("db.file");
      return (
        <button
          type="button"
          className="db-file"
          title={t("db.openFile")}
          aria-label={`${field.name}: ${t("db.openFile")}, ${name}`}
          onClick={(e) => {
            e.stopPropagation();
            void openFile(value, String(row.values[type.titleField] || t("db.file")));
          }}
        >
          <Paperclip size={12} strokeWidth={2} />
          <span>{t("db.openFile")}</span>
        </button>
      );
    }
    case "dates":
      return <DatesCell field={field} value={value} chip={chip} onSave={save} />;
    default:
      return (
        <TextCell
          row={row.id}
          field={field}
          value={value}
          decimals={decimals}
          empty={empty}
          onSave={save}
          onProblem={onProblem}
          startEditing={onWritten && "alone"}
          onDone={onWritten}
        />
      );
  }
}

const LETTER = /^\p{L}$/u;
/** Only a day and an hour have the browser's own field: it reads a number, a link or an e-mail by its own rules. */
const INPUT_TYPES: Record<string, string> = {
  date: "date",
  time: "time",
  datetime: "datetime-local",
};
/** The phone's keyboard for the rest. */
const INPUT_MODES: Record<string, "decimal" | "url" | "email" | "tel"> = {
  number: "decimal",
  money: "decimal",
  url: "url",
  email: "email",
  phone: "tel",
};

/** What was typed and not saved, as a text cell's editor takes it; a day with its hour only in the notice. */
const draftText = (f: DataField, v: DataValue | undefined, lang: string): string | undefined =>
  f.type === "datetime" || v === undefined || v === null || Array.isArray(v)
    ? undefined
    : cellText(f, v, lang);

/** The value a cell's editor started from, held while it is written in: what changes elsewhere never moves it. */
function useStarted(now: DataValue, editing: boolean): DataValue {
  const held = useRef(now);
  if (!editing) held.current = now;
  return held.current;
}

/** What was typed over a value changed elsewhere (task 211), waiting in the notice: its field opens with it. */
export function useDraft(row: string, field: DataField): string | undefined {
  const lang = useStore((s) => s.settings.language);
  const typed = useStore((s) => {
    const h = s.held.find((x) => x.kind === "cell" && x.id === row && x.field === field.id);
    return h?.kind === "cell" ? h.typed : undefined;
  });
  return draftText(field, typed, lang);
}

/** A cell's value where its editor is opened from, by where the cell is. */
const VALUE_BOX = "td, .row-prop-value, .inbox-prop-value, .db-card-prop, .db-card-title";

/**
 * A text-like value: shown as text, a click makes it a field; Enter or leaving saves, Esc does not. What does not
 * read (core/cellInput.ts) is never saved: a number, a day or a duration goes back to the value before, said in a
 * toast; a link, an e-mail, a phone or a text too long stays in its field with why under it. A long text, or one with
 * lines, is written in a box of lines (Shift+Enter adds one). Taken off the screen while it is written in, it is left
 * as by a click elsewhere, and what does not read is kept for its next editor (core/unreadTyping.ts).
 */
function TextCell({
  row,
  field,
  value: now,
  decimals,
  empty,
  onSave: save,
  startEditing,
  typed: typedOver,
  onDone,
  onProblem,
}: {
  /** The id of its row. */
  row: string;
  field: DataField;
  value: DataValue;
  onSave: (v: DataValue, from?: DataValue) => void;
  decimals?: number;
  /** What it says with nothing in it, in place of the usual blank. */
  empty?: string;
  /**
   * Written at once (a title renamed by a double click), and told when it is left. «alone»: in a sheet of its own, with
   * no menu going away that takes the focus, so Back leaves it from its first moment.
   */
  startEditing?: boolean | "alone";
  /** Written at once with this in place of its value: the letter typed over a title. */
  typed?: string;
  onDone?: () => void;
  /**
   * Told why what was typed was not taken, instead of a toast (`open`: it is still in its field, which says it); null
   * when its field is left with nothing to take. Folded and unfolded, a field that was open so is open again.
   */
  onProblem?: (why: string | null, open: boolean) => void;
}) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const [editing, setEditing] = useState(
    () => !!startEditing || (!!onProblem && unreadOf(row, field.id) !== undefined),
  );
  const value = useStarted(now, editing);
  // A value being written is the first thing Back leaves (`androidBack`).
  useBackLayer(editing);
  const onSave = (v: DataValue) => save(v, value);
  const shown = showValue(field, value, localeOf(lang), decimals);
  const raw = cellText(field, value, lang);
  const draft = useDraft(row, field);
  const whyOf = (typed: string | undefined): string | null => {
    const r = typed === undefined ? null : readCell(field, typed, { lang, was: value });
    return r && !r.ok ? problemText(t, r.problem, field, lang) : null;
  };
  /** What its editor opens with: what did not read the last time, what waits in the notice, or its value. */
  const first = () => unreadOf(row, field.id) ?? draft ?? raw;
  const lined = (opens: string) =>
    field.type === "longtext" || (field.type === "text" && /\n/.test(raw + opens));
  const [text, setText] = useState(() => typedOver ?? first());
  const [lines, setLines] = useState(() => lined(first()));
  const [problem, setProblem] = useState(() => whyOf(unreadOf(row, field.id)));
  /** A letter typed in a day's field, which only takes figures: it is words («mañana»), so it is a line of text. */
  const [words, setWords] = useState(false);
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const errorId = useId();
  /** Something was typed, though it may read as before (a year «26» over the year 26). */
  const typed = useRef(typedOver !== undefined);
  const left = useRef(false);
  /** The first frame of a rename: a focus lost then is the menu's going away. */
  const settling = useRef(false);
  /**
   * A day or an hour asked for alone on Android, whose calendar and clock give it once, whole: with no key pressed, it is
   * taken at once. Any other gives each click or turn of a wheel, an hour before its minutes.
   */
  const picks =
    startEditing === "alone" && field.type in INPUT_TYPES && /Android/.test(navigator.userAgent);
  const keyed = useRef(false);
  /** `over`: the letter typed on the value, which it replaces. */
  const open = (over?: string) => {
    const opens = first();
    setText(over ?? opens);
    setLines(lined(opens));
    setWords(over !== undefined && field.type === "date");
    setProblem(over ? null : whyOf(unreadOf(row, field.id)));
    typed.current = over !== undefined;
    left.current = false;
    setEditing(true);
  };
  // At once: a key pressed right after the click is the field's, never the screen's (an Esc would leave the place).
  useLayoutEffect(() => {
    if (!editing) return;
    if (!startEditing || typedOver !== undefined) {
      const el = ref.current;
      el?.focus();
      if (typed.current && el && (words || !INPUT_TYPES[field.type])) el.setSelectionRange(99, 99);
      return;
    }
    // A rename starts with the whole name chosen, as a file's (typing replaces it): at once, and again a frame later,
    // when the menu that asked is gone, if it has taken the focus with it. What is typed or moved to meanwhile stays.
    ref.current?.focus();
    ref.current?.select();
    // Asked for alone, a day or an hour opens the phone's own calendar or clock with the same tap.
    if (picks)
      try {
        ref.current?.showPicker();
      } catch {
        // None here, or no tap of his behind it: its field is written.
      }
    if (startEditing === "alone") return;
    settling.current = true;
    const frame = requestAnimationFrame(() => {
      settling.current = false;
      if (document.activeElement === ref.current) return;
      if (typed.current) ref.current?.focus();
      else ref.current?.select();
    });
    return () => {
      settling.current = false;
      cancelAnimationFrame(frame);
    };
  }, [editing]);
  // What does not read yet is kept nowhere: a browser asks before a reload takes it.
  useAskBeforeLeaving(editing && text !== raw && !readCell(field, text, { lang, was: value }).ok);
  const gone = useRef(() => {});
  gone.current = () => {
    if (!editing || left.current || !typed.current) return;
    const unreadable = !!ref.current?.validity.badInput;
    const read = readCell(field, text, { lang, unreadable, was: value });
    if (read.ok) {
      forgetUnread(row, field.id);
      if (text !== raw) onSave(read.value);
      return;
    }
    if (keepsTyped(read.problem)) keepUnread(row, field.id, text);
    if (!onProblem) toast(problemText(t, read.problem, field, lang));
  };
  // Before its field is out of the page, whose own blur says nothing then.
  useLayoutEffect(() => () => gone.current(), []);
  if (!editing)
    return (
      <button
        type="button"
        className="db-cell"
        aria-label={cellName(t, field, shown || empty || "")}
        onClick={() => open()}
        onKeyDown={(e) => {
          if (e.key === "F2") return open();
          if (!isTyping(e)) return;
          // The screen's own keys («[») are not for here.
          e.stopPropagation();
          // A day is the browser's field, which takes the key itself once it has the focus.
          // A letter over it is a day in words («mañana»), a line of text as in its field (task 222).
          const day = field.type === "date" && LETTER.test(e.key);
          if (INPUT_TYPES[field.type] && !day) return open();
          e.preventDefault();
          open(e.key);
        }}
      >
        {shown || (empty ? <span className="db-empty">{empty}</span> : <Blank />)}
      </button>
    );
  const leave = () => {
    left.current = true;
    forgetUnread(row, field.id);
    setEditing(false);
    onDone?.();
  };
  /** Left with a key: the focus goes to the value it was opened from, not to nothing. */
  const backToValue = (from: HTMLElement) => {
    const box = from.closest(VALUE_BOX);
    requestAnimationFrame(() => {
      if (document.activeElement === document.body)
        box?.querySelector<HTMLElement>(".db-cell")?.focus({ preventScroll: true });
    });
  };
  /** `entered`: with Enter, which also saves what it opened with, untouched, when that is not its value. */
  const commit = (entered: boolean, said = text) => {
    if (left.current) return;
    const unreadable = !!ref.current?.validity.badInput;
    const same = said === raw && !(typed.current && withCentury(said) !== said);
    const untouched = !entered && !typed.current && !problem;
    if ((same || untouched) && !unreadable) {
      leave();
      return onProblem?.(null, false);
    }
    const read = readCell(field, said, { lang, unreadable, was: value });
    if (read.ok) {
      leave();
      if (read.value !== value) onSave(read.value);
      else onProblem?.(null, false);
      return;
    }
    const why = problemText(t, read.problem, field, lang);
    const stays = keepsTyped(read.problem);
    if (stays) setProblem(why);
    else leave();
    if (onProblem) onProblem(why, stays);
    else if (!stays) toast(why);
  };
  const editor = {
    ref,
    className: "db-input",
    inputMode: INPUT_MODES[field.type],
    "aria-label": field.name,
    "aria-invalid": problem ? true : undefined,
    "aria-describedby": problem ? errorId : undefined,
    value: text,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      typed.current = true;
      setProblem(null);
      setText(e.target.value);
      if (picks && !keyed.current) commit(true, e.target.value);
    },
    onBlur: () => settling.current || commit(false),
    onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
      keyed.current = true;
      if (e.key === "Enter") {
        if (lines && (e.shiftKey || e.nativeEvent.isComposing)) return;
        // The key ends here: the value that takes the focus back is a button, which it would press.
        e.preventDefault();
        commit(true);
      } else if (e.key === "Escape") {
        e.preventDefault();
        leave();
        onProblem?.(null, false);
      } else {
        if (e.key === "Tab") settling.current = false;
        const letter = LETTER.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey;
        if (field.type !== "date" || words || !letter) return;
        e.preventDefault();
        typed.current = true;
        setWords(true);
        setText(e.key);
        return;
      }
      backToValue(e.currentTarget);
    },
  };
  return (
    <div className="db-edit">
      {lines ? (
        <textarea {...editor} rows={1} />
      ) : (
        <input {...editor} type={words ? "text" : (INPUT_TYPES[field.type] ?? "text")} />
      )}
      {problem && (
        <span id={errorId} className="field-error" role="alert">
          {problem}
        </span>
      )}
    </div>
  );
}

/** Where an empty value says so («Vacío»): the phone's «Propiedades», with nothing else to show where to tap (327). */
export const SaysEmpty = createContext(false);
function Blank() {
  const t = useStore((s) => s.t);
  const says = useContext(SaysEmpty);
  return <span className="db-empty">{says ? t("db.emptyWord") : "\u00a0"}</span>;
}

/**
 * A value of a table that is only read: as `ghostText`, and an instant (an automation's last run) as every list of
 * Boni says a moment, «Hoy, 21:40» (problem 452).
 */
const readText = (f: DataField, v: DataValue | undefined, locale: string, decimals = 0) => {
  const at = f.type === "datetime" && typeof v === "string" ? Date.parse(v) : Number.NaN;
  return Number.isNaN(at) ? ghostText(f, v, locale, decimals, true) : moment(at, locale);
};

/** What a screen reader hears of a cell: its column and its value, or that it has none (268). */
const cellName = (t: T, field: DataField, value: string) =>
  `${field.name}: ${value || t("db.emptyValue")}`;

const NUMERIC = new Set(["number", "money", "duration"]);
/** The most decimals among a column's numbers, up to four: a longer one shows its own. */
export const decimalsOf = (values: readonly (DataValue | undefined)[]): number =>
  values.reduce<number>((most, v) => {
    if (typeof v !== "number") return most;
    const n = numberText(tidy(v), "en").split(".")[1]?.length ?? 0;
    return n > most ? Math.min(n, 4) : most;
  }, 0);

/**
 * Several days in a cell (task 223): a click opens a box with one field for each, a cross that takes it out and
 * «Añadir un día». Saved as the box closes: one change, and one Undo.
 */
function DatesCell({
  field,
  value: now,
  chip,
  onSave,
}: {
  field: DataField;
  value: DataValue;
  chip?: ChipLook;
  onSave: (v: DataValue, from?: DataValue) => void;
}) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  /** While the box is open, its fields: each by a number of its own, an empty one waiting for its day. */
  const [draft, setDraft] = useState<{ n: number; day: string }[] | null>(null);
  /** What a field says and its day does not yet: «0026», a year half written when the box closes. */
  const typed = useRef(new Map<number, string>());
  const value = useStarted(now, !!draft);
  const days = Array.isArray(value) ? value : [];
  const said = showValue(field, value, localeOf(lang));
  const kept = useRef(() => {});
  const next = () =>
    [
      ...new Set(
        (draft ?? []).flatMap((x) => readDay(typed.current.get(x.n) ?? "") || x.day || []),
      ),
    ].sort();
  const isChanged = () => !!draft && next().join() !== [...days].sort().join();
  const changed = isChanged();
  kept.current = () => {
    if (isChanged()) onSave(next().length ? next() : null, value);
    // Once: what it saves may take the row, and this cell with it, off the screen.
    kept.current = () => {};
  };
  useAskBeforeLeaving(changed);
  // Taken off the screen with the box open, as with it closed.
  useLayoutEffect(() => () => kept.current(), []);
  const count = useRef(0);
  const one = (day = "") => ({ n: count.current++, day });
  return (
    <PopButton
      className={chip?.className ?? "db-cell"}
      title={field.name}
      name={cellName(t, field, said)}
      align="start"
      width={220}
      sheet
      onOpenChange={(open) => {
        if (!open) kept.current();
        typed.current.clear();
        setDraft(open ? (days.length ? days.map(one) : [one()]) : null);
      }}
      label={chip?.label ?? (said ? <span className="db-rel">{said}</span> : <Blank />)}
    >
      {() => (
        <div className="menu-list scroll">
          {(draft ?? []).map((x) => (
            <div key={x.n} className="menu-option">
              <DayInput
                label={x.day ? day(x.day, localeOf(lang)) : t("db.dates.add")}
                value={x.day}
                fits={() => true}
                focus={!x.day}
                onText={(d) => typed.current.set(x.n, d)}
                onChange={(d) => {
                  typed.current.delete(x.n);
                  setDraft((cur) => cur?.map((y) => (y.n === x.n ? { ...y, day: d } : y)) ?? null);
                }}
              />
              {x.day && (
                <button
                  type="button"
                  className="icon-btn tiny"
                  aria-label={t("db.dates.remove", { day: day(x.day, localeOf(lang)) })}
                  title={t("db.dates.remove", { day: day(x.day, localeOf(lang)) })}
                  onClick={() => setDraft((cur) => cur?.filter((y) => y.n !== x.n) ?? null)}
                >
                  <X size={13} strokeWidth={2} />
                </button>
              )}
            </div>
          ))}
          <button
            type="button"
            className="menu-item"
            onClick={() => setDraft((cur) => [...(cur ?? []), one()])}
          >
            <span className="menu-icon">
              <Plus size={14} strokeWidth={1.8} />
            </span>
            <span className="menu-text">{t("db.dates.add")}</span>
          </button>
        </div>
      )}
    </PopButton>
  );
}

/** Opens a record a relation names: its id, and the collection the relation is to. */
type OpenLinked = (id: string, target: string) => void;
const openBeside: OpenLinked = (id, target) => void openLinked(id, target, true);
/** So many names at most in a cell: each is a button, and a page of rows has many cells (A-15). */
const NAMES = 20;

/**
 * What a relation points to, by its names, each a press that opens its record (task 344). They are over the button
 * that changes the relation, which takes the presses beside them.
 */
function LinkedNames({
  field,
  picked,
  titles,
  onOpen,
  whole,
}: {
  field: DataField;
  picked: readonly string[];
  titles: Record<string, string>;
  onOpen?: OpenLinked;
  whole: boolean;
}) {
  const t = useStore((s) => s.t);
  const target = field.relation?.target ?? "";
  const def = useStore((s) => s.dataTypes?.find((x) => x.id === target));
  const [all, setAll] = useState(false);
  const shown = all ? picked : picked.slice(0, NAMES);
  const rest = picked.length - shown.length;
  return (
    <span className={`db-rel-names${whole ? " whole" : ""}`}>
      {shown.map((id, i) => {
        const name = linkedName(titles[id], t, def);
        // Inside the name's box: one cut short ends in «…» and nothing after it.
        const comma = i < picked.length - 1 && ",";
        return (
          <Fragment key={id}>
            {onOpen ? (
              <button
                type="button"
                className="db-rel-open"
                aria-label={t("db.rel.open", { title: name, name: field.name })}
                title={name}
                onClick={() => onOpen(id, target)}
                // One the table's line has no room for shows while it has the focus, and the line goes back after it.
                onBlur={(e) => e.currentTarget.parentElement?.scrollTo(0, 0)}
              >
                <span className="db-rel-text">{name}</span>
                {comma}
              </button>
            ) : (
              <span className="db-rel">
                {name}
                {comma}
              </span>
            )}{" "}
          </Fragment>
        );
      })}
      {rest > 0 &&
        (whole ? (
          <button type="button" className="db-rel-open more" onClick={() => setAll(true)}>
            {t("db.rel.more", { n: rest })}
          </button>
        ) : (
          <span>{t("db.rel.more", { n: rest })}</span>
        ))}
    </span>
  );
}

/** How many pages of «Papelera» are read to know whether something is in it. */
const TRASH_PAGES = 20;
/** Those of `ids` in «Papelera», with their titles; null when it could not be read whole. */
async function inTrash(ids: readonly string[]): Promise<Map<string, string> | null> {
  const found = new Map<string, string>();
  try {
    let before: string | undefined;
    for (let n = 0; n < TRASH_PAGES; n++) {
      const { items, next } = await agentApi.trash(before);
      for (const x of items) if (ids.includes(x.id)) found.set(x.id, x.title);
      if (!next || found.size === ids.length) return found;
      before = next;
    }
  } catch {
    // Not known: they stay named, as they were.
  }
  return null;
}

/**
 * A record a relation names that is not among those it takes: `left`, in the trash still; `moved`, in that other
 * collection now (task 334); `refused`: a server of before takes no change that names it.
 */
interface Gone {
  id: string;
  title: string;
  left: boolean;
  refused: boolean;
  moved?: string;
}

/** So many of the picked ones at most are asked about one by one while the list comes. */
const ASK_ALONE = 20;
/** One of the records a relation may point to. */
type Choice = { id: string; title: string } & Parameters<typeof tellApart>[0][number];

/**
 * A relation's cell: what it points to, by title, and a picker to change it (decided 2026-11-02: every property but
 * the system's is editable): the target collection's rows by title, filtered as he types; one («Ninguno» takes it
 * out) or several (a click adds or takes out each). The rows are read when the picker opens, all of them (part by
 * part when they are many); those of one title are told apart by what each says of itself, and Enter picks none of them.
 */
function RelationPicker({
  field,
  row,
  picked,
  titles,
  onOpen,
  whole = false,
  chip,
  onNamed,
  onPick,
}: {
  field: DataField;
  chip?: ChipLook;
  onOpen?: OpenLinked;
  whole?: boolean;
  /** The row whose relation it is. */
  row: string;
  picked: string[];
  titles: Record<string, string>;
  /** The title of the one chosen, for whatever shows the row next: its titles came with it, before this one (249). */
  onNamed?: (titles: Record<string, string>) => void;
  onPick: (ids: string[]) => void;
}) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const target = field.relation?.target ?? "";
  const many = !!field.relation?.many;
  const targetType = useStore((s) => s.dataTypes?.find((x) => x.id === target));
  const titleField = targetType?.titleField ?? "";
  const [q, setQ] = useState("");
  const types = useStore((s) => s.dataTypes);
  const pages = useStore((s) => s.pages);
  const [rows, setRows] = useState<Choice[] | null>(null);
  /** So many of them are here and the rest are not: what is written may name one of those. */
  const [left, setLeft] = useState<{ n: number; all: number } | null>(null);
  /** The rest did not come. */
  const [stopped, setStopped] = useState(false);
  const find = useRef<HTMLInputElement>(null);
  /** The last reading of the list: another opening's is not this one's. */
  const loads = useRef(0);
  const [known, setKnown] = useState<Record<string, string>>({});
  /** The ones it names that are not there (task 244), listed to be taken off: `left`, in the trash still. */
  const [gone, setGone] = useState<Gone[]>([]);
  const nameOf = (id: string) => titles[id] || known[id] || titles[id];
  const titleOf = (id: string) => linkedName(nameOf(id), t, targetType);
  const load = async () => {
    const n = ++loads.current;
    if (!target) return setRows([]);
    const all = new Map<string, DataRow>();
    const named: Record<string, string> = {};
    let next: string | undefined;
    try {
      do {
        const r = await orKept(null, (a) => a.dataRows(target, next));
        for (const x of r.rows) all.set(x.id, x);
        Object.assign(named, r.titles);
        next = r.next ?? undefined;
        const there = [...all.values()];
        // «Padre», in «Mis datos»: only what the row can go inside.
        const fit =
          target === SYS.data.id && field.id === SYS.data.mother
            ? mothersFor(row, there, useStore.getState().dataTypes ?? [])
            : null;
        const list = there
          .filter((x) => !fit || fit.has(x.id))
          .map((x) => {
            const v = x.values[titleField];
            const title = typeof v === "string" ? v : "";
            return { id: x.id, title, row: { ...x, type: x.type ?? target }, titles: named };
          });
        // Those picked that are not in this part are asked about before it shows, one by one: what is picked from then on
        // is sent without what a server would refuse. Many of them, once every part is here, where most may be.
        const away = many ? picked.filter((id) => !all.has(id)) : [];
        const lost = next && away.length > ASK_ALONE ? null : await goneOf(away);
        if (n !== loads.current) return;
        if (lost) setGone(lost);
        setRows(list.sort((a, b) => compareWords(a.title, b.title)));
        setLeft(next ? { n: all.size, all: r.total } : null);
        setKnown((k) => ({
          ...k,
          ...Object.fromEntries(list.filter((x) => x.title).map((x) => [x.id, x.title])),
        }));
      } while (next);
    } catch {
      // What came stays, and the list says how much that is.
      if (n !== loads.current) return;
      if (all.size) setStopped(true);
      else setRows([]);
    }
  };
  /** Each of these that is not there, or is elsewhere now; one that cannot be asked about is taken to be. */
  const goneOf = async (ids: string[]): Promise<Gone[]> => {
    const out: Gone[] = [];
    const unsaid: string[] = [];
    const defs = useStore.getState().dataTypes ?? [];
    await Promise.all(
      ids.map(async (id) => {
        try {
          const x = await agentApi.dataRow(id);
          const def = defs.find((d) => d.id === x?.type);
          let up = def;
          while (up && up.id !== target) up = defs.find((d) => d.id === up?.parent);
          if (!def || up) return;
          const title = String(x?.values[def.titleField] ?? "");
          out.push({ id, title, left: false, refused: false, moved: def.name });
        } catch (e) {
          if (isPurged(e)) out.push({ id, title: "", left: false, refused: false });
          else if (isGone(e)) unsaid.push(id);
        }
      }),
    );
    if (!unsaid.length) return out;
    // In the trash; or gone for good, which a server of before does not say, and refuses any change that names it.
    const trash = await inTrash(unsaid);
    return [
      ...out,
      ...unsaid.map((id): Gone => {
        const left = trash === null || trash.has(id);
        return { id, title: trash?.get(id) || titles[id] || "", left, refused: !left };
      }),
    ];
  };
  const needle = fold(q.trim());
  const sought = wordsOf(q);
  const found = (rows ?? []).filter((r) => hasWords(r.title, sought));
  const shown = found.slice(0, 50);
  const apart = useMemo(
    () => tellApart(found.slice(0, 51), types ?? [], pages ?? [], lang, t),
    [rows, q, types, pages, lang],
  );
  const pick = (r: { id: string; title: string }, close: () => void) => {
    if (!many) close();
    if (r.title) onNamed?.({ [r.id]: r.title });
    // One a server of before would refuse the whole change for goes with it.
    const kept = picked.filter((id) => !gone.some((x) => x.id === id && x.refused));
    onPick(
      many ? (picked.includes(r.id) ? kept.filter((x) => x !== r.id) : [...kept, r.id]) : [r.id],
    );
  };
  const links = !!onOpen && !chip && picked.length > 0;
  const change = (
    <PopButton
      className={chip?.className ?? "db-cell"}
      title={links ? t("db.rel.change", { name: field.name }) : field.name}
      name={cellName(t, field, picked.map(titleOf).join(", "))}
      onTyped={setQ}
      align="start"
      width={260}
      sheet
      onOpenChange={(open) => {
        if (open) {
          setQ("");
          setLeft(null);
          setStopped(false);
          void load();
        }
      }}
      label={
        chip ? (
          chip.label
        ) : links ? (
          <Pencil size={13} strokeWidth={1.8} aria-hidden="true" />
        ) : picked.length ? (
          <span className="db-rel">{picked.map(titleOf).join(", ")}</span>
        ) : (
          <Blank />
        )
      }
    >
      {(close) => (
        <div className="menu-list scroll" role="menu">
          {/* It opens to type a title; on a phone, where the keyboard covers the records, by a tap in the box. */}
          {window.matchMedia("(hover: hover)").matches && <FocusSoon target={find} />}
          <input
            ref={find}
            className="input small db-find"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t("db.findRow")}
            aria-label={t("db.findRow")}
            // As in a list's values: the one written, or else the first found.
            onKeyDown={(e) => {
              if (e.key !== "Enter" || !needle || e.nativeEvent.isComposing) return;
              e.preventDefault();
              const first = found.find((r) => fold(r.title) === needle) ?? shown[0];
              // One not here may be the one written; of several of that title, which it is, is said by pressing it.
              const name = fold(first?.title ?? "");
              if (left || !first || found.some((r) => r !== first && fold(r.title) === name))
                return;
              setQ("");
              pick(first, close);
            }}
          />
          {!many && picked.length > 0 && (
            <MenuRow
              label={t("db.none")}
              onClick={() => {
                close();
                onPick([]);
              }}
            />
          )}
          {rows !== null &&
            !needle &&
            gone
              .filter((x) => picked.includes(x.id))
              .map((x) => (
                <MenuRow
                  key={x.id}
                  label={
                    x.left || x.moved
                      ? t(x.moved ? "db.rel.moved" : "db.rel.inTrash", {
                          title: titleShown(targetType, x.title) || t("page.untitled"),
                          collection: x.moved ?? "",
                        })
                      : t("db.rel.purged")
                  }
                  on
                  apart
                  onClick={() => pick(x, close)}
                />
              ))}
          {rows === null ? (
            <div className="muted small db-note">{t("db.loading")}</div>
          ) : shown.length === 0 ? (
            <div className="muted small db-note">{t("db.noRows")}</div>
          ) : (
            shown.map((r) => (
              <MenuRow
                key={r.id}
                label={titleShown(targetType, r.title) || t("page.untitled")}
                sub={apart.get(r.id)}
                on={picked.includes(r.id)}
                apart={many}
                onClick={() => pick(r, close)}
              />
            ))
          )}
          {left && (
            <div className="muted small db-note" role="status">
              {t(stopped ? "db.left.looked" : "db.left.loading", { ...left })}
            </div>
          )}
        </div>
      )}
    </PopButton>
  );
  // Its names open what they name; the rest of the cell, all of it under them, changes the relation.
  return links ? (
    <div className="db-rel-cell">
      {change}
      <LinkedNames
        {...{ field, picked, onOpen, whole }}
        titles={Object.fromEntries(
          picked.flatMap((id) => {
            const name = nameOf(id);
            return name === undefined ? [] : [[id, name]];
          }),
        )}
      />
    </div>
  ) : (
    change
  );
}

/** Options as Notion's coloured pills; a click opens the list to pick (one, or several). */
const optionOf = (field: DataField, id: string) => field.options?.find((x) => x.id === id);

/** A list's values as they are drawn in a cell, changed or only read. */
const OptionPills = ({ field, ids }: { field: DataField; ids: string[] }) => (
  <span className="db-pills">
    {ids.map((id) => (
      <span key={id} className="db-pill" style={{ ["--c" as string]: optionColor(field, id) }}>
        {optionOf(field, id)?.name ?? id}
      </span>
    ))}
  </span>
);

/**
 * A list's cell: its values to pick, found as he types; a name the list does not have is added to it and picked
 * (the first one too: a column just made has none). Boni's own lists are only picked from.
 */
function OptionPicker({
  type,
  field,
  picked,
  many,
  chip,
  onPick,
}: {
  type: DataType;
  field: DataField;
  picked: string[];
  many?: boolean;
  chip?: ChipLook;
  onPick: (ids: string[]) => void;
}) {
  const t = useStore((s) => s.t);
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const find = useRef<HTMLInputElement>(null);
  const all = field.options ?? [];
  const typed = q.replace(/\s+/g, " ").trim();
  const fold = (x: string) => x.toLocaleLowerCase();
  const shown = typed ? all.filter((o) => fold(o.name).includes(fold(typed))) : all;
  const same = all.find((o) => fold(o.name) === fold(typed));
  const pick = (id: string, close: () => void) => {
    if (!many) close();
    onPick(many ? (picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]) : [id]);
  };
  const add = async (close: () => void) => {
    if (adding) return;
    setAdding(true);
    const id = await addFieldValue(type.id, field.id, typed);
    setAdding(false);
    // Not added (said in a toast): what he typed stays, to try again.
    if (!id) return;
    setQ("");
    if (!picked.includes(id)) pick(id, close);
  };
  return (
    <PopButton
      className={chip?.className ?? "db-cell"}
      title={field.name}
      name={cellName(t, field, picked.map((id) => optionOf(field, id)?.name ?? id).join(", "))}
      onTyped={columnsEditable(type) ? setQ : undefined}
      align="start"
      width={220}
      sheet
      onOpenChange={() => setQ("")}
      label={
        chip?.label ?? (picked.length ? <OptionPills field={field} ids={picked} /> : <Blank />)
      }
    >
      {(close) => (
        <div className="menu-list scroll" role="menu">
          {columnsEditable(type) && (
            <>
              {/* On a phone the keyboard covers the values: it comes up by itself only when there are none. */}
              {(!all.length || window.matchMedia("(hover: hover)").matches) && (
                <FocusSoon target={find} />
              )}
              <input
                ref={find}
                className="input small db-find"
                value={q}
                maxLength={80}
                onChange={(e) => setQ(e.target.value)}
                placeholder={t("db.findOption")}
                aria-label={t("db.findOption")}
                onKeyDown={(e) => {
                  if (e.key !== "Enter" || !typed || e.nativeEvent.isComposing) return;
                  e.preventDefault();
                  const first = same ?? shown[0];
                  if (!first) return void add(close);
                  setQ("");
                  pick(first.id, close);
                }}
              />
            </>
          )}
          {!many && !typed && all.length > 0 && (
            <MenuRow
              label={t("db.none")}
              on={picked.length === 0}
              onClick={() => {
                close();
                onPick([]);
              }}
            />
          )}
          {shown.map((o) => (
            <MenuRow
              key={o.id}
              label={o.name}
              on={picked.includes(o.id)}
              apart={many}
              icon={
                <span className="db-dot" style={{ ["--c" as string]: optionColor(field, o.id) }} />
              }
              onClick={() => pick(o.id, close)}
            />
          ))}
          {typed && !same && (
            <MenuRow
              icon={<Plus size={14} strokeWidth={1.8} />}
              label={t("db.addOption", { name: typed })}
              disabled={adding}
              boniAction="schema.update_field"
              onClick={() => void add(close)}
            />
          )}
        </div>
      )}
    </PopButton>
  );
}

// ---------------------------------------------------------------- board

function BoardView({
  type,
  rows,
  view,
  titles,
  onAdd,
  fresh,
}: {
  type: DataType;
  rows: DataRow[];
  view: DatabaseView;
  titles: Record<string, string>;
  onAdd: (values?: Record<string, DataValue>) => Promise<unknown>;
  fresh: string | null;
}) {
  const t = useStore((s) => s.t);
  const group =
    type.fields.find((f) => f.id === view.group && f.type === "select") ??
    type.fields.find((f) => f.type === "select");
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const cards = useCardMenu(type, fresh);
  const beside = useRowBeside();
  // As a table's groups: each column's first cards, more on demand (a collection can hold thousands).
  const [shownIn, setShownIn] = useState<Record<string, number>>({});
  if (!group) return <p className="db-hint">{t("db.boardNeedsSelect")}</p>;
  const columns = [
    { id: "", name: t("db.noValue", { field: group.name }) },
    ...(group.options ?? []),
  ];
  const props = type.fields.filter(
    (f) => f.id !== type.titleField && f.id !== group.id && !view.hide?.includes(f.id),
  );
  return (
    <div className="db-board">
      {columns.map((c) => {
        const inCol = rows.filter((r) => (r.values[group.id] ?? "") === c.id);
        // A list with no values yet: the rows without one are its only column, and where a row is added.
        if (!c.id && inCol.length === 0 && columns.length > 1) return null;
        const max = shownIn[c.id] ?? 50;
        return (
          <div
            key={c.id || "none"}
            className={`db-column${over === c.id ? " over" : ""}`}
            onDragOver={(e) => {
              if (!dragging) return;
              e.preventDefault();
              setOver(c.id);
            }}
            onDragLeave={() => setOver((o) => (o === c.id ? null : o))}
            onDrop={(e) => {
              e.preventDefault();
              if (dragging) void editCell(type.id, dragging, group.id, c.id || null);
              setDragging(null);
              setOver(null);
            }}
          >
            <div className="db-column-head">
              {c.id ? (
                <span className="db-pill" style={{ ["--c" as string]: optionColor(group, c.id) }}>
                  {c.name}
                </span>
              ) : (
                <span className="muted">{c.name}</span>
              )}
              <span className="db-count">{inCol.length}</span>
            </div>
            {inCol.slice(0, max).map((r) => (
              <div
                key={r.id}
                data-row={r.id}
                className={`db-card${dragging === r.id ? " dragging" : ""}${cards.open === r.id ? " menu-open" : ""}${beside === r.id ? " beside" : ""}`}
                {...pointRow(t, type, r)}
                // A card moves to another column only when its value is one a person changes.
                draggable={cards.renaming !== r.id && fieldEditable(type, group.id, r)}
                onContextMenu={cards.onMenu(r)}
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("text/plain", r.id);
                  setDragging(r.id);
                }}
                onDragEnd={() => {
                  setDragging(null);
                  setOver(null);
                }}
              >
                <CardBody
                  type={type}
                  row={r}
                  fields={props}
                  titles={titles}
                  renaming={cards.renaming === r.id}
                  onRenamed={cards.done}
                />
              </div>
            ))}
            {inCol.length > max && (
              <button
                type="button"
                className="db-add-row"
                onClick={() => setShownIn((m) => ({ ...m, [c.id]: max + 100 }))}
              >
                {t("db.loadMore", { n: inCol.length - max })}
              </button>
            )}
            <button
              type="button"
              className="db-add-row"
              onClick={() => void onAdd(c.id ? { [group.id]: c.id } : {})}
            >
              <Plus size={14} strokeWidth={1.8} />
              {t("db.new")}
            </button>
          </div>
        );
      })}
      {cards.node}
    </div>
  );
}

const blank = (v: DataValue | undefined) =>
  v === null || v === undefined || v === "" || (Array.isArray(v) && v.length === 0);

/** On a card, understood with no name beside it: a coloured value, a link, a file. The rest say which one they are. */
const SAYS_ITSELF = new Set(["select", "multiselect", "file", "url", "email", "phone"]);

/** A card's content: its title (edited in place; renamed from its menu) and the properties that have a value. */
function CardBody({
  type,
  row,
  fields,
  titles,
  renaming,
  onRenamed,
  columns = false,
}: {
  type: DataType;
  row: DataRow;
  fields: DataField[];
  titles: Record<string, string>;
  renaming?: boolean;
  onRenamed?: () => void;
  /** In a list, each value under the one of the row above: one with none keeps its place. */
  columns?: boolean;
}) {
  const t = useStore((s) => s.t);
  const title = type.fields.find((f) => f.id === type.titleField);
  // Where nothing of it is changed (the phone's list of automations; task 222) its name opens it, as a list's does.
  const looked = type.system && !type.editable;
  return (
    <>
      {title && (
        <div className="db-card-title">
          {renaming ? (
            <TextCell
              row={row.id}
              field={title}
              value={row.values[title.id] ?? null}
              startEditing
              onDone={() => onRenamed?.()}
              onSave={(v, from) => void editCell(type.id, row.id, title.id, v, from)}
            />
          ) : looked ? (
            <button
              type="button"
              className="db-cell db-title-open"
              onClick={() => void openRow(row.type ?? type.id, row.id)}
            >
              {titleOf(type, row) || <span className="db-empty">{t("page.untitled")}</span>}
            </button>
          ) : (
            <Cell type={type} field={title} row={row} titles={titles} empty={t("page.untitled")} />
          )}
          {!looked && <OpenButton type={type} row={row} />}
        </div>
      )}
      {fields
        .filter((f) => columns || !blank(row.values[f.id]))
        .map((f) => (
          <div key={f.id} className="db-card-prop" title={f.name}>
            {!columns && !SAYS_ITSELF.has(f.type) && (
              <span className="db-card-name" aria-hidden="true">
                {f.name}
              </span>
            )}
            {!blank(row.values[f.id]) && <Cell type={type} field={f} row={row} titles={titles} />}
            {f.id === SYS.flows.state && <Unpublished row={row} />}
          </div>
        ))}
    </>
  );
}

// ---------------------------------------------------------------- list and gallery

/** The least a list keeps for its titles, in px, and each value's column. */
const LIST_TITLE = 220;
/** The column of the box a list goes by. */
const TICK = 32;
const listWidth = (f: DataField) =>
  f.type === "checkbox" ? 40 : f.type === "datetime" ? 180 : Math.min(widthOf(f, false), 150);

/** A row's box in a list that goes by it. An event among tasks has none (D-140): its place stays empty. */
function RowTick({
  type,
  row,
  box,
  titles,
  onTick,
}: {
  type: DataType;
  row: DataRow;
  box: DataField;
  titles: Record<string, string>;
  onTick: () => void;
}) {
  const t = useStore((s) => s.t);
  if (!rowBox(type, row, box)) return <span />;
  const name = titleOf(type, row) || t("page.untitled");
  return (
    <input
      type="checkbox"
      className="db-check db-tick"
      checked={row.values[box.id] === true}
      disabled={!fieldEditable(type, box.id, row)}
      aria-label={`${box.name}: ${name}`}
      onChange={() => {
        onTick();
        tickRow(type, row, box, titles);
      }}
    />
  );
}

function CardsView({
  type,
  rows,
  fields,
  titles,
  box: tick,
  looked,
  gallery,
  fresh,
}: {
  type: DataType;
  rows: DataRow[];
  fields: DataField[];
  titles: Record<string, string>;
  /** The box a list goes by: before each row's name, ticking it marks the row done (D-168). */
  box?: DataField;
  /** Something is left out of it: empty, it does not say that there is nothing. */
  looked: boolean;
  gallery: boolean;
  fresh: string | null;
}) {
  const t = useStore((s) => s.t);
  const cards = useCardMenu(type, fresh);
  const beside = useRowBeside();
  const box = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(0);
  const some = rows.length > 0;

  useLayoutEffect(() => {
    const el = box.current;
    if (gallery || !el) return;
    setRoom(el.clientWidth);
    const ro = new ResizeObserver(() => setRoom(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, [gallery, some]);
  // Ticked, a row leaves a list of what is to do and takes the focus with it: the next one's box has it, or the last's,
  // or with none left what the list shows, so that the keyboard goes on.
  const ticked = useRef<{ row: number; list: Element | null } | null>(null);
  useLayoutEffect(() => {
    const at = ticked.current;
    ticked.current = null;
    if (at === null || (document.activeElement && document.activeElement !== document.body)) return;
    const boxes = [...(box.current?.querySelectorAll<HTMLElement>(".db-tick") ?? [])];
    const next =
      boxes[at.row] ?? boxes.at(-1) ?? at.list?.querySelector<HTMLElement>(".db-shown .on");
    next?.focus({ preventScroll: true });
  }, [rows]);
  // Where nothing is added there is no «Nuevo» to press (the table's own line says why it is empty).
  if (!some)
    return type.system && !type.editable ? null : (
      <p className="db-hint">{t(tick && looked ? "db.noMatches" : "db.empty")}</p>
    );
  // A list's values in columns (175, 176): the ones a row has, each as wide as its kind needs, as many as fit beside
  // the title in the view's order; the rest wait for a wider window instead of being cut.
  const inList: DataField[] = [];
  // «Automatizaciones» on the phone says what starts each and its state under its name, where they fit (task 222).
  const under = type.id === SYS.flows.id && phoneLayout();
  let left = under ? Number.POSITIVE_INFINITY : room - LIST_TITLE - (tick ? TICK : 0);
  for (const f of gallery ? [] : fields) {
    if (rows.every((r) => blank(r.values[f.id]))) continue;
    left -= listWidth(f);
    if (left < 0) break;
    inList.push(f);
  }
  const grid = gallery
    ? { "--cards": rows.length }
    : {
        "--columns": `${tick ? `${TICK}px ` : ""}minmax(0, 1fr) ${inList.map((f) => `${listWidth(f)}px`).join(" ")}`,
      };
  return (
    <div
      ref={box}
      className={gallery ? "db-gallery" : "db-list"}
      // A gallery: how many cards, for a collection's own page to be as wide as them (styles.css).
      style={grid as React.CSSProperties}
    >
      {rows.map((r, i) => (
        <div
          key={r.id}
          data-row={r.id}
          className={`${gallery ? "db-card" : "db-list-row"}${doneClass(!!tick && r.values[tick.id] === true, tick && lookBy(type, tick))}${cards.open === r.id ? " menu-open" : ""}${beside === r.id ? " beside" : ""}`}
          {...pointRow(t, type, r)}
          onContextMenu={cards.onMenu(r)}
        >
          {tick && (
            <RowTick
              type={type}
              row={r}
              box={tick}
              titles={titles}
              onTick={() => {
                ticked.current = { row: i, list: box.current?.closest(".db") ?? null };
              }}
            />
          )}
          <CardBody
            type={type}
            row={r}
            fields={gallery ? fields : inList}
            columns={!gallery}
            titles={titles}
            renaming={cards.renaming === r.id}
            onRenamed={cards.done}
          />
        </div>
      ))}
      {cards.node}
    </div>
  );
}

/** The rows as a view of his own draws them (docs/vistas.md §2): a card or a line each, its values changed in place. */
export function OwnCards({
  type,
  rows,
  spec,
  slots,
  titles,
  fresh = null,
  inside = false,
}: {
  type: DataType;
  rows: readonly DataRow[];
  spec: OwnViewSpec;
  slots: Readonly<Record<string, string>>;
  titles: Record<string, string>;
  fresh?: string | null;
  /** Only shown, as the conversation shows a drawing: nothing in it is pressed nor changed. */
  inside?: boolean;
}) {
  const t = useStore((s) => s.t);
  const cards = useCardMenu(type, fresh);
  const beside = useRowBeside();
  const calcs = useCalcs(type, spec, slots, rows, titles);
  if (!rows.length) return <p className="db-hint">{t(inside ? "views.noRows" : "db.empty")}</p>;
  // Under a thumb its name opens it and only its boxes are changed here, as in the phone's lists.
  const thumb = phoneLayout();
  const read = readOnlyOf({ ...type, readOnly: true });
  const title = type.fields.find((f) => f.id === type.titleField);
  const nameOf = (r: DataRow) =>
    titleOf(type, r) || <span className="db-empty">{t("page.untitled")}</span>;
  return (
    <div
      className={`${ownClass(spec)}${inside ? " inside" : ""}`}
      style={{ ["--cards" as string]: rows.length }}
    >
      {rows.map((r) => (
        <div
          key={r.id}
          className={`own-item${cards.open === r.id ? " menu-open" : ""}${beside === r.id && !inside ? " beside" : ""}`}
          {...(inside
            ? {}
            : { "data-row": r.id, ...pointRow(t, type, r), onContextMenu: cards.onMenu(r) })}
        >
          <OwnPieces
            spec={spec}
            slots={slots}
            type={type}
            row={r}
            calcs={calcs}
            still={inside}
            title={
              inside || !title ? (
                <strong className="own-title">{nameOf(r)}</strong>
              ) : thumb ? (
                <button
                  type="button"
                  className="own-title db-title-open"
                  onClick={() => void openRow(r.type ?? type.id, r.id)}
                >
                  {nameOf(r)}
                </button>
              ) : (
                <div className="own-title db-card-title">
                  {cards.renaming === r.id ? (
                    <TextCell
                      row={r.id}
                      field={title}
                      value={r.values[title.id] ?? null}
                      startEditing
                      onDone={cards.done}
                      onSave={(v, from) => void editCell(type.id, r.id, title.id, v, from)}
                    />
                  ) : (
                    <Cell
                      type={type}
                      field={title}
                      row={r}
                      titles={titles}
                      empty={t("page.untitled")}
                    />
                  )}
                  <OpenButton type={type} row={r} />
                </div>
              )
            }
            value={(f) => (
              <Cell
                type={inside || (thumb && f.type !== "checkbox") ? read : type}
                field={f}
                row={r}
                titles={titles}
                // Only to be looked at: what is named in it opens nothing either.
                onSave={inside ? () => undefined : undefined}
              />
            )}
          />
        </div>
      ))}
      {!inside && cards.node}
      <CalcsSaid calcs={calcs} />
    </div>
  );
}

// ---------------------------------------------------------------- calendar

const SOURCE_COLORS = [
  "var(--opt-blue)",
  "var(--opt-green)",
  "var(--opt-orange)",
  "var(--opt-purple)",
  "var(--opt-pink)",
  "var(--opt-yellow)",
  "var(--opt-red)",
  "var(--opt-brown)",
];

interface CalItem {
  type: DataType;
  row: DataRow;
  time: string;
  /** One of its days after the first (`rowDays`). */
  later: boolean;
  color: string;
}

/** A month, from Monday, of every collection given (each with its colour, as the areas of the agenda). */
function CalendarView({
  sources,
  span,
  onSpan,
  onAdd,
}: {
  sources: { type: DataType; rows: DataRow[]; date?: string }[];
  span: "month" | "week";
  onSpan: (s: "month" | "week") => void;
  onAdd: (values?: Record<string, DataValue>) => Promise<unknown>;
}) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const locale = lang === "en" ? "en-GB" : "es-ES";
  const dateOf = (type: DataType, chosen?: string) =>
    type.fields.find((f) => f.id === chosen && (f.type === "date" || f.type === "datetime")) ??
    type.fields.find((f) => f.type === "date" || f.type === "datetime");
  const beside = useRowBeside();
  const main = sources[0];
  const mainDate = main ? dateOf(main.type, main.date) : undefined;
  // The day the view is on; the month or the week around it is shown.
  const [anchor, setAnchor] = useState(() => deviceToday());
  const week = span === "week";
  const monthStart = `${anchor.slice(0, 7)}-01`;
  const first = week ? anchor : monthStart;
  const start = addDays(first, 1 - isoWeekday(first));
  const byDay = useMemo(() => {
    const m = new Map<string, CalItem[]>();
    const zone = deviceZone();
    const last = addDays(start, 41);
    sources.forEach((src, si) => {
      const df = dateOf(src.type, src.date);
      if (!df) return;
      const place = rowDays(src.type, df, zone);
      const color = SOURCE_COLORS[si % SOURCE_COLORS.length] ?? "var(--accent)";
      for (const r of src.rows) {
        const at = place(r);
        if (!at) continue;
        // On each of its days on screen, however long it is; its time, on the first.
        for (
          let d = at.day < start ? start : at.day;
          d <= at.last && d <= last;
          d = addDays(d, 1)
        ) {
          const later = d > at.day;
          const item = { type: src.type, row: r, time: later ? "" : at.time, later, color };
          m.set(d, [...(m.get(d) ?? []), item]);
        }
      }
    });
    // What goes on from the day before first, then by the hour.
    const order = (x: CalItem) => (x.later ? "" : x.time || "99");
    for (const list of m.values()) list.sort((a, b) => order(a).localeCompare(order(b)));
    return m;
  }, [sources, start]);
  if (!mainDate) return <p className="db-hint">{t("db.calendarNeedsDate")}</p>;
  const inMonth = (d: string) => d.slice(0, 7) === first.slice(0, 7);
  const days = Array.from({ length: week ? 7 : 42 }, (_, i) => addDays(start, i));
  const shown = week ? days : days.slice(0, inMonth(days[35] as string) ? 42 : 35);
  const today = deviceToday();
  const fmt = (d: string, o: Intl.DateTimeFormatOptions) =>
    dateFormat(locale, { ...o, timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));
  const long = week
    ? `${fmt(days[0] as string, { day: "numeric", month: "short" })} – ${fmt(days[6] as string, { day: "numeric", month: "short", year: "numeric" })}`
    : fmt(first, { month: "long", year: "numeric" });
  // "octubre de 2026" -> "Octubre de 2026" (only the first letter).
  const title = long.charAt(0).toUpperCase() + long.slice(1);
  const step = (n: number) => setAnchor(week ? addDays(anchor, 7 * n) : shiftMonths(monthStart, n));
  const add = (key: string) =>
    void onAdd({ [mainDate.id]: mainDate.type === "date" ? key : instantOf(key, "09:00") });
  return (
    <div className="db-calendar">
      <div className="db-cal-head">
        <span className="db-cal-title">{title}</span>
        {sources.length > 1 && (
          <span className="db-cal-legend">
            {sources.map((s, i) => (
              <span key={s.type.id} className="db-cal-key">
                <span
                  className="db-dot"
                  style={{ ["--c" as string]: SOURCE_COLORS[i % SOURCE_COLORS.length] }}
                />
                {s.type.name}
              </span>
            ))}
          </span>
        )}
        <div className="segmented small" role="radiogroup" aria-label={t("db.span")}>
          {(["month", "week"] as const).map((sp) => (
            <button
              key={sp}
              type="button"
              role="radio"
              aria-checked={span === sp}
              className={span === sp ? "on" : undefined}
              onClick={() => onSpan(sp)}
            >
              {t(`db.spans.${sp}`)}
            </button>
          ))}
        </div>
        <button type="button" className="btn ghost small" onClick={() => setAnchor(deviceToday())}>
          {t("db.today")}
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={() => step(-1)}
          aria-label={week ? t("db.prevWeek") : t("db.prevMonth")}
        >
          <ChevronLeft size={16} strokeWidth={1.8} />
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={() => step(1)}
          aria-label={week ? t("db.nextWeek") : t("db.nextMonth")}
        >
          <ChevronRight size={16} strokeWidth={1.8} />
        </button>
      </div>
      <div className="db-cal-weekdays">
        {days.slice(0, 7).map((d) => (
          <div key={d} className={`db-cal-wd${week && d === today ? " today" : ""}`}>
            {fmt(d, week ? { weekday: "short", day: "numeric" } : { weekday: "short" })}
          </div>
        ))}
      </div>
      <div className={`db-cal-grid${week ? " week" : ""}`}>
        {shown.map((key) => {
          const items = byDay.get(key) ?? [];
          const visible = week ? items : items.slice(0, 4);
          return (
            <div
              key={key}
              className={`db-cal-day${!week && !inMonth(key) ? " other" : ""}${key === today ? " today" : ""}`}
            >
              <div className="db-cal-num">
                {!week && <span>{dayOf(key)}</span>}
                <button
                  type="button"
                  className="icon-btn tiny db-cal-add"
                  aria-label={`${t("db.new")}: ${day(key, locale)}`}
                  onClick={() => add(key)}
                >
                  <Plus size={12} strokeWidth={2} />
                </button>
              </div>
              {visible.map((it) => (
                <button
                  key={it.row.id}
                  data-row={it.row.id}
                  type="button"
                  className={`db-cal-item${week ? " tall" : ""}${it.later ? " later" : ""}${it.row.ghost ? " ghost" : ""}${beside === it.row.id ? " beside" : ""}`}
                  {...pointRow(t, it.type, it.row)}
                  style={{ ["--c" as string]: it.color }}
                  title={it.row.ghost ? t("ghost.proposed") : undefined}
                  onClick={() =>
                    it.row.ghost
                      ? void openProposal(it.row.ghost)
                      : void openRow(it.type.id, it.row.id)
                  }
                >
                  {it.time && <span className="db-cal-time">{it.time}</span>}
                  <span className="db-cal-text">
                    {titleOf(it.type, it.row) || t("page.untitled")}
                  </span>
                </button>
              ))}
              {items.length > visible.length && (
                <div className="db-cal-more">+{items.length - visible.length}</div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
