/**
 * One day of a repeated event changed or deleted in the app (task 390, D-143): the real store against the real server,
 * with network, without it, and with an answer that is lost.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  type Any,
  type App,
  type Device,
  type Net,
  until,
  type World,
  world,
} from "./devices.test-util.ts";

let w: World;
beforeEach(async () => {
  w = await world({ calendars: true });
});
afterEach(() => w.end());

const [EACH, ONE] = ["t_clase", "t_habito"];
/** Thursdays, further than the server makes them by itself. */
const DAYS = ["2031-01-02", "2031-01-09", "2031-01-16", "2031-01-23"];
const RULE = "FREQ=WEEKLY;BYDAY=TH";
const make = async (type: string, values: object) =>
  (await w.call("POST", `data/types/${type}/rows`, { values })).body.row.id as string;
const klass = (date: string, more = {}) =>
  make(EACH, {
    f_title: "Clase",
    f_date: date,
    f_starttime: "10:00",
    f_series: "s1",
    f_series_rule: RULE,
    ...more,
  });
const classes = async () => {
  const ids: string[] = [];
  for (const d of DAYS) ids.push(await klass(d));
  return ids as [string, string, string, string];
};
const yoga = () =>
  make(ONE, { f_title: "Yoga", f_date: DAYS[0], f_starttime: "10:00", f_series_rule: RULE });

const there = (type: string) => w.store.list(type).map((e: Any) => e.entity.values) as Any[];
const said = (type: string, f = "f_starttime") =>
  there(type)
    .map((v) => [v.f_date, v[f]])
    .sort();
const shown = (d: Device, type = EACH) =>
  (d.state.rows[type]?.rows ?? []).map((r) => r.values.f_date).sort();
/** Everything there is on the server, to see that it came back as it was. */
const all = () =>
  JSON.stringify(
    [EACH, ONE].map((t) =>
      w.store.list(t).map((e: Any) => {
        const its = Object.entries(e.entity.values).filter(([, v]) => v !== null);
        return [e.entity.id, Object.fromEntries(its.sort()), e.entity.body ?? ""];
      }),
    ),
  );
async function open(net: "up" | "down" = "up", d = w.device("portatil")) {
  const app = await d.open();
  await d.copied();
  await Promise.all([app.loadRows(EACH), app.loadRows(ONE)]);
  if (net === "down") {
    d.net = "down";
    await app.loadRows(EACH);
    await until(() => expect(d.state.lost).toBe(true));
  }
  return { d, app };
}
const answered = async (d: Device, scope: "this" | "following" | "all" | null) => {
  await until(() => expect(d.state.seriesAsk).toBeTruthy());
  const { answer: _, ...ask } = d.state.seriesAsk as Any;
  d.state.seriesAsk?.answer(scope);
  return ask;
};
const undo = (app: App) => {
  app.useStore.getState().toast?.action?.run();
};
const back = async (d: Device) => {
  d.net = "up";
  await until(() => {
    d.tick();
    expect(d.waits()).toEqual([]);
  });
};

describe("D-143 · a day of a series of rows", () => {
  it("deleting one asks, and let go it stays", async () => {
    const [, , id] = await classes();
    const { d, app } = await open();
    const going = app.deleteRow(EACH, id);
    expect(await answered(d, null)).toEqual({
      kind: "delete",
      n: 1,
      past: true,
      title: "Clase",
      day: DAYS[2],
    });
    expect(await going).toBe(false);
    expect(there(EACH)).toHaveLength(4);
    // One alone of its series, or of none, is asked nothing.
    const free = await klass("2031-02-01", { f_series: "s2" });
    await app.loadRows(EACH);
    expect(await app.deleteRow(EACH, free)).toBe(true);
  });

  it.each([
    ["this", 3, "Borrado: Clase"],
    ["following", 2, "Eliminados este evento y los siguientes"],
    ["all", 0, "Serie eliminada"],
  ] as const)(
    "«%s» leaves %i, and one Undo brings back exactly what went",
    async (scope, n, words) => {
      const [, , id] = await classes();
      const { d, app } = await open();
      const before = all();
      const going = app.deleteRow(EACH, id);
      await answered(d, scope);
      expect(await going).toBe(true);
      expect(there(EACH)).toHaveLength(n);
      await until(() => expect(shown(d)).toHaveLength(n));
      expect(d.state.toast?.text).toBe(words);
      undo(app);
      await until(() => expect(all()).toBe(before));
      await until(() => expect(shown(d)).toEqual(DAYS));
    },
  );

  it("several selected are asked about once, and those of no series go with them", async () => {
    const ids = await classes();
    const free = await klass("2031-02-01", { f_series: null, f_series_rule: null });
    const { d, app } = await open();
    const going = app.deleteRows(EACH, [ids[1], ids[3], free]);
    expect(await answered(d, "following")).toMatchObject({ n: 3, title: "", day: null });
    await going;
    expect(said(EACH).map(([x]) => x)).toEqual([DAYS[0]]);
    expect(d.state.toast?.text).toBe("Eventos eliminados");
  });

  it("a cell changed asks: let go it says what it said, for all it reaches them all, and Undo takes it back", async () => {
    const [, id] = await classes();
    const { d, app } = await open();
    const before = all();
    const value = () => d.state.rows[EACH]?.rows.find((r) => r.id === id)?.values.f_starttime;
    void app.editCell(EACH, id, "f_starttime", "09:00");
    expect(value()).toBe("09:00");
    expect(await answered(d, null)).toMatchObject({ kind: "edit", past: false, day: DAYS[1] });
    await until(() => expect(value()).toBe("10:00"));
    expect(all()).toBe(before);
    void app.editCell(EACH, id, "f_starttime", "09:00");
    await answered(d, "this");
    await until(() =>
      expect(said(EACH).map(([, h]) => h)).toEqual(["10:00", "09:00", "10:00", "10:00"]),
    );
    void app.editCell(EACH, id, "f_starttime", "08:00");
    // An hour earlier, each from its own, as in the calendar.
    await answered(d, "following");
    await until(() =>
      expect(said(EACH).map(([, h]) => h)).toEqual(["10:00", "08:00", "09:00", "09:00"]),
    );
    await until(() => expect(d.state.toast?.text).toBe("Has cambiado «Inicio» en 3 eventos"));
    undo(app);
    await until(() =>
      expect(said(EACH).map(([, h]) => h)).toEqual(["10:00", "09:00", "10:00", "10:00"]),
    );
  });

  it("its box, and what is undone, ask nothing", async () => {
    const [, id] = await classes();
    const { d, app } = await open();
    await app.editCell(EACH, id, "f_completed", true);
    expect(d.state.seriesAsk).toBeNull();
    expect(w.store.get(id).entity.values.f_completed).toBe(true);
    app.undoStep();
    await until(() => expect(w.store.get(id).entity.values.f_completed ?? false).toBe(false));
    expect(d.state.seriesAsk).toBeNull();
  });

  it("changed elsewhere while it was asked: the row says what it has, and what was typed is kept in the notice", async () => {
    const [, id] = await classes();
    const { d, app } = await open();
    void app.editCell(EACH, id, "f_starttime", "09:00");
    await until(() => expect(d.state.seriesAsk).toBeTruthy());
    await w.call("PUT", `data/rows/${id}`, { values: { f_starttime: "12:00" } });
    d.state.seriesAsk?.answer("all");
    await until(() => expect(d.state.held).toMatchObject([{ typed: "09:00", now: "12:00" }]));
    expect(said(EACH).map(([, h]) => h)).toEqual(["10:00", "12:00", "10:00", "10:00"]);
  });

  it("the same value again asks nothing", async () => {
    const [, id] = await classes();
    const { d, app } = await open();
    await app.editCell(EACH, id, "f_starttime", "10:00");
    expect(d.state.seriesAsk).toBeNull();
    expect(d.asked.filter((x) => /data\/(rows|series)/.test(x) && !x.startsWith("GET"))).toEqual(
      [],
    );
  });

  it("on its page, what is changed for that one alone has its «Deshacer», and so has what is put back", async () => {
    const [, id] = await classes();
    const { d, app } = await open();
    const hours = () => said(EACH).map(([, h]) => h);
    await app.openRowById(id, EACH);
    const field = d.state.dataTypes
      ?.find((x) => x.id === EACH)
      ?.fields.find((f) => f.id === "f_aula");
    if (!field) throw new Error("no column");
    app.changeProp(EACH, id, field, "B2");
    await answered(d, "this");
    await until(() =>
      expect(said(EACH, "f_aula").map(([, x]) => x ?? "")).toEqual(["", "B2", "", ""]),
    );
    await until(() => expect(d.state.toast?.action).toBeTruthy());
    undo(app);
    await until(() => expect(said(EACH, "f_aula").every(([, x]) => !x)).toBe(true));
    expect(hours()).toEqual(["10:00", "10:00", "10:00", "10:00"]);
    // An hour of its history, back in that one: «Deshacer» asks nothing again.
    await w.call("PUT", `data/rows/${id}`, { values: { f_starttime: "12:00" } });
    const seq = w.store.version();
    await app.openRowById(id, EACH);
    await until(() => expect(d.state.row?.values.f_starttime).toBe("12:00"));
    const back = app.putBack(EACH, id, seq, "f_starttime");
    await answered(d, "this");
    expect(await back).toBe(true);
    await until(() => expect(hours()).toEqual(["10:00", "10:00", "10:00", "10:00"]));
    undo(app);
    await until(() => expect(hours()).toEqual(["10:00", "12:00", "10:00", "10:00"]));
    expect(d.state.seriesAsk).toBeNull();
  });

  it("closed with the question open, nothing was changed; with the request on its way, it is done once", async () => {
    const [, id] = await classes();
    const { d, app } = await open();
    const before = all();
    void app.editCell(EACH, id, "f_starttime", "09:00");
    await until(() => expect(d.state.seriesAsk).toBeTruthy());
    d.close();
    const again = await open("up", d);
    expect(d.state.seriesAsk).toBeNull();
    expect(all()).toBe(before);
    expect(shown(d)).toEqual(DAYS);
    d.net = (m, path) => (m === "POST" && path.startsWith("api/data/series") ? "late" : "up");
    void again.app.deleteRow(EACH, id).catch(() => false);
    await answered(d, "following");
    await until(() => expect(d.slow).toBeGreaterThan(0));
    d.close();
    await d.deliver();
    d.net = "up";
    await open("up", d);
    await until(() => expect(shown(d)).toEqual([DAYS[0]]));
    expect(said(EACH).map(([x]) => x)).toEqual([DAYS[0]]);
  });

  it("refused by the server, nothing changes and it is said", async () => {
    const [, id] = await classes();
    const { d, app } = await open();
    d.fails = (_, path) => path.startsWith("api/data/series") && "before";
    const going = app.deleteRow(EACH, id);
    await answered(d, "all");
    expect(await going).toBe(false);
    expect(there(EACH)).toHaveLength(4);
    expect(d.state.toast?.text).toBeTruthy();
    expect(shown(d)).toEqual(DAYS);
  });
});

describe("D-143 · a series in one row", () => {
  it("«this» is its first day, or the one opened in «Hoy»; the row goes on", async () => {
    const id = await yoga();
    const { d, app } = await open();
    const before = all();
    void app.deleteRow(ONE, id);
    expect(await answered(d, "this")).toMatchObject({ past: false, day: DAYS[0] });
    await until(() => expect(said(ONE).map(([x]) => x)).toEqual([DAYS[1]]));
    await until(() => expect(shown(d, ONE)).toEqual([DAYS[1]]));
    undo(app);
    await until(() => expect(all()).toBe(before));
    await app.openRowById(id, ONE, DAYS[2]);
    void app.deleteRow(ONE, id);
    expect(await answered(d, "this")).toMatchObject({ day: DAYS[2] });
    await until(() => expect(there(ONE)).toMatchObject([{ f_date: DAYS[0], f_sin: [DAYS[2]] }]));
  });

  it("a day opened while a change or its «Deshacer» is on its way is the one asked about, and the one that goes", async () => {
    const id = await yoga();
    const { d, app } = await open();
    const before = all();
    void app.deleteRow(ONE, id);
    // Opened before the server answers: what was done to the series says nothing of this one.
    await answered(d, "this");
    await app.openRowById(id, ONE, DAYS[2]);
    await until(() => expect(shown(d, ONE)).toEqual([DAYS[1]]));
    expect(d.state.view).toMatchObject({ id, day: DAYS[2] });
    undo(app);
    await app.openRowById(id, ONE, DAYS[3]);
    await until(() => expect(shown(d, ONE)).toEqual([DAYS[0]]));
    expect(all()).toBe(before);
    void app.deleteRow(ONE, id);
    expect(await answered(d, "this")).toMatchObject({ day: DAYS[3] });
    await until(() => expect(there(ONE)).toMatchObject([{ f_date: DAYS[0], f_sin: [DAYS[3]] }]));
  });

  it("a day changed is a row of its own, and Undo leaves only the series", async () => {
    const id = await yoga();
    const { d, app } = await open();
    const before = all();
    void app.editCell(ONE, id, "f_title", "Yoga fuera");
    await answered(d, "this");
    await until(() =>
      expect(said(ONE, "f_title")).toEqual([
        [DAYS[0], "Yoga fuera"],
        [DAYS[1], "Yoga"],
      ]),
    );
    await until(() => expect(shown(d, ONE)).toEqual([DAYS[0], DAYS[1]]));
    undo(app);
    await until(() => expect(all()).toBe(before));
  });
});

describe("D-143 · without network", () => {
  const away: [string, (d: Device) => Net | ((m: string, path: string) => Net)][] = [
    ["none", () => "down"],
    ["the answer lost", (d) => (m) => (m === "POST" && d.asked.length ? "lost" : "down")],
  ];
  it.each(away)("(%s) each scope is done here, and once on the server", async (how, net) => {
    for (const [scope, n] of [
      ["following", 2],
      ["all", 0],
    ] as const) {
      const [, , id] = await classes();
      const { d, app } = await open(how === "none" ? "down" : "up", w.device(`portatil-${scope}`));
      d.net = net(d);
      const going = app.deleteRow(EACH, id);
      await answered(d, scope);
      expect(await going).toBe(true);
      await until(() => expect(shown(d)).toHaveLength(n));
      await back(d);
      await until(() => expect(there(EACH)).toHaveLength(n));
      if (n)
        expect(new Set(there(EACH).map((v) => v.f_series_rule))).toEqual(
          new Set([`${RULE};UNTIL=${DAYS[1]}`]),
        );
      expect(d.state.held).toEqual([]);
      for (const e of w.store.list(EACH)) w.store.remove(e.entity.id, { actor: "user" });
    }
  });

  it("deleted and taken back with network, and deleted again without it before the copy caught up: it goes", async () => {
    const [, id] = await classes();
    const { d, app } = await open();
    void app.deleteRow(EACH, id);
    await answered(d, "following");
    await until(() => expect(there(EACH)).toHaveLength(1));
    await until(() => expect(shown(d)).toEqual([DAYS[0]]));
    undo(app);
    await until(() => expect(there(EACH)).toHaveLength(4));
    d.net = "down";
    await app.loadRows(EACH);
    await until(() => expect(d.state.lost).toBe(true));
    // The copy says it is there, though it had only heard it go.
    expect(shown(d)).toEqual(DAYS);
    void app.deleteRow(EACH, id);
    await answered(d, "following");
    await until(() => expect(shown(d)).toEqual([DAYS[0]]));
    await back(d);
    await until(() => expect(said(EACH).map(([x]) => x)).toEqual([DAYS[0]]));
  });

  it("Undo before the network is back leaves everything as it was, there and here", async () => {
    const [, id] = await classes();
    await yoga();
    const { d, app } = await open("down");
    const before = all();
    void app.deleteRow(EACH, id);
    await answered(d, "following");
    await until(() => expect(shown(d)).toEqual([DAYS[0]]));
    undo(app);
    await until(() => expect(shown(d)).toEqual(DAYS));
    await back(d);
    expect(all()).toBe(before);
  });

  it("and Undo with the deletion done on the server and its answer lost", async () => {
    const [, id] = await classes();
    const { d, app } = await open();
    const before = all();
    d.net = (m) => (m === "POST" ? "lost" : "down");
    void app.deleteRow(EACH, id);
    await answered(d, "following");
    await until(() => expect(shown(d)).toEqual([DAYS[0]]));
    expect(there(EACH)).toHaveLength(1);
    d.net = "up";
    await until(() => expect(d.state.lost).toBe(false));
    undo(app);
    await until(() => expect(shown(d)).toEqual(DAYS));
    await back(d);
    await until(() => expect(all()).toBe(before));
  });

  it("a change for all, and a day set apart of a series in one row, arrive as they were made", async () => {
    const [, id] = await classes();
    const one = await yoga();
    const { d, app } = await open("down");
    void app.editCell(EACH, id, "f_date", "2031-01-10");
    await answered(d, "all");
    const moved = DAYS.map(
      (x) => `${x.slice(0, 8)}${String(Number(x.slice(8)) + 1).padStart(2, "0")}`,
    );
    await until(() => expect(shown(d)).toEqual(moved));
    void app.editCell(ONE, one, "f_title", "Yoga fuera");
    await answered(d, "this");
    await until(() => expect(shown(d, ONE)).toEqual([DAYS[0], DAYS[1]]));
    await back(d);
    await until(() => expect(said(EACH).map(([x]) => x)).toEqual(moved));
    expect(new Set(there(EACH).map((v) => v.f_series_rule))).toEqual(
      new Set(["FREQ=WEEKLY;BYDAY=FR"]),
    );
    await until(() =>
      expect(said(ONE, "f_title")).toEqual([
        [DAYS[0], "Yoga fuera"],
        [DAYS[1], "Yoga"],
      ]),
    );
  });

  it("the ones the server made meanwhile, that this device never saw, go too", async () => {
    const [, id, , last] = await classes();
    const { d, app } = await open("down");
    const { values } = w.store.get(last).entity;
    const label = w.byAutomation;
    w.store.create(
      EACH,
      Object.fromEntries(
        Object.entries({ ...values, f_date: "2031-01-30" })
          .filter(([, value]) => value !== null)
          .map(([f, value]) => [f, { value, label }]),
      ),
      { actor: "user", device: "server" },
    );
    void app.deleteRow(EACH, id);
    await answered(d, "following");
    await until(() => expect(shown(d)).toEqual([DAYS[0]]));
    await back(d);
    await until(() => expect(said(EACH).map(([x]) => x)).toEqual([DAYS[0]]));
  });

  it("a «Deshacer» that did not get there is asked again, and brings all back", async () => {
    for (const lost of ["down", "lost"] as const) {
      const [, id] = await classes();
      const { d, app } = await open("up", w.device(`portatil-${lost}`));
      const before = all();
      void app.deleteRow(EACH, id);
      await answered(d, "following");
      await until(() => expect(shown(d)).toEqual([DAYS[0]]));
      d.net = (_, path) => (path.includes("audit/undo") ? lost : "down");
      undo(app);
      await until(() => expect(d.asked.some((x) => x.includes("audit/undo"))).toBe(true));
      await until(() => expect(d.state.lost).toBe(true));
      await back(d);
      await until(() => expect(d.state.lost).toBe(false));
      if (lost === "down") app.undoStep();
      await until(() => expect(all()).toBe(before));
      await app.loadRows(EACH);
      await until(() => expect(shown(d)).toEqual(DAYS));
      for (const e of w.store.list(EACH)) w.store.remove(e.entity.id, { actor: "user" });
    }
  });

  it("a series kept in two collections changes in both, and what one has no column for is not sent to it", async () => {
    const [, id] = await classes();
    await make("t_taller", {
      f_title: "Clase",
      f_date: "2031-01-30",
      f_starttime: "10:00",
      f_series: "s1",
      f_series_rule: RULE,
    });
    const { d, app } = await open("down");
    void app.editCell(EACH, id, "f_aula", "B2");
    await answered(d, "all");
    await until(() => expect(d.state.toast?.text).toBe("Has cambiado «aula» en 4 eventos"));
    void app.editCell(EACH, id, "f_starttime", "09:00");
    await answered(d, "all");
    await until(() => expect(d.state.toast?.text).toBe("Has cambiado «Inicio» en 5 eventos"));
    await back(d);
    await until(() => expect(said("t_taller")).toEqual([["2031-01-30", "09:00"]]));
    expect(new Set(said(EACH).map(([, h]) => h))).toEqual(new Set(["09:00"]));
    expect(new Set(said(EACH, "f_aula").map(([, x]) => x))).toEqual(new Set(["B2"]));
    expect(d.state.held).toEqual([]);
  });

  it("a late request does nothing once it was done another way", async () => {
    const [, id] = await classes();
    const one = await yoga();
    const { d, app } = await open();
    d.net = (m, path) => (m === "POST" && path.startsWith("api/data/series") ? "late" : "down");
    void app.deleteRow(EACH, id);
    await answered(d, "following");
    await until(() => expect(shown(d)).toEqual([DAYS[0]]));
    void app.deleteRow(ONE, one);
    await answered(d, "this");
    await until(() => expect(shown(d, ONE)).toEqual([DAYS[1]]));
    await back(d);
    await until(() => expect(there(EACH)).toHaveLength(1));
    const after = all();
    await d.deliver();
    expect(all()).toBe(after);
  });
});
