import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fakePlanner } from "@boni/agent";
import { label, newId } from "@boni/entities";
import { endSessions } from "@boni/identity";
import { cpu, settle, TIMED, under } from "@boni/pace";
import { MAX_UPLOAD_BYTES } from "@boni/store";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AgentHost } from "./agent.ts";
import { addUser } from "./auth.ts";
import { createRow } from "./data.ts";
import { type Db, openDb } from "./db.ts";
import { DROP_FOLDER, dropName } from "./drops.ts";
import { Feeds } from "./feeds.ts";
import { fileFacts } from "./fileActions.ts";
import { type App, carriesFile, makeApp, serve } from "./http.ts";
import { LoginGuard } from "./limits.ts";
import { FILE_FIELD, FOLDER_FIELD } from "./paths.ts";

/**
 * A file dropped on Boni's window (docs/sistema.md §4.7, A-24), over HTTP: kept in his files as it arrives, in a
 * folder by month, whether or not its message is sent; refused past 1 GB with a word; and never whole in the server's
 * memory, going in or coming out. The files collection is shaped like his (a generated id, «Archivos», «Carpeta»).
 */
const PASSWORD = "una contraseña larga de ejemplo";
const own = label("user", "personal", [{ kind: "user-edit", id: "ejemplo" }]);
const ARCHIVOS = newId("t");
const NOMBRE = newId("f");
const NOW = Date.UTC(2026, 10, 12, 9, 0);
let dir: string;
let db: Db;
let app: App;
let host: AgentHost;
let server: Server;
let base: string;
let token: string;
/** What the planner answers, turn by turn. */
const plans: unknown[] = [];

async function login(device = "portatil-ejemplo") {
  const r = await fetch(`${base}/api/login`, {
    method: "POST",
    body: JSON.stringify({ user: "elena", password: PASSWORD, device }),
  });
  return ((await r.json()) as { token: string }).token;
}
/** A name as the apps put it in the query: every character but letters, digits and `-_.` escaped. */
const queryName = (name: string) =>
  encodeURIComponent(name).replace(/[!'()*~]/g, (c) => `%${c.charCodeAt(0).toString(16)}`);
const upload = async (name: string, body: BodyInit, init: RequestInit = {}, end = "") => {
  const r = await fetch(`${base}/api/data/files/upload?name=${queryName(name)}${end}`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
    body,
    ...init,
  });
  return { status: r.status, body: (await r.json()) as Record<string, unknown> };
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-drops-"));
  db = openDb(join(dir, "system.db"));
  addUser(db, "elena", PASSWORD);
  const planner = fakePlanner([]);
  planner.complete = async () => ({
    json: plans.shift(),
    usage: { input: 1, output: 1 },
    model: "fake",
  });
  host = new AgentHost({
    dataDir: dir,
    providers: { planner, reader: fakePlanner([]) },
    now: () => NOW,
    tz: "Europe/Madrid",
  });
  app = makeApp({
    db,
    key: randomBytes(32),
    feeds: new Feeds(async () => ""),
    guard: new LoginGuard({ perUser: 50, perAddress: 100, windowMs: 60_000, perMinute: 100 }),
    agent: host,
    now: () => NOW,
  });
  server = serve(app, "tailnet");
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  host.store(1).applySchema(
    {
      op: "create_type",
      type: {
        id: ARCHIVOS,
        key: "archivos",
        name: "Archivos",
        fields: [
          { id: NOMBRE, key: "nombre", name: "Nombre", type: "text", label: own },
          { id: FILE_FIELD, key: "boni-archivo", name: "Archivo", type: "file", label: own },
          { id: FOLDER_FIELD, key: "carpeta", name: "Carpeta", type: "text", label: own },
        ],
        titleField: NOMBRE,
        sensitivity: "personal",
        schemaVersion: 1,
        label: own,
      },
    },
    { actor: "user" },
  );
  token = await login();
}, 120_000);

afterAll(async () => {
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  app.close();
  host.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const FOLDER = `${DROP_FOLDER}/2026-11`;
const rowsIn = () =>
  host
    .store(1)
    .entities(ARCHIVOS)
    .map((e) => ({
      name: e.values[NOMBRE],
      folder: e.values[FOLDER_FIELD],
      sha: e.values[FILE_FIELD] as string,
    }));

describe("a file dropped on Boni's window (A-24)", () => {
  it("is kept in his files as it is dropped, sent or not, in the month's folder; a second of that name is «(2)»", async () => {
    const pdf = Buffer.from("%PDF-1.7 factura inventada\n%%EOF\n", "latin1");
    const a = await upload("Factura FAC-2026-0142 (taller).pdf", pdf);
    expect(a.status).toBe(200);
    expect(a.body).toMatchObject({
      name: "Factura FAC-2026-0142 (taller).pdf",
      type: ARCHIVOS,
      mime: "application/pdf",
      size: pdf.length,
      folder: FOLDER,
      state: "text",
    });
    const b = await upload("Factura FAC-2026-0142 (taller).pdf", pdf);
    expect(b.body.name).toBe("Factura FAC-2026-0142 (taller) (2).pdf");
    const photo = await upload("tique ñ.jpg", Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
    expect(photo.body).toMatchObject({ mime: "image/jpeg", state: "image" });
    // No message was sent, no turn ran: the rows are there.
    expect(rowsIn().map((r) => [r.name, r.folder])).toEqual([
      ["Factura FAC-2026-0142 (taller).pdf", FOLDER],
      ["Factura FAC-2026-0142 (taller) (2).pdf", FOLDER],
      ["tique ñ.jpg", FOLDER],
    ]);
    const got = await fetch(`${base}/api/data/files/${rowsIn()[0]?.sha}`, {
      headers: { authorization: `Bearer ${token}` },
    });
    expect([got.status, got.headers.get("content-length")]).toEqual([200, String(pdf.length)]);
    expect(Buffer.from(await got.arrayBuffer()).equals(pdf)).toBe(true);
  });

  it("refuses a bad name, an empty file, and one that says it is over 1 GB before reading any of it", async () => {
    expect(dropName("../../etc/passwd")).toBeNull();
    expect(dropName(".oculto")).toBeNull();
    expect(dropName("  extracto noviembre.csv ")).toBe("extracto noviembre.csv");
    expect((await upload("carpeta/archivo.pdf", "x")).body).toEqual({ error: "bad-name" });
    expect((await upload("vacío.txt", "")).body).toEqual({ error: "empty" });
    const before = rowsIn().length;
    // Only the headers go: the answer comes without a byte of the body.
    const answer = await new Promise<{ status?: number; body: string }>((ok, fail) => {
      const req = request(
        `${base}/api/data/files/upload?name=${queryName("vídeo grande.mp4")}`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${token}`,
            "content-length": String(MAX_UPLOAD_BYTES + 1),
          },
        },
        (res) => {
          let body = "";
          res.on("data", (c) => {
            body += c;
          });
          res.on("end", () => ok({ status: res.statusCode, body }));
        },
      );
      req.on("error", fail);
      req.flushHeaders();
    });
    expect(answer).toEqual({ status: 413, body: JSON.stringify({ error: "too-big" }) });
    expect(rowsIn().length).toBe(before);
  });

  it("added to a collection of files (task 213) is a row of it with its values, in one change, and not in the conversation's folder; the trash and its Undo keep its file", async () => {
    const store = host.store(1);
    const place = (values?: unknown, into = ARCHIVOS) =>
      `&into=${into}${values === undefined ? "" : `&values=${encodeURIComponent(JSON.stringify(values))}`}`;
    const add = async (name: string, end: string, body: BodyInit = "acta inventada") => {
      const r = await fetch(`${base}/api/data/files/upload?name=${queryName(name)}${end}`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body,
      });
      return { status: r.status, body: (await r.json()) as Record<string, unknown> };
    };
    const a = await add("acta.pdf", place());
    expect(a.status).toBe(200);
    expect(a.body.values).toMatchObject({ [NOMBRE]: "acta.pdf", [FILE_FIELD]: expect.any(String) });
    expect(a.body.values).not.toHaveProperty(FOLDER_FIELD);
    // Beside another of its name it is «(2)»; in another folder, given with it, it keeps its name.
    expect((await add("acta.pdf", place({}))).body.name).toBe("acta (2).pdf");
    const c = await add("acta.pdf", place({ [FOLDER_FIELD]: "actas" }));
    expect(c.body).toMatchObject({ name: "acta.pdf", folder: "actas" });
    expect(store.log({ target: c.body.id as string })).toHaveLength(1);
    // What cannot be is refused, and nothing is made: no such collection, values that are not the collection's.
    const before = rowsIn().length;
    expect(await add("x.pdf", place(undefined, "t_no"))).toEqual({
      status: 400,
      body: { error: "bad-into" },
    });
    expect((await add("x.pdf", `${place()}&values=no`)).body).toEqual({ error: "bad-values" });
    expect((await add("x.pdf", place({ f_no: 1 }))).status).toBe(400);
    expect(rowsIn().length).toBe(before);
    const row = (path: string, method: string) =>
      fetch(`${base}/api/data/rows/${c.body.id}${path}`, {
        method,
        headers: { authorization: `Bearer ${token}` },
      });
    expect((await row("", "DELETE")).status).toBe(200);
    expect(rowsIn().length).toBe(before - 1);
    expect((await row("/restore", "POST")).status).toBe(200);
    expect(rowsIn().at(-1)?.sha).toBeDefined();
    expect(rowsIn().length).toBe(before);
  });

  describe("sent again with the id its device gave it (task 315)", () => {
    const store = () => host.store(1);
    const send = (name: string, body: string, id: string, end = "") =>
      upload(name, body, {}, `${end}&id=${id}`);
    const paste = async (body: Record<string, unknown>) => {
      const r = await fetch(`${base}/api/data/files`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      });
      return { status: r.status, body: (await r.json()) as Record<string, unknown> };
    };
    const b64 = (s: string) => Buffer.from(s).toString("base64");

    it("A-24 · is the row it made, as it is now; with another id the same bytes and name are another file", async () => {
      const before = rowsIn().length;
      const id = newId("e");
      const first = await send("foto once.jpg", "la foto", id);
      expect(first).toMatchObject({ status: 200, body: { id, name: "foto once.jpg" } });
      expect(await send("foto once.jpg", "la foto", id)).toEqual(first);
      store().update(id, { [NOMBRE]: { value: "La playa.jpg", label: own } }, { actor: "user" });
      expect((await send("foto once.jpg", "la foto", id)).body).toMatchObject({
        id,
        name: "La playa.jpg",
      });
      expect(rowsIn().length).toBe(before + 1);
      const other = await send("foto once.jpg", "la foto", newId("e"));
      expect(other.body.id).not.toBe(id);
      expect(rowsIn().length).toBe(before + 2);
    });

    it("A-24 · two sendings of it at the same time make one row", async () => {
      const before = rowsIn().length;
      const id = newId("e");
      const both = await Promise.all([1, 2].map(() => send("a la vez.jpg", "a la vez", id)));
      expect(both.map((x) => x.body.id)).toEqual([id, id]);
      expect(rowsIn().length).toBe(before + 1);
    });

    it("A-24 · pasted in a page, the same; and other bytes with its id are not joined to it", async () => {
      const before = rowsIn().length;
      const id = newId("e");
      const body = { name: "captura once.png", data: b64("captura"), id };
      const first = await paste(body);
      expect(first).toMatchObject({ status: 200, body: { id, name: "captura once.png" } });
      expect(await paste(body)).toEqual(first);
      expect(await paste({ ...body, data: b64("otra cosa") })).toEqual({
        status: 409,
        body: { error: "taken" },
      });
      expect(rowsIn().length).toBe(before + 1);
    });

    it("A-24 · its row deleted, moved elsewhere, or not a file's: «taken», and nothing is made; an id that is none is refused", async () => {
      const id = newId("e");
      await send("borrada.jpg", "borrada", id, `&into=${ARCHIVOS}`);
      const before = rowsIn().length;
      const taken = { status: 409, body: { error: "taken" } };
      expect(await send("borrada.jpg", "otros bytes", id)).toEqual(taken);
      store().remove(id, { actor: "user" });
      expect(await send("borrada.jpg", "borrada", id)).toEqual(taken);
      expect(await paste({ name: "borrada.jpg", data: b64("borrada"), id })).toEqual(taken);
      store().purge([id], { actor: "user" });
      expect(await send("borrada.jpg", "borrada", id)).toEqual(taken);
      expect(rowsIn().length).toBe(before - 1);
      // Of a record that no file made.
      const note = createRow(store(), ARCHIVOS, { [NOMBRE]: "Una nota" }).id;
      expect(await send("nota.jpg", "nota", note)).toEqual(taken);
      // In another collection by now: added to this one again, it is another; for the conversation it is that one.
      const moved = newId("e");
      await send("movida.jpg", "movida", moved, `&into=${ARCHIVOS}`);
      const OTHER = newId("t");
      const def = store().schema().types[ARCHIVOS];
      store().applySchema(
        { op: "create_type", type: { ...def, id: OTHER, key: "otros", name: "Otros" } as never },
        { actor: "user" },
      );
      store().retype(moved, OTHER, { actor: "user" });
      expect(await send("movida.jpg", "movida", moved, `&into=${ARCHIVOS}`)).toEqual(taken);
      expect((await send("movida.jpg", "movida", moved)).body).toMatchObject({
        id: moved,
        type: OTHER,
      });
      for (const bad of ["e_1", "../x", "e_01JARCHIVO"])
        expect(await send("x.jpg", "x", encodeURIComponent(bad)), bad).toEqual({
          status: 400,
          body: { error: "bad-id" },
        });
      expect((await paste({ name: "x.jpg", data: b64("x"), id: 7 })).body).toEqual({
        error: "bad-id",
      });
    });
  });

  it("cut off halfway (the page reloaded, the network gone) leaves no row (task 213)", async () => {
    const before = rowsIn().length;
    const gone = new Promise<void>((ok) => server.once("connection", (s) => s.once("close", ok)));
    const req = request(
      `${base}/api/data/files/upload?name=${queryName("a medias.pdf")}&into=${ARCHIVOS}`,
      {
        method: "POST",
        agent: false,
        headers: { authorization: `Bearer ${token}`, "content-length": "1000000" },
      },
    );
    req.on("error", () => undefined);
    await new Promise<void>((ok) => req.write(Buffer.alloc(300_000, 7), () => ok()));
    req.destroy();
    await gone;
    // The next one goes in alone.
    const b = await upload("entera.pdf", "entera");
    expect(b.status).toBe(200);
    expect(rowsIn().length).toBe(before + 1);
    expect(rowsIn().some((r) => r.name === "a medias.pdf")).toBe(false);
  });

  it("with his volume (A-15): a drop among 3,000 of his files, and the facts of twenty pointed at, take milliseconds", {
    ...TIMED,
    timeout: 120_000,
  }, async () => {
    const store = host.store(1);
    const sha = store.putFile(Buffer.from("adjunto inventado"), "application/pdf");
    const months = ["2026-08", "2026-09", "2026-10", "2026-11"];
    const ids: string[] = [];
    for (let i = 0; i < 3000; i++) {
      // Most come with mail (by month under «correo/»); some were dropped this month.
      const folder = i % 10 === 0 ? FOLDER : `correo/${months[i % 4]}`;
      const e = createRow(store, ARCHIVOS, {
        [NOMBRE]: `Adjunto ${i}.pdf`,
        [FILE_FIELD]: sha,
        [FOLDER_FIELD]: folder,
      });
      ids.push(e.id);
    }
    const t0 = cpu();
    const a = await upload("Adjunto 10.pdf", Buffer.from("%PDF-1.7 otra\n%%EOF\n", "latin1"));
    const drop = cpu() - t0;
    expect(a.body.name).toBe("Adjunto 10 (2).pdf");
    const t1 = cpu();
    for (const id of ids.slice(0, 20)) expect(fileFacts(store, id)).not.toBeNull();
    const facts = cpu() - t1;
    console.log(
      `drop among 3,000: ${Math.round(drop)} ms; twenty files' facts: ${Math.round(facts)} ms`,
    );
    under(drop, 300, "cpu", "a drop among 3,000");
    under(facts, 50, "cpu", "twenty files' facts");
  });

  it("streams: 128 MB in and out with the server's memory growing by far less", async () => {
    const MB = 1024 * 1024;
    const total = 128;
    const piece = randomBytes(MB);
    // What is held, not what waits to be freed: read every 8 MB while the server takes it (it runs in this process),
    // after two collections. After one, the buffers it found dead still count until V8 frees them on another thread:
    // 32.3 MB once on CI, 15 to 22 here, where what is held is 2 (task 326; `bigBackup.test.ts` reads it the same way).
    // Sent by a plain client: fetch keeps a streamed body whole until it is answered.
    const held = () => {
      settle();
      settle();
      return process.memoryUsage();
    };
    const base0 = held();
    let peak = 0;
    const measure = () => {
      const m = held();
      peak = Math.max(peak, m.heapUsed - base0.heapUsed + (m.arrayBuffers - base0.arrayBuffers));
    };
    {
      const r = await new Promise<{ body: Record<string, unknown> }>((ok, fail) => {
        const req = request(
          `${base}/api/data/files/upload?name=${queryName("copia del disco.bin")}`,
          {
            method: "POST",
            headers: { authorization: `Bearer ${token}`, "content-length": String(total * MB) },
          },
          (res) => {
            let b = "";
            res.on("data", (c) => {
              b += c;
            });
            res.on("end", () => ok({ body: JSON.parse(b) }));
          },
        );
        req.on("error", fail);
        let sent = 0;
        const more = () => {
          while (sent < total) {
            if (++sent % 8 === 0) measure();
            if (!req.write(piece)) return void req.once("drain", more);
          }
          req.end();
        };
        more();
      });
      expect(r.body).toMatchObject({ size: total * MB, state: "unreadable" });
      const sha = rowsIn().at(-1)?.sha;
      const got = await fetch(`${base}/api/data/files/${sha}`, {
        headers: { authorization: `Bearer ${token}` },
      });
      expect(got.headers.get("content-length")).toBe(String(total * MB));
      let read = 0;
      let next = 8 * MB;
      for await (const c of got.body as unknown as AsyncIterable<Uint8Array>) {
        read += c.length;
        if (read >= next) {
          next += 8 * MB;
          measure();
        }
      }
      expect(read).toBe(total * MB);
    }
    // Whole in memory it would be 128 MB at least; a part at a time it stays near a few parts.
    expect(peak).toBeLessThan(8 * MB);
  }, 60_000);
});

it("A-24 · what brings a file, dropped or pasted into a page, is not cut at thirty seconds while it arrives; the rest is (task 274)", () => {
  for (const url of ["/api/data/files", "/api/data/files/upload?name=a.pdf", "/api/data/files?x=1"])
    expect(carriesFile("POST", url), url).toBe(true);
  for (const url of ["/api/data/files/uses", "/api/data/filesx", "/api/login", "/api/data/rows"])
    expect(carriesFile("POST", url), url).toBe(false);
  expect(carriesFile("GET", "/api/data/files")).toBe(false);
});

describe("a device signed out from elsewhere while something of it arrives or leaves (A-61, task 328)", () => {
  const MB = 1024 * 1024;
  const signOut = () => expect(endSessions(db, "elena", "movil-ejemplo").ended).toBe(1);

  it("A-61 · what it was sending is answered 401 once it is whole, and nothing of it is written", async () => {
    const send = (method: string, path: string, body: string | Buffer, session: string) =>
      new Promise<{ status?: number; said: string }>((ok, no) => {
        const all = Buffer.from(body);
        const headers = {
          authorization: `Bearer ${session}`,
          "content-type": "application/json",
          "content-length": all.length,
        };
        const req = request(`${base}${path}`, { method, headers }, (res) => {
          let said = "";
          res.on("data", (c) => {
            said += c;
          });
          res.on("end", () => ok({ status: res.statusCode, said }));
        });
        req.on("error", no);
        // The server has begun with it (it asked who this is) before the rest comes.
        server.once("request", () => {
          signOut();
          req.end(all.subarray(5));
        });
        req.write(all.subarray(0, 5));
      });
    const rows = `/api/data/types/${ARCHIVOS}/rows`;
    const values = { [NOMBRE]: "Escrito a medias" };
    const mcp = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    const before = rowsIn().length;
    for (const [method, path, body] of [
      ["POST", rows, JSON.stringify({ values })],
      ["POST", "/api/data/files/upload?name=a-medias.txt", "un texto inventado"],
      ["POST", "/api/mcp", mcp],
      ["PUT", "/api/v1/shortcuts/order", JSON.stringify({ ids: [] })],
    ] as const) {
      const r = await send(method, path, body, await login("movil-ejemplo"));
      expect([r.status, r.said], path).toEqual([401, expect.stringContaining("unauthorized")]);
    }
    expect(rowsIn().length).toBe(before);
    // The same row from a device still signed in is written.
    const headers = { authorization: `Bearer ${token}` };
    const kept = await fetch(`${base}${rows}`, {
      method: "POST",
      headers,
      body: JSON.stringify({ values }),
    });
    expect([kept.status, rowsIn().length]).toEqual([200, before + 1]);
  });

  it("A-61 · what it was downloading is cut: a file of his, and the whole account's export", async () => {
    const size = 48 * MB;
    const file = await upload("copia grande.bin", randomBytes(size));
    expect(file.status).toBe(200);
    const sha = rowsIn().find((r) => r.name === "copia grande.bin")?.sha;
    const whole = (path: string, session: string, meanwhile: () => void) =>
      new Promise<boolean>((ok, no) => {
        const headers = { authorization: `Bearer ${session}` };
        request(`${base}${path}`, { headers }, (res) => {
          res.once("data", () => {
            res.pause();
            meanwhile();
            res.resume();
          });
          res.on("error", () => {});
          res.on("close", () => ok(res.complete));
        })
          .on("error", no)
          .end();
      });
    for (const path of [`/api/data/files/${sha}`, "/api/export"]) {
      expect(await whole(path, token, () => {}), path).toBe(true);
      expect(await whole(path, await login("movil-ejemplo"), signOut), path).toBe(false);
    }
  }, 60_000);
});

describe("a file as the answer to a question of the conversation (docs/conversacion.md §3.4, C3)", () => {
  it("is uploaded as a drop is, and the answer is that row of his files, as the screen names it; a row that is not a file is refused", async () => {
    const r = await upload(
      "Contrato de alquiler.pdf",
      Buffer.from("%PDF-1.7 inventado\n%%EOF\n", "latin1"),
    );
    const file = r.body.id as string;
    const post = (path: string, body: unknown) =>
      fetch(`${base}${path}`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      }).then((x) => x.json() as Promise<Record<string, unknown>>);
    const conversation = (
      (await post("/api/agent/conversations", {})).conversation as { id: string }
    ).id;
    plans.push({
      version: 1,
      steps: [
        { id: "q", op: "ask", control: "file", prompt: { lit: "¿Qué contrato?" } },
        {
          id: "r",
          op: "reply",
          component: "text",
          data: { template: { lit: "{a}" }, a: { ref: "$q" } },
        },
      ],
    });
    const asks = (await post("/api/agent/turn", { text: "guarda el contrato", conversation })) as {
      run: string;
      pending: { id: string; control: string };
    };
    expect(asks.pending.control).toBe("file");
    const answer = (a: Record<string, unknown>) =>
      post("/api/agent/answer", { run: asks.run, ask: asks.pending.id, ...a });
    const other = createRow(host.store(1), ARCHIVOS, { [NOMBRE]: "No es un archivo" }).id;
    expect((await answer({ file: other })).error).toBe("wrong-answer");
    const done = (await answer({ file })) as { status: string; replies: { data: unknown }[] };
    expect(done.status).toBe("done");
    expect(JSON.stringify(done.replies.at(-1)?.data)).toContain("Contrato de alquiler.pdf");
  });
});
