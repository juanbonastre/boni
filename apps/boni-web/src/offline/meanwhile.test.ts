/**
 * What the device keeps shown while a slow server's answer comes, and that answer taking its place (docs/datos.md §11,
 * DT-52): the app's real store against the real server, whose answers wait until the test says.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Any, type App, type Device, until, type World, world } from "./devices.test-util.ts";

let w: World;
beforeEach(async () => {
  w = await world();
});
afterEach(() => w.end());

const f = (key: string) => w.F[key] as string;
const now = (id: string) => w.store.get(id);
const titled = async (title: string, more: Record<string, unknown> = {}, body?: string) => {
  const values = { [f("titulo")]: title, ...more };
  const made = await w.call("POST", `data/types/${w.T}/rows`, { values });
  const id = made.body.row.id as string;
  if (body !== undefined) await w.call("PUT", `data/rows/${id}`, { body });
  return id;
};
const edit = (id: string, change: object) => w.call("PUT", `data/rows/${id}`, change);
const shown = (d: Device) => d.state.rows[w.T]?.rows ?? [];
const titles = (d: Device) => shown(d).map((r) => r.values[f("titulo")]);
const said = (d: Device) => (d.state.rowDoc?.spec.blocks ?? []).map((b: Any) => b.text);
const lines = (id: string) => (now(id)?.entity.body ?? "").trim().split(/\n{2,}/);
const write = (app: App, ...texts: string[]) => {
  const was = app.useStore.getState().rowDoc?.spec.blocks ?? [];
  app.setPageBlocks(
    texts.map((text, i) => ({ id: was[i]?.id ?? `nuevo${i}`, type: "text" as const, text })),
  );
};
/** A device with its copy, opened again with nothing on the screen: from here on what it reads is slow to come. */
async function slow(d: Device): Promise<App> {
  await d.open();
  await d.copied();
  const app = await d.open();
  await until(() => expect(app.offlineCopy.keeps()).toBe(true));
  d.holds = (method) => method === "GET";
  return app;
}
/** A page of his with `texts`. */
const page = async (title: string, ...texts: string[]) => {
  const { id } = (await w.call("POST", "pages", { title })).body.page;
  const { version, spec } = (await w.call("GET", `pages/${id}`)).body.page;
  const blocks = texts.map((text, i) => ({ id: `b${i}`, type: "text", text }));
  const saved = await w.call("PUT", `pages/${id}`, { version, spec: { ...spec, blocks } });
  expect(saved.status).toBe(200);
  return id as string;
};

describe("D-110 · with network, what is kept shows while the server's comes", () => {
  it("DT-52 · a collection is on the screen before the server answers, and what it answers takes its place", async () => {
    const [one, two] = [await titled("Una"), await titled("Dos")];
    const d = w.device("portatil");
    const app = await slow(d);
    // Both changed since, with nothing on this device that knows.
    d.net = "down";
    await edit(one, { values: { [f("titulo")]: "Una, cambiada" } });
    await w.call("DELETE", `data/rows/${two}`);
    d.net = "up";
    const read = app.loadRows(w.T);
    await until(() => expect(titles(d).sort()).toEqual(["Dos", "Una"]));
    // It says nothing of being kept: the server is there.
    expect(d.state.fromCopy).toEqual({});
    d.arrive();
    await read;
    expect(titles(d)).toEqual(["Una, cambiada"]);
    expect(d.state.toast).toBeNull();
  });

  it("DT-52 · a server that answers at once is the only one read, and a device that keeps nothing waits for it", async () => {
    await titled("Una");
    const d = w.device("portatil");
    const app = await slow(d);
    d.holds = null;
    const seen: unknown[] = [];
    app.useStore.subscribe((s, was) => s.rows !== was.rows && seen.push(s.rows[w.T]?.rows.length));
    // «At once» is before the app's wait for it ends, which a slow machine made shorter than a real answer (40 ms, CI,
    // 2026-12-26): here it ends when the server has answered.
    const real = globalThis.setTimeout;
    const over: (() => unknown)[] = [];
    const timers = vi
      .spyOn(globalThis, "setTimeout")
      .mockImplementation(((then: () => unknown, ms?: number) =>
        ms === app.MEANWHILE_MS ? over.push(then) : real(then, ms)) as typeof setTimeout);
    try {
      await app.loadRows(w.T);
    } finally {
      timers.mockRestore();
    }
    // The start's own page may still be on its way, with a wait of its own.
    expect(over.length).toBeGreaterThan(0);
    await Promise.all(over.map((end) => end()));
    expect(seen).toEqual([1]);
    await app.offlineCopy.switchOn(false);
    app.useStore.setState({ rows: {} });
    d.holds = (method) => method === "GET";
    const read = app.loadRows(w.T);
    await new Promise((r) => setTimeout(r, 150));
    expect(shown(d)).toEqual([]);
    d.arrive();
    await read;
    expect(titles(d)).toEqual(["Una"]);
  });

  it("DT-52 · what is changed, made and deleted in the table meanwhile stays when an answer of before comes", async () => {
    const [one, two, three] = [await titled("Una"), await titled("Dos"), await titled("Tres")];
    const d = w.device("portatil");
    const app = await slow(d);
    const read = app.loadRows(w.T);
    await until(() => expect(shown(d)).toHaveLength(3));
    await app.editRowValue(w.T, one, f("lugar"), "Horno");
    await app.deleteRows(w.T, [two]);
    const made = await app.addRow(w.T, { [f("titulo")]: "Nueva" });
    // The server read them before all of that.
    d.arrive();
    await read;
    expect(
      shown(d)
        .map((r) => r.id)
        .sort(),
    ).toEqual([one, three, made?.id].sort());
    expect(shown(d).find((r) => r.id === one)?.values[f("lugar")]).toBe("Horno");
    expect(now(one)?.entity.values[f("lugar")]).toBe("Horno");
  });

  it("DT-52 · a note opens at once, and a change made elsewhere comes in with the server's", async () => {
    const id = await titled("Una", { [f("lugar")]: "Casa" }, "Primera línea.");
    const d = w.device("portatil");
    const app = await slow(d);
    d.net = "down";
    await edit(id, { body: "Primera línea, cambiada.", values: { [f("lugar")]: "Horno" } });
    d.net = "up";
    const read = app.openRow(w.T, id);
    await until(() => expect(said(d)).toEqual(["Primera línea."]));
    expect(d.state.row?.values[f("lugar")]).toBe("Casa");
    d.arrive();
    await read;
    expect(said(d)).toEqual(["Primera línea, cambiada."]);
    expect(d.state.row?.values[f("lugar")]).toBe("Horno");
    expect(d.state.fromCopy).toEqual({});
  });

  it("DT-52 · what is typed in the note before the server answers is not lost, nor what was written elsewhere", async () => {
    const id = await titled("Una", {}, "Primera.\n\nSegunda.");
    const d = w.device("portatil");
    const app = await slow(d);
    d.net = "down";
    await edit(id, { body: "Primera.\n\nSegunda, de otro." });
    d.net = "up";
    const read = app.openRow(w.T, id);
    await until(() => expect(said(d)).toEqual(["Primera.", "Segunda."]));
    write(app, "Primera, de aquí.", "Segunda.");
    d.arrive();
    await read;
    // The word being typed is where it was.
    expect(said(d)[0]).toBe("Primera, de aquí.");
    await app.flushRowBody();
    await until(() => expect(lines(id)).toEqual(["Primera, de aquí.", "Segunda, de otro."]));
    await until(() => expect(said(d)).toEqual(["Primera, de aquí.", "Segunda, de otro."]));
  });

  it("DT-52 · typed and already saved when the old answer comes: the screen does not go back", async () => {
    const id = await titled("Una", { [f("lugar")]: "Casa" }, "Primera.");
    const d = w.device("portatil");
    const app = await slow(d);
    const read = app.openRow(w.T, id);
    await until(() => expect(said(d)).toEqual(["Primera."]));
    write(app, "Primera, y más.");
    await app.flushRowBody();
    await app.editRowValue(w.T, id, f("lugar"), "Horno");
    expect(lines(id)).toEqual(["Primera, y más."]);
    const was: unknown[] = [];
    const stop = app.useStore.subscribe(() =>
      was.push(`${said(d)} ${d.state.row?.values[f("lugar")]}`),
    );
    d.arrive();
    await read;
    stop();
    expect(new Set(was)).toEqual(new Set(["Primera, y más. Horno"]));
  });

  it("DT-52 · a note deleted elsewhere closes when the server says so, and with something typed it stays with its notice", async () => {
    const [one, two] = [await titled("Una", {}, "Texto."), await titled("Dos", {}, "Texto.")];
    const d = w.device("portatil");
    const app = await slow(d);
    // The copy stays as it was all along: brought up to date in between, it would show the second one as it is now.
    d.fails = (_, path) => /data\/copy/.test(path);
    d.net = "down";
    for (const id of [one, two]) await w.call("DELETE", `data/rows/${id}`);
    d.net = "up";
    let read = app.openRow(w.T, two);
    await until(() => expect(said(d)).toEqual(["Texto."]));
    write(app, "Texto, y más.");
    d.arrive();
    await read;
    expect(d.state.view).toMatchObject({ kind: "row", id: two });
    expect(said(d)).toEqual(["Texto, y más."]);
    await until(() => expect(d.state.held).toMatchObject([{ kind: "row", id: two, away: true }]));
    d.holds = (method) => method === "GET";
    read = app.openRow(w.T, one);
    await until(() => expect(said(d)).toEqual(["Texto."]));
    d.arrive();
    await read;
    expect(d.state.view).not.toMatchObject({ kind: "row", id: one });
  });

  it("DT-52 · a page opens at once, and what is typed in it is joined with what changed elsewhere", async () => {
    const id = await page("Plan", "Primera.", "Segunda.");
    const d = w.device("portatil");
    const app = await slow(d);
    d.net = "down";
    const at = (await w.call("GET", `pages/${id}`)).body.page;
    const blocks = [at.spec.blocks[0], { ...at.spec.blocks[1], text: "Segunda, de otro." }];
    await w.call("PUT", `pages/${id}`, { version: at.version, spec: { ...at.spec, blocks } });
    d.net = "up";
    const texts = () => (d.state.page?.spec.blocks ?? []).map((b: Any) => b.text);
    const read = app.openPage(id);
    await until(() => expect(texts()).toEqual(["Primera.", "Segunda."]));
    const { spec } = d.state.page as Any;
    app.setPageBlocks([{ ...spec.blocks[0], text: "Primera, de aquí." }, spec.blocks[1]]);
    d.arrive();
    await read;
    expect(texts()).toEqual(["Primera, de aquí.", "Segunda, de otro."]);
    await until(async () => {
      const saved = (await w.call("GET", `pages/${id}`)).body.page.spec.blocks;
      expect(saved.map((b: Any) => b.text)).toEqual(["Primera, de aquí.", "Segunda, de otro."]);
    });
    expect(d.state.fromCopy).toEqual({});
  });

  it("DT-52 · a server that never answers leaves what was shown, and then it says that it is kept", async () => {
    const id = await titled("Una", {}, "Texto.");
    const d = w.device("portatil");
    const app = await slow(d);
    // Asked with nobody there, which takes a while to be known.
    d.net = "down";
    const read = app.openRow(w.T, id);
    await until(() => expect(said(d)).toEqual(["Texto."]));
    expect(d.state.fromCopy).toEqual({});
    write(app, "Texto, y más.");
    d.arrive();
    await read;
    expect(said(d)).toEqual(["Texto, y más."]);
    expect(Object.keys(d.state.fromCopy)).toContain(`row:${id}`);
    d.net = "up";
    d.tick();
    await until(() => expect(lines(id)).toEqual(["Texto, y más."]));
  });

  it("DT-52 · typed over what is kept and closed before the server answers: opened again it is there, and it arrives", async () => {
    const id = await titled("Una", {}, "Texto.");
    const d = w.device("portatil");
    const app = await slow(d);
    void app.openRow(w.T, id);
    await until(() => expect(said(d)).toEqual(["Texto."]));
    write(app, "Texto, y más.");
    d.net = "down";
    void app.flushRowBody();
    await until(() => expect(d.waits()).toHaveLength(1));
    d.close();
    d.holds = null;
    d.net = "up";
    const again = await d.open();
    await until(() => expect(lines(id)).toEqual(["Texto, y más."]));
    await again.openRow(w.T, id);
    expect(said(d)).toEqual(["Texto, y más."]);
  });

  it("DT-52 · a property changed, or a letter typed and taken back, before the server answers: its newer text comes in all the same", async () => {
    const [one, two] = [await titled("Una", {}, "Vieja."), await titled("Dos", {}, "Vieja.")];
    const d = w.device("portatil");
    const app = await slow(d);
    // The copy stays as it was all along: brought up to date in between, it would show the second one as it is now.
    d.fails = (_, path) => /data\/copy/.test(path);
    d.net = "down";
    for (const id of [one, two]) await edit(id, { body: "Nueva." });
    d.net = "up";
    void app.openRow(w.T, one);
    await until(() => expect(said(d)).toEqual(["Vieja."]));
    // The change is on its way as the answer comes.
    d.holds = () => true;
    const change = app.editRowValue(w.T, one, f("lugar"), "Horno");
    await until(() => expect(d.asked.includes(`PUT api/data/rows/${one}`)).toBe(true));
    d.arrive();
    await change;
    await until(() => expect(said(d)).toEqual(["Nueva."]));
    expect(d.state.row?.values[f("lugar")]).toBe("Horno");
    d.holds = (method) => method === "GET";
    const read = app.openRow(w.T, two);
    await until(() => expect(said(d)).toEqual(["Vieja."]));
    write(app, "Vieja.x");
    write(app, "Vieja.");
    d.arrive();
    await read;
    await app.flushRowBody();
    await until(() => expect(said(d)).toEqual(["Nueva."]));
    expect(lines(two)).toEqual(["Nueva."]);
  });

  it("DT-52 · a row opened beside its table and put in full before the server answers: the answer finds it", async () => {
    const id = await titled("Una", {}, "Vieja.");
    const d = w.device("portatil");
    const app = await slow(d);
    d.net = "down";
    await edit(id, { body: "Nueva." });
    d.net = "up";
    const read = app.openRowBeside(w.T, id);
    await until(() => expect(d.state.side?.row?.body?.trim()).toBe("Vieja."));
    app.openSideWhole();
    expect(d.state.side).toBeNull();
    d.arrive();
    await read;
    expect(said(d)).toEqual(["Nueva."]);
  });

  it("DT-52 · with a server that is there and fails, nothing kept is passed off as what there is: a table, a note, a page", async () => {
    const id = await titled("Una", {}, "Texto.");
    // The one the app starts on, and another it has not read.
    await page("Inicio", "Otra.");
    const plan = await page("Plan", "Primera.");
    const d = w.device("portatil");
    const app = await slow(d);
    d.fails = (method) => method === "GET";
    let read: Promise<unknown> = app.loadRows(w.T);
    await until(() => expect(shown(d)).toHaveLength(1));
    // Under a cell being written in it waits.
    const cell = document.body.appendChild(document.createElement("input"));
    cell.className = "db-input";
    cell.focus();
    const hold = d.holds;
    d.arrive();
    await new Promise((r) => setTimeout(r, 300));
    expect(shown(d)).toHaveLength(1);
    cell.remove();
    await read;
    expect(d.state.rows[w.T]).toBeUndefined();
    expect(d.state.notLoaded[`rows:${w.T}`]).toBeTruthy();
    d.holds = hold;
    read = app.openRow(w.T, id);
    await until(() => expect(said(d)).toEqual(["Texto."]));
    d.arrive();
    await read;
    expect(d.state.row).toBeNull();
    expect(d.state.notLoaded[`row:${id}`]).toBeTruthy();
    d.holds = hold;
    read = app.openPage(plan);
    await until(() => expect(d.state.page?.id).toBe(plan));
    d.arrive();
    await read;
    expect(d.state.page).toBeNull();
    expect(d.state.notLoaded[`page:${plan}`]).toBeTruthy();
    // With something written in it, it stays, and it says why.
    d.holds = hold;
    read = app.openRow(w.T, id);
    await until(() => expect(said(d)).toEqual(["Texto."]));
    write(app, "Texto, y más.");
    d.arrive();
    await read;
    expect(said(d)).toEqual(["Texto, y más."]);
    expect(d.state.toast).not.toBeNull();
    await app.flushRowBody();
    await until(() => expect(lines(id)).toEqual(["Texto, y más."]));
  });

  it("DT-52 · Undo after the server's answer takes back what was changed over what is kept, and nothing else", async () => {
    const id = await titled("Una", { [f("lugar")]: "Casa" }, "Texto.");
    const d = w.device("portatil");
    const app = await slow(d);
    d.net = "down";
    await edit(id, { body: "Texto, de otro." });
    d.net = "up";
    const read = app.openRow(w.T, id);
    await until(() => expect(said(d)).toEqual(["Texto."]));
    await app.editRowValue(w.T, id, f("lugar"), "Horno");
    d.arrive();
    await read;
    await until(() => expect(said(d)).toEqual(["Texto, de otro."]));
    app.undoStep();
    await until(() => expect(now(id)?.entity.values[f("lugar")]).toBe("Casa"));
    await until(() => expect(d.state.row?.values[f("lugar")]).toBe("Casa"));
    expect(lines(id)).toEqual(["Texto, de otro."]);
  });

  it("DT-52 · a page's table shows from what is kept, leaves with an error, and is then the server's", async () => {
    const [one, two] = [await titled("Una"), await titled("Dos")];
    const d = w.device("portatil");
    const app = await slow(d);
    const reads = (method: string) => method !== "PUT";
    d.net = "down";
    await w.call("DELETE", `data/rows/${two}`);
    d.net = "up";
    d.holds = reads;
    d.fails = reads;
    const table = () => d.state.tables.t1?.rows.map((r: Any) => r.id).sort() ?? [];
    let read = app.loadTableRows("t1", w.T, [], []);
    await until(() => expect(table()).toEqual([one, two].sort()));
    d.arrive();
    await read;
    expect(table()).toEqual([]);
    expect(d.state.notLoaded["table:t1"]).toBeTruthy();
    d.holds = reads;
    d.fails = null;
    read = app.loadTableRows("t1", w.T, [], [], true);
    await until(() => expect(table()).toEqual([one, two].sort()));
    d.arrive();
    await read;
    expect(table()).toEqual([one]);
    expect(d.state.notLoaded["table:t1"]).toBeUndefined();
  });

  it("DT-52 · what points to a note shows from what is kept and goes with an error, and a link to one deleted goes back to where he was", async () => {
    const [one, two] = [await titled("Una", {}, "Texto."), await titled("Dos", {}, "Con [[Una]].")];
    const start = await page("Inicio", "Otra.");
    const d = w.device("portatil");
    const app = await slow(d);
    d.fails = (_, path) => /related/.test(path);
    const read = app.openRow(w.T, one);
    await until(() => expect(d.state.related).not.toBeNull());
    d.arrive();
    await read;
    await until(() => expect(d.state.related).toBeNull());
    d.fails = null;
    await app.openPage(start);
    d.net = "down";
    await w.call("DELETE", `data/rows/${two}`);
    d.net = "up";
    d.holds = (method) => method === "GET";
    const link = app.openNoteAt(two);
    await until(() => expect(d.state.row?.id).toBe(two));
    d.arrive();
    await link;
    await until(() => expect(d.state.view).toMatchObject({ kind: "page", id: start }));
    expect(d.state.page?.id).toBe(start);
  });

  it("D-143 · of two links to the same event of a series, the second's day counts, though the first has not come (task 406)", async () => {
    const id = await titled("Yoga");
    const d = w.device("portatil");
    const app = await slow(d);
    for (const day of ["2031-01-09", "2031-01-16"]) app.navigate(`note:${id}@${day}`);
    await until(() => expect(d.state.view).toMatchObject({ kind: "row", id, day: "2031-01-16" }));
    d.arrive();
    await until(() =>
      expect(d.state.view).toMatchObject({ kind: "row", type: w.T, id, day: "2031-01-16" }),
    );
    // One that says no day, or one that is no day, has none of the last.
    for (const last of [`note:${id}`, `note:${id}@2031-99-99`]) {
      app.navigate(`note:${id}@2031-01-16`);
      app.navigate(last);
      await until(() => expect(d.state.view).toMatchObject({ kind: "row", type: w.T, id }));
      expect(d.state.view).not.toHaveProperty("day", "2031-01-16");
    }
    // One to a note that is not there goes back to the day he had.
    app.navigate(`note:${id}@2031-01-16`);
    await until(() => expect(d.state.view).toMatchObject({ type: w.T, id, day: "2031-01-16" }));
    app.navigate("note:e_no");
    await until(() => expect(d.state.view).toMatchObject({ id: "e_no" }));
    await until(() => expect(d.state.view).toMatchObject({ type: w.T, id, day: "2031-01-16" }));
  });

  it("a row of a collection of thousands deleted and brought back is where it was, as in a small one (task 329)", async () => {
    const ids: string[] = [];
    for (let i = 0; i < 2_010; i++) ids.push(await titled(`Una ${i}`));
    const d = w.device("portatil");
    const app = await d.open();
    await app.loadRows(w.T, true);
    await until(() => expect(d.state.rows[w.T]?.left).toBeUndefined());
    const was = titles(d);
    expect(was).toHaveLength(2_010);
    // One edited keeps its place on the screen, the server's first now.
    await app.editCell(w.T, ids[3] as string, f("titulo"), "Editada");
    was[was.indexOf("Una 3")] = "Editada";
    expect(titles(d)).toEqual(was);
    // The first, one in the first part, the one above the edited one, that one too, and the last.
    const some = [ids[2_009], ids[1_500], ids[4], ids[3], ids[0]] as string[];
    await app.deleteRows(w.T, some);
    expect(titles(d)).toHaveLength(2_005);
    d.state.toast?.action?.run();
    await until(() => expect(titles(d)).toHaveLength(2_010));
    await until(() => expect(d.state.rows[w.T]?.left).toBeUndefined());
    expect(titles(d)).toEqual(was);
  }, 60_000);

  it("DT-52 · of a collection of thousands whose second part does not come, what is kept of it counts as missing", async () => {
    const first = await titled("La primera");
    for (let i = 0; i < 2_100; i++) await titled(`Una ${i}`);
    const d = w.device("portatil");
    const app = await slow(d);
    d.net = "down";
    await w.call("DELETE", `data/rows/${first}`);
    d.net = "up";
    d.fails = (_, path) => /after=/.test(path);
    const read = app.loadRows(w.T, true);
    await until(() => expect(shown(d)).toHaveLength(2_101));
    d.arrive();
    await read;
    await until(() => expect(d.state.rows[w.T]?.left).toMatchObject({ n: 100, loading: false }));
    expect(shown(d)).toHaveLength(2_000);
    d.fails = null;
    await app.loadRest(w.T);
    expect(shown(d)).toHaveLength(2_100);
    expect(shown(d).some((r) => r.id === first)).toBe(false);
    expect(d.state.rows[w.T]?.left).toBeUndefined();
  }, 60_000);

  it("DT-52 · asked again before the server answers, a table goes on being what is kept, and leaves with an error", async () => {
    await titled("Una");
    const d = w.device("portatil");
    const app = await slow(d);
    d.fails = (method) => method === "GET";
    const first = app.loadRows(w.T);
    await until(() => expect(shown(d)).toHaveLength(1));
    const again = app.loadRows(w.T);
    d.arrive();
    await Promise.all([first, again]);
    expect(d.state.rows[w.T]).toBeUndefined();
    expect(d.state.notLoaded[`rows:${w.T}`]).toBeTruthy();
  });

  it("DT-52 · read again because it changed, the note's first answer, older, does not take it back", async () => {
    const id = await titled("Una", {}, "Primera.");
    const d = w.device("portatil");
    const app = await slow(d);
    d.holds = null;
    const stop = app.watchRows(w.T);
    await app.loadRows(w.T);
    d.holds = (_, path) => path.endsWith(id);
    const read = app.openRowBeside(w.T, id);
    const text = () => d.state.side?.row?.body?.trim();
    await until(() => expect(text()).toBe("Primera."));
    d.holds = null;
    await edit(id, { body: "Segunda." });
    d.tick();
    await until(() => expect(text()).toBe("Segunda."));
    d.arrive();
    await read;
    expect(text()).toBe("Segunda.");
    stop();
  });

  it("DT-52 · what he wrote is saved and then the reading fails: the note stays under his hands", async () => {
    const id = await titled("Una", {}, "Texto.");
    const d = w.device("portatil");
    const app = await slow(d);
    d.fails = (method) => method === "GET";
    const read = app.openRow(w.T, id);
    await until(() => expect(said(d)).toEqual(["Texto."]));
    write(app, "Texto, y más.");
    await app.flushRowBody();
    expect(lines(id)).toEqual(["Texto, y más."]);
    d.arrive();
    await read;
    expect(said(d)).toEqual(["Texto, y más."]);
    expect(d.state.toast).not.toBeNull();
  });

  it("DT-52 · signed out before it is painted, nothing of the account that left is", async () => {
    await titled("Una");
    const d = w.device("movil");
    const app = await slow(d);
    const read = app.loadRows(w.T);
    d.signedIn("otra");
    await new Promise((r) => setTimeout(r, 200));
    expect(shown(d)).toEqual([]);
    d.arrive();
    await read;
    expect(shown(d)).toEqual([]);
  });

  it("DT-52 · a collection deleted since leaves the screen, with no row of what was kept", async () => {
    const id = await titled("Una");
    const d = w.device("portatil");
    const app = await slow(d);
    d.net = "down";
    await w.call("DELETE", `data/rows/${id}`);
    expect((await w.call("DELETE", `data/types/${w.T}`)).status).toBe(200);
    d.net = "up";
    const read = app.loadRows(w.T);
    await until(() => expect(shown(d)).toHaveLength(1));
    d.arrive();
    await read;
    expect(d.state.rows[w.T]).toBeUndefined();
  });

  it("DT-52 · nothing moves under a cell being written in: what the server has comes once it is left", async () => {
    const [one, two] = [await titled("Una"), await titled("Dos")];
    const d = w.device("portatil");
    const app = await slow(d);
    d.net = "down";
    await edit(two, { values: { [f("titulo")]: "Dos, cambiada" } });
    d.net = "up";
    const read = app.loadRows(w.T);
    await until(() => expect(shown(d)).toHaveLength(2));
    const cell = document.body.appendChild(document.createElement("input"));
    cell.className = "db-input";
    cell.focus();
    d.arrive();
    await new Promise((r) => setTimeout(r, 300));
    expect(titles(d).sort()).toEqual(["Dos", "Una"]);
    await app.editRowValue(w.T, one, f("lugar"), "Horno");
    cell.remove();
    await read;
    expect(titles(d).sort()).toEqual(["Dos, cambiada", "Una"]);
    expect(shown(d).find((r) => r.id === one)?.values[f("lugar")]).toBe("Horno");
  });

  it("DT-52 · a row deleted and brought back before the server answers is there when it does", async () => {
    const [one, two] = [await titled("Una"), await titled("Dos")];
    const d = w.device("portatil");
    const app = await slow(d);
    const read = app.loadRows(w.T);
    await until(() => expect(shown(d)).toHaveLength(2));
    await app.deleteRows(w.T, [one]);
    expect(shown(d).map((r) => r.id)).toEqual([two]);
    app.undoStep();
    await until(() => expect(now(one)?.entity.deleted).toBeUndefined());
    // Its table is asked for again, and that one is slow too.
    const asks = () => d.asked.filter((a) => a.startsWith(`GET api/data/types/${w.T}/rows`)).length;
    await until(() => expect(asks()).toBeGreaterThan(1));
    d.arrive();
    await read;
    await until(() => expect(titles(d).sort()).toEqual(["Dos", "Una"]));
  });

  it("DT-44 · DT-52 · signed out with the answer waiting for a cell to be left: nothing of the account that left is put", async () => {
    await titled("Una");
    for (const fails of [false, true]) {
      const d = w.device(fails ? "movil" : "portatil");
      const app = await slow(d);
      const read = app.loadRows(w.T);
      await until(() => expect(shown(d)).toHaveLength(1));
      const cell = document.body.appendChild(document.createElement("input"));
      cell.className = "db-input";
      cell.focus();
      if (fails) d.fails = (_, path) => path.includes("/rows");
      d.arrive();
      await new Promise((r) => setTimeout(r, 100));
      d.signedIn("otra");
      cell.remove();
      await read;
      expect(d.state.rows).toEqual({});
      expect(d.state.notLoaded[`rows:${w.T}`]).toBeUndefined();
      expect(d.state.toast).toBeNull();
    }
  });

  it("DT-52 · a note this window saw newer than its copy is not shown older when it is opened again", async () => {
    const [one, two] = [await titled("Una", {}, "Vieja."), await titled("Dos", {}, "Otra.")];
    const d = w.device("portatil");
    const app = await slow(d);
    d.fails = (_, path) => /data\/copy/.test(path);
    d.holds = null;
    await edit(one, { body: "Nueva." });
    await app.openRow(w.T, one);
    expect(said(d)).toEqual(["Nueva."]);
    // A change of here goes over the copy's, and says nothing of its text.
    await app.editRowValue(w.T, one, f("lugar"), "Horno");
    await app.openRow(w.T, two);
    const seen: unknown[] = [];
    d.holds = (method) => method === "GET";
    const stop = app.useStore.subscribe((s) => s.row?.id === one && seen.push(s.row.body?.trim()));
    const read = app.openRow(w.T, one);
    await new Promise((r) => setTimeout(r, 150));
    d.arrive();
    await read;
    stop();
    expect(new Set(seen)).toEqual(new Set(["Nueva."]));
  });
});
