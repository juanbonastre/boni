import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { label, type TypeDef } from "@boni/entities";
import { BODY } from "@boni/store";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AgentHost } from "./agent.ts";
import { auditActions, auditRow, systemColumns } from "./audit.ts";
import { addUser } from "./auth.ts";
import { AUTO_AREA } from "./autoAccept.ts";
import {
  CREATE,
  folder,
  HAND,
  made,
  ok,
  NOW as RUNS_AT,
  SCHEDULE,
  scheduler,
} from "./automations/run.test-util.ts";
import { automationView, keepDraft } from "./automations/service.ts";
import { createRow, updateRow } from "./data.ts";
import { type Db, openDb } from "./db.ts";
import { Feeds } from "./feeds.ts";
import { type App, makeApp, serve } from "./http.ts";
import { LoginGuard } from "./limits.ts";
import { mcpAnswer } from "./mcp.ts";
import { rowsRead } from "./reads.ts";
import { typeId } from "./seed.test-util.ts";
import { type UndoByAnswer, undoBy } from "./undoBy.ts";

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

  it("problems 243 and 310 · what the owner changed by hand is listed, newest first, the saves of one sitting as one; its undo goes back while nothing changed it since", async () => {
    const store = host.store(1);
    const by = { actor: "user", device: "portatil-ejemplo" } as const;
    const e = store.create("t_nota", { t_nota_t: { value: "Uno", label: L } }, by);
    const id = e.entity.id;
    for (const text of ["d", "do", "dos"])
      store.update(id, { [BODY]: { value: text, label: L } }, by);
    type Listed = {
      changes: { seqs: number[]; kind: string; target: string; body: boolean; undoable: boolean }[];
      names: { titles: Record<string, string> };
    };
    const list = async () => {
      const r = (await call("GET", "/api/data/audit/actions?changes=1&limit=50"))
        .body as unknown as Listed;
      return { ...r, mine: r.changes.filter((c) => c.target === id) };
    };
    const first = await list();
    expect(first.mine.map((c) => [c.kind, c.seqs.length, c.body, c.undoable])).toEqual([
      ["update", 3, true, true],
      ["create", 1, false, false],
    ]);
    expect(first.names.titles[id]).toBe("Uno");
    const seqs = first.mine[0]?.seqs as number[];
    // Only the owner's own latest: what an older change left under it is refused, and nothing is written.
    const older = first.mine[1]?.seqs as number[];
    expect((await call("POST", "/api/data/audit/undo", { seqs: older })).status).toBe(409);
    expect((await call("POST", "/api/data/audit/undo", { seqs: "todo" })).status).toBe(409);
    const undone = await call("POST", "/api/data/audit/undo", { seqs });
    expect(undone).toEqual({ status: 200, body: { undone: 3 } });
    expect(store.get(id)?.entity.body ?? "").toBe("");
    // Said as undone, and not offered again.
    const after = (await list()).mine.find((c) => c.seqs.includes(seqs[0] as number));
    expect(after).toMatchObject({ undone: true, undoable: false });
    expect((await call("POST", "/api/data/audit/undo", { seqs })).status).toBe(409);
  });

  it("problem 243 · a run's writes are not said as the owner's, and one that was changed after is not taken back over it", async () => {
    const store = host.store(1);
    const e = store.create(
      "t_nota",
      { t_nota_t: { value: "Compartida", label: L } },
      { actor: "user", device: "portatil-ejemplo" },
    );
    const id = e.entity.id;
    store.update(
      id,
      { t_nota_t: { value: "Por la persona", label: L } },
      { actor: "user", device: "portatil-ejemplo" },
    );
    const mine = store.handOps({ limit: 1 })[0]?.seq as number;
    store.journal.startRun({ id: "r-otra", turn: null, origin: "user", device: null, started: 1 });
    store.update(
      id,
      { t_nota_t: { value: "Por Boni", label: label("model", "personal", []) } },
      { actor: "agent", run: "r-otra" },
    );
    expect(store.handOps({ limit: 5 }).map((o) => o.run)).not.toContain("r-otra");
    expect(store.handOps({ limit: 1 })[0]).toMatchObject({ seq: mine, next: expect.any(Number) });
    expect((await call("POST", "/api/data/audit/undo", { seqs: [mine] })).status).toBe(409);
    expect(store.get(id)?.entity.values.t_nota_t).toBe("Por Boni");
  });

  it("task 241 · two changes are taken back one after the other, and never one under a change that was made again", async () => {
    const store = host.store(1);
    const by = { actor: "user", device: "portatil-ejemplo" } as const;
    const title = (value: string) => ({ t_nota_t: { value, label: L } });
    const id = store.create("t_nota", title("Cero"), by).entity.id;
    const seqOf = () => store.log({ target: id }).at(-1)?.seq as number;
    const undo = async (seq: number) =>
      (await call("POST", "/api/data/audit/undo", { seqs: [seq] })).status;
    const offered = async (seq: number) =>
      (
        (await call("GET", "/api/data/audit/actions?changes=1&limit=50")).body as unknown as {
          changes: { seqs: number[]; undoable: boolean }[];
        }
      ).changes.find((c) => c.seqs.includes(seq))?.undoable;
    store.update(id, title("Uno"), by);
    const one = seqOf();
    store.update(
      id,
      { t_nota_t: { value: "De Boni", label: label("model", "personal", []) } },
      { actor: "agent", run: "r-rehecha" },
    );
    const boni = seqOf();
    expect([await offered(one), await undo(one)]).toEqual([false, 409]);
    store.undo(boni, by);
    expect(await offered(one)).toBe(true);
    // The undo undone: Boni's change is in place again, over his.
    store.undo(seqOf(), by);
    expect(store.get(id)?.entity.values.t_nota_t).toBe("De Boni");
    expect([await offered(one), await undo(one)]).toEqual([false, 409]);
    expect(store.get(id)?.entity.values.t_nota_t).toBe("De Boni");
    store.undo(seqOf(), by);
    expect([await offered(one), await undo(one)]).toEqual([true, 200]);
    expect(store.get(id)?.entity.values.t_nota_t).toBe("Cero");
  });

  it("problem 243 · a change of Boni's between two of the owner's keeps them apart, and what is not one change after another is not taken back", async () => {
    const store = host.store(1);
    const by = { actor: "user", device: "portatil-ejemplo" } as const;
    const title = (value: string) => ({ t_nota_t: { value, label: L } });
    const id = store.create("t_nota", title("Cero"), by).entity.id;
    store.update(id, title("Uno"), by);
    store.update(
      id,
      { t_nota_t: { value: "De Boni", label: label("model", "personal", []) } },
      { actor: "agent", run: "r-en-medio" },
    );
    store.update(id, title("Dos"), by);
    store.update(id, title("Tres"), by);
    const r = (await call("GET", "/api/data/audit/actions?changes=1&limit=50")).body as unknown as {
      changes: { seqs: number[]; target: string; by: string; undoable: boolean }[];
    };
    const mine = r.changes.filter((c) => c.target === id && c.by.startsWith("user:"));
    expect(mine.map((c) => [c.seqs.length, c.undoable])).toEqual([
      [2, true],
      [1, false],
      [1, false],
    ]);
    const all = mine.slice(0, 2).flatMap((c) => c.seqs);
    expect((await call("POST", "/api/data/audit/undo", { seqs: all })).status).toBe(409);
    expect(store.get(id)?.entity.values.t_nota_t).toBe("Tres");
    expect((await call("POST", "/api/data/audit/undo", { seqs: mine[0]?.seqs })).body).toEqual({
      undone: 2,
    });
    expect(store.get(id)?.entity.values.t_nota_t).toBe("De Boni");
  });

  it("problem 243 · a record saved more times than one read holds leaves «Más» on, and nothing older is shown before it", async () => {
    const store = host.store(1);
    const by = { actor: "user", device: "portatil-ejemplo" } as const;
    const older = store.create("t_nota", { t_nota_t: { value: "Antes", label: L } }, by).entity.id;
    const id = store.create("t_nota", { t_nota_t: { value: "Larga", label: L } }, by).entity.id;
    for (let i = 0; i < 25; i++)
      store.update(id, { [BODY]: { value: "a".repeat(i + 1), label: L } }, by);
    type Page = {
      changes: { seqs: number[]; target: string }[];
      actions: unknown[];
      more: boolean;
    };
    const first = (await call("GET", "/api/data/audit/actions?changes=1&limit=2"))
      .body as unknown as Page;
    expect(first.changes.map((c) => [c.target, c.seqs.length])).toEqual([[id, 10]]);
    expect(first.more).toBe(true);
    // Going on from its last one, everything comes, once.
    const seqs: number[] = [];
    const seen: string[] = [];
    let page = first;
    for (let i = 0; i < 20 && !seen.includes(older); i++) {
      seqs.push(...page.changes.flatMap((c) => c.seqs));
      seen.push(...page.changes.map((c) => c.target));
      page = (
        await call("GET", `/api/data/audit/actions?changes=1&limit=2&beforeOp=${seqs.at(-1)}`)
      ).body as unknown as Page;
    }
    expect(seen).toContain(older);
    expect(new Set(seqs).size).toBe(seqs.length);
  });

  it("problem 243 · the owner's pages and collections are among what he changed, said by their names and not undone from here", async () => {
    const store = host.store(1);
    const made = await call("POST", "/api/pages", { title: "Viaje inventado" });
    const page = (made.body.page as { id: string }).id;
    const def = store.schema().types.t_nota as { key: string; name: string; label: typeof L };
    store.applySchema(
      { op: "rename_type", type: "t_nota", key: def.key, name: "Apuntes", label: def.label },
      { actor: "user", device: "portatil-ejemplo" },
    );
    const r = (await call("GET", "/api/data/audit/actions?changes=1&limit=50")).body as unknown as {
      changes: Record<string, unknown>[];
      names: { titles: Record<string, string>; types: Record<string, string> };
    };
    expect(r.changes.slice(0, 2)).toMatchObject([
      { kind: "schema", type: "t_nota", undoable: false, by: "user:portatil-ejemplo" },
      { kind: "create", type: "page", target: page, fields: [], undoable: false },
    ]);
    expect(r.changes[1]?.by).toBe("user:portatil-ejemplo");
    expect(r.names.titles[page]).toBe("Viaje inventado");
    expect(r.names.types.t_nota).toBe("Apuntes");
    const seqs = r.changes[1]?.seqs;
    expect((await call("POST", "/api/data/audit/undo", { seqs })).status).toBe(409);
    // By its collection too, and never what Boni itself writes in a page.
    const only = (await call("GET", "/api/data/audit/actions?changes=1&limit=50&type=t_nota")).body;
    expect((only.changes as { kind: string }[])[0]?.kind).toBe("schema");
  });

  it("problem 242 · a proposal the owner took says so, never that Boni did it, with its record's title", async () => {
    const store = host.store(1);
    const accept = (run: string) => {
      store.journal.startRun({ id: run, turn: null, origin: "accepted", device: null, started: 1 });
      const action = store.audit.record({
        at: Date.now(),
        by: "boni",
        run,
        tool: "entities.create",
        decision: "allow",
        result: { rows: 1 },
      });
      const made = store.create(
        "t_nota",
        { t_nota_t: { value: `Nota de ${run}`, label: L } },
        { actor: "agent", run, action },
      );
      return made.entity.id;
    };
    const mine = accept("acc-persona");
    accept("acc-boni");
    store.journal.addDecision({
      id: "d-solo",
      run: "acc-boni",
      area: AUTO_AREA,
      cost: "A",
      p: 1,
      outcome: "do",
      detail: { proposal: "p-x", run: "acc-boni" },
      at: 1,
    });
    const r = (await call("GET", "/api/data/audit/actions?changes=1&limit=20")).body as unknown as {
      actions: { seq: number; run: string | null; accepted?: string }[];
      names: { titles: Record<string, string> };
    };
    const of = (run: string) => r.actions.find((a) => a.run === run);
    expect(of("acc-persona")?.accepted).toBe("person");
    expect(of("acc-boni")?.accepted).toBe("alone");
    expect(r.actions.filter((a) => a.run === null).every((a) => a.accepted === undefined)).toBe(
      true,
    );
    expect(r.names.titles[mine]).toBe("Nota de acc-persona");
    const one = await call("GET", `/api/data/audit/actions/${of("acc-persona")?.seq}`);
    expect(one.body).toMatchObject({
      action: { accepted: "person" },
      names: { titles: { [mine]: "Nota de acc-persona" } },
    });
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

    type Change = {
      seqs: number[];
      at: number;
      by: string;
      kind: string;
      target: string;
      fields: string[];
      body: boolean;
    };
    type Answer = { actions: { seq: number; at: number }[]; changes: Change[]; more: boolean };
    const ask = async (q: string) =>
      (await call("GET", `/api/data/audit/actions?changes=1&${q}`)).body as unknown as Answer & {
        names: { titles: Record<string, string>; types: Record<string, string> };
      };
    const all = await ask("type=t_nota&who=user:&limit=200");
    const mine = all.changes.filter((c) => c.target === id);
    // The three saves of one sitting are one line (task 222), with all they changed.
    expect(mine.map((c) => [c.kind, c.by, c.seqs.length, c.fields, c.body])).toEqual([
      ["restore", "user:portatil-ejemplo", 1, [], false],
      ["delete", "user:portatil-ejemplo", 1, [], false],
      ["update", "user:portatil-ejemplo", 3, ["t_nota_t"], true],
      ["create", "user:portatil-ejemplo", 1, expect.any(Array), false],
    ]);
    expect(all.names.titles[id]).toBe("Final");
    expect((await ask("type=t_salud&who=user:")).changes.map((c) => c.target)).not.toContain(id);
    // With no filter, everything once and the latest first, whatever the size of the page; what an MCP call wrote is
    // said by the call alone.
    const whole = await ask("limit=200");
    expect(whole.more).toBe(false);
    expect(whole.actions.length).toBeGreaterThan(0);
    expect(whole.changes.filter((c) => c.by.startsWith("mcp:"))).toEqual([]);
    const ops: number[] = [];
    const actions: number[] = [];
    let oldest = Number.POSITIVE_INFINITY;
    for (let i = 0; i < 200; i++) {
      const [before, beforeOp] = [actions.at(-1), ops.at(-1)];
      const r = await ask(
        `limit=2${before ? `&before=${before}` : ""}${beforeOp ? `&beforeOp=${beforeOp}` : ""}`,
      );
      const at = [...r.actions, ...r.changes].map((x) => x.at);
      if (at.length) {
        expect(Math.max(...at)).toBeLessThanOrEqual(oldest);
        oldest = Math.min(...at);
      }
      actions.push(...r.actions.map((x) => x.seq));
      ops.push(...r.changes.flatMap((c) => c.seqs));
      if (!r.more) break;
    }
    expect(actions).toEqual(whole.actions.map((x) => x.seq));
    expect(ops).toEqual(whole.changes.flatMap((c) => c.seqs));
    // What an import wrote is among them, by its own name and not to be undone from here.
    const brought = store.create(
      "t_nota",
      { t_nota_t: { value: "Importada", label: L } },
      { actor: "import", run: "importar-1" },
    ).entity.id;
    expect((await ask("limit=1")).changes[0]).toMatchObject({
      kind: "create",
      target: brought,
      by: "import",
      undoable: false,
    });
    expect((await ask("run=importar-1")).changes.map((c) => c.target)).toEqual([brought]);
    expect((await ask("who=user:&limit=200")).changes.map((c) => c.target)).not.toContain(brought);
    // An app from before: the actions alone, as it pages them.
    const before = (await call("GET", "/api/data/audit/actions?limit=200"))
      .body as unknown as Answer;
    expect(before.changes).toEqual([]);
    expect(before.actions.map((x) => x.seq)).toEqual(actions);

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

describe("what an automation did, in «Auditoría» (task 312)", () => {
  const files = folder("auditoria");
  afterAll(files.done);

  it("is under its name, not «Tú», and apart from his: by who, and with his own «Deshacer»", async () => {
    const s = files.store(() => Date.now());
    const title = s.schema().types[typeId("pedido")]?.titleField as string;
    const a = made(s, [SCHEDULE(), CREATE("sola")]);
    const { name } = s.journal.automationDraft(a.id) as { name: string };
    ok(a.publish());
    await scheduler(s).at(RUNS_AT + 60 * 60_000);
    const list = (who = "") =>
      auditActions(s, new URL(`http://x/?changes=1&limit=50&who=${who}`))
        .changes.filter((c) => c.by !== "import")
        .map((c) => [c.kind, c.by, c.name, c.undoable]);
    const its = ["create", `automation:${a.id}`, name, false];
    expect(list()).toEqual([its]);
    // He goes on in the row it made: his change is a line of his, and only his can be taken back.
    const row = s.recentOps(1)[0]?.target as string;
    updateRow(s, row, { [title]: "Suya" }, "portatil");
    const his = ["update", "user:portatil", undefined, true];
    expect(list()).toEqual([his, its]);
    expect(list("user:")).toEqual([his]);
    expect(list("automation:")).toEqual([its]);
    // What its rows keep is as it was.
    expect(s.log({ target: row })[0]).toMatchObject({ actor: "user" });
  });

  it("is named in a record's «Historial» and in its «Creado por», and what is kept stays (task 313)", async () => {
    const s = files.store(() => Date.now());
    const def = s.schema().types[typeId("pedido")] as TypeDef;
    const a = made(s, [SCHEDULE(), CREATE("sola")]);
    const { name } = s.journal.automationDraft(a.id) as { name: string };
    ok(a.publish());
    await scheduler(s).at(RUNS_AT + 60 * 60_000);
    const row = s.recentOps(1)[0]?.target as string;
    const its = `automation:${a.id}`;
    const his = "user:portatil";
    updateRow(s, row, { [def.titleField]: "Suya" }, "portatil");
    const run = s.log({ target: row })[0]?.run as string;
    s.update(
      row,
      { [BODY]: { value: "Una línea", label: label("user", "personal", []) } },
      { actor: "user", run },
    );
    const of = auditRow(s, row);
    expect(of?.changes.map((c) => c.by)).toEqual([its, his, its]);
    expect(of?.blame).toMatchObject([{ text: "Una línea", by: its }]);
    expect(of?.automations).toEqual({ [its]: name });
    const who = {
      createdBy: its,
      updatedBy: its,
      editors: [its, his],
      automations: { [its]: name },
    };
    expect(of?.columns).toMatchObject(who);
    expect(systemColumns(s, [row])[row]).toMatchObject(who);
    expect(s.log({ target: row }).every((o) => o.by.startsWith("user:"))).toBe(true);
    expect(
      s.audit
        .meta([row])
        .get(row)
        ?.editors.every((x) => x.startsWith("user:")),
    ).toBe(true);
    // One no automation wrote is as it was, with no names.
    const mine = createRow(s, def.id, { [def.titleField]: "Otra" }, "portatil").id;
    const own = systemColumns(s, [mine])[mine];
    expect(own).toMatchObject({ createdBy: his, updatedBy: his, editors: [his] });
    expect(own).not.toHaveProperty("automations");
  });

  it("is named by «Deshacer lo que hizo…» in what stays, and a new name of its is told with no row changed (task 335)", async () => {
    const s = files.store(() => Date.now());
    const def = s.schema().types[typeId("pedido")] as TypeDef;
    const a = made(s, [SCHEDULE(), CREATE("sola")]);
    const read = () => rowsRead(s, def.id, null).body;
    const none = read().names;
    ok(a.publish());
    expect(read().names).toBeGreaterThan(none);
    await scheduler(s).at(RUNS_AT + 60 * 60_000);
    const run = s.recentOps(1)[0]?.run as string;
    const row = createRow(s, def.id, { [def.titleField]: "Suya" }, "portatil").id;
    const since = Date.now();
    updateRow(s, row, { [def.titleField]: "Suya, cambiada" }, "portatil");
    const mine = label("user", "personal", []);
    s.update(row, { [def.titleField]: { value: "De ella", label: mine } }, { actor: "user", run });
    const kept = () => {
      const asked = { by: "user:portatil", since, dry: true };
      return (undoBy(s, "portatil", asked, Date.now(), () => {}) as UndoByAnswer).kept;
    };
    const { automation, rev } = ok(automationView(s, a.id));
    const by = `automation:${a.id}`;
    expect(kept()).toMatchObject([{ target: row, by, name: automation.name }]);

    const before = read();
    ok(keepDraft(s, a.id, { ...automation, name: "Con otro nombre" }, HAND, rev));
    // Until it is published it goes by the one it runs with.
    expect(read().names).toBe(before.names);
    ok(a.publish());
    const after = read();
    expect(after.version).toBe(before.version);
    expect(after.names).toBeGreaterThan(before.names);
    expect(after.columns[row]?.automations).toEqual({ [by]: "Con otro nombre" });
    expect(kept()).toMatchObject([{ name: "Con otro nombre" }]);
  });
});
