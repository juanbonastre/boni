/**
 * What the apps and the assistants ask of the series (docs/datos.md §4.6, §4.7, §6.5): «Lo que Boni recoge» in
 * Privacidad, the stays and trips the calendar draws, and what of it an assistant may be told. The rows and what is
 * worked out of them are `keeper.ts`'s; the series there can be are here, as data (DT-23).
 */
import { randomUUID } from "node:crypto";
import { MS_DAY } from "@boni/calendar";
import { interfacesOf, label } from "@boni/entities";
import {
  type Cut,
  type ObsInput,
  type Place,
  reaches,
  type Series,
  type SeriesDef,
  StoreError,
  seriesScope,
  type UserStore,
} from "@boni/store";
import type { CalendarSource } from "../calendarStore.ts";
import { seriesSource } from "../origin.ts";
import { type Accounts, type Keeper, nearest, TRASH_MS } from "./keeper.ts";
import { NOT_YET, type Segment } from "./segments.ts";

/** The series Boni knows how to record. Its columns are read by the app that records it (apps/boni-android). */
const KNOWN: Readonly<Record<string, Omit<SeriesDef, "source">>> = {
  location: {
    name: "Dónde has estado",
    kind: "location",
    columns: [
      { id: "lat", name: "Latitud", type: "number" },
      { id: "lon", name: "Longitud", type: "number" },
      { id: "accuracy", name: "Precisión (m)", type: "number" },
    ],
    roles: { lat: "lat", lon: "lon", accuracy: "accuracy" },
    integrity: "own",
    sensitivity: "sensitive",
    thirdParty: false,
    keepMonths: null,
  },
};

export class ObsError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}
const bad = () => new ObsError(400, "bad-request");

/** One that he names now. Its id says nothing of where it is: what names it may outlive it. */
export const newPlace = (name: string, lat: number, lon: number): Place => ({
  id: `p_${randomUUID()}`,
  name,
  lat,
  lon,
  own: true,
});

/** A stay or a trip as the apps and the assistants get it. */
export interface Told {
  id: string;
  kind: Segment["kind"];
  from: number;
  to: number;
  lat: number | null;
  lon: number | null;
  metres: number;
  /** The name the owner gave the place. */
  place: string | null;
  /** It had not ended with the last thing recorded. */
  open: boolean;
}
export interface SeriesTold {
  id: string;
  name: string;
  segments: Told[];
  /** Still being worked out: ask again. */
  late: boolean;
}
export interface SeriesView
  extends Pick<Series, "id" | "name" | "kind" | "on" | "ai" | "keepMonths" | "created"> {
  /** The account's, which it is told by. */
  places: Place[];
  /** The device that records it. */
  device: string;
  interfaces: string[];
  rows: number;
  bytes: number;
  first: number | null;
  last: number | null;
  /** What he deleted and can still take back, the newest first; `left`, in ms. */
  trash: { id: number; from: number; to: number; at: number; left: number }[];
}

/** What is asked at once: a calendar's screen, or a year. */
const MOST_DAYS = 400;
const instant = (v: unknown): number => {
  const n = typeof v === "string" && v !== "" ? Number(v) : v;
  if (typeof n !== "number" || !Number.isSafeInteger(n) || n < 0) throw bad();
  return n;
};
export function spanOf(from: unknown, to: unknown, most = Number.POSITIVE_INFINITY) {
  const span = { from: instant(from), to: instant(to) };
  if (span.from >= span.to || span.to - span.from > most * MS_DAY) throw bad();
  return span;
}

export class Observations {
  private readonly stores: Accounts;
  readonly keeper: Keeper;
  private readonly now: () => number;

  constructor(stores: Accounts, keeper: Keeper, now: () => number = Date.now) {
    this.stores = stores;
    this.keeper = keeper;
    this.now = now;
  }
  close(): void {
    this.keeper.close();
  }

  private store(account: number): UserStore {
    return this.stores.store(account);
  }
  private one(account: number, id: string): Series {
    const s = this.store(account).observations.one(id);
    if (!s) throw new ObsError(404, "not-found");
    return s;
  }
  private said(account: number, device: string, tool: string, target: unknown, result?: unknown) {
    this.store(account).audit.record({
      at: this.now(),
      by: `user:${device}`,
      tool,
      target,
      decision: "allow",
      ...(result === undefined ? {} : { result }),
    });
  }

  view(account: number, s: Series): SeriesView {
    const obs = this.store(account).observations;
    return {
      id: s.id,
      name: s.name,
      kind: s.kind,
      on: s.on,
      ai: s.ai,
      keepMonths: s.keepMonths,
      places: obs.places(),
      created: s.created,
      device: s.source.replace(/^user:/, ""),
      interfaces: obs.interfaces(s),
      ...obs.usage(s.id),
      trash: obs
        .cuts(s.id)
        .filter((c) => c.state === "trash")
        .map((c) => ({
          id: c.id,
          from: c.from,
          to: c.to,
          at: c.at,
          left: Math.max(TRASH_MS - c.aged, 0),
        })),
    };
  }

  /** The series he has, and the ones that could be recorded. */
  list(account: number): { series: SeriesView[]; known: string[] } {
    return {
      series: this.store(account)
        .observations.series()
        .map((s) => this.view(account, s)),
      known: Object.keys(KNOWN),
    };
  }

  /**
   * The device this is asked from is going to record a series: made, or gone on with as it was. With `was`, it only has
   * another name since its last login: it goes on if it was still the one, and turns nothing on.
   */
  open(account: number, body: Record<string, unknown>, device: string): SeriesView {
    const { series: id, was } = body;
    const def = typeof id === "string" && Object.hasOwn(KNOWN, id) ? KNOWN[id] : undefined;
    if (typeof id !== "string" || !def) throw new ObsError(404, "not-found");
    if (was !== undefined) {
      const s = this.one(account, id);
      if (!s.on || (s.source !== `user:${was}` && s.source !== `user:${device}`))
        throw new ObsError(409, "off");
    }
    const s = this.store(account).observations.open(id, { ...def, source: `user:${device}` });
    this.said(account, device, "observations.open", { series: id });
    return this.view(account, s);
  }

  /** Its settings, from any device of his. It is turned off here too, and never on: that is `open`, where it is recorded. */
  set(account: number, id: string, body: Record<string, unknown>, device: string): SeriesView {
    const was = this.one(account, id);
    const patch: Partial<Pick<Series, "on" | "ai" | "keepMonths">> = {};
    if (body.on === false) patch.on = false;
    if (body.ai === "visible" || body.ai === "restricted") patch.ai = body.ai;
    if (body.keepMonths === null || typeof body.keepMonths === "number")
      patch.keepMonths = body.keepMonths;
    if (Object.keys(patch).length !== Object.keys(body).length || !Object.keys(patch).length)
      throw bad();
    const s = this.guarded(() => this.store(account).observations.set(was.id, patch));
    this.said(account, device, "observations.set", { series: id }, patch);
    return this.view(account, s);
  }

  /** Names the place of a stay, changes its name, or (with none) forgets it. */
  place(account: number, id: string, body: Record<string, unknown>): Place[] {
    this.one(account, id);
    const obs = this.store(account).observations;
    const { lat, lon } = body;
    const name = typeof body.name === "string" ? body.name.trim() : null;
    if (typeof lat !== "number" || typeof lon !== "number" || (name && name.length > 120))
      throw bad();
    const at = nearest(obs.places(), { lat, lon });
    this.guarded(() => {
      if (name) obs.putPlace(at ? { ...at, name } : { ...newPlace(name, lat, lon), own: false });
      else if (at) obs.dropPlaces([at.id]);
    });
    return obs.places();
  }

  /** Only of the device that records it: two phones' places in one series would be trips nobody made. */
  append(account: number, id: string, rows: unknown, device: string) {
    if (this.one(account, id).source !== `user:${device}`) throw new ObsError(409, "off");
    if (!Array.isArray(rows)) throw bad();
    for (const r of rows as Partial<ObsInput>[])
      if (!r || typeof r !== "object" || !r.values || typeof r.values !== "object") throw bad();
    return this.guarded(() => this.store(account).observations.append(id, rows as ObsInput[]));
  }

  private guarded<T>(fn: () => T): T {
    try {
      return fn();
    } catch (e) {
      if (!(e instanceof StoreError)) throw e;
      const status = { "not-found": 404, locked: 409, undo: 409, "too-big": 413, early: 425 }[
        e.code as string
      ];
      throw new ObsError(status ?? 400, e.code === "locked" ? "off" : e.code);
    }
  }

  private told(s: Series, x: Segment, places: readonly Place[]): Told {
    const at = x.lat === null || x.lon === null ? null : { lat: x.lat, lon: x.lon };
    return {
      id: `obs:${s.id}:${x.from}`,
      kind: x.kind,
      from: x.from,
      to: x.to,
      lat: x.lat,
      lon: x.lon,
      metres: x.metres,
      place: at ? (nearest(places, at)?.name ?? null) : null,
      open: x.seen === NOT_YET,
    };
  }

  /** What the calendar draws of a stretch: the stays and trips of every series that has them. */
  async segments(
    account: number,
    span: { from: number; to: number },
    /** Only what this one may read: an assistant (DT-27). Without it, the owner's. */
    who?: string,
  ): Promise<SeriesTold[]> {
    spanOf(span.from, span.to, MOST_DAYS);
    const { observations, access } = this.store(account);
    const out: SeriesTold[] = [];
    for (const s of observations.series()) {
      if (!s.kind || !interfacesOf({ start: "at", ...s.roles }).includes("place")) continue;
      if (who !== undefined && !reaches(access.level([who], seriesScope(s.id)), "read")) continue;
      const { segments, late } = await this.keeper.segments(account, s, span.from, span.to);
      // It took a while: he may have closed it, or named a place, meanwhile.
      const now = observations.one(s.id);
      if (!now || (who !== undefined && !reaches(access.level([who], seriesScope(s.id)), "read")))
        continue;
      out.push({
        id: s.id,
        name: now.name,
        late,
        segments: segments.map((x) => this.told(now, x, observations.places())),
      });
    }
    return out;
  }

  /** One stay or trip that is there now, by when it was. */
  async segment(account: number, id: string, from: number, to: number): Promise<Told> {
    const s = this.one(account, id);
    const { segments } = await this.keeper.segments(account, s, from, to);
    // What came late may have moved its ends since he saw it: then, the one that takes most of that time.
    const part = (y: Segment) => Math.min(y.to, to) - Math.max(y.from, from);
    const x =
      segments.find((y) => y.from === from && y.to >= to) ??
      segments.toSorted((a, b) => part(b) - part(a))[0];
    if (!x) throw new ObsError(404, "not-found");
    return this.told(s, x, this.store(account).observations.places());
  }

  /** An event made from a stay or a trip, with what it needs of it (DT-28): its record's id. */
  async promote(
    account: number,
    id: string,
    body: Record<string, unknown>,
    device: string,
    calendar: CalendarSource,
  ): Promise<string> {
    const { from, to } = spanOf(body.from, body.to, 31);
    const title = typeof body.title === "string" ? body.title.trim() : "";
    if (!title || title.length > 500 || typeof body.calendar !== "string") throw bad();
    if (!calendar.writable) throw new ObsError(403, "read-only");
    const s = this.one(account, id);
    const x = await this.segment(account, id, from, to);
    const own = this.store(account).observations.labelOf(s);
    const source = seriesSource(id, x.from, x.to);
    const made = await calendar.promote(
      body.calendar,
      {
        title,
        start: x.from,
        end: x.to,
        // Its name and never its coordinates: the event is a record as any other, and who may not read the series
        // may read it. Where it was exactly is asked of the series, by its source.
        location: x.place ?? "",
      },
      label(own.integrity, own.sensitivity, [source], own.thirdParty),
      device,
    );
    if (!made) throw new ObsError(404, "no-such-calendar");
    return made;
  }

  async count(account: number, id: string, from: number, to: number): Promise<number> {
    return this.keeper.count(account, this.one(account, id), from, to);
  }
  /** The places he may forget with a stretch, for him to say which (D-99). */
  async placesIn(account: number, id: string, from: number, to: number) {
    const all = await this.keeper.placesIn(account, this.one(account, id), from, to);
    return all.map((p) => ({ id: p.id, name: p.name }));
  }

  async cut(
    account: number,
    id: string,
    body: Record<string, unknown>,
    device: string,
  ): Promise<SeriesView> {
    const s = this.one(account, id);
    const { from, to } = spanOf(body.from, body.to);
    const { places } = body;
    if (
      places !== undefined &&
      !(Array.isArray(places) && places.every((p) => typeof p === "string"))
    )
      throw bad();
    // Those he was shown and did not tick stay for good, whatever is deleted after this.
    const said = places && {
      forget: places as string[],
      keep: (await this.placesIn(account, id, from, to)).map((p) => p.id),
    };
    const c = this.guarded(() =>
      this.store(account).observations.cut(s.id, from, to, `user:${device}`, said),
    );
    this.said(account, device, "observations.cut", { series: id, from: c.from, to: c.to });
    return this.view(account, s);
  }
  private kept(account: number, cut: string): Cut {
    const c = this.store(account)
      .observations.cuts()
      .find((x) => String(x.id) === cut && x.state === "trash");
    if (!c) throw new ObsError(404, "not-found");
    return c;
  }
  uncut(account: number, cut: string, device: string): SeriesView {
    const c = this.kept(account, cut);
    this.store(account).observations.uncut(c.id);
    this.said(account, device, "observations.uncut", { series: c.series, from: c.from, to: c.to });
    return this.view(account, this.one(account, c.series));
  }
  async purge(account: number, cut: string, device: string): Promise<SeriesView> {
    const c = this.kept(account, cut);
    await this.keeper.purge(account, c.id, `user:${device}`);
    return this.view(account, this.one(account, c.series));
  }
}
