/** Several who write the same record (merge.ts): what goes in, what stays, and what is given back to be offered. */
import { label, type TypeDef } from "@boni/entities";
import { afterEach, describe, expect, it } from "vitest";
import { type Clash, mergeText } from "./merge.ts";
import { BODY, type OpMeta, openUserStore, StoreError, type UserStore } from "./store.ts";

const OWNER = label("user", "public", [{ kind: "turn", id: "t1" }]);
const MODEL = label("model", "personal", [{ kind: "model", id: "m1" }]);
const ana: OpMeta = { actor: "user", device: "portatil" };
const beto: OpMeta = { actor: "user", device: "movil" };
const agent: OpMeta = { actor: "agent", run: "r1", by: "mcp:portatil" };
/** An automation writes as its person, in a run. */
const automation: OpMeta = { actor: "user", device: "portatil", run: "a1" };

const tarea = (): TypeDef => ({
  id: "t_tarea",
  key: "tarea",
  name: "Tarea",
  fields: [
    { id: "f_titulo", key: "titulo", name: "Título", type: "text", label: OWNER },
    { id: "f_dia", key: "dia", name: "Día", type: "date", label: OWNER },
    { id: "f_horas", key: "horas", name: "Horas", type: "number", label: OWNER },
    { id: "f_notas", key: "notas", name: "Notas", type: "longtext", label: OWNER },
    {
      id: "f_estado",
      key: "estado",
      name: "Estado",
      type: "select",
      label: OWNER,
      options: ["o1", "o2"].map((id) => ({ id, name: id, label: OWNER })),
    },
  ],
  titleField: "f_titulo",
  sensitivity: "personal",
  schemaVersion: 1,
  label: OWNER,
});
const open: UserStore[] = [];
afterEach(() => {
  for (const s of open.splice(0)) s.close();
});
function start(o: { history?: "ops" } = {}) {
  let at = 1_000;
  const s = openUserStore(":memory:", { now: () => ++at, ...o });
  open.push(s);
  s.applySchema({ op: "create_type", type: tarea() }, ana);
  return s;
}
const w = (values: Record<string, unknown>, l = OWNER) =>
  Object.fromEntries(Object.entries(values).map(([k, value]) => [k, { value, label: l }]));
const conflict = (f: () => unknown) => {
  try {
    f();
  } catch (e) {
    return e instanceof StoreError ? e.code : String(e);
  }
  return "none";
};
const LONG = Array.from({ length: 20 }, (_, i) => `Línea ${i} de una nota inventada.`).join("\n");

describe.each([{}, { history: "ops" as const }])("with the history as %o", (mode) => {
  const task = (s: UserStore, more: Record<string, unknown> = {}) =>
    s.create("t_tarea", w({ f_titulo: "Pintar", f_dia: "2027-01-10", ...more }), ana).entity;

  it("DT-15: a write says the version it read, and other fields changed since stay", () => {
    const s = start(mode);
    const e = task(s);
    s.update(e.id, w({ f_titulo: "Pintar la valla" }), ana);
    const r = s.merge(e.id, w({ f_dia: "2027-02-01" }, MODEL), automation, { version: 1 });
    expect(r).toMatchObject({ clashes: [], joined: [] });
    expect(r.stored.entity).toMatchObject({
      values: { f_titulo: "Pintar la valla", f_dia: "2027-02-01" },
      version: 3,
    });
    // By the last operation it saw, the same.
    const seq = s.version();
    s.update(e.id, w({ f_horas: 3 }), beto);
    s.merge(e.id, w({ f_dia: "2027-02-02" }), agent, { seq });
    expect(s.get(e.id)?.entity.values).toMatchObject({ f_horas: 3, f_dia: "2027-02-02" });
    // A version that is not there yet was never read.
    expect(conflict(() => s.merge(e.id, w({ f_horas: 1 }), agent, { version: 9 }))).toBe(
      "conflict",
    );
  });

  it("DT-15: the order is the store's, whatever the clock says", () => {
    let at = 9_000;
    const s = openUserStore(":memory:", { now: () => (at -= 100), ...mode });
    open.push(s);
    s.applySchema({ op: "create_type", type: tarea() }, ana);
    const e = task(s);
    s.update(e.id, w({ f_titulo: "Uno" }), ana);
    s.update(e.id, w({ f_titulo: "Dos" }), beto);
    expect(s.writersSince(e.id, "f_titulo", () => false)[0]).toMatchObject({
      device: "movil",
      person: true,
    });
    const r = s.merge(e.id, w({ f_titulo: "Tres" }), automation, { version: 1 });
    expect(r.clashes).toMatchObject([{ kept: "Dos", left: "Tres" }]);
  });

  it("DT-16: a person's value stays over an automation's that came later, which is given back", () => {
    const s = start(mode);
    const e = task(s);
    s.update(e.id, w({ f_dia: "2027-03-01" }), ana);
    const r = s.merge(e.id, w({ f_dia: "2027-04-01", f_horas: 2 }, MODEL), automation, {
      version: 1,
    });
    expect(r.stored.entity.values).toMatchObject({ f_dia: "2027-03-01", f_horas: 2 });
    expect(r.clashes).toMatchObject([
      {
        field: "f_dia",
        was: "2027-01-10",
        kept: "2027-03-01",
        left: "2027-04-01",
        label: { integrity: "model" },
        mine: true,
        other: { by: "user:portatil", person: true },
      } satisfies Partial<Omit<Clash, "label" | "other">> & Record<string, unknown>,
    ]);
    // Nothing left to write writes nothing.
    const at = s.version();
    s.merge(e.id, w({ f_dia: "2027-05-01" }), automation, { version: 1 });
    expect(s.version()).toBe(at);
  });

  it("DT-16: a person who writes over an assistant's value without having seen it wins, and the other is given back", () => {
    const s = start(mode);
    const e = task(s);
    s.update(e.id, w({ f_dia: "2027-04-01" }, MODEL), agent);
    const r = s.merge(e.id, w({ f_dia: "2027-03-01" }), ana, { version: 1 });
    expect(r.stored.entity.values.f_dia).toBe("2027-03-01");
    expect(r.clashes).toMatchObject([
      { kept: "2027-03-01", left: "2027-04-01", mine: false, other: { by: "mcp:portatil" } },
    ]);
    expect(r.clashes[0]?.label.integrity).toBe("model");
  });

  it("DT-16: between two persons the last one is right, with the other's in the history", () => {
    const s = start(mode);
    const e = task(s);
    s.update(e.id, w({ f_dia: "2027-04-01" }), beto);
    const r = s.merge(e.id, w({ f_dia: "2027-03-01" }), ana, { version: 1 });
    expect(r).toMatchObject({
      clashes: [],
      stored: { entity: { values: { f_dia: "2027-03-01" } } },
    });
    expect(s.log({ target: e.id }).map((o) => o.by)).toEqual([
      "user:portatil",
      "user:movil",
      "user:portatil",
    ]);
  });

  it("DT-16: two that are no person's on the same field are refused whole, and so is anything with `strict`", () => {
    const s = start(mode);
    const e = task(s);
    s.update(e.id, w({ f_dia: "2027-04-01" }), agent);
    const late = w({ f_dia: "2027-03-01", f_horas: 1 });
    expect(conflict(() => s.merge(e.id, late, automation, { version: 1 }))).toBe("conflict");
    expect(conflict(() => s.merge(e.id, late, ana, { version: 1 }, { strict: true }))).toBe(
      "conflict",
    );
    expect(s.get(e.id)?.entity.values.f_horas).toBeUndefined();
    // Its own run may write what it wrote.
    s.merge(e.id, late, agent, { version: 1 });
    expect(s.get(e.id)?.entity.values.f_dia).toBe("2027-03-01");
  });

  it("DT-15: a field said as it was read, changed by others since, is told: it holds theirs", () => {
    const s = start(mode);
    const e = task(s);
    s.update(e.id, w({ f_dia: "2027-04-01" }), ana);
    const r = s.merge(e.id, w({ f_dia: "2027-01-10", f_horas: 2 }), automation, { version: 1 });
    expect(r).toMatchObject({ clashes: [], asRead: ["f_dia"], unseen: ["f_dia"] });
    expect(r.stored.entity.values).toMatchObject({ f_dia: "2027-04-01", f_horas: 2 });
  });

  it("DT-16: what both wrote the same, or one only repeats, is no clash", () => {
    const s = start(mode);
    const e = task(s);
    s.update(e.id, w({ f_dia: "2027-04-01", f_titulo: "Otro" }), ana);
    const r = s.merge(e.id, w({ f_dia: "2027-04-01", f_titulo: "Pintar" }), automation, {
      version: 1,
    });
    expect(r.clashes).toEqual([]);
    expect(r.stored.entity.values).toMatchObject({ f_dia: "2027-04-01", f_titulo: "Otro" });
    // A value that came back to what was read was not changed.
    s.update(e.id, w({ f_dia: "2027-01-10" }), ana);
    s.merge(e.id, w({ f_dia: "2027-06-01" }), automation, { version: 1 });
    expect(s.get(e.id)?.entity.values.f_dia).toBe("2027-06-01");
  });

  it("DT-16: in a text, two changes apart both go in; two at the same place are a clash", () => {
    const s = start(mode);
    const e = s.create("t_tarea", { ...w({ f_titulo: "Nota" }), ...w({ [BODY]: LONG }) }, ana);
    const id = e.entity.id;
    s.update(id, w({ [BODY]: LONG.replace("Línea 2 ", "Línea dos ") }), ana);
    const r = s.merge(id, w({ [BODY]: LONG.replace("Línea 15 ", "Línea quince ") }, MODEL), agent, {
      version: 1,
    });
    expect(r.joined).toEqual([BODY]);
    const both = LONG.replace("Línea 2 ", "Línea dos ").replace("Línea 15 ", "Línea quince ");
    expect(r.stored.entity.body).toBe(both);
    // What came out of both is worth what the less trusted of them is.
    expect(r.stored.labels[BODY]?.integrity).toBe("model");
    const c = s.merge(id, w({ [BODY]: LONG.replace("Línea 2 ", "Línea II ") }), agent, {
      version: 1,
    });
    expect(c.stored.entity.body).toBe(both);
    expect(c.clashes).toMatchObject([{ field: BODY, mine: true }]);
  });

  it("DT-15: a record in the trash, moved or with that column changed since is refused, never guessed", () => {
    const s = start(mode);
    const e = task(s, { f_estado: "o1" });
    s.applySchema(
      {
        op: "set_options",
        type: "t_tarea",
        field: "f_estado",
        options: [{ id: "o2", name: "o2", label: OWNER }],
      },
      ana,
    );
    s.update(e.id, w({ f_horas: 1 }), ana);
    expect(conflict(() => s.merge(e.id, w({ f_estado: "o2" }), agent, { version: 1 }))).toBe(
      "conflict",
    );
    s.merge(e.id, w({ f_dia: "2027-02-02" }), agent, { version: 1 });
    s.remove(e.id, ana);
    expect(conflict(() => s.merge(e.id, w({ f_dia: "2027-02-03" }), agent, { version: 1 }))).toBe(
      "conflict",
    );
    s.restore(e.id, ana);
    expect(conflict(() => s.merge(e.id, w({ f_dia: "2027-02-03" }), agent, { version: 1 }))).toBe(
      "conflict",
    );
  });

  it("DT-15: an option more in the column is no change of what was read", () => {
    const s = start(mode);
    const e = task(s, { f_estado: "o1" });
    const now = s.schema().types.t_tarea?.fields.find((f) => f.id === "f_estado")?.options ?? [];
    s.applySchema(
      {
        op: "set_options",
        type: "t_tarea",
        field: "f_estado",
        options: [...now, { id: "o9", name: "o9", label: OWNER }],
      },
      agent,
    );
    s.update(e.id, w({ f_horas: 1 }), ana);
    const done = s.merge(e.id, w({ f_estado: "o9" }), agent, { version: 1 });
    expect(done.stored.entity.values).toMatchObject({ f_estado: "o9", f_horas: 1 });
  });

  it("DT-16: who wrote a field last, and what it held at an operation, come from the history", () => {
    const s = start(mode);
    const e = task(s);
    const seq = s.version();
    s.update(e.id, w({ f_dia: "2027-04-01" }), automation);
    s.update(e.id, w({ f_dia: "2027-04-02", f_horas: 4 }), ana);
    // A write of the same value is nobody's change.
    s.update(e.id, w({ f_dia: "2027-04-02" }), agent);
    expect(s.writersSince(e.id, "f_dia", () => false)[0]).toMatchObject({
      by: "user:portatil",
      person: true,
    });
    expect(s.writersSince(e.id, "f_notas", () => false)).toEqual([]);
    const held = s.heldAt(e.id, seq);
    expect(Object.entries(held).map(([f, l]) => [f, l.at(-1)?.was])).toEqual([
      ["f_dia", "2027-01-10"],
      ["f_horas", null],
    ]);
    expect(held.f_dia?.map((x) => x.by.person)).toEqual([true, false]);
    // Back only to the value its writer knows: what was there before says nothing.
    expect(s.writersSince(e.id, "f_dia", (v) => v === "2027-04-01")).toHaveLength(1);
    expect(s.writersSince(e.id, "f_dia", (v) => v === "2027-01-10")).toHaveLength(2);
    expect(s.writersSince(e.id, "f_dia", (v) => v === "2027-04-02")).toEqual([]);
  });

  it("DT-48: who changed a record after an operation, what each one put in a field, and what it was made with", () => {
    const s = start(mode);
    const e = task(s);
    const seq = s.version();
    expect(s.changedAfter(e.id, seq)).toEqual([]);
    s.update(e.id, w({ f_dia: "2027-04-01" }), automation);
    s.update(e.id, w({ f_dia: "2027-04-02" }), beto);
    s.remove(e.id, ana);
    expect(s.changedAfter(e.id, seq).map((x) => [x.kind, x.device, x.run ?? null])).toEqual([
      ["delete", "portatil", null],
      ["update", "movil", null],
      ["update", "portatil", "a1"],
    ]);
    // From the first: its making too.
    expect(s.changedAfter(e.id, 0).at(-1)?.kind).toBe("create");
    expect(s.putSince(e.id, "f_dia", (v) => v === "2027-01-10").map((x) => [x.was, x.now])).toEqual(
      [
        ["2027-04-01", "2027-04-02"],
        ["2027-01-10", "2027-04-01"],
      ],
    );
    expect(s.madeWith(e.id)?.values).toMatchObject({ f_dia: "2027-01-10" });
    expect(s.madeWith("e_no-hay")).toBeNull();
  });

  it("DT-16: three on one text: an automation's words under two persons' are given back, never dropped", () => {
    const s = start(mode);
    const e = task(s, { f_notas: "uno\ndos\ntres" });
    const { version } = e;
    s.update(e.id, w({ f_notas: "uno de beto\ndos\ntres" }), beto);
    s.update(e.id, w({ f_notas: "uno de beto\ndos\ntres BOT" }), automation);
    const r = s.merge(e.id, w({ f_notas: "uno de ana\ndos\ntres" }), ana, { version });
    expect(r.stored.entity.values.f_notas).toBe("uno de ana\ndos\ntres");
    expect(r.clashes).toMatchObject([
      { left: "uno de beto\ndos\ntres BOT", mine: false, other: { run: "a1" } },
    ]);
  });

  it("DT-16: who writes twice from one reading keeps what an automation added between the two", () => {
    const s = start(mode);
    const e = task(s, { f_notas: "uno\ndos\ntres" });
    const { version } = e;
    const own = (x: { by: string; run: string | null }) => x.by === "user:portatil" && !x.run;
    const put = (values: Record<string, unknown>) =>
      s.merge(e.id, w(values), ana, { version }, { own });
    put({ f_notas: "uno A\ndos\ntres", f_titulo: "De ana" });
    s.update(e.id, w({ f_notas: "uno A\ndos\ntres BOT", f_titulo: "De nadie" }), automation);
    const r = put({ f_notas: "uno A más\ndos\ntres", f_titulo: "De ana otra vez" });
    expect(r.stored.entity.values.f_notas).toBe("uno A más\ndos\ntres BOT");
    expect(r.stored.entity.values.f_titulo).toBe("De ana otra vez");
    expect(r.clashes).toMatchObject([{ field: "f_titulo", left: "De nadie", was: "De ana" }]);
  });

  it("DT-16: who takes back or repeats its own, after another wrote there, is not taken for one who only read", () => {
    const s = start(mode);
    const e = task(s, { f_notas: "uno\ndos\ntres" });
    const { version } = e;
    const own = (x: { by: string; run: string | null }) => x.by === "user:portatil" && !x.run;
    const put = (values: Record<string, unknown>) =>
      s.merge(e.id, w(values), ana, { version }, { own });
    s.update(e.id, w({ f_notas: "uno\ndos\ntres BOT" }), automation);
    put({ f_notas: "uno secreto\ndos\ntres", f_titulo: "Mía" });
    s.update(e.id, w({ f_titulo: "De nadie" }), automation);
    const r = put({ f_notas: "uno\ndos\ntres", f_titulo: "Pintar" });
    expect(r.stored.entity.values).toMatchObject({
      f_notas: "uno\ndos\ntres BOT",
      f_titulo: "Pintar",
    });
    expect(r.clashes).toMatchObject([{ field: "f_titulo", left: "De nadie" }]);
    // The other way about: a person undoes what an assistant wrote, which says it again.
    const bot = { ...agent, run: "r2" };
    const its = (x: { by: string }) => x.by === "mcp:portatil";
    const x = task(s);
    s.merge(x.id, w({ f_horas: 9 }), agent, { version: x.version }, { own: its });
    s.update(x.id, w({ f_horas: null }), ana);
    const again = s.merge(x.id, w({ f_horas: 9 }), bot, { version: x.version }, { own: its });
    expect(again.clashes).toMatchObject([{ field: "f_horas", left: 9, mine: true }]);
    expect(again.stored.entity.values.f_horas ?? null).toBeNull();
  });

  it("DT-15: what is accepted whole joins no text: another who wrote in it refuses it", () => {
    const s = start(mode);
    const e = task(s, { f_notas: LONG });
    s.update(e.id, w({ f_notas: `Antes. ${LONG}` }), ana);
    const late = () =>
      s.merge(
        e.id,
        w({ f_notas: `${LONG} Y más.` }),
        automation,
        { version: e.version },
        { strict: true },
      );
    expect(conflict(late)).toBe("conflict");
  });

  it("DT-15: what others wrote since is told, also in fields this one does not write", () => {
    const s = start(mode);
    const e = task(s);
    s.update(e.id, w({ f_horas: 3 }), ana);
    const { version } = e;
    expect(s.merge(e.id, w({ f_dia: "2027-02-02" }), agent, { version }).unseen).toEqual([
      "f_horas",
    ]);
    // Its own run's writes are no one else's.
    const last = s.get(e.id)?.entity.version as number;
    s.merge(e.id, w({ f_dia: "2027-02-03" }), agent, { version: last });
    expect(s.merge(e.id, w({ f_dia: "2027-02-04" }), agent, { version: last }).unseen).toEqual([]);
  });

  it("DT-15: a record moved to another collection, or a column of another kind, is refused", () => {
    const s = start(mode);
    const other = { ...tarea(), id: "t_otra", key: "otra", name: "Otra" };
    s.applySchema({ op: "create_type", type: other }, ana);
    const e = task(s, { f_horas: 2 });
    s.retype(e.id, "t_otra", ana);
    expect(
      conflict(() => s.merge(e.id, w({ f_dia: "2027-02-02" }), agent, { version: e.version })),
    ).toBe("conflict");
    const x = task(s, { f_horas: 2 });
    const { version } = x;
    s.update(x.id, w({ f_dia: "2027-02-02" }), ana);
    s.applySchema({ op: "change_field_type", type: "t_tarea", field: "f_horas", to: "text" }, ana);
    expect(conflict(() => s.merge(x.id, w({ f_horas: "3" }), agent, { version }))).toBe("conflict");
  });

  it("DT-15: a list that is the new mother's since its collection moved is another, unless it says the same", () => {
    const s = start(mode);
    const mother = (id: string, second: string): TypeDef => ({
      ...tarea(),
      id,
      key: id,
      name: id,
      fields: tarea().fields.flatMap((f) =>
        f.id === "f_titulo"
          ? [f]
          : f.options
            ? [
                {
                  ...f,
                  options: f.options.map((o) => (o.id === "o2" ? { ...o, name: second } : o)),
                },
              ]
            : [],
      ),
    });
    s.applySchema({ op: "create_type", type: mother("t_igual", "o2") }, ana);
    s.applySchema({ op: "create_type", type: mother("t_otra", "Hecha") }, ana);
    const e = task(s, { f_estado: "o1" });
    s.applySchema({ op: "set_parent", type: "t_tarea", parent: "t_igual" }, ana);
    s.update(e.id, w({ f_horas: 1 }), ana);
    const read = { version: e.version };
    s.merge(e.id, w({ f_estado: "o2" }), agent, read);
    expect(s.get(e.id)?.entity.values.f_estado).toBe("o2");
    const x = task(s, { f_estado: "o1" });
    s.applySchema({ op: "set_parent", type: "t_tarea", parent: "t_otra" }, ana);
    s.update(x.id, w({ f_horas: 1 }), ana);
    const { version } = x;
    expect(conflict(() => s.merge(x.id, w({ f_estado: "o2" }), agent, { version }))).toBe(
      "conflict",
    );
    // A column of its own is the same one.
    s.merge(x.id, w({ f_notas: "Sin prisa" }), agent, { version });
    expect(s.get(x.id)?.entity.values).toMatchObject({ f_estado: "o1", f_notas: "Sin prisa" });
  });
});

describe("many random lives of one record", () => {
  it("DT-16: with two persons and two assistants, no one's words go without who took them out having read them, or being told", () => {
    const pick = (n: number) => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return Math.floor((seed / 2_147_483_648) * n);
    };
    let seed = 7;
    const words = (v: unknown) => new Set(String(v ?? "").match(/[a-z]+\d+/g) ?? []);
    let [told, refused, kept] = [0, 0, 0];
    for (let life = 0; life < 60; life++) {
      const s = start();
      const id = s.create("t_tarea", w({ f_titulo: "x0", f_notas: "a0\nb0\nc0\nd0\ne0" }), ana)
        .entity.id;
      const who = [
        { name: "ana", meta: ana, by: "user:portatil" },
        { name: "beto", meta: beto, by: "user:movil" },
        { name: "bot", meta: { ...agent, by: "mcp:uno" }, by: "mcp:uno" },
        { name: "robot", meta: { ...agent, by: "mcp:dos" }, by: "mcp:dos" },
      ].map((x) => ({ ...x, seen: s.get(id)?.entity }));
      for (let i = 0; i < 14; i++) {
        const me = who[pick(4)] as (typeof who)[number];
        const now = s.get(id)?.entity;
        if (pick(3) === 0) {
          me.seen = now;
          continue;
        }
        const field = pick(2) ? "f_titulo" : "f_notas";
        const had = me.seen?.values[field] as string;
        const lines = had.split("\n");
        lines[pick(lines.length)] = `${me.name}${life * 100 + i}`;
        const person = me.meta.actor === "user";
        const meta = person ? me.meta : { ...me.meta, run: `${me.name}-${i}` };
        const said = lines.join("\n");
        let r: ReturnType<typeof s.merge>;
        try {
          r = s.merge(id, w({ [field]: said }), meta, { version: me.seen?.version ?? 0 });
        } catch (e) {
          expect(e instanceof StoreError && e.code === "conflict").toBe(true);
          expect(person).toBe(false);
          refused++;
          me.seen = now;
          continue;
        }
        const after = words(r.stored.entity.values[field]);
        const read = words(had);
        const offered = words(r.clashes.map((x) => x.left).join(" "));
        for (const x of words(now?.values[field])) {
          if (after.has(x) || read.has(x)) continue;
          // Out of the record, unseen by who wrote: only another person's, or told.
          const his = !/^(ro)?bot/.test(x);
          expect({ x, ok: person && (his || offered.has(x)) }).toEqual({ x, ok: true });
          told++;
        }
        // What was being written is there, or waits.
        const mine = `${me.name}${life * 100 + i}`;
        expect(after.has(mine) || offered.has(mine)).toBe(true);
        if (after.has(mine)) kept++;
        me.seen = r.unseen.length ? me.seen : r.stored.entity;
      }
    }
    for (const n of [told, refused, kept]) expect(n).toBeGreaterThan(10);
  });
});

describe("two changes of one text", () => {
  it("DT-16: many random pairs give both changes, or say they touch", () => {
    let seed = 7;
    const rnd = (n: number) => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed % n;
    };
    let joined = 0;
    for (let k = 0; k < 400; k++) {
      const lines = Array.from({ length: 12 }, (_, i) => `fila${i} con${rnd(9)} algo${rnd(9)}`);
      const edit = (who: string, at: number) => {
        const l = [...lines];
        const how = rnd(3);
        if (how === 0) l[at] = `${l[at]} ${who}${k}`;
        else if (how === 1) l.splice(at, 0, `${who} nueva ${k}`);
        else l.splice(at, 1);
        return { text: l.join("\n"), how };
      };
      const [i, j] = [rnd(12), rnd(12)];
      const a = edit("ana", i);
      const b = edit("boni", j);
      const both = mergeText(lines.join("\n"), a.text, b.text);
      expect(mergeText(lines.join("\n"), b.text, a.text)).toBe(both);
      if (both === null) {
        expect(Math.abs(i - j)).toBeLessThan(2);
        continue;
      }
      joined++;
      if (a.how < 2) expect(both).toContain("ana");
      if (b.how < 2) expect(both).toContain("boni");
      if (i === j) continue;
      const gone = Number(a.how === 2) + Number(b.how === 2);
      const came = Number(a.how === 1) + Number(b.how === 1);
      expect(both.split("\n").length).toBe(12 - gone + came);
    }
    expect(joined).toBeGreaterThan(200);
  });
});
