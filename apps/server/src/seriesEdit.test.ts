// One day of a repeated event changed or deleted in Boni, with the ones it is for (seriesEdit.ts, task 390, D-143).
import { newId } from "@boni/entities";
import { openUserStore } from "@boni/store";
import { textMark } from "@boni/views";
import { afterEach, describe, expect, it } from "vitest";
import { undoHand } from "./audit.ts";
import { StoreCalendar } from "./calendarStore.ts";
import { DataError, RowChanged, removeRow } from "./data.ts";
import { dropRow, offerRow, takeDropBack } from "./offlineWrites.ts";
import { calendarDef, seed } from "./seed.test-util.ts";
import { changeSeries } from "./seriesEdit.ts";
import { typesShown } from "./typeList.ts";

const TZ = "Europe/Madrid";
/** 08:00 in Madrid on Thursday 22 October 2026. */
const NOW = Date.UTC(2026, 9, 22, 6);
const DAYS = ["2026-10-08", "2026-10-15", "2026-10-22", "2026-10-29"];

const each = calendarDef("clases", "Clases", "clases");
const one = {
  ...calendarDef("habitos", "Hábitos", "habitos"),
  columns: [
    ...each.columns.filter((c) => c.id !== "series"),
    { id: "sin", name: "Días sin", type: "dates" },
  ],
  mapping: { ...each.mapping, series: undefined, recurrence: "series_rule", exdates: "sin" },
};
const note = (v: Record<string, string>, text = "") =>
  `---\n${Object.entries(v)
    .map(([k, x]) => `${k}: ${JSON.stringify(x)}`)
    .join("\n")}\n---\n${text}`;

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const c of cleanups.splice(0)) c();
});

function open(more: Record<string, string> = {}) {
  const store = openUserStore(":memory:");
  const klass = (date: string) => ({
    title: "Clase inventada",
    date,
    startTime: "10:00",
    endTime: "11:00",
    aula: "A1",
    series: "s-clase",
    series_rule: "FREQ=WEEKLY;BYDAY=TH",
  });
  const { series: _s, ...habit } = klass(DAYS[0] as string);
  seed(
    store,
    [
      { key: "clases", name: "Clases", folder: "clases/", calendar: each },
      { key: "habitos", name: "Hábitos", folder: "habitos/", calendar: one },
    ],
    {
      ...Object.fromEntries(DAYS.map((d) => [`clases/${d}.md`, note(klass(d), `Texto ${d}`)])),
      "clases/suelta.md": note({ title: "Suelta", date: "2026-10-22" }),
      "habitos/yoga.md": note({ ...habit, title: "Yoga" }, "Con esterilla"),
      ...more,
    },
  );
  const cal = new StoreCalendar(store, { write: true, pollMs: 60_000 });
  cleanups.push(() => {
    cal.close();
    store.close();
  });
  const list = (type: string) =>
    store.list(type).map(({ entity: e }) => ({ id: e.id, body: e.body, ...e.values }) as Said);
  return {
    store,
    cal,
    list,
    /** The day, and what `f` says, of each class there is. */
    said: (f = "f_starttime") =>
      list("t_clases")
        .filter((r) => r.f_series)
        .map((r) => [r.f_date, r[f]])
        .sort(),
    on: (day: string) => list("t_clases").find((r) => r.f_date === day && r.f_series)?.id ?? "",
    yoga: () => list("t_habitos"),
    change: (body: object, more: object = {}) =>
      changeSeries(
        store,
        { entry: newId("e"), ...body },
        { tz: TZ, now: NOW, device: "movil", ...more },
      ),
    undo: (undo: number[]) => undoHand(store, "movil", { seqs: undo }),
    /** Everything there is, to compare: what is in the trash is not. */
    all: () => JSON.stringify([list("t_clases"), list("t_habitos")]),
  };
}
type Said = { id: string; body?: string } & Record<string, unknown>;

describe("D-143: a day of a series of records", () => {
  it("is deleted alone, with the later ones or with all from today on, and Undo brings back exactly those", () => {
    for (const [scope, left] of [
      ["this", ["2026-10-08", "2026-10-15", "2026-10-29"]],
      ["following", ["2026-10-08", "2026-10-15"]],
      ["all", ["2026-10-08", "2026-10-15"]],
    ] as const) {
      const o = open();
      const before = o.all();
      const r = o.change({ rows: [{ id: o.on("2026-10-22") }], scope });
      expect(o.said().map(([d]) => d)).toEqual(left);
      expect(r.gone).toHaveLength(4 - left.length);
      expect(o.list("t_clases").some((x) => x.f_title === "Suelta")).toBe(true);
      expect(o.undo(r.undo)).toBe(r.undo.length);
      expect(o.all()).toBe(before);
    }
  });

  it("deleted with the later ones, the server makes no more of them", async () => {
    const o = open();
    expect(await o.cal.topUpSeries()).toBeGreaterThan(40);
    o.change({ rows: [{ id: o.on("2026-10-22") }], scope: "following" });
    await o.cal.topUpSeries();
    expect(o.said().map(([d]) => d)).toEqual(["2026-10-08", "2026-10-15"]);
  });

  it("a change goes to those it is for, whatever the column, and to nothing else of them", () => {
    const o = open();
    const id = o.on("2026-10-22");
    const r = o.change({
      rows: [{ id }],
      scope: "following",
      values: { f_starttime: "09:00" },
      was: { f_starttime: ["10:00"] },
    });
    expect(o.said().map(([, h]) => h)).toEqual(["10:00", "10:00", "09:00", "09:00"]);
    expect(r).toMatchObject({ gone: [], made: [] });
    o.change({ rows: [{ id }], scope: "all", values: { f_aula: "B2" } });
    expect(o.said("f_aula").map(([, a]) => a)).toEqual(["B2", "B2", "B2", "B2"]);
    o.change({ rows: [{ id }], scope: "all", values: { f_date: "2026-10-23" } });
    expect(o.said("f_series_rule")).toEqual(
      ["2026-10-09", "2026-10-16", "2026-10-23", "2026-10-30"].map((d) => [
        d,
        "FREQ=WEEKLY;BYDAY=FR",
      ]),
    );
  });

  it("changed elsewhere since, nothing is written and the row is answered as it is", () => {
    const o = open();
    const before = o.all();
    const ask = {
      rows: [{ id: o.on("2026-10-22") }],
      scope: "all",
      values: { f_starttime: "09:00" },
      was: { f_starttime: ["12:00"] },
    };
    expect(() => o.change(ask)).toThrow(RowChanged);
    expect(o.all()).toBe(before);
    expect(() => o.change({ ...ask, values: { f_starttime: "a las nueve" }, was: {} })).toThrow(
      DataError,
    );
    expect(() => o.change({ ...ask, values: { f_nada: 1 } })).toThrow("bad-field");
    expect(o.all()).toBe(before);
  });

  it("asked twice, its answer lost, it is done once; its rows brought back, it does nothing when it comes", () => {
    const o = open();
    const ask = { rows: [{ id: o.on("2026-10-22") }], scope: "following", entry: "uno" };
    const r = o.change(ask);
    expect(o.change(ask)).toEqual(r);
    expect(o.undo(r.undo)).not.toBeNull();
    o.change(ask);
    expect(o.said()).toHaveLength(4);
    // Deleted without network instead, by its name, and taken back before this came.
    const id = o.on("2026-10-22");
    removeRow(o.store, id, "movil");
    takeDropBack(o.store, id, `dos:${id}`, "movil");
    expect(() => o.change({ ...ask, entry: "dos" })).toThrow("changed");
    expect(o.said()).toHaveLength(4);
  });

  it("several at once, one of them not of a series and one gone meanwhile", () => {
    const o = open();
    const [alone] = o.list("t_clases").filter((r) => r.f_title === "Suelta");
    const rows = [{ id: o.on("2026-10-15") }, { id: alone?.id }, { id: o.on("2026-10-29") }];
    removeRow(o.store, o.on("2026-10-29"), "otro");
    o.change({ rows, scope: "following" });
    expect(o.list("t_clases").map((r) => r.f_date)).toEqual(["2026-10-08"]);
  });

  it.each([
    [{ rows: [] }],
    [{ rows: [{ id: 3 }] }],
    [{ rows: [{ id: "e_x", day: "ayer" }] }],
    [{ scope: "some" }],
    [{ values: {} }],
    [{ values: [] }],
    [{ entry: "" }],
    [{ make: "mine" }],
    [{ rows: [{ id: "a" }, { id: "b" }], values: { f_aula: "B2" } }],
  ])("a request that is not one is refused: %j", (more) => {
    const o = open();
    const ask = { rows: [{ id: o.on("2026-10-22") }], scope: "this", ...more };
    expect(() => o.change(ask)).toThrow("bad-request");
  });
});

describe("D-143: a series in one record", () => {
  it("its first day deleted, the record begins on the next one; Undo leaves it as it was", () => {
    const o = open();
    const before = o.all();
    const [{ id } = { id: "" }] = o.yoga();
    const r = o.change({ rows: [{ id, day: "2026-10-08" }], scope: "this" });
    expect(o.yoga()).toMatchObject([{ id, f_date: "2026-10-15" }]);
    // Late and with another name, that day is not one of them any more: it takes no other in its place.
    expect(() => o.change({ rows: [{ id, day: "2026-10-08" }], scope: "this" })).toThrow("changed");
    expect(o.undo(r.undo)).toBe(1);
    expect(o.all()).toBe(before);
    o.change({ rows: [{ id }], scope: "all" });
    expect(o.yoga()).toEqual([]);
  });

  it("a day changed is a record of its own, with its text, and the others stay", () => {
    const o = open();
    const before = o.all();
    const [{ id } = { id: "" }] = o.yoga();
    const make = newId("e");
    const ask = { rows: [{ id, day: "2026-10-22" }], values: { f_title: "Yoga fuera" }, make };
    const r = o.change({ ...ask, scope: "this" });
    expect(r.made).toEqual([make]);
    const [series, day] = o.yoga();
    expect(series).toMatchObject({
      f_date: "2026-10-08",
      f_title: "Yoga",
      f_sin: ["2026-10-22"],
    });
    expect(day).toMatchObject({ id: make, f_date: "2026-10-22", f_title: "Yoga fuera" });
    expect(day?.body).toBe(series?.body);
    expect(day?.f_series_rule ?? null).toBeNull();
    o.undo(r.undo);
    expect(o.all()).toBe(before);
    o.change({ ...ask, scope: "following", make: undefined });
    expect(o.yoga()).toMatchObject([
      { f_title: "Yoga" },
      { f_title: "Yoga fuera", f_date: "2026-10-22" },
    ]);
  });
});

it("D-143: a series deleted without network does not go on from the events the device never saw", async () => {
  for (const scope of ["deleted", "moved"]) {
    const o = open();
    const known = DAYS.map((d) => o.on(d));
    const seen = o.store.version();
    const mark = o.store.changeMark(seen) ?? "";
    // The server gave it more since.
    expect(await o.cal.topUpSeries()).toBeGreaterThan(40);
    for (const [i, id] of known.entries()) {
      const last = i === known.length - 1 ? "+" : "";
      if (scope === "deleted")
        dropRow(o.store, id, { seen, mark, own: [], entry: `tres:${id}${last}` }, "movil", NOW);
      else {
        const values = { f_starttime: "18:00" };
        const ids = { f_starttime: [`${newId("e")}${last}.${textMark('"18:00"')}`] };
        offerRow(o.store, id, { values, was: { f_starttime: ["10:00"] }, ids }, "movil", NOW);
      }
    }
    await o.cal.topUpSeries();
    if (scope === "deleted") expect(o.said()).toEqual([]);
    else {
      expect(o.said().length).toBeGreaterThan(40);
      expect(new Set(o.said().map(([, h]) => h))).toEqual(new Set(["18:00"]));
    }
  }
});

it("D-143: one «Deshacer» takes back a series of more than a thousand events, changed or deleted", () => {
  const n = 1_100;
  const day = (i: number) => new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10);
  const daily = (i: number) => ({
    title: "Paseo",
    date: day(i),
    startTime: "10:00",
    series: "s-paseo",
    series_rule: "FREQ=DAILY",
  });
  const o = open(
    Object.fromEntries(Array.from({ length: n }, (_, i) => [`clases/p${i}.md`, note(daily(i))])),
  );
  const before = o.all();
  const rows = [{ id: o.on(day(0)) }];
  for (const ask of [{ scope: "all", values: { f_starttime: "09:00" } }, { scope: "following" }]) {
    const { undo } = o.change({ rows, ...ask });
    expect(undo).toHaveLength(n);
    expect(o.undo(undo)).toBe(n);
    expect(o.all()).toBe(before);
  }
});

it("D-143: more rows at once than it takes are refused saying how many, and nothing is written", () => {
  const o = open();
  const before = o.all();
  const rows = Array.from({ length: 5_001 }, () => ({ id: o.on("2026-10-22") }));
  expect(() => o.change({ rows, scope: "all" })).toThrow(new DataError("too-many", { max: 5_000 }));
  expect(o.all()).toBe(before);
});

it("D-143: moved without network a series that another device moved meanwhile, its rule goes with its days", () => {
  const o = open();
  const id = o.on("2026-10-22");
  // A week later, on the same day of the week: of its rule, the server has nothing to say against.
  o.change({ rows: [{ id }], scope: "all", values: { f_date: "2026-10-29" } });
  const values = { f_date: "2026-10-23", f_series_rule: "FREQ=WEEKLY;BYDAY=FR" };
  const was = { f_date: ["2026-10-22"], f_series_rule: ["FREQ=WEEKLY;BYDAY=TH"] };
  try {
    offerRow(o.store, id, { values, was }, "movil", NOW);
  } catch {
    // What was typed is asked about, and nothing of it is here.
  }
  const { f_date, f_series_rule } = o.store.get(id)?.entity.values ?? {};
  expect([f_date, f_series_rule]).toEqual(["2026-10-29", "FREQ=WEEKLY;BYDAY=TH"]);
});

it("the app is told how the events of each collection repeat, and nothing where they do not", () => {
  const { store } = open();
  const types = typesShown(store, null) as { id: string; repeats?: unknown }[];
  expect(types.find((t) => t.id === "t_clases")?.repeats).toMatchObject({
    when: { kind: "split", date: "f_date", startTime: "f_starttime" },
    series: { id: "f_series", rule: "f_series_rule" },
    alone: ["f_completed"],
  });
  expect(types.find((t) => t.id === "t_habitos")?.repeats).toMatchObject({
    master: { rule: "f_series_rule", out: "f_sin" },
  });
});
