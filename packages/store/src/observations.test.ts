// What Boni records by itself, in series (DT-23, DT-24, DT-26): rows once each, closed months, deleted stretches.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  type ClosedMonth,
  monthOf,
  monthSpan,
  type ObsInput,
  type ObsRow,
  type SeriesDef,
  seriesScope,
} from "./observations.ts";
import { openUserStore, type UserStore } from "./store.ts";

const DAY = 86_400_000;
const START = Date.UTC(2026, 0, 10, 12);
let clock = START;
let dir: string;
let store: UserStore;
const WHERE: SeriesDef = {
  name: "Sitios",
  kind: "location",
  columns: [
    { id: "lat", name: "Latitud", type: "number" },
    { id: "lon", name: "Longitud", type: "number" },
    { id: "note", name: "Nota", type: "text" },
  ],
  roles: { lat: "lat", lon: "lon" },
  source: "user:movil",
  integrity: "own",
  sensitivity: "sensitive",
  thirdParty: false,
  keepMonths: null,
};
const row = (at: number, n = 0) => ({ at, n, values: { lat: 40, lon: -3 } });
const all = { from: 0, to: Number.MAX_SAFE_INTEGER, limit: 100_000 };
const o = () => store.observations;

beforeEach(() => {
  clock = START;
  dir = mkdtempSync(join(tmpdir(), "boni-obs-"));
  store = openUserStore(join(dir, "1.db"), { now: () => clock });
});
afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

/** Stands for the analysis process: a month's file is its rows as text, by its hash. */
const written = new Map<string, ObsRow[]>();
function closeMonth(series: string, month: string, upto: number, keep = (_: ObsRow) => true) {
  const was = o()
    .months(series)
    .find((m) => m.month === month);
  const { from, to } = monthSpan(month);
  const byKey = new Map(
    [...(was ? (written.get(was.sha256) ?? []) : []), ...o().rows(series, { ...all, from, to })]
      .filter(keep)
      .map((r) => [`${r.at} ${r.n}`, r]),
  );
  const rows = [...byKey.values()].sort((a, b) => a.at - b.at || a.n - b.n);
  if (!rows.length) return was ? o().drop(series, month, was.sha256) : false;
  const sha256 = store.putFile(Buffer.from(JSON.stringify(rows)), "application/json");
  written.set(sha256, rows);
  const m: ClosedMonth = {
    month,
    sha256,
    rows: rows.length,
    first: rows[0]?.at as number,
    last: rows.at(-1)?.at as number,
    bytes: 1,
    upto,
    clean: o().purged(),
    summary: false,
  };
  return o().close(series, m, was?.sha256 ?? null);
}

describe("a series (DT-23)", () => {
  it("is defined as data: columns, origin, interfaces, label and what is kept", () => {
    const s = o().open("location", WHERE);
    expect(o().interfaces(s)).toEqual(["dated", "place"]);
    expect(o().labelOf(s)).toEqual({
      integrity: "own",
      sensitivity: "sensitive",
      thirdParty: false,
      sources: [{ kind: "series", id: "location" }],
    });
    expect(s).toMatchObject({ on: true, ai: "restricted", source: "user:movil", keepMonths: null });
    for (const bad of [
      { columns: [] },
      { roles: { lat: "lat" } },
      { roles: { lat: "note", lon: "lon" } },
      { keepMonths: 0 },
    ])
      expect(() => o().open("other", { ...WHERE, ...bad } as SeriesDef)).toThrow();
  });

  it("takes a row once however many times it is sent, and all of a sending or nothing", () => {
    o().open("location", WHERE);
    const rows = [row(START - 2000), row(START - 1000), row(START - 1000, 1)];
    expect(o().append("location", rows)).toEqual({ added: 3, same: 0, cut: 0, old: 0 });
    expect(o().append("location", [...rows, row(START)])).toEqual({
      added: 1,
      same: 3,
      cut: 0,
      old: 0,
    });
    const wrong: ObsInput[] = [
      row(START + DAY),
      { at: START, n: 5, values: { lat: 40, lon: 200 } },
      { at: START, n: 5, values: { lat: 40, lon: 2, other: 1 } },
      { at: START, n: 5, values: { lat: "40", lon: 2 } },
    ];
    for (const bad of wrong) expect(() => o().append("location", [row(START - 50), bad])).toThrow();
    expect(o().rows("location", all)).toHaveLength(4);
    o().set("location", { on: false });
    expect(() => o().append("location", [row(START - 1)])).toThrow(/off/);
  });

  it("goes page by page without losing rows of one instant", () => {
    o().open("location", WHERE);
    o().append(
      "location",
      Array.from({ length: 25 }, (_, i) => row(START - 1000 * Math.floor(i / 7), i)),
    );
    const got: ObsRow[] = [];
    for (let after: ObsRow | undefined; ; after = got.at(-1)) {
      const page = o().rows("location", { ...all, limit: 4, after });
      got.push(...page);
      if (page.length < 4) break;
    }
    expect(got).toEqual(o().rows("location", all));
    expect(got).toHaveLength(25);
  });

  it("keeps a series opened again as the owner left it, with the columns it lacked", () => {
    o().open("location", WHERE);
    o().set("location", { ai: "visible", name: "Mis sitios", on: false });
    const more = { id: "speed", name: "Velocidad", type: "number" as const };
    const s = o().open("location", { ...WHERE, columns: [...WHERE.columns, more] });
    expect(s).toMatchObject({ on: true, ai: "visible", name: "Mis sitios" });
    expect(s.columns.map((c) => c.id)).toEqual(["lat", "lon", "note", "speed"]);
  });
});

describe("who sees a series (DT-20)", () => {
  it("no model until he opens it, and each assistant below that level", () => {
    o().open("location", WHERE);
    const scope = seriesScope("location");
    expect(store.access.level(["mcp:uno"], scope)).toBe("none");
    o().set("location", { ai: "visible" });
    expect(store.access.level(["mcp:uno"], scope)).toBe("admin");
    store.access.setGrant("mcp:uno", scope, "none", "user:pc");
    expect(store.access.level(["mcp:uno"], scope)).toBe("none");
    expect(store.access.level(["mcp:dos"], scope)).toBe("admin");
    expect(store.access.level(["mcp:dos"], seriesScope("nohay"))).toBe("none");
    expect(() =>
      store.access.setGrant("mcp:uno", seriesScope("nohay"), "none", "user:pc"),
    ).toThrow();
  });
});

describe("closed months (DT-24)", () => {
  it("a month is read from its file once closed; what comes late waits here and is joined", () => {
    o().open("location", WHERE);
    const jan = [row(START - DAY), row(START)];
    o().append("location", jan);
    expect(o().due(START)).toEqual([]);
    clock = Date.UTC(2026, 1, 5);
    const [due] = o().due(Date.UTC(2026, 1, 2));
    expect(due).toMatchObject({ series: "location", month: "2026-01" });
    // One that arrives while the file is being made is not taken as in it.
    expect(closeMonth("location", "2026-01", due?.upto as number)).toBe(true);
    expect(o().rows("location", all)).toEqual([]);
    expect(o().due(Date.UTC(2026, 1, 2))).toEqual([]);
    o().append("location", [row(START + 1000)]);
    expect(
      o()
        .rows("location", all)
        .map((r) => r.at),
    ).toEqual([START + 1000]);
    expect(o().due(Date.UTC(2026, 1, 2))).toHaveLength(1);
    expect(o().usage("location")).toMatchObject({
      rows: 3,
      first: START - DAY,
      last: START + 1000,
    });
    expect(o().shed(1)).toBe(1);
    expect(o().shed(100)).toBe(1);
    expect(o().usage("location").rows).toBe(3);
  });

  it("its file is not swept while it is a month's, and is gone soon once another took its place", () => {
    o().open("location", WHERE);
    o().append("location", [row(START)]);
    clock = Date.UTC(2026, 1, 5);
    closeMonth("location", "2026-01", o().due(clock)[0]?.upto as number);
    const first = o().months("location")[0]?.sha256 as string;
    for (const t of [40, 80]) store.files.sweep(clock + t * DAY);
    expect(store.fileInfo(first)).not.toBeNull();
    o().append("location", [row(START + 5)]);
    closeMonth("location", "2026-01", o().due(clock)[0]?.upto as number);
    store.files.sweep(clock);
    expect(store.fileInfo(first)).toBeNull();
    expect(store.fileInfo(o().months("location")[0]?.sha256 as string)).not.toBeNull();
  });

  it("two that close it at once do not undo each other", () => {
    o().open("location", WHERE);
    o().append("location", [row(START)]);
    const month = { ...(o().months("location")[0] as ClosedMonth) };
    const sha256 = store.putFile(Buffer.from("x"), "application/json");
    const m = { ...month, month: "2026-01", sha256, rows: 1, first: START, last: START, bytes: 1 };
    const closed = { ...m, upto: 1, clean: 0, summary: false };
    expect(o().close("location", closed, null)).toBe(true);
    expect(o().close("location", closed, null)).toBe(false);
  });
});

describe("deleting a stretch (DT-26)", () => {
  it("nobody reads it from then on; taken back, it is all there, also what came of it meanwhile", () => {
    o().open("location", WHERE);
    o().append("location", [row(START - 3000), row(START - 2000), row(START - 1000)]);
    const c = o().cut("location", START - 2000, START - 1000, "user:pc");
    expect(
      o()
        .rows("location", all)
        .map((r) => r.at),
    ).toEqual([START - 3000, START - 1000]);
    expect(o().usage("location").rows).toBe(2);
    // A phone with no network sends late what it can still be asked for: kept, and as unseen as the rest.
    expect(o().append("location", [row(START - 1500), row(START - 2000)])).toMatchObject({
      added: 1,
      same: 1,
      cut: 0,
    });
    expect(o().rows("location", all)).toHaveLength(2);
    o().uncut(c.id);
    expect(o().rows("location", all)).toHaveLength(4);
    expect(o().cuts()).toEqual([]);
  });

  it("never reaches what is still to come", () => {
    o().open("location", WHERE);
    o().append("location", [row(START - 1), row(START + 60_000)]);
    const c = o().cut("location", 0, START + 30 * DAY, "user:pc");
    expect(c.to).toBe(START + 60_001);
    clock = START + DAY;
    expect(o().append("location", [row(clock)])).toMatchObject({ added: 1 });
  });

  it("reaches the last row also when its month is closed", () => {
    o().open("location", WHERE);
    o().append("location", [row(START + 60_000)]);
    clock = Date.UTC(2026, 1, 5);
    closeMonth("location", "2026-01", o().due(clock)[0]?.upto as number);
    clock = START;
    expect(o().cut("location", 0, START + 30 * DAY, "user:pc").to).toBe(START + 60_001);
  });

  it("its 30 days are of time seen to pass, whatever the clock says", () => {
    o().open("location", WHERE);
    const c = o().cut("location", 0, START, "user:pc");
    o().age(START, DAY);
    o().age(START + 400 * DAY, DAY);
    expect(o().cuts()[0]?.aged).toBe(DAY);
    o().age(START, DAY); // the clock went back
    o().age(START + 1000, DAY);
    expect(o().cuts()[0]?.aged).toBe(DAY + 1000);
    expect(c.aged).toBe(0);
    // Deleted a moment before the next look, it has not been there for all of what passed since the last one.
    clock = START + DAY;
    const late = o().cut("location", 0, 1, "user:pc");
    o().age(clock + 5000, DAY);
    expect(
      o()
        .cuts()
        .find((x) => x.id === late.id)?.aged,
    ).toBe(5000);
  });

  it("purged, its rows are gone from here, and the months that had them wait to be made again, once", () => {
    o().open("location", WHERE);
    o().append("location", [row(START - 2000), row(START - 1000), row(START)]);
    clock = Date.UTC(2026, 1, 5);
    closeMonth("location", "2026-01", o().due(clock)[0]?.upto as number);
    const c = o().cut("location", START - 1000, START, "user:pc");
    expect(o().toRewrite()).toEqual([]);
    expect(o().purge(c.id).state).toBe("gone");
    expect(() => o().uncut(c.id)).toThrow(/for good/);
    expect(
      o()
        .toRewrite()
        .map((x) => x.month.month),
    ).toEqual(["2026-01"]);
    const m = o().months("location")[0] as ClosedMonth;
    closeMonth("location", "2026-01", m.upto, (r) => r.at < c.from || r.at >= c.to);
    expect(o().toRewrite()).toEqual([]);
    expect(o().months("location")[0]?.rows).toBe(2);
    expect(o().append("location", [row(START - 900)])).toMatchObject({ cut: 1, added: 0 });
  });
});

describe("what is kept (DT-26)", () => {
  it("one look with the clock ahead takes no month away", () => {
    o().open("location", { ...WHERE, keepMonths: 2 });
    o().append("location", [row(START)]);
    clock = Date.UTC(2026, 1, 5);
    closeMonth("location", "2026-01", o().due(clock)[0]?.upto as number);
    o().age(clock, DAY);
    clock += 4000 * DAY;
    o().age(clock, DAY);
    expect(o().expired()).toEqual([]);
    // Right again, it goes on from there, and time that does pass is followed.
    clock = Date.UTC(2026, 1, 6);
    o().age(clock, DAY);
    for (; clock < Date.UTC(2026, 4, 2); clock += DAY) o().age(clock, DAY);
    expect(o().expired()).toHaveLength(1);
  });

  it("while all of it is being read, no month closes or goes, and it does afterwards", () => {
    o().open("location", WHERE);
    o().append("location", [row(START)]);
    clock = Date.UTC(2026, 1, 5);
    const upto = o().due(clock)[0]?.upto as number;
    const [one, two] = [o().hold(), o().hold()];
    expect(closeMonth("location", "2026-01", upto)).toBe(false);
    one();
    one();
    expect(closeMonth("location", "2026-01", upto)).toBe(false);
    two();
    expect(closeMonth("location", "2026-01", upto)).toBe(true);
    const three = o().hold();
    expect(o().shed(10)).toBe(0);
    three();
    expect(o().shed(10)).toBeGreaterThan(0);
  });

  it("5,000 rows a time, 40 columns and 500 named places are the most; a row to come is asked for later", () => {
    o().open("location", WHERE);
    const many = Array.from({ length: 5001 }, (_, i) => row(START - i));
    expect(() => o().append("location", many)).toThrow(
      expect.objectContaining({ code: "too-big" }),
    );
    expect(o().append("location", many.slice(1)).added).toBe(5000);
    expect(() => o().append("location", [row(START + 2 * DAY)])).toThrow(
      expect.objectContaining({ code: "early" }),
    );
    const columns = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ id: `c${i}`, name: "Una", type: "number" as const }));
    expect(() => o().open("ancha", { ...WHERE, roles: {}, columns: columns(41) })).toThrow();
    expect(o().open("ancha", { ...WHERE, roles: {}, columns: columns(40) }).columns).toHaveLength(
      40,
    );
    const place = (i: number) => ({ id: `p${i}`, name: "Sitio", lat: i / 10, lon: 0, own: true });
    for (let i = 0; i < 500; i++) o().putPlace(place(i));
    expect(() => o().putPlace(place(500))).toThrow();
    expect(() => o().putPlace({ ...place(1), lat: 91 })).toThrow();
    expect(o().putPlace({ ...place(1), name: "Otro" }).name).toBe("Otro");
    expect(o().places()).toHaveLength(500);
  });

  /** What a server of before the list writes: the places are in the series' own definition. */
  const serverOfBefore = (change: (places: Record<string, unknown>[]) => unknown[]) => {
    const file = join(dir, "1.db");
    store.close();
    const db = new DatabaseSync(file);
    for (const r of db.prepare("SELECT id, def FROM obs_series").all()) {
      const def = JSON.parse(r.def as string);
      const next = JSON.stringify({ ...def, places: change(def.places) });
      db.prepare("UPDATE obs_series SET def = ? WHERE id = ?").run(next, r.id as string);
    }
    db.close();
    store = openUserStore(file, { now: () => clock });
  };
  const names = () =>
    o()
      .places()
      .map((p) => p.name);

  it("D-179 · the places of a series become a list of the account, with ids that say nothing of where they are", () => {
    o().open("location", WHERE);
    serverOfBefore(() => [
      { id: "40.40000,-3.70000", name: "Casa inventada", lat: 40.4, lon: -3.7 },
      { id: "40.50000,-3.70000", name: "Consulta inventada", lat: 40.5, lon: -3.7 },
    ]);
    expect(o().places()).toMatchObject([
      { name: "Casa inventada", lat: 40.4, lon: -3.7, own: false },
      { name: "Consulta inventada" },
    ]);
    const ids = o()
      .places()
      .map((p) => p.id);
    for (const id of ids) expect(id).toMatch(/^p_[0-9a-f-]{36}$/);
    serverOfBefore((p) => p);
    expect(
      o()
        .places()
        .map((p) => p.id),
    ).toEqual(ids);
  });

  it("D-179 · back on the server of before, it finds every place in its series; forward again, what it changed counts", () => {
    o().open("location", WHERE);
    for (const [i, name] of ["Uno", "Dos", "Tres"].entries())
      o().putPlace({ id: `p_${i}`, name, lat: 40 + i, lon: 0, own: false });
    o().putPlace({ id: "p_own", name: "Mío", lat: 50, lon: 0, own: true });
    let seen: unknown[] = [];
    serverOfBefore((places) => {
      seen = places.map((p) => p.name);
      // It names one again, forgets another and one he made by itself, and names a new one.
      return [
        { ...places[0], name: "Uno, otra vez" },
        places[2],
        { id: "44.00000,0.00000", name: "Cuatro", lat: 44, lon: 0 },
      ];
    });
    expect(seen).toEqual(["Uno", "Dos", "Tres", "Mío"]);
    expect(names()).toEqual(["Uno, otra vez", "Tres", "Cuatro"]);
    // With a stretch gone for good, that server forgets by itself what has no stay: not what he said that stays.
    const keep = [o().places()[0]?.id as string];
    const c = o().cut("location", START - 2000, START, "user:pc", { forget: [], keep });
    o().purge(c.id);
    serverOfBefore(() => []);
    expect(names()).toEqual(["Uno, otra vez"]);
    store.close();
    store = openUserStore(join(dir, "1.db"), { now: () => clock });
    expect(names()).toEqual(["Uno, otra vez"]);
  });

  it("D-179 · one that waits in the trash with its stretch is in no server's list, and is gone for good with it", () => {
    o().open("location", WHERE);
    o().append("location", [row(START - 1000)]);
    o().putPlace({ id: "p_1", name: "Uno", lat: 40, lon: 0, own: false });
    o().putPlace({ id: "p_2", name: "Dos", lat: 41, lon: 0, own: true });
    const cut = o().cut("location", START - 2000, START, "user:movil", {
      forget: ["p_1", "nada"],
      keep: [],
    });
    expect([names(), o().hasPlace("p_1")]).toEqual([["Dos"], true]);
    serverOfBefore((places) => {
      expect(places.map((p) => p.name)).toEqual(["Dos"]);
      return places;
    });
    expect(o().hasPlace("p_1")).toBe(true);
    // Taken back there, or deleted for good, its place goes the same way.
    const there = (state: string) => {
      const file = join(dir, "1.db");
      store.close();
      const db = new DatabaseSync(file);
      db.prepare("UPDATE obs_cuts SET state = ? WHERE id = ?").run(state, cut.id);
      db.close();
      store = openUserStore(file, { now: () => clock });
    };
    there("undone");
    expect(names()).toEqual(["Uno", "Dos"]);
    const again = o().cut("location", START - 2000, START, "user:movil", {
      forget: ["p_1"],
      keep: [],
    });
    o().purge(again.id);
    expect([names(), o().hasPlace("p_1")]).toEqual([["Dos"], false]);
  });

  it("past its months a series takes no row, and a month that is only a summary neither", () => {
    o().open("location", WHERE);
    o().append("location", [row(START)]);
    clock = Date.UTC(2026, 4, 5);
    closeMonth("location", "2026-01", o().due(clock)[0]?.upto as number);
    expect(o().expired()).toEqual([]);
    o().set("location", { keepMonths: 2 });
    expect(o().append("location", [row(START + 1)])).toMatchObject({ old: 1 });
    const [x] = o().expired();
    const sha256 = store.putFile(Buffer.from("[]"), "application/json");
    const m = { ...(x?.month as ClosedMonth), sha256, summary: true };
    expect(o().close("location", m, x?.month.sha256 as string)).toBe(true);
    expect(o().expired()).toEqual([]);
    expect(o().usage("location").rows).toBe(0);
    o().set("location", { keepMonths: null });
    expect(o().append("location", [row(START + 1)])).toMatchObject({ old: 1 });
    expect(o().due(clock)).toEqual([]);
  });
});

describe("a closed month that goes (DT-26)", () => {
  it("takes the rows still here that its file had: they do not come back with no month to say so", () => {
    o().open("location", WHERE);
    o().append("location", [row(START), row(START + 1)]);
    clock = Date.UTC(2026, 1, 5);
    closeMonth("location", "2026-01", o().due(clock)[0]?.upto as number);
    const m = o().months("location")[0] as ClosedMonth;
    expect(o().drop("location", "2026-01", m.sha256)).toBe(true);
    expect(o().rows("location", all)).toEqual([]);
    expect(o().usage("location").rows).toBe(0);
  });
});

describe("what is worked out of it knows what changed", () => {
  it("from the earliest instant that may be different", () => {
    o().open("location", WHERE);
    const was = o().mark("location");
    expect(o().changedSince("location", was)).toBeNull();
    o().append("location", [row(START - 10), row(START - 500, 1)]);
    expect(o().changedSince("location", was)).toBe(START - 500);
    const now = o().mark("location");
    expect(o().changedSince("location", now)).toBeNull();
    const c = o().cut("location", START - 800, START, "user:pc");
    expect(o().changedSince("location", now)).toBe(START - 800);
    const then = o().mark("location");
    o().uncut(c.id);
    expect(o().changedSince("location", then)).toBe(START - 800);
  });
});

describe("many random lives", () => {
  /** A small generator, so a life that fails can be lived again. */
  const dice = (seed: number) => () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  it("what is read is always what a plain list would say", () => {
    for (let seed = 1; seed <= 60; seed++) {
      const rnd = dice(seed);
      const pick = (n: number) => Math.floor(rnd() * n);
      const id = `s${seed}`;
      clock = START;
      o().open(id, WHERE);
      const kept = new Set<string>();
      let cuts: { id: number; from: number; to: number; gone: boolean }[] = [];
      const inside = (at: number) => cuts.some((c) => at >= c.from && at < c.to);
      for (let step = 0; step < 40; step++) {
        const what = pick(10);
        if (what < 4) {
          const at = clock - pick(80) * DAY - pick(3);
          const n = pick(2);
          if (at >= 0) o().append(id, [row(at, n)]);
          // Of a stretch still in the trash it is kept, unseen; of one deleted for good, never.
          if (!cuts.some((c) => c.gone && at >= c.from && at < c.to)) kept.add(`${at} ${n}`);
        } else if (what < 5) clock += pick(20) * DAY;
        else if (what < 6) {
          const from = clock - pick(80) * DAY;
          const c = o().cut(id, from, from + (1 + pick(15)) * DAY, "user:pc");
          cuts.push({ id: c.id, from: c.from, to: c.to, gone: false });
        } else if (what < 7) {
          const c = cuts.filter((x) => !x.gone)[0];
          if (c) {
            o().uncut(c.id);
            cuts = cuts.filter((x) => x !== c);
          }
        } else if (what < 8) {
          const c = cuts.filter((x) => !x.gone)[0];
          if (c) {
            o().purge(c.id);
            c.gone = true;
            for (const k of [...kept]) {
              const at = Number(k.split(" ")[0]);
              if (at >= c.from && at < c.to) kept.delete(k);
            }
          }
          const gone = cuts.filter((x) => x.gone);
          for (const r of o().toRewrite())
            if (r.series === id)
              closeMonth(id, r.month.month, r.month.upto, (x) =>
                gone.every((g) => x.at < g.from || x.at >= g.to),
              );
        } else if (what < 9) {
          for (const d of o().due(clock - 3 * DAY)) {
            if (d.series !== id) continue;
            // A close by the real reader takes the rows of a cut in the trash too: here they are put back by hand.
            const live = cuts.filter((c) => !c.gone);
            for (const c of live) o().uncut(c.id);
            closeMonth(id, d.month, d.upto);
            cuts = cuts.filter((c) => c.gone);
            for (const c of live) {
              const again = o().cut(id, c.from, c.to, "user:pc");
              cuts.push({ id: again.id, from: again.from, to: again.to, gone: false });
            }
          }
        } else o().shed(pick(5));
        const read = [
          ...o()
            .months(id)
            .flatMap((m) => written.get(m.sha256) ?? [])
            .filter((r) => !inside(r.at)),
          ...o().rows(id, all),
        ]
          .map((r) => `${r.at} ${r.n}`)
          .sort();
        const want = [...kept].filter((k) => !inside(Number(k.split(" ")[0]))).sort();
        expect([...new Set(read)], `seed ${seed}, step ${step}`).toEqual(want);
        for (const m of o().months(id)) expect(monthOf(m.first)).toBe(m.month);
      }
    }
  });
});
