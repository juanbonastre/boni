/** A collection shared with another account's person (access.ts `Share`, docs/datos.md §12.3): what is closed, and stays so. */
import { type FieldDef, label, type TypeDef } from "@boni/entities";
import { afterEach, describe, expect, it } from "vitest";
import { guestActor } from "./access.ts";
import { type SeriesDef, seriesScope } from "./observations.ts";
import { type OpMeta, openUserStore, StoreError, type UserStore } from "./store.ts";

const OWNER = label("user", "public", [{ kind: "turn", id: "t1" }]);
const HERS = label("external", "personal", [{ kind: "account", id: "2" }]);
const hand: OpMeta = { actor: "user", device: "portatil" };
const GUEST = guestActor(2);
const guest: OpMeta = { actor: "user", by: GUEST };
const BY = "user:portatil";

const field = (id: string, type: FieldDef["type"], more: Partial<FieldDef> = {}): FieldDef => ({
  id: `f_${id}`,
  key: id,
  name: id,
  type,
  label: OWNER,
  ...more,
});
const type = (id: string, more: Partial<TypeDef> = {}): TypeDef => ({
  id: `t_${id}`,
  key: id,
  name: id,
  fields: [field("t", "text"), field("n", "number"), field("nota", "text")],
  titleField: "f_t",
  sensitivity: "personal",
  schemaVersion: 1,
  label: OWNER,
  ...more,
});
const w = (o: Record<string, unknown>, l = OWNER) =>
  Object.fromEntries(Object.entries(o).map(([k, value]) => [k, { value, label: l }])) as never;
const open: UserStore[] = [];
afterEach(() => {
  for (const s of open.splice(0)) s.close();
});
/** «compra», with one inside it and a link to «otra», which nobody shares. */
function seeded() {
  let at = 1_000;
  const s = openUserStore(":memory:", { now: () => ++at });
  open.push(s);
  s.applySchema({ op: "create_type", type: type("otra") }, hand);
  const link = field("de", "relation", { relation: { target: "t_otra", many: false } });
  const compra = type("compra");
  compra.fields.push(link, field("foto", "file"));
  s.applySchema({ op: "create_type", type: compra }, hand);
  s.applySchema(
    { op: "create_type", type: type("dentro", { parent: "t_compra", fields: [] }) },
    hand,
  );
  const otra = s.create("t_otra", w({ f_t: "secreto" }), hand).entity.id;
  const pan = s.create(
    "t_compra",
    w({ f_t: "Pan", f_n: 2, f_nota: "sin sal", f_de: otra, $body: "de la esquina" }),
    hand,
  ).entity.id;
  const sub = s.create("t_dentro", w({ f_t: "Hija" }), hand).entity.id;
  return { s, otra, pan, sub };
}
const share = (
  s: UserStore,
  fields = ["f_t", "f_n"],
  level: "read" | "propose" | "write" = "write",
) => s.access.share(GUEST, "t_compra", { level, fields }, BY);
const code = (f: () => unknown): string | null => {
  try {
    f();
    return null;
  } catch (e) {
    if (e instanceof StoreError) return e.code;
    throw e;
  }
};
const shown = (s: UserStore) =>
  s.access
    .as([GUEST])
    .schema()
    .types.t_compra?.fields.map((f) => f.id);
const LEVEL = (s: UserStore, t: string) => s.access.level([GUEST], t);

describe("a shared collection (D-139)", () => {
  it("D-139: with no row a guest reaches nothing, unlike anybody else", () => {
    const { s, pan } = seeded();
    for (const t of ["t_compra", "t_otra", "t_dentro"]) expect(LEVEL(s, t)).toBe("none");
    expect(s.access.limited([GUEST])).toBe(true);
    expect(s.access.as([GUEST]).aiFloor()).toMatchObject({ t_compra: "restricted" });
    expect(code(() => s.create("t_compra", w({ f_t: "x" }, HERS), guest))).toBe("forbidden");
    expect(code(() => s.update(pan, w({ f_t: "x" }, HERS), guest))).toBe("forbidden");
    expect(code(() => s.remove(pan, guest))).toBe("forbidden");
    // The rest go on as they were.
    expect(s.access.level(["mcp:lector"], "t_compra")).toBe("admin");
  });

  it("D-139: shared, it is that collection alone: not the one inside it, nor its columns, nor moving things out", () => {
    const { s, pan, sub } = seeded();
    share(s);
    expect(LEVEL(s, "t_compra")).toBe("write");
    expect(LEVEL(s, "t_dentro")).toBe("none");
    expect(LEVEL(s, "t_otra")).toBe("none");
    expect(code(() => s.update(pan, w({ f_n: 3 }, HERS), guest))).toBe(null);
    expect(code(() => s.update(sub, w({ f_t: "x" }, HERS), guest))).toBe("forbidden");
    expect(code(() => s.create("t_dentro", w({ f_t: "x" }, HERS), guest))).toBe("forbidden");
    expect(
      code(() =>
        s.applySchema({ op: "add_field", type: "t_compra", field: field("z", "text") }, guest),
      ),
    ).toBe("forbidden");
    s.access.share(GUEST, "t_dentro", { level: "read", fields: [] }, BY);
    expect(code(() => s.retype(pan, "t_dentro", guest))).toBe("forbidden");
    expect(s.get(pan)?.entity.type).toBe("t_compra");
  });

  it("D-139, DT-32: only the fields named are there; a link, a file and the text not named are not", () => {
    const { s, pan } = seeded();
    share(s);
    const theirs = s.access.as([GUEST]);
    expect(theirs.schema().types.t_compra?.fields.map((f) => f.id)).toEqual(["f_t", "f_n"]);
    const e = theirs.get(pan)?.entity;
    expect(e?.values).toEqual({ f_t: "Pan", f_n: 2 });
    expect(e?.body).toBeUndefined();
    expect(theirs.search("esquina")).toEqual([]);
    expect(theirs.search("sal")).toEqual([]);
    expect(code(() => s.update(pan, w({ f_nota: "x" }, HERS), guest))).toBe("forbidden");
    expect(code(() => s.update(pan, w({ $body: "x" }, HERS), guest))).toBe("forbidden");
    for (const f of ["f_de", "f_foto", "f_nada"])
      expect(code(() => share(s, ["f_t", f]))).toBe("invalid");
    share(s, ["$body"]);
    expect(s.access.as([GUEST]).get(pan)?.entity).toMatchObject({
      values: { f_t: "Pan" },
      body: "de la esquina",
    });
  });

  it("D-139: a column made, or made another kind, after it was shared is hidden until he shows it", () => {
    const { s, otra, pan } = seeded();
    share(s, ["f_t", "f_n", "f_nota"]);
    const seen = () =>
      s.access
        .as([GUEST])
        .schema()
        .types.t_compra?.fields.map((f) => f.id);
    s.applySchema({ op: "add_field", type: "t_compra", field: field("precio", "number") }, hand);
    expect(seen()).toEqual(["f_t", "f_n", "f_nota"]);
    // A link made text holds the other record's title.
    s.applySchema({ op: "change_field_type", type: "t_compra", field: "f_de", to: "text" }, hand);
    expect(seen()).toEqual(["f_t", "f_n", "f_nota"]);
    // One he showed, made a link and then text again, does not come back with a title of what is not shared.
    s.applySchema(
      {
        op: "change_field_type",
        type: "t_compra",
        field: "f_nota",
        to: "relation",
        relation: { target: "t_otra", many: false },
      } as never,
      hand,
    );
    s.update(pan, w({ f_nota: otra }), hand);
    s.applySchema({ op: "change_field_type", type: "t_compra", field: "f_nota", to: "text" }, hand);
    expect(seen()).toEqual(["f_t", "f_n"]);
    // One in the trash is not shown; back from it, it is as it was.
    const archive = (archived: boolean) =>
      s.applySchema({ op: "archive_field", type: "t_compra", field: "f_n", archived }, hand);
    archive(true);
    expect(seen()).toEqual(["f_t"]);
    archive(false);
    expect(seen()).toEqual(["f_t", "f_n"]);
  });

  it("D-139: a collection or a column made again with the name of one that went is not the one he shared", () => {
    const { s } = seeded();
    const made = { op: "create_type", type: type("diario") } as const;
    s.applySchema(made, hand);
    s.access.share(GUEST, "t_diario", { level: "write", fields: ["f_n"] }, BY);
    const undo = s.log({ target: "t_diario" }).at(-1)?.seq as number;
    s.undo(undo, hand);
    s.applySchema(made, hand);
    expect(LEVEL(s, "t_diario")).toBe("none");
    expect(s.access.shares()).toEqual([]);
    // A column that was taken back, and one of that name since.
    const at = s.applySchema(
      { op: "add_field", type: "t_compra", field: field("precio", "number") },
      hand,
    );
    share(s, ["f_n", "f_precio"]);
    s.undo(at, hand);
    s.applySchema({ op: "add_field", type: "t_compra", field: field("precio", "text") }, hand);
    expect(shown(s)).toEqual(["f_t", "f_n"]);
  });

  it("D-139: put inside another, what he showed is followed by its column, never taken by the mother's of that name", () => {
    const { s, pan } = seeded();
    share(s, ["f_n", "f_nota"]);
    const mother = type("madre", { fields: [field("t", "text"), field("n", "text")] });
    s.applySchema({ op: "create_type", type: mother }, hand);
    s.applySchema({ op: "archive_field", type: "t_compra", field: "f_n", archived: true }, hand);
    s.moveType("t_compra", "t_madre", hand);
    s.update(pan, w({ f_n: "secreto" }), hand);
    expect(LEVEL(s, "t_compra")).toBe("write");
    expect(s.access.as([GUEST]).get(pan)?.entity.values).toEqual({ f_t: "Pan", f_nota: "sin sal" });
    // His own, in the trash under its new id, is the one he showed.
    const own = s.schema().types.t_compra?.fields.find((f) => f.archived && !f.from);
    expect(s.access.shares()).toMatchObject([{ fields: ["f_t", own?.id, "f_nota"] }]);
  });

  it("D-139: with one inside it shared too, each shows its own columns", () => {
    const { s, sub } = seeded();
    share(s, ["f_n"], "read");
    s.update(sub, w({ f_nota: "la hija", $body: "su texto" }), hand);
    s.access.share(GUEST, "t_dentro", { level: "read", fields: ["f_nota", "$body"] }, BY);
    expect(s.access.as([GUEST]).get(sub)?.entity).toMatchObject({
      values: { f_t: "Hija", f_nota: "la hija" },
      body: "su texto",
    });
  });

  it("D-139: each time it is shared or changed it has another key, and a change of its columns leaves it", () => {
    const { s } = seeded();
    const [a, b] = [share(s), share(s)];
    expect(a).not.toBe(b);
    s.applySchema({ op: "remove_field", type: "t_compra", field: "f_n" }, hand);
    expect(s.access.shares()).toMatchObject([{ key: b, fields: ["f_t"] }]);
  });

  it("D-139: taken back, or with the collection in the trash, it closes at once", () => {
    const { s, pan } = seeded();
    share(s);
    s.applySchema({ op: "archive_type", type: "t_compra", archived: true }, hand);
    expect(LEVEL(s, "t_compra")).toBe("none");
    s.applySchema({ op: "archive_type", type: "t_compra", archived: false }, hand);
    expect(LEVEL(s, "t_compra")).toBe("write");
    s.access.share(GUEST, "t_compra", null, BY);
    expect(LEVEL(s, "t_compra")).toBe("none");
    expect(s.access.shares()).toEqual([]);
    expect(code(() => s.update(pan, w({ f_n: 3 }, HERS), guest))).toBe("forbidden");
  });

  it("D-139, DT-33: no series is shared, and neither moving a collection, nor a copy of permissions, nor the levels of the rest opens one to a guest", () => {
    const { s } = seeded();
    share(s);
    s.applySchema({ op: "set_parent", type: "t_dentro", parent: null }, hand);
    expect(s.access.shares().map((x) => x.type)).toEqual(["t_compra"]);
    const def = {
      ...{ name: "Pasos", kind: "steps", columns: [{ id: "n", name: "Pasos", type: "number" }] },
      ...{ roles: {}, source: "user:movil", integrity: "own", sensitivity: "sensitive" },
      ...{ thirdParty: false, keepMonths: null, places: [] },
    } as unknown as SeriesDef;
    s.observations.open("pasos", def, "visible");
    const steps = seriesScope("pasos");
    expect(code(() => s.access.share(GUEST, steps, { level: "read", fields: [] }, BY))).toBe(
      "not-found",
    );
    expect(LEVEL(s, steps)).toBe("none");
    s.access.copyGrants(GUEST, "automation:a1", BY);
    expect(s.access.grants()).toEqual([]);
    expect(code(() => s.access.setGrant(GUEST, "t_otra", "write", BY))).toBe("invalid");
    expect(
      code(() =>
        s.access.setPart({ actor: GUEST, type: "t_otra", field: "f_n", level: "read" }, BY),
      ),
    ).toBe("invalid");
    for (const level of ["none", "know", "admin"] as never[])
      expect(code(() => share(s, ["f_t"], level))).toBe("invalid");
  });

  it("DT-57: what a guest writes is a person's, cited as theirs, and is undone as anybody's", () => {
    const { s, pan } = seeded();
    share(s);
    s.update(pan, w({ f_n: 9 }, HERS), guest);
    expect(s.access.actorsOf([s.version()]).get(s.version())).toBe(GUEST);
    expect(s.access.actors().find((a) => a.id === GUEST)).toMatchObject({
      kind: "guest",
      owner: null,
    });
    expect(s.get(pan)?.labels.f_n?.integrity).toBe("external");
    expect(s.writersSince(pan, "f_n", (v) => v === 2)).toMatchObject([{ by: GUEST, person: true }]);
    expect(s.undoBy(GUEST, 0, hand)).toMatchObject({ changes: 1, kept: [] });
    expect(s.get(pan)?.entity.values.f_n).toBe(2);
  });
});
