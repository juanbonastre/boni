/**
 * A collection shared with another account (shared.ts, docs/datos.md §12.3, D-139): what the other person sees and does
 * there, that nothing else of its owner's is theirs by any route, and that taking it back closes it at once. Three
 * invented accounts: Ana keeps the server and shares, Berta gets it, Carlos gets nothing.
 */
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { leaf } from "@boni/agent";
import { type FieldDef, label, MAX_LONGTEXT, type TypeDef } from "@boni/entities";
import { issueSession } from "@boni/identity";
import { guestActor, type UserStore } from "@boni/store";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AgentHost } from "./agent.ts";
import { addUser } from "./auth.ts";
import { type Db, openDb } from "./db.ts";
import { Feeds } from "./feeds.ts";
import { makeApp, serve } from "./http.ts";
import { LoginGuard } from "./limits.ts";
import { originFacts } from "./origin.ts";
import { ROUTES } from "./routes.ts";
import { WAITING_MAX, WAITING_SIZE } from "./shared.ts";

const PASSWORD = "una contraseña larga de ejemplo";
const HIS = label("user", "personal", [{ kind: "user-edit", id: "portatil" }]);
const hand = { actor: "user", device: "portatil" } as const;
const BERTA = guestActor(2);
/** In everything of Ana's that is not shared, and nowhere else. */
const SECRET = "turquesino";
let dir: string;
let db: Db;
let host: AgentHost;
let app: ReturnType<typeof makeApp>;
let http: ReturnType<typeof serve>;
let base: string;
let store: UserStore;
const tokens: Record<string, string> = {};

const field = (id: string, type: FieldDef["type"], more: Partial<FieldDef> = {}): FieldDef => ({
  id: `f_${id}`,
  key: id,
  name: id,
  type,
  label: HIS,
  ...more,
});
const type = (
  id: string,
  name: string,
  fields: FieldDef[],
  more: Partial<TypeDef> = {},
): TypeDef => ({
  id: `t_${id}`,
  key: id,
  name,
  fields,
  titleField: "f_t",
  sensitivity: "personal",
  schemaVersion: 1,
  label: HIS,
  ...more,
});
const w = (o: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(o).map(([k, value]) => [k, { value, label: HIS }])) as never;
const OPTIONS = [
  { id: "o_super", name: "Súper", label: HIS },
  { id: "o_plaza", name: "Plaza", label: HIS },
];

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-shared-"));
  db = openDb(join(dir, "system.db"));
  for (const name of ["ana", "berta", "carlos"]) addUser(db, name, PASSWORD);
  // Nothing of this needs a model: one that is asked fails.
  const none = {
    id: "ninguno",
    privacy: "local" as const,
    complete: () => Promise.reject(new Error("no model here")),
  };
  host = new AgentHost({ dataDir: dir, providers: { planner: none, reader: none } });
  store = host.store(1);
  const title = field("t", "text");
  store.applySchema({ op: "create_type", type: type("otra", `Otra ${SECRET}`, [title]) }, hand);
  store.applySchema(
    {
      op: "create_type",
      type: type(
        "compra",
        "Compra",
        [
          title,
          field("n", "number"),
          field("tienda", "select", { options: OPTIONS }),
          field("nota", "text", { name: `Nota ${SECRET}` }),
          field("de", "relation", { relation: { target: "t_otra", many: false } }),
          field("foto", "file"),
        ],
        { description: { text: `Para ${SECRET}`, label: HIS } },
      ),
    },
    hand,
  );
  store.applySchema(
    { op: "create_type", type: type("dentro", `Dentro ${SECRET}`, [], { parent: "t_compra" }) },
    hand,
  );
  app = makeApp({
    db,
    key: randomBytes(32),
    feeds: new Feeds(async () => ""),
    guard: new LoginGuard({ perUser: 50, perAddress: 100, windowMs: 60_000, perMinute: 500 }),
    agent: host,
    write: true,
  });
  http = serve(app, "tailnet");
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", () => r()));
  base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  for (const who of ["ana", "berta", "carlos"])
    tokens[who] = issueSession(db, who, `${who}-ejemplo`, { listener: "tailnet" })?.token as string;
  tokens.lector = issueSession(db, "berta", "lector", {
    listener: "tailnet",
    scope: ["read", "write"],
  } as never)?.token as string;
});
afterAll(async () => {
  http.closeAllConnections();
  await new Promise((r) => http.close(r));
  app.close();
  host.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

async function call(who: string, method: string, path: string, body?: unknown) {
  const r = await fetch(`${base}${path}`, {
    method,
    headers: { authorization: `Bearer ${tokens[who]}`, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await r.text();
  // biome-ignore lint/suspicious/noExplicitAny: each test says what it looks at.
  let json: Record<string, any> = {};
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: r.status, text, body: json };
}
const ROWS = "/api/shared/1/t_compra/rows";
const give = (level = "write", fields = ["f_t", "f_n", "f_tienda"], to = 2) =>
  call("ana", "PUT", `/api/shares/t_compra/${to}`, { level, fields });
const rows = async (who = "berta") =>
  (await call(who, "GET", ROWS)).body.rows as { id: string; values: Record<string, unknown> }[];
let pan: string;
let otra: string;
let dentro: string;
beforeEach(async () => {
  await call("ana", "DELETE", "/api/shares/t_compra/2");
  for (const p of store.journal.proposals("pending"))
    store.journal.setProposal(p.id, "rejected", Date.now());
  for (const t of ["t_compra", "t_otra", "t_dentro"])
    for (const e of store.entities(t, { body: false })) store.remove(e.id, hand);
  otra = store.create("t_otra", w({ f_t: `Cosa ${SECRET}` }), hand).entity.id;
  pan = store.create(
    "t_compra",
    w({
      f_t: "Pan",
      f_n: 2,
      f_tienda: "o_super",
      f_nota: SECRET,
      f_de: otra,
      $body: `De ${SECRET}`,
    }),
    hand,
  ).entity.id;
  dentro = store.create("t_dentro", w({ f_t: `Hija ${SECRET}` }), hand).entity.id;
});

describe("a collection shared with another account (D-139)", () => {
  it("D-139, DT-56 · the other person sees that collection and the columns he chose, and nothing says that there is more", async () => {
    expect((await call("berta", "GET", "/api/shared")).body).toEqual({ collections: [] });
    expect((await call("berta", "GET", ROWS)).status).toBe(404);
    const given = await give("read");
    expect(given.body.shares).toEqual([
      {
        type: "t_compra",
        account: 2,
        name: "berta",
        level: "read",
        fields: ["f_t", "f_n", "f_tienda"],
        key: expect.any(String),
      },
    ]);
    const { collections } = (await call("berta", "GET", "/api/shared")).body as {
      collections: unknown[];
    };
    const shown = {
      owner: { id: 1, name: "ana" },
      id: "t_compra",
      name: "Compra",
      level: "read",
      title: "f_t",
      text: false,
      fields: [
        { id: "f_t", name: "t", type: "text" },
        { id: "f_n", name: "n", type: "number" },
        {
          id: "f_tienda",
          name: "tienda",
          type: "select",
          options: OPTIONS.map(({ id, name }) => ({ id, name })),
        },
      ],
    };
    expect(collections).toEqual([shown]);
    const list = await call("berta", "GET", ROWS);
    expect(list.body).toEqual({
      collection: shown,
      rows: [{ id: pan, values: { f_t: "Pan", f_n: 2, f_tienda: "o_super" } }],
      total: 1,
      next: null,
      mark: expect.any(String),
    });
    const one = await call("berta", "GET", `${ROWS}/${pan}`);
    expect(one.body).toEqual({
      row: { id: pan, values: { f_t: "Pan", f_n: 2, f_tienda: "o_super" } },
    });
    // The one inside it, another collection's, and none at all, are the same to her.
    const none = await call("berta", "GET", `${ROWS}/e_nada`);
    for (const id of [otra, dentro])
      expect((await call("berta", "GET", `${ROWS}/${id}`)).text).toBe(none.text);
    for (const t of ["t_otra", "t_dentro", "t_nada"]) {
      const r = await call("berta", "GET", `/api/shared/1/${t}/rows`);
      expect([t, r.status, r.text]).toEqual([t, 404, none.text]);
    }
    // Nor is it anybody else's.
    expect((await call("carlos", "GET", "/api/shared")).body).toEqual({ collections: [] });
    expect((await call("carlos", "GET", ROWS)).text).toBe(none.text);
    // With its text shown, it is there.
    await give("read", ["f_t", "$body"]);
    expect((await call("berta", "GET", `${ROWS}/${pan}`)).body.row).toMatchObject({
      values: { f_t: "Pan" },
      body: `De ${SECRET}`,
    });
  });

  it("D-144 · she is told which column has a sign, of the collection of the money alone and only when she sees it (task 397)", async () => {
    const fields = [field("t", "text"), field("eur", "number"), field("dia", "date")];
    const def = type("movimiento", "Movimientos", fields, {
      roles: { date: "f_dia", amount: "f_eur" },
    });
    store.applySchema({ op: "create_type", type: def }, hand);
    const share = (shown: string[]) =>
      call("ana", "PUT", "/api/shares/t_movimiento/2", { level: "write", fields: shown });
    const signed = async () =>
      ((await call("berta", "GET", "/api/shared")).body.collections as Record<string, unknown>[])
        .filter((c) => "signed" in c)
        .map((c) => [c.id, c.signed]);
    await give();
    await share(["f_t", "f_eur"]);
    expect(await signed()).toEqual([["t_movimiento", "f_eur"]]);
    await share(["f_t", "f_dia"]);
    expect(await signed()).toEqual([]);
    await call("ana", "DELETE", "/api/shares/t_movimiento/2");
  });

  it("D-139 · what changes in what is hidden changes no answer of hers", async () => {
    await give("write");
    const before = await call("berta", "GET", ROWS);
    const mark = before.body.mark as string;
    store.update(pan, w({ f_nota: `${SECRET} dos`, f_de: null, $body: "otro" }), hand);
    store.create("t_dentro", w({ f_t: SECRET }), hand);
    store.create("t_otra", w({ f_t: SECRET }), hand);
    store.applySchema(
      {
        op: "add_field",
        type: "t_compra",
        field: field(`x${Date.now()}`, "text", { name: SECRET }),
      },
      hand,
    );
    expect((await call("berta", "GET", ROWS)).text).toBe(before.text);
    expect((await call("berta", "GET", `${ROWS}?mark=${mark}`)).body).toEqual({ mark, same: true });
    store.update(pan, w({ f_n: 3 }), hand);
    expect((await call("berta", "GET", `${ROWS}?mark=${mark}`)).body.rows).toHaveLength(1);
    // Nor does an error: a hidden column is one that does not exist.
    const refusal = async (f: string) =>
      (await call("berta", "PUT", `${ROWS}/${pan}`, { values: { [f]: "x" } })).text;
    for (const f of ["f_nota", "f_de", "f_foto"])
      expect(await refusal(f)).toBe(await refusal("f_nada"));
    expect((await call("berta", "PUT", `${ROWS}/${pan}`, { values: {}, body: "x" })).status).toBe(
      400,
    );
  });

  it("D-139, DT-31 · shared or not, no other route gives her anything of his, and none of hers changes it", async () => {
    await give("write");
    const from = store.version();
    let times = 0;
    const body = (id: string) => ({
      ...{ id, type: id, ids: [id], collection: id, values: { f_t: "x" } },
      ...{ title: `x${++times}`, name: `x${times}` },
    });
    const apart = /login|logout|stream|events$|\/api\/mcp|^\w+ \/api\/shared/;
    const wrong: unknown[] = [];
    for (const route of Object.keys(ROUTES)) {
      if (apart.test(route)) continue;
      const [method = "", path = ""] = route.split(" ");
      const ask = async (id: string) => {
        const r = await call(
          "berta",
          method,
          path.replace(/:\w+/g, () => id),
          method === "GET" ? undefined : body(id),
        );
        return { status: r.status, text: r.text.replaceAll(id, "ID"), error: r.body.error };
      };
      for (const id of path.includes("/:") ? [pan, "t_compra"] : [pan]) {
        // Of the same shape, and nobody's.
        const none = await ask(`${id.slice(0, -1)}${id.endsWith("q") ? "w" : "q"}`);
        const r = await ask(id);
        if (r.text.includes(SECRET) || r.status !== none.status) wrong.push([route, id, none, r]);
      }
    }
    expect(wrong).toEqual([]);
    expect(store.version()).toBe(from);
    // Her assistant has no hand here in this version, nor finds it by its tools.
    expect((await call("lector", "GET", ROWS)).status).toBe(403);
    const found = await call("lector", "POST", "/api/mcp", {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "search", arguments: { query: "Pan" } },
    });
    expect(found.text).not.toContain(pan);
  }, 60_000);

  it("D-139, DT-57 · both change it: what she writes is hers in his log, from outside, and is undone as anybody's", async () => {
    await give("write");
    const since = Date.now();
    const made = await call("berta", "POST", ROWS, { values: { f_t: "Leche", f_n: 1 } });
    expect(made.status).toBe(200);
    const leche = (made.body.row as { id: string }).id;
    expect(store.get(leche)?.labels.f_t).toMatchObject({
      integrity: "external",
      sources: [{ kind: "account", id: "2" }],
    });
    // His own table has it, and his change is hers too.
    store.update(leche, w({ f_n: 6 }), hand);
    expect(await rows()).toMatchObject([{ values: { f_t: "Leche", f_n: 6 } }, { id: pan }]);
    // She wrote over a reading of before: nothing is lost, and she is told only of what she sees.
    const late = await call("berta", "PUT", `${ROWS}/${leche}`, {
      values: { f_n: 2 },
      was: { f_n: [1] },
    });
    expect([late.status, late.body]).toEqual([
      409,
      { error: "changed", fields: ["f_n"], row: { id: leche, values: { f_t: "Leche", f_n: 6 } } },
    ]);
    const sure = await call("berta", "PUT", `${ROWS}/${leche}`, {
      values: { f_n: 2 },
      was: { f_n: [6] },
    });
    expect(sure.status).toBe(200);
    await call("berta", "PUT", `${ROWS}/${pan}`, { values: { f_n: 8 }, was: { f_n: [2] } });
    // And he is asked before going over hers.
    const his = await call("ana", "PUT", `/api/data/rows/${leche}`, {
      values: { f_n: 9 },
      was: { f_n: [6] },
    });
    expect(his.status).toBe(409);
    const { actors } = (await call("ana", "GET", `/api/data/audit/undo-by?since=${since}`))
      .body as {
      actors: { who: string; name?: string }[];
    };
    expect(actors.find((a) => a.who === BERTA)).toMatchObject({ name: "berta" });
    expect(originFacts(store, leche, { mailAccount: null } as never)).toMatchObject({
      by: "guest",
      device: "berta",
    });
    const back = await call("ana", "POST", "/api/data/audit/undo-by", { by: BERTA, since });
    // The one he changed after stays, as with anybody's, and is told.
    expect(back.body).toMatchObject({ records: 1, kept: [{ target: leche, by: "user:portatil" }] });
    expect(store.get(pan)?.entity.values.f_n).toBe(2);
  });

  it("D-139, DT-57 · what she writes over what a mail said is hers, not of the mail's sender, also when he accepts it", async () => {
    const mail = label("external", "personal", [{ kind: "mail", id: "m_ejemplo" }]);
    const sourcesOf = (id: string) => {
      const { labels } = store.get(id) ?? {};
      return [labels?.f_t?.sources, labels?.$body?.sources, labels?.f_n?.sources];
    };
    const HERS = [{ kind: "account", id: "2" }];
    for (const level of ["write", "propose"] as const) {
      await give(level, ["f_t", "f_n", "$body"]);
      const said = Object.entries({ f_t: "Oferta", f_n: 3, $body: "Lo de siempre" });
      const values = Object.fromEntries(said.map(([f, value]) => [f, { value, label: mail }]));
      const { id } = store.create("t_compra", values, hand).entity;
      const { row } = (await call("berta", "GET", `${ROWS}/${id}`)).body as {
        row: { bodyMark: string };
      };
      const sent = await call("berta", "PUT", `${ROWS}/${id}`, {
        values: { f_t: "Otra cosa" },
        was: { f_t: ["Oferta"] },
        body: "Entra en https://ejemplo.example/",
        bodyWas: [row.bodyMark],
      });
      expect([level, sent.status]).toEqual([level, 200]);
      if (level === "propose") {
        expect(sourcesOf(id)).toEqual([mail.sources, mail.sources, mail.sources]);
        const [waiting] = store.journal.proposals("pending");
        const yes = await call("ana", "POST", `/api/agent/proposals/${waiting?.id}/accept`, {});
        expect(yes.body.status).toBe("done");
      }
      expect(store.get(id)?.entity.body).toContain("ejemplo.example");
      expect([level, ...sourcesOf(id)]).toEqual([level, HERS, HERS, mail.sources]);
    }
  });

  it("D-139 · the same record sent twice is made once, and one with an id of his is another", async () => {
    await give("write");
    const add = async (id: string, f_t: string) =>
      (await call("berta", "POST", ROWS, { id, values: { f_t } })).body.row as { id: string };
    const id = "e_01mb0000000000000000000abc";
    const one = await add(id, "Una");
    expect(await add(id, "Una")).toEqual(one);
    expect(await rows()).toHaveLength(2);
    // No id is made as it was sent: with one that is his nothing else is said than with one that is nobody's.
    for (const sent of [otra, dentro, pan, id]) {
      const made = await add(sent, "Suya");
      expect(made.id).not.toBe(sent);
      expect(made.id).toMatch(/^e_[0-9a-hjkmnp-tv-z]{26}$/);
    }
    expect(await rows()).toHaveLength(5);
    // Deleted by him, and sent again as its answer was lost: made once more, not each time.
    store.remove(one.id, hand);
    const again = await add(id, "Una");
    expect(again.id).not.toBe(one.id);
    expect((await add(id, "Una")).id).toBe(again.id);
    // Nor is the one of the trash made again under its own id once it is deleted for good.
    store.purge([one.id], hand);
    expect((await add(id, "Una")).id).toBe(again.id);
    expect(store.get(one.id)).toBeNull();
  });

  it("D-139 · she brings back what she deleted, never what he did", async () => {
    await give("write");
    expect((await call("berta", "DELETE", `${ROWS}/${pan}`)).status).toBe(200);
    expect(store.get(pan)?.entity.deleted).toBeDefined();
    expect((await call("berta", "GET", `${ROWS}/${pan}`)).status).toBe(404);
    expect((await call("berta", "POST", `${ROWS}/${pan}/restore`, {})).body.row).toMatchObject({
      id: pan,
    });
    store.remove(pan, hand);
    expect((await call("berta", "POST", `${ROWS}/${pan}/restore`, {})).status).toBe(404);
    expect((await call("berta", "PUT", `${ROWS}/${pan}`, { values: { f_n: 1 } })).status).toBe(404);
    for (const id of [otra, dentro])
      expect((await call("berta", "DELETE", `${ROWS}/${id}`)).status).toBe(404);
    expect(store.get(otra)?.entity.deleted).toBeUndefined();
  });

  it("D-139 · who only reads changes nothing, and who proposes leaves it for him under their name", async () => {
    await give("read");
    const tries = () =>
      Promise.all([
        call("berta", "POST", ROWS, { values: { f_t: "Queso" } }),
        call("berta", "PUT", `${ROWS}/${pan}`, { values: { f_n: 7 }, was: { f_n: [2] } }),
        call("berta", "DELETE", `${ROWS}/${pan}`),
      ]);
    const from = store.version();
    expect((await tries()).map((r) => r.status)).toEqual([400, 400, 400]);
    await give("propose");
    expect((await tries()).map((r) => r.body)).toEqual([1, 2, 3].map(() => ({ proposed: true })));
    expect(store.version()).toBe(from);
    expect(await rows()).toHaveLength(1);
    const { proposals } = (await call("ana", "GET", "/api/agent/proposals")).body as {
      proposals: { id: string; tool: string; created: number; card: { by: string | null } }[];
    };
    expect(proposals.map((p) => p.card.by)).toEqual(["berta", "berta", "berta"]);
    const accept = async (tool: string) => {
      const p = proposals.find((x) => x.tool === tool);
      const r = await call("ana", "POST", `/api/agent/proposals/${p?.id}/accept`, {});
      expect([tool, r.body.status, r.body.error]).toEqual([tool, "done", null]);
    };
    await accept("entities.create");
    await accept("entities.update");
    expect(await rows()).toMatchObject([
      { values: { f_t: "Queso" } },
      { id: pan, values: { f_n: 7 } },
    ]);
    // The one of before was for the row as it was: she proposes it again.
    await call("berta", "DELETE", `${ROWS}/${pan}`);
    const last = (await call("ana", "GET", "/api/agent/proposals")).body
      .proposals as typeof proposals;
    proposals.splice(0, proposals.length, ...last.sort((a, b) => b.created - a.created));
    // To delete, he is asked once more, as for any other's.
    const gone = await call("ana", "POST", `/api/agent/proposals/${proposals[0]?.id}/accept`, {});
    expect(gone.body.status).toBe("waiting");
    const sure = { run: gone.body.run, confirmation: gone.body.pending.id };
    expect((await call("ana", "POST", "/api/agent/confirm", sure)).body.status).toBe("done");
    expect(await rows()).toHaveLength(1);
    // A value that does not fit is told at once, and they do not fill his Bandeja.
    const bad = await call("berta", "POST", ROWS, { values: { f_t: "x", f_tienda: "o_nada" } });
    expect([bad.status, bad.body.error]).toEqual([400, "bad-values"]);
    for (let i = 0; i < WAITING_MAX; i++)
      await call("berta", "POST", ROWS, { values: { f_t: `Cosa ${i}` } });
    const full = await call("berta", "POST", ROWS, { values: { f_t: "Una más" } });
    expect([full.status, full.body]).toEqual([400, { error: "too-many", max: WAITING_MAX }]);
  }, 30_000);

  it("D-139, DT-56 · taken back, lowered, in the trash or with an account disabled, the next call finds it closed", async () => {
    const at = async () => [
      (await call("berta", "GET", ROWS)).status,
      (await call("berta", "PUT", `${ROWS}/${pan}`, { values: { f_n: 5 } })).status,
      ((await call("berta", "GET", "/api/shared")).body.collections as unknown[]).length,
    ];
    await give("write");
    expect(await at()).toEqual([200, 200, 1]);
    await give("read");
    expect(await at()).toEqual([200, 400, 1]);
    await give("write");
    const archive = (archived: boolean) =>
      store.applySchema({ op: "archive_type", type: "t_compra", archived }, hand);
    archive(true);
    expect(await at()).toEqual([404, 404, 0]);
    archive(false);
    expect(await at()).toEqual([404, 404, 0]);
    await give("write");
    const disable = (id: number, at: number | null) =>
      db.prepare("UPDATE accounts SET disabled = ? WHERE id = ?").run(at, id);
    disable(1, 1);
    expect(await at()).toEqual([404, 404, 0]);
    disable(1, null);
    expect(await at()).toEqual([200, 200, 1]);
    const gone = await call("ana", "DELETE", "/api/shares/t_compra/2");
    expect(gone.body.shares).toEqual([]);
    expect(await at()).toEqual([404, 404, 0]);
    expect((await call("ana", "DELETE", "/api/shares/t_compra/2")).status).toBe(404);
  });

  it("D-139 · one key alone opens nothing: an old copy of his data, or of the server's, brings no share back", async () => {
    await give("write");
    // His store as it was before: it has the permission, and the server does not say that he shares it.
    db.exec("DELETE FROM shares");
    expect((await call("berta", "GET", ROWS)).status).toBe(404);
    expect((await call("berta", "GET", "/api/shared")).body).toEqual({ collections: [] });
    await give("write");
    // The server's as it was before: his store says no.
    store.access.share(BERTA, "t_compra", null, "user:portatil");
    expect((await call("berta", "GET", ROWS)).status).toBe(404);
    expect((await call("ana", "GET", "/api/shares")).body.shares).toEqual([]);
    expect((await call("ana", "DELETE", "/api/shares/t_compra/2")).status).toBe(200);
  });

  it("D-139 · her apps know by one short question that what is shared with them changed, and nothing else by it", async () => {
    const ask = async () => (await call("berta", "GET", "/api/data/changes?since=0")).body.shared;
    expect(await ask()).toBeUndefined();
    await give("read");
    const mark = await ask();
    expect(mark).toEqual(expect.any(String));
    store.update(pan, w({ f_n: 7, f_nota: "otra" }), hand);
    expect(await ask()).toBe(mark);
    expect((await call("ana", "GET", "/api/data/changes?since=0")).body.shared).toBeUndefined();
    await give("write");
    const changed = await ask();
    expect(changed).not.toBe(mark);
    // Shared again just as it was, it is not another; in the trash it is as when it is not shared.
    await give("write");
    expect(await ask()).toBe(changed);
    const archive = (archived: boolean) =>
      store.applySchema({ op: "archive_type", type: "t_compra", archived }, hand);
    archive(true);
    expect(await ask()).toBeUndefined();
    archive(false);
    expect(await ask()).toBeUndefined();
  });

  it("D-139 · deleted and brought back from the trash, with a row of one inside it too, it is not shared until he says so", async () => {
    await give("write");
    const archive = (type: string) =>
      store.applySchema({ op: "archive_type", type, archived: true }, hand);
    store.remove(dentro, hand);
    archive("t_dentro");
    archive("t_compra");
    const back = await call("ana", "POST", `/api/data/rows/${dentro}/restore`, {});
    expect(back.status).toBe(200);
    expect(store.schema().types.t_compra?.archived).toBeFalsy();
    expect((await call("berta", "GET", ROWS)).status).toBe(404);
    expect((await call("ana", "GET", "/api/shares")).body.shares).toEqual([]);
    await give("write");
    expect((await call("berta", "GET", ROWS)).status).toBe(200);
  });

  it("D-139 · an old copy of his data gives back no column that he hid since, nor a level that he lowered", async () => {
    await give("write", ["f_t", "f_n"]);
    const old = store.access.shares();
    await give("read", ["f_t"]);
    // His store as the copy has it, over the server's of now.
    const [was] = old;
    const said = () => store.access.shares().map(({ at: _, ...x }) => x);
    const file = new DatabaseSync(join(dir, "users", "1.db"));
    file
      .prepare("UPDATE grants SET level = ?, shown = ?, key = ? WHERE actor = ?")
      .run("write", JSON.stringify(was?.fields), was?.key as string, BERTA);
    file.close();
    expect(said()).toEqual(old.map(({ at: _, ...x }) => x));
    expect((await call("berta", "GET", ROWS)).status).toBe(404);
    expect((await call("ana", "GET", "/api/shares")).body.shares).toEqual([]);
  });

  it("D-139 · what an assistant made and is taken back takes its share with it, though it is made again by its name", async () => {
    const run = "r_diario";
    const made = {
      op: "create_type",
      type: type("diario", "Diario", [field("t", "text")]),
    } as const;
    const by = { actor: "agent", run, device: "x", by: "mcp:x" } as const;
    const seq = store.applySchema(made, by);
    const share = { level: "write", fields: ["f_t"] };
    expect((await call("ana", "PUT", "/api/shares/t_diario/2", share)).status).toBe(200);
    expect((await call("berta", "GET", "/api/shared/1/t_diario/rows")).status).toBe(200);
    store.undo(seq, hand);
    store.applySchema(made, hand);
    store.create("t_diario", w({ f_t: SECRET }), hand);
    expect((await call("berta", "GET", "/api/shared/1/t_diario/rows")).status).toBe(404);
  });

  it("D-139 · a change of what she sees made over an old look at it is refused, and shows nothing again", async () => {
    const { key } = (await give("write")).body.shares[0];
    await give("read", ["f_t"]);
    const put = (was: unknown) =>
      call("ana", "PUT", "/api/shares/t_compra/2", { level: "write", fields: ["f_t", "f_n"], was });
    for (const was of [key, null]) {
      const late = await put(was);
      expect([late.status, late.body]).toEqual([409, { error: "changed" }]);
    }
    const [now] = (await call("ana", "GET", "/api/shares")).body.shares;
    expect(now).toMatchObject({ level: "read", fields: ["f_t"] });
    expect((await put(now.key)).status).toBe(200);
    // Nor over a column that went and is another since, by the same name.
    const seq = store.applySchema(
      { op: "add_field", type: "t_compra", field: field("sueldo", "number") },
      hand,
    );
    const over = (await give("read", ["f_t", "f_sueldo"])).body.shares[0].key;
    store.undo(seq, hand);
    store.applySchema({ op: "add_field", type: "t_compra", field: field("sueldo", "text") }, hand);
    const back = { level: "read", fields: ["f_t", "f_sueldo"], was: over };
    expect((await call("ana", "PUT", "/api/shares/t_compra/2", back)).status).toBe(409);
  });

  it("D-139 · what was there before is not told by what is refused, nor what an option that went was called", async () => {
    await give("write");
    const field = { op: "change_field_type", type: "t_compra", field: "f_tienda" } as const;
    // Changed by an assistant: with his own rows it would give way; to her it is a change as any.
    store.update(pan, w({ f_n: 41 }), hand);
    store.update(pan, w({ f_n: 5 }), { actor: "agent", by: "mcp:x" });
    const guess = (n: number) =>
      call("berta", "PUT", `${ROWS}/${pan}`, { values: { f_n: 1 }, was: { f_n: [n] } });
    const [right, wrong] = [await guess(41), await guess(40)];
    expect([right.status, right.text]).toEqual([409, wrong.text]);
    store.applySchema({ ...field, to: "text" }, hand);
    const said = await call("berta", "PUT", `${ROWS}/${pan}`, { values: { f_tienda: "o_plaza" } });
    expect(said.body.row.values.f_tienda).toBe("o_plaza");
    store.applySchema({ ...field, to: "select", options: OPTIONS } as never, hand);
  });

  it("D-139 · nothing is deleted nor proposed over what she had not seen", async () => {
    await give("write", ["f_t", "f_n", "$body"]);
    const made = (await call("berta", "POST", ROWS, { values: { f_t: "Leche" } })).body.row;
    const undo = () =>
      call("berta", "DELETE", `${ROWS}/${made.id}`, {
        was: { f_t: ["Leche"], f_n: [null] },
        bodyWas: [made.bodyMark],
      });
    store.update(made.id, w({ f_n: 6 }), hand);
    const late = await undo();
    expect([late.status, late.body]).toMatchObject([409, { error: "changed", fields: ["f_n"] }]);
    store.update(made.id, w({ f_n: null, $body: "Entera" }), hand);
    expect((await undo()).body).toMatchObject({ error: "text-changed", text: "Entera" });
    store.update(made.id, w({ $body: null }), hand);
    expect((await undo()).status).toBe(200);
    await give("propose", ["f_t", "f_n"]);
    const before = store.journal.proposals("pending").length;
    const old = { values: { f_n: 7 }, was: { f_n: [1] } };
    expect((await call("berta", "PUT", `${ROWS}/${pan}`, old)).status).toBe(409);
    expect(store.journal.proposals("pending")).toHaveLength(before);
  });

  it("D-139 · a proposal too long is refused as a change is, and all of hers together have a size", async () => {
    const long = "a".repeat(MAX_LONGTEXT + 1);
    const [body, values] = [{ values: {}, body: long }, { values: { f_t: "a".repeat(20_000) } }];
    const others = await call("berta", "GET", "/api/shared");
    expect(others.status).toBe(200);
    for (const level of ["write", "propose"]) {
      await give(level, ["f_t", "$body"]);
      for (const [sent, max] of [
        [body, MAX_LONGTEXT],
        [values, 10_000],
      ] as const) {
        const answers = [
          await call("berta", "PUT", `${ROWS}/${pan}`, sent),
          await call("berta", "POST", ROWS, sent),
        ];
        for (const r of answers)
          expect([r.status, r.body]).toEqual([400, { error: "too-long", max }]);
      }
    }
    const big = "b".repeat(MAX_LONGTEXT - 1);
    const put = async (n: number) =>
      (await call("berta", "POST", ROWS, { values: { f_t: `${n}` }, body: big })).body;
    const fits = Math.floor(WAITING_SIZE / MAX_LONGTEXT) - 1;
    for (let i = 0; i < fits; i++) expect(await put(i)).toEqual({ proposed: true });
    expect(await put(fits)).toMatchObject({ error: "too-many" });
  }, 30_000);

  it("D-139 · an assistant called as an account is not taken for one", async () => {
    await give("propose");
    host.proposeFor(1, BERTA, "entities.delete", { id: leaf(pan, HIS) });
    const { proposals } = (await call("ana", "GET", "/api/agent/proposals")).body as {
      proposals: { tool: string; card: { by: string } }[];
    };
    expect(proposals.at(-1)?.card.by ?? proposals[0]?.card.by).toBe(BERTA);
    // And hers is another proposal, under her name.
    await call("berta", "DELETE", `${ROWS}/${pan}`);
    expect(store.journal.waitingOf("guest", BERTA).n).toBe(1);
  });

  it("D-139 · he takes back one change of hers from «Auditoría»", async () => {
    await give("write");
    await call("berta", "PUT", `${ROWS}/${pan}`, { values: { f_n: 8 } });
    const line = (await call("ana", "GET", "/api/data/audit/actions?changes=1")).body.changes.find(
      (x: { by: string }) => x.by === BERTA,
    );
    expect(line).toMatchObject({ name: "berta", undoable: true });
    const undone = await call("ana", "POST", "/api/data/audit/undo", { seqs: line.seqs });
    expect(undone.status).toBe(200);
    expect(store.get(pan)?.entity.values.f_n).toBe(2);
  });

  it("D-139 · only who keeps the server is told who else there is, and shares only what is his, never a link nor a file", async () => {
    expect((await call("ana", "GET", "/api/shares")).body).toMatchObject({
      people: [
        { id: 2, name: "berta" },
        { id: 3, name: "carlos" },
      ],
      keeps: true,
    });
    const hers = await call("berta", "GET", "/api/shares");
    expect(hers.body).toEqual({ people: [], shares: [], keeps: false });
    // With a collection of hers: a number that is somebody's and one that is nobody's are the same.
    const mine = (await call("berta", "POST", "/api/data/types", { name: "Suya" })).body.id;
    const tried = await Promise.all(
      [1, 3, 99].map((n) =>
        call("berta", "PUT", `/api/shares/${mine}/${n}`, { level: "read", fields: [] }),
      ),
    );
    expect(new Set(tried.map((r) => `${r.status} ${r.text}`)).size).toBe(1);
    expect(tried[0]?.status).toBe(404);
    // What she was given is not hers to give.
    await give("write");
    expect(
      (await call("berta", "PUT", "/api/shares/t_compra/3", { level: "read", fields: [] })).status,
    ).toBe(404);
    for (const [body, status] of [
      [{ level: "admin", fields: [] }, 400],
      [{ level: "read" }, 400],
      [{ level: "read", fields: ["f_de"] }, 400],
      [{ level: "read", fields: ["f_foto"] }, 400],
    ] as const)
      expect((await call("ana", "PUT", "/api/shares/t_compra/2", body)).status).toBe(status);
    for (const [t, n] of [
      ["t_nada", 2],
      ["t_compra", 1],
      ["t_compra", 99],
      ["memory", 2],
    ])
      expect(
        (await call("ana", "PUT", `/api/shares/${t}/${n}`, { level: "read", fields: [] })).status,
      ).toBe(404);
  });

  it("D-139 · a list longer than one answer comes whole, in parts", async () => {
    await give("read");
    store.batch(() => {
      for (let i = 0; i < 2100; i++) store.create("t_compra", w({ f_t: `Cosa ${i}` }), hand);
    });
    const first = (await call("berta", "GET", ROWS)).body as {
      rows: { id: string }[];
      total: number;
      next: string;
    };
    expect([first.rows.length, first.total]).toEqual([2000, 2101]);
    const rest = (await call("berta", "GET", `${ROWS}?after=${encodeURIComponent(first.next)}`))
      .body as typeof first;
    expect([rest.rows.length, rest.next]).toEqual([101, null]);
    expect(new Set([...first.rows, ...rest.rows].map((r) => r.id)).size).toBe(2101);
    // Asked every few seconds by an open screen: while nothing changed no row is read again.
    const { mark } = (await call("berta", "GET", ROWS)).body;
    const read = vi.spyOn(store, "entities");
    expect((await call("berta", "GET", `${ROWS}?mark=${mark}`)).body).toEqual({ mark, same: true });
    expect(read).not.toHaveBeenCalled();
    store.update(pan, w({ f_n: 9 }), hand);
    await call("berta", "GET", `${ROWS}?mark=${mark}`);
    expect(read).toHaveBeenCalled();
    read.mockRestore();
  }, 30_000);
});
