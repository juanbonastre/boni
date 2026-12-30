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
    await until(() => expect(d.state.toast?.text).toBe(d.state.t("save.offline")));
    expect(d.waits()).toMatchObject([{ kind: "new-row", id: row?.id }]);

    d.net = "up";
    d.tell({ type: "network" });
    // What was left waiting ends after it was given up, and changes nothing.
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
