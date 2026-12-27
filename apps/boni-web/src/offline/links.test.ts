/**
 * What links records to each other (relations, `[[menciones]]`, «Relacionado»), with the app's real store against the
 * real server: the other end renamed, moved or written elsewhere, and a title of which this device does not have all.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Any, until, type World, world } from "./devices.test-util.ts";

let w: World;
beforeEach(async () => {
  w = await world();
});
afterEach(() => w.end());

const f = (key: string) => w.F[key] as string;
const add = async (type: string, title: string, more: Any = {}): Promise<string> => {
  const { titleField } = w.store.schema().types[type];
  const values = { [titleField]: title, ...more };
  return (await w.call("POST", `data/types/${type}/rows`, { values })).body.row.id;
};
const put = (id: string, values: Any) => w.call("PUT", `data/rows/${id}`, { values });

const f2 = (key: string) =>
  w.store.schema().types.t_evento.fields.find((x: Any) => x.key === key).id as string;
/** The window asks at once what changed, as when it comes to the front. */
const look = () => document.dispatchEvent(new Event("visibilitychange"));

describe("task 334 · links between records", () => {
  it("a record renamed elsewhere has its new name in the open table that points to it", async () => {
    const d = w.device("d");
    const target = await add(w.T, "De antes");
    const other = await add("t_evento", "Un evento");
    const { body } = await w.call("POST", "data/types/t_evento/fields", {
      name: "Tarea",
      type: "relation",
      target: w.T,
    });
    await put(other, { [body.id]: target });
    const app = await d.open();
    await app.loadRows("t_evento");
    const off = app.watchRows("t_evento");
    expect(d.state.rows.t_evento?.titles[target]).toBe("De antes");
    await put(target, { [f("titulo")]: "De ahora" });
    await until(() => {
      look();
      expect(d.state.rows.t_evento?.titles[target]).toBe("De ahora");
    });
    off();
  });

  it("one deleted for good elsewhere loses its name in the open table that points to it", async () => {
    const d = w.device("d");
    const secret = await add(w.T, "Secreta");
    const { body } = await w.call("POST", "data/types/t_evento/fields", {
      name: "Tarea",
      type: "relation",
      target: w.T,
    });
    await add("t_evento", "Un evento", { [body.id]: secret });
    const app = await d.open();
    await app.loadRows("t_evento");
    const off = app.watchRows("t_evento");
    expect(d.state.rows.t_evento?.titles[secret]).toBe("Secreta");
    w.store.remove(secret, { actor: "user" });
    w.store.purge([secret], { actor: "user" });
    await until(() => {
      look();
      expect(d.state.rows.t_evento?.titles[secret]).toBe("Borrado para siempre");
    });
    off();
  });

  it("the row of the panel follows its values also when its collection is not the table's", async () => {
    const d = w.device("d");
    const event = await add("t_evento", "Un evento");
    const app = await d.open();
    await app.loadRows(w.T);
    const off = app.watchRows(w.T);
    await app.openCollection(w.T);
    await app.openRowBeside("t_evento", event);
    expect(d.state.side?.row?.values[f2("sala")]).toBeUndefined();
    await put(event, { [f2("sala")]: "Azul" });
    await until(() => {
      look();
      expect(d.state.side?.row?.values[f2("sala")]).toBe("Azul");
    });
    off();
  });

  it("a row moved to another collection while its text is being written stays the same page, and is not opened again", async () => {
    const d = w.device("d");
    const id = await add(w.T, "Una");
    const app = await d.open();
    await app.loadRows(w.T);
    const off = app.watchRows(w.T);
    await app.openCollection(w.T);
    await app.openRowBeside(w.T, id);
    const { doc } = d.state.side ?? {};
    const title = document.body.appendChild(document.createElement("textarea"));
    title.className = "doc-title";
    title.focus();
    await w.call("PUT", `data/rows/${id}/type`, { type: "t_evento" });
    await until(() => {
      look();
      expect(d.state.side?.type).toBe("t_evento");
    });
    expect(d.state.side?.doc).toBe(doc);
    title.remove();
    off();
  });

  it("an answer about what points to a row that comes late never takes the place of a newer one", async () => {
    const d = w.device("d");
    const target = await add(w.T, "Una");
    const app = await d.open();
    await app.openRow(w.T, target);
    await until(() => expect(d.state.related?.groups).toEqual([]));
    expect(d.state.related?.made?.reads).toContain(w.T);
    const old = await app.relatedAgain(target);
    await add(w.T, "Otra", { [f("con")]: target });
    (await app.relatedAgain(target))();
    expect(d.state.related?.groups[0]?.count).toBe(1);
    old();
    expect(d.state.related?.groups[0]?.count).toBe(1);
  });

  it("«Relacionado» has the records that point to one moved to another collection", async () => {
    const d = w.device("d");
    const target = await add(w.T, "Una");
    await add(w.T, "Otra", { [f("con")]: target });
    await w.call("PUT", `data/rows/${target}/type`, { type: "t_evento" });
    const app = await d.open();
    await app.openRow("t_evento", target);
    await until(() => expect(d.state.related?.groups[0]?.rows[0]?.title).toBe("Otra"));
  });

  it("DT-46 · with no network and a collection not on the device, the only one of a title here is offered and not opened", async () => {
    const d = w.device("d");
    const here = await add(w.T, "Reunión");
    const app = await d.open();
    await d.copied();
    await app.offlineCopy.keepType("t_evento", false);
    d.net = "down";
    expect(await app.openMention("Reunión")).toMatchObject({
      kind: "many",
      count: 1,
      rows: [{ id: here }],
      missing: ["Evento"],
    });
    expect(d.state.view.kind).not.toBe("row");
    // With every collection here it is the only one there is.
    await app.offlineCopy.keepType("t_evento", true);
    d.net = "up";
    await d.copied();
    d.net = "down";
    expect(await app.openMention("Reunión")).toEqual({ kind: "opened" });
  });
});

describe("D-71 · task 341 · a mention of a record that was renamed", () => {
  let ahead = 0;
  beforeEach(async () => {
    const real = Date.now;
    ahead = 0;
    vi.spyOn(Date, "now").mockImplementation(() => real() + ahead);
    // The server takes its clock as it starts.
    await w.end();
    w = await world();
  });
  afterEach(() => vi.restoreAllMocks());
  /** Renamed after having had its title for some minutes. */
  const rename = async (id: string, title: string) => {
    ahead += 180_000;
    await put(id, { [f("titulo")]: title });
  };

  it("opens it, and says what it is called now; with no network, what was known of it before", async () => {
    const d = w.device("d");
    const target = await add(w.T, "De antes");
    await rename(target, "De ahora");
    const app = await d.open();
    await d.copied();
    const { now, made } = await app.askNamed(["De antes", "Nadie"]);
    expect([...now]).toEqual([["De antes", { id: target, type: w.T, title: "De ahora" }]]);
    expect(made?.reads).toContain(w.T);
    expect(app.namedNow("De antes")).toBe("De ahora");
    expect(await app.openMention("De antes")).toEqual({ kind: "opened" });
    expect(d.state.row?.id).toBe(target);
    await app.openRow(w.T, await add(w.T, "Otra"));
    d.net = "down";
    expect(await app.openMention("De antes")).toEqual({ kind: "opened" });
    expect(d.state.row?.id).toBe(target);
    // Of one never asked, this device's copy does not know whether it was renamed: never «No existe».
    expect(await app.openMention("Nadie")).toEqual({ kind: "offline" });
    d.net = "up";
    d.tick();
    await until(async () => expect(await app.openMention("Nadie")).toEqual({ kind: "none" }));
  });

  it("with no network, what was known opens too when a collection is not on the device", async () => {
    const d = w.device("d");
    const target = await add(w.T, "De antes");
    await rename(target, "De ahora");
    const app = await d.open();
    await d.copied();
    await app.askNamed(["De antes"]);
    await app.offlineCopy.keepType("t_evento", false);
    d.net = "down";
    expect(await app.openMention("De antes")).toEqual({ kind: "opened" });
    expect(d.state.row?.id).toBe(target);
  });

  it("with no network, one that has the old title now is not opened by guessing when another is known to have had it", async () => {
    const d = w.device("d");
    const target = await add(w.T, "De antes");
    await rename(target, "De ahora");
    const app = await d.open();
    await d.copied();
    await app.askNamed(["De antes"]);
    const other = await add(w.T, "De antes");
    await d.copied();
    d.net = "down";
    // It was known of one, and this device's copy has another since: which is asked, each by its name.
    expect(await app.openMention("De antes")).toMatchObject({
      kind: "many",
      count: 2,
      rows: [{ id: other }, { id: target, title: "De ahora", was: true, collection: "Tareas" }],
    });
    // The server had said it may be of two: the one here is offered, never opened as if it were the only one.
    d.net = "up";
    d.tick();
    await until(async () =>
      expect((await app.askNamed(["De antes"])).either).toEqual(["De antes"]),
    );
    d.net = "down";
    expect(await app.openMention("De antes")).toMatchObject({
      kind: "many",
      count: 1,
      perhaps: true,
      rows: [{ id: other }],
    });
    expect(d.state.view.kind).not.toBe("row");
  });

  it("a note being written with no network while what it mentions is renamed is as he wrote it, on every device", async () => {
    const d = w.device("d");
    const target = await add(w.T, "De antes");
    const note = await add(w.T, "Notas");
    await w.call("PUT", `data/rows/${note}`, { body: "Ver [[De antes]].\n" });
    const app = await d.open();
    await d.copied();
    await app.openRow(w.T, note);
    d.net = "down";
    const blocks = d.state.rowDoc?.spec.blocks ?? [];
    app.setPageBlocks([...blocks, { id: "b9", type: "text", text: "Y [[De antes]] otra vez." }]);
    await app.flushRowBody();
    const changes = w.store.lastChange(note)?.seq;
    await rename(target, "De ahora");
    // The renaming wrote nothing in the note: there is nothing for his text to be joined with.
    expect(w.store.lastChange(note)?.seq).toBe(changes);
    d.net = "up";
    d.tick();
    await until(() => expect(d.waits()).toEqual([]));
    expect(w.store.get(note)?.entity.body).toBe("Ver [[De antes]].\n\nY [[De antes]] otra vez.\n");
    expect(d.state.held).toEqual([]);
    expect((await app.askNamed(["De antes"])).now.get("De antes")?.title).toBe("De ahora");
  });
});
