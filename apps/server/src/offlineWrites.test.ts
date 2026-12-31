/** What a device wrote without network as it arrives (docs/datos.md DT-47 to DT-49), over the server, with two devices. */
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { label, newId } from "@boni/entities";
import { issueSession } from "@boni/identity";
import type { UserStore } from "@boni/store";
import { textMark } from "@boni/views";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AgentHost } from "./agent.ts";
import { addUser } from "./auth.ts";
import type { ClashView, DropView } from "./clashes.ts";
import { type Db, openDb } from "./db.ts";
import { Feeds } from "./feeds.ts";
import { type App, makeApp, serve } from "./http.ts";
import { LoginGuard } from "./limits.ts";
import { seed } from "./seed.test-util.ts";

const PASSWORD = "una contraseña larga de ejemplo";
const RUN = label("user", "personal", [{ kind: "user-edit", id: "automation:a_ejemplo" }]);
const T = "t_tarea";
let dir: string;
let db: Db;
let host: AgentHost;
let app: App;
let http: HttpServer;
let store: UserStore;
let base = "";
let laptop = "";
let phone = "";
let F: Record<string, string> = {};
let n = 0;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-offline-writes-"));
  db = openDb(join(dir, "system.db"));
  addUser(db, "ana", PASSWORD);
  host = new AgentHost({ dataDir: dir, providers: null });
  store = host.store(1);
  seed(
    store,
    [
      {
        key: "tarea",
        name: "Tareas",
        folder: "",
        fields: {
          dia: "date",
          hora: "time",
          lugar: "text",
          estado: { type: "select", options: ["Abierta", "Hecha"] },
          con: { type: "relation", to: "tarea" },
        },
      },
      { key: "evento", name: "Evento", folder: "", fields: { sala: "text" } },
      { key: "vacia", name: "Vacía", folder: "", fields: { nota: "text" } },
    ],
    { "una.md": "---\ndia: 2027-01-10\nestado: Abierta\n---\nUna.\n" },
  );
  const def = store.schema().types[T];
  F = Object.fromEntries((def?.fields ?? []).map((f) => [f.key, f.id]));
  F.titulo = def?.titleField ?? "";
  store.applySchema(
    { op: "set_roles", type: T, roles: { date: F.dia as string, time: F.hora as string } } as never,
    { actor: "user" },
  );
  app = makeApp({
    db,
    key: randomBytes(32),
    feeds: new Feeds(async () => ""),
    guard: new LoginGuard({ perUser: 50, perAddress: 100, windowMs: 60_000, perMinute: 100 }),
    agent: host,
  });
  http = serve(app, "tailnet");
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", () => r()));
  base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  laptop = issueSession(db, "ana", "portatil", { listener: "tailnet" })?.token as string;
  phone = issueSession(db, "ana", "movil", { listener: "tailnet" })?.token as string;
});
afterAll(async () => {
  http.closeAllConnections();
  await new Promise((r) => http.close(r));
  app.close();
  host.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

type Body = Record<string, unknown>;
async function call(method: string, path: string, body?: unknown, token = phone) {
  const r = await fetch(`${base}/api/${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: r.status, body: (await r.json()) as Body };
}
const f = (key: string) => F[key] as string;
const values = (id: string) => store.get(id)?.entity.values ?? {};
const row = async (v: Record<string, unknown>, token = laptop) => {
  const r = await call("POST", `data/types/${T}/rows`, { values: v }, token);
  return (r.body.row as { id: string }).id;
};
const edit = (id: string, v: Record<string, unknown>, token = laptop) =>
  call("PUT", `data/rows/${id}`, { values: v }, token);
const entry = () => `esc${++n}`;
const offer = (id: string, b: Body) =>
  call("PUT", `data/rows/${id}`, { offer: true, entry: entry(), values: {}, ...b });
const waits = (id: string) =>
  store.journal
    .proposals("pending")
    .filter((p) => (p.view as { rows: { value?: unknown }[] }).rows.some((r) => r.value === id));
const clashOf = (p: { view: unknown }) => (p.view as { clash: ClashView }).clash;
const accept = (id: string) => call("POST", `agent/proposals/${id}/accept`, {}, laptop);
const reject = (id: string) => call("POST", `agent/proposals/${id}/reject`, {}, laptop);
/** The number and the print a device's copy has now. */
const now = () => `seen=${store.version()}&mark=${store.changeMark(store.version())}`;

describe("a row made without network (DT-47)", () => {
  it("DT-47 · is made once with the device's id, however many times it is sent, and keeps its text", async () => {
    const id = newId("e");
    const b = { id, values: { [f("titulo")]: "Comprar pan" }, body: "Del bueno." };
    const first = await call("POST", `data/types/${T}/rows`, b);
    const second = await call("POST", `data/types/${T}/rows`, b);
    expect([first.status, second.status]).toEqual([200, 200]);
    expect(first.body.row).toMatchObject({ id, type: T, body: "Del bueno." });
    expect(second.body.row).toEqual(first.body.row);
    expect(store.changedAfter(id, 0)).toHaveLength(1);
    // The changes that are the device's own, for a deletion of its that comes after.
    expect(second.body.own).toEqual(first.body.own);
  });

  it("DT-47 · its answer lost and written in since, what changed goes in as a change over what was sent", async () => {
    const id = newId("e");
    const one = { values: { [f("titulo")]: "Pan" }, body: "a" };
    const two = { values: { [f("titulo")]: "Pan y leche" }, body: "a b" };
    await call("POST", `data/types/${T}/rows`, { id, ...one });
    await edit(id, { [f("lugar")]: "Horno" });
    const again = await call("POST", `data/types/${T}/rows`, { id, ...two, sent: [one] });
    expect(again.body.row).toMatchObject({
      values: { [f("titulo")]: "Pan y leche", [f("lugar")]: "Horno" },
      body: "a b",
    });
    // Another wrote over what was sent: it stays, and the device's waits.
    await edit(id, { [f("titulo")]: "Pan, leche y sal" });
    const late = await call("POST", `data/types/${T}/rows`, {
      id,
      values: { [f("titulo")]: "Pan y huevos" },
      body: "a b",
      sent: [one, two],
    });
    expect(late.body.clashed).toEqual([f("titulo")]);
    expect(values(id)[f("titulo")]).toBe("Pan, leche y sal");
    expect(waits(id)).toHaveLength(1);
  });

  it("DT-47 · its answers lost, a text put back as it was first goes in over the one sent in between", async () => {
    const id = newId("e");
    const one = { values: { [f("titulo")]: "Pan" }, body: "a" };
    const two = { ...one, body: "a b" };
    await call("POST", `data/types/${T}/rows`, { id, ...one });
    await call("POST", `data/types/${T}/rows`, { id, ...two, sent: [one] });
    expect(store.get(id)?.entity.body).toBe("a b");
    await call("POST", `data/types/${T}/rows`, { id, ...one, sent: [one, two] });
    expect(store.get(id)?.entity.body).toBe("a");
  });

  it("DT-47 · an older request that a slow network brings after the one that made the row writes over nothing", async () => {
    const id = newId("e");
    const one = { values: { [f("titulo")]: "Pan" }, body: "a" };
    const two = { values: { [f("titulo")]: "Pan y leche" }, body: "b" };
    await call("POST", `data/types/${T}/rows`, { id, ...two, sent: [one] });
    const late = await call("POST", `data/types/${T}/rows`, { id, ...one });
    expect(late.status).toBe(200);
    expect(store.get(id)?.entity).toMatchObject(two);
  });

  it("DT-47 · moved since, it is that one; in the trash or deleted for good, it does not come back", async () => {
    const id = newId("e");
    const b = { id, values: { [f("titulo")]: "Una cosa" } };
    await call("POST", `data/types/${T}/rows`, b);
    await call("PUT", `data/rows/${id}/type`, { type: "t_evento" }, laptop);
    const moved = await call("POST", `data/types/${T}/rows`, b);
    expect(moved.body.row).toMatchObject({ id, type: "t_evento" });
    await call("DELETE", `data/rows/${id}`, undefined, laptop);
    // Nothing of it that the trash has not: done.
    expect((await call("POST", `data/types/${T}/rows`, b)).body).toMatchObject({ gone: true });
    const more = { id, values: { [f("titulo")]: "Otra cosa" } };
    expect(await call("POST", `data/types/${T}/rows`, more)).toMatchObject({
      status: 410,
      body: { error: "deleted" },
    });
    store.purge([id], { actor: "user" });
    expect(await call("POST", `data/types/${T}/rows`, more)).toMatchObject({
      status: 404,
      body: { error: "not-found", purged: true },
    });
    expect(store.get(id)).toBeNull();
  });

  it("DT-47 · an id of something else is «taken», and one that is no id is refused", async () => {
    const page = await call("POST", "pages", { title: "Una página" });
    const { id } = page.body.page as { id: string };
    expect(await call("POST", `data/types/${T}/rows`, { id, values: {} })).toMatchObject({
      status: 409,
      body: { error: "taken" },
    });
    expect((await call("POST", `data/types/${T}/rows`, { id: "e_1", values: {} })).status).toBe(
      400,
    );
  });

  it("DT-49 · what the collection no longer takes is told, and the rest is made; a deleted collection says its name", async () => {
    const id = newId("e");
    const r = await call("POST", `data/types/${T}/rows`, {
      id,
      values: { [f("titulo")]: "Con algo", f_ya_no: "x", [f("con")]: newId("e") },
    });
    expect(r.body.not).toEqual({
      fields: ["f_ya_no", f("con")],
      name: "Tareas",
      columns: { [f("con")]: { type: T, name: "con" } },
    });
    expect(values(id)).toEqual({ [f("titulo")]: "Con algo" });
    store.applySchema({ op: "archive_type", type: "t_vacia", archived: true }, { actor: "user" });
    expect(
      await call("POST", "data/types/t_vacia/rows", { id: newId("e"), values: {} }),
    ).toMatchObject({ status: 410, body: { error: "collection-deleted", collection: "Vacía" } });
  });
});

describe("a change made without network (DT-48)", () => {
  it("DT-48 · two different fields both stay", async () => {
    const id = await row({ [f("titulo")]: "A", [f("lugar")]: "Aquí" });
    await edit(id, { [f("titulo")]: "B" });
    const r = await offer(id, {
      values: { [f("lugar")]: "Allí" },
      was: { [f("lugar")]: ["Aquí"] },
    });
    expect(r.body.clashed).toBeUndefined();
    expect(values(id)).toEqual({ [f("titulo")]: "B", [f("lugar")]: "Allí" });
  });

  it("DT-48 · the same field: another device's stays, and this one's waits in the Bandeja by its device; sent twice, once", async () => {
    const id = await row({ [f("titulo")]: "A", [f("lugar")]: "Aquí" });
    await edit(id, { [f("titulo")]: "Del portátil" });
    const b = {
      values: { [f("titulo")]: "Del móvil", [f("lugar")]: "Allí" },
      was: { [f("titulo")]: ["A"], [f("lugar")]: ["Aquí"] },
      entry: "una",
    };
    const r = await offer(id, b);
    expect(r).toMatchObject({ status: 200, body: { clashed: [f("titulo")] } });
    expect(values(id)).toEqual({ [f("titulo")]: "Del portátil", [f("lugar")]: "Allí" });
    await offer(id, b);
    const [p, ...more] = waits(id);
    expect(more).toEqual([]);
    expect(clashOf(p as never)).toMatchObject({
      who: "user:movil",
      kept: [{ value: "Del portátil" }],
    });
    // Refused, the same write sent again does not ask again; the same value written another time does.
    await reject(p?.id as string);
    await offer(id, b);
    expect(waits(id)).toEqual([]);
    await offer(id, { ...b, entry: "otra" });
    expect(waits(id)).toHaveLength(1);
    expect((await accept(waits(id)[0]?.id as string)).status).toBe(200);
    expect(values(id)[f("titulo")]).toBe("Del móvil");
  });

  it("DT-48 · each device's card is its own: one does not take the place of another's", async () => {
    const id = await row({ [f("titulo")]: "A" });
    await edit(id, { [f("titulo")]: "B" });
    const was = { [f("titulo")]: ["A"] };
    await offer(id, { values: { [f("titulo")]: "Móvil" }, was, entry: "e1" });
    const tablet = issueSession(db, "ana", "tableta", { listener: "tailnet" })?.token as string;
    await call(
      "PUT",
      `data/rows/${id}`,
      { offer: true, entry: "e1", values: { [f("titulo")]: "Tableta" }, was },
      tablet,
    );
    // Written again on the phone before its answer came: the newer takes the place of its own only.
    await offer(id, { values: { [f("titulo")]: "Móvil 2" }, was, entry: "e1" });
    const said = waits(id).map((p) => [
      clashOf(p).who,
      (p.view as { rows: { arg: string; value?: unknown }[] }).rows.find((x) =>
        x.arg.startsWith("values."),
      )?.value,
    ]);
    expect(said.sort()).toEqual([
      ["user:movil", "Móvil 2"],
      ["user:tableta", "Tableta"],
    ]);
  });

  it("DT-48 · DT-16 · what an automation wrote gives way, and it is what waits", async () => {
    const id = await row({ [f("titulo")]: "A" });
    store.update(
      id,
      { [f("titulo")]: { value: "De la automatización", label: RUN } },
      { actor: "system", run: "r1", by: "automation:a_ejemplo" },
    );
    const r = await offer(id, {
      values: { [f("titulo")]: "Móvil" },
      was: { [f("titulo")]: ["A"] },
    });
    expect(r.body.clashed).toBeUndefined();
    expect(values(id)[f("titulo")]).toBe("Móvil");
    expect(clashOf(waits(id)[0] as never)).toMatchObject({ kept: [{ value: "Móvil" }] });
  });

  it("DT-48 · its answer lost and written over since, it is not asked about: it came before", async () => {
    const id = await row({ [f("titulo")]: "A" });
    const b = { values: { [f("titulo")]: "Móvil" }, was: { [f("titulo")]: ["A"] }, entry: "x" };
    const first = await offer(id, b);
    await edit(id, { [f("titulo")]: "Después, en el portátil" });
    const again = await offer(id, b);
    expect(again.body.own).toEqual(first.body.own);
    expect(waits(id)).toEqual([]);
    expect(values(id)[f("titulo")]).toBe("Después, en el portátil");
  });

  it("DT-48 · «Cuándo» goes together: with the day clashing, the hour does not go in alone", async () => {
    const id = await row({ [f("titulo")]: "Cita", [f("dia")]: "2027-01-10", [f("hora")]: "10:00" });
    await edit(id, { [f("dia")]: "2027-01-12" });
    const r = await offer(id, {
      values: { [f("dia")]: "2027-01-11", [f("hora")]: "17:00", [f("lugar")]: "Aula" },
      was: { [f("dia")]: ["2027-01-10"], [f("hora")]: ["10:00"], [f("lugar")]: [null] },
    });
    expect(r.body.clashed).toEqual([f("dia"), f("hora")]);
    expect(values(id)).toMatchObject({
      [f("dia")]: "2027-01-12",
      [f("hora")]: "10:00",
      [f("lugar")]: "Aula",
    });
    expect(waits(id)).toHaveLength(1);
  });

  it("DT-48 · a text that clashes stays on the device to be joined, and the cells that went with it go in", async () => {
    const id = await row({ [f("titulo")]: "Nota" });
    await call("PUT", `data/rows/${id}`, { values: {}, body: "uno" }, laptop);
    await call("PUT", `data/rows/${id}`, { values: {}, body: "uno\n\ndel portátil" }, laptop);
    const b = {
      values: { [f("lugar")]: "Aula" },
      was: { [f("lugar")]: [null] },
      body: "uno\n\ndel móvil",
      bodyWas: [textMark("uno")],
    };
    const r = await offer(id, b);
    expect(r.body.text).toEqual({ now: "uno\n\ndel portátil" });
    expect(store.get(id)?.entity.body).toBe("uno\n\ndel portátil");
    expect(values(id)[f("lugar")]).toBe("Aula");
    const joined = await offer(id, {
      body: "uno\n\ndel portátil\n\ndel móvil",
      bodyWas: [textMark("uno\n\ndel portátil")],
    });
    expect(joined.body.text).toBeUndefined();
    expect(store.get(id)?.entity.body).toBe("uno\n\ndel portátil\n\ndel móvil");
  });

  it("DT-49 · moved to another collection, what it has a place for goes in and the rest is told, with where it is", async () => {
    const id = await row({ [f("titulo")]: "Reunión", [f("lugar")]: "Aquí" });
    await call("PUT", `data/rows/${id}/type`, { type: "t_evento" }, laptop);
    const title = store.schema().types.t_evento?.titleField as string;
    const r = await offer(id, {
      values: { [title]: "Reunión larga", [f("lugar")]: "Allí" },
      was: { [title]: ["Reunión"], [f("lugar")]: ["Aquí"] },
      body: "Con texto.",
      bodyWas: [textMark("")],
    });
    expect(r.body.not).toEqual({
      fields: [f("lugar")],
      name: "Evento",
      columns: { [f("lugar")]: { type: T, name: "lugar" } },
    });
    expect(values(id)[title]).toBe("Reunión larga");
    expect(store.get(id)?.entity.body).toBe("Con texto.");
  });
});

describe("a row deleted without network (DT-48)", () => {
  it("DT-48 · nobody touched it, or only this device: to the trash; twice, once", async () => {
    const id = await row({ [f("titulo")]: "Se va" });
    const seen = now();
    const mine = await edit(id, { [f("lugar")]: "x" }, phone);
    const r = await call("DELETE", `data/rows/${id}?${seen}&own=${mine.body.seq}&entry=b1`);
    expect(r.status).toBe(200);
    expect(r.body.asked).toBeUndefined();
    expect(store.get(id)?.entity.deleted).toBeDefined();
    const at = store.version();
    expect((await call("DELETE", `data/rows/${id}?${seen}&entry=b1`)).status).toBe(200);
    expect(store.version()).toBe(at);
    // Deleted for good, or never here: done too.
    expect((await call("DELETE", `data/rows/${newId("e")}?${seen}&entry=b2`)).status).toBe(200);
  });

  it("DT-48 · made here with its answer lost, its own making is not somebody else's change", async () => {
    const id = newId("e");
    const seen = now();
    await call("POST", `data/types/${T}/rows`, { id, values: { [f("titulo")]: "Pan" } });
    expect((await call("DELETE", `data/rows/${id}?${seen}&entry=${entry()}`)).body.asked).toBe(
      undefined,
    );
    expect(store.get(id)?.entity.deleted).toBeDefined();
  });

  it("DT-48 · after going back to a copy, a number the device had for a change of its own is another's: it is asked", async () => {
    const id = await row({ [f("titulo")]: "Una" });
    const seen = now();
    const theirs = await edit(id, { [f("titulo")]: "De otro" });
    const own = (theirs.body.own as number[])[0];
    const r = await call("DELETE", `data/rows/${id}?${seen}&own=${own}&entry=${entry()}`);
    expect(r.body.asked).toBeTruthy();
    expect(store.get(id)?.entity.deleted).toBeUndefined();
  });

  it("DT-48 · each write says its own changes and no more, and the server what it takes", async () => {
    const id = await row({ [f("titulo")]: "A" });
    const did = await edit(id, { [f("lugar")]: "x" });
    expect(did.body.own).toEqual([store.version()]);
    await row({ [f("titulo")]: "B" });
    expect((await edit(id, { [f("lugar")]: "y" })).body.own).toEqual([store.version()]);
    const can = await call("GET", "data/copy?can=1");
    expect(can.body).toEqual({ version: store.version(), can: ["id", "offer", "seen"] });
  });

  it("DT-48 · changed since on another device it stays, and the Bandeja asks, once: «Borrar» or «Dejar»", async () => {
    const id = await row({ [f("titulo")]: "Sigue" });
    const seen = now();
    await edit(id, { [f("lugar")]: "Aquí" });
    const ask = () => call("DELETE", `data/rows/${id}?${seen}&entry=b3`);
    expect((await ask()).body.asked).toBe(true);
    await ask();
    expect(store.get(id)?.entity.deleted).toBeUndefined();
    const [p, ...more] = waits(id);
    expect(more).toEqual([]);
    expect((p as { view: { drop: DropView } }).view.drop).toMatchObject({
      who: "user:movil",
      by: "user:portatil",
    });
    const listed = await call("GET", "agent/proposals");
    expect(JSON.stringify(listed.body)).toContain('"action":"delete"');
    await reject(p?.id as string);
    await ask();
    expect(waits(id)).toEqual([]);
    expect(store.get(id)?.entity.deleted).toBeUndefined();
    expect((await call("DELETE", `data/rows/${id}?${seen}&entry=b4`)).body.asked).toBe(true);
    expect((await accept(waits(id)[0]?.id as string)).status).toBe(200);
    expect(store.get(id)?.entity.deleted).toBeDefined();
  });

  it("DT-48 · DT-50 · with a number of another history (the server went back to a copy) it asks", async () => {
    const id = await row({ [f("titulo")]: "De antes" });
    const r = await call("DELETE", `data/rows/${id}?seen=${store.version()}&mark=otra&entry=b5`);
    expect(r.body.asked).toBe(true);
  });

  it("DT-48 · in a collection closed to the models too, he decides it all the same", async () => {
    store.setAiAccess(T, "private", "user");
    const id = await row({ [f("titulo")]: "Privada" });
    const seen = now();
    await edit(id, { [f("titulo")]: "Privada, cambiada" });
    await call("DELETE", `data/rows/${id}?${seen}&entry=b6`);
    expect((await accept(waits(id)[0]?.id as string)).status).toBe(200);
    expect(store.get(id)?.entity.deleted).toBeDefined();
    store.setAiAccess(T, "visible", "user", { unlock: true });
  });
});

describe("a request that comes late (D-119)", () => {
  const named = (name: string, v: unknown) => `${name}.${textMark(JSON.stringify(v))}`;
  const put = (id: string, v: string, was: string[], ids?: string[]) =>
    call("PUT", `data/rows/${id}`, {
      values: { [f("lugar")]: v },
      was: { [f("lugar")]: was },
      ...(ids ? { ids: { [f("lugar")]: ids } } : {}),
    });
  const place = (id: string) => values(id)[f("lugar")];

  it("D-119 · one a newer write took the place of does nothing, also when the newer came first", async () => {
    const id = await row({ [f("titulo")]: "Uno", [f("lugar")]: "casa" });
    const [one, two] = [named("a", "oficina"), named("b", "casa")];
    // The newer one says what is there already, so it leaves nothing in the log to tell it by.
    expect((await put(id, "casa", ["casa", "oficina"], [two, one])).status).toBe(200);
    const late = await put(id, "oficina", ["casa"], [one]);
    expect([late.status, late.body.own]).toEqual([200, []]);
    expect((late.body.row as Body).values).toMatchObject({ [f("lugar")]: "casa" });
    const offered = { values: { [f("lugar")]: "oficina" }, ids: { [f("lugar")]: [one] } };
    expect((await offer(id, { ...offered, was: { [f("lugar")]: ["casa"] } })).body.own).toEqual([]);
    expect(place(id)).toBe("casa");
    expect(waits(id)).toEqual([]);
  });

  it("D-119 · what was refused, or did not go in, is not over: sent again it is judged again", async () => {
    const id = await row({ [f("titulo")]: "Dos", [f("lugar")]: "casa" });
    const one = named("c", "oficina");
    expect((await put(id, "oficina", ["otra"], [one])).status).toBe(409);
    expect((await put(id, "oficina", ["casa"], [one])).status).toBe(200);
    expect(place(id)).toBe("oficina");
  });

  it("D-119 · a name that comes with something else than what it was given to says nothing of it", async () => {
    const id = await row({ [f("titulo")]: "Tres", [f("lugar")]: "casa" });
    const one = named("d", "oficina");
    await put(id, "oficina", ["casa"], [one]);
    // An app of before joined a newer value with the names it did not know.
    expect((await put(id, "playa", ["casa", "oficina"], [one])).status).toBe(200);
    expect(place(id)).toBe("playa");
    // And the older one, that this took the place of, is over.
    await call("PUT", `data/rows/${id}`, { values: { [f("lugar")]: "casa" } });
    await put(id, "oficina", ["casa"], [one]);
    expect(place(id)).toBe("casa");
  });

  it("D-119 · an app of before, with no names, writes as it did; and names that are none are not read", async () => {
    const id = await row({ [f("titulo")]: "Cuatro", [f("lugar")]: "casa" });
    for (const ids of [
      undefined,
      "x",
      { [f("lugar")]: 3 },
      { [f("lugar")]: [null, "", "y".repeat(200)] },
    ]) {
      const what = { was: { [f("lugar")]: ["casa"] }, ...(ids === undefined ? {} : { ids }) };
      const to = (v: string) => ({ values: { [f("lugar")]: v }, ...what });
      expect((await call("PUT", `data/rows/${id}`, to("oficina"))).status).toBe(200);
      expect(place(id)).toBe("oficina");
      await call("PUT", `data/rows/${id}`, { values: { [f("lugar")]: "casa" } });
    }
  });

  it("D-119 · each field goes by its own names: one that is over does not take the others with it", async () => {
    const id = await row({ [f("titulo")]: "Cinco", [f("lugar")]: "casa" });
    const one = named("e", "oficina");
    await put(id, "oficina", ["casa"], [one]);
    await put(id, "casa", ["oficina"], [named("g", "casa")]);
    const title = named("e", "Cinco bis");
    await call("PUT", `data/rows/${id}`, {
      values: { [f("lugar")]: "oficina", [f("titulo")]: "Cinco bis" },
      was: { [f("lugar")]: ["casa"], [f("titulo")]: ["Cinco"] },
      ids: { [f("lugar")]: [one], [f("titulo")]: [title] },
    });
    expect(values(id)).toMatchObject({ [f("lugar")]: "casa", [f("titulo")]: "Cinco bis" });
  });

  it("D-119 · a deletion taken back does nothing when it comes, as it was sent or as one that waited; another does", async () => {
    const id = await row({ [f("titulo")]: "Seis" });
    const seen = now();
    const back = (over: string) => call("POST", `data/rows/${id}/restore`, { over });
    // Not in the trash: «never deleted» is what the app is told.
    expect((await back("s1")).status).toBe(404);
    expect((await call("DELETE", `data/rows/${id}?entry=s1`)).status).toBe(200);
    expect((await call("DELETE", `data/rows/${id}?${seen}&entry=s1`)).body.asked).toBeUndefined();
    expect(store.get(id)?.entity.deleted).toBeUndefined();
    await call("DELETE", `data/rows/${id}?entry=s2`);
    expect(store.get(id)?.entity.deleted).toBeDefined();
    // Brought back from another device, and the same request once more.
    await call("POST", `data/rows/${id}/restore`, {}, laptop);
    await call("DELETE", `data/rows/${id}?entry=s2`);
    expect(store.get(id)?.entity.deleted).toBeUndefined();
  });

  it("D-119 · one written in a column that is another now goes by the name of the one it was written in", async () => {
    const id = await row({ [f("titulo")]: "Siete", [f("lugar")]: "casa" });
    const version = store.version();
    const made = await call("POST", "data/types", { name: "Archivo" }, laptop);
    const type = made.body.id as string;
    // «lugar» of one is «sitio» of the other: the same name, another id.
    const field = await call(
      "POST",
      `data/types/${type}/fields`,
      { name: "Local", type: "text" },
      laptop,
    );
    const at = field.body.id as string;
    const other = await call("PUT", `data/types/${type}/fields/${at}`, { name: "Lugar" }, laptop);
    expect([other.status, at === f("lugar")]).toEqual([200, false]);
    await call("PUT", `data/rows/${id}/type`, { type }, laptop);
    const waited = () =>
      offer(id, {
        values: { [f("lugar")]: "oficina" },
        was: { [f("lugar")]: ["casa"] },
        seen: { [f("lugar")]: `${T}~${version}` },
        ids: { [f("lugar")]: [named("h", "oficina")] },
      });
    expect((await waited()).status).toBe(200);
    expect(values(id)[at]).toBe("oficina");
    // Somebody puts back what it said; the same write, sent once more, is not done again.
    await edit(id, { [at]: "casa" });
    await waited();
    expect(values(id)[at]).toBe("casa");
  });

  it("D-119 · asked about in the Bandeja: the one that went first does nothing, and sent again it is told so", async () => {
    const id = await row({ [f("titulo")]: "Ocho" });
    const seen = now();
    await call("PUT", `data/rows/${id}`, { values: { [f("lugar")]: "playa" } }, laptop);
    const waited = () => call("DELETE", `data/rows/${id}?${seen}&entry=s3`);
    expect((await waited()).body.asked).toBe(true);
    await call("DELETE", `data/rows/${id}?entry=s3`);
    expect(store.get(id)?.entity.deleted).toBeUndefined();
    expect((await waited()).body.asked).toBe(true);
  });

  it("D-119 · what brings a row back takes its deletion back once: later it does nothing, and it says so", async () => {
    const id = await row({ [f("titulo")]: "Nueve" });
    const back = (over: string) => call("POST", `data/rows/${id}/restore`, { over });
    await call("DELETE", `data/rows/${id}?entry=s4`);
    expect((await back("s4")).status).toBe(200);
    const seen = now();
    expect((await call("DELETE", `data/rows/${id}?${seen}&entry=s4`)).body).toMatchObject({
      back: true,
    });
    await call("DELETE", `data/rows/${id}?entry=s5`);
    expect((await back("s4")).status).toBe(404);
    expect(store.get(id)?.entity.deleted).toBeDefined();
  });
});
