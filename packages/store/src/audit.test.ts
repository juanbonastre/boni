import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { label, type TypeDef } from "@boni/entities";
import { cpu, TIMED, under } from "@boni/pace";
import { afterEach, describe, expect, it } from "vitest";
import { blame } from "./blame.ts";
import { MIGRATIONS } from "./migrations.ts";
import { BODY, type OpMeta, openUserStore, type UserStore } from "./store.ts";

/** The audit (audit.ts) with invented data only (the repo is public). */
const OWNER = label("user", "public", [{ kind: "turn", id: "t1" }]);
const MODEL = label("model", "public", [{ kind: "model", id: "mcp:claude-ejemplo" }]);
const me: OpMeta = { actor: "user", device: "portatil" };
const mcp: OpMeta = { actor: "agent", run: "mcp-1", by: "mcp:claude-ejemplo" };
const nota = (): TypeDef => ({
  id: "t_nota",
  key: "nota",
  name: "Nota",
  fields: [
    { id: "f_titulo", key: "titulo", name: "Título", type: "text", label: OWNER },
    { id: "f_estado", key: "estado", name: "Estado", type: "text", label: OWNER },
  ],
  titleField: "f_titulo",
  sensitivity: "personal",
  schemaVersion: 1,
  label: OWNER,
});

const dirs: string[] = [];
const stores: UserStore[] = [];
afterEach(() => {
  for (const s of stores.splice(0)) s.close();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
let clock = Date.UTC(2026, 9, 24, 10);
const fresh = () => {
  const dir = mkdtempSync(join(tmpdir(), "boni-audit-"));
  dirs.push(dir);
  const path = join(dir, "boni.db");
  const s = openUserStore(path, { now: () => (clock += 1000) });
  stores.push(s);
  s.applySchema({ op: "create_type", type: nota() }, { actor: "system" });
  return { s, path };
};
/** A run of an automation, and how what it writes is kept. */
const automated = (s: UserStore): OpMeta => {
  s.journal.createAutomationRun({
    id: "r-auto",
    automation: "a-pedidos",
    version: 1,
    test: false,
    state: "running",
    trigger: "t",
    fields: "{}",
    startedBy: "schedule",
    device: null,
    retryOf: null,
    at: clock,
    started: clock,
    doc: null,
  });
  return { actor: "user", run: "r-auto" };
};
const t = (v: string, l = OWNER) => ({ value: v, label: l });
const DAY_AHEAD = 86_400_000;

describe("the audit", () => {
  it("says who made each entity and who changed it; a model can not say it was someone else", () => {
    const { s } = fresh();
    const e = s.create("t_nota", { f_titulo: t("Plan de ejemplo") }, me);
    s.update(e.entity.id, { f_estado: t("hecho", MODEL) }, mcp);
    const m = s.audit.meta([e.entity.id]).get(e.entity.id);
    expect(m).toMatchObject({
      createdBy: "user:portatil",
      updatedBy: "mcp:claude-ejemplo",
      editors: ["user:portatil", "mcp:claude-ejemplo"],
      viewers: [],
    });
  });

  it("records what each actor saw (fields, shapes, the text) without any value, and who saw an entity", () => {
    const { s } = fresh();
    const e = s.create(
      "t_nota",
      { f_titulo: t("Reunión de ejemplo"), [BODY]: t("Texto secreto") },
      me,
    );
    const id = e.entity.id;
    const seen = (fields: string[], body: "text" | "shape" | null, shapes: string[] = []) => ({
      entity: id,
      type: "t_nota",
      version: 1,
      fields,
      shapes,
      body,
      files: [],
    });
    s.audit.record({
      at: clock,
      by: "mcp:claude-ejemplo",
      run: "mcp-2",
      tool: "mcp.search",
      target: { collection: "t_nota" },
      decision: "allow",
      result: { rows: 1 },
      seen: [seen(["f_titulo"], null)],
    });
    // The same entity twice in one action is one row: the most it saw.
    const a2 = s.audit.record({
      at: clock + 5,
      by: "model:reader:openrouter/ejemplo",
      run: "r1",
      tool: "model.reader",
      decision: "allow",
      seen: [seen(["f_titulo"], "shape", ["f_estado"]), seen([], "text")],
    });
    // A denied action: kept, but nobody saw anything by it.
    s.audit.record({
      at: clock + 6,
      by: "model:planner:anthropic/ejemplo",
      tool: "entities.get",
      decision: "deny",
      rule: "R3",
      seen: [seen(["f_titulo"], "text")],
    });
    expect(s.audit.accessOf([a2]).get(a2)).toEqual([
      { ...seen(["f_titulo"], "text", ["f_estado"]) },
    ]);
    expect(s.audit.seenBy(id).map((x) => [x.by, x.fields, x.body])).toEqual([
      ["model:reader:openrouter/ejemplo", ["f_titulo"], "text"],
      ["mcp:claude-ejemplo", ["f_titulo"], null],
    ]);
    expect(s.audit.meta([id]).get(id)).toMatchObject({
      viewers: ["mcp:claude-ejemplo", "model:reader:openrouter/ejemplo"],
      seenBy: "model:reader:openrouter/ejemplo",
    });
    // No value of the entity is in the audit's tables.
    const text = JSON.stringify([s.audit.actions(), [...s.audit.accessOf([1, 2, 3]).values()]]);
    expect(text).not.toContain("Reunión de ejemplo");
    expect(text).not.toContain("Texto secreto");
  });

  it("is out of reach of read queries", () => {
    const { s } = fresh();
    for (const table of [
      "actions",
      "access",
      "entity_meta",
      "ops",
      "facts",
      "changes",
      "fact_labels",
    ])
      expect(() => s.readQuery(`SELECT * FROM ${table}`)).toThrow();
    // Nor through a name a query gives them, or the labels' view.
    for (const sql of [
      "WITH field_prov AS (SELECT * FROM fact_labels) SELECT * FROM field_prov",
      `WITH "field_prov"(a, b) /* x */ AS -- y
        MATERIALIZED (SELECT * FROM fact_labels) SELECT * FROM field_prov`,
    ])
      expect(() => s.readQuery(sql)).toThrow("prohibited");
  });

  it("verifies both chains, and finds a row changed or removed by hand", () => {
    const { s, path } = fresh();
    const e = s.create("t_nota", { f_titulo: t("Uno") }, me);
    s.update(e.entity.id, { f_titulo: t("Dos") }, me);
    s.audit.record({ at: clock, by: "mcp:x", tool: "mcp.read", decision: "allow", seen: [] });
    s.audit.record({ at: clock, by: "mcp:x", tool: "mcp.read", decision: "allow", seen: [] });
    expect(s.audit.verify()).toEqual({ ok: true, ops: 3, actions: 2, broken: null });
    const db = new DatabaseSync(path);
    for (const [sql, back] of [
      [
        "facts SET value = '\"Tres\"' WHERE change = 3",
        "facts SET value = '\"Dos\"' WHERE change = 3",
      ],
      ["changes SET version = 9 WHERE seq = 3", "changes SET version = 2 WHERE seq = 3"],
      ["ops SET at = at + 1 WHERE seq = 3", "ops SET at = at - 1 WHERE seq = 3"],
    ]) {
      db.exec(`UPDATE ${sql}`);
      expect(s.audit.verify()).toMatchObject({ ok: false, broken: "ops:3" });
      db.exec(`UPDATE ${back}`);
      expect(s.audit.verify().ok).toBe(true);
    }
    db.exec("DELETE FROM actions WHERE seq = 1");
    expect(s.audit.verify()).toMatchObject({ ok: false, broken: "actions:2" });
    db.close();
  });

  it("chains the operations of a store made before it, and fills their system columns", () => {
    const dir = mkdtempSync(join(tmpdir(), "boni-audit-"));
    dirs.push(dir);
    const path = join(dir, "old.db");
    const db = new DatabaseSync(path);
    for (const m of MIGRATIONS.slice(0, 9)) db.exec(m as string);
    db.exec("PRAGMA user_version = 9");
    db.exec(
      `INSERT INTO ops (at, actor, device, run, kind, target, before, after) VALUES
        (1, 'import', NULL, 'i1', 'create', 'e1', NULL, '{"entity":{"body":"a"}}'),
        (2, 'user', 'movil', NULL, 'update', 'e1', '{}', '{"body":"a\\nb"}'),
        (3, 'agent', NULL, 'r1', 'update', 'e1', '{}', '{"values":{}}')`,
    );
    db.close();
    const s = openUserStore(path);
    stores.push(s);
    expect(s.audit.verify()).toEqual({ ok: true, ops: 3, actions: 0, broken: null });
    expect(s.audit.meta(["e1"]).get("e1")).toMatchObject({
      createdBy: "import",
      updatedBy: "agent",
      editors: ["import", "user:movil", "agent"],
    });
    expect(blame(s.bodyVersions("e1")).map((l) => [l.text, l.by])).toEqual([
      ["a", "import"],
      ["b", "user:movil"],
    ]);
  });

  it("keeps the activity per quarter in the store: a new instance starts from the sum, never from every row (task 43)", {
    ...TIMED,
    timeout: 120_000,
  }, () => {
    const { s, path } = fresh();
    const at0 = Date.UTC(2026, 9, 1, 10);
    const ids = Array.from(
      { length: 50 },
      (_, i) => s.create("t_nota", { f_titulo: t(`Nota ${i}`) }, me).entity.id,
    );
    const seen = (id: string) => ({
      entity: id,
      type: "t_nota",
      version: 1,
      fields: ["f_titulo"],
      shapes: [],
      body: null,
      files: [],
    });
    // Invented volume shaped like his: 2,000 reads over 40 days, each seeing ten notes (20,000 rows of access).
    s.batch(() => {
      for (let i = 0; i < 2000; i++)
        s.audit.record({
          at: at0 + (i % 40) * DAY_AHEAD + (i % 7) * 60_000,
          by: i % 2 ? "model:reader:fake" : "mcp:claude-ejemplo",
          run: `r${i}`,
          tool: "mcp.query",
          target: {},
          decision: "allow",
          result: null,
          seen: ids.slice((i * 10) % 50, ((i * 10) % 50) + 10).map(seen),
        });
    });
    const from = at0 + 10 * DAY_AHEAD;
    const sum = (rows: { by: string; type: string; reads: number; writes: number }[]) => {
      const m = new Map<string, { reads: number; writes: number }>();
      for (const r of rows) {
        const c = m.get(`${r.by}|${r.type}`) ?? { reads: 0, writes: 0 };
        c.reads += r.reads;
        c.writes += r.writes;
        m.set(`${r.by}|${r.type}`, c);
      }
      return Object.fromEntries(m);
    };
    const t1 = cpu();
    const first = s.audit.activitySince(0, 0, from);
    const firstMs = cpu() - t1;
    // 30 of the 40 days: 1,500 reads of ten notes each, half by each actor; and the 50 creations (the store's clock).
    expect(sum(first.rows)).toEqual({
      "model:reader:fake|t_nota": { reads: 7500, writes: 0 },
      "mcp:claude-ejemplo|t_nota": { reads: 7500, writes: 0 },
      "user:portatil|t_nota": { reads: 0, writes: 50 },
    });
    // From where it was: only what came since; nothing new, nothing.
    expect(s.audit.activitySince(first.action, first.op, from).rows).toEqual([]);
    s.audit.record({
      at: at0 + 39 * DAY_AHEAD,
      by: "mcp:claude-ejemplo",
      run: "r-new",
      tool: "mcp.read",
      target: {},
      decision: "allow",
      result: null,
      seen: [seen(ids[0] as string)],
    });
    const since = s.audit.activitySince(first.action, first.op, from);
    expect(sum(since.rows)).toEqual({ "mcp:claude-ejemplo|t_nota": { reads: 1, writes: 0 } });
    // Opened again (a restart): the sum as kept, in milliseconds, the same numbers.
    s.close();
    stores.splice(stores.indexOf(s), 1);
    const again = openUserStore(path);
    stores.push(again);
    const t2 = cpu();
    const restarted = again.audit.activitySince(0, 0, from);
    const againMs = cpu() - t2;
    console.log(
      `activity of 20,000 reads: the first pass ${firstMs.toFixed(0)} ms, after a restart ${againMs.toFixed(0)} ms`,
    );
    expect(sum(restarted.rows)).toEqual({
      "model:reader:fake|t_nota": { reads: 7500, writes: 0 },
      "mcp:claude-ejemplo|t_nota": { reads: 7501, writes: 0 },
      "user:portatil|t_nota": { reads: 0, writes: 50 },
    });
    under(againMs, Math.max(50, firstMs / 2), "cpu", "the activity after a restart");
    // The window moving later leaves the earlier quarters out; the whole audit stays summed in the table.
    // (the day 39's fifty reads are all the reader's, and the one read added after.)
    expect(sum(again.audit.activitySince(0, 0, at0 + 39 * DAY_AHEAD).rows)).toEqual({
      "model:reader:fake|t_nota": { reads: 500, writes: 0 },
      "mcp:claude-ejemplo|t_nota": { reads: 1, writes: 0 },
    });
  });

  it("problem 450 · says which writes deleted and which are an accepted proposal's, asked whole or since the last", () => {
    const { s } = fresh();
    const agent = (run: string): OpMeta => ({ actor: "agent", run });
    const run = (id: string, origin: string) =>
      s.journal.startRun({ id, turn: null, origin, device: null, started: clock });
    run("r-accepted", "accepted");
    run("r-other", "background");
    const one = s.create("t_nota", { f_titulo: t("Una") }, agent("r-accepted")).entity.id;
    const two = s.create("t_nota", { f_titulo: t("Dos") }, agent("r-other")).entity.id;
    s.remove(two, me);
    const bare = (x: { by: string; type: string }) => {
      const { q: _q, ...rest } = x as { q: number; by: string; type: string };
      return rest;
    };
    const first = s.audit.activitySince(0, 0, 0);
    expect(first.erased.map(bare)).toEqual([{ by: "user:portatil", type: "t_nota", n: 1 }]);
    expect(first.accepted.map(bare)).toEqual([
      { by: "agent", type: "t_nota", run: "r-accepted", writes: 1, erased: 0 },
    ]);
    // From there, only what came after.
    s.remove(one, agent("r-accepted"));
    const since = s.audit.activitySince(first.action, first.op, 0);
    expect(since.erased.map(bare)).toEqual([{ by: "agent", type: "t_nota", n: 1 }]);
    expect(since.accepted.map(bare)).toEqual([
      { by: "agent", type: "t_nota", run: "r-accepted", writes: 1, erased: 1 },
    ]);
    const none = s.audit.activitySince(since.action, since.op, 0);
    expect([none.erased, none.accepted]).toEqual([[], []]);
  });

  it("says which writes an automation's run made, asked whole or since the last", () => {
    const { s } = fresh();
    const its = automated(s);
    const one = s.create("t_nota", { f_titulo: t("Una") }, its).entity.id;
    s.create("t_nota", { f_titulo: t("Suya") }, me);
    const bare = ({ q: _, ...x }: { q: number; by: string }) => Object.values(x);
    const first = s.audit.activitySince(0, 0, 0);
    expect(first.automated.map(bare)).toEqual([["user:?", "t_nota", "a-pedidos", 1, 0]]);
    s.remove(one, its);
    const since = s.audit.activitySince(first.action, first.op, 0);
    expect(since.automated.map(bare)).toEqual([["user:?", "t_nota", "a-pedidos", 1, 1]]);
    expect(s.audit.activitySince(since.action, since.op, 0).automated).toEqual([]);
    // «Auditoría» lists them as the automation's, and never among his.
    const who = (q: { byPrefix?: string }) =>
      s.handOps({ limit: 9, records: ["t_nota"], ...q }).map((o) => [o.kind, o.by, o.hand]);
    const [gone, his, made] = [
      ["delete", "automation:a-pedidos", false],
      ["create", "user:portatil", true],
      ["create", "automation:a-pedidos", false],
    ];
    expect(who({})).toEqual([gone, his, made]);
    expect(who({ byPrefix: "user:" })).toEqual([his]);
    expect(who({ byPrefix: "automation:" })).toEqual([gone, made]);
    // A record's system columns too (task 313): made by it, then changed by him; what is kept is as it was.
    const two = s.create("t_nota", { f_titulo: t("Dos") }, its).entity.id;
    const his1 = s.create("t_nota", { f_titulo: t("Tres") }, me).entity.id;
    s.update(two, { f_titulo: t("Cambiada") }, me);
    const both = ["automation:a-pedidos", "user:portatil"];
    expect([...s.audit.metaByRuns([his1, two, one, "no-hay"])]).toEqual([
      [two, { createdBy: both[0], updatedBy: both[1], editors: both }],
      [one, { createdBy: both[0], updatedBy: both[0], editors: [both[0]] }],
    ]);
    expect(s.audit.meta([two]).get(two)).toMatchObject({
      createdBy: "user:?",
      updatedBy: "user:portatil",
      editors: ["user:?", "user:portatil"],
    });
  });

  it("follows who wrote each record as the log grows: its run, a write gone back, one deleted for good and brought back (task 313)", () => {
    const { s } = fresh();
    const its = automated(s);
    const who = (id: string) => s.audit.metaByRuns([id]).get(id);
    const one = s.create("t_nota", { f_titulo: t("Una") }, me).entity.id;
    expect(who(one)).toBeUndefined();
    // Read inside a write that goes back: nothing of it stays.
    expect(() =>
      s.batch(() => {
        s.update(one, { f_titulo: t("No") }, its);
        expect(who(one)?.updatedBy).toBe("automation:a-pedidos");
        throw new Error("back");
      }),
    ).toThrow("back");
    s.update(one, { f_titulo: t("Suya") }, { ...me, device: "movil" });
    expect(who(one)).toBeUndefined();
    s.update(one, { f_titulo: t("De ella") }, its);
    const editors = ["user:portatil", "user:movil", "automation:a-pedidos"];
    const now = { createdBy: editors[0], updatedBy: editors[2], editors };
    expect(who(one)).toEqual(now);
    s.remove(one, me);
    expect(who(one)).toEqual({ ...now, updatedBy: editors[0] });
    s.purge([one], me);
    s.create("t_nota", { f_titulo: t("Vuelve") }, { actor: "import" }, one);
    // As its kept columns: only what came after, and no automation did.
    expect(s.audit.meta([one]).get(one)?.editors).toEqual(["import"]);
    expect(who(one)).toBeUndefined();
    s.update(one, { f_titulo: t("Otra vez") }, its);
    expect(who(one)).toEqual({
      createdBy: "import",
      updatedBy: editors[2],
      editors: ["import", editors[2]],
    });
  });

  it("who wrote each record costs little at his volume: 2,800 of them, one changed every hour for a year (A-15, task 313)", {
    ...TIMED,
    timeout: 120_000,
  }, () => {
    const { s, path } = fresh();
    const its = automated(s);
    // Its many writes do not move the clock of the other tests.
    const at = clock;
    const ids = s.batch(() =>
      Array.from(
        { length: 2800 },
        (_, i) => s.create("t_nota", { f_titulo: t(`Nota ${i}`) }, i % 2 ? me : its).entity.id,
      ),
    );
    const hourly = ids[0] as string;
    s.batch(() => {
      for (let i = 0; i < 8760; i++) s.update(hourly, { f_titulo: t(`Vez ${i}`) }, its);
      for (let i = 0; i < 20_000; i++)
        s.update(ids[1 + (i % 2799)] as string, { f_estado: t(`${i}`) }, me);
    });
    clock = at;
    const again = openUserStore(path);
    stores.push(again);
    const took = (of: string[]) => {
      const from = cpu();
      expect(again.audit.metaByRuns(of).size).toBeGreaterThan(0);
      return cpu() - from;
    };
    const first = took(ids);
    // The next ask reads only what came after.
    const next = took(ids);
    s.update(hourly, { f_titulo: t("Una más") }, its);
    const one = took([hourly]);
    under(first, 400, "cpu");
    under(next, 100, "cpu");
    under(one, 15, "cpu");
  });

  it("problem 339 · gives the calls to a model that failed in a period, and no other action", () => {
    const { s } = fresh();
    const call = (at: number, result: unknown, tool = "model.reader", n: number | null = null) =>
      s.audit.record({ at, by: "model:reader:x/y", tool, decision: "allow", call: n, result });
    call(1000, { tokens: 5 });
    call(2000, { error: "timeout" });
    call(3000, { error: "bad-answer" }, "model.planner", 7);
    call(4000, { error: "timeout" }, "net.fetch");
    call(9000, { error: "timeout" });
    expect(s.audit.failedCalls(0, 9000).map(({ at, by, call: n }) => [at, by, n])).toEqual([
      [2000, "model:reader:x/y", null],
      [3000, "model:reader:x/y", 7],
    ]);
  });

  it("counts a period's activity from the kept sums, the same as reading the audit, at any bounds (task 108)", () => {
    const { s, path } = fresh();
    const at0 = Date.UTC(2026, 9, 1, 10);
    const ids = Array.from(
      { length: 20 },
      (_, i) => s.create("t_nota", { f_titulo: t(`Nota ${i}`) }, me).entity.id,
    );
    const read = (i: number, at: number) =>
      s.audit.record({
        at,
        by: i % 3 ? "model:reader:fake" : "mcp:claude-ejemplo",
        run: `r${i}`,
        tool: "mcp.query",
        target: {},
        decision: i % 11 ? "allow" : "deny",
        result: null,
        seen: ids.slice(i % 20, (i % 20) + 3).map((id, k) => ({
          entity: id,
          type: (i + k) % 2 ? "t_nota" : "t_otra",
          version: 1,
          fields: ["f_titulo"],
          shapes: [],
          body: null,
          files: [],
        })),
      });
    // Ten days of reads, one every 37 minutes and a few seconds: none on a quarter's edge.
    s.batch(() => {
      for (let i = 0; i < 400; i++) read(i, at0 + i * 2_222_222);
    });
    // As the old route counted them: the audit read whole, by actor and day, and by collection and actor.
    const exact = (st: UserStore, from: number, to: number) => ({
      days: st.audit.activity(from, to),
      types: st.audit
        .byType(from, to)
        .sort((a, b) => a.type.localeCompare(b.type) || a.by.localeCompare(b.by)),
    });
    const kept = (st: UserStore, from: number, to: number) => {
      const days = new Map<string, { day: string; by: string; reads: number; writes: number }>();
      const types = new Map<string, { type: string; by: string; reads: number; writes: number }>();
      for (const r of st.audit.activityIn(from, to)) {
        const day = new Date(r.q * 15 * 60_000).toISOString().slice(0, 10);
        const d = days.get(`${day}|${r.by}`) ?? { day, by: r.by, reads: 0, writes: 0 };
        d.reads += r.reads;
        d.writes += r.writes;
        days.set(`${day}|${r.by}`, d);
        const x = types.get(`${r.type}|${r.by}`) ?? { type: r.type, by: r.by, reads: 0, writes: 0 };
        x.reads += r.reads;
        x.writes += r.writes;
        types.set(`${r.type}|${r.by}`, x);
      }
      return {
        days: [...days.values()]
          .filter((r) => r.reads || r.writes)
          .sort((a, b) => a.day.localeCompare(b.day) || a.by.localeCompare(b.by)),
        types: [...types.values()]
          .filter((r) => r.reads || r.writes)
          .sort((a, b) => a.type.localeCompare(b.type) || a.by.localeCompare(b.by)),
      };
    };
    const periods: [number, number][] = [
      [at0 + 1_234_567, at0 + 8 * DAY_AHEAD + 4_321],
      [at0 + 3 * DAY_AHEAD + 60_000, at0 + 3 * DAY_AHEAD + 600_000], // inside one quarter
      [at0 + 2 * DAY_AHEAD - 5 * 60_000, at0 + 3 * DAY_AHEAD + 7 * 60_000], // across a day, not a whole one
      [Date.UTC(2026, 9, 3), Date.UTC(2026, 9, 6)], // whole days only
      [0, Date.now() + DAY_AHEAD], // everything, the creations included
    ];
    for (const [from, to] of periods) expect(kept(s, from, to)).toEqual(exact(s, from, to));
    expect(exact(s, ...(periods[0] as [number, number])).days.length).toBeGreaterThan(10);
    // What comes after is added to the kept sums, and counted.
    for (let i = 400; i < 450; i++) read(i, at0 + i * 2_222_222);
    for (const [from, to] of periods) expect(kept(s, from, to)).toEqual(exact(s, from, to));
    // An account from before migration 24: its days are filled from the quarters it kept, then kept with them.
    s.close();
    stores.splice(stores.indexOf(s), 1);
    const sql = new DatabaseSync(path);
    sql.exec("DROP TABLE activity_d; DROP INDEX runs_started; PRAGMA user_version = 23");
    sql.close();
    const again = openUserStore(path);
    stores.push(again);
    for (const [from, to] of periods) expect(kept(again, from, to)).toEqual(exact(again, from, to));
  });

  it("filters actions by kind of actor and by collection", () => {
    const { s } = fresh();
    const e = s.create("t_nota", { f_titulo: t("Uno") }, me);
    const seen = [
      {
        entity: e.entity.id,
        type: "t_nota",
        version: 1,
        fields: [],
        shapes: [],
        body: null,
        files: [],
      },
    ];
    s.audit.record({ at: clock, by: "mcp:a", tool: "mcp.read", decision: "allow", seen });
    s.audit.record({ at: clock, by: "model:reader:x/y", tool: "model.reader", decision: "allow" });
    expect(s.audit.actions({ byPrefix: "model:" }).map((a) => a.by)).toEqual(["model:reader:x/y"]);
    expect(s.audit.actions({ type: "t_nota" }).map((a) => a.by)).toEqual(["mcp:a"]);
    expect(s.audit.changes(0, Date.UTC(2100, 0, 1))).toEqual({ kinds: { create: 1 }, undone: 0 });
  });

  it("counts reads and writes per day, actor and collection", () => {
    const { s } = fresh();
    const e = s.create("t_nota", { f_titulo: t("Uno") }, me);
    s.update(e.entity.id, { f_titulo: t("Dos", MODEL) }, mcp);
    s.audit.record({
      at: clock,
      by: "mcp:claude-ejemplo",
      tool: "mcp.read",
      decision: "allow",
      seen: [
        {
          entity: e.entity.id,
          type: "t_nota",
          version: 2,
          fields: ["f_titulo"],
          shapes: [],
          body: "text",
          files: [],
        },
      ],
    });
    const from = Date.UTC(2026, 9, 1);
    const to = Date.UTC(2026, 10, 1);
    expect(s.audit.byType(from, to)).toEqual(
      expect.arrayContaining([
        { type: "t_nota", by: "mcp:claude-ejemplo", reads: 1, writes: 1 },
        { type: "t_nota", by: "user:portatil", reads: 0, writes: 1 },
      ]),
    );
    expect(s.audit.activity(from, to)).toEqual(
      expect.arrayContaining([
        { day: "2026-10-24", by: "mcp:claude-ejemplo", reads: 1, writes: 1 },
      ]),
    );
    // The same per collection too (Boni's «Actividad de Boni»).
    expect(s.audit.activityByType(from, to)).toEqual(
      expect.arrayContaining([
        { day: "2026-10-24", by: "mcp:claude-ejemplo", type: "t_nota", reads: 1, writes: 1 },
        { day: "2026-10-24", by: "user:portatil", type: "t_nota", reads: 0, writes: 1 },
      ]),
    );
    expect(s.audit.activityByType(to, to + 1)).toEqual([]);
    // Each action on its day where the account lives (the caller says which), not always the UTC one.
    expect(s.audit.activityByType(from, to, () => "2026-10-25")).toEqual(
      expect.arrayContaining([
        { day: "2026-10-25", by: "mcp:claude-ejemplo", type: "t_nota", reads: 1, writes: 1 },
      ]),
    );
    // Calls to models in a period, oldest first, cost in dollars or null when unknown.
    s.journal.modelCall({
      run: "r1",
      role: "reader",
      provider: "fake",
      model: "m-ejemplo",
      promptHash: "h",
      request: {},
      response: {},
      usage: { input: 10, output: 2, cost: 0.5 },
      at: clock,
    });
    s.journal.modelCall({
      run: "r1",
      role: "planner",
      provider: "fake",
      model: "m-ejemplo",
      promptHash: "h",
      request: {},
      response: {},
      usage: null,
      at: clock + 1,
    });
    const calls = s.journal.modelCallsIn(from, to + DAY_AHEAD);
    expect(calls.map((c) => [c.role, c.input, c.output, c.cost])).toEqual([
      ["reader", 10, 2, 0.5],
      ["planner", 0, 0, null],
    ]);
    expect(new Set(calls.map((c) => c.n)).size).toBe(2);
    expect(s.journal.modelCallsIn(clock + 2, clock + 3)).toEqual([]);
    const st = s.audit.storage();
    expect(st.types).toEqual([expect.objectContaining({ type: "t_nota", rows: 1 })]);
    expect(st.audit.actions).toBe(1);
  });
});

describe("the storage figures (task 43)", () => {
  it("are bytes, read from each row's header (a text is never read whole to be measured); the history by collection", () => {
    const { s } = fresh();
    s.applySchema(
      { op: "create_type", type: { ...nota(), id: "t_otra", key: "otra", name: "Otra" } },
      { actor: "system" },
    );
    // The same note in two collections, but «ñ» takes two bytes where «n» takes one.
    s.create("t_nota", { f_titulo: t("nnnn") }, me);
    const otra = s.create("t_otra", { f_titulo: t("ññññ") }, me);
    const sizes = () => new Map(s.audit.storage().types.map((x) => [x.type, x]));
    const before = sizes();
    expect((before.get("t_otra")?.bytes ?? 0) - (before.get("t_nota")?.bytes ?? 0)).toBe(4);
    // A change is history of its own collection only.
    const was = before.get("t_otra")?.history ?? 0;
    s.update(otra.entity.id, { f_estado: t("hecha") }, me);
    const after = sizes();
    expect(after.get("t_otra")?.history).toBeGreaterThan(was);
    expect(after.get("t_nota")?.history).toBe(before.get("t_nota")?.history);
  });

  it("are kept as they grow: the figures of summing everything, counted a slice at a time, then only what is new (task 107)", () => {
    const { s, path } = fresh();
    s.applySchema(
      { op: "create_type", type: { ...nota(), id: "t_otra", key: "otra", name: "Otra" } },
      { actor: "system" },
    );
    const ids = Array.from(
      { length: 60 },
      (_, i) =>
        s.create(i % 2 ? "t_otra" : "t_nota", { f_titulo: t(`Nota ${i} ${"ñ".repeat(i)}`) }, me)
          .entity.id,
    );
    for (const id of ids) s.update(id, { f_estado: t("hecha") }, me);
    const seen = (id: string) => ({
      entity: id,
      type: "t_nota",
      version: 1,
      fields: ["f_titulo"],
      shapes: [],
      body: null,
      files: [],
    });
    const read = (i: number) =>
      s.audit.record({
        at: clock + i,
        by: "model:reader:fake",
        run: `r${i}`,
        tool: "mcp.query",
        target: { i },
        decision: "allow",
        result: null,
        seen: ids.slice(i % 50, (i % 50) + 10).map(seen),
      });
    const call = (i: number) =>
      s.journal.modelCall({
        run: `r${i}`,
        role: "reader",
        provider: "fake",
        model: "m-ejemplo",
        promptHash: "h",
        request: { texto: "x".repeat(500 + i) },
        response: { ok: true },
        usage: null,
        at: clock + i,
      });
    s.batch(() => {
      for (let i = 0; i < 700; i++) read(i);
      for (let i = 0; i < 450; i++) call(i);
    });
    // What the figures were before (task 43): every table summed whole, on another connection.
    const whole = () => {
      const db = new DatabaseSync(path, { readOnly: true });
      try {
        const history = Object.fromEntries(
          db
            .prepare(
              `SELECT x.type AS type, sum(h.b) AS b FROM (
                 SELECT target AS id, coalesce(octet_length(before), 0) + coalesce(octet_length(after), 0) AS b FROM ops
                 UNION ALL
                 SELECT record, coalesce(octet_length(value), 0) + octet_length(record) + octet_length(field) FROM facts
               ) h JOIN entities x ON x.id = h.id GROUP BY x.type`,
            )
            .all()
            .map((r) => [r.type, Number(r.b)]),
        );
        const mc = db
          .prepare(
            "SELECT count(*) AS n, sum(octet_length(request) + octet_length(response)) AS b FROM model_calls",
          )
          .get() as { n: number; b: number };
        const au = db
          .prepare(
            `SELECT (SELECT count(*) FROM actions) AS a, (SELECT count(*) FROM access) AS x,
               (SELECT sum(octet_length(by) + octet_length(tool) + coalesce(octet_length(target), 0) + 64) FROM actions)
               + (SELECT sum(octet_length(entity) + octet_length(fields) + octet_length(shapes) + 48) FROM access) AS b`,
          )
          .get() as { a: number; x: number; b: number };
        return {
          history,
          modelCalls: { rows: Number(mc.n), bytes: Number(mc.b) },
          audit: { actions: Number(au.a), access: Number(au.x), bytes: Number(au.b) },
        };
      } finally {
        db.close();
      }
    };
    const figures = (x: UserStore) => {
      const st = x.audit.storage();
      return {
        history: Object.fromEntries(st.types.map((y) => [y.type, y.history])),
        modelCalls: st.modelCalls,
        audit: st.audit,
      };
    };
    // A slice per call when no time is left, and each call says whether it is done: the reads (700 actions, 100 per
    // slice) take seven slices and the calls (450, 100 per slice) five; a slice that finishes its part goes on to the
    // next part in the same call, so 6 + 4 calls end early and the eleventh finishes.
    let turns = 1;
    while (!s.audit.storageCatchUp(0)) turns++;
    expect(turns).toBe(11);
    expect(s.audit.storageCatchUp(0)).toBe(true);
    expect(figures(s)).toEqual(whole());
    expect(whole().audit).toMatchObject({ actions: 700, access: 7000 });
    // The files' sizes from their index, never from the rows that sit among their bytes; so the move's batches (D1).
    const plan = new DatabaseSync(path, { readOnly: true });
    for (const sql of [
      "SELECT count(*) AS n, coalesce(sum(size), 0) AS bytes, coalesce(sum(CASE WHEN inside = 0 THEN size ELSE 0 END), 0) AS out FROM files",
      "SELECT sha256, mime, size, parts, disk, inside FROM files WHERE inside = 1 AND disk = 0 ORDER BY sha256",
      "SELECT sha256, mime, size, parts, disk, inside FROM files INDEXED BY files_meta WHERE sha256 = ?",
    ])
      expect(
        plan
          .prepare(`EXPLAIN QUERY PLAN ${sql}`)
          .all()
          .map((r) => r.detail),
      ).toEqual([expect.stringMatching(/COVERING INDEX files_meta/)]);
    plan.close();
    // What comes after is added, and only it: a change, a read and a call.
    s.update(ids[3] as string, { f_estado: t("otra vez") }, me);
    read(1000);
    call(1000);
    expect(figures(s)).toEqual(whole());
    // Opened again (a restart): the kept sums, nothing to count again.
    s.close();
    stores.splice(stores.indexOf(s), 1);
    const again = openUserStore(path);
    stores.push(again);
    expect(again.audit.storageCatchUp(0)).toBe(true);
    expect(figures(again)).toEqual(whole());
  });
});

describe("blame", () => {
  it("gives each line to whoever left it as it is", () => {
    const v = (text: string | null, by: string, seq: number) => ({ text, by, at: seq, seq });
    const lines = blame([
      v("# Plan\nuno\ndos", "user:portatil", 1),
      v("# Plan\nuno\nINSERTADO\ndos", "mcp:claude", 2),
      v("# Plan\nuno cambiado\nINSERTADO\ndos\nfinal", "model:reader:x", 3),
      v("# Plan\nuno cambiado\ndos\nfinal", "user:movil", 4),
    ]);
    expect(lines.map((l) => [l.text, l.by])).toEqual([
      ["# Plan", "user:portatil"],
      ["uno cambiado", "model:reader:x"],
      ["dos", "user:portatil"],
      ["final", "model:reader:x"],
    ]);
    expect(blame([v("a", "x", 1), v(null, "y", 2)])).toEqual([]);
  });
});
