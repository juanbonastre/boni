// Ajustes › Cuenta › «Dispositivos» (D-137), over HTTP as the apps ask: who may see who is in, and who may close whom.
import { randomBytes } from "node:crypto";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { issueSession, SCOPES } from "@boni/identity";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addUser, tokenHash } from "./auth.ts";
import { type Db, openDb } from "./db.ts";
import { Feeds } from "./feeds.ts";
import { type App, makeApp, serve } from "./http.ts";
import { Push } from "./reminders.ts";
import { deviceKeys } from "./webpush.test-util.ts";

const PASSWORD = "una contraseña larga de ejemplo";
let db: Db;
let push: Push;
let app: App;
let servers: Server[];
/** What an external calendar's address answers, and when. */
let feed: () => Promise<string>;
const base = { tailnet: "", public: "" };

beforeEach(async () => {
  db = openDb(":memory:");
  addUser(db, "elena", PASSWORD);
  addUser(db, "bruno", PASSWORD);
  push = new Push(db, { hosts: ["ntfy.example.com"], log: () => {} });
  app = makeApp({ db, key: randomBytes(32), feeds: new Feeds(() => feed()), push });
  servers = [];
  feed = async () => "";
  for (const entry of ["tailnet", "public"] as const) {
    const server = serve(app, entry);
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    base[entry] = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    servers.push(server);
  }
});
afterEach(async () => {
  push.close();
  for (const s of servers) {
    s.closeAllConnections();
    await new Promise((r) => s.close(r));
  }
  app.close();
  db.close();
});

type Listed = {
  id: string;
  name: string;
  lastSeen: number;
  sessions: number;
  here: boolean;
  assistant: boolean;
  apps: string[];
};
type Answer = { status: number; body: { error?: string; closed?: number; devices?: Listed[] } };
const by =
  (token: string, entry: "tailnet" | "public" = "tailnet") =>
  async (method: string, path: string, body?: unknown): Promise<Answer> => {
    const r = await fetch(`${base[entry]}/api/${path}`, {
      method,
      headers: { authorization: `Bearer ${token}` },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: r.status, body: (await r.json()) as Answer["body"] };
  };
async function enter(user: string, device: string, path = "login") {
  const r = await fetch(`${base.tailnet}/api/${path}`, {
    method: "POST",
    body: JSON.stringify({ user, password: PASSWORD, device }),
  });
  const { token } = (await r.json()) as { token: string };
  return { token, call: by(token) };
}
const LIST = ["GET", "data/devices"] as const;
const seen = (a: Answer) => a.body.devices?.map((d) => [d.name, d.here, d.sessions]);
const idOf = (a: Answer, name: string, here = false) =>
  a.body.devices?.find((d) => d.name === name && d.here === here)?.id ?? "";

describe("the devices of an account", () => {
  it("D-137, DT-58 · a lost phone's session is closed from another device: it is out at once, with its notices, and the rest go on", async () => {
    const laptop = await enter("elena", "portatil");
    const phone = await enter("elena", "movil");
    const tablet = await enter("elena", "tableta");
    const endpoint = "https://ntfy.example.com/movil";
    const keys = deviceKeys().keys;
    expect((await phone.call("PUT", "push", { endpoint, for: "notices", keys })).status).toBe(200);
    expect(push.shows(1)).toBe(true);
    const list = await laptop.call(...LIST);
    expect(seen(list)?.[0]).toEqual(["portatil", true, 1]);
    expect(seen(list)?.slice(1).sort()).toEqual([
      ["movil", false, 1],
      ["tableta", false, 1],
    ]);
    // Nothing of a key is said, only what the list shows.
    expect(Object.keys(list.body.devices?.[0] ?? {}).sort()).toEqual(
      ["apps", "assistant", "here", "id", "lastSeen", "name", "sessions"].sort(),
    );
    const closed = await laptop.call("DELETE", `data/devices/${idOf(list, "movil")}`);
    expect(closed).toMatchObject({ status: 200, body: { closed: 1 } });
    expect(seen(closed)).toEqual([
      ["portatil", true, 1],
      ["tableta", false, 1],
    ]);
    expect((await phone.call("GET", "me")).status).toBe(401);
    expect((await phone.call(...LIST)).status).toBe(401);
    expect(push.shows(1)).toBe(false);
    expect((await tablet.call("GET", "me")).status).toBe(200);
    // Pressed twice, or closed from two places: it is closed, and that is no error.
    const again = await tablet.call("DELETE", `data/devices/${idOf(list, "movil")}`);
    expect(again).toMatchObject({ status: 200, body: { closed: 0 } });
    // It may come back, with the password.
    expect((await (await enter("elena", "movil")).call("GET", "me")).status).toBe(200);
  });

  it("D-137 · the one that asks is never closed from its own list: others with its name are, as every browser is «navegador»", async () => {
    const here = await enter("elena", "navegador");
    const other = await enter("elena", "navegador");
    const third = await enter("elena", "navegador");
    const list = await here.call(...LIST);
    expect(seen(list)).toEqual([
      ["navegador", true, 1],
      ["navegador", false, 2],
    ]);
    const r = await here.call("DELETE", `data/devices/${idOf(list, "navegador")}`);
    expect(r.body.closed).toBe(2);
    expect(seen(r)).toEqual([["navegador", true, 1]]);
    for (const x of [other, third]) expect((await x.call("GET", "me")).status).toBe(401);
    // Asked again for its own, it is still in.
    const own = await here.call("DELETE", `data/devices/${idOf(r, "navegador", true)}`);
    expect(own).toMatchObject({ status: 200, body: { closed: 0 } });
  });

  it("D-137 · each device says its app, by how it signed in; one of before, once it opens again (task 395; Boni Calendar's: account.test.ts)", async () => {
    const boni = await enter("elena", "portatil", "v1/login");
    // A phone gives both apps its one name.
    await enter("elena", "movil", "v1/login");
    await enter("elena", "movil");
    const old = await enter("elena", "de antes", "v1/login");
    db.prepare("UPDATE sessions SET app = NULL WHERE token_hash = ?").run(tokenHash(old.token));
    const apps = async () =>
      Object.fromEntries(
        (await boni.call(...LIST)).body.devices?.map((d) => [d.name, d.apps]) ?? [],
      );
    const both = { portatil: ["boni"], movil: ["boni", "calendar"] };
    expect(await apps()).toEqual({ ...both, "de antes": [] });
    await old.call("GET", "v1/home");
    expect(await apps()).toEqual({ ...both, "de antes": ["boni"] });
  });

  it("D-148 · what a closed device had asked and was still on its way is not answered; what another asked is", async () => {
    const laptop = await enter("elena", "portatil");
    const phone = await enter("elena", "movil");
    const externals = [
      { id: "ext-a1", name: "Festivos", url: "https://example.com/a.ics", color: "blue" },
    ];
    expect((await phone.call("PUT", "account/externals", { externals })).status).toBe(200);
    let answer = (_: string) => {};
    let asked = 0;
    feed = () => {
      asked++;
      return new Promise((r) => {
        answer = r;
      });
    };
    const theirs = phone.call("GET", "external?id=ext-a1&fresh");
    const mine = laptop.call("GET", "external?id=ext-a1&fresh");
    await expect.poll(() => asked).toBeGreaterThan(0);
    const id = idOf(await laptop.call(...LIST), "movil");
    expect((await laptop.call("DELETE", `data/devices/${id}`)).body.closed).toBe(1);
    answer("BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n");
    expect(await theirs).toEqual({ status: 401, body: { error: "unauthorized" } });
    expect((await mine).status).toBe(200);
    // Signing out itself ends the session it came with, and is answered.
    expect((await laptop.call("POST", "logout")).status).toBe(200);
    expect((await laptop.call("GET", "me")).status).toBe(401);
  });

  it("D-137 · another account's device is neither listed nor closed, and is answered as one that does not exist", async () => {
    const elena = await enter("elena", "portatil");
    const bruno = await enter("bruno", "movil");
    const his = idOf(await bruno.call(...LIST), "movil", true);
    expect(his).not.toBe("");
    expect(seen(await elena.call(...LIST))).toEqual([["portatil", true, 1]]);
    const theirs = await elena.call("DELETE", `data/devices/${his}`);
    expect(theirs).toEqual({ status: 404, body: { error: "not-found" } });
    expect(await elena.call("DELETE", "data/devices/nohay")).toEqual(theirs);
    // Nor by its name, which the administrator's command takes.
    expect(await elena.call("DELETE", "data/devices/portatil")).toEqual(theirs);
    expect((await bruno.call("GET", "me")).status).toBe(200);
  });

  it("D-137 · a shared device, an assistant's key, the public entry and nobody at all neither see the list nor close anyone", async () => {
    const laptop = await enter("elena", "portatil");
    const tv = await enter("elena", "tele");
    db.prepare("UPDATE devices SET trust = 'shared' WHERE name = 'tele'").run();
    const key = issueSession(db, "elena", "asistente", { listener: "tailnet", scope: SCOPES });
    const id = idOf(await laptop.call(...LIST), "tele");
    const refused: [ReturnType<typeof by>, number, string][] = [
      [tv.call, 403, "personal-device-only"],
      [by(key?.token ?? ""), 403, "mcp-only"],
      [by(laptop.token, "public"), 404, "not-found"],
      [by("nadie"), 401, "unauthorized"],
    ];
    const asks: [string, string][] = [
      ["GET", "data/devices"],
      ["DELETE", `data/devices/${id}`],
    ];
    for (const [call, status, error] of refused)
      for (const ask of asks)
        expect(await call(...ask), `${error} ${ask[0]}`).toEqual({ status, body: { error } });
    expect((await tv.call("GET", "me")).status).toBe(200);
    // An assistant's key is a way in too: said as what it is, and closed as any other.
    const list = await laptop.call(...LIST);
    expect(list.body.devices?.map((d) => [d.name, d.assistant]).sort()).toEqual([
      ["asistente", true],
      ["portatil", false],
      ["tele", false],
    ]);
    const r = await laptop.call("DELETE", `data/devices/${idOf(list, "asistente")}`);
    expect(r.body.closed).toBe(1);
  });
});
