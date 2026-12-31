/**
 * The week on a phone: its seven days one under another, each with its events in the order of the day. Seven columns side
 * by side leave no room for a word there. It scrolls as any page does; a finger sideways goes to another week.
 */
import {
  type CalEvent,
  type CivilDay,
  civilFromDays,
  type DaySegment,
  isoWeek,
  isProposalId,
  type Locale,
  startOfWeek,
  weekday,
  weekdayNames,
} from "@boni/calendar";
import { Check, CornerDownRight, Repeat } from "lucide-react";
import {
  type CSSProperties,
  type FocusEvent,
  type PointerEvent as RPE,
  useLayoutEffect,
  useRef,
} from "react";
import { monthWord } from "../dateText.ts";
import { doneClass } from "../doneLook.ts";
import type { DayIndex } from "../engine/dayIndex.ts";
import { dayName, eventName, eventSpan, eventThere } from "../eventName.ts";
import { useCalendarMap, useDayIndex, useToday } from "../hooks.ts";
import { appRect } from "../host.ts";
import { t } from "../i18n.ts";
import { useApp, useVisible } from "../store.ts";
import { useEventKeys } from "./useEventKeys.ts";
import { startOf } from "./useFollowEvent.ts";
import { useTouchGestures } from "./useTouch.ts";

/** What the floating button covers at the bottom (px), as in the month. */
const FAB_ROOM = 84;
/** The most of the app that the detail's sheet covers (styles.css, `.app.compact .popover`). */
const SHEET = 0.6;
const sheetRoom = () => (appRect().bottom - appRect().top) * SHEET;
/** A finger that went this far sideways (px), or this fast (px/ms), changes the week. */
const SWIPE_PX = 70;
const SWIPE_SPEED = 0.4;
/** The mouse may wander this much (px) between pressing and letting go, and still be a click; more is no menu either. */
const CLICK_PX = 5;

interface Item {
  ev: CalEvent;
  /** Its hours in this day; none when it lasts the whole day. */
  seg?: DaySegment;
}

/** A day's events: the ones of the whole day first, then by hour. */
function itemsOf(index: DayIndex, day: CivilDay): Item[] {
  const whole = index.allDay
    .flatMap((ev) =>
      ev.when.kind === "allday" && ev.when.startDay <= day && day <= ev.when.endDay
        ? [{ ev, from: ev.when.startDay }]
        : [],
    )
    .sort((a, b) => a.from - b.from || a.ev.id.localeCompare(b.ev.id))
    .map(({ ev }) => ({ ev }));
  const timed = [...(index.timed.get(day) ?? [])]
    .sort((a, b) => a.start - b.start || a.eventId.localeCompare(b.eventId))
    .flatMap((seg) => {
      const ev = index.byId.get(seg.eventId);
      return ev ? [{ ev, seg }] : [];
    });
  return [...whole, ...timed];
}

/** How far to scroll, as little as it takes, to see an element whole over what covers the app's bottom (px). */
function wayTo(root: HTMLElement, el: Element, covered: number): number {
  const box = root.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  const bottom = Math.min(box.bottom, appRect().bottom - covered) - 8;
  const top = box.top + 8;
  if (r.top < top) return r.top - top;
  return r.bottom > bottom ? Math.min(r.bottom - bottom, r.top - top) : 0;
}

/** Brings an event into sight; one of several days, by its nearest row: the one just tapped stays where it is. */
function reveal(root: HTMLElement, id: string, covered: number) {
  const ways = [...root.querySelectorAll(`[data-id="${CSS.escape(id)}"]`)]
    .map((el) => wayTo(root, el, covered))
    .sort((a, b) => Math.abs(a) - Math.abs(b));
  root.scrollTop += ways[0] ?? 0;
}

export function WeekList() {
  const nav = useApp((s) => s.nav);
  const { firstDay, h24, locale, weekNumbers } = useApp((s) => s.settings);
  const selectedIds = useApp((s) => s.selectedIds);
  const popoverId = useApp((s) => s.popoverId);
  const newId = useApp((s) => s.newEventId);
  // Without the server's calendar yet, nobody knows that a day has nothing.
  const known = useApp((s) => s.source !== "server" || s.collections.length > 0);
  const index = useDayIndex();
  const calMap = useCalendarMap();
  const today = useToday();
  const week = startOfWeek(nav.day, firstDay);
  const rootRef = useRef<HTMLElement>(null);
  const daysRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    useApp.getState().setWindow(week - 2, week + 9);
    useVisible.setState({ start: week, weekStart: week, heading: week });
  }, [week]);

  /**
   * Room under the last day for it to be seen over the sheet. It goes once it is out of sight, not with the sheet: nothing
   * slides under a finger.
   */
  const makeRoom = () => {
    const root = rootRef.current;
    if (!root) return;
    if (popoverId) root.style.paddingBottom = `${sheetRoom()}px`;
    else if (root.style.paddingBottom) {
      const extra = Number.parseFloat(root.style.paddingBottom) - FAB_ROOM;
      if (root.scrollHeight - root.clientHeight - root.scrollTop >= extra)
        root.style.paddingBottom = "";
    }
  };

  /** The list was moved by hand since it was told where to go. */
  const moved = useRef(false);
  // Where one goes: an event, or a day asked for; else today in its week, and any other from its first day.
  const place = () => {
    const root = rootRef.current;
    if (!root) return;
    if (!popoverId) root.style.paddingBottom = "";
    const to = nav.asked ? nav.day : today;
    const day = root.querySelector<HTMLElement>(`[data-day="${to}"]`);
    root.scrollTop = day?.offsetTop ?? 0;
    if (nav.event) reveal(root, nav.event, FAB_ROOM);
    if (popoverId) reveal(root, popoverId, sheetRoom());
  };
  useLayoutEffect(() => {
    moved.current = false;
    makeRoom();
    place();
  }, [nav.seq]);
  // The events come after the first paint (the device's copy, the server, a series' repetitions): its place is kept.
  useLayoutEffect(() => {
    if (!moved.current && !popoverId) place();
  }, [index]);

  // The event whose detail opens stays in sight over the sheet, also when its day or its hour changes there and when the
  // phone's keyboard takes half the app.
  const open = popoverId ? (index.byId.get(popoverId) ?? null) : null;
  const at = startOf(open);
  const follow = () => {
    makeRoom();
    if (open && rootRef.current) reveal(rootRef.current, open.id, sheetRoom());
  };
  useLayoutEffect(follow, [open?.id, at?.day, at?.minute]);
  const following = useRef(follow);
  following.current = follow;
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const ro = new ResizeObserver(() => following.current());
    ro.observe(root);
    return () => ro.disconnect();
  }, []);

  const press = useRef<{ id?: string; check?: string; x: number; y: number } | null>(null);
  /** How far a finger has the list to a side. */
  const side = useRef(0);
  const shift = (px: number) => {
    side.current = px;
    if (daysRef.current) daysRef.current.style.transform = px ? `translateX(${px}px)` : "";
  };
  const pointer = useTouchGestures(
    {
      onPointerDown: (e: RPE<HTMLDivElement>) => {
        const target = e.target as HTMLElement;
        if (e.button !== 0 || target.closest(".wl-date")) return; // a plain button: its own click runs
        press.current = {
          id: target.closest<HTMLElement>("[data-id]")?.dataset.id,
          check: target.closest<HTMLElement>("[data-check]")?.dataset.check,
          x: e.clientX,
          y: e.clientY,
        };
      },
      // Of a tap nothing comes here: only the mouse's moves and those of a finger that rested.
      onPointerMove: (e) => {
        const p = press.current;
        if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > CLICK_PX) press.current = null;
      },
      onPointerUp: (e) => {
        const p = press.current;
        press.current = null;
        if (!p) return;
        const app = useApp.getState();
        // A task's box marks it done or not, as in every view (task 44).
        const task = p.check ? app.getEvent(p.check) : null;
        if (task) return app.editEvents([task.id], { done: !task.done });
        const mods = { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey };
        if (p.id) app.clickSelect(p.id, mods);
        else if (!(mods.ctrl || mods.shift || app.picking)) app.clearSelection();
      },
      onPointerCancel: () => {
        press.current = null;
      },
    },
    {
      // Up and down is the browser's own scroll (`touch-action`).
      pan: (dx) => shift(side.current + dx),
      cancel: () => shift(0),
      fling: (vx) => {
        const dx = side.current;
        shift(0);
        const fast = Math.abs(vx) > SWIPE_SPEED && Math.sign(vx) === Math.sign(dx);
        if (dx && (Math.abs(dx) > SWIPE_PX || fast)) useApp.getState().step(dx < 0 ? 1 : -1);
      },
    },
  );

  const keys = useEventKeys({ rootRef, index, range: () => [week, week + 6] });

  return (
    <section
      ref={rootRef}
      className="week-list"
      aria-label={t("view.week")}
      {...pointer}
      {...keys}
      onPointerDownCapture={() => {
        moved.current = true;
      }}
      onWheel={() => {
        moved.current = true;
      }}
      onScroll={makeRoom}
      onFocus={(e: FocusEvent<HTMLElement>) => {
        keys.onFocus(e);
        const root = rootRef.current;
        if (!root || !e.target.matches(":focus-visible")) return;
        moved.current = true;
        root.scrollTop += wayTo(root, e.target, FAB_ROOM);
      }}
      onDoubleClick={(e) => {
        const id = (e.target as HTMLElement).closest<HTMLElement>("[data-id]")?.dataset.id;
        if (id) useApp.getState().peekEvent(id);
      }}
    >
      {weekNumbers && <div className="wl-week">{t("grid.week", { n: isoWeek(week + 3) })}</div>}
      <div ref={daysRef}>
        {Array.from({ length: 7 }, (_, i) => week + i).map((day) => {
          const items = itemsOf(index, day);
          return (
            <section
              key={day}
              data-day={day}
              className={`wl-day ${day === today ? "today" : ""}`}
              aria-label={dayName(day, locale)}
            >
              <DayDate day={day} locale={locale} />
              <div className="wl-events">
                {items.map(({ ev, seg }) => (
                  <Row
                    key={ev.id}
                    ev={ev}
                    seg={seg}
                    day={day}
                    color={calMap.get(ev.calendarId)?.color ?? "#888"}
                    done={doneClass(ev, calMap)}
                    color2={ev.linked ? calMap.get(ev.linked.calendarId)?.color : undefined}
                    selected={selectedIds.includes(ev.id)}
                    draft={ev.id === newId && !ev.title}
                    h24={h24}
                    locale={locale}
                  />
                ))}
                {items.length === 0 && known && <p className="wl-none">{t("week.none")}</p>}
              </div>
            </section>
          );
        })}
      </div>
    </section>
  );
}

/** The day at the left of its events, in sight while they pass; a tap opens it alone, with its hours. */
function DayDate({ day, locale }: { day: CivilDay; locale: Locale }) {
  const { m, d } = civilFromDays(day);
  return (
    <button
      type="button"
      className="wl-date"
      aria-label={dayName(day, locale)}
      onClick={() => {
        const s = useApp.getState();
        s.setView("day");
        s.goTo(day, false);
      }}
    >
      <span className="wl-name">{weekdayNames(locale, "short")[weekday(day)]}</span>
      <span className="wl-num">{d}</span>
      {d === 1 && <span className="wl-name">{monthWord(m, locale)}</span>}
    </button>
  );
}

function Row(p: {
  ev: CalEvent;
  seg?: DaySegment;
  day: CivilDay;
  color: string;
  /** The colour of the external calendar a linked record follows (task 50). */
  color2?: string;
  /** `doneClass`. */
  done: string;
  selected: boolean;
  /** Just made and with no title yet: only its place and its hours show. */
  draft: boolean;
  h24: boolean;
  locale: Locale;
}) {
  const { ev, seg } = p;
  const goesOn = seg?.continuesBefore ?? (ev.when.kind === "allday" && ev.when.startDay < p.day);
  const is = [
    p.selected && "selected",
    p.draft && "draft",
    p.done,
    isProposalId(ev.id) && "proposal",
    ev.linked && "linked",
  ];
  return (
    <button
      type="button"
      data-id={ev.id}
      tabIndex={-1}
      aria-label={eventName(ev, p.locale, p.h24)}
      className={["wl-ev", ...is].filter(Boolean).join(" ")}
      style={{ "--c": p.color, "--c2": p.color2 } as CSSProperties}
    >
      {ev.isTask && (
        <span className="ev-check" data-check={ev.id}>
          {ev.done && <Check size={14} strokeWidth={3} />}
        </span>
      )}
      <span className="wl-text">
        <span className="wl-title">{ev.title || (p.draft ? "" : t("event.untitled"))}</span>
        <span className="wl-when">
          {goesOn && <CornerDownRight size={13} className="goes-on" />}
          {[eventSpan(ev, p.h24, p.locale), eventThere(ev, p.h24, p.locale)]
            .filter(Boolean)
            .join(" · ")}
          {ev.location && ` · ${ev.location}`}
        </span>
      </span>
      {ev.recurrence && <Repeat size={13} className="rep" />}
    </button>
  );
}
