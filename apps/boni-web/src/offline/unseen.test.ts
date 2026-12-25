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
