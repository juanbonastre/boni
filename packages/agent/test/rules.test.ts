import { type Label, label, type TypeDef } from "@boni/entities";
import { LEVELS, openUserStore, reaches, type UserStore } from "@boni/store";
import { afterEach, describe, expect, it } from "vitest";
import { readStore, readWhole } from "../src/tools.ts";

/** A part of a collection with its own level (decided 2026-10-22): what the models see, row by row. */
const L = label("user", "personal", [{ kind: "user-edit", id: "test" }]);
const MOV: TypeDef = {
  id: "t_mov",
  key: "movimiento",
  name: "Movimientos",
  titleField: "f_concepto",
  sensitivity: "personal",
  schemaVersion: 1,
  label: L,
  fields: [
    { id: "f_concepto", key: "concepto", name: "Concepto", type: "text", label: L },
    {
      id: "f_cat",
      key: "cat",
      name: "Categoría",
      type: "select",
      label: L,
      options: [
        { id: "o_salud", name: "Salud", label: L },
        { id: "o_comida", name: "Comida", label: L },
      ],
    },
  ],
};
const stores: UserStore[] = [];
afterEach(() => {
  for (const s of stores.splice(0)) s.close();
});
function env(zone?: string) {
  const store = openUserStore(":memory:", zone ? { zone } : {});
  stores.push(store);
  store.applySchema({ op: "create_type", type: MOV }, { actor: "user" });
  const add = (concepto: string, cat: string) =>
    store.create(
      "t_mov",
      { f_concepto: { value: concepto, label: L }, f_cat: { value: cat, label: L } },
      { actor: "user" },
    ).entity.id;
  const ids = { medico: add("Médico inventado", "o_salud"), pan: add("Pan", "o_comida") };
  return { store, ids, ro: readStore(store) };
}
const salud = [{ field: "f_cat", op: "is", value: "o_salud" }];
const titles = (ro: ReturnType<typeof readStore>) =>
  ro
    .list("t_mov")
    .map((e) => e.entity.values.f_concepto)
    .sort();

describe("protection rules: a part of a collection with its own level", () => {
  it("a visible collection with its health rows restricted: those rows do not exist for the AI", () => {
    const { store, ids, ro } = env();
    store.setAiRule({ type: "t_mov", filter: salud, level: "restricted" }, "portatil");
    expect(titles(ro)).toEqual(["Pan"]);
    expect(ro.get(ids.medico)).toBeNull();
    expect(ro.search("Médico")).toEqual([]);
    expect(ro.schema().types.t_mov).toBeDefined();
  });

  it("a restricted collection with one part open: only that part is there, the collection too", () => {
    const { store, ids, ro } = env();
    store.setAiAccess("t_mov", "restricted", "portatil");
    expect(ro.schema().types.t_mov).toBeUndefined();
    store.setAiRule(
      {
        type: "t_mov",
        filter: [{ field: "f_cat", op: "is", value: "o_comida" }],
        level: "visible",
      },
      "portatil",
    );
    expect(ro.schema().types.t_mov).toBeDefined();
    expect(titles(ro)).toEqual(["Pan"]);
    expect(ro.get(ids.medico)).toBeNull();
  });

  it("an opaque part keeps its values from every model; the most closed rule wins", () => {
    const { store, ids, ro } = env();
    store.setAiRule({ type: "t_mov", filter: salud, level: "opaque" }, "portatil");
    expect(ro.get(ids.medico)?.labels.f_concepto?.noModel).toBe(true);
    expect(ro.get(ids.pan)?.labels.f_concepto?.noModel).toBeUndefined();
    store.setAiRule(
      {
        type: "t_mov",
        filter: [{ field: "f_concepto", op: "contains", value: "medico" }],
        level: "private",
      },
      "portatil",
    );
    expect(ro.get(ids.medico)).toBeNull();
  });

  it("a rule that cannot be read closes when it closes and opens nothing when it opens", () => {
    const { store, ids, ro } = env();
    store.setAiRule(
      { type: "t_mov", filter: [{ field: "f_gone", op: "is", value: "x" }], level: "restricted" },
      "portatil",
    );
    expect(titles(ro)).toEqual([]);
    const { store: s2, ro: ro2 } = env();
    s2.setAiAccess("t_mov", "restricted", "portatil");
    s2.setAiRule(
      { type: "t_mov", filter: [{ field: "f_gone", op: "is", value: "x" }], level: "visible" },
      "p",
    );
    s2.setAiRule({ type: "t_mov", filter: [{ nonsense: true }], level: "visible" }, "p");
    expect(titles(ro2)).toEqual([]);
    expect(ids.medico).toBeTruthy();
  });

  it("D-100: a rule whose column is made another kind, or whose option is taken out, closes every record, or opens none, until its filter is set again", () => {
    const changes = {
      kind: { op: "change_field_type", type: "t_mov", field: "f_cat", to: "text" },
      option: {
        op: "set_options",
        type: "t_mov",
        field: "f_cat",
        options: MOV.fields[1]?.options?.slice(1) ?? [],
      },
      trash: { op: "archive_field", type: "t_mov", field: "f_cat", archived: true },
      gone: { op: "remove_field", type: "t_mov", field: "f_cat" },
    } as const;
    for (const [name, op] of Object.entries(changes)) {
      const { store, ids, ro } = env();
      const id = store.setAiRule({ type: "t_mov", filter: salud, level: "restricted" }, "p");
      expect([name, titles(ro)]).toEqual([name, ["Pan"]]);
      const seq = store.applySchema(op, { actor: "user" });
      expect([name, titles(ro), ro.get(ids.medico)]).toEqual([name, [], null]);
      expect(ro.search("Médico")).toEqual([]);
      expect(readWhole(store).list("t_mov")).toEqual([]);
      // Another level alone does not make it read again; the change taken back does.
      store.setAiRule({ id, type: "t_mov", filter: salud, level: "opaque" }, "p");
      expect(ro.get(ids.pan)?.labels.f_concepto?.noModel).toBe(true);
      store.setAiRule({ id, type: "t_mov", filter: salud, level: "restricted" }, "p");
      expect([name, titles(ro)]).toEqual([name, []]);
      store.undo(seq, { actor: "user" });
      expect([name, titles(ro)]).toEqual([name, ["Pan"]]);
      // One that opens a part of a closed collection opens nothing.
      store.removeAiRule(id, "p");
      store.setAiAccess("t_mov", "restricted", "p");
      store.setAiRule({ type: "t_mov", filter: salud, level: "visible" }, "p");
      expect([name, titles(ro)]).toEqual([name, ["Médico inventado"]]);
      store.applySchema(op, { actor: "user" });
      expect([name, titles(ro)]).toEqual([name, []]);
    }
    // One that kept something back from what another opens goes on doing it.
    const two = env();
    two.store.setAiAccess("t_mov", "restricted", "p");
    const every = [{ field: "f_concepto", op: "not_empty" }];
    two.store.setAiRule({ type: "t_mov", filter: every, level: "visible" }, "p");
    two.store.setAiRule({ type: "t_mov", filter: salud, level: "opaque" }, "p");
    const opaque = () => two.ro.get(two.ids.medico)?.labels.f_concepto?.noModel;
    expect(opaque()).toBe(true);
    two.store.applySchema(changes.kind, { actor: "user" });
    expect(opaque()).toBe(true);
    const { store, ro } = env();
    const id = store.setAiRule({ type: "t_mov", filter: salud, level: "restricted" }, "p");
    store.applySchema(changes.kind, { actor: "user" });
    const words = [{ field: "f_cat", op: "is", value: "Salud" }];
    store.setAiRule({ id, type: "t_mov", filter: words, level: "restricted" }, "p");
    expect(titles(ro)).toEqual(["Pan"]);
  });

  it("D-100: a column that changed what its records hold keeps a rule closed: made another kind and back, an option it does not name taken out, one of the same name made again, or another condition of the rule edited", () => {
    const by = { actor: "user" } as const;
    const text = { op: "change_field_type", type: "t_mov", field: "f_cat", to: "text" } as const;
    const all = MOV.fields[1]?.options ?? [];
    const options = (of: typeof all) =>
      ({ op: "set_options", type: "t_mov", field: "f_cat", options: of }) as const;
    const some = [{ field: "f_cat", op: "not_empty" }];
    const cases = [
      // There and back by the menu: the values an option had are gone, though its kind and its options are the same.
      [
        salud,
        [
          { ...text, to: "number" },
          { ...text, to: "select", options: all },
        ],
      ],
      [some, [options(all.slice(1))]],
      [salud, [options(all.slice(1)), options(all)]],
    ] as const;
    for (const [i, [filter, ops]] of cases.entries()) {
      const { store, ro } = env();
      const rule = { type: "t_mov", filter: [...filter], level: "restricted" as const };
      const id = store.setAiRule(rule, "p");
      const was = titles(ro);
      const done = ops.map((op) => store.applySchema(op, by));
      expect([i, titles(ro)]).toEqual([i, []]);
      // Another condition, added or changed, does not say that this one reads again.
      const more = { field: "f_concepto", op: "contains", value: "inventado" };
      store.setAiRule({ ...rule, id, filter: [...filter, more] }, "p");
      expect([i, titles(ro)]).toEqual([i, []]);
      store.setAiRule({ ...rule, id }, "p");
      expect([i, titles(ro)]).toEqual([i, []]);
      // Undone, done again and undone: as it was each time.
      const undone = done.reverse().map((seq) => store.undo(seq, by));
      expect([i, titles(ro)]).toEqual([i, was]);
      const redone = undone.reverse().map((seq) => store.undo(seq, by));
      expect([i, titles(ro)]).toEqual([i, []]);
      for (const seq of redone.reverse()) store.undo(seq, by);
      expect([i, titles(ro)]).toEqual([i, was]);
    }
    // An option nobody had: nothing changed in any record, nor in the rule.
    const { store, ro } = env();
    store.applySchema(options([...all, { id: "o_viaje", name: "Viaje", label: L }]), by);
    store.setAiRule({ type: "t_mov", filter: salud, level: "restricted" }, "p");
    store.applySchema(options(all), by);
    expect(titles(ro)).toEqual(["Pan"]);
    // A rule of the collection it is in holds for the ones inside, broken or not.
    const inside = { ...MOV, id: "t_dentro", key: "dentro", name: "Dentro", parent: "t_mov" };
    store.applySchema({ op: "create_type", type: { ...inside, fields: [] } }, by);
    store.create("t_dentro", { f_concepto: { value: "Suyo", label: L } }, by);
    expect(ro.list("t_dentro")).toHaveLength(1);
    store.applySchema(text, by);
    expect(ro.list("t_dentro")).toEqual([]);
  });

  it("D-100: whatever lowers something private needs an unlock, another condition of its rule too", () => {
    const { store } = env();
    const id = store.setAiRule({ type: "t_mov", filter: salud, level: "private" }, "portatil");
    expect(() =>
      store.setAiRule({ id, type: "t_mov", filter: salud, level: "visible" }, "p"),
    ).toThrow(/unlock/);
    // D-100: with another condition it no longer closes what it closed, at the same level too.
    const other = [{ field: "f_cat", op: "is", value: "o_comida" }];
    const over = { id, type: "t_mov", filter: other, level: "private" } as const;
    expect(() => store.setAiRule(over, "p")).toThrow(/unlock/);
    expect(store.setAiRule({ ...over, filter: salud }, "p")).toBe(id);
    expect(store.setAiRule(over, "p", { unlock: true })).toBe(id);
    expect(() => store.removeAiRule(id, "p")).toThrow(/unlock/);
    store.removeAiRule(id, "p", { unlock: true });
    store.setAiAccess("t_mov", "private", "portatil");
    expect(() => store.setAiRule({ type: "t_mov", filter: salud, level: "opaque" }, "p")).toThrow(
      /unlock/,
    );
    expect(store.setAiRule({ type: "t_mov", filter: salud, level: "private" }, "p")).toMatch(/^r/);
    expect(store.aiRules()).toHaveLength(1);
  });
});

describe("what a model finds by its words (task 266)", () => {
  it("closed records that match come out before the limit: they hide none of the others", () => {
    const { store, ro } = env();
    for (let i = 0; i < 30; i++)
      store.create(
        "t_mov",
        {
          f_concepto: { value: `Consulta ${i}`, label: L },
          f_cat: { value: "o_salud", label: L },
        },
        { actor: "user" },
      );
    // Its title is long, so the index gives it after the others.
    const open = store.create(
      "t_mov",
      {
        f_concepto: { value: `Libro de consulta ${"para la casa ".repeat(20)}`, label: L },
        f_cat: { value: "o_comida", label: L },
      },
      { actor: "user" },
    ).entity.id;
    store.setAiRule({ type: "t_mov", filter: salud, level: "restricted" }, "portatil");
    expect(store.search("consulta", { limit: 5 })).not.toContain(open);
    expect(ro.search("consulta", { limit: 5 })).toEqual([open]);
    expect(ro.search("consulta")).toEqual([open]);
  });

  it("the store a model's test reads has only the records the models read whole, by every way of finding one", () => {
    const { store, ids } = env();
    const ways = (s: UserStore) => [
      s.get(ids.medico) !== null,
      s.list("t_mov").some((e) => e.entity.id === ids.medico),
      s.entities("t_mov").some((e) => e.id === ids.medico),
      s.search("Médico").includes(ids.medico),
      s.findByTitle("Médico inventado").some((e) => e.id === ids.medico),
      s.findByValue("f_cat", "o_salud").some((e) => e.id === ids.medico),
    ];
    expect(ways(readWhole(store))).toEqual(ways(store));
    for (const level of ["opaque", "restricted", "private"] as const) {
      const rule = store.setAiRule({ type: "t_mov", filter: salud, level }, "portatil");
      expect(new Set(ways(store))).toEqual(new Set([true]));
      expect(new Set(ways(readWhole(store)))).toEqual(new Set([false]));
      expect(readWhole(store).get(ids.pan)).not.toBeNull();
      store.removeAiRule(rule, "portatil", { unlock: true });
    }
  });
});

describe("privacy is inherited (docs/clases.md §2.8; A-06)", () => {
  it("a list of a mother never gives nor counts a record of a daughter closed to the models; her rules reach them", () => {
    const store = openUserStore(":memory:");
    stores.push(store);
    const meta = { actor: "user" as const };
    store.applySchema(
      {
        op: "create_type",
        type: {
          id: "t_agenda",
          key: "agenda",
          name: "Agenda",
          titleField: "f_titulo",
          sensitivity: "personal",
          schemaVersion: 1,
          label: L,
          fields: [{ id: "f_titulo", key: "titulo", name: "Título", type: "text", label: L }],
        },
      },
      meta,
    );
    for (const id of ["t_evento", "t_cita"])
      store.applySchema(
        {
          op: "create_type",
          type: {
            id,
            key: id.slice(2),
            name: id.slice(2),
            parent: id === "t_cita" ? "t_evento" : "t_agenda",
            titleField: "f_titulo",
            sensitivity: "personal",
            schemaVersion: 1,
            label: L,
            fields: [],
          },
        },
        meta,
      );
    const add = (type: string, titulo: string) =>
      store.create(type, { f_titulo: { value: titulo, label: L } }, meta).entity.id;
    add("t_agenda", "Nota suelta");
    add("t_evento", "Clase");
    const cita = add("t_cita", "Dentista");
    store.setAiAccess("t_cita", "private", "portatil");
    const ro = readStore(store);
    const deep = () =>
      ro
        .list("t_agenda", { deep: true })
        .map((s) => s.entity.values.f_titulo)
        .sort();
    expect(deep()).toEqual(["Clase", "Nota suelta"]);
    expect(ro.get(cita)).toBeNull();
    expect(ro.list("t_cita")).toEqual([]);
    // A rule of the mother reaches her daughters' records.
    store.setAiRule(
      {
        type: "t_agenda",
        filter: [{ field: "f_titulo", op: "is", value: "Clase" }],
        level: "restricted",
      },
      "portatil",
    );
    expect(deep()).toEqual(["Nota suelta"]);
  });

  it("a rule's «hoy», and the day of a date-time, are the owner's in their zone, just past midnight too", () => {
    const { store } = env();
    store.applySchema(
      {
        op: "add_field",
        type: "t_mov",
        field: { id: "f_aviso", key: "aviso", name: "Aviso", type: "datetime", label: L },
      },
      { actor: "user" },
    );
    const add = (concepto: string, aviso: string) =>
      store.create(
        "t_mov",
        { f_concepto: { value: concepto, label: L }, f_aviso: { value: aviso, label: L } },
        { actor: "user" },
      );
    // 23:50 of the 22nd and 0:30 of the 23rd in Madrid: both the 22nd in UTC.
    add("De ayer", "2026-12-22T22:50:00.000Z");
    add("De hoy", "2026-12-22T23:30:00.000Z");
    store.setAiRule(
      {
        type: "t_mov",
        filter: [{ field: "f_aviso", op: "is", value: "today" }],
        level: "restricted",
      },
      "portatil",
    );
    // 0:05 of the 23rd in Madrid.
    const at = () => Date.UTC(2026, 11, 22, 23, 5);
    expect(titles(readStore(store, at))).toEqual(["De ayer", "Médico inventado", "Pan"]);
    expect(titles(readStore(store, at, "UTC"))).toEqual(["Médico inventado", "Pan"]);
  });

  /** Two records of one day each, and a rule that closes to the models the ones of «hoy». */
  const closedToday = (store: UserStore, before: string, day: string) => {
    store.applySchema(
      {
        op: "add_field",
        type: "t_mov",
        field: { id: "f_dia", key: "dia", name: "Día", type: "date", label: L },
      },
      { actor: "user" },
    );
    for (const [concepto, dia] of [
      ["De ayer", before],
      ["De hoy", day],
    ] as const)
      store.create(
        "t_mov",
        { f_concepto: { value: concepto, label: L }, f_dia: { value: dia, label: L } },
        { actor: "user" },
      );
    store.setAiRule(
      {
        type: "t_mov",
        filter: [{ field: "f_dia", op: "is", value: "today" }],
        level: "restricted",
      },
      "portatil",
    );
  };

  it("a rule closes the day's records from midnight to midnight on the days the clocks change", () => {
    for (const [before, day, from, to] of [
      // Madrid's 29 March has 23 hours and its 25 October 25.
      ["2026-03-28", "2026-03-29", "2026-03-28T23:00:00Z", "2026-03-29T21:59:00Z"],
      ["2026-10-24", "2026-10-25", "2026-10-24T22:00:00Z", "2026-10-25T22:59:00Z"],
    ] as const) {
      const { store } = env();
      closedToday(store, before, day);
      for (const at of [from, to])
        expect(titles(readStore(store, () => Date.parse(at))), at).toEqual([
          "De ayer",
          "Médico inventado",
          "Pan",
        ]);
      // A minute before, the day before is the one closed; a minute after, none of the two.
      expect(titles(readStore(store, () => Date.parse(from) - 60_000))).toContain("De hoy");
      expect(titles(readStore(store, () => Date.parse(to) + 60_000))).toContain("De hoy");
    }
  });

  it("a rule's «hoy» is the day of the store's own zone, for whoever reads it without saying one", () => {
    const { store } = env("Pacific/Auckland");
    closedToday(store, "2026-12-22", "2026-12-23");
    // 0:05 of the 23rd in Auckland, noon of the 22nd in Madrid.
    const at = () => Date.UTC(2026, 11, 22, 11, 5);
    expect(titles(readStore(store, at))).toEqual(["De ayer", "Médico inventado", "Pan"]);
    expect(titles(readStore(store, at, "Europe/Madrid"))).toContain("De hoy");
  });
});

describe("an assistant with a level of its own (docs/datos.md §4.5, D4)", () => {
  const BOT = "mcp:lector";
  type Seen = { labels: Record<string, Label> } | null;
  /** What a model reads: a row of a collection it only knows of comes labelled as nothing for it. */
  const forModel = <T extends Seen>(e: T): T | null =>
    e && !Object.values(e.labels).some((l) => l.noModel) ? e : null;
  const all = (ro: ReturnType<typeof readStore>, ids: Record<string, string>) => ({
    types: Object.keys(ro.schema().types),
    rows: ro.list("t_mov").filter(forModel).length,
    got: Object.values(ids).map((id) => forModel(ro.get(id))?.entity.values ?? null),
    found: ["Médico", "Pan"].map((x) => ro.search(x).filter((h) => forModel(ro.get(h))).length),
  });

  it("DT-22: no rule of the collection opens what the owner keeps from it", () => {
    const { store, ids, ro } = env();
    store.setAiAccess("t_mov", "restricted", "portatil");
    store.setAiRule({ type: "t_mov", filter: salud, level: "visible" }, "portatil");
    expect(titles(ro)).toEqual(["Médico inventado"]);
    store.access.setGrant(BOT, "t_mov", "none", "user:portatil");
    const its = readStore(store.access.as([BOT]));
    expect(all(its, ids)).toEqual({ types: [], rows: 0, got: [null, null], found: [0, 0] });
    expect(titles(ro)).toEqual(["Médico inventado"]);
  });

  it("DT-20: whatever the levels and the rules, one with no level of its own sees what every model sees, and one with it the same or nothing", () => {
    // The same lives each time: a small generator with a seed.
    let seed = 7;
    const pick = <T>(xs: readonly T[]): T => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return xs[Math.floor((seed / 2_147_483_648) * xs.length)] as T;
    };
    const levels = ["visible", "opaque", "restricted", "private"] as const;
    for (let i = 0; i < 60; i++) {
      const { store, ids, ro } = env();
      store.setAiAccess("t_mov", pick(levels), "portatil", { unlock: true });
      for (const cat of ["o_salud", "o_comida"])
        if (pick([true, false]))
          store.setAiRule(
            {
              type: "t_mov",
              filter: [{ field: "f_cat", op: "is", value: cat }],
              level: pick(levels),
            },
            "portatil",
            { unlock: true },
          );
      const models = all(ro, ids);
      expect(all(readStore(store.access.as([BOT])), ids)).toEqual(models);
      const level = pick(LEVELS);
      store.access.setGrant(BOT, "t_mov", level, "user:portatil");
      const its = all(readStore(store.access.as([BOT])), ids);
      if (reaches(level, "read")) expect(its).toEqual(models);
      else expect(its).toMatchObject({ rows: 0, got: [null, null], found: [0, 0] });
      if (level === "none") expect(its.types).toEqual([]);
      // Nobody else sees less for it.
      expect(all(ro, ids)).toEqual(models);
    }
  });
});
