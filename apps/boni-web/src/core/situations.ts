/**
 * His situations and the places he gave a name to, for «Ajustes» (`api/data/situations` and `api/data/places`,
 * docs/situaciones.md §4, D-127 and D-179): what the server says of each is checked here, and what is sent of its signs.
 */
import { ApiError } from "./api.ts";

export interface NamedPlace {
  id: string;
  name: string;
  lat: number;
  lon: number;
  /** A situation of his is of it. */
  used: boolean;
}
interface ByDevice {
  /** The device that tells of it: `here`, this one; `reached`, it still has a session. */
  device: string;
  here: boolean;
  reached: boolean;
}
export const EVENT_LASTS = ["both", "timed", "allDay"] as const;
export type EventLasts = (typeof EVENT_LASTS)[number];
export type EventSign = {
  kind: "event";
  calendars: string[];
  title: string;
  lasts: EventLasts;
};
export type HoursSign = { kind: "hours"; days: string[]; from: string; to: string };
/** What tells of a situation; `on`, whether it does now, null when nobody knows. */
export type SituationSign = { id: string; on: boolean | null } & (
  | ({ kind: "bluetooth" } & ByDevice)
  /** `place`: null, he has forgotten it. */
  | ({ kind: "place"; place: NamedPlace | null } & ByDevice)
  | EventSign
  | HoursSign
  /** Of a server after this app. */
  | { kind: "other" }
);

/** One of his situations: `on`, whether it goes on now; null, nobody knows. */
export interface SituationView {
  id: string;
  name: string;
  on: boolean | null;
  since: number | null;
  /** Who says so: his hand, which counts first, an automation of his (D-180) or its signs. */
  by: "hand" | "automation" | "sign" | null;
  /** Begun by hand or by an automation, when it ends by itself. */
  until: number | null;
  /** He ended it while its signs go on: it begins again once they have gone and come back. */
  waits: boolean;
  /** It has begun too many times this hour, and starts nothing until the next one. */
  restless: boolean;
  /** It takes all of its signs at once; else, one is enough. */
  every: boolean;
  /** The names of the automations that it starts. */
  starts: string[];
  /** How he took the last calls that came while it went on (D-180); null, none counted. */
  calls: { taken: number; later: number; passed: number } | null;
  /** What tells of it, none when only his hand does. */
  signs: SituationSign[];
}

/** A sign as it is sent: one that is there and stays as it was, by its id; else, what it is. */
export type SignSent =
  | { id: string }
  | { kind: "bluetooth" }
  | { kind: "place"; place: string }
  | { kind: "event"; calendars: string[]; title?: string; lasts: EventLasts }
  | HoursSign;
export interface SituationSent {
  name: string;
  signs: SignSent[];
  every: boolean;
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const list = (v: unknown) => (Array.isArray(v) ? v : []);
const words = (v: unknown) => list(v).filter((x): x is string => typeof x === "string");
const text = (v: unknown, most: number) => (typeof v === "string" ? v.slice(0, most) : "");
const time = (v: unknown) => (typeof v === "number" ? v : null);
const yesNo = (v: unknown) => (typeof v === "boolean" ? v : null);

function parsePlace(v: unknown): NamedPlace | null {
  if (!isObj(v) || typeof v.id !== "string") return null;
  if (typeof v.lat !== "number" || typeof v.lon !== "number") return null;
  return { id: v.id, name: text(v.name, 200), lat: v.lat, lon: v.lon, used: v.used === true };
}

function parseSign(x: unknown): SituationSign | null {
  if (!isObj(x) || typeof x.id !== "string") return null;
  const is = { id: x.id, on: yesNo(x.on) };
  const by = { device: text(x.device, 200), here: x.here === true, reached: x.reached === true };
  switch (x.kind) {
    case "bluetooth":
      return { ...is, kind: x.kind, ...by };
    case "place":
      return { ...is, kind: x.kind, ...by, place: parsePlace(x.place) };
    case "event":
      return {
        ...is,
        kind: x.kind,
        calendars: words(x.calendars),
        title: text(x.title, 200),
        lasts: EVENT_LASTS.find((l) => l === x.lasts) ?? "both",
      };
    case "hours":
      return {
        ...is,
        kind: x.kind,
        days: words(x.days),
        from: text(x.from, 5),
        to: text(x.to, 5),
      };
    default:
      return { ...is, kind: "other" };
  }
}

function parseCalls(v: unknown): SituationView["calls"] {
  if (!isObj(v)) return null;
  const n = (x: unknown) => (typeof x === "number" && x > 0 ? Math.min(Math.floor(x), 1000) : 0);
  const calls = { taken: n(v.taken), later: n(v.later), passed: n(v.passed) };
  return calls.taken + calls.later + calls.passed ? calls : null;
}

/** `made`: the one that a request made. */
export type Situations = { situations: SituationView[]; made: string | null };
export function parseSituations(b: unknown): Situations {
  if (!isObj(b) || !Array.isArray(b.situations))
    throw new ApiError(502, "bad-answer", "bad-answer");
  return {
    made: typeof b.made === "string" ? b.made : null,
    situations: b.situations.filter(isObj).flatMap((s) =>
      typeof s.id === "string"
        ? {
            id: s.id,
            name: text(s.name, 80),
            on: yesNo(s.on),
            since: time(s.since),
            by: (["hand", "automation", "sign"] as const).find((x) => x === s.by) ?? null,
            until: time(s.until),
            waits: s.waits === true,
            restless: s.restless === true,
            every: s.every === true,
            starts: words(s.starts).map((x) => x.slice(0, 200)),
            calls: parseCalls(s.calls),
            signs: list(s.signs).flatMap((x) => parseSign(x) ?? []),
          }
        : [],
    ),
  };
}

export type NamedPlaces = { places: NamedPlace[]; made: string | null };
export function parsePlaces(b: unknown): NamedPlaces {
  if (!isObj(b) || !Array.isArray(b.places)) throw new ApiError(502, "bad-answer", "bad-answer");
  return {
    places: b.places.flatMap((p) => parsePlace(p) ?? []),
    made: typeof b.made === "string" ? b.made : null,
  };
}
