import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { label, type TypeDef, type Value } from "@boni/entities";
import { afterEach, describe, expect, it } from "vitest";
import { BODY, type OpMeta, openUserStore, type UserStore } from "./store.ts";

/** «Los cambios desde N» (docs/datos.md DT-18), with invented data only. */
const OWNER = label("user", "personal", [{ kind: "turn", id: "t1" }]);
const me: OpMeta = { actor: "user", device: "portatil" };
const w = (value: Value) => ({ value, label: OWNER });
const type = (id: string, name: string): TypeDef => ({
  id,
  key: id.slice(2),
  name,
  fields: [
    { id: "f_titulo", key: "titulo", name: "Título", type: "text", label: OWNER },
    { id: "f_estado", key: "estado", name: "Estado", type: "text", label: OWNER },
  ],
  titleField: "f_titulo",
  sensitivity: "personal",
  schemaVersion: 1,
  label: OWNER,
});
const open: UserStore[] = [];
const folders: string[] = [];
afterEach(() => {
  for (const s of open.splice(0)) s.close();
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true });
});

describe.each(["facts", "ops"] as const)("changes, history kept as %s", (history) => {
  let clock = 0;
  const fresh = () => {
    clock = 1_000;
    const s = openUserStore(":memory:", { now: () => (clock += 10), history });
    open.push(s);
    for (const [id, name] of [
      ["t_nota", "Notas"],
      ["t_idea", "Ideas"],
    ] as const)
      s.applySchema({ op: "create_type", type: type(id, name) }, { actor: "system" });
    return s;
  };

  it("gives each change once, in the server's order, with its fields and never a value", () => {
    const s = fresh();
    const from = s.version();
    const a = s.create("t_nota", { f_titulo: w("Una") }, me).entity.id;
    s.update(a, { f_estado: w("hecho"), [BODY]: w("texto") }, { actor: "agent", run: "r_1" });
    const undo = s.undo(s.version(), me);
    s.remove(a, me);
    s.restore(a, me);
    const { changes, upto, version } = s.changes({ after: from, limit: 50 });
    expect(changes.map((c) => [c.kind, c.fields, c.body, c.actor, c.run])).toEqual([
      ["create", ["f_titulo"], false, "user", null],
      ["update", ["f_estado"], true, "agent", "r_1"],
      ["update", ["f_estado"], true, "user", null],
      ["delete", [], false, "user", null],
      ["restore", [], false, "user", null],
    ]);
    expect(changes.map((c) => c.undoes !== null)).toEqual([false, false, true, false, false]);
    expect(changes[2]?.seq).toBe(undo);
    expect([upto, version]).toEqual([s.version(), s.version()]);
    expect(JSON.stringify(changes)).not.toMatch(/Una|hecho|texto/);
  });

  it("goes a page at a time without losing or repeating one, and past what was not asked for", () => {
    const s = fresh();
    const from = s.version();
    const made = [1, 2, 3, 4, 5].map((n) => {
      s.create("t_idea", { f_titulo: w(`idea ${n}`) }, me);
      return s.create("t_nota", { f_titulo: w(`nota ${n}`) }, me).entity.id;
    });
    s.create("t_idea", { f_titulo: w("la última") }, me);
    const got: string[] = [];
    let after = from;
    for (let page = 0; after < s.version() && page < 9; page++) {
      const r = s.changes({ after, limit: 2, types: ["t_nota"] });
      got.push(...r.changes.map((c) => c.target));
      after = r.upto;
    }
    expect(got).toEqual(made);
    expect(after).toBe(s.version());
    expect(s.changes({ after, limit: 2 }).changes).toEqual([]);
  });

  it("says that a record was moved, gives its collection now, and nothing of one deleted for good", () => {
    const s = fresh();
    const from = s.version();
    const a = s.create("t_nota", { f_titulo: w("Se muda") }, me).entity.id;
    const b = s.create("t_nota", { f_titulo: w("Se va") }, me).entity.id;
    s.retype(a, "t_idea", me);
    s.remove(b, me);
    s.purge([b], me);
    const { changes } = s.changes({ after: from, limit: 50 });
    expect(changes.map((c) => [c.target, c.kind, c.type, c.moved])).toEqual([
      [a, "create", "t_idea", false],
      [a, "update", "t_idea", true],
    ]);
  });

  it("finds the change an instant comes after", () => {
    const s = fresh();
    s.create("t_nota", { f_titulo: w("Antes") }, me);
    const before = s.version();
    const at = clock + 1;
    clock += 100;
    s.create("t_nota", { f_titulo: w("Después") }, me);
    expect(s.versionAt(at)).toBe(before);
    expect(s.versionAt(0)).toBe(0);
  });
});

it("the same changes are read at every moment of the history's move to its new form (docs/datos.md §6.2)", () => {
  let clock = 1_000;
  const dir = mkdtempSync(join(tmpdir(), "boni-changes-"));
  folders.push(dir);
  const at = (o: { history?: "ops" } = {}) =>
    openUserStore(join(dir, "s.db"), { now: () => (clock += 10), ...o });
  let s = at({ history: "ops" });
  s.applySchema({ op: "create_type", type: type("t_nota", "Notas") }, { actor: "system" });
  const ids = Array.from(
    { length: 40 },
    (_, i) => s.create("t_nota", { f_titulo: w(`nota ${i}`) }, me).entity.id,
  );
  for (const id of ids) s.update(id, { f_estado: w("hecho") }, { actor: "agent", run: "r_1" });
  s.close();
  s = at();
  open.push(s);
  s.history.begin();
  const all = () => s.changes({ after: 0, limit: 500 }).changes;
  const before = all();
  expect(before).toHaveLength(80);
  const phases = new Set<string>();
  for (let i = 0; i < 1_000 && s.history.phase() !== "facts"; i++) {
    if (s.history.phase() === "both") s.history.beginEmptying();
    phases.add(s.history.step(0).phase);
    expect(all()).toEqual(before);
  }
  expect([...phases]).toEqual(["converting", "checking", "both", "emptying", "compact"]);
});
