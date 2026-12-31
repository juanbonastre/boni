/**
 * A part of a collection with a level of its own (parts.ts, docs/datos.md §6.6): the store as somebody with a field or
 * some records hidden has it says nothing of them, what they may change of the rest, and what keeps those parts.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join as path } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { label, type SchemaOp, type TypeDef } from "@boni/entities";
import { afterEach, describe, expect, it } from "vitest";
import type { PartLevel } from "./levels.ts";
import { MIGRATIONS } from "./migrations.ts";
import { filterReads, type Part, partHolds } from "./parts.ts";
import { type OpMeta, openUserStore, StoreError, type UserStore } from "./store.ts";

const OWNER = label("user", "public", [{ kind: "turn", id: "t1" }]);
const hand: OpMeta = { actor: "user", device: "portatil" };
const bot: OpMeta = { actor: "agent", device: "lector", by: "mcp:lector", run: "mcp-1" };
const BOT = "mcp:lector";
const AUTO = "automation:a1";

const field = (id: string, type: TypeDef["fields"][number]["type"], more = {}) => ({
  id: `f_${id}`,
  key: id,
  name: id,
  type,
  label: OWNER,
  ...more,
});
const type = (id: string, fields: TypeDef["fields"], parent?: string): TypeDef => ({
  id: `t_${id}`,
  key: id,
  name: id,
  ...(parent ? { parent: `t_${parent}` } : {}),
  fields,
  titleField: "f_titulo",
  sensitivity: "personal",
  schemaVersion: 1,
  label: OWNER,
});
const w = (o: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(o).map(([f, value]) => [f, { value, label: OWNER }]));
const open: UserStore[] = [];
afterEach(() => {
  for (const s of open.splice(0)) s.close();
});

/** Notes and the notes inside them; people, some of them named by the notes. `at`: every store has the same clock. */
function seeded() {
  let at = Date.parse("2026-06-10T10:00:00Z");
  const s = openUserStore(":memory:", { now: () => ++at });
  open.push(s);
  const titulo = field("titulo", "text");
  const people = type("persona", [titulo, field("zona", "text")]);
  const notes = type("nota", [
    titulo,
    field("resumen", "text"),
    field("clave", "text"),
    field("estado", "select", { options: [{ id: "o1", name: "Uno", label: OWNER }] }),
    field("dia", "date"),
    field("gente", "relation", { relation: { target: "t_persona", many: true } }),
    field("jefe", "relation", { relation: { target: "t_persona", many: false } }),
  ]);
  const ops: SchemaOp[] = [people, notes, type("hija", [], "nota"), type("otra", [titulo])].map(
    (t) => ({ op: "create_type", type: t }),
  );
  for (const op of ops) s.applySchema(op, hand);
  s.create("t_persona", w({ f_titulo: "Ana", f_zona: "norte" }), hand, "p1");
  s.create("t_persona", w({ f_titulo: "Blas", f_zona: "sur" }), hand, "p2");
  return s;
}
const hideField = (s: UserStore, field: string, level: PartLevel = "none", actor = BOT) =>
  s.access.setPart({ actor, type: "t_nota", field, level }, "user:portatil");
const hideRows = (
  s: UserStore,
  type: string,
  f: string,
  value: string,
  level: PartLevel = "none",
) =>
  s.access.setPart(
    { actor: BOT, type, filter: [{ field: f, op: "is", value }], level },
    "user:portatil",
  );
const code = (f: () => unknown): string | null => {
  try {
    f();
    return null;
  } catch (e) {
    if (e instanceof StoreError) return e.code;
    throw e;
  }
};
const said = (f: () => unknown): unknown => {
  try {
    return f();
  } catch (e) {
    return (e as Error).message;
  }
};

/** All that a store's reader can ask of it, with words, values and ids of what is there and of what is not. */
function all(s: UserStore): unknown {
  const types = ["t_nota", "t_hija", "t_persona", "t_otra"];
  const words = ["secreto", "alfa", "nota", "Ana", "Blas", "norte", "sur", "texto", "x"];
  const ids = ["n1", "n2", "n3", "p1", "p2", "nadie"];
  const fields = ["f_titulo", "f_clave", "f_zona", "f_resumen", "f_gente", "$body"];
  return {
    schema: s.schema(),
    lists: types.map((t) => [s.list(t, { deep: true }), s.entities(t), s.count(t), s.stamp(t)]),
    trash: types.map((t) => s.list(t, { includeDeleted: true })),
    get: ids.map((id) => [s.get(id), s.linksTo(id), [...s.typesOf([id])]]),
    log: ids.map((id) => s.log({ target: id }).map(({ seq: _, ...r }) => r)),
    search: words.map((x) => [
      s.search(x),
      s.search(x, { in: "title" }),
      s.search(x, { limit: 1 }),
    ]),
    byType: words.map((x) => types.map((type) => s.search(x, { type }))),
    title: words.map((x) => s.findByTitle(x)),
    value: words.flatMap((x) => fields.map((f) => s.findByValue(f, x))),
    misfit: fields.flatMap((f) => ids.map((id) => s.misfit("t_nota", f, [id]))),
    changes: s
      .changes({ after: 0, limit: 1000 })
      .changes.map(({ seq: _, ...c }) => ({ ...c, fields: [...c.fields].sort() })),
    page: s.logPage(0, 1000).map(({ seq: _, ...r }) => r),
    recent: s.recentOps(1000).map(({ seq: _, ...r }) => r),
  };
}

describe("a field of a collection", () => {
  it("D-100: a hidden field is nowhere in what its actor reads, whatever it holds", () => {
    const make = (clave: string | null, text: string) => {
      const s = seeded();
      hideField(s, "f_clave");
      hideField(s, "$body");
      s.create(
        "t_nota",
        w({ f_titulo: "nota uno", f_resumen: "alfa", f_clave: clave, $body: text }),
        hand,
        "n1",
      );
      s.create("t_hija", w({ f_titulo: "hija", f_clave: clave, $body: text }), hand, "n2");
      s.update("n1", w({ f_clave: clave && `${clave} otra vez` }), hand);
      return s;
    };
    const one = make("secreto", "texto alfa secreto");
    const two = make(null, "x");
    expect(all(one.access.as([BOT]))).toEqual(all(two.access.as([BOT])));
    // The owner's own store, and one nobody limited, have it all.
    expect(one.search("secreto")).toEqual(expect.arrayContaining(["n1", "n2"]));
    expect(one.access.as(["mcp:otro"])).toBe(one);
    // Both halves of an automation an assistant calls: the least of the two (DT-21).
    expect(one.access.as([AUTO, BOT]).get("n1")?.entity.values.f_clave).toBeUndefined();
  });

  it("D-100: a hidden field is no field to write, and the rest of the record is written as before", () => {
    const s = seeded();
    s.create("t_nota", w({ f_titulo: "uno", f_clave: "secreto" }), hand, "n1");
    hideField(s, "f_clave");
    const mine = s.access.as([BOT]);
    const none = said(() => mine.update("n1", w({ f_nada: 1 }), bot));
    const hidden = said(() => mine.update("n1", w({ f_clave: "x" }), bot));
    expect(String(hidden)).toBe(String(none).replace("f_nada", "f_clave"));
    expect(mine.update("n1", w({ f_resumen: "sí" }), bot).entity.values).toEqual({
      f_titulo: "uno",
      f_resumen: "sí",
    });
    expect(s.get("n1")?.entity.values.f_clave).toBe("secreto");
    // By whatever way, the store's own floor holds.
    expect(code(() => s.update("n1", w({ f_clave: "x" }), bot))).toBe("forbidden");
    expect(code(() => s.create("t_nota", w({ f_titulo: "a", f_clave: "x" }), bot))).toBe(
      "forbidden",
    );
  });

  it("D-100: of the last changes, one of hidden fields alone is not among them, and the others are", () => {
    const s = seeded();
    s.create("t_nota", w({ f_titulo: "uno" }), hand, "n1");
    hideField(s, "f_clave");
    const from = s.version();
    for (const o of [{ f_clave: "a" }, { f_resumen: "b" }, { f_estado: "o1" }, { f_clave: "c" }])
      s.update("n1", w(o), hand);
    const seqs = (x: UserStore) => x.recentOps(10, from).map((op) => op.seq - from);
    expect(seqs(s).sort()).toEqual([1, 2, 3, 4]);
    expect(seqs(s.access.as([BOT])).sort()).toEqual([2, 3]);
  });

  it("D-100: a write is not told that a hidden field changed since it read the record", () => {
    const s = seeded();
    const { version } = s.create("t_nota", w({ f_titulo: "uno" }), hand, "n1").entity;
    hideField(s, "f_clave");
    s.update("n1", w({ f_clave: "secreto", f_estado: "o1" }), hand);
    const done = s.access.as([BOT]).merge("n1", w({ f_resumen: "sí" }), bot, { version });
    expect(done.unseen).toEqual(["f_estado"]);
  });

  it("D-100: a field only read, or changed by asking, is not written; accepted by the owner, it is", () => {
    const s = seeded();
    s.create("t_nota", w({ f_titulo: "uno", f_clave: "a" }), hand, "n1");
    for (const level of ["read", "propose"] as const) {
      hideField(s, "f_clave", level);
      const mine = s.access.as([BOT]);
      expect(mine.get("n1")?.entity.values.f_clave).toBe("a");
      expect(code(() => mine.update("n1", w({ f_clave: "b" }), bot))).toBe("forbidden");
      expect(s.access.reach([BOT], "t_nota", { id: "n1", writes: { f_clave: "b" } })).toBe(level);
      expect(s.access.reach([BOT], "t_nota", { id: "n1", writes: { f_resumen: "b" } })).toBe(
        "write",
      );
    }
    expect(code(() => s.update("n1", w({ f_clave: "b" }), { ...bot, accepted: true }))).toBeNull();
    // Setting the same field again changes its one row; taking it away leaves things as they were.
    expect(s.access.parts()).toHaveLength(1);
    s.access.removePart(s.access.parts()[0]?.id as string);
    expect(s.access.limited([BOT])).toBe(false);
  });

  it("D-100: who has a part limited does not change the collection's columns, nor a hidden list's options", () => {
    const s = seeded();
    hideField(s, "f_estado");
    const add: SchemaOp = { op: "add_field", type: "t_nota", field: field("mas", "text") };
    expect(code(() => s.applySchema(add, bot))).toBe("forbidden");
    const options: SchemaOp = {
      op: "set_options",
      type: "t_nota",
      field: "f_estado",
      options: [
        { id: "o1", name: "Uno", label: OWNER },
        { id: "o2", name: "Dos", label: OWNER },
      ],
    };
    expect(code(() => s.applySchema(options, bot))).toBe("forbidden");
    expect(code(() => s.applySchema(add, hand))).toBeNull();
  });
});

describe("the records a filter matches", () => {
  it("D-100: a hidden record is nowhere in what its actor reads, whatever it holds or names", () => {
    const make = (more: boolean) => {
      const s = seeded();
      hideRows(s, "t_nota", "f_resumen", "privado");
      hideRows(s, "t_persona", "f_zona", "sur");
      s.create(
        "t_nota",
        w({
          f_titulo: "nota uno",
          f_gente: more ? ["p2", "p1"] : ["p1"],
          f_jefe: more ? "p2" : null,
        }),
        hand,
        "n1",
      );
      if (more) {
        const v = { f_titulo: "nota secreto alfa", f_resumen: "privado", f_gente: ["p1"] };
        s.create("t_nota", w(v), hand, "n2");
        s.create("t_hija", w({ ...v, $body: "texto" }), hand, "n3");
        s.remove("n3", hand);
      }
      return s;
    };
    const [one, two] = [make(true), make(false)];
    const strip = (x: unknown) =>
      JSON.stringify(x, (k, v) => (k === "updated" || k === "at" ? 0 : v));
    expect(strip(all(one.access.as([BOT])))).toBe(strip(all(two.access.as([BOT]))));
    const told = one.access.as([BOT]).get("n1");
    expect(told?.entity.values).toEqual({ f_titulo: "nota uno", f_gente: ["p1"] });
    // By its label either: a link to one that is hidden is as one never written, also in the log.
    expect(Object.keys(told?.labels ?? {}).sort()).toEqual(["f_gente", "f_titulo"]);
    const made = one.access.as([BOT]).log({ target: "n1" }).at(-1)?.after as { labels: object };
    expect(Object.keys(made.labels).sort()).toEqual(["f_gente", "f_titulo"]);
  });

  it("D-100: a hidden record is not there to write, to name, to throw away nor to make", () => {
    const s = seeded();
    s.create("t_nota", w({ f_titulo: "uno", f_gente: ["p1", "p2"] }), hand, "n1");
    s.create("t_nota", w({ f_titulo: "dos", f_resumen: "privado" }), hand, "n2");
    hideRows(s, "t_nota", "f_resumen", "privado");
    hideRows(s, "t_persona", "f_zona", "sur");
    const mine = s.access.as([BOT]);
    for (const id of ["n2", "nadie"]) {
      expect(code(() => mine.update(id, w({ f_titulo: "x" }), bot))).toBe("not-found");
      expect(code(() => mine.merge(id, w({ f_titulo: "x" }), bot, { version: 1 }))).toBe(
        "not-found",
      );
      expect(code(() => mine.remove(id, bot))).toBe("not-found");
    }
    const naming = (id: string) => said(() => mine.update("n1", w({ f_jefe: id }), bot));
    expect(String(naming("p2")).replace("p2", "nadie")).toBe(naming("nadie"));
    expect(code(() => mine.update("n1", w({ f_resumen: "privado" }), bot))).toBe("forbidden");
    expect(code(() => mine.create("t_nota", w({ f_resumen: "privado" }), bot))).toBe("forbidden");
    // One it does see is named as anybody would.
    expect(mine.update("n1", w({ f_jefe: "p1" }), bot).entity.values.f_jefe).toBe("p1");
    // What it does not see of a list stays in it.
    mine.update("n1", w({ f_gente: [] }), bot);
    expect(s.get("n1")?.entity.values.f_gente).toEqual(["p2"]);
    expect(code(() => s.update("n2", w({ f_titulo: "x" }), bot))).toBe("forbidden");
    expect(code(() => s.remove("n2", bot))).toBe("forbidden");
  });

  it("D-100: records only read are read whole, and changed neither into nor out of that part", () => {
    const s = seeded();
    s.create("t_nota", w({ f_titulo: "uno", f_resumen: "cerrado" }), hand, "n1");
    s.create("t_nota", w({ f_titulo: "dos" }), hand, "n2");
    hideRows(s, "t_nota", "f_resumen", "cerrado", "read");
    const mine = s.access.as([BOT]);
    expect(mine.list("t_nota").map((x) => x.entity.id)).toEqual(["n1", "n2"]);
    expect(code(() => mine.update("n1", w({ f_resumen: null }), bot))).toBe("forbidden");
    expect(code(() => mine.update("n2", w({ f_resumen: "cerrado" }), bot))).toBe("forbidden");
    expect(code(() => mine.update("n2", w({ f_resumen: "abierto" }), bot))).toBeNull();
  });

  it("D-100: a filter by day goes by today, and one whose column is gone closes every record", () => {
    const s = seeded();
    s.create("t_nota", w({ f_titulo: "hoy", f_dia: "2026-06-10" }), hand, "n1");
    s.create("t_nota", w({ f_titulo: "ayer", f_dia: "2026-06-09" }), hand, "n2");
    s.access.setPart(
      {
        actor: BOT,
        type: "t_nota",
        filter: [{ field: "f_dia", op: "is", value: "today" }],
        level: "none",
      },
      "user:portatil",
    );
    const mine = s.access.as([BOT]);
    expect(mine.list("t_nota").map((x) => x.entity.id)).toEqual(["n2"]);
    s.applySchema({ op: "remove_field", type: "t_nota", field: "f_dia" }, hand);
    expect(mine.list("t_nota")).toEqual([]);
  });

  it("D-100: a models' rule from a server before its columns' kinds were kept gets them when the store opens, and one that already read nothing says so", () => {
    const dir = mkdtempSync(path(tmpdir(), "boni-rules-"));
    const file = path(dir, "store.db");
    try {
      const s = openUserStore(file);
      const estado = field("estado", "text");
      const nota = type("nota", [field("titulo", "text"), estado]);
      s.applySchema({ op: "create_type", type: nota }, hand);
      // «o_gone», «e_gone»: what it asked for when the column was a list, or linked.
      for (const value of ["Uno", "o_gone", "e_gone"])
        s.setAiRule(
          {
            type: "t_nota",
            filter: [{ field: "f_estado", op: "is", value }],
            level: "restricted",
          },
          "portatil",
        );
      // Asked while the column was one of figures: nothing kept it, but a text is never «more than».
      const more = [{ field: "f_estado", op: "gt", value: 300 }];
      s.setAiRule({ type: "t_nota", filter: more, level: "restricted" }, "portatil");
      s.close();
      const db = new DatabaseSync(file);
      db.exec(
        `ALTER TABLE ai_rules DROP COLUMN kinds; PRAGMA user_version = ${MIGRATIONS.findIndex((m) => String(m).includes("ADD COLUMN kinds"))}`,
      );
      db.close();
      const again = openUserStore(file);
      const def = again.schema().types.t_nota;
      const reads = again
        .aiRules()
        .map((r) => `${r.kinds?.f_estado} ${filterReads(r.filter, r.kinds, def)}`);
      again.close();
      expect(reads.sort()).toEqual(["relation false", "select false", "text false", "text true"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("D-100: a filter whose column was made another kind, or lost the option it asks for, holds for every record until he sets it again", () => {
    const s = seeded();
    s.create("t_nota", w({ f_titulo: "suya", f_estado: "o1" }), hand, "n1");
    s.create("t_nota", w({ f_titulo: "otra" }), hand, "n2");
    const id = hideRows(s, "t_nota", "f_estado", "o1");
    const mine = s.access.as([BOT]);
    const seen = () => mine.list("t_nota").map((x) => x.entity.id);
    const part = () => s.access.parts().find((p) => p.id === id) as Part;
    const holds = () => partHolds(part(), s.schema().types.t_nota, new Set());
    expect([seen(), holds()]).toEqual([["n2"], "match"]);
    // Its values are the options' names from now on, which the filter does not know.
    const to = { op: "change_field_type", type: "t_nota", field: "f_estado", to: "text" } as const;
    const first = s.applySchema(to, hand);
    expect([seen(), holds()]).toEqual([[], "unread"]);
    // A copy of it, and one brought from an export, are as closed.
    s.access.copyGrants(BOT, "mcp:otro", "user:portatil");
    expect(s.access.as(["mcp:otro"]).list("t_nota")).toEqual([]);
    const { kinds, filter } = part();
    const brought = { actor: "mcp:tres", type: "t_nota", level: "none", filter, kinds } as never;
    s.access.setPart(brought, "import");
    expect(s.access.as(["mcp:tres"]).list("t_nota")).toEqual([]);
    // Undone, so is the part; done again and made a list by hand, its values may be others: it stays.
    s.undo(first, hand);
    expect([seen(), holds()]).toEqual([["n2"], "match"]);
    const again = s.applySchema(to, hand);
    const uno = [{ id: "o1", name: "Uno", label: OWNER }];
    const back = s.applySchema({ ...to, to: "select", options: uno }, hand);
    expect([seen(), holds()]).toEqual([[], "unread"]);
    s.undo(back, hand);
    s.undo(again, hand);
    expect([seen(), holds()]).toEqual([["n2"], "match"]);
    const options = [{ id: "o2", name: "Dos", label: OWNER }];
    s.applySchema({ op: "set_options", type: "t_nota", field: "f_estado", options }, hand);
    expect([seen(), holds()]).toEqual([[], "unread"]);
    s.access.setPart(
      {
        id,
        actor: BOT,
        type: "t_nota",
        filter: [{ field: "f_estado", op: "is", value: "o2" }],
        level: "none",
      },
      "user:portatil",
    );
    expect([seen(), holds()]).toEqual([["n1", "n2"], "match"]);
  });

  it("D-100: which records refuse a change does not tell what a hidden field holds in them", () => {
    const s = seeded();
    s.create("t_nota", w({ f_titulo: "uno", f_clave: "secreto" }), hand, "n1");
    s.create("t_nota", w({ f_titulo: "dos", f_clave: "nada" }), hand, "n2");
    hideRows(s, "t_nota", "f_clave", "secreto", "read");
    const mine = s.access.as([BOT]);
    const write = () =>
      ["n1", "n2"].map((n) => code(() => mine.update(n, w({ f_resumen: "x" }), bot)));
    expect(write()).toEqual(["forbidden", null]);
    hideField(s, "f_clave");
    expect(write()).toEqual(["forbidden", "forbidden"]);
    // Nor which of them link to a hidden record.
    const links = seeded();
    links.create("t_nota", w({ f_titulo: "uno", f_jefe: "p2" }), hand, "n1");
    links.create("t_nota", w({ f_titulo: "dos", f_jefe: "p1" }), hand, "n2");
    hideRows(links, "t_nota", "f_jefe", "p2", "read");
    const his = links.access.as([BOT]);
    const change = () =>
      ["n1", "n2"].map((n) => code(() => his.update(n, w({ f_resumen: "x" }), bot)));
    expect(change()).toEqual(["forbidden", null]);
    hideRows(links, "t_persona", "f_zona", "sur");
    expect(change()).toEqual(["forbidden", "forbidden"]);
    // What is hidden stays hidden by the same filter: it says nothing of the others.
    hideRows(s, "t_nota", "f_clave", "secreto");
    expect(mine.list("t_nota").map((x) => x.entity.id)).toEqual(["n2"]);
  });
});

describe("what keeps the parts", () => {
  it("D-100: a record is not moved to a collection where its parts do not hold; to a daughter, it is", () => {
    const s = seeded();
    s.create("t_nota", w({ f_titulo: "uno", f_clave: "a" }), hand, "n1");
    hideField(s, "f_clave");
    expect(code(() => s.retype("n1", "t_otra", bot))).toBe("forbidden");
    expect(code(() => s.retype("n1", "t_hija", bot))).toBeNull();
    expect(s.access.as([BOT]).get("n1")?.entity.values).toEqual({ f_titulo: "uno" });
  });

  it("D-100: a collection taken out of a limited one stays as limited, for the models too", () => {
    const s = seeded();
    s.create("t_hija", w({ f_titulo: "uno", f_clave: "a", f_resumen: "privado" }), hand, "n1");
    s.create("t_hija", w({ f_titulo: "dos", f_clave: "a" }), hand, "n2");
    hideField(s, "f_clave");
    hideRows(s, "t_nota", "f_resumen", "privado");
    s.access.setGrant(AUTO, "t_nota", "read", "user:portatil");
    s.access.setGrant(AUTO, "t_hija", "propose", "user:portatil");
    s.setAiAccess("t_nota", "restricted", "user:portatil");
    const seen = () =>
      s.access
        .as([BOT])
        .list("t_hija")
        .map((x) => x.entity);
    const before = seen();
    expect(before.map((e) => e.id)).toEqual(["n2"]);
    s.applySchema({ op: "set_parent", type: "t_hija", parent: null }, hand);
    // The column its filter asks for stays with the mother, and in this one's trash: the part holds for every record.
    expect(seen()).toEqual([]);
    const rows = s.access.parts().find((p) => p.type === "t_hija" && p.filter);
    s.access.removePart(rows?.id as string);
    expect(seen().find((e) => e.id === "n2")).toEqual(before[0]);
    expect(seen().every((e) => !("f_clave" in e.values))).toBe(true);
    expect(s.access.granted([AUTO], "t_hija")).toBe("read");
    expect(s.aiAccess().t_hija).toBe("restricted");
  });

  it("D-100: a part is only of whom can be limited, in a collection of his, with a field or a filter it has", () => {
    const s = seeded();
    const set = (o: object) =>
      code(() =>
        s.access.setPart(
          { actor: BOT, type: "t_nota", field: "f_clave", level: "none", ...o } as never,
          "user:portatil",
        ),
      );
    expect(set({ actor: "user" })).toBe("invalid");
    expect(set({ actor: "agent" })).toBe("invalid");
    expect(set({ type: "t_nada" })).toBe("not-found");
    expect(set({ field: "f_nada" })).toBe("not-found");
    expect(set({ field: "f_titulo" })).toBe("invalid");
    expect(set({ level: "know" })).toBe("invalid");
    expect(set({ filter: [] })).toBe("invalid");
    expect(set({ field: null, filter: [] })).toBe("invalid");
    expect(set({ field: null, filter: [{ field: "f_nada", op: "is", value: "x" }] })).toBe(
      "not-found",
    );
    expect(s.access.parts()).toEqual([]);
    expect(set({ field: "f_titulo", level: "read" })).toBeNull();
    expect(set({ id: "g-otro" })).toBe("not-found");
  });

  it("D-100: a copy of an actor's levels is as closed as the one it is of", () => {
    const s = seeded();
    s.access.setGrant(BOT, "t_otra", "none", "user:portatil");
    hideField(s, "f_clave");
    hideRows(s, "t_nota", "f_resumen", "privado", "read");
    s.access.copyGrants(BOT, AUTO, "user:portatil");
    const of = (actor: string) =>
      s.access.permissions().flatMap(({ actor: a, ...p }) => (a === actor ? [p] : []));
    expect(of(AUTO)).toEqual(of(BOT));
    expect(of(AUTO)).toHaveLength(3);
  });
});
