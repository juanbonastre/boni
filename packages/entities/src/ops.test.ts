import { describe, expect, it } from "vitest";
import { label } from "./label.ts";
import { applySchemaOp, joinClashes, type SchemaOp } from "./ops.ts";
import { rng } from "./random.test-util.ts";
import { interfacesOf, rolesOf } from "./roles.ts";
import type { FieldDef, FieldType, Schema, TypeDef } from "./schema.ts";
import { typeErrors } from "./schema.ts";

const L = label("user", "public", [{ kind: "turn", id: "t1" }]);
const MAIL = label("external", "personal", [{ kind: "mail", id: "m1" }]);

const libro = (): TypeDef => ({
  id: "t_libro",
  key: "libro",
  name: "Libro",
  fields: [
    { id: "f_titulo", key: "titulo", name: "Título", type: "text", label: L },
    {
      id: "f_estado",
      key: "estado",
      name: "Estado",
      type: "select",
      options: [{ id: "o_leyendo", name: "Leyendo", label: L }],
      label: L,
    },
  ],
  titleField: "f_titulo",
  sensitivity: "personal",
  schemaVersion: 1,
  label: L,
});

const empty: Schema = { types: {} };
const withLibro = (): Schema => {
  const r = applySchemaOp(empty, { op: "create_type", type: libro() });
  if (!r.ok) throw new Error(r.error);
  return r.schema;
};
/** Schemas compared without their version numbers (they only go up). */
const shape = (s: Schema) =>
  Object.fromEntries(Object.entries(s.types).map(([id, t]) => [id, { ...t, schemaVersion: 0 }]));

describe("typeErrors", () => {
  it("catches what a hand-made or a model-made definition gets wrong", () => {
    const bad = (change: (t: TypeDef) => TypeDef) => typeErrors(change(libro()), empty);
    expect(bad((t) => t)).toEqual([]);
    expect(bad((t) => ({ ...t, key: "título" })).join()).toMatch(/ASCII/); // keys are ASCII (vault rule)
    expect(
      bad((t) => ({
        ...t,
        fields: [...t.fields, { ...(t.fields[0] as FieldDef), id: "f_otro" }],
      })).join(),
    ).toMatch(/key used twice/);
    expect(bad((t) => ({ ...t, titleField: "f_estado" })).join()).toMatch(
      /title field must be text/,
    );
    expect(
      bad((t) => ({
        ...t,
        fields: [...t.fields, { id: "f_s", key: "s", name: "S", type: "select", label: L }],
      })).join(),
    ).toMatch(/needs options/);
    // Missing is a mistake; empty is a list whose first value is still to be written.
    for (const type of ["select", "multiselect"] as const)
      expect(
        bad((t) => ({
          ...t,
          fields: [...t.fields, { id: "f_s", key: "s", name: "S", type, options: [], label: L }],
        })),
      ).toEqual([]);
    expect(
      bad((t) => ({
        ...t,
        fields: [
          ...t.fields,
          {
            id: "f_a",
            key: "autor",
            name: "Autor",
            type: "relation",
            relation: { target: "t_persona", many: false },
            label: L,
          },
        ],
      })).join(),
    ).toMatch(/unknown target/);
  });
});

describe("applySchemaOp", () => {
  it("a column that links becomes another kind without its target, and back with it", () => {
    const saga = { target: "t_libro", many: true };
    const apply = (schema: Schema, op: SchemaOp) => {
      const r = applySchemaOp(schema, op);
      if (!r.ok) throw new Error(r.error);
      return r;
    };
    const added = apply(withLibro(), {
      op: "add_field",
      type: "t_libro",
      field: { id: "f_s", key: "s", name: "S", type: "relation", relation: saga, label: L },
    });
    const to = { op: "change_field_type", type: "t_libro", field: "f_s", to: "text" } as const;
    const text = apply(added.schema, to);
    const field = (s: Schema) => s.types.t_libro?.fields.find((f) => f.id === "f_s");
    expect([field(text.schema)?.type, field(text.schema)?.relation]).toEqual(["text", undefined]);
    expect(typeErrors(text.schema.types.t_libro as TypeDef, text.schema)).toEqual([]);
    expect(field(apply(text.schema, text.inverse).schema)).toEqual(field(added.schema));
  });

  it("every change has an inverse that brings the schema back", () => {
    const types: FieldType[] = ["text", "number", "date", "checkbox", "select", "url"];
    for (let seed = 1; seed <= 150; seed++) {
      const r = rng(seed);
      let schema = withLibro();
      const opts = [{ id: "o_a", name: "A", label: L }];
      const n = 1 + r.int(6);
      for (let i = 0; i < n; i++) {
        const def = schema.types.t_libro as TypeDef;
        const other = def.fields.filter((f) => f.id !== def.titleField);
        const target = other.length ? r.pick(other) : undefined;
        const to = r.pick(types);
        const candidates: SchemaOp[] = [
          {
            op: "add_field",
            type: "t_libro",
            field: {
              id: `f_n${seed}_${i}`,
              key: `n${seed}-${i}`,
              name: `Campo ${i}`,
              type: to,
              ...(to === "select" ? { options: opts } : {}),
              label: L,
            },
          },
          { op: "rename_type", type: "t_libro", key: `libro-${i}`, name: `Libro ${i}`, label: L },
          { op: "archive_type", type: "t_libro", archived: r.next() < 0.5 },
          {
            op: "describe_type",
            type: "t_libro",
            description: r.next() < 0.3 ? null : { text: `Los libros leídos ${i}.`, label: L },
          },
          {
            op: "rename_field",
            type: "t_libro",
            field: def.titleField,
            key: `titulo-${i}`,
            name: `Título ${i}`,
            label: L,
          },
        ];
        if (target) {
          candidates.push(
            {
              op: "change_field_type",
              type: "t_libro",
              field: target.id,
              to,
              ...(to === "select" ? { options: opts } : {}),
            },
            { op: "archive_field", type: "t_libro", field: target.id, archived: r.next() < 0.5 },
            { op: "remove_field", type: "t_libro", field: target.id },
          );
        }
        const op = r.pick(candidates);
        const before = schema;
        const done = applySchemaOp(before, op);
        if (!done.ok) continue;
        const undone = applySchemaOp(done.schema, done.inverse);
        expect(undone.ok, `seed ${seed}: ${JSON.stringify(op)}`).toBe(true);
        if (undone.ok)
          expect(shape(undone.schema), `seed ${seed}: ${op.op}`).toEqual(shape(before));
        schema = done.schema;
      }
    }
  });

  it("describe_type: a collection says what goes in it, and the change is undone like any other", () => {
    const said = applySchemaOp(withLibro(), {
      op: "describe_type",
      type: "t_libro",
      description: { text: "Los libros que leo, con su estado.", label: MAIL },
    });
    if (!said.ok) throw new Error(said.error);
    // The text keeps where it came from (a model or a mail may have written it).
    expect(said.schema.types.t_libro?.description).toEqual({
      text: "Los libros que leo, con su estado.",
      label: MAIL,
    });
    const back = applySchemaOp(said.schema, said.inverse);
    expect(back.ok && back.schema.types.t_libro?.description).toBeUndefined();
    const too = (text: string) =>
      applySchemaOp(withLibro(), {
        op: "describe_type",
        type: "t_libro",
        description: { text, label: L },
      });
    expect(too("   ").ok).toBe(false);
    expect(too("x".repeat(2001)).ok).toBe(false);
  });

  it("renaming a field keeps its id, so no value has to move", () => {
    const r = applySchemaOp(withLibro(), {
      op: "rename_field",
      type: "t_libro",
      field: "f_titulo",
      key: "nombre",
      name: "Nombre",
      label: L,
    });
    expect(r.ok && r.schema.types.t_libro?.fields[0]).toMatchObject({
      id: "f_titulo",
      key: "nombre",
    });
    expect(r.ok && r.schema.types.t_libro?.schemaVersion).toBe(2);
  });

  it("keeps the label of what came from outside, also in the names of the schema", () => {
    const r = applySchemaOp(withLibro(), {
      op: "set_options",
      type: "t_libro",
      field: "f_estado",
      options: [
        { id: "o_leyendo", name: "Leyendo", label: L },
        { id: "o_x", name: "Proyecto del correo", label: MAIL },
      ],
    });
    expect(r.ok && r.schema.types.t_libro?.fields[1]?.options?.[1]?.label.integrity).toBe(
      "external",
    );
  });

  it("protects Boni's own types and refuses what does not check", () => {
    const memory = { ...libro(), id: "memory", key: "memory", system: true };
    expect(applySchemaOp(empty, { op: "create_type", type: memory })).toMatchObject({ ok: false });
    const sys = applySchemaOp(empty, { op: "create_type", type: memory }, { system: true });
    expect(sys.ok).toBe(true);
    if (sys.ok) {
      const agent = applySchemaOp(sys.schema, {
        op: "add_field",
        type: "memory",
        field: { id: "f_x", key: "x", name: "X", type: "text", label: MAIL },
      });
      expect(agent).toMatchObject({ ok: false, error: expect.stringMatching(/Boni's own types/) });
    }
    expect(
      applySchemaOp(withLibro(), { op: "remove_field", type: "t_libro", field: "f_titulo" }),
    ).toMatchObject({ ok: false });
    expect(applySchemaOp(withLibro(), { op: "create_type", type: libro() })).toMatchObject({
      ok: false,
    });
    expect(
      applySchemaOp(withLibro(), {
        op: "change_field_type",
        type: "t_libro",
        field: "f_titulo",
        to: "number",
      }),
    ).toMatchObject({ ok: false });
  });

  it("does not remove a type that other types point to", () => {
    const s = withLibro();
    const persona: TypeDef = {
      ...libro(),
      id: "t_persona",
      key: "persona",
      name: "Persona",
      fields: [
        { id: "f_nombre", key: "nombre", name: "Nombre", type: "text", label: L },
        {
          id: "f_lee",
          key: "lee",
          name: "Lee",
          type: "relation",
          relation: { target: "t_libro", many: true },
          label: L,
        },
      ],
      titleField: "f_nombre",
    };
    const r = applySchemaOp(s, { op: "create_type", type: persona });
    expect(r.ok).toBe(true);
    if (r.ok)
      expect(applySchemaOp(r.schema, { op: "remove_type", type: "t_libro" })).toMatchObject({
        ok: false,
      });
  });
});

describe("collections as classes (docs/clases.md; D-10)", () => {
  const field = (id: string, name: string, type: FieldType = "text"): FieldDef => ({
    id,
    key: id.slice(2),
    name,
    type,
    label: L,
  });
  const type = (id: string, fields: FieldDef[], parent?: string): TypeDef => ({
    id,
    key: id.slice(2),
    name: id.slice(2),
    fields,
    titleField: parent ? "f_titulo" : (fields[0]?.id ?? "f_titulo"),
    sensitivity: "personal",
    schemaVersion: 1,
    label: L,
    ...(parent ? { parent } : {}),
  });
  const ok = (s: Schema, op: SchemaOp) => {
    const r = applySchemaOp(s, op);
    if (!r.ok) throw new Error(r.error);
    return r;
  };
  /** Agenda (title, date) → Tarea (+ done) → Urgente; and Proyectos apart. */
  const tree = (): Schema => {
    let s = ok(empty, {
      op: "create_type",
      type: type("t_agenda", [field("f_titulo", "Título"), field("f_fecha", "Fecha", "date")]),
    }).schema;
    s = ok(s, {
      op: "create_type",
      type: type("t_tarea", [field("f_hecha", "Hecha", "checkbox")], "t_agenda"),
    }).schema;
    s = ok(s, { op: "create_type", type: type("t_urgente", [], "t_tarea") }).schema;
    s = ok(s, {
      op: "create_type",
      type: type("t_proyectos", [field("f_nombre", "Nombre"), field("f_fecha", "Fecha", "date")]),
    }).schema;
    return s;
  };
  const ids = (s: Schema, t: string) =>
    s.types[t]?.fields.map((f) => `${f.id}${f.from ? `<${f.from}` : ""}`);

  it("roles say what a collection can do: its branch plays them, they are undone like any change, and what does not fit is refused (docs/clases.md §6)", () => {
    const set = ok(tree(), { op: "set_roles", type: "t_agenda", roles: { date: "f_fecha" } });
    const s = ok(set.schema, {
      op: "set_roles",
      type: "t_tarea",
      roles: { done: "f_hecha" },
    }).schema;
    // A daughter plays her mother's roles, and her own.
    expect(rolesOf(s, "t_agenda")).toEqual({ date: "f_fecha" });
    expect(rolesOf(s, "t_urgente")).toEqual({ date: "f_fecha", done: "f_hecha" });
    expect(interfacesOf(rolesOf(s, "t_urgente"))).toEqual(["dated", "doable"]);
    expect(interfacesOf(rolesOf(s, "t_proyectos"))).toEqual([]);
    // Undone like any other change.
    const back = applySchemaOp(set.schema, set.inverse);
    expect(back.ok && rolesOf(back.schema, "t_agenda")).toEqual({});
    // What does not fit is refused: a field the collection does not have, a field of a type the role does not take,
    // a field in two roles (Tarea's own end day on the day she plays from her mother).
    const no = (op: SchemaOp) => {
      const r = applySchemaOp(s, op);
      return r.ok ? "" : r.error;
    };
    expect(no({ op: "set_roles", type: "t_agenda", roles: { done: "f_hecha" } })).toContain(
      "no field",
    );
    expect(no({ op: "set_roles", type: "t_agenda", roles: { amount: "f_fecha" } })).toContain(
      "takes",
    );
    expect(no({ op: "set_roles", type: "t_tarea", roles: { endDate: "f_fecha" } })).toContain(
      "one role",
    );
    // A role whose field is archived plays nothing.
    const archived = ok(s, {
      op: "archive_field",
      type: "t_tarea",
      field: "f_hecha",
      archived: true,
    }).schema;
    expect(rolesOf(archived, "t_tarea")).toEqual({ date: "f_fecha" });
  });

  it("D-173 · keeps what is chosen of a box, one thing at a time, and its undo leaves what there was", () => {
    const ticks = (r: { schema: Schema }) => r.schema.types.t_tarea?.ticks;
    const all = ok(tree(), { op: "set_ticks", type: "t_tarea", ticks: { all: false } });
    const look = ok(all.schema, { op: "set_ticks", type: "t_tarea", ticks: { look: "dim" } });
    expect(ticks(look)).toEqual({ all: false, look: "dim" });
    expect(ticks(ok(look.schema, look.inverse))).toEqual({ all: false });
    const none = ok(all.schema, { op: "set_ticks", type: "t_tarea", ticks: { all: null } });
    expect(none.schema.types.t_tarea).not.toHaveProperty("ticks");
    expect(ticks(ok(none.schema, none.inverse))).toEqual({ all: false });
    for (const bad of [{ look: "red" }, { all: "yes" }, { colour: true }])
      expect(
        applySchemaOp(tree(), {
          op: "set_ticks",
          type: "t_tarea",
          ticks: bad,
        } as unknown as SchemaOp).ok,
      ).toBe(false);
  });

  it("a daughter has her mother's fields, with the same ids, then her own; a change to the mother reaches the branch", () => {
    let s = tree();
    expect(ids(s, "t_tarea")).toEqual(["f_titulo<t_agenda", "f_fecha<t_agenda", "f_hecha"]);
    expect(ids(s, "t_urgente")).toEqual([
      "f_titulo<t_agenda",
      "f_fecha<t_agenda",
      "f_hecha<t_tarea",
    ]);
    expect(s.types.t_urgente?.titleField).toBe("f_titulo");
    s = ok(s, { op: "add_field", type: "t_agenda", field: field("f_lugar", "Lugar") }).schema;
    s = ok(s, {
      op: "rename_field",
      type: "t_agenda",
      field: "f_fecha",
      key: "dia",
      name: "Día",
      label: L,
    }).schema;
    expect(ids(s, "t_urgente")).toEqual([
      "f_titulo<t_agenda",
      "f_fecha<t_agenda",
      "f_lugar<t_agenda",
      "f_hecha<t_tarea",
    ]);
    expect(s.types.t_urgente?.fields.find((f) => f.id === "f_fecha")?.name).toBe("Día");
  });

  it("a field added to a mother that a daughter had of her own becomes hers; undone, the daughter has hers back", () => {
    const s = tree();
    const own = { ...field("f_lugar", "Lugar"), archived: true };
    const a = ok(s, { op: "add_field", type: "t_tarea", field: own }).schema;
    const b = ok(a, { op: "add_field", type: "t_agenda", field: field("f_lugar", "Lugar") });
    expect(ids(b.schema, "t_tarea")).toContain("f_lugar<t_agenda");
    const back = ok(b.schema, b.inverse).schema;
    expect(back.types.t_tarea?.fields.find((f) => f.id === "f_lugar")).toEqual(own);
    expect(back.types.t_agenda?.fields.some((f) => f.id === "f_lugar")).toBe(false);
    // And the daughter's own field is undone in its turn as it was made.
    expect(
      ok(back, {
        op: "remove_field",
        type: "t_tarea",
        field: "f_lugar",
      }).schema.types.t_tarea?.fields.map((f) => f.id),
    ).toEqual(s.types.t_tarea?.fields.map((f) => f.id));
  });

  it("an inherited field is changed only where it is defined; a name is used once in a branch", () => {
    const s = tree();
    const r = applySchemaOp(s, {
      op: "archive_field",
      type: "t_tarea",
      field: "f_fecha",
      archived: true,
    });
    expect(r.ok ? "" : r.error).toContain("inherited");
    const twice = applySchemaOp(s, {
      op: "add_field",
      type: "t_tarea",
      field: field("f_otra", "Fecha"),
    });
    expect(twice.ok ? "" : twice.error).toContain("already has a field called");
    // Adding to the mother a name a daughter already uses is refused too.
    const below = applySchemaOp(s, {
      op: "add_field",
      type: "t_agenda",
      field: field("f_h2", "Hecha"),
    });
    expect(below.ok).toBe(false);
    const gone = applySchemaOp(s, { op: "remove_type", type: "t_tarea" });
    expect(gone.ok ? "" : gone.error).toContain("collections inside");
    const loop = applySchemaOp(s, { op: "set_parent", type: "t_agenda", parent: "t_urgente" });
    expect(loop.ok ? "" : loop.error).toContain("own branch");
  });

  it("moving a collection keeps what the new mother does not give, archived, and the move is undone exactly", () => {
    const s = tree();
    const r = ok(s, { op: "set_parent", type: "t_tarea", parent: "t_proyectos" });
    // Fecha is the same id in both mothers: inherited again. Título is kept (the title, not archived), and with a
    // title of her own she does not take her new mother's (Nombre).
    expect(ids(r.schema, "t_tarea")).toEqual(["f_fecha<t_proyectos", "f_titulo", "f_hecha"]);
    expect(
      r.schema.types.t_tarea?.fields.find((f) => f.id === "f_titulo")?.archived,
    ).toBeUndefined();
    expect(ids(r.schema, "t_urgente")).toEqual([
      "f_fecha<t_proyectos",
      "f_titulo<t_tarea",
      "f_hecha<t_tarea",
    ]);
    const back = ok(r.schema, r.inverse);
    expect(shape(back.schema)).toEqual(shape(s));
    // To the root: everything inherited stays, as its own fields.
    const root = ok(s, { op: "set_parent", type: "t_urgente", parent: null });
    expect(ids(root.schema, "t_urgente")).toEqual(["f_titulo", "f_fecha", "f_hecha"]);
    expect(root.schema.types.t_urgente?.fields.find((f) => f.id === "f_fecha")?.archived).toBe(
      true,
    );
    expect(shape(ok(root.schema, root.inverse).schema)).toEqual(shape(s));
  });

  it("an existing collection goes inside a mother: fields with her ids become hers, a title of its own stays", () => {
    let s = ok(empty, {
      op: "create_type",
      type: type("t_cuentas", [field("f_titulo", "Título")]),
    }).schema;
    // Two collections made apart, one with the same title field (by id) and one with its own.
    s = ok(s, {
      op: "create_type",
      type: type("t_gastos", [
        field("f_titulo", "Título"),
        field("f_importe", "Importe", "number"),
      ]),
    }).schema;
    s = ok(s, {
      op: "create_type",
      type: type("t_reglas", [field("f_texto", "Texto"), field("f_nota", "Nota")]),
    }).schema;
    const a = ok(s, { op: "set_parent", type: "t_gastos", parent: "t_cuentas" });
    expect(ids(a.schema, "t_gastos")).toEqual(["f_titulo<t_cuentas", "f_importe"]);
    const b = ok(a.schema, { op: "set_parent", type: "t_reglas", parent: "t_cuentas" });
    expect(ids(b.schema, "t_reglas")).toEqual(["f_texto", "f_nota"]);
    expect(b.schema.types.t_reglas?.titleField).toBe("f_texto");
    // Both undone exactly.
    expect(shape(ok(ok(b.schema, b.inverse).schema, a.inverse).schema)).toEqual(shape(s));
    // The same id holding another kind of value is refused.
    const clash = ok(s, {
      op: "create_type",
      type: type("t_otra", [field("f_nombre", "Nombre"), field("f_titulo", "Título", "number")]),
    }).schema;
    const r = applySchemaOp(clash, { op: "set_parent", type: "t_otra", parent: "t_cuentas" });
    expect(r.ok ? "" : r.error).toContain("is a number here");
  });

  it("D-12: a collection inside one that moves gets back, undone, the field that became the new mother's, in its place", () => {
    let s = tree();
    s = ok(s, { op: "add_field", type: "t_proyectos", field: field("f_nivel", "Nivel") }).schema;
    s = ok(s, { op: "add_field", type: "t_urgente", field: field("f_nivel", "Nivel") }).schema;
    s = ok(s, { op: "add_field", type: "t_urgente", field: field("f_motivo", "Motivo") }).schema;
    const r = ok(s, { op: "set_parent", type: "t_tarea", parent: "t_proyectos" });
    expect(ids(r.schema, "t_urgente")).toContain("f_nivel<t_proyectos");
    expect(shape(ok(r.schema, r.inverse).schema)).toEqual(shape(s));
  });

  it("D-12: what keeps a column from being the new mother's is said, and a deleted one can take another id", () => {
    const whys = (mine: FieldDef, theirs: FieldDef) => {
      let s = tree();
      s = ok(s, { op: "add_field", type: "t_proyectos", field: theirs }).schema;
      s = ok(s, { op: "add_field", type: "t_urgente", field: mine }).schema;
      const moved = applySchemaOp(s, { op: "set_parent", type: "t_tarea", parent: "t_proyectos" });
      const said = joinClashes(s, "t_tarea", "t_proyectos").map((c) => `${c.at} ${c.why}`);
      expect(moved.ok).toBe(!said.length);
      return said;
    };
    const lugar = field("f_lugar", "Lugar");
    expect(whys(lugar, lugar)).toEqual([]);
    expect(whys(lugar, field("f_lugar", "Lugar", "number"))).toEqual(["t_urgente kind"]);
    expect(whys(lugar, field("f_lugar", "Sala"))).toEqual(["t_urgente name"]);
    expect(whys(lugar, field("f_sitio", "Lugar"))).toEqual(["t_urgente taken"]);
    expect(whys({ ...lugar, archived: true }, field("f_lugar", "Sala"))).toEqual([
      "t_urgente aside",
    ]);
    const s = ok(tree(), {
      op: "add_field",
      type: "t_tarea",
      field: { ...lugar, archived: true },
    }).schema;
    const to = { op: "set_field_id", type: "t_tarea", to: "f_lugar_2", key: "lugar_2" } as const;
    const r = ok(s, { ...to, field: "f_lugar" });
    expect(ids(r.schema, "t_urgente")).toContain("f_lugar_2<t_tarea");
    expect(shape(ok(r.schema, r.inverse).schema)).toEqual(shape(s));
    // One in use keeps its id.
    expect(applySchemaOp(s, { ...to, field: "f_hecha" }).ok).toBe(false);
  });

  it("D-12: moved inside one that goes by an instant, a collection with a day of its own keeps to its day", () => {
    let s = tree();
    s = ok(s, { op: "set_roles", type: "t_agenda", roles: { date: "f_fecha" } }).schema;
    s = ok(s, {
      op: "create_type",
      type: type("t_citas", [field("f_titulo", "Título"), field("f_inicio", "Inicio", "datetime")]),
    }).schema;
    s = ok(s, { op: "set_roles", type: "t_citas", roles: { start: "f_inicio" } }).schema;
    s = ok(s, { op: "set_parent", type: "t_agenda", parent: "t_citas" }).schema;
    expect(rolesOf(s, "t_citas")).toEqual({ start: "f_inicio" });
    expect(rolesOf(s, "t_agenda")).toEqual({ date: "f_fecha" });
    expect(rolesOf(s, "t_urgente")).toEqual({ date: "f_fecha" });
    // With its own day deleted, it goes by her instant.
    const gone = {
      op: "archive_field",
      type: "t_agenda",
      field: "f_fecha",
      archived: true,
    } as const;
    expect(rolesOf(ok(s, gone).schema, "t_agenda")).toEqual({ start: "f_inicio" });
  });
});

describe("a list with no options yet", () => {
  it("is made, takes its first option and goes back to none; a text column becomes one", () => {
    const run = (schema: Schema, op: SchemaOp) => {
      const r = applySchemaOp(schema, op);
      if (!r.ok) throw new Error(r.error);
      return r;
    };
    const optionsOf = (s: Schema, id: string) =>
      s.types.t_libro?.fields.find((f) => f.id === id)?.options;
    const field = (id: string, type: FieldType): FieldDef => ({
      id,
      key: id.slice(2),
      name: id,
      type,
      label: L,
      ...(type === "select" ? { options: [] } : {}),
    });
    const made = run(withLibro(), {
      op: "add_field",
      type: "t_libro",
      field: field("f_prioridad", "select"),
    });
    const alta = { id: "o_alta", name: "Alta", label: L };
    const first = run(made.schema, {
      op: "set_options",
      type: "t_libro",
      field: "f_prioridad",
      options: [alta],
    });
    expect(optionsOf(first.schema, "f_prioridad")).toEqual([alta]);
    // Its Undo leaves it with none, as it was.
    expect(optionsOf(run(first.schema, first.inverse).schema, "f_prioridad")).toEqual([]);
    const text = run(withLibro(), {
      op: "add_field",
      type: "t_libro",
      field: field("f_nota", "text"),
    });
    const turned = run(text.schema, {
      op: "change_field_type",
      type: "t_libro",
      field: "f_nota",
      to: "multiselect",
      options: [],
    });
    expect(optionsOf(turned.schema, "f_nota")).toEqual([]);
  });
});
