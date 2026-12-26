/**
 * The copy brought up to date by a page nobody sees, with every window closed (docs/datos.md §11, DT-51): the same code
 * the tray and the phone's job open, against the real server.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Device, until, type World, world } from "./devices.test-util.ts";

let w: World;
beforeEach(async () => {
  w = await world();
});
afterEach(() => w.end());

const f = (key: string) => w.F[key] as string;
const add = async (title: string) =>
  (await w.call("POST", `data/types/${w.T}/rows`, { values: { [f("titulo")]: title } })).body.row
    .id as string;
/** «Tareas» as the device opens it with no network. */
async function offline(d: Device) {
  d.net = "down";
  const app = await d.open();
  await app.loadRows(w.T);
  return (d.state.rows[w.T]?.rows ?? []).map((r) => r.values[f("titulo")]).sort();
}
/** A device with its copy, and its app closed. */
async function closed(name: string) {
  const d = w.device(name);
  await d.open();
  await d.copied();
  d.close();
  return d;
}

describe("D-110 · the copy with the app closed", () => {
  it("DT-51 · what changed last night is there in the morning with no network, without having opened Boni", async () => {
    const [one, two] = [await add("Una"), await add("Dos")];
    const d = await closed("movil");
    await w.call("PUT", `data/rows/${one}`, { values: { [f("titulo")]: "Una, de noche" } });
    await w.call("DELETE", `data/rows/${two}`);
    await add("Tres");
    expect(await d.unseen()).toBe("done");
    expect(await offline(d)).toEqual(["Tres", "Una, de noche"]);
  });

  it("DT-51 · it makes the first copy too, and one that is cut goes on from where it was", async () => {
    await add("Una");
    const d = w.device("movil");
    await d.open();
    d.close();
    let n = 0;
    d.net = () => (n++ < 1 ? "up" : "down");
    expect(await d.unseen()).toBe("offline");
    d.net = "up";
    expect(await d.unseen()).toBe("done");
    expect(await offline(d)).toEqual(["Una"]);
  });

  it("DT-51 · it only reads: what waits to be sent stays, for the app or its own job", async () => {
    const id = await add("Una");
    const d = w.device("movil");
    let app = await d.open();
    await d.copied();
    await app.loadRows(w.T);
    d.net = "down";
    await app.editRowValue(w.T, id, f("lugar"), "Horno");
    await until(() => expect(d.waits()).toHaveLength(1));
    d.close();
    d.net = "up";
    const from = d.asked.length;
    expect(await d.unseen()).toBe("done");
    expect(d.asked.slice(from).filter((a) => !a.startsWith("GET api/data/copy"))).toEqual([]);
    expect(d.waits()).toHaveLength(1);
    d.net = "down";
    app = await d.open();
    await app.loadRows(w.T);
    expect(d.state.rows[w.T]?.rows[0]?.values[f("lugar")]).toBe("Horno");
  });

  it("DT-51 · with the copy switched off, nobody in or a server of before, nothing is asked twice nor put away", async () => {
    await add("Una");
    const d = w.device("movil");
    await d.open();
    d.close();
    d.files.set("offline.json", '{"on":false,"out":[]}');
    const from = d.asked.length;
    expect(await d.unseen()).toBe("none");
    d.files.delete("offline.json");
    expect(await d.unseen(() => "")).toBe("none");
    expect(d.asked.slice(from)).toEqual([]);
    d.old = true;
    expect(await d.unseen()).toBe("old");
    expect([d.asked.length - from, d.kept]).toEqual([1, 0]);
  });

  it("DT-51 · with the app left behind and not closed, in the morning with no network its screens are last night's", async () => {
    const [one, two] = [await add("Una"), await add("Dos")];
    const { id: plan } = (await w.call("POST", "pages", { title: "Plan" })).body.page;
    const d = w.device("movil");
    d.phone = true;
    const app = await d.open();
    await d.copied();
    await app.loadRows(w.T);
    await app.loadTableRows("t1", w.T, [], []);
    await app.openRow(w.T, one);
    const titles = () => (d.state.rows[w.T]?.rows ?? []).map((r) => r.values[f("titulo")]).sort();
    const table = () => (d.state.tables.t1?.rows ?? []).map((r) => r.values[f("titulo")]).sort();
    d.behind(true);
    const now = { [f("titulo")]: "Una, de noche" };
    await w.call("PUT", `data/rows/${one}`, { values: now, body: "De noche." });
    await w.call("DELETE", `data/rows/${two}`);
    const { version } = (await w.call("GET", `pages/${plan}`)).body.page;
    await w.call("PUT", `pages/${plan}`, { version, title: "Plan, de noche" });
    expect(await d.unseen()).toBe("done");
    d.net = "down";
    d.behind(false);
    await until(() => expect(titles()).toEqual(["Una, de noche"]));
    await until(() => expect(table()).toEqual(["Una, de noche"]));
    await until(() => expect(d.state.row?.values).toMatchObject(now));
    expect(d.state.row?.body?.trim()).toBe("De noche.");
    expect(d.state.pages?.map((p) => p.title)).toContain("Plan, de noche");
    expect(Object.keys(d.state.fromCopy)).toContain(`rows:${w.T}`);
  });

  it("DT-48 · DT-51 · a row deleted before its screen says what changed last night is not deleted blindly", async () => {
    const one = await add("Una");
    const d = w.device("movil");
    d.phone = true;
    const app = await d.open();
    await d.copied();
    await app.loadRows(w.T);
    d.behind(true);
    await w.call("PUT", `data/rows/${one}`, { values: { [f("lugar")]: "Horno" } });
    expect(await d.unseen()).toBe("done");
    d.net = "down";
    // Pressed on what was there, with the page not told yet that it is in front.
    await app.deleteRows(w.T, [one]);
    expect(d.waits()).toHaveLength(1);
    d.net = "up";
    d.behind(false);
    d.tick();
    await until(() => expect(d.waits()).toHaveLength(0));
    expect(w.store.get(one).entity.deleted).toBeUndefined();
  });

  it("D-65 · what is written as the app comes back, while it reads what was sent meanwhile, is sent too", async () => {
    const [one, two] = [await add("Una"), await add("Dos")];
    const d = w.device("movil");
    d.phone = true;
    const app = await d.open();
    await d.copied();
    await app.loadRows(w.T);
    d.net = "down";
    await app.editRowValue(w.T, one, f("lugar"), "Horno");
    d.behind(true);
    let read = () => undefined as void;
    d.reading = new Promise((go) => (read = go));
    d.behind(false);
    await app.editRowValue(w.T, two, f("lugar"), "Patio");
    read();
    d.reading = null;
    await new Promise((r) => setTimeout(r, 20));
    d.net = "up";
    d.tick();
    await until(() => expect(d.waits()).toEqual([]));
    const places = [one, two].map((id) => w.store.get(id).entity.values[f("lugar")]);
    expect(places).toEqual(["Horno", "Patio"]);
  });

  it("DT-44 · DT-51 · the account leaves while it is brought: what comes after is not put away", async () => {
    await add("Una");
    const d = w.device("movil");
    await d.open();
    d.close();
    let who = "ejemplo";
    d.net = () => {
      who = "";
      return "up";
    };
    expect(await d.unseen(() => who)).toBe("stopped");
    expect(d.kept).toBe(0);
  });
});
