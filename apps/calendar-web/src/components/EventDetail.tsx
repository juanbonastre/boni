/**
 * An event's detail (a popover or the side panel): title, when, repetition, calendar, its properties, task state and
 * actions.
 */
import {
  type CalEvent,
  candidatesFor,
  civilFromDays,
  endAtMinute,
  eventDurationMinutes,
  externalCalendarOf,
  formatDuration,
  formatMinute,
  fromLocal,
  hostOf,
  isExternalId,
  isProposalId,
  linksOf,
  occurrenceId,
  type PropertyDef,
  type PropValue,
  type Recurrence,
  resolveOccurrence,
  seenIn,
  startAtMinute,
  suggestLink,
  timesBack,
  toLocal,
  toldIn,
  videoLink,
  type When,
  whenStartDay,
} from "@boni/calendar";
import { MAX_TEXT } from "@boni/entities";
import {
  AlignLeft,
  ArrowRight,
  Calendar as CalendarIcon,
  CheckSquare,
  Clock,
  Copy,
  ExternalLink,
  Globe,
  Hash,
  Inbox,
  Link as LinkIcon,
  ListChecks,
  MapPin,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  Repeat,
  Square,
  Tag,
  Trash2,
  Type,
  Video,
  X,
} from "lucide-react";
import {
  type CSSProperties,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { dayText, stampText } from "../dateText.ts";
import { useCalendarMap, useTouch } from "../hooks.ts";
import { appRect, appRoot, findInApp, focusedInApp, openUrl } from "../host.ts";
import { t } from "../i18n.ts";
import {
  monthlyChoices,
  nthText,
  presetOf,
  type RecPreset,
  recurrenceLabel,
  ruleOf,
} from "../recurrence.ts";
import { firstId, useApp } from "../store.ts";
import { useViewport } from "../ViewportContext.tsx";
import {
  ChoicePicker,
  DateField,
  DraftInput,
  fromIso,
  overLimitField,
  TimeInput,
  toIso,
} from "./fields.tsx";
import { Menu } from "./Menu.tsx";
import { Part } from "./Part.tsx";
import { RecurrenceModal } from "./RecurrenceModals.tsx";
import { EventReminders } from "./Reminders.tsx";
import { useFollowEvent } from "./useFollowEvent.ts";
import { placeMenus } from "./useMenuPlace.ts";
import { type SheetDrag, useSheet } from "./useSheet.ts";
import { HereLine, ZonePicker } from "./ZonePicker.tsx";

const DETAIL_W = 340;
/** With a finger its controls are larger, and so is it. */
const TOUCH_DETAIL_W = 380;

/** The event the detail shows: the selected one in the panel, the popover's own otherwise. */
const shownId = (s: { detailMode: string; selectedId: string | null; popoverId: string | null }) =>
  s.detailMode === "panel" ? s.selectedId : s.popoverId;

export function EventDetail() {
  const mode = useApp((s) => s.detailMode);
  const id = useApp(shownId);
  const stored = useApp((s) => s.data.events);
  const tz = useApp((s) => s.settings.tz);
  const kept = useMemo(() => (id ? resolveOccurrence(stored, id) : null), [stored, id]);
  // Its place in the calendar goes by the screen's clock; what the detail says, by the event's own when it has one.
  const seen = useMemo(() => kept && seenIn(kept, tz), [kept, tz]);
  const ev = useMemo(() => kept && toldIn(kept, tz), [kept, tz]);
  const drag = useApp((s) => s.drag);
  // Another event is about to show here: what is being typed is saved first (leaving a field saves it), in its event.
  useEffect(
    () =>
      useApp.subscribe((s, prev) => {
        const [id, was] = [shownId(s), shownId(prev)];
        if (id !== was && firstId(id) !== firstId(was)) findInApp(".detail :focus")?.blur();
      }),
    [],
  );
  // The window going (closed, reloaded) leaves the field too: what is typed in it is saved, to be sent when it opens.
  useEffect(() => {
    // Of a repeated event, it asks which ones: the question is asked again when it opens (`keepHalf`).
    const onHide = () => {
      findInApp(".detail :focus")?.blur();
      useApp.getState().keepHalf();
    };
    const onShow = (e: PageTransitionEvent) => e.persisted && useApp.getState().forgetHalf();
    window.addEventListener("pagehide", onHide);
    window.addEventListener("pageshow", onShow);
    return () => {
      window.removeEventListener("pagehide", onHide);
      window.removeEventListener("pageshow", onShow);
    };
  }, []);
  useFollowEvent(seen);
  if (!ev || (drag && drag.kind !== "create" && drag.id === ev.id && mode === "popover"))
    return null;
  return mode === "panel" ? (
    <aside className="detail-panel" tabIndex={-1} aria-label={ev.title || t("event.untitled")}>
      <DetailBody key={firstId(ev.id)} ev={ev} />
    </aside>
  ) : (
    <Popover ev={ev} />
  );
}

/** An app lower than this (px) has a keyboard over it: a phone on its side. */
const LOW_HEIGHT = 300;

function Popover({ ev }: { ev: CalEvent }) {
  const vp = useViewport();
  const compact = useApp((s) => s.compact);
  const width = useTouch() ? TOUCH_DETAIL_W : DETAIL_W;
  // The month with fewer weeks, or more, has moved its event: the detail is placed again.
  useApp((s) => s.monthRows);
  const ref = useRef<HTMLDivElement>(null);
  const [hidden, setHidden] = useState(true);
  const sheet = useSheet(ref, ev, compact);

  const place = useCallback(() => {
    const pop = ref.current;
    if (!pop) return;
    // On a phone the detail is a sheet at the bottom (CSS), whatever the event's place.
    if (useApp.getState().compact) {
      pop.style.left = "";
      pop.style.top = "";
      setHidden(false);
      return;
    }
    const id = CSS.escape(ev.id);
    const anchor =
      findInApp<HTMLElement>(
        `.ev[data-id="${id}"], .bar[data-id="${id}"], .mchip[data-id="${id}"]`,
      ) ??
      // One of too many at once: the «+N» that stands for it.
      findInApp<HTMLElement>(`.ev-crowd[data-crowd~="${id}"]`);
    if (!anchor) {
      // The view failed (I-50) and its events went with it: what is being written stays in sight, where it was.
      const fault = findInApp(".stage > .fault");
      if (fault && !pop.style.top) {
        const stage = (fault.parentElement as HTMLElement).getBoundingClientRect();
        pop.style.left = `${Math.round(Math.max(8, stage.right - appRect().left - width - 8))}px`;
        pop.style.top = `${Math.round(stage.top - appRect().top + 8)}px`;
      }
      setHidden(!fault && !overLimitField());
      return;
    }
    const a = anchor.getBoundingClientRect();
    // Viewport coordinates, kept inside the app's box; the popover is positioned relative to that box.
    const box = appRect();
    const body = findInApp(".stage")?.getBoundingClientRect();
    const offscreen = a.bottom < (body?.top ?? box.top) || a.top > (body?.bottom ?? box.bottom);
    // With a text over its limit the detail holds the app (`overLimitField`): it stays in sight, where it was.
    if (offscreen && overLimitField()) return setHidden(false);
    const h = pop.offsetHeight;
    const maxBottom = (body?.bottom ?? box.bottom) - 8;
    // A phone on its side with the keyboard up leaves the hours no room: the detail goes over the bar too, and while
    // it is written in it stays, wherever its event is.
    const low = box.bottom - box.top < LOW_HEIGHT;
    const written =
      low && pop.contains(focusedInApp()) && focusedInApp()?.matches("input, textarea");
    const minTop = (low ? box.top : (body?.top ?? box.top)) + 8;
    let left = a.right + 10;
    if (left + width > box.right - 8) left = a.left - width - 10;
    if (left < box.left + 8)
      left = Math.max(box.left + 8, Math.min(box.right - width - 8, a.left + 12));
    let top = a.top;
    if (top + h > maxBottom) top = maxBottom - h;
    top = Math.max(minTop, top);
    pop.style.left = `${Math.round(left - box.left)}px`;
    pop.style.top = `${Math.round(top - box.top)}px`;
    setHidden(offscreen && !written);
    placeMenus();
  }, [ev.id, width]);

  useLayoutEffect(() => {
    place();
    const raf = requestAnimationFrame(place);
    return () => cancelAnimationFrame(raf);
  });
  useEffect(() => vp.subscribe(place), [vp, place]);
  useEffect(() => {
    // The app's box can change size without the window doing so (a pane resized inside a host).
    const root = appRoot();
    if (!root) {
      window.addEventListener("resize", place);
      return () => window.removeEventListener("resize", place);
    }
    const ro = new ResizeObserver(() => place());
    ro.observe(root);
    return () => ro.disconnect();
  }, [place]);

  return (
    <div
      ref={ref}
      // The focus lands here when it opens from the keyboard (useEventKeys).
      tabIndex={-1}
      role="dialog"
      aria-label={ev.title || t("event.untitled")}
      className={`popover ${hidden ? "is-hidden" : ""}`}
      style={{ width: compact ? undefined : width }}
    >
      <DetailBody key={firstId(ev.id)} ev={ev} drag={sheet} />
    </div>
  );
}

function PropertyIcon({ type }: { type: PropertyDef["type"] }) {
  const p = { size: 15, strokeWidth: 1.8 };
  switch (type) {
    case "number":
      return <Hash {...p} />;
    case "select":
    case "multiselect":
      return <Tag {...p} />;
    case "checkbox":
      return <ListChecks {...p} />;
    case "date":
      return <CalendarIcon {...p} />;
    case "url":
      return <LinkIcon {...p} />;
    case "project":
      return <Globe {...p} />;
    default:
      return <Type {...p} />;
  }
}

function DetailBody({ ev, drag }: { ev: CalEvent; drag?: SheetDrag }) {
  const app = useApp();
  const mode = app.detailMode;
  const cal = app.data.calendars.find((c) => c.id === ev.calendarId);
  const [menu, setMenu] = useState(false);
  const isNew = app.newEventId === ev.id;
  const close = () => app.clearSelection();
  const tasks = app.supportsTasks(ev.calendarId);
  // Only where it can be kept; an external event's own is shown, read only.
  const places = app.supportsLocation(ev.calendarId) || !!ev.location;
  const describes = app.supportsDescription(ev.calendarId) || !!ev.description;
  const locked = app.isLocked(ev.id);
  // A proposal of Boni's inbox (plan b2): shown as it would be, decided in Boni.
  const proposal = isProposalId(ev.id);
  const update = (patch: Partial<CalEvent>, over?: boolean) => app.editEvents([ev.id], patch, over);
  const setProp = (id: string, v: PropValue, over?: boolean) =>
    update({ props: { ...ev.props, [id]: v } }, over);
  const { h24, locale } = app.settings;
  const fmt = useCallback((m: number) => formatMinute(m, h24, locale), [h24, locale]);
  // Its links (task 49): the video call as the button above, every http(s) address as a pill by its host.
  const video = videoLink(ev);
  const links = linksOf(ev);

  return (
    <div
      className="detail"
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <div className="detail-head" {...drag}>
        <span className="detail-kind">
          {t(proposal ? "event.proposal" : ev.isTask ? "event.typeTask" : "event.page")}
        </span>
        <span className="spacer" />
        {app.noteOfEvent(ev.id) && (
          <button
            type="button"
            className="icon-btn"
            title={t("event.openInBoni")}
            onClick={() => void app.openNote(ev.id)}
          >
            <ExternalLink size={15} />
          </button>
        )}
        <div className="menu-anchor" hidden={proposal}>
          <button
            type="button"
            className="icon-btn"
            title={t("event.more")}
            aria-haspopup="menu"
            aria-expanded={menu}
            onClick={() => setMenu((m) => !m)}
          >
            <MoreHorizontal size={16} />
          </button>
          <Menu open={menu} onClose={() => setMenu(false)} className="detail-menu">
            <button
              type="button"
              role="menuitem"
              className="menu-item"
              onClick={() => {
                const copy = app.duplicateEvent(ev.id);
                if (copy) app.select(copy, true);
                setMenu(false);
              }}
            >
              <Copy size={14} /> {t("event.duplicate")}
            </button>
            <button
              type="button"
              role="menuitem"
              className="menu-item danger"
              disabled={locked}
              onClick={() => {
                setMenu(false);
                app.removeEvents([ev.id]);
              }}
            >
              <Trash2 size={14} /> {t("event.delete")}
            </button>
          </Menu>
        </div>
        <button
          type="button"
          className="icon-btn"
          title={mode === "panel" ? t("event.collapse") : t("event.expand")}
          onClick={() => {
            const over = overLimitField();
            if (over) over.focus();
            else app.setDetailMode(mode === "panel" ? "popover" : "panel");
          }}
        >
          {mode === "panel" ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
        </button>
        <button type="button" className="icon-btn" title={t("event.close")} onClick={close}>
          <X size={16} />
        </button>
      </div>

      {proposal && app.canOpenInbox() && (
        <div className="detail-join">
          <button type="button" className="btn primary" onClick={() => app.openInbox(ev.id)}>
            <Inbox size={15} strokeWidth={1.8} /> {t("event.openInbox")}
          </button>
        </div>
      )}
      {/* The event's video call (task 49): one button, outside the fields a read-only calendar locks. */}
      {video && (
        <div className="detail-join">
          <button type="button" className="btn primary" onClick={() => openUrl(video)}>
            <Video size={15} strokeWidth={1.8} /> {t("event.join")}
          </button>
        </div>
      )}
      {/* An external calendar's event (task 50): a record of the user's it is, or a new one made from it. */}
      {isExternalId(ev.id) && (
        <Part on={ev}>
          <LinkExternal ev={ev} />
        </Part>
      )}
      {/* A read-only calendar (a subscription): everything shows, nothing can be changed. */}
      <fieldset className="detail-fields" disabled={locked}>
        <div className="detail-title">
          <button
            type="button"
            className="task-toggle"
            disabled={!tasks}
            title={tasks ? (ev.isTask ? t("event.done") : t("event.task")) : undefined}
            style={{ "--c": cal?.color ?? "#888" } as CSSProperties}
            onClick={() => (ev.isTask ? update({ done: !ev.done }) : update({ isTask: true }))}
          >
            {ev.isTask ? (
              ev.done ? (
                <CheckSquare size={18} />
              ) : (
                <Square size={18} />
              )
            ) : (
              <span className="cal-dot" />
            )}
          </button>
          <DraftInput
            className="title-input"
            value={ev.title}
            placeholder={t("event.title")}
            limit={MAX_TEXT}
            label={t("event.title")}
            autoFocus={isNew}
            escKeeps={isNew}
            onCommit={(v, over) => {
              // Pasted from a table it can bring tabs.
              update({ title: v.replace(/\s+/g, " ").trim() }, over);
              if (isNew) app.set({ newEventId: null });
            }}
          />
        </div>

        <div className="detail-section">
          <Part on={ev}>
            {ev.linked || ev.linkLost ? (
              <>
                {/* A linked record's time is the external event's (task 50): shown, not edited here. */}
                <fieldset className="when-locked" disabled={!!ev.linked}>
                  <WhenEditor ev={ev} fmt={fmt} />
                </fieldset>
                <LinkedRow ev={ev} />
              </>
            ) : (
              <WhenEditor ev={ev} fmt={fmt} />
            )}
            {app.supportsRecurrence(ev.calendarId) && <RepeatRow ev={ev} />}
          </Part>
        </div>

        <div className="detail-section">
          <div className="prop-row">
            <span className="prop-icon">
              <span className="swatch sm" style={{ "--c": cal?.color } as CSSProperties} />
            </span>
            <span className="prop-name">{t("event.calendar")}</span>
            <div className="prop-value">
              <ChoicePicker
                choices={app.data.calendars
                  .filter((c) => !c.readOnly || c.id === ev.calendarId)
                  .map((c) => ({ id: c.id, label: c.name, color: c.color }))}
                selected={[ev.calendarId]}
                onChange={(ids) => ids[0] && update({ calendarId: ids[0] })}
                label={t("event.calendar")}
                placeholder="—"
              />
            </div>
          </div>
          {tasks && app.supportsEvents(ev.calendarId) && (
            <div className="prop-row">
              <span className="prop-icon">
                <CheckSquare size={15} strokeWidth={1.8} />
              </span>
              {/* No name of its own: «Tipo» is a collection's column, and says something else (problem 300). */}
              <div className="prop-value">
                <div className="segmented small" role="radiogroup" aria-label={t("event.type")}>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={!ev.isTask}
                    className={ev.isTask ? "" : "on"}
                    onClick={() => ev.isTask && update({ isTask: false, done: false })}
                  >
                    {t("event.typeEvent")}
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={ev.isTask}
                    className={ev.isTask ? "on" : ""}
                    onClick={() => !ev.isTask && update({ isTask: true })}
                  >
                    {t("event.typeTask")}
                  </button>
                </div>
              </div>
            </div>
          )}
          {tasks && ev.isTask && (
            <label className="prop-row">
              <span className="prop-icon" />
              <span className="prop-name">{t("event.done")}</span>
              <span className="prop-value">
                <input
                  type="checkbox"
                  className="check"
                  checked={ev.done}
                  onChange={(e) => update({ done: e.target.checked })}
                />
              </span>
            </label>
          )}
        </div>

        <div className="detail-section props">
          {cal?.schema.map((p) => (
            <Part key={p.id} on={ev}>
              <PropEditor
                def={p}
                value={ev.props[p.id] ?? null}
                onChange={(v, over) => setProp(p.id, v, over)}
              />
            </Part>
          ))}
          {places && (
            <div className="prop-row">
              <span className="prop-icon">
                <MapPin size={15} strokeWidth={1.8} />
              </span>
              <span className="prop-name">{t("event.location")}</span>
              <div className="prop-value">
                <DraftInput
                  value={ev.location}
                  limit={MAX_TEXT}
                  label={t("event.location")}
                  placeholder={t("event.empty")}
                  onCommit={(v, over) => update({ location: v }, over)}
                />
              </div>
            </div>
          )}
          <Part on={ev}>
            <EventReminders ev={ev} locked={locked} />
          </Part>
          {describes && (
            <div className="prop-row top">
              <span className="prop-icon">
                <AlignLeft size={15} strokeWidth={1.8} />
              </span>
              <span className="prop-name">{t("event.description")}</span>
              <div className="prop-value">
                <DraftInput
                  multiline
                  value={ev.description}
                  label={t("event.description")}
                  placeholder={t("event.empty")}
                  onCommit={(v, over) => update({ description: v }, over)}
                />
              </div>
            </div>
          )}
        </div>
      </fieldset>

      <div className="detail-section meta">
        {links.length > 0 && (
          <div className="prop-row top">
            <span className="prop-icon">
              <LinkIcon size={15} strokeWidth={1.8} />
            </span>
            <span className="prop-name">{t("event.links")}</span>
            <div className="prop-value detail-links">
              {links.map((u) => (
                <button
                  key={u}
                  type="button"
                  className="link-pill"
                  title={u}
                  onClick={() => openUrl(u)}
                >
                  {hostOf(u)}
                </button>
              ))}
            </div>
          </div>
        )}
        {/* A proposal has no id of its own yet. */}
        {!proposal && (
          <MetaRow
            icon={<Hash size={15} strokeWidth={1.8} />}
            name={t("event.id")}
            value={ev.id.toUpperCase()}
          />
        )}
        <MetaRow
          icon={<Clock size={15} strokeWidth={1.8} />}
          name={t("event.updated")}
          value={ev.updated ? stampText(ev.updated, app.settings.tz, locale, h24) : "—"}
        />
        <MetaRow
          icon={<Clock size={15} strokeWidth={1.8} />}
          name={t("event.created")}
          value={ev.created ? stampText(ev.created, app.settings.tz, locale, h24) : "—"}
        />
      </div>
    </div>
  );
}

/**
 * Under an external event (task 50): «¿Es «X»?» when a record of the user's shares its moment and title (code's
 * suggestion, never linked alone), «Enlazar» over the records near it and «Crear nota» over the user's calendars.
 */
function LinkExternal({ ev }: { ev: CalEvent }) {
  const app = useApp();
  const calMap = useCalendarMap();
  const events = app.expanded();
  const { h24, locale } = app.settings;
  const suggestion = useMemo(() => suggestLink(ev, events), [ev, events]);
  const candidates = useMemo(() => candidatesFor(ev, events), [ev, events]);
  const calendars = app.data.calendars.filter((c) => !c.readOnly);
  const link = async (id: string) => {
    await app.linkEvents(id, ev.id);
    app.select(id, true);
  };
  const label = (e: CalEvent) => {
    const title = e.title || t("event.title");
    return e.when.kind === "timed"
      ? `${title} · ${formatMinute(toLocal(e.when.start, e.when.tz).minute, h24, locale)}`
      : title;
  };
  return (
    <div className="detail-link">
      {suggestion && (
        <div className="detail-link-ask">
          <span>{t("event.isThis", { title: suggestion.title })}</span>
          <button type="button" className="btn primary" onClick={() => void link(suggestion.id)}>
            {t("event.yes")}
          </button>
        </div>
      )}
      {candidates.length > 0 && (
        <ChoicePicker
          choices={candidates.map((e) => ({
            id: e.id,
            label: label(e),
            color: calMap.get(e.calendarId)?.color,
          }))}
          selected={[]}
          onChange={(ids) => {
            if (ids[0]) void link(ids[0]);
          }}
          placeholder={t("event.link")}
          trigger={t("event.link")}
        />
      )}
      {calendars.length > 0 && (
        <ChoicePicker
          choices={calendars.map((c) => ({ id: c.id, label: c.name, color: c.color }))}
          selected={[]}
          onChange={(ids) => {
            if (ids[0]) void app.createLinked(ev.id, ids[0]);
          }}
          placeholder={t("event.createNote")}
          trigger={t("event.createNote")}
        />
      )}
    </div>
  );
}

/**
 * In a linked record (task 50): «Enlace» names the calendar whose event it follows (the event's title and place as the
 * tooltip), or says that calendar no longer has it; «Quitar enlace» leaves two again.
 */
function LinkedRow({ ev }: { ev: CalEvent }) {
  const app = useApp();
  const calId = ev.linked?.calendarId ?? externalCalendarOf(ev.external ?? "");
  const name = app.data.calendars.find((c) => c.id === calId)?.name ?? "";
  const what = ev.linked ? [ev.linked.title, ev.linked.location].filter(Boolean).join(" · ") : "";
  return (
    <div className="prop-row linked-row">
      <span className="prop-icon">
        <LinkIcon size={15} strokeWidth={1.8} />
      </span>
      <span className="prop-name">{t("event.linkRow")}</span>
      <div className="prop-value">
        <span className="linked-what" title={what || undefined}>
          {ev.linked ? name : t("event.linkLost", { name })}
        </span>
        <button type="button" className="mini-btn" onClick={() => app.unlinkEvent(ev.id)}>
          {t("event.unlink")}
        </button>
      </div>
    </div>
  );
}

function RepeatRow({ ev }: { ev: CalEvent }) {
  const locale = useApp((s) => s.settings.locale);
  const [custom, setCustom] = useState(false);
  // A series kept as separate notes carries its rule on every note; otherwise the event is the master.
  const asNotes = useApp((s) => s.supportsSeries(ev.calendarId));
  const rule = asNotes ? (ev.series?.rule ?? null) : (ev.recurrence ?? null);
  const startDay = whenStartDay(ev.when);
  const preset = presetOf(rule, startDay);
  const seriesId = ev.seriesId ?? ev.id;

  const apply = (rule: Recurrence | null) => {
    const app = useApp.getState();
    const day = app.dayInSeries(ev.id);
    app.editEvents([ev.id], { recurrence: rule });
    // The event's id changes shape when it becomes (or stops being) a series: follow it.
    if (!asNotes) app.select(rule ? occurrenceId(seriesId, day) : seriesId, true);
  };
  // «Cada mes, el segundo martes», and «el último martes» too on the last one: by the day it is on.
  const byWeekday = monthlyChoices(startDay)
    .filter((x) => x.nth)
    .map((x) => ({
      id: (x.nth ?? 1) < 0 ? "last" : "nth",
      label: `${t("rec.monthly")}, ${nthText(x, locale)}`,
    }));
  const choices = (
    ["none", "daily", "weekly", "monthly", "yearly", "weekdays", "custom"] as const
  ).flatMap((p) => [
    { id: p, label: p === "custom" ? t("rec.custom") : t(`rec.${p}` as "rec.none") },
    ...(p === "monthly" ? byWeekday : []),
  ]);

  return (
    <>
      <div className="prop-row">
        <span className="prop-icon">
          <Repeat size={15} strokeWidth={1.8} />
        </span>
        <span className="prop-name">{t("rec.title")}</span>
        <div className="prop-value">
          <ChoicePicker
            choices={choices}
            selected={[preset === "custom" ? "custom" : preset]}
            placeholder={t("rec.none")}
            label={t("rec.title")}
            trigger={
              <span className={rule ? "" : "muted"}>
                {recurrenceLabel(rule, locale, thisYear())}
              </span>
            }
            onChange={(ids) => {
              // The one it has, picked again, comes as none picked: it is no wish to end it («No se repite» is).
              const p = (ids[0] ?? preset) as RecPreset;
              if (p === "custom") setCustom(true);
              else if (p !== preset) apply(ruleOf(p, startDay));
            }}
          />
        </div>
      </div>
      {custom && (
        <RecurrenceModal
          initial={rule}
          startDay={startDay}
          onClose={() => setCustom(false)}
          onSave={(r) => {
            setCustom(false);
            apply(r);
          }}
        />
      )}
    </>
  );
}

function MetaRow({ icon, name, value }: { icon: React.ReactNode; name: string; value: string }) {
  return (
    <div className="prop-row">
      <span className="prop-icon">{icon}</span>
      <span className="prop-name">{name}</span>
      <span className="prop-value ro" title={value}>
        {value}
      </span>
    </div>
  );
}

/** The year of today: the one a date does not need to say whole. */
const thisYear = () => civilFromDays(useApp.getState().today()).y;

/** «ejemplo.com» is the address `https://ejemplo.com`; an address is itself; anything else is none (null). */
export function asLink(raw: string): string | null {
  const s = raw.trim();
  if (/^https?:\/\/\S+$/i.test(s)) return s;
  return /^[\p{L}\d-]+(\.[\p{L}\d-]+)*\.\p{L}{2,}(:\d+)?([/?#]\S*)?$/u.test(s)
    ? `https://${s}`
    : null;
}

function WhenEditor({ ev, fmt }: { ev: CalEvent; fmt: (m: number) => string }) {
  const settings = useApp((s) => s.settings);
  const update = (when: When, over?: boolean) =>
    useApp.getState().editEvents([ev.id], { when }, over);
  const w = ev.when;
  const dateLabel = (day: number) => dayText(day, settings.locale, thisYear());

  if (w.kind === "allday") {
    return (
      <>
        <div className="prop-row">
          <span className="prop-icon">
            <CalendarIcon size={15} strokeWidth={1.8} />
          </span>
          <span className="prop-name">{t("event.date")}</span>
        </div>
        <div className="when-row">
          <DateField
            name={t("event.startDay")}
            label={dateLabel(w.startDay)}
            iso={toIso(w.startDay)}
            onChange={(iso) => {
              const d = fromIso(iso);
              if (d !== null)
                update({ kind: "allday", startDay: d, endDay: d + (w.endDay - w.startDay) });
            }}
          />
          <ArrowRight size={14} className="muted" />
          <DateField
            name={t("event.endDay")}
            label={dateLabel(w.endDay)}
            iso={toIso(w.endDay)}
            min={toIso(w.startDay)}
            onChange={(iso) => {
              const d = fromIso(iso);
              if (d !== null)
                update({ kind: "allday", startDay: w.startDay, endDay: Math.max(d, w.startDay) });
            }}
          />
        </div>
        <div className="when-row flags">
          <label className="toggle-row">
            <input
              type="checkbox"
              checked
              onChange={() => {
                // Ticked by mistake: the hours it had come back.
                const had = useApp.getState().hoursOf(ev);
                const back = had && timesBack(had, w);
                if (back) return update(back);
                const tz = ev.zone ?? settings.tz;
                const start = fromLocal(w.startDay, 9 * 60, tz);
                update({
                  kind: "timed",
                  start,
                  end: start + settings.defaultDuration * 60_000,
                  tz,
                });
              }}
            />
            {t("event.allDay")}
          </label>
        </div>
      </>
    );
  }

  const a = toLocal(w.start, w.tz);
  const b = toLocal(w.end, w.tz);
  const dur = eventDurationMinutes(ev);
  const crosses = b.day !== a.day;
  const setStart = (min: number, over: boolean) => {
    const next = startAtMinute(w, min);
    if (next.start !== w.start) update(next, over);
  };
  const setEnd = (min: number, over: boolean) => {
    const end = endAtMinute(w, min);
    if (end !== w.end) update({ kind: "timed", start: w.start, end, tz: w.tz }, over);
  };
  /** With the hour it ends at, the first day it can end on: an earlier one would end it before it starts. */
  const firstEndDay = fromLocal(a.day, b.minute, w.tz) > w.start ? a.day : a.day + 1;
  const setDay = (day: number) => {
    const start = fromLocal(day, a.minute, w.tz);
    update({ kind: "timed", start, end: start + (w.end - w.start), tz: w.tz });
  };
  return (
    <>
      <div className="prop-row">
        <span className="prop-icon">
          <CalendarIcon size={15} strokeWidth={1.8} />
        </span>
        <span className="prop-name">{t("event.date")}</span>
      </div>
      <div className="when-row">
        <TimeInput label={t("event.start")} minute={a.minute} format={fmt} onCommit={setStart} />
        <ArrowRight size={14} className="muted" />
        <TimeInput label={t("event.end")} minute={b.minute} format={fmt} onCommit={setEnd} />
        <span className="duration">{formatDuration(dur)}</span>
      </div>
      <div className="when-row date-line">
        <DateField
          name={t("event.startDay")}
          label={dateLabel(a.day)}
          iso={toIso(a.day)}
          onChange={(iso) => {
            const d = fromIso(iso);
            if (d !== null) setDay(d);
          }}
        />
        <ArrowRight size={14} className="muted" />
        <DateField
          name={t("event.endDay")}
          label={dateLabel(b.day)}
          iso={toIso(b.day)}
          min={toIso(firstEndDay)}
          className={crosses ? "end" : "end same"}
          onChange={(iso) => {
            const d = fromIso(iso);
            if (d === null || d < firstEndDay) return;
            update({ kind: "timed", start: w.start, end: fromLocal(d, b.minute, w.tz), tz: w.tz });
          }}
        />
      </div>
      <div className="when-row flags">
        <label className="toggle-row">
          <input
            type="checkbox"
            checked={false}
            onChange={() =>
              update({
                kind: "allday",
                startDay: a.day,
                endDay: b.day - (b.minute === 0 && crosses ? 1 : 0),
              })
            }
          />
          {t("event.allDay")}
        </label>
        <ZonePicker ev={ev} />
      </div>
      <HereLine ev={ev} />
    </>
  );
}

/** The editor of one free property of an event, by its type. */
export function PropEditor({
  def,
  value,
  onChange,
}: {
  def: PropertyDef;
  value: PropValue;
  onChange: (v: PropValue, over?: boolean) => void;
}) {
  const projects = useApp((s) => s.data.projects);
  const locale = useApp((s) => s.settings.locale);
  let control: React.ReactNode;
  switch (def.type) {
    case "number":
      control = (
        <DraftInput
          type="number"
          label={def.name}
          value={value === null ? "" : String(value)}
          placeholder={t("event.empty")}
          onCommit={(v, over) => onChange(v === "" ? null : Number(v), over)}
        />
      );
      break;
    case "checkbox":
      control = (
        <input
          type="checkbox"
          className="check"
          aria-label={def.name}
          checked={value === true}
          onChange={(e) => onChange(e.target.checked)}
        />
      );
      break;
    case "select":
      control = (
        <ChoicePicker
          label={def.name}
          choices={def.options ?? []}
          selected={typeof value === "string" ? [value] : []}
          onChange={(ids) => onChange(ids[0] ?? null)}
          placeholder={t("event.empty")}
          noneLabel={t("prop.none")}
        />
      );
      break;
    case "multiselect":
      control = (
        <ChoicePicker
          multi
          label={def.name}
          choices={def.options ?? []}
          selected={Array.isArray(value) ? value : []}
          onChange={(ids) => onChange(ids)}
          placeholder={t("event.empty")}
        />
      );
      break;
    case "project":
      control = (
        <ChoicePicker
          label={def.name}
          choices={projects.map((p) => ({ id: p.id, label: p.name }))}
          selected={typeof value === "string" ? [value] : []}
          onChange={(ids) => onChange(ids[0] ?? null)}
          placeholder={t("event.empty")}
          noneLabel={t("prop.none")}
        />
      );
      break;
    case "date": {
      const iso = typeof value === "string" ? value : "";
      const day = iso ? fromIso(iso) : null;
      control = (
        <DateField
          name={def.name}
          label={day === null ? t("event.empty") : dayText(day, locale, thisYear(), { bare: true })}
          iso={iso}
          onChange={(v) => onChange(v)}
          className={day === null ? "empty" : ""}
        />
      );
      break;
    }
    case "url":
      control = (
        <DraftInput
          type="url"
          label={def.name}
          value={typeof value === "string" ? value : ""}
          placeholder={t("event.empty")}
          onCommit={(v, over) => {
            const link = asLink(v);
            // Kept as it was typed, and said: it will open nothing.
            if (v && !link)
              useApp.getState().showToast("event.notLink", false, { text: v.trim().slice(0, 40) });
            onChange(link ?? (v || null), over);
          }}
        />
      );
      break;
    default:
      // A text property takes what the server's text fields take (an address has no such limit there, task 209).
      control = (
        <DraftInput
          label={def.name}
          // A number, where Boni keeps one under a property that is a text here.
          value={typeof value === "string" || typeof value === "number" ? String(value) : ""}
          limit={MAX_TEXT}
          placeholder={t("event.empty")}
          onCommit={(v, over) => onChange(v || null, over)}
        />
      );
  }
  return (
    <div className="prop-row">
      <span className="prop-icon">
        <PropertyIcon type={def.type} />
      </span>
      <span className="prop-name">{def.name}</span>
      <div className="prop-value">{control}</div>
    </div>
  );
}
