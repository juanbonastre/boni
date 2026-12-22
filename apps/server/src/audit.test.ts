import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { label } from "@boni/entities";
import { BODY } from "@boni/store";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AgentHost } from "./agent.ts";
import { addUser } from "./auth.ts";
import { type Db, openDb } from "./db.ts";
import { Feeds } from "./feeds.ts";
import { type App, makeApp, serve } from "./http.ts";
import { LoginGuard } from "./limits.ts";
import { mcpAnswer } from "./mcp.ts";

/** The audit over HTTP (audit.ts), with invented data only. */
const PASSWORD = "una contraseña larga de ejemplo";
const L = label("user", "personal", [{ kind: "user-edit", id: "test" }]);
let dir: string;
let db: Db;
let host: AgentHost;
let app: App;
let http: HttpServer;
let base = "";
let t = "";

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-audit-"));
  db = openDb(join(dir, "system.db"));
  addUser(db, "ana", PASSWORD);
  host = new AgentHost({ dataDir: dir, providers: null });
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
  const store = host.store(1);
  for (const [id, name] of [
    ["t_nota", "Notas"],
    ["t_salud", "Salud"],
  ] as const)
    store.applySchema(
      {
        op: "create_type",
        type: {
          id,
          key: id.slice(2),
          name,
          titleField: `${id}_t`,
          sensitivity: "personal",
          schemaVersion: 1,
          label: L,
          fields: [{ id: `${id}_t`, key: "titulo", name: "Título", type: "text", label: L }],
        },
      },
      { actor: "user" },
    );
  store.setAiAccess("t_salud", "private", "portatil-ejemplo");
  const r = await fetch(`${base}/api/login`, {
    method: "POST",
    body: JSON.stringify({ user: "ana", password: PASSWORD, device: "portatil-ejemplo" }),
  });
  t = ((await r.json()) as { token: string }).token;
});

afterAll(async () => {
  http.closeAllConnections();
  await new Promise((r) => http.close(r));
  app.close();
  host.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const call = async (method: string, path: string, body?: unknown) => {
  const r = await fetch(`${base}${path}`, {
    method,
    headers: { authorization: `Bearer ${t}` },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: r.status, body: (await r.json()) as Record<string, unknown> };
};

describe("the audit, over HTTP", () => {
  it("records the owner's reads only where he asked (private by default), and the setting can change", async () => {
    const store = host.store(1);
    const nota = store.create(
      "t_nota",
      { t_nota_t: { value: "Una nota inventada", label: L } },
      { actor: "user", device: "portatil-ejemplo" },
    );
    const cita = store.create(
      "t_salud",
      { t_salud_t: { value: "Cita inventada", label: L } },
      { actor: "user", device: "portatil-ejemplo" },
    );
    const before = store.audit.actions({ limit: 1 })[0]?.seq ?? 0;
    await call("GET", `/api/data/rows/${nota.entity.id}`);
    await call("GET", `/api/data/rows/${cita.entity.id}`);
    let mine = store.audit.actions().filter((a) => a.seq > before);
    expect(mine.map((a) => [a.by, a.tool])).toEqual([["user:portatil-ejemplo", "data.row"]]);
    expect(store.audit.seenBy(cita.entity.id)[0]).toMatchObject({ fields: ["t_salud_t"] });
    expect(
      (await call("PUT", "/api/data/audit/settings", { userReads: ["visible"] })).body,
    ).toEqual({
      userReads: ["visible"],
    });
    expect((await call("PUT", "/api/data/audit/settings", { userReads: ["todo"] })).status).toBe(
      400,
    );
    await call("GET", "/api/data/types/t_nota/rows");
    mine = store.audit.actions().filter((a) => a.seq > before);
    expect(mine[0]).toMatchObject({ tool: "data.rows", result: { rows: 1 } });
    await call("PUT", "/api/data/audit/settings", { userReads: ["restricted", "private"] });
    // An attachment of a private row, opened: recorded on that row.
    store.applySchema(
      {
        op: "add_field",
        type: "t_salud",
        field: { id: "t_salud_f", key: "archivo", name: "Archivo", type: "file", label: L },
      },
      { actor: "user" },
    );
    const sha = store.putFile(new TextEncoder().encode("informe inventado"), "text/plain");
    store.update(
      cita.entity.id,
      { t_salud_f: { value: sha, label: L } },
      { actor: "user", device: "portatil-ejemplo" },
    );
    const r = await fetch(`${base}/api/data/files/${sha}`, {
      headers: { authorization: `Bearer ${t}` },
    });
    expect(r.status).toBe(200);
    expect(store.audit.actions({ limit: 1 })[0]).toMatchObject({
      tool: "data.file",
      by: "user:portatil-ejemplo",
    });
    expect(store.audit.seenBy(cita.entity.id)[0]?.files).toEqual([sha]);
    // An image is kept by the device (its address is its hash, problem 165), for its session alone; one whose
    // collection's reads are recorded never is, so each look at it is asked here and recorded.
    const image = store.putFile(new Uint8Array([137, 80, 78, 71]), "image/png");
    const inline = `${base}/api/data/files/${image}/inline`;
    const seen = await fetch(inline, { headers: { authorization: `Bearer ${t}` } });
    expect(seen.headers.get("cache-control")).toBe("private, max-age=31536000, immutable");
    expect(seen.headers.get("vary")).toBe("Authorization");
    const nobody = await fetch(inline);
    expect([nobody.status, nobody.headers.get("cache-control")]).toEqual([401, "no-store"]);
    store.update(
      cita.entity.id,
      { t_salud_f: { value: image, label: L } },
      { actor: "user", device: "portatil-ejemplo" },
    );
    const closed = await fetch(inline, { headers: { authorization: `Bearer ${t}` } });
    expect([closed.status, closed.headers.get("cache-control")]).toEqual([200, "no-store"]);
    expect(store.audit.seenBy(cita.entity.id)[0]?.files).toEqual([image]);
  });

  it("gives each row its system columns, and a row's history: who saw it, each change, who wrote each line", async () => {
    const store = host.store(1);
    const e = store.create(
      "t_nota",
      {
        t_nota_t: { value: "Plan inventado", label: L },
        [BODY]: { value: "# Plan\nuno", label: L },
      },
      { actor: "user", device: "portatil-ejemplo" },
    );
    // Claude through the MCP reads it and adds a line.
    await mcpAnswer(store, "claude-ejemplo", {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "append", arguments: { id: e.entity.id, text: "dos, del MCP" } },
    });
    await mcpAnswer(store, "claude-ejemplo", {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "read", arguments: { id: e.entity.id } },
    });
    const list = (await call("GET", "/api/data/types/t_nota/rows")).body as {
      columns: Record<string, Record<string, unknown>>;
    };
    expect(list.columns[e.entity.id]).toMatchObject({
      createdBy: "user:portatil-ejemplo",
      updatedBy: "mcp:claude-ejemplo",
      editors: ["user:portatil-ejemplo", "mcp:claude-ejemplo"],
      viewers: ["mcp:claude-ejemplo"],
      version: 2,
    });
    const row = (await call("GET", `/api/data/audit/rows/${e.entity.id}`)).body as {
      blame: { text: string; by: string }[];
      changes: { kind: string; by: string }[];
      seenBy: { by: string; body: string | null }[];
      names: { types: Record<string, string> };
    };
    expect(row.blame.map((l) => [l.text, l.by])).toEqual([
      ["# Plan", "user:portatil-ejemplo"],
      ["uno", "user:portatil-ejemplo"],
      ["dos, del MCP", "mcp:claude-ejemplo"],
    ]);
    expect(row.changes.map((c) => [c.kind, c.by])).toEqual([
      ["create", "user:portatil-ejemplo"],
      ["update", "mcp:claude-ejemplo"],
    ]);
    expect(row.seenBy[0]).toMatchObject({ by: "mcp:claude-ejemplo", body: "text" });
    expect(row.names.types.t_nota).toBe("Notas");
  });

  it("summarises activity, lists actions with names, verifies, and says what the store takes", async () => {
    const sum = (await call("GET", "/api/data/audit/summary")).body as {
      byType: { type: string; name: string; by: string; reads: number; writes: number }[];
    };
    expect(sum.byType).toContainEqual(
      expect.objectContaining({ type: "t_nota", name: "Notas", by: "mcp:claude-ejemplo" }),
    );
    const acts = (await call("GET", "/api/data/audit/actions?limit=5")).body as {
      actions: { seq: number; tool: string }[];
    };
    expect(acts.actions.length).toBeGreaterThan(0);
    const one = await call("GET", `/api/data/audit/actions/${acts.actions[0]?.seq}`);
    expect(one.status).toBe(200);
    expect((await call("GET", "/api/data/audit/actions/999999")).status).toBe(404);
    expect((await call("GET", "/api/data/audit/verify")).body).toMatchObject({
      ok: true,
      broken: null,
    });
    const st = (await call("GET", "/api/data/audit/storage")).body as {
      types: { name: string }[];
      advice: unknown[];
    };
    expect(st.types.map((x) => x.name)).toEqual(expect.arrayContaining(["Notas", "Salud"]));
    expect(st.advice).toEqual([]);
  });

  it("problem 312 · «Auditoría» lists what a person changed, deleted and restored among the actions, page after page, and a value of before can be read whole", async () => {
    const store = host.store(1);
    const id = (
      (await call("POST", "/api/data/types/t_nota/rows", { values: { t_nota_t: "Borrador" } }))
        .body as { row: { id: string } }
    ).row.id;
    const path = `/api/data/rows/${id}`;
    const long = "Un texto de ejemplo. ".repeat(20).trim();
    await call("PUT", path, { body: "uno" });
    await call("PUT", path, { values: { t_nota_t: long } });
    await call("PUT", path, { values: { t_nota_t: "Final" }, body: "dos" });
    await call("DELETE", path);
    await call("POST", `${path}/restore`, {});

    type Entry = {
      seq: number;
      at: number;
      by: string;
      tool: string;
      wrote: { kind: string; target: string }[];
      change?: { type: string; fields: string[]; body: boolean };
    };
    type Answer = { actions: Entry[]; next: { before: number; beforeOp: number } | null };
    const ask = async (q: string) =>
      (await call("GET", `/api/data/audit/actions?changes=1&${q}`)).body as unknown as Answer & {
        names: { titles: Record<string, string>; types: Record<string, string> };
      };
    const all = await ask("type=t_nota&who=user:&limit=200");
    const mine = all.actions.filter((a) => a.wrote[0]?.target === id);
    expect(mine.map((a) => [a.tool, a.by, a.change?.fields, a.change?.body])).toEqual([
      ["data.restore", "user:portatil-ejemplo", [], false],
      ["data.delete", "user:portatil-ejemplo", [], false],
      ["data.update", "user:portatil-ejemplo", ["t_nota_t"], true],
      ["data.update", "user:portatil-ejemplo", ["t_nota_t"], false],
      ["data.update", "user:portatil-ejemplo", [], true],
      ["data.create", "user:portatil-ejemplo", [], false],
    ]);
    expect(all.names.titles[id]).toBe("Final");
    expect(
      (await ask("type=t_salud&who=user:")).actions.map((a) => a.wrote[0]?.target),
    ).not.toContain(id);
    // With no filter, everything once and the latest first, whatever the size of the page; what an MCP call wrote is
    // said by the call alone.
    const whole = await ask("limit=200");
    const key = (a: Entry) => `${a.change ? "op" : "action"}:${a.seq}`;
    expect(whole.next).toBeNull();
    expect(whole.actions.some((a) => !a.change)).toBe(true);
    expect(whole.actions.filter((a) => a.change && a.by.startsWith("mcp:"))).toEqual([]);
    const paged: Entry[] = [];
    let q = "";
    for (let i = 0; i < 100; i++) {
      const r = await ask(`limit=2${q}`);
      paged.push(...r.actions);
      if (!r.next) break;
      q = Object.entries(r.next)
        .map(([k, v]) => (v === null ? "" : `&${k}=${v}`))
        .join("");
    }
    expect(paged.map(key)).toEqual(whole.actions.map(key));
    // An app from before: the actions alone, as it pages them.
    const before = (await call("GET", "/api/data/audit/actions?limit=200"))
      .body as unknown as Answer;
    expect(before.actions.map(key)).toEqual(whole.actions.filter((a) => !a.change).map(key));

    // The row's history says what each field held; the whole of it, asked for alone.
    const history = (await call("GET", `/api/data/audit/rows/${id}`)).body as unknown as {
      changes: { seq: number; was?: Record<string, unknown> }[];
    };
    expect(history.changes.map((c) => c.was)).toEqual([
      undefined,
      {},
      { t_nota_t: "Borrador" },
      { t_nota_t: long.slice(0, 200) },
      undefined,
      undefined,
    ]);
    const was = (n: number) =>
      call("GET", `/api/data/audit/rows/${id}?was=${history.changes[n]?.seq}`);
    expect((await was(3)).body).toEqual({ values: { t_nota_t: long }, body: "uno" });
    expect((await was(1)).body).toEqual({ values: {}, body: "" });
    // Not a change of this row's, nor one that holds nothing.
    expect((await was(4)).status).toBe(404);
    expect((await call("GET", `/api/data/audit/rows/${id}?was=1`)).status).toBe(404);
    expect(store.audit.verify()).toMatchObject({ ok: true });
  });
});
