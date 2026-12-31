// The phone's «Páginas» as lists for a finger (docs/design-guide.md, «El móvil»): the library, and a collection's records.
import {
  boxRules,
  type DatabaseView,
  filtersBox,
  type ListShow,
  opensOn,
  sortRows,
} from "@boni/views";
import { ChevronRight, Database, ListFilter, Search, Trash2, Workflow, X } from "lucide-react";
import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react";
import type { DataRow } from "../core/agent.ts";
import { eventsBy, phoneBox } from "../core/listBox.ts";
import { foundRows, type PhoneSection, phoneSections } from "../core/phoneList.ts";
import { ownDrawn, useOwnViews } from "../ownViews.ts";
import {
  chosenShow,
  listFilters,
  listSearches,
  loadDataTypes,
  loadRest,
  loadRows,
  loadTrash,
  openCollection,
  openFind,
  openPage,
  setTableNow,
  showAutomations,
  showShared,
  useStore,
  useViews,
  watchRows,
} from "../store.ts";
import { BoniFilterBar, useBoniFilter } from "./BoniFilterBar.tsx";
import { filterRows, NOT_DRAWN, OwnCards, RowsLeftLine } from "./DatabaseBlock.tsx";
import { PhoneOwnViews, ViewBar } from "./DatabaseHead.tsx";
import { ListShown } from "./ListShown.tsx";
import { LoadFailed } from "./LoadFailed.tsx";
import { LargeTitle } from "./MobileParts.tsx";
import { PhoneRows } from "./PhoneRows.tsx";
import { PhoneSamples } from "./SampleTables.tsx";
import { useSharedWithMe } from "./SharedView.tsx";
import { useSteadyRows } from "./steadyRows.ts";
import { TableFiles } from "./TableFiles.tsx";
import { ThingIcon } from "./ThingIcon.tsx";

/** «Páginas»: the search, the owner's pages and his collections, as grouped lists with what each holds. */
export function MobileLibrary() {
  const t = useStore((s) => s.t);
  const pages = useStore((s) => s.pages);
  const types = useStore((s) => s.dataTypes);
  const shared = useSharedWithMe();
  const failed = useStore((s) => (s.dataTypes ? null : s.notLoaded.types));
  useEffect(() => {
    void loadDataTypes();
  }, []);
  // A page whose parent is gone shows here too (never lost), as in the sidebar.
  const own = (pages ?? []).filter(
    (p) => !p.template && (!p.parent || !pages?.some((q) => q.id === p.parent)),
  );
  const cols = (types ?? []).filter((d) => !d.system);
  const nameOf = (id?: string) => cols.find((d) => d.id === id)?.name;
  return (
    <main className="m-scroll m-screen">
      <LargeTitle title={t("tab.pages")} />
      <button type="button" className="m-searchbar" onClick={() => openFind()}>
        <Search size={18} strokeWidth={1.8} />
        <span>{t("list.search")}</span>
      </button>
      {own.length > 0 && (
        <section>
          <h2 className="m-label">{t("nav.pages")}</h2>
          <ul className="m-group">
            {own.map((p) => (
              <li key={p.id} className="m-item">
                <button
                  type="button"
                  className="m-item-main row"
                  onClick={() => void openPage(p.id)}
                >
                  <span className="m-item-icon">
                    <ThingIcon of={p} size={20} />
                  </span>
                  <span className="m-item-title">{p.title || t("page.untitled")}</span>
                  <ChevronRight size={18} strokeWidth={1.8} className="m-chev" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {cols.length > 0 && (
        <section>
          <h2 className="m-label">{t("list.collections")}</h2>
          <ul className="m-group">
            {cols.map((d) => (
              <li key={d.id} className="m-item">
                <button
                  type="button"
                  className="m-item-main row"
                  onClick={() => openCollection(d.id)}
                >
                  <span className="m-item-icon">
                    <ThingIcon of={d} size={20} none={Database} />
                  </span>
                  <span className="m-item-text">
                    <span className="m-item-title">{d.name}</span>
                    {d.parent && nameOf(d.parent) && (
                      <span className="m-item-sub">
                        {t("list.inside", { name: nameOf(d.parent) ?? "" })}
                      </span>
                    )}
                  </span>
                  {d.count !== undefined && <span className="m-count">{d.count}</span>}
                  <ChevronRight size={18} strokeWidth={1.8} className="m-chev" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <PhoneSamples />
      {shared.length > 0 && (
        <section>
          <h2 className="m-label">{t("shared.section")}</h2>
          <ul className="m-group">
            {shared.map((c) => (
              <li key={`${c.owner.id}:${c.id}`} className="m-item">
                <button type="button" className="m-item-main row" onClick={() => showShared(c)}>
                  <span className="m-item-icon">
                    <ThingIcon of={c} size={20} none={Database} />
                  </span>
                  <span className="m-item-text">
                    <span className="m-item-title">{c.name}</span>
                    <span className="m-item-sub">{c.owner.name}</span>
                  </span>
                  <ChevronRight size={18} strokeWidth={1.8} className="m-chev" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {failed && <LoadFailed failed={failed} again={loadDataTypes} />}
      {/* Boni's own: «Automatizaciones», to look at the map and run one (it is edited on the computer; docs/sistema.md
          §4.4), its pages, and the trash (252). */}
      <section>
        <h2 className="m-label">{t("map.group.boni")}</h2>
        <ul className="m-group">
          <Place icon={<Workflow size={20} strokeWidth={1.8} />} open={() => showAutomations()}>
            {t("nav.flows")}
          </Place>
          {(pages ?? [])
            .filter((p) => p.template)
            .map((p) => (
              <Place
                key={p.id}
                icon={<ThingIcon of={p} size={20} />}
                open={() => void openPage(p.id)}
              >
                {p.title || t("page.untitled")}
              </Place>
            ))}
          <Place icon={<Trash2 size={20} strokeWidth={1.8} />} open={() => void loadTrash()}>
            {t("page.trash")}
          </Place>
        </ul>
      </section>
    </main>
  );
}

function Place({ icon, open, children }: { icon: ReactNode; open: () => void; children: string }) {
  return (
    <li className="m-item">
      <button type="button" className="m-item-main row" onClick={open}>
        <span className="m-item-icon">{icon}</span>
        <span className="m-item-title">{children}</span>
        <ChevronRight size={18} strokeWidth={1.8} className="m-chev" />
      </button>
    </li>
  );
}

const TABLE: DatabaseView = { layout: "table" };
const NO_ROWS: DataRow[] = [];
const NO_TITLES = {};
const NO_FOCUS = { what: null, n: 0 } as const;

/**
 * A collection as a list for a thumb (PhoneRows.tsx): its search, its filter, its saved views when it has several (each
 * with its filter and its order), chips to see what is to do, done or all (with a done box) unless the view says so itself.
 * Without an order of the view's own it opens at today, or goes by title (core/phoneList.ts). Boni's filter goes over
 * the view's, as in the table: every row it takes shows, to do or done.
 */
export function MobileList({ type }: { type: string }) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const def = useStore((s) => s.dataTypes?.find((x) => x.id === type));
  const data = useStore((s) => s.rows[type]);
  const { view, onView, control: views } = useViews(type, TABLE);
  const [filtering, setFiltering] = useState(false);
  const ownKnown = useOwnViews(view.layout === "own");
  const drawn = view.layout === "own" ? ownDrawn(ownKnown, view.own) : null;
  const [shownHere, setShownHere] = useState(50);
  const chosen = !!view.sort || !!view.filter?.length;
  const [, setFilter] = useState<ListShow>();
  // The box its view says (D-168), the same list as on the computer; one that does not say, its collection's.
  const done = def && phoneBox(def, view);
  const events = !!def && eventsBy(def, done);
  const filter = chosenShow(type, done?.id) ?? opensOn(events);
  const [query, setQuery] = useState(() => listSearches.get(type) ?? "");
  useEffect(() => {
    const stop = watchRows(type);
    void loadRows(type);
    return stop;
  }, [type]);
  const rows = data?.rows ?? NO_ROWS;
  const titles = data?.titles ?? NO_TITLES;
  const left = data?.left;
  const looking = !!query.trim();
  const boni = useBoniFilter(type);
  // A search and Boni's filter look in every row, not only in the first ones here. Asked for once: what stops it (no
  // connection) is said under the list, with «Cargar el resto».
  const rest = (looking || !!boni) && !!left?.next;
  useEffect(() => {
    if (rest && !left?.loading) void loadRest(type);
  }, [rest, type]);
  const boxed = !!done && !boni && !filtersBox(view.filter, done.id);
  const show = boxed ? filter : "all";
  // What the list leaves out and its view does not say, for Boni (F9, task 351): what is looked for, «Pendientes», «Hechas».
  const listKey = useId();
  const looks = query.trim();
  const box = show === "all" ? undefined : done?.id;
  useEffect(() => {
    if (!looks && !box) return;
    const rules = box ? boxRules(box, show, events) : [];
    setTableNow(listKey, { type, search: looks, rules });
    return () => setTableNow(listKey, null);
  }, [looks, box, show, events, type, listKey]);
  // In the view's order, or null when it has none; one ticked in a list that goes by its box stays under the finger.
  const list = useRef<HTMLElement>(null);
  const [inOrder, own] = useMemo((): [DataRow[], PhoneSection[] | null] => {
    if (!def) return [NO_ROWS, []];
    const rules = [
      ...(view.filter ?? []),
      ...(boni?.rules ?? []),
      ...(box ? boxRules(box, show, events) : []),
    ];
    const kept = filterRows(rows, def, rules);
    const found = foundRows(def, kept, titles, query, lang);
    return view.sort
      ? [sortRows(found, def, view, titles), null]
      : [NO_ROWS, phoneSections(def, found, { todo: show === "todo" })];
  }, [def, rows, titles, view.filter, view.sort, boni, box, events, show, query, lang]);
  const asks = JSON.stringify([type, view.filter, view.sort, boni?.n, show, query]);
  const steady = useSteadyRows(list, inOrder, asks);
  const sections = useMemo(() => own ?? [{ key: "all" as const, rows: steady }], [own, steady]);
  const failed = useStore((s) =>
    s.dataTypes ? (s.rows[type] ? null : s.notLoaded[`rows:${type}`]) : s.notLoaded.types,
  );
  if (failed)
    return (
      <main className="m-scroll m-screen">
        {def && <LargeTitle title={def.name} />}
        <LoadFailed
          failed={failed}
          again={() => Promise.all([def ? null : loadDataTypes(), loadRows(type)])}
        />
      </main>
    );
  if (!def || !data)
    return (
      <main className="m-scroll">
        <div
          className="page-loading"
          role="status"
          aria-busy="true"
          aria-label={t("chart.loading")}
        />
      </main>
    );
  const search = (q: string) => {
    listSearches.set(type, q);
    setQuery(q);
  };
  const filterBy = (f: ListShow) => {
    if (done) listFilters.set(type, { box: done.id, show: f });
    setFilter(f);
  };
  const none = sections.every((s) => !s.rows.length);
  return (
    <main className="m-scroll m-screen" ref={list}>
      <LargeTitle title={def.name} />
      <TableFiles type={type} />
      {(rows.length > 0 || looking) && (
        <div className="m-searchrow">
          <div className="m-searchbar">
            <Search size={18} strokeWidth={1.8} aria-hidden="true" />
            <input
              type="search"
              enterKeyHint="search"
              value={query}
              placeholder={t("list.search")}
              aria-label={t("list.search")}
              onChange={(e) => search(e.target.value)}
              // «Buscar» of the keyboard puts it away: what was found is already there.
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            />
            {query && (
              <button
                type="button"
                className="m-icon"
                aria-label={t("list.clear")}
                onClick={() => search("")}
              >
                <X size={18} strokeWidth={1.8} />
              </button>
            )}
          </div>
          <button
            type="button"
            className={`m-icon m-filter${chosen ? " on" : ""}`}
            aria-label={t("db.opt.filter")}
            aria-expanded={filtering}
            onClick={() => setFiltering(!filtering)}
          >
            <ListFilter size={20} strokeWidth={1.8} />
          </button>
          <PhoneOwnViews type={def} view={view} onView={onView} views={views} />
        </div>
      )}
      {/* Kept in the view, its rows stay the ones that were here, to do or done. */}
      <BoniFilterBar type={def} view={view} onView={onView} onKept={() => filterBy("all")} />
      {/* The view's filter and order, as on the computer: they are the view's, there too. */}
      {filtering && (
        <ViewBar type={def} view={view} onView={onView} focus={NO_FOCUS} onDone={() => undefined} />
      )}
      {views.list.length > 1 && (
        <div className="m-chips" role="tablist" aria-label={t("db.views")}>
          {views.list.map((v) => (
            <button
              key={v.id}
              type="button"
              role="tab"
              aria-selected={v.id === views.active}
              className={`m-chip${v.id === views.active ? " on" : ""}`}
              onClick={() => views.onSwitch(v.id)}
            >
              {v.name}
            </button>
          ))}
        </div>
      )}
      {boxed && <ListShown show={filter} onShow={filterBy} />}
      {typeof drawn === "string" && drawn !== "waiting" && (
        <p className="m-hint">{t(NOT_DRAWN[drawn])}</p>
      )}
      {none ? (
        <p className="m-hint">{t(looking || boni ? "find.none" : "mobile.rowsEmpty")}</p>
      ) : drawn && typeof drawn === "object" && view.own ? (
        // A view of his own (docs/vistas.md): its cards, in the order the list has them, the first ones as it goes.
        <>
          <OwnCards
            type={def}
            rows={sections.flatMap((s) => s.rows).slice(0, shownHere)}
            spec={drawn.spec}
            slots={view.own.slots}
            titles={titles}
          />
          {sections.reduce((n, s) => n + s.rows.length, 0) > shownHere && (
            <button
              type="button"
              className="db-add-row"
              onClick={() => setShownHere((n) => n + 100)}
            >
              {t("db.loadMore", {
                n: sections.reduce((n, s) => n + s.rows.length, 0) - shownHere,
              })}
            </button>
          )}
        </>
      ) : (
        <PhoneRows
          def={def}
          sections={sections}
          titles={titles}
          hide={view.hide}
          box={done ?? null}
        />
      )}
      {left && (
        <RowsLeftLine
          here={rows.length}
          left={left}
          looked={looking || !!boni || show !== "all" || !!view.filter?.length}
          onRest={() => void loadRest(type)}
        />
      )}
    </main>
  );
}
