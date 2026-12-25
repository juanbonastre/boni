// What a device's copy follows (docs/datos.md DT-43): every record that changed, once and as it is now, a collection in parts, and the marks that say whether a number is of this history and whether a collection has to be read again.
import { label, type TypeDef, type Value } from "@boni/entities";
import { afterEach, describe, expect, it } from "vitest";
import { BODY, type OpMeta, openUserStore, type UserStore } from "./store.ts";

const OWNER = label("user", "personal", [{ kind: "turn", id: "t1" }]);
const me: OpMeta = { actor: "user", device: "portatil" };
const w = (value: Value) => ({ value, label: OWNER });
const type = (id: string, name: string, parent?: string): TypeDef => ({
  id,
  key: id.slice(2),
  name,
  ...(parent ? { parent } : {}),
  fields: [
    { id: "f_titulo", key: "titulo", name: "Título", type: "text", label: OWNER },
    { id: "f_n", key: "n", name: "Número", type: "text", label: OWNER },
    {
      id: "f_estado",
      key: "estado",
      name: "Estado",
      type: "select",
      options: [
        { id: "o_a", name: "Abierto", label: OWNER },
        { id: "o_b", name: "Cerrado", label: OWNER },
      ],
      label: OWNER,
    },
  ],
  titleField: "f_titulo",
  sensitivity: "personal",
  schemaVersion: 1,
  label: OWNER,
});
const ALL = { records: 500, chars: 1_000_000 };
const open: UserStore[] = [];
afterEach(() => {
  for (const s of open.splice(0)) s.close();
});

describe.each(["facts", "ops"] as const)("the copy, history kept as %s", (history) => {
  const fresh = () => {
    let clock = 1_000;
    const s = openUserStore(":memory:", { now: () => (clock += 10), history });
    open.push(s);
    for (const [id, name] of [
      ["t_nota", "Notas"],
      ["t_idea", "Ideas"],
    ] as const)
      s.applySchema({ op: "create_type", type: type(id, name) }, { actor: "system" });
    return s;
  };
  const add = (s: UserStore, t: string, title: string, body?: string) =>
    s.create(t, { f_titulo: w(title), ...(body ? { [BODY]: w(body) } : {}) }, me).entity.id;

  it("DT-34 · DT-43 · gives each record that changed once, as it is now, with its text", () => {
    const s = fresh();
    const a = add(s, "t_nota", "Una");
    const b = add(s, "t_nota", "Dos", "texto");
    const from = s.version();
    s.update(a, { f_n: w("1") }, me);
    s.update(b, { [BODY]: w("otro texto") }, me);
    s.update(a, { f_n: w("2") }, me);
    const got = s.touched(from, ALL);
    expect(got.touched).toMatchObject([
      { id: b, record: { type: "t_nota", body: "otro texto", values: { f_titulo: "Dos" } } },
      { id: a, record: { values: { f_n: "2" }, version: 3 } },
    ]);
    expect(got.upto).toBe(s.version());
    expect(s.touched(got.upto, ALL).touched).toEqual([]);
  });

  it("DT-43 · says what went to the trash, for good or to another collection", () => {
    const s = fresh();
    const [a, b, c] = ["Una", "Dos", "Tres"].map((t) => add(s, "t_nota", t)) as [
      string,
      string,
      string,
    ];
    const from = s.version();
    s.remove(a, me);
    s.remove(b, me);
    s.purge([b], me);
    s.retype(c, "t_idea", me);
    const got = Object.fromEntries(s.touched(from, ALL).touched.map((t) => [t.id, t]));
    expect(got[a]).toMatchObject({ trashed: true, record: { values: { f_titulo: "Una" } } });
    expect(got[b]).toEqual({ id: b, purged: true });
    expect(got[c]).toMatchObject({ record: { type: "t_idea" } });
  });

  it("DT-43 · cut at any answer, what comes next brings the rest and nothing twice", () => {
    const s = fresh();
    const from = s.version();
    const ids = Array.from({ length: 7 }, (_, i) => add(s, "t_nota", `Nota ${i}`, "x".repeat(50)));
    for (const limit of [
      { records: 2, chars: 1_000_000 },
      { records: 500, chars: 150 },
      // A record larger than an answer goes alone.
      { records: 500, chars: 10 },
    ]) {
      const got: string[] = [];
      let at = from;
      for (let turns = 0; at < s.version(); turns++) {
        expect(turns).toBeLessThan(10);
        const part = s.touched(at, limit);
        got.push(...part.touched.map((t) => t.id));
        at = part.upto;
      }
      expect(got).toEqual(ids);
      const whole: string[] = [];
      let after: string | null = null;
      do {
        const part = s.wholeOf("t_nota", after, limit);
        whole.push(...part.records.map((r) => r.id));
        after = part.next;
      } while (after !== null);
      expect(whole).toEqual([...ids].sort());
    }
  });

  it("DT-43 · a collection whole is its own records alone, and its size says how much", () => {
    const s = fresh();
    s.applySchema({ op: "create_type", type: type("t_hija", "Hijas", "t_nota") }, me);
    const a = add(s, "t_nota", "Una", "ñandú");
    s.remove(add(s, "t_nota", "Fuera"), me);
    add(s, "t_hija", "Hija");
    expect(s.wholeOf("t_nota", null, ALL)).toMatchObject({ records: [{ id: a }], next: null });
    const values = JSON.stringify({ f_titulo: "Una" }).length;
    expect(s.sizeOf("t_nota")).toEqual({ records: 1, bytes: values + 7 });
    expect(s.sizeOf("t_idea")).toEqual({ records: 0, bytes: 0 });
  });

  it("DT-43 · the print of a change is of its own history", () => {
    const s = fresh();
    const other = fresh();
    add(s, "t_nota", "Una");
    add(other, "t_nota", "Otra");
    expect(s.version()).toBe(other.version());
    expect(s.changeMark(s.version())).toMatch(/^[0-9a-f]{16,}$/);
    expect(s.changeMark(s.version())).not.toBe(other.changeMark(other.version()));
    expect(s.changeMark(s.version() + 1)).toBeNull();
  });

  it("DT-44 · a change of the columns counts as one of its records only when it changed what they hold", () => {
    const s = fresh();
    const kept = s.create("t_nota", { f_titulo: w("Una"), f_n: w("12"), f_estado: w("o_a") }, me);
    const above = [{ id: "t_nota", above: [] }];
    const recast = () => s.recast(above).t_nota as number;
    expect(recast()).toBe(0);
    const t = s.schema().types.t_nota as TypeDef;
    const options = t.fields.find((f) => f.id === "f_estado")?.options ?? [];
    s.applySchema(
      {
        op: "set_options",
        type: "t_nota",
        field: "f_estado",
        options: [...options, { id: "o_c", name: "Otro", label: OWNER }],
      },
      me,
    );
    expect(recast()).toBe(0);
    s.applySchema({ op: "set_options", type: "t_nota", field: "f_estado", options: [] }, me);
    expect(recast()).toBe(s.version());
    s.applySchema({ op: "change_field_type", type: "t_nota", field: "f_n", to: "number" }, me);
    const converted = s.version();
    expect(recast()).toBe(converted);
    expect(s.get(kept.entity.id)?.entity.values.f_n).toBe(12);
    s.undo(converted, me);
    expect(recast()).toBe(s.version());
    // A daughter's records changed with her mother's columns.
    s.applySchema({ op: "create_type", type: type("t_hija", "Hijas", "t_nota") }, me);
    expect(s.recast([{ id: "t_hija", above: ["t_nota"] }]).t_hija).toBe(recast());
  });
});
