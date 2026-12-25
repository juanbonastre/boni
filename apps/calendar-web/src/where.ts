/**
 * Where he has been, beside his events (docs/datos.md §6.5): the stays and trips the server works out of what the phone
 * records, for the days in view. They are no events: nothing here is dragged, selected, searched or reminded of, and a
 * device keeps none of it, only what is on the screen.
 */
import { type CivilDay, fromLocal, toLocal } from "@boni/calendar";
import { create } from "zustand";
import { getHost } from "./host.ts";
import { type Remote, RemoteError } from "./remote.ts";

export interface Stretch {
  id: string;
  series: string;
  kind: "stay" | "trip";
  from: number;
  to: number;
  lat: number | null;
  lon: number | null;
  metres: number;
  /** The name he gave the place. */
  place: string | null;
  /** It had not ended with the last thing recorded. */
  open: boolean;
}

/** A stretch's part in a day, in minutes from its midnight. */
export interface WhereBar {
  s: Stretch;
  start: number;
  end: number;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** What the server answers, checked: `late`, some of it is still being worked out. */
export function parseStretches(v: unknown): { list: Stretch[]; late: boolean } {
  const all = (isObj(v) && Array.isArray(v.series) ? v.series : []).filter(isObj);
  const list = all.flatMap((s) =>
    (Array.isArray(s.segments) ? s.segments : []).filter(isObj).flatMap((x): Stretch[] => {
      const [from, to] = [num(x.from), num(x.to)];
      if (from === null || to === null || to < from) return [];
      if (typeof x.id !== "string" || (x.kind !== "stay" && x.kind !== "trip")) return [];
      return [
        {
          id: x.id,
          series: String(s.id),
          kind: x.kind,
          from,
          to,
          lat: num(x.lat),
          lon: num(x.lon),
          metres: num(x.metres) ?? 0,
          place: typeof x.place === "string" && x.place ? x.place : null,
          open: x.open === true,
        },
      ];
    }),
  );
  return { list, late: all.some((s) => s.late === true) };
}

/** Each day's bars, by the clock of `tz`. */
export function barsByDay(list: readonly Stretch[], tz: string): Map<CivilDay, WhereBar[]> {
  const out = new Map<CivilDay, WhereBar[]>();
  for (const s of list) {
    const a = toLocal(s.from, tz);
    const b = toLocal(s.to, tz);
    for (let day = a.day; day <= b.day; day++) {
      const start = day === a.day ? a.minute : 0;
      const end = day === b.day ? b.minute : 1440;
      // One that ended at midnight has nothing in the next day.
      if (day > a.day && end <= start) continue;
      const bars = out.get(day) ?? [];
      bars.push({ s, start, end: Math.max(start, end) });
      out.set(day, bars);
    }
  }
  return out;
}

/** Asked again after this long while it is in view. */
export const WHERE_EVERY_MS = 5 * 60_000;
/** What the server still works out is asked for again this soon, this many times. */
const LATE_MS = 3_000;
const LATE_TIMES = 20;
const HIDDEN_KEY = "boni-calendar-where-hidden";

interface WhereState {
  /** None: nothing is recorded, or this server is from before it. */
  list: Stretch[] | null;
  hidden: boolean;
  /** The one whose detail is open. */
  open: Stretch | null;
  load(remote: Remote | null, days: { from: CivilDay; to: CivilDay }, tz: string): Promise<void>;
  /** Nothing of an account's stays after its session. */
  clear(): void;
  toggle(): void;
  show(s: Stretch | null): void;
}

/** Which load is the last one: an older answer that comes after it is not shown. */
let asked = 0;
let again: ReturnType<typeof setTimeout> | undefined;
/** The connection whose server does not know of this: it is not asked again. */
let before: Remote | null = null;

export const useWhere = create<WhereState>()((set, get) => ({
  list: null,
  hidden: getHost().storage.get(HIDDEN_KEY) === "1",
  open: null,
  async load(remote, days, tz) {
    clearTimeout(again);
    if (!remote || remote === before) return;
    const mine = ++asked;
    const [from, to] = [fromLocal(days.from, 0, tz), fromLocal(days.to + 1, 0, tz)];
    for (let i = 0; i <= LATE_TIMES; i++) {
      let r: ReturnType<typeof parseStretches> & { some: boolean };
      try {
        const v = await remote.segments(from, to);
        r = { ...parseStretches(v), some: Array.isArray(v.series) && v.series.length > 0 };
      } catch (e) {
        if (mine !== asked) return;
        // An older server's 404; without a connection, what was shown stays.
        if (e instanceof RemoteError && e.status === 404) {
          before = remote;
          set({ list: null });
        }
        return;
      }
      if (mine !== asked) return;
      // The same as before is the same object: a grid with nothing new is not drawn again every five minutes.
      const list = r.some ? r.list : null;
      if (JSON.stringify(list) !== JSON.stringify(get().list)) set({ list });
      if (!r.late) return;
      await new Promise<void>((done) => {
        again = setTimeout(done, LATE_MS);
      });
      if (mine !== asked) return;
    }
  },
  clear() {
    asked++;
    clearTimeout(again);
    set({ list: null, open: null });
  },
  toggle() {
    const hidden = !get().hidden;
    set({ hidden });
    getHost().storage.set(HIDDEN_KEY, hidden ? "1" : "0");
  },
  show: (open) => set({ open }),
}));
