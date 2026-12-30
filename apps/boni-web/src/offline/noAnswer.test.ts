/**
 * A network that neither answers nor refuses, as a phone's behind a VPN with no signal or in airplane mode (task 353,
 * I-51): what is made is on the screen before the server answers, what is asked is given up once the server is found
 * out of reach, and nothing is lost or made twice. The app's real store against the real server.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type App, type Device, until, type World, world } from "./devices.test-util.ts";

let w: World;
beforeEach(async () => {
  w = await world();
});
afterEach(() => w.end());

const title = () => w.F.titulo as string;
const there = async () =>
  ((await w.call("GET", `data/types/${w.T}/rows`)).body.rows as { values: object }[]).map(
    (r) => (r.values as Record<string, unknown>)[title()],
  );
const newRow = (method: string, path: string) => method === "POST" && path.endsWith("/rows");

async function withCopy(d: Device): Promise<App> {
  const app = await d.open();
  await d.copied();
  await app.loadRows(w.T);
  return app;
}

describe("I-51 · a request with no answer", () => {
  it("a new row is there to be written before the server answers, and what is written goes with it, once", async () => {
    const d = w.device("movil");
    const app = await withCopy(d);
    d.holds = newRow;
    const row = await app.addRow(w.T);
    expect(row).not.toBeNull();
    expect(d.waiting).toBe(1);
    await app.editCell(w.T, row?.id as string, title(), "Escrita antes");
    d.arrive();
    await until(async () => expect(await there()).toEqual(["Escrita antes"]));
    await until(() => expect(d.waits()).toEqual([]));
    expect(d.state.held).toEqual([]);
  });

  it("the server out of reach meanwhile: the row waits here, said as «Sin conexión», and arrives once with the network", async () => {
    const d = w.device("movil");
    const app = await withCopy(d);
    // Everything is left waiting but the question of whether the server is there, which ends sooner (Net.kt).
    d.net = "down";
    d.holds = (_, path) => path !== "api/v1/me";
    const row = await app.addRow(w.T, { [title()]: "Taxi" });
    expect(row?.values[title()]).toBe("Taxi");
    await until(() => expect(d.state.lost).toBe(true));
    expect(d.waits()).toMatchObject([{ kind: "new-row", id: row?.id }]);
    expect(d.state.waits.made).toHaveLength(1);

    d.net = "up";
    d.tell({ type: "network" });
    await until(() => expect(d.state.lost).toBe(false));
    // What was left waiting ends with no answer once the network is back: it goes again without waiting for a minute.
    d.arrive();
    await until(async () => expect(await there()).toEqual(["Taxi"]));
    await until(() => expect(d.waits()).toEqual([]));
  });

  it("the server had made it, and its answer never came: it is not made again", async () => {
    const d = w.device("movil");
    const app = await withCopy(d);
    d.net = (method, path) => (newRow(method, path) ? "lost" : "down");
    d.holds = (_, path) => path !== "api/v1/me";
    await app.addRow(w.T, { [title()]: "Taxi" });
    await until(() => expect(d.state.lost).toBe(true));
    expect(await there()).toEqual(["Taxi"]);
    d.net = "up";
    d.tell({ type: "network" });
    d.arrive();
    await until(() => expect(d.waits()).toEqual([]));
    expect(await there()).toEqual(["Taxi"]);
  });

  it("a deletion whose answer was lost, undone: the row is back, not deleted in silence", async () => {
    const d = w.device("movil");
    const app = await withCopy(d);
    const id = (await app.addRow(w.T, { [title()]: "Taxi" }))?.id as string;
    await until(async () => expect(await there()).toEqual(["Taxi"]));
    await until(() => expect(d.waits()).toEqual([]));
    d.net = (method) => (method === "DELETE" ? "lost" : "down");
    await app.deleteRows(w.T, [id]);
    expect(await there()).toEqual([]);
    // With no network nobody can say that it is back: it is said that it is not.
    await until(() => expect(d.state.lost).toBe(true));
    app.undoStep();
    await until(() => expect(d.state.toast?.text).toBe(d.state.t("db.offline")));
    expect(d.waits()).toMatchObject([{ kind: "drop-row", id }]);
    d.net = "up";
    d.tell({ type: "network" });
    await until(() => expect(d.waits()).toEqual([]));
    await app.restoreFromTrash({ kind: "row", id, type: w.T });
    expect(await there()).toEqual(["Taxi"]);
  });

  it("a write a slow server has is never given up, nor said not done, though the question fails meanwhile", async () => {
    const d = w.device("movil");
    const app = await withCopy(d);
    d.net = (_, path) => (path === "api/v1/me" ? "down" : "up");
    d.holds = (method) => method === "POST";
    const made = app.createCollectionNamed("Libros");
    await until(() => expect(d.state.lost).toBe(true));
    expect(d.state.toast).toBeNull();
    d.net = "up";
    d.arrive();
    expect(await made).not.toBeNull();
  });

  it("offline, a write whose answer was lost is not said to have done nothing", async () => {
    const d = w.device("movil");
    const app = await withCopy(d);
    await d.out();
    await until(() => expect(d.state.lost).toBe(true));
    d.net = (method) => (method === "POST" ? "lost" : "down");
    expect(await app.createCollectionNamed("Libros")).toBeNull();
    expect(d.state.toast?.text).toBe(d.state.t("error.offline"));
    d.net = "down";
    expect(await app.createCollectionNamed("Discos")).toBeNull();
    await until(() => expect(d.state.toast?.text).toBe(d.state.t("db.offline")));
  });

  it("the server fails once it was on the screen: it stays with what was written, and goes when it can", async () => {
    const d = w.device("movil");
    const app = await withCopy(d);
    d.fails = (method, path) => (newRow(method, path) ? "before" : false);
    d.holds = newRow;
    const row = await app.addRow(w.T, { [title()]: "Taxi" });
    expect(row).not.toBeNull();
    d.arrive();
    await until(() => expect(d.state.toast?.text).toBe(d.state.t("save.offline")));
    expect(d.state.rows[w.T]?.rows.map((r) => r.id)).toContain(row?.id);
    expect(d.waits()).toMatchObject([{ kind: "new-row", id: row?.id }]);
    d.fails = null;
    d.tick();
    await until(async () => expect(await there()).toEqual(["Taxi"]));
    await until(() => expect(d.waits()).toEqual([]));
  });

  it("refused once it was on the screen, it stays here with why, as any that waits (DT-49)", async () => {
    const d = w.device("movil");
    const app = await withCopy(d);
    expect((await w.call("DELETE", `data/types/${w.T}`)).status).toBe(200);
    d.holds = newRow;
    const row = await app.addRow(w.T, { [title()]: "Taxi" });
    expect(row).not.toBeNull();
    d.arrive();
    await until(() =>
      expect(d.waits()).toMatchObject([
        { id: row?.id, values: { [title()]: "Taxi" }, why: { code: "collection-deleted" } },
      ]),
    );
  });
});
