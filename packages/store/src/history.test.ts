import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { label, type TypeDef, type Value } from "@boni/entities";
import { afterEach, describe, expect, it, vi } from "vitest";
import { compactStore } from "./files.ts";
import type { HistoryMode, HistoryPhase } from "./history.ts";
import { BODY, type LogRow, type OpMeta, openUserStore, type UserStore } from "./store.ts";

/** The history as facts and the move of a store of before to them (docs/datos.md §4.3 and §6.2), with invented data only. */
const OWNER = label("user", "personal", [{ kind: "turn", id: "t1" }]);
const MAIL = label("external", "personal", [{ kind: "mail", id: "m1" }]);
const me: OpMeta = { actor: "user", device: "portatil" };
const w = (value: Value, l = OWNER) => ({ value, label: l });

const type = (id: string, name: string): TypeDef => ({
  id,
  key: id.slice(2),
  name,
  fields: [
    { id: "f_titulo", key: "titulo", name: "Título", type: "text", label: OWNER },
    { id: "f_estado", key: "estado", name: "Estado", type: "text", label: OWNER },
    { id: "f_notas", key: "notas", name: "Notas", type: "text", label: OWNER },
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
let now = Date.UTC(2026, 11, 24, 10);
const at = (path: string, history?: HistoryMode): UserStore => {
  const s = openUserStore(path, { now: () => (now += 1000), ...(history ? { history } : {}) });
  stores.push(s);
  return s;
};
const shut = (s: UserStore) => {
  stores.splice(stores.indexOf(s), 1);
  s.close();
};
const file = () => {
  const dir = mkdtempSync(join(tmpdir(), "boni-history-"));
  dirs.push(dir);
  return join(dir, "boni.db");
};
const fresh = (history?: HistoryMode) => {
  const path = file();
  const s = at(path, history);
  s.applySchema({ op: "create_type", type: type("t_nota", "Notas") }, { actor: "system" });
  s.applySchema({ op: "create_type", type: type("t_idea", "Ideas") }, { actor: "system" });
  return { s, path };
};
/** Rows of a table, by a connection of its own. */
function rows<T = Record<string, unknown>>(path: string, sql: string, ...args: string[]): T[] {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    return db
      .prepare(sql)
      .all(...args)
      .map((r) => ({ ...r })) as T[];
  } finally {
    db.close();
  }
}

/** The same numbers in every run: a test that failed once fails again. */
function dice(seed: number) {
  let a = seed;
  return (n: number) => {
    a = (Math.imul(a, 1103515245) + 12345) & 0x7fffffff;
    return (a >> 8) % n;
  };
}
const WORDS =
  "la reunión del lunes 🙂 con el equipo; revisar niño café\nfactura luz agua piso".split(" ");
const paragraph = (d: (n: number) => number, lines: number) =>
  Array.from({ length: lines }, () =>
    Array.from({ length: 6 + d(8) }, () => WORDS[d(WORDS.length)]).join(" "),
  ).join("\n");

/**
 * What a person, an agent and a collection's changes do to a store, `n` of them, on notes and ideas: long texts edited
 * here and there, fields emptied, written with what they had, from another source, records moved to the other
 * collection, deleted, restored and deleted for good, columns that change type or go, undos of one change and of a run.
 */
function life(s: UserStore, seed: number, n: number): void {
  const d = dice(seed);
  /** What his column takes now: a text, or a number once it was changed to one. */
  const state = (t: string, x: number) =>
    s.schema().types[t]?.fields.find((f) => f.id === "f_estado")?.type === "number" ? x : `${x}`;
  const alive = () =>
    [...s.list("t_nota"), ...s.list("t_idea")]
      .sort((a, b) => a.entity.created - b.entity.created)
      .map((e) => e.entity.id);
  for (let i = 0; i < n; i++) {
    const ids = alive();
    const id = ids[d(ids.length || 1)];
    const meta: OpMeta = d(3) ? me : { actor: "agent", run: `r${seed}-${Math.floor(i / 7)}` };
    const from = d(4) ? OWNER : MAIL;
    const what = d(24);
    if (!id || what < 3) {
      const t = d(2) ? "t_nota" : "t_idea";
      s.create(
        t,
        {
          f_titulo: w(`Nota ${i}`, from),
          ...(d(2) ? { f_estado: w(state(t, d(30)), from) } : {}),
          ...(d(2) ? { [BODY]: w(paragraph(d, 1 + d(30)), from) } : {}),
        },
        meta,
      );
    } else if (what < 12) {
      const text = s.get(id, { body: true })?.entity.body ?? "";
      const cut = d(text.length + 1);
      s.update(
        id,
        { [BODY]: w(`${text.slice(0, cut)}${paragraph(d, 1)}${text.slice(cut + d(40))}`, from) },
        meta,
      );
    } else if (what < 15)
      s.update(
        id,
        {
          f_estado: w(d(5) ? state(s.get(id)?.entity.type as string, d(90)) : null, from),
          f_titulo: w(`Nota ${d(9)}`),
        },
        meta,
      );
    else if (what < 16) s.update(id, { f_notas: w(paragraph(d, 8), from) }, meta);
    else if (what < 17) {
      const e = s.get(id)?.entity;
      if (e) s.update(id, { f_titulo: w(e.values.f_titulo ?? null, from) }, meta);
    } else if (what < 18)
      s.retype(id, s.get(id)?.entity.type === "t_nota" ? "t_idea" : "t_nota", meta);
    else if (what < 20) {
      s.remove(id, meta);
      if (d(2)) s.restore(id, meta);
      else if (i % 2) s.purge([id], me);
    } else if (what < 21)
      s.applySchema(
        {
          op: "change_field_type",
          type: "t_nota",
          field: "f_estado",
          to:
            s.schema().types.t_nota?.fields.find((f) => f.id === "f_estado")?.type === "text"
              ? "number"
              : "text",
        } as never,
        meta,
      );
    else {
      const last = s.lastChange(id);
      try {
        if (d(2) && last) s.undo(last.seq, me);
        else if (meta.run) s.undoRun(meta.run, me);
      } catch {
        // A later change is in the way, or its collection's column is another: as it is for a person.
      }
    }
  }
}

type Said = {
  values?: Record<string, unknown>;
  labels?: Record<string, unknown>;
  body?: unknown;
  type?: unknown;
};
/**
 * What the log says of a change, without the fields it wrote with what they had and where they came from already: the
 * form of before kept them, a fact is only of what changed (DT-08); and with half a character as its text keeps it.
 */
function said(o: LogRow) {
  if (o.kind !== "update" && o.kind !== "create") return o;
  const flat = (x: unknown): Said => {
    const s = (x ?? {}) as Said & { entity?: Said };
    return s.entity ? { ...s.entity, labels: s.labels } : s;
  };
  const [a, b] = [flat(o.before), flat(o.after)];
  const of = (s: Said, f: string) => [
    (f === BODY
      ? (s.body as string | null)?.replace(/\p{Surrogate}/gu, "\ufffd")
      : s.values?.[f]) ?? null,
    s.labels?.[f] ?? null,
  ];
  const fields: Record<string, unknown> = {};
  for (const f of new Set([BODY, ...Object.keys(b.values ?? {}), ...Object.keys(b.labels ?? {})]))
    if (JSON.stringify(of(a, f)) !== JSON.stringify(of(b, f))) fields[f] = [of(a, f), of(b, f)];
  return {
    ...o,
    before: { type: a.type, version: (a as { version?: number }).version },
    after: { type: b.type, version: (b as { version?: number }).version },
    fields,
  };
}
const saidAll = (s: UserStore) => s.log().map(said);
/** Every record remade from its facts alone, beside what it is; in the trash too, by the store's own comparison. */
function expectRemade(s: UserStore) {
  for (const t of ["t_nota", "t_idea"])
    for (const e of s.entities(t, { deep: true, body: true })) {
      const { trashed, ...is } = s.history.remade(e.id) ?? { trashed: true };
      const values = Object.fromEntries(Object.entries(e.values).filter(([, v]) => v !== null));
      expect(is).toEqual({ type: e.type, values, body: e.body ?? null });
      expect(trashed ?? false).toBe(false);
    }
  expect(s.history.compare().different).toEqual([]);
}
/** What D2 keeps, which an earlier server knows nothing of. */
const OWN = ["facts", "facts_base", "changes", "prov", "fact_labels"];
/** `what` done to a store with both forms by a server from before D2: it writes only the form of before. */
function byEarlierServer(path: string, what: (s: UserStore) => void) {
  const db = new DatabaseSync(path);
  for (const t of OWN) db.exec(`CREATE TABLE kept_${t} AS SELECT * FROM ${t}`);
  const [{ v }] = db.prepare("SELECT v FROM history_store WHERE k = 'phase'").all() as [
    { v: string },
  ];
  db.exec("UPDATE history_store SET v = 'ops' WHERE k = 'phase'");
  const s = at(path, "ops");
  what(s);
  shut(s);
  for (const t of OWN)
    db.exec(`DELETE FROM ${t}; INSERT INTO ${t} SELECT * FROM kept_${t}; DROP TABLE kept_${t}`);
  db.prepare("UPDATE history_store SET v = ? WHERE k = 'phase'").run(v);
  db.close();
}
/** Steps until the move is in that phase or stops; one change at a time with `ms` 0. */
function until(s: UserStore, phase: HistoryPhase, ms = 0) {
  for (let i = 0; i < 100_000 && s.history.phase() !== phase; i++) {
    const p = s.history.step(ms);
    if (p.stopped) throw new Error(`stopped: ${p.bad.join("; ")}`);
  }
  expect(s.history.phase()).toBe(phase);
}

describe("what a change leaves", () => {
  it("DT-08 · a header, and a fact for each field that changed: one written with what it had leaves none", () => {
    const { s, path } = fresh();
    const id = s.create("t_nota", { f_titulo: w("Uno"), f_estado: w("a") }, me).entity.id;
    s.update(id, { f_titulo: w("Uno"), f_estado: w("b") }, me);
    s.update(id, { f_titulo: w("Uno"), f_estado: w("b") }, me);
    const facts = rows(
      path,
      "SELECT change, field, value FROM facts WHERE record = ? ORDER BY change, field",
      id,
    );
    expect(facts).toEqual([
      { change: 3, field: "$type", value: '"t_nota"' },
      { change: 3, field: "f_estado", value: '"a"' },
      { change: 3, field: "f_titulo", value: '"Uno"' },
      { change: 4, field: "f_estado", value: '"b"' },
    ]);
    // The header stays: when, who, which device; its values are nowhere else.
    expect(
      rows(path, "SELECT seq, actor, device, before, after, label FROM ops WHERE target = ?", id),
    ).toEqual(
      [3, 4, 5].map((seq) => ({
        seq,
        actor: "user",
        device: "portatil",
        before: null,
        after: null,
        label: null,
      })),
    );
    expect(s.log({ target: id }).map((o) => [o.before, o.after])).toMatchObject([
      [null, { entity: { values: { f_titulo: "Uno", f_estado: "a" } } }],
      [
        { values: { f_estado: "a" }, version: 1 },
        { values: { f_estado: "b" }, version: 2 },
      ],
      [{ values: {} }, { values: {} }],
    ]);
    expect(s.audit.verify().ok).toBe(true);
  });

  it("DT-09 · a long text is its splices, whole every so many or when they weigh more; its print finds one that is not right", () => {
    const { s, path } = fresh();
    const d = dice(7);
    let text = paragraph(d, 60);
    const id = s.create("t_nota", { f_titulo: w("Plan"), [BODY]: w(text) }, me).entity.id;
    const was = [text];
    for (let i = 0; i < 80; i++) {
      const cut = text.indexOf(" ", d(text.length - 200));
      text = `${text.slice(0, cut)} cambio ${i} ${text.slice(cut)}`;
      s.update(id, { [BODY]: w(text) }, me);
      was.push(text);
    }
    expect(s.bodyVersions(id).map((v) => v.text)).toEqual(was);
    const kinds = rows<{ kind: number; n: number }>(
      path,
      "SELECT kind, length(value) AS n FROM facts WHERE record = ? AND field = '$body' ORDER BY change",
      id,
    );
    // One whole, 24 splices at most, and again; all of it weighs a few whole texts and not eighty.
    expect(kinds.map((k) => (k.kind === 2 ? "|" : ".")).join("")).toBe(
      `|${".".repeat(24)}|${".".repeat(24)}|${".".repeat(24)}|${".".repeat(5)}`,
    );
    expect(kinds.reduce((n, k) => n + k.n, 0)).toBeLessThan(text.length * 7);
    // Another text altogether is kept whole at once.
    s.update(id, { [BODY]: w(paragraph(dice(8), 40)) }, me);
    expect(
      rows(path, "SELECT kind FROM facts WHERE record = ? ORDER BY change DESC LIMIT 1", id),
    ).toEqual([{ kind: 2 }]);
    // A splice changed by hand is not read as if it were what he wrote.
    const db = new DatabaseSync(path);
    db.exec(
      "UPDATE facts SET value = replace(value, 'cambio 40', 'cambio 4O') WHERE field = '$body'",
    );
    db.close();
    expect(() => s.log({ target: id })).toThrow(expect.objectContaining({ code: "broken" }));
    expect(s.get(id, { body: true })?.entity.body).toBe(paragraph(dice(8), 40));
    // The record goes on: read, and edited again.
    s.update(id, { [BODY]: w("Otro."), f_titulo: w("Plan dos") }, me);
    expect(s.get(id, { body: true })?.entity).toMatchObject({ body: "Otro." });
    expect(s.audit.verify()).toMatchObject({ ok: false });
  });

  it("DT-10 · any record made again from its facts is the one there is, and reading a record reads no fact", () => {
    const { s, path } = fresh();
    life(s, 11, 250);
    expectRemade(s);
    expect(s.audit.verify()).toMatchObject({ ok: true, broken: null });
    const before = s.entities("t_nota", { deep: true, body: true });
    const [some] = before;
    const db = new DatabaseSync(path);
    db.exec("DELETE FROM facts");
    db.close();
    expect(s.entities("t_nota", { deep: true, body: true })).toEqual(before);
    expect(s.get(some?.id as string, { body: true })?.entity).toEqual(some);
  });

  it("DT-11 · where a value came from is in its fact, each source once, and a field's label is that of its last fact", () => {
    const { s, path } = fresh();
    const id = s.create("t_nota", { f_titulo: w("Uno"), f_estado: w("a", MAIL) }, me).entity.id;
    for (let i = 0; i < 20; i++) s.update(id, { f_estado: w(`v${i}`, i % 2 ? OWNER : MAIL) }, me);
    // The same value from another source is a change of its source alone.
    s.update(id, { f_estado: w("v19", MAIL) }, me);
    expect(s.get(id)?.labels).toEqual({ f_titulo: OWNER, f_estado: MAIL });
    expect(s.log({ target: id }).at(-1)).toMatchObject({
      before: { values: { f_estado: "v19" }, labels: { f_estado: OWNER } },
      after: { values: { f_estado: "v19" }, labels: { f_estado: MAIL } },
    });
    expect(rows(path, "SELECT type FROM sqlite_master WHERE name = 'field_prov'")).toEqual([
      { type: "view" },
    ]);
    expect(
      rows(
        path,
        "SELECT l.label, count(*) AS n FROM facts f JOIN fact_labels l ON l.id = f.label WHERE f.record = ? GROUP BY f.label ORDER BY n",
        id,
      ),
    ).toMatchObject([{ n: 11 }, { n: 12 }]);
    const last = rows<{ n: number }>(
      path,
      "SELECT max(change) AS n FROM facts WHERE record = ?",
      id,
    );
    expect(rows(path, "SELECT field, op FROM field_prov WHERE entity = ? ORDER BY op", id)).toEqual(
      [
        { field: "f_titulo", op: 3 },
        { field: "f_estado", op: last[0]?.n },
      ],
    );
  });
});

describe("the move of a store of before", () => {
  it("DT-13 · says the same of every change in each phase, takes what is written meanwhile, and ends with the form of before gone and the log whole", () => {
    const { s: old, path } = fresh("ops");
    life(old, 3, 220);
    const log = saidAll(old);
    // Everything a life has is in it.
    expect(new Set(log.map((o) => o.kind))).toEqual(
      new Set(["schema", "create", "update", "delete", "restore", "purge"]),
    );
    expect(log.filter((o) => o.undoes).length).toBeGreaterThan(5);
    shut(old);

    // Nothing starts by itself: the server makes its copy first.
    let s = at(path);
    expect(s.history.step(0)).toMatchObject({ phase: "ops", converted: 0 });
    s.history.begin();
    for (let i = 0; i < 100; i++) s.history.step(0);
    expect(s.history.status()).toMatchObject({
      phase: "converting",
      converted: 100,
      stopped: false,
    });
    // Cut and taken up again, with writes in between: they come in their turn.
    shut(s);
    s = at(path);
    expect(saidAll(s)).toEqual(log);
    life(s, 4, 40);
    until(s, "checking");
    for (let i = 0; i < 5; i++) s.history.step(0);
    life(s, 5, 40);
    until(s, "both");
    expect(s.history.status()).toMatchObject({ bad: [], found: 0 });
    expectRemade(s);
    life(s, 6, 40);

    // Read from the facts, and from the form of before (the way back): the same, change by change.
    const read = saidAll(s);
    shut(s);
    let back = at(path, "ops");
    expect(back.history.status()).toMatchObject({ phase: "both", mode: "ops" });
    expect(saidAll(back)).toEqual(read);
    // What is written while back in it is in both, so going on needs nothing again.
    life(back, 7, 30);
    const kept = saidAll(back);
    shut(back);
    s = at(path);
    expect(s.history.phase()).toBe("both");
    expect(saidAll(s)).toEqual(kept);
    expect(s.audit.verify()).toMatchObject({ ok: true });

    // How long both have been kept: what passes between two looks, up to a most, whatever the clock does.
    const since = s.history.status().since as number;
    expect(s.history.keptBoth(since + 9999, 50_000)).toBe(9999);
    expect(s.history.keptBoth(since + 9_000_000, 50_000)).toBe(59_999);
    expect(s.history.keptBoth(since + 70_000, 50_000)).toBe(59_999);
    expect(s.history.keptBoth(since + 70_001, 50_000)).toBe(60_000);
    // Each field's source as it is now, in both.
    const labels = "SELECT entity, field, label, op FROM field_prov ORDER BY entity, field";
    const before = rows(path, labels);
    expect(
      rows(
        path,
        labels.replace(
          "field_prov",
          "(SELECT p.entity, p.field, l.label, p.change AS op FROM prov p JOIN fact_labels l ON l.id = p.label)",
        ),
      ),
    ).toEqual(before);
    s.history.beginEmptying();
    for (let i = 0; i < 50; i++) s.history.step(0);
    expect(s.history.status()).toMatchObject({ phase: "emptying", emptied: 50 });
    expect(saidAll(s)).toEqual(kept);
    expect(s.audit.verify()).toMatchObject({ ok: true });
    life(s, 8, 30);
    until(s, "compact");
    const whole = saidAll(s);
    expect(whole.slice(0, kept.length).map((o) => o.seq)).toEqual(kept.map((o) => o.seq));
    expectRemade(s);
    expect(s.audit.verify()).toMatchObject({ ok: true });
    expect(
      rows(
        path,
        "SELECT count(*) AS n FROM ops WHERE kind NOT IN ('schema', 'purge') AND after IS NOT NULL",
      ),
    ).toEqual([{ n: 0 }]);
    shut(s);
    const packed = compactStore(path);
    expect(packed?.after).toBeLessThan(packed?.before ?? 0);
    s = at(path);
    expect(s.history.phase()).toBe("facts");
    expect(saidAll(s)).toEqual(whole);
    expect(s.audit.verify()).toMatchObject({ ok: true });
    life(s, 9, 40);
    expectRemade(s);
    shut(s);
    // Nothing to go back to in it: asked for, it stays with its facts.
    back = at(path, "ops");
    expect(back.history.phase()).toBe("facts");
    expect(back.log()).toHaveLength(back.version());
  });

  it("DT-13 · a store an earlier server wrote in meanwhile takes what came when it opens again, a label it took away and what it deleted for good too", () => {
    const { s: old, path } = fresh("ops");
    life(old, 21, 60);
    const gone = old.create("t_nota", { f_titulo: w("Secreto uno", MAIL), f_estado: w("1") }, me)
      .entity.id;
    old.update(gone, { [BODY]: w("Secreto dos. ".repeat(40)) }, me);
    const back = old.create("t_nota", { f_titulo: w("Queda") }, me).entity.id;
    old.update(back, { f_notas: w("de un correo", MAIL) }, me);
    shut(old);
    let s = at(path);
    s.history.begin();
    until(s, "both", 50);
    const n = s.version();
    shut(s);
    let log: unknown[] = [];
    let labels: unknown[] = [];
    let hand: unknown[] = [];
    // Each record's labels, as anybody reads them.
    const labelsOf = (x: UserStore) =>
      [...x.list("t_nota", { includeDeleted: true }), ...x.list("t_idea", { includeDeleted: true })]
        .map((e) => [e.entity.id, e.labels])
        .sort();
    byEarlierServer(path, (x) => {
      x.undo(n, me);
      expect(x.get(back)?.labels).toEqual({ f_titulo: OWNER });
      x.remove(gone, me);
      x.purge([gone], me);
      life(x, 22, 40);
      log = saidAll(x);
      labels = labelsOf(x);
      hand = x.handOps({ limit: 500 });
    });
    s = at(path);
    expect(s.history.phase()).toBe("converting");
    expect(s.handOps({ limit: 500 })).toEqual(hand);
    // Before the move gets there it is said as it is, too.
    expect(saidAll(s)).toEqual(log);
    expect(s.audit.verify()).toMatchObject({ ok: true });
    until(s, "both");
    expect(s.history.status()).toMatchObject({ bad: [], found: 0, converted: s.version() });
    expect(saidAll(s)).toEqual(log);
    expectRemade(s);
    expect(s.audit.verify()).toMatchObject({ ok: true });
    for (const t of ["facts", "facts_base"])
      expect(rows(path, `SELECT * FROM ${t} WHERE record = ?`, gone)).toEqual([]);
    s.history.beginEmptying();
    until(s, "compact", 50);
    expect(saidAll(s)).toEqual(log);
    expect(labelsOf(s)).toEqual(labels);
    expect(s.audit.verify()).toMatchObject({ ok: true });
  });

  it("DT-13 · with part of the old form emptied, an earlier server's write takes nothing from the log, nor hides what does not hold", () => {
    const { s: old, path } = fresh("ops");
    const id = old.create("t_nota", { f_titulo: w("Uno") }, me).entity.id;
    old.update(id, { f_titulo: w("Dos") }, me);
    const n = old.version();
    old.update(id, { f_titulo: w("Tres") }, me);
    const other = old.create("t_nota", { f_titulo: w("Otra"), f_estado: w("1") }, me).entity.id;
    old.applySchema(
      { op: "change_field_type", type: "t_nota", field: "f_estado", to: "number" } as never,
      me,
    );
    shut(old);
    let s = at(path);
    s.history.begin();
    until(s, "both", 50);
    s.history.beginEmptying();
    until(s, "compact", 50);
    const last = s.version();
    s.update(id, { f_titulo: w("Cuatro") }, me);
    const log = saidAll(s);
    shut(s);
    // The earlier server cannot write a value there; deleting it can, and deleting for good.
    const db = new DatabaseSync(path);
    db.exec(`DROP VIEW field_prov; CREATE TABLE field_prov (
      entity TEXT NOT NULL, field TEXT NOT NULL, label TEXT NOT NULL, op INTEGER NOT NULL, PRIMARY KEY (entity, field));
      UPDATE history_store SET v = '0' WHERE k = 'view'`);
    db.close();
    byEarlierServer(path, (x) => x.remove(other, me));
    const view = new DatabaseSync(path);
    view.exec(`DROP TABLE field_prov; CREATE VIEW field_prov AS SELECT p.entity AS entity, p.field AS field,
      l.label AS label, p.change AS op FROM prov p JOIN fact_labels l ON l.id = p.label;
      UPDATE history_store SET v = '1' WHERE k = 'view'`);
    view.close();
    // The way back reads it whole too, and so does the move while it goes on.
    s = at(path, "ops");
    expect(s.history.phase()).toBe("converting");
    expect(saidAll(s).slice(0, log.length)).toEqual(log);
    shut(s);
    s = at(path);
    expect(saidAll(s).slice(0, log.length)).toEqual(log);
    until(s, "both", 50);
    expect(saidAll(s).slice(0, log.length)).toEqual(log);
    expect(s.audit.verify()).toMatchObject({ ok: true });
    s.undo(last + 1, me);
    expect(s.get(id)?.entity.values.f_titulo).toBe("Tres");
    shut(s);
    // A fact of an emptied change altered by hand is found, and what is deleted for good since does not cover it.
    const hand = new DatabaseSync(path);
    hand
      .prepare(
        "UPDATE facts SET value = '\"Falso\"' WHERE record = ? AND field = 'f_titulo' AND change = ?",
      )
      .run(id, n);
    hand.close();
    s = at(path);
    expect(s.audit.verify()).toMatchObject({ ok: false, broken: `ops:${n}` });
    s.purge([other], me);
    expect(s.audit.verify()).toMatchObject({ ok: false, broken: `ops:${n}` });
  });

  it.each<[string, (s: UserStore, id: string) => void]>([
    ["writes", () => {}],
    ["reads, then writes", (s) => void s.schema()],
    [
      "has a write refused, then writes",
      (s, id) => expect(() => s.update(id, { f_nada: w("x") }, me)).toThrow(),
    ],
  ])(
    "DT-13 · an earlier server that writes while this one is open, and this one %s: what it did is converted, and what it deleted for good goes from the facts",
    (_, first) => {
      const { s: old, path } = fresh("ops");
      const id = old.create("t_nota", { f_titulo: w("Uno") }, me).entity.id;
      const gone = old.create("t_nota", { f_titulo: w("Secreto") }, me).entity.id;
      shut(old);
      const s = at(path);
      s.history.begin();
      until(s, "both", 50);
      byEarlierServer(path, (x) => {
        x.update(id, { f_titulo: w("Dos") }, me);
        x.remove(gone, me);
        x.purge([gone], me);
      });
      // Its next write, still open, comes after those.
      first(s, id);
      s.update(id, { f_titulo: w("Tres") }, me);
      expect(s.history.phase()).toBe("converting");
      until(s, "both", 50);
      expect(s.history.status()).toMatchObject({ bad: [], found: 0, converted: s.version() });
      expectRemade(s);
      expect(s.audit.verify()).toMatchObject({ ok: true });
      expect(rows(path, "SELECT * FROM facts WHERE record = ?", gone)).toEqual([]);
      s.undo(s.version(), me);
      expect(s.get(id)?.entity.values.f_titulo).toBe("Dos");
    },
  );

  it("DT-13 · a record made with an empty text moves as any other", () => {
    const { s: old, path } = fresh("ops");
    const id = old.create("t_nota", { f_titulo: w("Uno"), [BODY]: w(null, MAIL) }, me).entity.id;
    old.update(id, { [BODY]: w("Ya con texto") }, me);
    const log = saidAll(old);
    shut(old);
    const s = at(path);
    s.history.begin();
    until(s, "both", 50);
    s.history.beginEmptying();
    until(s, "compact", 50);
    expect(saidAll(s)).toEqual(log);
  });

  it.each([
    ["says something no fact keeps (nota)", `json_set(after, '$.nota', 'algo privado')`],
    ["cannot be read", `'{"values": algo privado'`],
  ])(
    "DT-13 · a change that %s stops the move, said by its number, and stays whole",
    (why, after) => {
      const { s: old, path } = fresh("ops");
      const id = old.create("t_nota", { f_titulo: w("Uno") }, me).entity.id;
      old.update(id, { f_titulo: w("Dos") }, me);
      const n = old.version();
      old.update(id, { f_titulo: w("Tres") }, me);
      shut(old);
      const db = new DatabaseSync(path);
      db.exec(`UPDATE ops SET after = ${after} WHERE seq = ${n}`);
      db.close();
      const s = at(path);
      s.history.begin();
      for (let i = 0; i < 50 && !s.history.status().stopped; i++) s.history.step(0);
      expect(s.history.status()).toMatchObject({ stopped: true, bad: [`change ${n} ${why}`] });
      expect(s.history.phase()).not.toBe("both");
      expect(
        rows<{ after: string }>(path, `SELECT after FROM ops WHERE seq = ${n}`)[0]?.after,
      ).toMatch(/algo privado/);
      // The rest goes on as ever meanwhile.
      s.update(id, { f_titulo: w("Cuatro") }, me);
      expect(s.get(id)?.entity.values.f_titulo).toBe("Cuatro");
    },
  );

  it("DT-13 · a record that cannot be read stops the move, said by its last change's number, and put right it goes on", () => {
    const { s: old, path } = fresh("ops");
    const id = old.create("t_nota", { f_titulo: w("Uno") }, me).entity.id;
    const n = old.version();
    shut(old);
    const vals = (v: string) => {
      const db = new DatabaseSync(path);
      db.prepare("UPDATE entities SET vals = ? WHERE id = ?").run(v, id);
      db.close();
    };
    const [was] = rows<{ vals: string }>(path, "SELECT vals FROM entities WHERE id = ?", id);
    const s = at(path);
    vals("algo privado");
    s.history.begin();
    for (let i = 0; i < 20 && !s.history.status().stopped; i++) s.history.step(20);
    expect(s.history.status()).toMatchObject({
      phase: "checking",
      bad: [`change ${n} left a record that cannot be read`],
    });
    vals(was?.vals as string);
    s.history.begin();
    until(s, "both", 20);
    expect(s.history.status()).toMatchObject({ bad: [], found: 0 });
  });

  it("DT-13 · a damaged fact stops the emptying and is said by its change's number, never by what it holds", () => {
    const { s: old, path } = fresh("ops");
    old.create("t_nota", { f_titulo: w("Uno") }, me);
    const n = old.version();
    shut(old);
    const s = at(path);
    s.history.begin();
    until(s, "both", 50);
    const db = new DatabaseSync(path);
    db.exec(`UPDATE facts SET value = 'algo privado' WHERE change = ${n}`);
    db.close();
    s.history.beginEmptying();
    expect(s.history.step(50)).toMatchObject({
      stopped: true,
      bad: [`change ${n} cannot be read`],
    });
  });

  it("DT-13 · a change altered by hand before the emptying is still found after it", () => {
    const { s: old, path } = fresh("ops");
    const id = old.create("t_nota", { f_titulo: w("Uno") }, me).entity.id;
    old.update(id, { f_titulo: w("Dos") }, me);
    const n = old.version();
    old.update(id, { f_titulo: w("Tres") }, me);
    shut(old);
    const db = new DatabaseSync(path);
    db.exec(`UPDATE ops SET after = replace(after, 'Dos', 'Falso') WHERE seq = ${n}`);
    db.close();
    const s = at(path);
    s.history.begin();
    until(s, "both", 50);
    expect(s.audit.verify()).toMatchObject({ ok: false, broken: `ops:${n}` });
    s.history.beginEmptying();
    until(s, "compact", 50);
    expect(s.audit.verify()).toMatchObject({ ok: false, broken: `ops:${n}` });
  });

  it("DT-13 · a full disk leaves the move, and any write, where it was, and both go on when there is room", () => {
    const { s: old, path } = fresh("ops");
    life(old, 51, 60);
    const log = saidAll(old);
    shut(old);
    const exec = vi.spyOn(DatabaseSync.prototype, "exec");
    const s = at(path);
    const db = exec.mock.contexts[0] as DatabaseSync;
    exec.mockRestore();
    const room = (pages: number) => {
      const { page_count: n } = db.prepare("PRAGMA page_count").get() as { page_count: number };
      db.exec(`PRAGMA max_page_count = ${n + pages}`);
    };
    s.history.begin();
    let full = 0;
    let pages = 0;
    for (let i = 0; i < 5000 && s.history.phase() !== "compact"; i++) {
      if (s.history.phase() === "both") s.history.beginEmptying();
      // Full at each step that needs a page more, with a little more room at each try.
      room(pages);
      try {
        s.history.step(0);
        pages = 0;
      } catch (e) {
        full++;
        pages++;
        expect((e as Error).message).toBe("database or disk is full");
      }
    }
    expect(full).toBeGreaterThan(2);
    room(0);
    const wide = type("t_larga", "Larga");
    for (let i = 0; i < 300; i++)
      wide.fields.push({ id: `f_${i}`, key: `c${i}`, name: `C ${i}`, type: "text", label: OWNER });
    expect(() => s.applySchema({ op: "create_type", type: wide }, me)).toThrow(/disk is full/);
    expect(s.schema().types.t_larga).toBeUndefined();
    room(1000);
    expect(s.history.status()).toMatchObject({ phase: "compact", bad: [], found: 0 });
    expect(saidAll(s)).toEqual(log);
    expect(s.audit.verify()).toMatchObject({ ok: true });
  });

  it("DT-13 · a change that did not agree is compared again although an earlier server wrote since", () => {
    const { s: old, path } = fresh("ops");
    const id = old.create("t_nota", { f_titulo: w("Uno") }, me).entity.id;
    old.update(id, { f_titulo: w("Dos") }, me);
    const n = old.version();
    old.update(id, { f_titulo: w("Tres") }, me);
    shut(old);
    let s = at(path);
    s.history.begin();
    const wrong = (sql: string) => {
      const db = new DatabaseSync(path);
      db.exec(sql);
      db.close();
    };
    wrong(`CREATE TRIGGER wrong AFTER INSERT ON facts WHEN new.change = ${n} BEGIN
      UPDATE facts SET value = '"Mal"' WHERE record = new.record AND field = new.field AND change = ${n}; END`);
    const go = () => {
      for (let i = 0; i < 50 && s.history.phase() !== "both" && !s.history.status().stopped; i++)
        s.history.step(20);
      return s.history.status();
    };
    const bad = [`change ${n} says another f_titulo`];
    expect(go()).toMatchObject({ phase: "checking", stopped: true, bad });
    wrong("DROP TRIGGER wrong");
    shut(s);
    byEarlierServer(path, (x) => x.update(id, { f_estado: w("viejo") }, me));
    s = at(path);
    expect(s.history.phase()).toBe("converting");
    s.history.begin();
    expect(go()).toMatchObject({ phase: "checking", stopped: true, bad });
    expect(saidAll(s)).toHaveLength(s.version());
    wrong(`UPDATE facts SET value = '"Dos"' WHERE field = 'f_titulo' AND change = ${n}`);
    s.history.begin();
    expect(go()).toMatchObject({ phase: "both", stopped: false, bad: [] });
  });

  it("DT-13 · a record its history does not tell whole gets what it is as found, counted, and its changes still say what they said", () => {
    const { s: old, path } = fresh("ops");
    const id = old.create("t_nota", { f_titulo: w("Uno"), f_estado: w("a") }, me).entity.id;
    old.update(id, { f_titulo: w("Dos") }, me);
    const lone = old.create(
      "t_nota",
      { f_titulo: w("Sin alta"), [BODY]: w("texto ".repeat(90)) },
      me,
    ).entity.id;
    old.update(lone, { f_titulo: w("Con cambio") }, me);
    shut(old);
    // A value nothing in the log says, and a record from before the log.
    const db = new DatabaseSync(path);
    db.prepare(
      `UPDATE entities SET vals = json_set(vals, '$.f_notas', 'de una importación', '$.f_estado', 'z') WHERE id = ?`,
    ).run(id);
    db.exec("DELETE FROM ops WHERE seq = 5");
    db.close();
    const s = at(path);
    const log = saidAll(s);
    s.history.begin();
    until(s, "both");
    expect(s.history.status()).toMatchObject({ found: 2, bad: [] });
    expectRemade(s);
    expect(saidAll(s)).toEqual(log);
    // What was found is not a change of anybody's: it is not in the history, and undoing gives what was before it.
    s.undo(s.lastChange(lone)?.seq as number, me);
    expect(s.get(lone)?.entity.values.f_titulo).toBe("Sin alta");
  });

  it("DT-13 · a change whose facts do not say what it said stops the move with both forms whole, and nothing is emptied", () => {
    const { s: old, path } = fresh("ops");
    life(old, 31, 60);
    const log = saidAll(old);
    shut(old);
    const s = at(path);
    s.history.begin();
    until(s, "both", 50);
    const db = new DatabaseSync(path);
    const [bad] = db
      .prepare(
        "SELECT change, value FROM facts WHERE field = 'f_titulo' AND kind = 1 AND value IS NOT NULL ORDER BY change LIMIT 1",
      )
      .all() as [{ change: number; value: string }];
    db.prepare(`UPDATE facts SET value = '"Otra"' WHERE field = 'f_titulo' AND change = ?`).run(
      bad.change,
    );
    db.close();
    s.history.beginEmptying();
    let p = s.history.status();
    for (let i = 0; i < 500 && !p.stopped; i++) p = s.history.step(0);
    expect(p).toMatchObject({ phase: "emptying", stopped: true, emptied: bad.change - 1 });
    expect(p.bad).toEqual([`change ${bad.change} says another f_titulo`]);
    expect(s.history.step(50)).toEqual(p);
    // That change is still whole in the form of before.
    const [kept] = rows<{ after: string }>(path, `SELECT after FROM ops WHERE seq = ${bad.change}`);
    expect(kept?.after).toContain(
      JSON.stringify(
        (
          log.find((o) => o.seq === bad.change) as never as {
            fields: Record<string, [[unknown], [unknown]]>;
          }
        ).fields.f_titulo?.[1][0],
      ),
    );
    // And read from there, by the log and by Undo.
    expect(saidAll(s)).toEqual(log);
    // Asked to go on, it looks at it again: still wrong, it stops there; put right, it ends.
    s.history.begin();
    expect(s.history.step(50)).toMatchObject({ stopped: true, emptied: bad.change - 1 });
    const right = new DatabaseSync(path);
    right
      .prepare("UPDATE facts SET value = ? WHERE field = 'f_titulo' AND change = ?")
      .run(bad.value, bad.change);
    right.close();
    s.history.begin();
    until(s, "compact", 50);
    expect(s.history.status().bad).toEqual([]);
    expect(saidAll(s)).toEqual(log);
  });

  it("DT-12 · Undo gives the same from the facts as from the form of before, for a change and for a run, older than the move too", () => {
    const { s: old, path } = fresh("ops");
    life(old, 41, 80);
    const run: OpMeta = { actor: "agent", run: "r-vieja" };
    const id = old.create("t_nota", { f_titulo: w("Plan"), [BODY]: w("Línea.\n".repeat(80)) }, me)
      .entity.id;
    old.update(
      id,
      { [BODY]: w(`${"Línea.\n".repeat(80)}Añadida.`, MAIL), f_notas: w("hecho", MAIL) },
      run,
    );
    const made = old.create("t_idea", { f_titulo: w("De la ejecución") }, run).entity.id;
    old.retype(id, "t_idea", run);
    shut(old);
    const twin = file();
    const o = at(path, "ops");
    o.copyTo(twin);
    const moved = at(twin);
    moved.history.begin();
    until(moved, "both", 50);
    moved.history.beginEmptying();
    until(moved, "compact", 50);
    const both = <T>(f: (s: UserStore) => T): [T | string, T | string] =>
      [o, moved].map((s) => {
        try {
          return f(s);
        } catch (e) {
          return (e as { code: string }).code;
        }
      }) as [T | string, T | string];
    // His record first: the run's own changes undone put it back in its collection, with its text and its sources.
    const [a, b] = both((s) => s.undoRun("r-vieja", me));
    expect(b).toEqual(a);
    expect(moved.get(id, { body: true })).toMatchObject({
      entity: { type: "t_nota", body: "Línea.\n".repeat(80), values: { f_titulo: "Plan" } },
      labels: { [BODY]: OWNER },
    });
    expect(moved.get(made)?.entity.deleted).toBeTruthy();
    // Then every change and every run there is, newest first: what one refuses, the other does too.
    for (const run of o.runsTouched()) {
      const [x, y] = both((s) => s.undoRun(run, me));
      expect(y).toEqual(x);
    }
    for (let seq = o.version(); seq > 2; seq -= 3) {
      const [x, y] = both((s) => s.undo(seq, me));
      expect(y).toEqual(x);
    }
    const strip = (s: UserStore) =>
      ["t_nota", "t_idea"].map((t) =>
        s
          .entities(t, { deep: true, body: true })
          .map(({ updated: _u, created: _c, ...e }) => ({ ...e, labels: s.get(e.id)?.labels })),
      );
    expect(strip(moved)).toEqual(strip(o));
    expect(moved.audit.verify()).toMatchObject({ ok: true });
    expect(o.audit.verify()).toMatchObject({ ok: true });
  });
});

describe("reading a history", () => {
  it("DT-14 · nothing asked of a history reads a table whole: a row's, its text's, a run's, the last ones by hand, an undo", () => {
    const { s, path } = fresh();
    life(s, 51, 80);
    const id = s.create("t_nota", { f_titulo: w("Uno"), [BODY]: w("Línea.\n".repeat(60)) }, me)
      .entity.id;
    s.update(id, { [BODY]: w("Línea.\n".repeat(61)), f_estado: w(null) }, me);
    shut(s);
    // What the store really asks: every statement prepared, and those of them that ran.
    const ran = new Set<string>();
    const prepare = DatabaseSync.prototype.prepare;
    DatabaseSync.prototype.prepare = function (this: DatabaseSync, sql: string) {
      const st = prepare.call(this, sql);
      for (const k of ["get", "all", "run", "iterate"] as const) {
        const f = st[k].bind(st) as (...a: never[]) => unknown;
        Object.assign(st, {
          [k]: (...a: never[]) => {
            ran.add(sql);
            return f(...a);
          },
        });
      }
      return st;
    } as typeof prepare;
    try {
      const again = at(path);
      ran.clear();
      again.log({ target: id });
      again.log({ run: "r51-3" });
      again.bodyVersions(id);
      again.handOps({ limit: 50 });
      again.get(id, { body: true });
      again.update(id, { f_titulo: w("Dos") }, me);
      again.undo(again.version(), me);
    } finally {
      DatabaseSync.prototype.prepare = prepare;
    }
    const db = new DatabaseSync(path, { readOnly: true });
    const asked = [...ran].filter((sql) =>
      /\b(facts|facts_base|changes|prov|field_prov)\b/.test(sql),
    );
    expect(asked.length).toBeGreaterThan(8);
    for (const sql of asked)
      for (const r of db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all())
        expect(`${r.detail}`, sql).not.toMatch(/^SCAN (?!json_each)/);
    db.close();
  });
});
