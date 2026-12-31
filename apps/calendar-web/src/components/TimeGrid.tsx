/**
 * The day, week and N-day grid: the strip of day columns moved by the `Viewport`, its all-day row, events laid out
 * side by side, and zoom at 60 fps.
 */
import {
  type CalEvent,
  type CalendarDef,
  type CivilDay,
  type Crowd,
  civilFromDays,
  type DaySegment,
  fitSpans,
  formatMinute,
  fromLocal,
  gmtLabel,
  isoWeek,
  isProposalId,
  joinWindow,
  type Locale,
  layoutColumns,
  layoutSpans,
  startOfWeek,
  toLocal,
  tzOffsetMs,
  videoLink,
  weekdayNames,
} from "@boni/calendar";
import { Check, CornerDownRight, Plus, Repeat, Video } from "lucide-react";
import {
  type CSSProperties,
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { doneClass } from "../doneLook.ts";
import { type DayIndex, isDoneDay } from "../engine/dayIndex.ts";
import { eventHours, eventName, eventThere } from "../eventName.ts";
import { useCalendarMap, useDayIndex, useNow } from "../hooks.ts";
import { t } from "../i18n.ts";
import { alignForView, useApp, useVisible, visibleDays } from "../store.ts";
import { useViewport } from "../ViewportContext.tsx";
import { barsByDay, useWhere, type WhereBar } from "../where.ts";
import { useEventKeys } from "./useEventKeys.ts";
import { startOf } from "./useFollowEvent.ts";
import { NEW_ID, useGridPointer } from "./useGridPointer.ts";
import { useTouchGestures } from "./useTouch.ts";
import { WhereLane } from "./WhereDetail.tsx";

const BLOCK = 1;
/** While zooming, scale the committed layout on the compositor up to this stretch, then re-layout. */
const ZOOM_STRETCH_LIMIT = 0.5;
const GUTTER = 70;
/** On a phone, where the days need the room. */
const GUTTER_COMPACT = 64;
/** Where he was, at the left of each day: its bars alone, or with their names where a single day is shown. */
const WHERE = 11;
const WHERE_NAMED = 132;
const WHERE_NAMED_COMPACT = 84;
/** The narrowest a day can be with its titles still readable: fewer days are shown before that. */
const MIN_DAY_W = 70;
/** The narrowest an event can be and still say something: with more at once than fit so, the last ones go in a «+N». */
const MIN_EVENT_W = 26;
/** The lines of the whole-day row at most. */
const ALL_DAY = 5;
/** How near the current time's label an hour's is left out: the height of a label (px). */
const LABEL_H = 15;

const snapPx = (v: number): number => {
  const dpr = window.devicePixelRatio || 1;
  return Math.round(v * dpr) / dpr;
};

export function TimeGrid() {
  const vp = useViewport();
  const compact = useApp((s) => s.compact);
  const nav = useApp((s) => s.nav);
  const settings = useApp((s) => s.settings);
  const sidebarOpen = useApp((s) => s.sidebarOpen);
  const detailMode = useApp((s) => s.detailMode);
  const popoverId = useApp((s) => s.popoverId);
  const n = useApp(visibleDays);
  const index = useDayIndex();
  const calMap = useCalendarMap();
  const now = useNow();

  const rootRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const colsRef = useRef<HTMLDivElement>(null);
  const colsStripRef = useRef<HTMLDivElement>(null);
  const headStripRef = useRef<HTMLDivElement>(null);
  const alldayStripRef = useRef<HTMLDivElement>(null);
  const gutterInnerRef = useRef<HTMLDivElement>(null);
  const gutter2InnerRef = useRef<HTMLDivElement>(null);
  const linesRef = useRef<HTMLDivElement>(null);

  const [block, setBlock] = useState(() => Math.floor(vp.viewX / BLOCK) * BLOCK);
  /** How many events fit side by side in a day, and the hours' height the labels are laid out for. */
  const [maxCols, setMaxCols] = useState(20);
  const [labelHh, setLabelHh] = useState(() => vp.hh);
  const renderStart = block - BLOCK;
  const renderCount = n + 3 * BLOCK;
  const renderStartRef = useRef(renderStart);
  const blockRef = useRef(block);
  const lastHh = useRef(-1);
  const lastVisible = useRef(Number.NaN);
  const navSeq = useRef(-1);

  // Text that must keep its size while a zoom stretches the strip sits on its own layers, but only while
  // zooming (or while Ctrl is held, which arms them early): layers at rest would soften the text.
  const armTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ctrlHeld = useRef(false);
  const arm = () => {
    const root = rootRef.current;
    if (!root) return;
    root.classList.add("zoom-armed");
    if (armTimer.current) clearTimeout(armTimer.current);
    armTimer.current = setTimeout(() => {
      armTimer.current = null;
      if (ctrlHeld.current || vp.isZooming) arm();
      else rootRef.current?.classList.remove("zoom-armed");
    }, 700);
  };

  const apply = (hh: number, scrollY: number, viewX: number) => {
    const root = rootRef.current;
    if (!root) return;
    const stretching =
      vp.isZooming && lastHh.current > 0 && Math.abs(hh / lastHh.current - 1) < ZOOM_STRETCH_LIMIT;
    if (!stretching && hh !== lastHh.current) {
      const total = `${hh * 24}px`;
      const cs0 = colsStripRef.current;
      if (cs0) cs0.style.height = total;
      const g0 = gutterInnerRef.current;
      if (g0) g0.style.height = total;
      const g20 = gutter2InnerRef.current;
      if (g20) g20.style.height = total;
      const ln = linesRef.current;
      if (ln) {
        ln.style.height = total;
        ln.style.backgroundSize = `100% ${hh}px, 100% ${hh / 2}px`;
        ln.classList.toggle("fine", hh >= 90);
      }
      root.classList.toggle("zoom-coarse", hh < 34);
      // Only the labels near the current time read it, and it changes with the zoom, not with the scroll.
      setLabelHh(hh);
      lastHh.current = hh;
    }
    // Whole device pixels only: a fractional offset on a GPU layer resamples (blurs) the text inside it.
    const x = snapPx(-(viewX - renderStartRef.current) * vp.colW);
    const y = snapPx(-scrollY);
    const stretch = hh === lastHh.current ? 1 : hh / lastHh.current;
    const scale = stretch === 1 ? "" : ` scaleY(${stretch})`;
    const inv = stretch === 1 ? "1" : String(1 / stretch);
    const cs = colsStripRef.current;
    if (cs) {
      cs.style.transform = `translate3d(${x}px, ${y}px, 0)${scale}`;
      if (stretch !== 1) arm();
      cs.style.setProperty("--inv", inv);
    }
    const hs = headStripRef.current;
    if (hs) hs.style.transform = `translate3d(${x}px, 0, 0)`;
    const as = alldayStripRef.current;
    if (as) as.style.transform = `translate3d(${x}px, 0, 0)`;
    const g = gutterInnerRef.current;
    if (g) {
      g.style.transform = `translate3d(0, ${y}px, 0)${scale}`;
      g.style.setProperty("--inv", inv);
    }
    const ln2 = linesRef.current;
    if (ln2) ln2.style.transform = `translate3d(0, ${y}px, 0)${scale}`;
    const g2 = gutter2InnerRef.current;
    if (g2) {
      g2.style.transform = `translate3d(0, ${y}px, 0)${scale}`;
      g2.style.setProperty("--inv", inv);
    }

    const nb = Math.floor(viewX / BLOCK) * BLOCK;
    if (nb !== blockRef.current) {
      blockRef.current = nb;
      setBlock(nb);
    }
    const vis = Math.round(viewX);
    if (vis !== lastVisible.current) {
      lastVisible.current = vis;
      const first = useApp.getState().settings.firstDay;
      useVisible.setState({ start: vis, weekStart: startOfWeek(vis, first) });
    }
    // Where it is going, once the last navigation asked for is the one under way.
    const heading = Math.round(vp.targetX);
    if (navSeq.current === useApp.getState().nav.seq && heading !== useVisible.getState().heading)
      useVisible.setState({ heading });
  };

  // Keep the committed render window in sync with the transform, right after React commits.
  useLayoutEffect(() => {
    renderStartRef.current = renderStart;
    useApp.getState().setWindow(renderStart - 2, renderStart + renderCount + 2);
    apply(vp.hh, vp.scrollY, vp.viewX);
  });

  // The second zone's hours can appear in a grid at rest: `apply` writes heights only when the zoom changes them, so
  // they take here the one the first zone's have.
  const second = settings.secondTz;
  useLayoutEffect(() => {
    const g2 = gutter2InnerRef.current;
    if (second && g2 && lastHh.current > 0) g2.style.height = `${lastHh.current * 24}px`;
  }, [second]);

  /** Not placed on its day yet. */
  const first = useRef(true);

  // Size tracking.
  useLayoutEffect(() => {
    const body = bodyRef.current;
    const cols = colsRef.current;
    const root = rootRef.current;
    if (!body || !cols || !root) return;
    const measure = () => {
      const w = cols.clientWidth;
      const h = body.clientHeight;
      if (w === 0 || h === 0) return;
      const s = useApp.getState();
      // The phone's week keeps its seven days.
      const room = s.compact ? Number.POSITIVE_INFINITY : Math.max(1, Math.floor(w / MIN_DAY_W));
      if (first.current) s.set({ room });
      else s.setRoom(room);
      const dpr = window.devicePixelRatio || 1;
      const colW = Math.floor((w * dpr) / n) / dpr; // whole device pixels: crisp column edges and text
      root.style.setProperty("--colw", `${colW}px`);
      setMaxCols(Math.max(2, Math.floor(colW / MIN_EVENT_W)));
      vp.setSize(h, colW, n);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(cols);
    ro.observe(body);
    return () => ro.disconnect();
  }, [n, vp, sidebarOpen, detailMode, popoverId, compact]);

  // Per-frame DOM updates.
  useEffect(() => vp.subscribe((f) => apply(f.hh, f.scrollY, f.viewX)));

  // Initial position once, and navigation requests.
  useEffect(() => {
    const target = alignForView(nav.day, useApp.getState());
    navSeq.current = nav.seq;
    const minute = nav.event ? startOf(useApp.getState().getEvent(nav.event))?.minute : undefined;
    if (first.current) {
      first.current = false;
      if (vp.initialized) {
        vp.reset({ viewX: target });
      } else {
        vp.reset({ viewX: target, hh: Math.min(72, Math.max(44, vp.bodyHeight / 14)) });
        // Seven o'clock whole, with its label, which sits over its line.
        vp.scrollToMinute(7 * 60 - (LABEL_H / vp.hh) * 60, false);
      }
      blockRef.current = Math.floor(target / BLOCK) * BLOCK;
      setBlock(blockRef.current);
      if (minute !== undefined) vp.reveal(minute, false);
      return;
    }
    vp.goTo(target, nav.animate);
    if (minute !== undefined) vp.reveal(minute, nav.animate);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nav.seq]);

  const wheelHandler = useRef<(e: WheelEvent) => void>(() => {});
  wheelHandler.current = (e) => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) arm();
    const rect = bodyRef.current?.getBoundingClientRect();
    vp.wheel(e, rect ? e.clientY - rect.top : 0);
  };
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const h = (e: WheelEvent) => wheelHandler.current(e);
    el.addEventListener("wheel", h, { passive: false });
    return () => el.removeEventListener("wheel", h);
  }, []);

  useEffect(() => {
    const sync = (e: KeyboardEvent) => {
      const held = e.ctrlKey || e.metaKey;
      ctrlHeld.current = held;
      if (held) arm();
    };
    window.addEventListener("keydown", sync);
    window.addEventListener("keyup", sync);
    return () => {
      window.removeEventListener("keydown", sync);
      window.removeEventListener("keyup", sync);
      if (armTimer.current) clearTimeout(armTimer.current);
    };
    // biome-ignore lint/correctness/useExhaustiveDependencies: arm only touches refs
  }, []);

  const keys = useEventKeys({
    rootRef,
    index,
    range: () => [Math.round(vp.targetX), Math.round(vp.targetX) + n - 1],
    reveal: (m) => vp.reveal(m, false),
  });
  const mouse = useGridPointer({ bodyRef, colsRef, index });
  // Fingers pan, fling and pinch; a long press hands over to the mouse gestures (create, move, resize).
  const pointer = {
    ...mouse,
    ...useTouchGestures(mouse, {
      pan: (dx, dy) => vp.panBy(dx, dy),
      fling: (vx, vy) => vp.fling(vx, vy),
      pinch: (factor, _x, y) => {
        const top = bodyRef.current?.getBoundingClientRect().top ?? 0;
        vp.zoomBy(factor, y - top);
      },
    }),
  };

  const days = useMemo(
    () => Array.from({ length: renderCount }, (_, i) => renderStart + i),
    [renderStart, renderCount],
  );
  const today = useApp.getState().today();
  const tz = settings.tz;
  const nowLocal = toLocal(now, tz);
  const selectedIds = useApp((s) => s.selectedIds);
  const dragId = useApp((s) => s.drag?.id ?? null);
  // The event being dragged out is a draft too, from the first moment (only its range shows).
  const newId = useApp((s) => (s.drag?.kind === "create" ? NEW_ID : s.newEventId));
  const showNow = useVisibleHasToday(today);
  const visStart = useVisible((s) => s.start);
  const stretches = useWhere((s) => (s.hidden ? null : s.list));
  const where = useMemo(() => stretches && barsByDay(stretches, tz), [stretches, tz]);
  const laneW = !where ? 0 : n > 1 ? WHERE : compact ? WHERE_NAMED_COMPACT : WHERE_NAMED;

  const allDay = useMemo(() => {
    /** What lasts several days goes first, for one full day not to hide it on the others; what is done, last. */
    const place = (first?: ReadonlySet<string>) => {
      const items = index.allDay.flatMap((e) => {
        const w = e.when;
        if (w.kind !== "allday") return [];
        const rank = first?.has(e.id) ? -2 : w.endDay > w.startDay ? -1 : isDoneDay(e) ? 1 : 0;
        return [{ id: e.id, startDay: w.startDay, endDay: w.endDay, rank }];
      });
      const spans = layoutSpans(items, renderStart, renderStart + renderCount - 1);
      return {
        lanes: spans.reduce((m, s) => Math.max(m, s.lane + 1), 0),
        ...fitSpans(spans, ALL_DAY),
      };
    };
    const placed = place();
    // What is in hand is never one of a «+N más»; what is seen already stays where it is.
    const out = new Set([...placed.more.values()].flat());
    const inHand = [dragId, newId, ...selectedIds].filter((id) => id !== null && out.has(id));
    return inHand.length > 0 ? place(new Set(inHand as string[])) : placed;
  }, [index.allDay, renderStart, renderCount, newId, dragId, selectedIds]);
  const lanes = Math.min(ALL_DAY, Math.max(1, allDay.lanes));

  // The zones' offsets are those of the days in view, not today's: the hour changes on other dates in other zones.
  const shownDay = useVisible((s) => s.start);
  const shownAt =
    today >= shownDay && today < shownDay + n ? now : fromLocal(shownDay, 12 * 60, tz);
  const secondShift = second
    ? Math.round((tzOffsetMs(shownAt, second) - tzOffsetMs(shownAt, tz)) / 60000)
    : 0;
  const names = weekdayNames(settings.locale, "short");
  /** The day is one of those in view, not of those painted beside them for the scroll. */
  const inView = (d: CivilDay) => d >= visStart && d < visStart + n;

  return (
    <div
      ref={rootRef}
      className="grid"
      style={
        {
          "--n": n,
          "--lanes": lanes,
          "--gutter": `${compact ? GUTTER_COMPACT : GUTTER}px`,
          "--gutters": second ? 2 : 1,
          "--where": `${laneW}px`,
        } as CSSProperties
      }
      onPointerDown={pointer.onPointerDown}
      onPointerMove={pointer.onPointerMove}
      onPointerUp={pointer.onPointerUp}
      onPointerCancel={pointer.onPointerCancel}
      onDoubleClick={pointer.onDoubleClick}
      {...keys}
    >
      <div className="grid-head">
        <div className="gutter-head">
          <span className="tz-label">{gmtLabel(shownAt, tz)}</span>
          <button
            type="button"
            className="icon-btn tiny"
            title={t("grid.addTimezone")}
            onClick={() => useApp.getState().set({ settingsOpen: true })}
          >
            <Plus size={12} />
          </button>
          {second && <span className="tz-label">{gmtLabel(shownAt, second)}</span>}
          {settings.weekNumbers && (
            <span className="week-no">
              {t("grid.week", { n: isoWeek(visStart + Math.floor((n - 1) / 2)) })}
            </span>
          )}
        </div>
        <div className="head-viewport">
          <div className="strip" ref={headStripRef}>
            {days.map((d) => (
              <DayHead
                key={d}
                day={d}
                index={d - renderStart}
                isToday={d === today}
                inView={inView(d)}
                names={names}
              />
            ))}
          </div>
        </div>
      </div>

      <div className="allday-row" style={{ height: `calc(${lanes} * 22px + 8px)` }}>
        <div className="gutter-head allday-label">{t("grid.allDay")}</div>
        <div className="allday-viewport">
          <div className="strip" ref={alldayStripRef}>
            {days.map((d) => (
              <div
                key={d}
                className="col-line"
                style={{ left: `calc(${d - renderStart} * var(--colw))` }}
              />
            ))}
            {[...allDay.more].map(([d, ids]) => (
              <AllDayMore
                key={d}
                day={d}
                ids={ids}
                inView={inView(d)}
                left={`calc(${d - renderStart} * var(--colw) + 2px)`}
              />
            ))}
            {allDay.shown.map((s) => {
              const ev = index.byId.get(s.id);
              if (!ev) return null;
              const cal = calMap.get(ev.calendarId);
              return (
                <button
                  type="button"
                  key={s.id}
                  data-id={s.id}
                  tabIndex={-1}
                  aria-label={eventName(ev, settings.locale, settings.h24)}
                  title={ev.title || undefined}
                  className={`bar ${selectedIds.includes(s.id) ? "selected" : ""} ${s.id === newId && !ev.title ? "draft" : ""} ${s.clippedStart ? "cut-start" : ""} ${s.clippedEnd ? "cut-end" : ""} ${isProposalId(ev.id) ? "proposal" : ""} ${ev.linked ? "linked" : ""} ${ev.isTask ? "task" : ""} ${doneClass(ev, calMap)}`}
                  style={
                    {
                      "--c": cal?.color ?? "#888",
                      "--c2": ev.linked ? calMap.get(ev.linked.calendarId)?.color : undefined,
                      left: `calc(${s.startDay - renderStart} * var(--colw) + 2px)`,
                      width: `calc(${s.endDay - s.startDay + 1} * var(--colw) - 4px)`,
                      top: `${4 + s.lane * 22}px`,
                      // One that began before the days in view: its title starts where it starts being seen.
                      paddingLeft:
                        s.startDay < visStart && visStart <= s.endDay
                          ? `calc(${visStart - s.startDay} * var(--colw) + 5px)`
                          : undefined,
                    } as CSSProperties
                  }
                >
                  {!s.clippedStart && (
                    <span className="bar-handle start" data-bar-edge="start" data-bar-id={s.id} />
                  )}
                  {/* A task of the whole day has its box too (task 44), as one with a time. */}
                  {ev.isTask && (
                    <span className="ev-check" data-check={ev.id}>
                      {ev.done && <Check size={9} strokeWidth={3.5} />}
                    </span>
                  )}
                  <span className="bar-title">{ev.title || t("event.untitled")}</span>
                  {ev.recurrence && <Repeat size={10} className="rep" />}
                  {!s.clippedEnd && (
                    <span className="bar-handle end" data-bar-edge="end" data-bar-id={s.id} />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="body" ref={bodyRef}>
        <div className="gutter">
          <div className="gutter-inner" ref={gutterInnerRef}>
            <HourLabels
              h24={settings.h24}
              locale={settings.locale}
              hh={labelHh}
              shift={0}
              nowMinute={nowLocal.minute}
              showNow={showNow}
            />
          </div>
        </div>
        {second && (
          <div className="gutter gutter2">
            <div className="gutter-inner" ref={gutter2InnerRef}>
              <HourLabels
                h24={settings.h24}
                locale={settings.locale}
                hh={labelHh}
                shift={secondShift}
                nowMinute={nowLocal.minute}
                showNow={false}
              />
            </div>
          </div>
        )}
        <div className="cols-viewport" ref={colsRef}>
          <div className="lines" ref={linesRef} />
          <div className="strip cols-strip" ref={colsStripRef}>
            {days.map((d) => (
              <DayColumn
                key={d}
                day={d}
                position={d - renderStart}
                segs={index.timed.get(d)}
                byId={index.byId}
                calMap={calMap}
                isToday={d === today}
                nowMinute={nowLocal.minute}
                joinMinute={Math.floor(now / 60_000)}
                selectedIds={selectedIds}
                dragId={dragId}
                newId={newId}
                h24={settings.h24}
                locale={settings.locale}
                weekend={isWeekend(d)}
                maxCols={maxCols}
                inView={inView(d)}
                where={where?.get(d)}
                named={n === 1}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function useVisibleHasToday(today: CivilDay): boolean {
  const start = useVisible((s) => s.start);
  const n = useApp(visibleDays);
  return today >= start - 1 && today <= start + n;
}

function isWeekend(day: CivilDay): boolean {
  const w = (((day + 4) % 7) + 7) % 7;
  return w === 0 || w === 6;
}

const DayHead = memo(function DayHead({
  day,
  index,
  isToday,
  inView,
  names,
}: {
  day: CivilDay;
  index: number;
  isToday: boolean;
  /** On screen: only then does Tab stop at it. */
  inView: boolean;
  names: string[];
}) {
  const { d } = civilFromDays(day);
  const wd = (((day + 4) % 7) + 7) % 7;
  return (
    <button
      type="button"
      tabIndex={inView ? 0 : -1}
      className={`day-head ${isToday ? "today" : ""}`}
      style={{ left: `calc(${index} * var(--colw))` }}
      onClick={() => {
        const s = useApp.getState();
        s.setView("day");
        s.goTo(day);
      }}
    >
      <span className="dh-name">{names[wd]}</span>
      <span className="dh-num">{d}</span>
    </button>
  );
});

const HourLabels = memo(function HourLabels({
  h24,
  locale,
  hh,
  shift,
  nowMinute,
  showNow,
}: {
  h24: boolean;
  locale: Locale;
  /** The height of an hour. */
  hh: number;
  shift: number;
  nowMinute: number;
  showNow: boolean;
}) {
  const labels = [];
  for (let h = 1; h < 24; h++) {
    const minute = (((h * 60 + shift) % 1440) + 1440) % 1440;
    const dist = Math.abs(h * 60 - nowMinute);
    labels.push(
      <span
        key={h}
        className="hour-label"
        style={{
          top: `${(h / 24) * 100}%`,
          opacity: showNow && (dist / 60) * hh < LABEL_H && shift === 0 ? 0 : undefined,
        }}
      >
        {formatMinute(minute, h24, locale)}
      </span>,
    );
  }
  return (
    <>
      {labels}
      {showNow && shift === 0 && (
        <span className="now-label" style={{ top: `${(nowMinute / 1440) * 100}%` }}>
          {formatMinute(nowMinute, h24, locale)}
        </span>
      )}
    </>
  );
});

interface DayColumnProps {
  day: CivilDay;
  position: number;
  segs: DaySegment[] | undefined;
  byId: DayIndex["byId"];
  calMap: Map<string, CalendarDef>;
  isToday: boolean;
  nowMinute: number;
  /** The minute of now since the epoch: whether a video call can be joined changes with it (task 49). */
  joinMinute: number;
  selectedIds: string[];
  dragId: string | null;
  /** The event just created: without a title it shows only as a highlighted range. */
  newId: string | null;
  h24: boolean;
  locale: Locale;
  weekend: boolean;
  /** How many events fit side by side. */
  maxCols: number;
  inView: boolean;
  /** Where he was that day (where.ts). */
  where: WhereBar[] | undefined;
  /** Its lane has room for the names. */
  named: boolean;
}

const DayColumn = memo(function DayColumn(p: DayColumnProps) {
  // What is in hand is never one of a «+N»: dragged, just made or selected. As text: the same ones, the same layout.
  const inHand = [p.dragId, p.newId, ...p.selectedIds]
    .filter((id) => id && p.segs?.some((s) => s.eventId === id))
    .join("\n");
  const { placed, crowds } = useMemo(() => {
    if (!p.segs) return { placed: [], crowds: [] };
    const layout = layoutColumns(
      p.segs.map((s) => ({ id: s.eventId, start: s.start, end: s.end })),
      p.maxCols,
      inHand ? inHand.split("\n") : [],
    );
    const bySeg = new Map(p.segs.map((s) => [s.eventId, s]));
    const placed = layout.placed.flatMap((l) => {
      const seg = bySeg.get(l.id);
      return seg ? [{ seg, l }] : [];
    });
    return { placed, crowds: layout.crowds };
  }, [p.segs, p.maxCols, inHand]);

  return (
    <div
      className={`col ${p.isToday ? "is-today" : ""} ${p.weekend ? "weekend" : ""}`}
      data-day={p.day}
      style={{ left: `calc(${p.position} * var(--colw))` }}
    >
      {p.where && (
        <WhereLane
          bars={p.where}
          day={p.day}
          named={p.named}
          h24={p.h24}
          locale={p.locale}
          inView={p.inView}
        />
      )}
      {placed.map(({ seg, l }) => {
        const ev = p.byId.get(seg.eventId);
        if (!ev) return null;
        return (
          <EventBlock
            key={`${seg.eventId}:${seg.day}`}
            ev={ev}
            seg={seg}
            col={l.col}
            cols={l.cols}
            span={l.span}
            color={p.calMap.get(ev.calendarId)?.color ?? "#888"}
            done={doneClass(ev, p.calMap)}
            color2={ev.linked ? p.calMap.get(ev.linked.calendarId)?.color : undefined}
            selected={p.selectedIds.includes(ev.id)}
            dragging={p.dragId === ev.id}
            draft={p.newId === ev.id && !ev.title}
            h24={p.h24}
            locale={p.locale}
            join={joinWindow(ev, p.joinMinute * 60_000) && videoLink(ev) !== null}
          />
        );
      })}
      {crowds.map((c) => (
        <CrowdBox key={c.ids[0]} crowd={c} day={p.day} inView={p.inView} />
      ))}
      {p.isToday && <div className="now-line" style={{ top: `${(p.nowMinute / 1440) * 100}%` }} />}
    </div>
  );
});

/** The whole-day events of a day that its row has no line for: how many, and all of them in a menu (task 375). */
function AllDayMore(p: { day: CivilDay; ids: string[]; inView: boolean; left: string }) {
  const text = t("month.more", { n: p.ids.length });
  return (
    <button
      type="button"
      className="ev-crowd allday-more"
      data-crowd={p.ids.join(" ")}
      tabIndex={p.inView ? 0 : -1}
      aria-haspopup="menu"
      title={text}
      style={{ left: p.left, top: `${4 + (ALL_DAY - 1) * 22}px` }}
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        useApp.getState().set({
          popoverId: null,
          ctxMenu: {
            x: r.left,
            y: r.bottom + 4,
            target: { kind: "crowd", ids: p.ids, day: p.day },
          },
        });
      }}
    >
      <span>{text}</span>
    </button>
  );
}

/** The events at once that have no room side by side: how many, and all of them in a menu. */
function CrowdBox({ crowd, day, inView }: { crowd: Crowd; day: CivilDay; inView: boolean }) {
  const { ids, start, end, cols } = crowd;
  const name = t("grid.crowd", { n: ids.length });
  return (
    <button
      type="button"
      className="ev-crowd"
      data-crowd={ids.join(" ")}
      tabIndex={inView ? 0 : -1}
      aria-haspopup="menu"
      aria-label={name}
      title={name}
      style={{
        top: `${(start / 1440) * 100}%`,
        height: `calc(${((end - start) / 1440) * 100}% - 2px)`,
        left: `calc(var(--where) + (100% - var(--where)) * ${(cols - 1) / cols} + 1px)`,
        width: `calc((100% - var(--where)) * ${1 / cols} - 3px)`,
      }}
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        const y = e.detail === 0 ? r.top : e.clientY;
        useApp.getState().set({
          popoverId: null,
          ctxMenu: { x: r.right + 4, y, target: { kind: "crowd", ids, day } },
        });
      }}
    >
      <span>+{ids.length}</span>
    </button>
  );
}

const EventBlock = memo(function EventBlock(p: {
  ev: CalEvent;
  seg: DaySegment;
  col: number;
  cols: number;
  span: number;
  color: string;
  /** The colour of the external calendar a linked record follows (task 50). */
  color2?: string;
  /** `doneClass`. */
  done: string;
  selected: boolean;
  dragging: boolean;
  draft: boolean;
  h24: boolean;
  locale: Locale;
  /** Its video call can be joined now: a camera pill opens it (task 49). */
  join: boolean;
}) {
  const { ev, seg } = p;
  const minutes = Math.max(seg.end - seg.start, 20);
  const there = eventThere(ev, p.h24, p.locale);
  const style = {
    "--c": p.color,
    "--c2": p.color2,
    top: `${(seg.start / 1440) * 100}%`,
    height: `calc(${(minutes / 1440) * 100}% - 2px)`,
    left: `calc(var(--where) + (100% - var(--where)) * ${p.col / p.cols} + 1px)`,
    width: `calc((100% - var(--where)) * ${p.span / p.cols} - 3px)`,
  } as CSSProperties;
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label={eventName(ev, p.locale, p.h24)}
      className={`ev ${p.selected ? "selected" : ""} ${p.dragging ? "dragging" : ""} ${p.draft ? "draft" : ""} ${ev.isTask ? "task" : ""} ${p.done} ${seg.continuesBefore ? "cut-top" : ""} ${seg.continuesAfter ? "cut-bottom" : ""} ${isProposalId(ev.id) ? "proposal" : ""} ${ev.linked ? "linked" : ""}`}
      data-id={ev.id}
      // Several at once leave no room for the words.
      title={[ev.title, eventHours(ev, p.h24, p.locale), there].filter(Boolean).join("\n")}
      style={style}
    >
      <span className="ev-body">
        {ev.isTask && (
          <span className="ev-check" data-check={ev.id}>
            {ev.done && <Check size={9} strokeWidth={3.5} />}
          </span>
        )}
        <span className="ev-head">
          {seg.continuesBefore && <CornerDownRight size={11} className="goes-on" />}
          <span className="ev-title">{ev.title || t("event.untitled")}</span>
          {ev.recurrence && <Repeat size={10} className="rep" />}
          {p.join && (
            <span className="ev-join" data-join={ev.id} title={t("event.join")}>
              <Video size={10} strokeWidth={2.4} />
            </span>
          )}
        </span>
        <span className="ev-time">{eventHours(ev, p.h24, p.locale)}</span>
        {there && <span className="ev-time ev-there">{there}</span>}
      </span>
      {!seg.continuesBefore && (
        <span className="ev-resize top" data-resize={ev.id} data-edge="start" />
      )}
      {!seg.continuesAfter && <span className="ev-resize" data-resize={ev.id} data-edge="end" />}
    </button>
  );
});

export { fromLocal };
