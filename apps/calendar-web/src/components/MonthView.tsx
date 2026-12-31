/** The month view: weeks as rows on an epoch so scrolling never moves them, all-day bars and timed chips per day. */
import {
  type CalEvent,
  type CalendarDef,
  type CivilDay,
  civilFromDays,
  type DaySegment,
  formatMinute,
  isoWeek,
  isProposalId,
  type Locale,
  layoutSpans,
  startOfWeek,
  weekdayNames,
} from "@boni/calendar";
import { Check, CornerDownRight, Repeat } from "lucide-react";
import {
  type CSSProperties,
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { monthWord } from "../dateText.ts";
import { doneClass } from "../doneLook.ts";
import { type DayIndex, isDoneDay } from "../engine/dayIndex.ts";
import { clamp, looksLikeNotch, wheelPixels } from "../engine/viewport.ts";
import { dayName, eventName } from "../eventName.ts";
import { useCalendarMap, useDayIndex, useToday } from "../hooks.ts";
import { elementsAt } from "../host.ts";
import { t } from "../i18n.ts";
import {
  alignForView,
  monthMiddle,
  monthRowsIn,
  MONTH_ROWS as ROWS,
  useApp,
  useVisible,
} from "../store.ts";
import { useEventKeys } from "./useEventKeys.ts";
import { NEW_ID } from "./useGridPointer.ts";
import { dayAt, useMonthPointer } from "./useMonthPointer.ts";
import { useTouchGestures } from "./useTouch.ts";

const LANE = 19;
const HEAD = 26;
/** On a phone «+N más» is for a finger, and the last weeks stay over the floating button. */
const MORE_PHONE = 28;
const FAB_ROOM = 84;
const BUFFER = 3;
/** Rows are positioned relative to an epoch that only moves every this many weeks, so scrolling never shifts existing rows. */
const EPOCH_WEEKS = 26;

/** When a chip starts; where it only goes on from the day before, until when. */
function chipTime(s: DaySegment, h24: boolean, locale: Locale): string {
  if (!s.continuesBefore) return formatMinute(s.start, h24, locale);
  return s.continuesAfter ? "" : `–${formatMinute(s.end, h24, locale)}`;
}

export function MonthView() {
  const compact = useApp((s) => s.compact);
  const settings = useApp((s) => s.settings);
  const nav = useApp((s) => s.nav);
  const index = useDayIndex();
  const calMap = useCalendarMap();
  const first = settings.firstDay;
  const today = useToday();
  const selectedIds = useApp((s) => s.selectedIds);
  // The event being dragged out is a draft too, from the first moment (only its range shows).
  const newId = useApp((s) => (s.drag?.kind === "create" ? NEW_ID : s.newEventId));

  const pointer = useMonthPointer();
  const bodyRef = useRef<HTMLDivElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const [rowH, setRowH] = useState(120);
  const w0 = startOfWeek(0, first);
  const monthRows = useApp((s) => s.monthRows);
  const align = (day: CivilDay) => alignForView(day, useApp.getState());

  // Position in days (float, civil day of the top row's first day).
  const pos = useRef({
    x: align(nav.day),
    target: align(nav.day),
    raf: 0,
    last: 0,
    snap: null as ReturnType<typeof setTimeout> | null,
  });
  const rowHRef = useRef(rowH);
  rowHRef.current = rowH;
  const [block, setBlock] = useState(() => Math.floor((pos.current.x - w0) / 7));
  const blockRef = useRef(block);
  const epoch = Math.floor(block / EPOCH_WEEKS) * EPOCH_WEEKS;
  const epochRef = useRef(epoch);
  const lastVis = useRef(Number.NaN);
  const navSeq = useRef(-1);

  const apply = () => {
    const strip = stripRef.current;
    const x = pos.current.x;
    const wk = (x - w0) / 7;
    if (strip) {
      const dpr = window.devicePixelRatio || 1;
      const y = Math.round(-(wk - epochRef.current) * rowHRef.current * dpr) / dpr; // whole pixels keep text sharp
      strip.style.transform = `translate3d(0, ${y}px, 0)`;
    }
    const nb = Math.floor(wk);
    if (nb !== blockRef.current) {
      blockRef.current = nb;
      setBlock(nb);
    }
    const { monthRows } = useApp.getState();
    const centerDay = monthMiddle(w0 + 7 * Math.round(wk), monthRows);
    const centerRowStart = centerDay - 3;
    if (centerDay !== lastVis.current) {
      lastVis.current = centerDay;
      useVisible.setState({ start: centerDay, weekStart: centerRowStart });
    }
    // Where it is going, once the last navigation asked for is the one under way.
    if (navSeq.current !== useApp.getState().nav.seq) return;
    const heading = monthMiddle(w0 + 7 * Math.round((pos.current.target - w0) / 7), monthRows);
    if (heading !== useVisible.getState().heading) useVisible.setState({ heading });
  };

  const tick = () => {
    const p = pos.current;
    const now = performance.now();
    const dt = clamp(now - p.last, 1, 64);
    p.last = now;
    p.x += (p.target - p.x) * (1 - Math.exp(-dt / 80));
    if (Math.abs(p.target - p.x) < 0.002) p.x = p.target;
    apply();
    p.raf = p.x !== p.target ? requestAnimationFrame(tick) : 0;
  };
  const kick = () => {
    const p = pos.current;
    if (!p.raf) {
      p.last = performance.now();
      p.raf = requestAnimationFrame(tick);
    }
  };

  useLayoutEffect(() => {
    epochRef.current = epoch;
    const from = w0 + 7 * (block - BUFFER) - 7;
    useApp.getState().setWindow(from, from + 7 * (ROWS + 2 * BUFFER + 3));
    apply();
  });

  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    const measure = () => {
      const dpr = window.devicePixelRatio || 1;
      // Whole device pixels for rows and columns: fractional boxes soften the text inside them.
      const s = useApp.getState();
      const room = body.clientHeight - (s.compact ? FAB_ROOM : 0);
      const weeks = s.compact ? ROWS : monthRowsIn(room);
      setRowH(Math.floor((room * dpr) / weeks) / dpr);
      s.setMonthRows(weeks);
      (body.parentElement ?? body).style.setProperty(
        "--mcol",
        `${Math.floor((body.clientWidth * dpr) / 7) / dpr}px`,
      );
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(body);
    return () => ro.disconnect();
    // biome-ignore lint/correctness/useExhaustiveDependencies: a phone's rows are measured otherwise
  }, [compact]);

  // Navigation requests.
  const firstRun = useRef(true);
  useEffect(() => {
    const target = align(nav.day);
    navSeq.current = nav.seq;
    if (firstRun.current) {
      firstRun.current = false;
      pos.current.x = pos.current.target = target;
      apply();
      return;
    }
    pos.current.target = target;
    if (!nav.animate) {
      // At once, not in the next frame: what is placed beside an event finds it where it stays.
      pos.current.x = target;
      apply();
    }
    kick();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nav.seq]);

  useEffect(() => {
    const el = bodyRef.current?.parentElement;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.ctrlKey || e.shiftKey) return;
      const dy = wheelPixels(e.deltaY, e.deltaMode, rowHRef.current * useApp.getState().monthRows);
      const weeks = looksLikeNotch(dy) ? dy / 100 : dy / rowHRef.current;
      pos.current.target += weeks * 7;
      if (pos.current.snap) clearTimeout(pos.current.snap);
      pos.current.snap = setTimeout(() => {
        pos.current.target = w0 + Math.round((pos.current.target - w0) / 7) * 7;
        kick();
      }, 140);
      kick();
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [w0]);

  useEffect(() => {
    const p = pos.current;
    return () => {
      if (p.raf) cancelAnimationFrame(p.raf);
      if (p.snap) clearTimeout(p.snap);
    };
  }, []);

  // Fingers: the weeks follow a vertical swipe and glide on to a whole week; a long press hands over
  // to the mouse gestures (move, resize, create).
  const touch = useTouchGestures(pointer, {
    pan: (_dx, dy) => {
      const p = pos.current;
      if (p.snap) clearTimeout(p.snap);
      p.x -= (dy / rowHRef.current) * 7;
      p.target = p.x;
      apply();
    },
    fling: (_vx, vy) => {
      const p = pos.current;
      const ahead = p.x - ((vy * 320) / rowHRef.current) * 7;
      p.target = w0 + Math.round((ahead - w0) / 7) * 7;
      kick();
    },
  });

  const keys = useEventKeys({
    rootRef: bodyRef,
    index,
    range: () => {
      const from = w0 + Math.round((pos.current.target - w0) / 7) * 7;
      return [from, from + 7 * monthRows - 1];
    },
  });

  const rows = useMemo(
    () => Array.from({ length: ROWS + 2 * BUFFER + 1 }, (_, i) => block - BUFFER + i),
    [block],
  );
  const dow = weekdayNames(settings.locale, "short");

  return (
    <div className="month">
      <div className="month-dow">
        {Array.from({ length: 7 }, (_, i) => (
          <span key={i}>{dow[(first + i) % 7]}</span>
        ))}
      </div>
      <div
        className="month-body"
        ref={bodyRef}
        style={{ "--rowh": `${rowH}px` } as CSSProperties}
        {...pointer}
        {...touch}
        {...keys}
        onDoubleClick={(e) => {
          // The press on an item captured the pointer, so the target is this body: locate by coordinates.
          const item = (
            elementsAt(e.clientX, e.clientY)[0] as HTMLElement | undefined
          )?.closest<HTMLElement>(".mchip[data-id], .bar[data-id]");
          if (item?.dataset.id) return void useApp.getState().peekEvent(item.dataset.id);
          const day = dayAt(e.clientX, e.clientY);
          if (day === null || (e.target as HTMLElement).closest(".mnum, .more")) return;
          const s = useApp.getState();
          s.select(s.addEvent({ when: { kind: "allday", startDay: day, endDay: day } }), true);
        }}
      >
        <div className="month-strip" ref={stripRef}>
          {rows.map((r) => (
            <WeekRow
              key={r}
              weekStart={w0 + 7 * r}
              top={r - epoch}
              shown={r >= block && r < block + monthRows}
              rowH={rowH}
              today={today}
              index={index}
              calMap={calMap}
              selectedIds={selectedIds}
              newId={newId}
              h24={settings.h24}
              locale={settings.locale}
              compact={compact}
              weekNumber={settings.weekNumbers}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

const WeekRow = memo(function WeekRow(p: {
  weekStart: CivilDay;
  /** Row position inside the strip, relative to the current epoch (stable while scrolling). */
  top: number;
  /** On screen: only then does Tab stop at its days. */
  shown: boolean;
  rowH: number;
  today: CivilDay;
  index: DayIndex;
  calMap: Map<string, CalendarDef>;
  selectedIds: string[];
  /** The event just created: without a title it shows only as a highlighted range. */
  newId: string | null;
  h24: boolean;
  locale: Locale;
  compact: boolean;
  /** Its number is shown. */
  weekNumber: boolean;
}) {
  const { weekStart, index } = p;
  const bars = useMemo(() => {
    const items = index.allDay.flatMap((e) =>
      e.when.kind === "allday" && !isDoneDay(e)
        ? [{ id: e.id, startDay: e.when.startDay, endDay: e.when.endDay }]
        : [],
    );
    return layoutSpans(items, weekStart, weekStart + 6);
  }, [index.allDay, weekStart]);
  // What is done takes no line from what is to come: the day's bars and hours go first (task 375).
  const done = useMemo(() => {
    const byDay = new Map<CivilDay, CalEvent[]>();
    for (const e of index.allDay)
      if (e.when.kind === "allday" && isDoneDay(e)) {
        const list = byDay.get(e.when.startDay);
        if (list) list.push(e);
        else byDay.set(e.when.startDay, [e]);
      }
    return byDay;
  }, [index.allDay]);
  const more = p.compact ? MORE_PHONE : LANE;
  const capacity = Math.max(1, Math.floor((p.rowH - HEAD - 4 - (more - LANE)) / LANE));
  const used = bars.reduce((m, b) => Math.max(m, b.lane + 1), 0);
  // The bars never leave their week: over what fits (or with no line left for a day's hours), the last line is «+N más».
  const days = Array.from({ length: 7 }, (_, i) => weekStart + i);
  const fits =
    used < capacity || (used === capacity && !days.some((d) => index.timed.get(d) || done.get(d)));
  const lanes = fits ? used : capacity - 1;
  const chipCap = Math.max(0, capacity - lanes);
  /** The done ones shown, with their lines: under their day's hours or, with no room there, in a line its bars leave free. */
  const doneBars: { ev: CalEvent; day: CivilDay; line: number }[] = [];
  const cells = days.map((day) => {
    const segs = [...(index.timed.get(day) ?? [])].sort(
      (a, b) => a.start - b.start || a.eventId.localeCompare(b.eventId),
    );
    const here = bars.filter((b) => b.startDay <= day && day <= b.endDay);
    const under = here.filter((b) => b.lane >= lanes);
    const over = done.get(day) ?? [];
    const free = Array.from({ length: lanes }, (_, i) => i).filter(
      (i) => !here.some((b) => b.lane === i),
    );
    const total = segs.length + under.length + over.length;
    const up = over.slice(0, Math.min(free.length, Math.max(0, total - chipCap)));
    const left = total - up.length;
    const room = left > chipCap ? Math.max(0, chipCap - 1) : left;
    const shown = segs.slice(0, room);
    const down = over.slice(up.length, up.length + room - shown.length);
    up.forEach((ev, i) => {
      doneBars.push({ ev, day, line: free[i] ?? 0 });
    });
    down.forEach((ev, i) => {
      doneBars.push({ ev, day, line: lanes + shown.length + i });
    });
    return { day, shown, below: down.length, hidden: left - shown.length - down.length };
  });

  return (
    <div className="week-row" style={{ top: `${p.top * p.rowH}px`, height: `${p.rowH}px` }}>
      {p.weekNumber && (
        // On a phone a day is as wide as its own number and this one: the word stays for who cannot see it.
        <span className="month-week" title={t("grid.week", { n: isoWeek(weekStart + 3) })}>
          {p.compact ? isoWeek(weekStart + 3) : t("grid.week", { n: isoWeek(weekStart + 3) })}
        </span>
      )}
      {cells.map(({ day, shown, below, hidden }) => {
        const { y, m, d } = civilFromDays(day);
        const odd = (y * 12 + m) % 2 === 1;
        return (
          <div
            key={day}
            className={`mcell ${odd ? "odd" : ""} ${day === p.today ? "today" : ""}`}
            style={{ paddingTop: HEAD + lanes * LANE }}
            data-day={day}
          >
            <button
              type="button"
              className="mnum"
              tabIndex={p.shown ? 0 : -1}
              aria-label={dayName(day, p.locale)}
              onClick={() => {
                const s = useApp.getState();
                s.setView("day");
                s.goTo(day, false);
              }}
            >
              {d === 1 ? `${d} ${monthWord(m, p.locale)}` : d}
            </button>
            {shown.map((seg) => {
              const ev = index.byId.get(seg.eventId);
              if (!ev) return null;
              return (
                <button
                  type="button"
                  key={`${seg.eventId}:${day}`}
                  data-id={ev.id}
                  title={ev.title || undefined}
                  tabIndex={-1}
                  aria-label={eventName(ev, p.locale, p.h24)}
                  className={`mchip ${p.selectedIds.includes(ev.id) ? "selected" : ""} ${ev.id === p.newId && !ev.title ? "draft" : ""} ${ev.isTask ? "task" : ""} ${doneClass(ev, p.calMap)} ${isProposalId(ev.id) ? "proposal" : ""} ${ev.linked ? "linked" : ""}`}
                  style={
                    {
                      "--c": p.calMap.get(ev.calendarId)?.color ?? "#888",
                      "--c2": ev.linked ? p.calMap.get(ev.linked.calendarId)?.color : undefined,
                    } as CSSProperties
                  }
                >
                  {ev.isTask && (
                    <span className="ev-check" data-check={ev.id}>
                      {ev.done && <Check size={8} strokeWidth={3.5} />}
                    </span>
                  )}
                  {seg.continuesBefore && <CornerDownRight size={10} className="goes-on" />}
                  <span className="mchip-time">{chipTime(seg, p.h24, p.locale)}</span>
                  <span className="mchip-title">{ev.title || t("event.untitled")}</span>
                  {ev.recurrence && <Repeat size={10} className="rep" />}
                </button>
              );
            })}
            {hidden > 0 && (
              <button
                type="button"
                className="more"
                style={below > 0 ? { marginTop: `${below * LANE}px` } : undefined}
                aria-label={t("month.more", { n: hidden })}
                tabIndex={p.shown ? 0 : -1}
                onClick={() => {
                  const s = useApp.getState();
                  s.setView("day");
                  s.goTo(day, false);
                }}
              >
                {p.compact ? `+${hidden}` : t("month.more", { n: hidden })}
              </button>
            )}
          </div>
        );
      })}
      {/* One list, so that ticking a task moves its button and keeps the focus. */}
      {[
        ...bars.flatMap((b) => {
          const ev = index.byId.get(b.id);
          return ev && b.lane < lanes ? [{ ...b, ev, line: b.lane }] : [];
        }),
        ...doneBars.map(({ ev, day, line }) => ({
          ev,
          line,
          startDay: day,
          endDay: day,
          clippedStart: false,
          clippedEnd: false,
        })),
      ].map((b) => (
        <Bar
          key={b.ev.id}
          ev={b.ev}
          clippedStart={b.clippedStart}
          clippedEnd={b.clippedEnd}
          style={{
            left: `calc(${((b.startDay - weekStart) / 7) * 100}% + 2px)`,
            width: `calc(${((b.endDay - b.startDay + 1) / 7) * 100}% - 4px)`,
            top: `${HEAD + b.line * LANE}px`,
            height: `${LANE - 2}px`,
          }}
          calMap={p.calMap}
          selectedIds={p.selectedIds}
          newId={p.newId}
          h24={p.h24}
          locale={p.locale}
        />
      ))}
    </div>
  );
});

/** An event of whole days, over its days of the week. */
function Bar(p: {
  ev: CalEvent;
  clippedStart: boolean;
  clippedEnd: boolean;
  style: CSSProperties;
  calMap: Map<string, CalendarDef>;
  selectedIds: string[];
  newId: string | null;
  h24: boolean;
  locale: Locale;
}) {
  const { ev } = p;
  return (
    <button
      type="button"
      data-id={ev.id}
      title={ev.title || undefined}
      tabIndex={-1}
      aria-label={eventName(ev, p.locale, p.h24)}
      className={`bar ${p.selectedIds.includes(ev.id) ? "selected" : ""} ${ev.id === p.newId && !ev.title ? "draft" : ""} ${p.clippedStart ? "cut-start" : ""} ${p.clippedEnd ? "cut-end" : ""} ${isProposalId(ev.id) ? "proposal" : ""} ${ev.linked ? "linked" : ""} ${ev.isTask ? "task" : ""} ${doneClass(ev, p.calMap)}`}
      style={
        {
          "--c": p.calMap.get(ev.calendarId)?.color ?? "#888",
          "--c2": ev.linked ? p.calMap.get(ev.linked.calendarId)?.color : undefined,
          ...p.style,
        } as CSSProperties
      }
    >
      {!p.clippedStart && (
        <span className="bar-handle start" data-bar-edge="start" data-bar-id={ev.id} />
      )}
      {ev.isTask && (
        <span className="ev-check" data-check={ev.id}>
          {ev.done && <Check size={9} strokeWidth={3.5} />}
        </span>
      )}
      <span className="bar-title">{ev.title || t("event.untitled")}</span>
      {ev.recurrence && <Repeat size={10} className="rep" />}
      {!p.clippedEnd && <span className="bar-handle end" data-bar-edge="end" data-bar-id={ev.id} />}
    </button>
  );
}
