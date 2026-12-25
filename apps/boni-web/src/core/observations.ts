/**
 * What Boni records by itself, for «Privacidad» (`GET api/observations`, docs/datos.md §6.5): each series with how much
 * of it there is, who sees it, how long it is kept and what was deleted of it. What the server says is checked here.
 */
import { MS_DAY } from "@boni/calendar";
import type { ApiError } from "./api.ts";

export interface Deleted {
  id: number;
  from: number;
  to: number;
  /** How long it can still be taken back, in ms. */
  left: number;
}
export interface RecordedSeries {
  id: string;
  name: string;
  on: boolean;
  /** The device that records it. */
  device: string;
  /** Whether the models see it. */
  seen: boolean;
  /** Whole months of rows kept; null: all. */
  keepMonths: number | null;
  rows: number;
  bytes: number;
  first: number | null;
  last: number | null;
  trash: Deleted[];
}
export interface Recorded {
  series: RecordedSeries[];
  /** Those this server knows how to record. */
  known: string[];
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const list = (v: unknown) => (Array.isArray(v) ? v : []);
const text = (v: unknown) => (typeof v === "string" ? v.slice(0, 200) : "");

export function parseSeries(v: unknown): RecordedSeries | null {
  if (!isObj(v) || typeof v.id !== "string") return null;
  return {
    id: v.id,
    name: text(v.name),
    on: v.on === true,
    device: text(v.device),
    seen: v.ai === "visible",
    keepMonths: typeof v.keepMonths === "number" ? v.keepMonths : null,
    rows: num(v.rows),
    bytes: num(v.bytes),
    first: typeof v.first === "number" ? v.first : null,
    last: typeof v.last === "number" ? v.last : null,
    trash: list(v.trash)
      .filter(isObj)
      .flatMap((c) =>
        typeof c.id === "number"
          ? [{ id: c.id, from: num(c.from), to: num(c.to), left: num(c.left) }]
          : [],
      ),
  };
}
export const parseRecorded = (v: unknown): Recorded => ({
  series: isObj(v) ? list(v.series).flatMap((s) => parseSeries(s) ?? []) : [],
  known: isObj(v) ? list(v.known).filter((x): x is string => typeof x === "string") : [],
});

/** The other series as they were, and this one as the server has it now. */
export const withSeries = (r: Recorded, s: RecordedSeries): Recorded => ({
  ...r,
  series: r.series.some((x) => x.id === s.id)
    ? r.series.map((x) => (x.id === s.id ? s : x))
    : [...r.series, s],
});

/** Whole days left, never none while there is some time. */
export const daysLeft = (ms: number): number => Math.max(1, Math.ceil(ms / MS_DAY));

/** Months of rows he can choose to keep; what he has now is there too, whoever set it. */
export const keepChoices = (now: number | null): number[] =>
  [...new Set([3, 12, 24, ...(now === null ? [] : [now])])].sort((a, b) => a - b);

/** The closed months could not be read this time: asked again, they can. */
export const readLater = (e: unknown): boolean => (e as ApiError | null)?.code === "analysis";
