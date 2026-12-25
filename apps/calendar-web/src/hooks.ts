import { type CalEvent, type CivilDay, type DaySegment, todayIn } from "@boni/calendar";
import { useEffect, useMemo, useState } from "react";
import { nowMs } from "./clock.ts";
import { buildDayIndex, type DayIndex } from "./engine/dayIndex.ts";
import { expandedCache, useApp } from "./store.ts";

/** Events with the in-flight drag applied (moved/resized event, or the ghost of a new one). */
export function useEffectiveEvents(): CalEvent[] {
  const stored = useApp((s) => s.data.events);
  const win = useApp((s) => s.win);
  const tz = useApp((s) => s.settings.tz);
  const events = useMemo(() => expandedCache(stored, win, tz), [stored, win, tz]);
  const drag = useApp((s) => s.drag);
  const calendars = useApp((s) => s.data.calendars);
  return useMemo(() => {
    if (!drag) return events;
    if (drag.kind === "create") {
      const cal = calendars.find((c) => c.visible && !c.readOnly) ?? calendars[0];
      const ghost: CalEvent = {
        id: drag.id,
        calendarId: cal?.id ?? "main",
        title: "",
        when: drag.when,
        location: "",
        description: "",
        props: {},
        isTask: false,
        done: false,
        created: 0,
        updated: 0,
      };
      return [...events, ghost];
    }
    return events.map((e) => {
      if (e.id === drag.id) return { ...e, when: drag.when };
      const w = drag.group?.[e.id];
      return w ? { ...e, when: w } : e;
    });
  }, [events, drag, calendars]);
}

export function useDayIndex(): DayIndex {
  const events = useEffectiveEvents();
  const calendars = useApp((s) => s.data.calendars);
  return useMemo(() => {
    const visible = new Set(calendars.filter((c) => c.visible).map((c) => c.id));
    return buildDayIndex(events, visible);
  }, [events, calendars]);
}

export function useCalendarMap() {
  const calendars = useApp((s) => s.data.calendars);
  return useMemo(() => new Map(calendars.map((c) => [c.id, c])), [calendars]);
}

/** Re-renders every `everyMs` with the current clock time. */
export function useNow(everyMs = 20_000): number {
  const [now, setNow] = useState(nowMs());
  useEffect(() => {
    const id = setInterval(() => setNow(nowMs()), everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  return now;
}

/** Today, from the clock: whoever paints it changes at midnight (or when the computer wakes up the day after). */
export function useToday(): CivilDay {
  const tz = useApp((s) => s.settings.tz);
  const [, setDay] = useState(() => todayIn(tz, nowMs()));
  useEffect(() => {
    const id = setInterval(() => setDay(todayIn(tz, nowMs())), 20_000);
    return () => clearInterval(id);
  }, [tz]);
  return todayIn(tz, nowMs());
}

export type { DaySegment };

/** Whether what points is a finger: the phone upright or on its side, a tablet; it changes with a mouse put in. */
export function useTouch(): boolean {
  const [touch, setTouch] = useState(() => matchMedia("(pointer: coarse)").matches);
  useEffect(() => {
    const mq = matchMedia("(pointer: coarse)");
    const read = () => setTouch(mq.matches);
    read();
    mq.addEventListener("change", read);
    return () => mq.removeEventListener("change", read);
  }, []);
  return touch;
}
