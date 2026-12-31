// What the apps and the assistants get of the series, over HTTP (docs/datos.md §6.5): only from the owner's own device, only what each assistant may read, an event made of a stay (DT-20, DT-26, DT-27, DT-28).
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { issueSession } from "@boni/identity";
import { seriesScope } from "@boni/store";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Reached } from "../accessList.ts";
import { AgentHost } from "../agent.ts";
import { addUser } from "../auth.ts";
import { type Db, openDb } from "../db.ts";
import { Feeds } from "../feeds.ts";
import { type App, makeApp, serve } from "../http.ts";
import { LoginGuard } from "../limits.ts";
import { recordOrigin } from "../origin.ts";
import { applyRoles, rolesToSet } from "../roles.ts";
import { calendarDef, seed } from "../seed.test-util.ts";
import { SITUATIONS } from "../situations.ts";
import type { SeriesTold, SeriesView } from "./service.ts";

const HOUR = 3_600_000;
/** A day of invented life: at home, a walk, a gym, home again. */
const DAY = Date.UTC(2026, 10, 3);
const NOW = DAY + 20 * HOUR;
const HOME = { lat: 40.4, lon: -3.7 };
const GYM = { lat: 40.42, lon: -3.69 };
const points = (at: { lat: number; lon: number }, from: number, to: number) => {
  const out: { at: number; n: number; values: Record<string, number> }[] = [];
  for (let t = from; t < to; t += 5 / 60)
    out.push({ at: Math.round(DAY + t * HOUR), n: 0, values: { ...at, accuracy: 15 } });
  return out;
};
const ROWS = [...points(HOME, 7, 17), ...points(GYM, 17.25, 18.5), ...points(HOME, 18.75, 19.5)];

let dir: string;
let db: Db;
let host: AgentHost;
let app: App;
let http: HttpServer;
let base = "";
const tokens: Record<string, string> = {};
let ids = new Map<string, string>();

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-obs-http-"));
  db = openDb(join(dir, "system.db"));
  addUser(db, "ana", "una contraseña larga de ejemplo");
  addUser(db, "luis", "otra contraseña larga de ejemplo");
  host = new AgentHost({ dataDir: dir, providers: null, now: () => NOW });
  ids = seed(
    host.store(1),
    [
      {
        key: "agenda",
        name: "Agenda",
        folder: "agenda/",
        calendar: calendarDef("agenda", "Agenda", "agenda"),
      },
      { key: "tarea", name: "Tarea", folder: "tareas/", fields: { dia: "date" } },
      {
        key: "diario",
        name: "Diario",
        folder: "diario/",
        ai: "restricted",
        fields: { dia: "date" },
      },
      { key: "salud", name: "Salud", folder: "salud/", ai: "opaque", fields: { dia: "date" } },
    ],
    {
      "agenda/clase.md":
        '---\ntitle: "Clase inventada"\ndate: "2026-11-03"\nstartTime: "10:00"\nendTime: "11:30"\n---\n',
      "agenda/otra.md": '---\ntitle: "De otro mes"\ndate: "2026-12-03"\nstartTime: "10:00"\n---\n',
      "tareas/pan.md": '---\ntitle: "Comprar pan"\ndia: "2026-11-03"\n---\n',
      "diario/hoy.md": '---\ntitle: "Secreto del diario"\ndia: "2026-11-03"\n---\n',
      "salud/cita.md": '---\ntitle: "Secreto de salud"\ndia: "2026-11-03"\n---\n',
    },
  );
  applyRoles(host.store(1), rolesToSet(host.store(1)).found, "prueba");
  const { types } = host.store(1).schema();
  for (const key of ["tarea", "diario", "salud"]) {
    const t = Object.values(types).find((x) => x.key === key);
    const f = t?.fields.find((x) => x.key === "dia");
    if (!t || !f) throw new Error(`no ${key}`);
    host
      .store(1)
      .applySchema(
        { op: "set_roles", type: t.id, roles: { date: f.id } },
        { actor: "user", device: "prueba" },
      );
  }
  app = makeApp({
    db,
    key: randomBytes(32),
    feeds: new Feeds(async () => ""),
    guard: new LoginGuard({ perUser: 50, perAddress: 100, windowMs: 60_000, perMinute: 100 }),
    agent: host,
    write: true,
    now: () => NOW,
  });
  http = serve(app, "tailnet");
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", () => r()));
  base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  const session = (as: string, name: string, device: string, o: Record<string, unknown> = {}) => {
    tokens[as] = issueSession(db, name, device, { listener: "tailnet", ...o })?.token as string;
  };
  session("movil", "ana", "movil", { kind: "android" });
  session("viejo", "ana", "movil-viejo", { kind: "android" });
  session("nuevo", "ana", "movil-nuevo", { kind: "android" });
  session("luis", "luis", "movil-luis", { kind: "android" });
  session("claude", "ana", "claude", { scope: ["read"] });
  session("codex", "ana", "codex", { scope: ["read"] });
  session("prestado", "ana", "prestado", { kind: "browser", listener: "public" });
});
afterAll(async () => {
  http.closeAllConnections();
  await new Promise((r) => http.close(r));
  app.close();
  host.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

async function ask<T = Record<string, unknown>>(
  method: string,
  path: string,
  body?: unknown,
  as = "movil",
) {
  const r = await fetch(`${base}/api/observations${path}`, {
    method,
    headers: { authorization: `Bearer ${tokens[as]}`, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: r.status, json: (await r.json()) as T };
}
async function timeline(as: string, args: unknown = { from: "2026-11-03", to: "2026-11-03" }) {
  const r = await fetch(`${base}/api/mcp`, {
    method: "POST",
    headers: { authorization: `Bearer ${tokens[as]}`, "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "timeline", arguments: args },
    }),
  });
  const { result } = (await r.json()) as {
    result: { content: { text: string }[]; isError?: boolean };
  };
  const text = result.content[0]?.text ?? "";
  return { error: !!result.isError, text, json: result.isError ? null : JSON.parse(text) };
}
const day = `?from=${DAY}&to=${DAY + 24 * HOUR}`;
const segments = async () => {
  const r = await ask<{ series: SeriesTold[] }>("GET", `/segments${day}`);
  return r.json.series[0]?.segments ?? [];
};
const gym = async () => {
  const x = (await segments()).find(
    (s) => s.kind === "stay" && Math.abs((s.lat ?? 0) - GYM.lat) < 0.005,
  );
  if (!x) throw new Error("no stay at the gym");
  return x;
};

/** Each test's own start, whatever ran before it: the day recorded, the gym named or not, seen by the models or not. */
async function recorded(o: { gym?: string; ai?: "visible" | "restricted" } = {}) {
  await ask("POST", "", { series: "location" });
  expect((await ask("POST", "/location/rows", { rows: ROWS })).status).toBe(200);
  await ask("PUT", "/location/place", { ...GYM, ...(o.gym ? { name: o.gym } : {}) });
  await ask("PUT", "/location", { ai: o.ai ?? "restricted" });
}

describe("what Boni records, over HTTP", () => {
  it("DT-23: nothing is recorded until a device of his turns a series on; what it sends again is not there twice", async () => {
    expect((await ask("GET", "")).json).toEqual({ series: [], known: ["location"] });
    expect((await ask("POST", "/location/rows", { rows: ROWS })).status).toBe(404);
    expect((await ask("POST", "", { series: "constructor" })).status).toBe(404);
    const on = await ask<SeriesView>("POST", "", { series: "location" });
    expect(on.json).toMatchObject({
      on: true,
      ai: "restricted",
      rows: 0,
      device: "movil",
      interfaces: ["dated", "place"],
    });
    expect((await ask("POST", "/location/rows", { rows: ROWS })).json).toMatchObject({
      added: ROWS.length,
    });
    expect((await ask("POST", "/location/rows", { rows: ROWS })).json).toMatchObject({
      added: 0,
      same: ROWS.length,
    });
    for (const rows of [null, [null], [{ at: DAY, n: 1 }], [{ at: "x", n: 1, values: {} }]])
      expect((await ask("POST", "/location/rows", { rows })).status).toBe(400);
    // This server's clock may be the one that is wrong: the phone keeps it and sends it again.
    expect(
      await ask("POST", "/location/rows", { rows: [{ at: NOW * 2, n: 1, values: { ...HOME } }] }),
    ).toMatchObject({ status: 425, json: { error: "early" } });
    await ask("PUT", "/location", { on: false });
    expect(await ask("POST", "/location/rows", { rows: ROWS })).toMatchObject({
      status: 409,
      json: { error: "off" },
    });
    // Only the phone that records it turns it on (D-99): not another device, nor its settings.
    expect((await ask("PUT", "/location", { on: true }, "viejo")).status).toBe(400);
    expect((await ask("PUT", "/location", { on: true })).status).toBe(400);
    expect((await ask("POST", "", { series: "location" })).json).toMatchObject({ on: true });
    // Another phone of his that still recorded is told to stop: two phones would make trips nobody made.
    expect(await ask("POST", "/location/rows", { rows: ROWS }, "viejo")).toMatchObject({
      status: 409,
      json: { error: "off" },
    });
    for (const bad of [
      {},
      { on: "sí" },
      { ai: "opaque" },
      { keepMonths: 0 },
      { on: true, name: "x" },
    ])
      expect((await ask("PUT", "/location", bad)).status).toBe(400);
  });

  it("DT-23: a phone with a new name since its last login goes on, and turns nothing on by itself", async () => {
    await recorded();
    const claim = (was: string, as = "nuevo") =>
      ask<SeriesView>("POST", "", { series: "location", was }, as);
    expect((await claim("otro")).status).toBe(409);
    expect((await claim("movil")).json).toMatchObject({ on: true, device: "movil-nuevo" });
    // Its answer was lost on the way: asked again, the same.
    expect((await claim("movil")).status).toBe(200);
    expect((await ask("POST", "/location/rows", { rows: [] }, "nuevo")).status).toBe(200);
    await ask("PUT", "/location", { on: false });
    expect(await claim("movil")).toMatchObject({ status: 409, json: { error: "off" } });
    expect((await ask<{ series: SeriesView[] }>("GET", "")).json.series[0]?.on).toBe(false);
    await recorded();
  });

  it("D-99: only his own device reads it: no other account, no device lent, no token of an assistant's", async () => {
    expect((await ask("GET", "", undefined, "luis")).json).toMatchObject({ series: [] });
    expect((await ask("GET", `/location/count${day}`, undefined, "luis")).status).toBe(404);
    for (const as of ["prestado", "claude", "nadie"])
      for (const path of ["", `/segments${day}`])
        expect([401, 403]).toContain((await ask("GET", path, undefined, as)).status);
  });

  it("DT-27: the day has his stays and trips, and a place is called as he named it", async () => {
    await recorded();
    const got = await segments();
    expect(got.map((s) => s.kind)).toEqual(["stay", "trip", "stay", "trip", "stay"]);
    expect(got.map((s) => s.open)).toEqual([false, false, false, false, true]);
    expect(got[2]?.from).toBeGreaterThanOrEqual(DAY + 17 * HOUR);
    expect(got.every((s) => s.place === null)).toBe(true);
    const at = got[2] as { lat: number; lon: number };
    expect(
      (await ask("PUT", "/location/place", { lat: at.lat, lon: at.lon, name: "Gimnasio" })).json,
    ).toMatchObject({
      places: [{ name: "Gimnasio" }],
    });
    expect((await gym()).place).toBe("Gimnasio");
    // Asked too wide, or the wrong way round.
    for (const q of [`?from=${DAY}&to=${DAY}`, `?from=0&to=${NOW}`, "?from=x&to=2", ""])
      expect((await ask("GET", `/segments${q}`)).status).toBe(400);
  });

  it("DT-20: an assistant reads his day beside his notes only when he says so, and one of them can be left out", async () => {
    await recorded({ gym: "Gimnasio" });
    const closed = await timeline("claude");
    expect(closed.json.where).toEqual([]);
    const notes = closed.json.notes as Record<string, unknown>[];
    expect(notes.map((n) => n.start)).toEqual(["2026-11-03", "2026-11-03T10:00"]);
    expect(closed.text).toContain("Comprar pan");
    // Neither what is kept from the models nor what they only know that exists.
    expect(closed.text).not.toContain("Secreto");
    expect(closed.text).not.toContain(ids.get("salud/cita.md"));

    await ask("PUT", "/location", { ai: "visible" });
    const open = await timeline("claude");
    expect(open.json.where.map((w: { kind: string; place?: string }) => w.place ?? w.kind)).toEqual(
      [
        expect.stringMatching(/^40\.4/),
        "trip",
        "Gimnasio",
        "trip",
        expect.stringMatching(/^40\.4/),
      ],
    );
    // Among the permissions there is one row for each assistant, who can only read it or not.
    const access = async (method = "GET", body?: unknown, as = "movil") => {
      const scope = encodeURIComponent(seriesScope("location"));
      const r = await fetch(`${base}/api/agent/access${body ? `/${scope}` : ""}`, {
        method,
        headers: { authorization: `Bearer ${tokens[as]}`, "content-type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      return {
        status: r.status,
        json: (await r.json()) as { types: { id: string; actors: Reached[] }[] },
      };
    };
    await timeline("codex");
    const reached = (await access()).json.types.find((t) => t.id === seriesScope("location"));
    expect(reached?.actors).toContainEqual({
      actor: "mcp:codex",
      kind: "assistant",
      name: "codex",
      most: "read",
      set: null,
      level: "read",
      options: ["none"],
      // Seen whole or not at all.
      parts: [],
      above: 0,
      partOptions: [],
      needs: [],
    });
    expect(reached?.actors.every((x) => x.kind === "assistant")).toBe(true);
    // A device he lent is not even told that there is such a thing.
    const lent = await access("GET", undefined, "prestado");
    expect(JSON.stringify(lent.json)).not.toContain(seriesScope("location"));
    expect((await access("PUT", { actor: "mcp:codex", level: "write" })).status).toBe(400);
    expect((await access("PUT", { actor: "mcp:codex", level: "none" }, "prestado")).status).toBe(
      403,
    );
    expect((await access("PUT", { actor: "mcp:codex", level: "none" })).status).toBe(200);
    expect((await timeline("codex")).json.where).toEqual([]);
    expect((await timeline("claude")).json.where).toHaveLength(5);
    // What it was told is in the audit, as every reading of a model's.
    expect(
      host
        .store(1)
        .audit.actions({ limit: 50 })
        .some((x) => x.tool === "observations.read" && x.by === "mcp:claude"),
    ).toBe(true);
    for (const bad of [
      {},
      { from: "2026-11-03", to: "2026-11-02" },
      { from: "2026-01-01", to: "2026-12-31" },
    ])
      expect((await timeline("claude", bad)).error).toBe(true);
  });

  it("D-179 · «Sitios» are his personal devices' only, and there once the situations are; deleting a stretch says which it has", async () => {
    await recorded({ gym: "Gimnasio" });
    const x = await gym();
    const places = async (method: string, path = "", body?: unknown, as = "movil") => {
      const r = await fetch(`${base}/api/data/places${path}`, {
        method,
        headers: { authorization: `Bearer ${tokens[as]}`, "content-type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      return { status: r.status, json: (await r.json()) as Record<string, unknown> };
    };
    const count = async () =>
      (await ask("GET", `/location/count?from=${x.from}&to=${x.to}`)).json.places;
    SITUATIONS.on = false;
    expect([(await places("GET")).status, await count()]).toEqual([404, undefined]);
    SITUATIONS.on = true;
    try {
      const [named] = (await places("GET")).json.places as { id: string }[];
      expect(named).toEqual({
        id: named?.id,
        name: "Gimnasio",
        lat: x.lat,
        lon: x.lon,
        used: false,
      });
      for (const as of ["claude", "prestado", "nadie"])
        expect([401, 403, 404]).toContain((await places("GET", "", undefined, as)).status);
      expect((await places("GET", "", undefined, "luis")).json).toEqual({ places: [] });

      const here = { name: "Biblioteca inventada", lat: 41, lon: -3 };
      const made = await places("POST", "", here);
      expect(made.json.places).toHaveLength(2);
      const id = made.json.made as string;
      for (const [body, code] of [
        [{ ...here, name: "biblioteca INVENTADA", lat: 42 }, 409],
        [{ ...here, name: "Al lado", lat: 41.0005 }, 409],
        [{ ...here, name: " " }, 400],
        [{ ...here, name: "a".repeat(61) }, 400],
        [{ ...here, lat: 91 }, 400],
        [{ ...here, lat: "41" }, 400],
        [{ ...here, own: false }, 400],
        [null, 400],
      ] as const)
        expect((await places("POST", "", body)).status, JSON.stringify(body)).toBe(code);
      expect((await places("PUT", `/${id}`, { name: "Gimnasio" })).status).toBe(409);
      expect((await places("PUT", `/${id}`, { name: "Biblioteca", lat: 1 })).status).toBe(400);
      expect((await places("PUT", "/p_otro", { name: "Otra" })).status).toBe(404);
      expect((await places("PUT", `/${id}`, { name: "Biblioteca" })).status).toBe(200);
      expect((await places("DELETE", `/${id}`)).json.places).toEqual([named]);
      expect((await places("DELETE", `/${id}`)).status).toBe(404);

      expect(await count()).toEqual([{ id: named?.id, name: "Gimnasio" }]);
      const span = { from: x.from, to: x.to };
      expect((await ask("POST", "/location/cuts", { ...span, places: "x" })).status).toBe(400);
      const cut = await ask<SeriesView>("POST", "/location/cuts", { ...span, places: [named?.id] });
      expect([cut.status, (await places("GET")).json.places]).toEqual([200, []]);
      await ask("POST", `/cuts/${cut.json.trash[0]?.id}/restore`);
      expect((await places("GET")).json.places).toEqual([named]);
    } finally {
      SITUATIONS.on = false;
    }
  });

  it("DT-28: an event made from a stay keeps where it came from, and stays when the stretch is deleted", async () => {
    await recorded({ gym: "Gimnasio", ai: "visible" });
    const x = await gym();
    const made = await ask<{ id: string }>("POST", "/location/promote", {
      from: x.from,
      to: x.to,
      title: "Entrenar",
      calendar: "agenda",
    });
    expect(made).toMatchObject({ status: 200 });
    const s = host.store(1).get(made.json.id);
    const t = host.store(1).schema().types[s?.entity.type ?? ""];
    const of = (key: string) => {
      const f = t?.fields.find((y) => y.key.toLowerCase() === key.toLowerCase());
      return { value: s?.entity.values[f?.id ?? ""], label: s?.labels[f?.id ?? ""] };
    };
    expect(of("date").value).toBe("2026-11-03");
    // Its name alone: the event is read by who may not read the series.
    expect(of("location").value).toBe("Gimnasio");
    expect(of("location").label).toMatchObject({ sensitivity: "sensitive", integrity: "own" });
    expect(recordOrigin(host.store(1), made.json.id, { mailAccount: null })?.series).toEqual({
      id: "location",
      from: x.from,
      to: x.to,
    });
    // Late points moved its start since he saw it: it is still the stay, not the trip that ended where it began.
    const moved = await ask<{ id: string }>("POST", "/location/promote", {
      from: x.from - 10 * 60_000,
      to: x.to,
      title: "Entrenar tarde",
      calendar: "agenda",
    });
    expect(recordOrigin(host.store(1), moved.json.id, { mailAccount: null })?.series).toMatchObject(
      { from: x.from, to: x.to },
    );
    for (const bad of [
      { from: x.from, to: x.to, title: " ", calendar: "agenda" },
      { from: x.from, to: x.to, title: "x".repeat(501), calendar: "agenda" },
      { from: x.to, to: x.from, title: "x", calendar: "agenda" },
    ])
      expect((await ask("POST", "/location/promote", bad)).status).toBe(400);
    expect(
      (
        await ask("POST", "/location/promote", {
          from: x.from,
          to: x.to,
          title: "x",
          calendar: "no",
        })
      ).status,
    ).toBe(404);

    const { rows: before } = (await ask("GET", "/location")).json as { rows?: number };
    expect(before).toBeUndefined(); // no such route: the list says it
    const count = await ask<{ rows: number }>("GET", `/location/count?from=${x.from}&to=${x.to}`);
    expect(count.json.rows).toBe(15);
    const cut = await ask<SeriesView>("POST", "/location/cuts", { from: x.from, to: x.to });
    expect(cut.json.rows).toBe(ROWS.length - 15);
    expect((await segments()).some((y) => y.place === "Gimnasio")).toBe(false);
    expect((await timeline("claude")).text).not.toContain('"place":"Gimnasio"');
    expect(host.store(1).get(made.json.id)).not.toBeNull();
    // Taken back it is all there; deleted now it is gone, and is not taken again.
    const id = cut.json.trash[0]?.id;
    expect((await ask<SeriesView>("POST", `/cuts/${id}/restore`)).json).toMatchObject({
      rows: ROWS.length,
      trash: [],
    });
    const again = await ask<SeriesView>("POST", "/location/cuts", { from: x.from, to: x.to });
    const gone = await ask<SeriesView>("DELETE", `/cuts/${again.json.trash[0]?.id}`);
    expect(gone.json).toMatchObject({ rows: ROWS.length - 15, trash: [] });
    expect((await ask("POST", `/cuts/${again.json.trash[0]?.id}/restore`)).status).toBe(404);
    expect((await ask("DELETE", "/cuts/nada")).status).toBe(404);
    expect((await ask("POST", "/location/rows", { rows: ROWS })).json).toMatchObject({
      added: 0,
      cut: 15,
    });
    expect(host.store(1).get(made.json.id)).not.toBeNull();
    const tools = host
      .store(1)
      .audit.actions({ limit: 100 })
      .map((y) => y.tool);
    for (const tool of ["open", "set", "cut", "uncut", "purge"])
      expect(tools).toContain(`observations.${tool}`);
  });
});
