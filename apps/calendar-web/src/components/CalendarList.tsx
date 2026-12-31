import type { CalendarDef } from "@boni/calendar";
import { ChevronDown, Eye, EyeOff, Plus, SlidersHorizontal, TriangleAlert, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { EXTERNAL_ACCOUNT, type ExternalStatus, isExternalCalendar } from "../external.ts";
import { t } from "../i18n.ts";
import type { CalendarCandidates, UndatedCandidate } from "../remote.ts";
import { useApp } from "../store.ts";
import { useWhere } from "../where.ts";
import { statusText } from "./ExternalSettings.tsx";
import { Menu } from "./Menu.tsx";
import { focusMenu } from "./useMenuKeys.ts";

/** The sidebar's groups: Boni's calendars as one («Calendarios»; decided 2026-11-02) and the external ones. */
const BONI = "boni";

export function CalendarList() {
  const calendars = useApp((s) => s.data.calendars);
  const source = useApp((s) => s.source);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const groups = [
    {
      id: BONI,
      name: t("sidebar.calendars"),
      cals: calendars.filter((c) => c.accountId !== EXTERNAL_ACCOUNT),
    },
    {
      id: EXTERNAL_ACCOUNT,
      name: t("external.account"),
      cals: calendars.filter((c) => c.accountId === EXTERNAL_ACCOUNT),
    },
  ];

  return (
    <div className="cal-list" data-boni-action="calendars.list">
      {groups.map((g) => {
        if (g.cals.length === 0) return null;
        const closed = collapsed.has(g.id);
        return (
          <section key={g.id} className="account">
            <button
              type="button"
              className="account-head"
              onClick={() =>
                setCollapsed((prev) => {
                  const next = new Set(prev);
                  if (!next.delete(g.id)) next.add(g.id);
                  return next;
                })
              }
            >
              <span className="account-name">{g.name}</span>
              <ChevronDown
                size={13}
                strokeWidth={1.8}
                className={closed ? "chev closed" : "chev"}
              />
            </button>
            {!closed && (
              <Level
                cals={g.cals}
                parentId={null}
                depth={0}
                collapsed={collapsed}
                setCollapsed={setCollapsed}
              />
            )}
          </section>
        );
      })}
      {source === "server" && <WhereRow />}
      {source === "server" && <TaskOffer />}
      {source === "server" && <AddCalendar />}
      <button
        type="button"
        className="add-account"
        onClick={() => useApp.getState().set({ settingsOpen: true, settingsFocus: "external" })}
      >
        <Plus size={15} strokeWidth={1.8} />
        <span>{t("sidebar.addAccount")}</span>
      </button>
    </div>
  );
}

/** Where he has been, shown beside the events or not (where.ts): nothing here while nothing is recorded. */
function WhereRow() {
  const some = useWhere((s) => s.list !== null);
  const hidden = useWhere((s) => s.hidden);
  if (!some) return null;
  const title = t(hidden ? "where.show" : "where.hide");
  const toggle = () => useWhere.getState().toggle();
  return (
    <section className="account">
      <div className={`cal-row ${hidden ? "off" : ""}`}>
        <button
          type="button"
          className="cal-main"
          onClick={toggle}
          aria-pressed={!hidden}
          aria-label={t("where.name")}
          title={title}
        >
          <span className="swatch where-swatch" />
          <span className="cal-name">{t("where.name")}</span>
        </button>
        <button
          type="button"
          className={`icon-btn row-btn eye ${hidden ? "keep" : ""}`}
          title={title}
          onClick={toggle}
        >
          {hidden ? <EyeOff size={14} strokeWidth={1.8} /> : <Eye size={14} strokeWidth={1.8} />}
        </button>
      </div>
    </section>
  );
}

/**
 * A collection of tasks that is no calendar, offered under the calendars (task 236, problem 61: a task for tomorrow
 * written in Boni was in no day here, and nothing said so). One at a time; «Ahora no» puts it away on this device. One
 * with no day chosen says where that is done.
 */
function TaskOffer() {
  const calendars = useApp((s) => s.views.map((v) => v.id).join(" "));
  const live = useApp((s) => s.remote.status === "live");
  const no = useApp((s) => s.notOffered);
  const [list, setList] = useState<CalendarCandidates | null>(null);
  useEffect(() => {
    if (!live) return;
    let on = true;
    const ask = async () => {
      if (document.visibilityState === "hidden") return;
      const l = await useApp.getState().calendarCandidates(true);
      // Not read this time: what was offered stays.
      if (on && l) setList(l);
    };
    void ask();
    // Back here from Boni, where its day may have been chosen, or its first task written.
    document.addEventListener("visibilitychange", ask);
    return () => {
      on = false;
      document.removeEventListener("visibilitychange", ask);
    };
  }, [calendars, live]);
  const offered = (c: { type: string; tasks?: boolean }) => c.tasks && !no.includes(c.type);
  const ready = list?.candidates.find(offered);
  const c = ready ?? list?.undated?.find(offered);
  // Answered, its buttons are gone: the focus goes to the one below, which offers it too.
  const answered = useRef(false);
  const shown = c?.type;
  useEffect(() => {
    if (!answered.current || shown) return;
    answered.current = false;
    if (document.activeElement === document.body)
      document.querySelector<HTMLElement>(".add-calendar > button")?.focus();
  }, [shown]);
  if (!c) return null;
  // One button; with several dates and none chosen, one for each (an older server does not say which there are).
  const days = ready ? [undefined] : ((c as UndatedCandidate).days ?? []);
  const text =
    ready || days.length === 1
      ? "sidebar.offer"
      : days.length
        ? "sidebar.offerDays"
        : "sidebar.offerUndated";
  return (
    <section className="task-offer" aria-label={c.name}>
      <p>{t(text, { name: c.name })}</p>
      {days.map((d) => (
        <button
          key={d?.id ?? ""}
          type="button"
          className="btn"
          data-boni-action="calendars.add"
          onClick={() => {
            answered.current = true;
            void useApp.getState().addCalendar(c.type, d?.id);
          }}
        >
          {days.length > 1 ? d?.name : t("sidebar.offerAdd")}
        </button>
      ))}
      <button
        type="button"
        className="icon-btn tiny"
        onClick={() => {
          answered.current = true;
          useApp.getState().stopOffering(c.type);
        }}
        title={t("sidebar.offerNo")}
        aria-label={`${t("sidebar.offerNo")}: ${c.name}`}
      >
        <X size={13} strokeWidth={1.8} />
      </button>
    </section>
  );
}

/**
 * «+ Añadir calendario»: a menu of the server's collections with a day and no calendar yet (asked when it opens);
 * choosing one makes it a calendar, and the server's new snapshot lists it. One with several dates and none chosen as its
 * day asks which (D-173).
 */
function AddCalendar() {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<CalendarCandidates | null>(null);
  /** The one whose day is being chosen. */
  const [dating, setDating] = useState<UndatedCandidate | null>(null);
  const menu = useRef<HTMLDivElement>(null);
  // Its lines are others: the focus goes to the first of them.
  useEffect(() => {
    if (dating) focusMenu(menu.current?.querySelector("[role='menu']") ?? null);
  }, [dating]);
  const add = (type: string, day?: string) => {
    setOpen(false);
    void useApp.getState().addCalendar(type, day);
  };
  const show = async () => {
    setOpen(true);
    setDating(null);
    setList(null);
    setList((await useApp.getState().calendarCandidates()) ?? { candidates: [] });
  };
  return (
    <div className="add-calendar" ref={menu}>
      <button type="button" className="add-account" onClick={() => void show()}>
        <Plus size={15} strokeWidth={1.8} />
        <span>{t("sidebar.addCalendar")}</span>
      </button>
      <Menu open={open} onClose={() => setOpen(false)} className="add-calendar-menu">
        {dating ? (
          <>
            <div className="menu-note">{t("sidebar.whichDay", { name: dating.name })}</div>
            {dating.days?.map((d) => (
              <button
                key={d.id}
                type="button"
                role="menuitem"
                className="menu-item"
                data-boni-action="calendars.add"
                onClick={() => add(dating.type, d.id)}
              >
                {d.name}
              </button>
            ))}
          </>
        ) : list === null ? (
          <div className="menu-note">…</div>
        ) : list.candidates.length === 0 && !list.undated?.length ? (
          <div className="menu-note">{t("sidebar.noCandidates")}</div>
        ) : (
          list.candidates.map((c) => (
            <button
              key={c.type}
              type="button"
              role="menuitem"
              className="menu-item"
              data-boni-action="calendars.add"
              onClick={() => add(c.type)}
            >
              <span className="add-calendar-name">
                {c.icon ? `${c.icon} ` : ""}
                {c.name}
              </span>
              <span className="add-calendar-count">{c.count}</span>
            </button>
          ))
        )}
        {!dating && !!list?.undated?.length && (
          <>
            {list.candidates.length > 0 && <div className="menu-sep" />}
            {list.undated.map((c) => (
              <button
                key={c.type}
                type="button"
                role="menuitem"
                className="menu-item"
                disabled={!c.days?.length}
                data-boni-action="calendars.add"
                onClick={() => {
                  if (c.days?.length === 1) add(c.type, c.days[0]?.id);
                  else setDating(c);
                }}
              >
                <span className="add-calendar-name">
                  {c.icon ? `${c.icon} ` : ""}
                  {c.name}
                </span>
              </button>
            ))}
            {list.undated.some((c) => !c.days?.length) && (
              <div className="menu-note">{t("sidebar.undated")}</div>
            )}
          </>
        )}
      </Menu>
    </div>
  );
}

/**
 * The rows of a group as a tree (D-24; decided 2026-11-02: a foldable group, and any calendar of it split again):
 * a calendar on its own, or a node (a split definition, or a value split again) as a folded row with its name and
 * the field, with what it makes inside. The folded row is the node's: its gear opens the node's properties and
 * its eye shows or hides everything inside; a calendar's own gear opens its own.
 */
function Level({
  cals,
  parentId,
  depth,
  collapsed,
  setCollapsed,
}: {
  cals: CalendarDef[];
  parentId: string | null;
  depth: number;
  collapsed: Set<string>;
  setCollapsed: (f: (prev: Set<string>) => Set<string>) => void;
}) {
  const toggle = useApp((s) => s.toggleCalendar);
  const seen = new Set<string>();
  const out: React.ReactNode[] = [];
  for (const c of cals) {
    const path = c.path ?? [];
    if (depth > 0 && path[depth - 1]?.id !== parentId) continue;
    if (path.length === depth) {
      out.push(<CalRow key={c.id} c={c} depth={depth} />);
      continue;
    }
    const node = path[depth];
    if (!node || seen.has(node.id)) continue;
    seen.add(node.id);
    const gid = `group:${node.id}`;
    const closed = collapsed.has(gid);
    const inside = cals.filter((x) => x.path?.[depth]?.id === node.id);
    const anyVisible = inside.some((m) => m.visible);
    out.push(
      <div key={gid} className="cal-group" data-group={node.id}>
        <div className="cal-group-row" style={{ "--depth": depth } as React.CSSProperties}>
          <button
            type="button"
            className="cal-group-head"
            onClick={() =>
              setCollapsed((prev) => {
                const next = new Set(prev);
                if (!next.delete(gid)) next.add(gid);
                return next;
              })
            }
          >
            <ChevronDown size={12} strokeWidth={1.8} className={closed ? "chev closed" : "chev"} />
            <span className="cal-group-name">{node.name}</span>
            <span className="cal-group-by">{t("sidebar.groupBy", { field: node.fieldName })}</span>
          </button>
          <button
            type="button"
            className="icon-btn row-btn gear"
            title={t("sidebar.groupProperties", { name: node.name })}
            aria-label={t("sidebar.groupProperties", { name: node.name })}
            onClick={() => useApp.getState().set({ schemaCalendarId: node.id })}
          >
            <SlidersHorizontal size={13} strokeWidth={1.8} />
          </button>
          <button
            type="button"
            className={`icon-btn row-btn eye ${anyVisible ? "" : "keep"}`}
            title={anyVisible ? t("sidebar.hideAll") : t("sidebar.showAll")}
            aria-label={anyVisible ? t("sidebar.hideAll") : t("sidebar.showAll")}
            onClick={() => {
              // Everything inside at once: hidden while any shows, shown otherwise.
              for (const m of inside) if (m.visible === anyVisible) toggle(m.id);
            }}
          >
            {anyVisible ? (
              <Eye size={14} strokeWidth={1.8} />
            ) : (
              <EyeOff size={14} strokeWidth={1.8} />
            )}
          </button>
        </div>
        {!closed && (
          <Level
            cals={inside}
            parentId={node.id}
            depth={depth + 1}
            collapsed={collapsed}
            setCollapsed={setCollapsed}
          />
        )}
      </div>,
    );
  }
  return <>{out}</>;
}

/** An external calendar whose last download failed: why, and the way to its address. */
function FailingCalendar({ c, status }: { c: CalendarDef; status: ExternalStatus }) {
  const { locale, tz } = useApp((s) => s.settings);
  const why = t("sidebar.failing", { name: c.name, status: statusText(status, locale, tz) });
  return (
    <button
      type="button"
      className="icon-btn row-btn keep failing"
      title={why}
      aria-label={why}
      onClick={() => useApp.getState().set({ settingsOpen: true, settingsFocus: "feeds" })}
    >
      <TriangleAlert size={14} strokeWidth={1.8} />
    </button>
  );
}

function CalRow({ c, depth = 0 }: { c: CalendarDef; depth?: number }) {
  const failing = useApp((s) => s.external.status[c.id]);
  const toggle = useApp((s) => s.toggleCalendar);
  return (
    <div
      data-cal={c.id}
      className={`cal-row ${c.visible ? "" : "off"}${depth ? " member" : ""}`}
      style={{ "--depth": depth } as React.CSSProperties}
    >
      <button
        type="button"
        className="cal-main"
        onClick={() => toggle(c.id)}
        // Said with its name: «Personal, mostrado».
        aria-pressed={c.visible}
        aria-label={c.name}
        title={c.visible ? t("sidebar.hide") : t("sidebar.show")}
      >
        <span className="swatch" style={{ "--c": c.color } as React.CSSProperties} />
        <span className="cal-name">{c.name}</span>
      </button>
      {failing?.state === "error" && <FailingCalendar c={c} status={failing} />}
      <button
        type="button"
        className="icon-btn row-btn gear"
        title={t("sidebar.properties")}
        onClick={() => useApp.getState().set({ schemaCalendarId: c.id })}
      >
        <SlidersHorizontal size={13} strokeWidth={1.8} />
      </button>
      <button
        type="button"
        className={`icon-btn row-btn eye ${c.visible ? "" : "keep"}`}
        title={c.visible ? t("sidebar.hide") : t("sidebar.show")}
        onClick={() => toggle(c.id)}
      >
        {c.visible ? <Eye size={14} strokeWidth={1.8} /> : <EyeOff size={14} strokeWidth={1.8} />}
      </button>
    </div>
  );
}
