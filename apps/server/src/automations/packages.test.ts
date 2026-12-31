import { ensureSystemTypes } from "@boni/agent";
import {
  type Automation,
  type AutomationPackage,
  CALL_TYPE,
  type FunctionDoc,
  newConnection,
  PACKAGE_FORMAT,
  START_FROM,
} from "@boni/automations";
import { label } from "@boni/entities";
import { openUserStore, type UserStore } from "@boni/store";
import { type PageSpec, SYS } from "@boni/views";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { accessList } from "../accessList.ts";
import { runAction, serverRegistry } from "../actions.ts";
import { automationsCollection } from "../automationsCollection.ts";
import { boniMap } from "../boniMap.ts";
import { createCollection, createRow, userTypes } from "../data.ts";
import { createPage, getPage, listPages, updatePage } from "../pages.ts";
import { seed } from "../seed.test-util.ts";
import { keepFunction } from "./functions.ts";
import { exportPackage, type PackageChosen, type PackageMade } from "./packageExport.ts";
import {
  installPackage,
  type PackagePlan,
  packagesView,
  previewPackage,
  removePackage,
  restorePackage,
} from "./packages.ts";
import { publish, publishView } from "./publish.ts";
import {
  cite,
  docOf,
  folder,
  HAND,
  made,
  NOW,
  OWNER,
  ok,
  ran,
  SHARED,
  type StepSpec,
  ZONE,
} from "./run.test-util.ts";
import {
  automationView,
  createAutomation,
  duplicateAutomation,
  keepDraft,
  setDeleted,
} from "./service.ts";
import { wordsOfPackage } from "./words.ts";

const files = folder("paquetes");
afterAll(() => files.done());

/** An account of Boni's with nothing of its user's yet. */
function account(): UserStore {
  const s = openUserStore(":memory:", { now: () => NOW });
  ensureSystemTypes(s);
  return s;
}
/** The account that shares: orders with a state, a client and a zone nothing uses. */
function sharer(): UserStore {
  const s = account();
  seed(
    s,
    [
      { key: "zona", name: "Zona", folder: "zonas/" },
      { key: "cliente", name: "Cliente", folder: "clientes/", fields: { ciudad: "text" } },
      {
        key: "pedido",
        name: "Pedido",
        folder: "pedidos/",
        fields: {
          importe: "number",
          nota: "text",
          estado: { type: "select", options: ["Abierto", "Cerrado"] },
          cliente: { type: "relation", to: "cliente" },
          zona: { type: "relation", to: "zona" },
        },
      },
    ],
    {
      "clientes/ana.md": '---\nciudad: "Ciudad de ejemplo"\n---\n# Ana Ejemplo\n',
      "pedidos/uno.md":
        '---\nimporte: 12\nnota: "secreto de ejemplo"\nestado: Abierto\n---\n# Uno\n',
    },
  );
  return s;
}
/** Another account, with a collection of its own of that name: other ids, other keys for nothing, one more option. */
function receiver(fields: "all" | "some"): UserStore {
  const s = account();
  const l = label("user", "personal", []);
  const f = (id: string, key: string, name: string, type: string, more = {}) => ({
    id,
    key,
    name,
    type,
    label: l,
    ...more,
  });
  const type = (id: string, key: string, name: string, fs: unknown[]) =>
    s.applySchema(
      {
        op: "create_type",
        type: {
          id,
          key,
          name,
          fields: fs,
          titleField: `${id}_t`.replace(/^t/, "f"),
          sensitivity: "personal",
          schemaVersion: 1,
          label: l,
        } as never,
      },
      { actor: "user" },
    );
  type("t_c9", "gente", "Cliente", [
    f("f_c9_t", "title", "Título", "text"),
    f("f_c9_c", "ciudad", "Ciudad", "text"),
  ]);
  type("t_p7", "compras", "pedido", [
    f("f_p7_t", "title", "Título", "text"),
    f("f_p7_i", "importe", "Importe", "number"),
    f("f_p7_n", "nota", "Nota", "text"),
    ...(fields === "all"
      ? [
          f("f_p7_e", "estado", "Estado", "select", {
            options: [
              { id: "o_1", name: "Pendiente", label: l },
              { id: "o_2", name: "abierto", label: l },
            ],
          }),
        ]
      : []),
    f("f_p7_c", "cliente", "Cliente", "relation", { relation: { target: "t_c9", many: false } }),
  ]);
  return s;
}

const vat = (code = "return $json.importe * 0.5;"): FunctionDoc => ({
  name: "iva",
  inputs: [{ name: "importe", type: "number" }],
  code,
  about: "La mitad",
  tests: [],
});
const FIND: StepSpec = [
  "Buscar",
  "collection",
  {
    collection: "pedido",
    action: "find",
    where: [{ field: "estado", op: "is", value: "o_abierto" }],
  },
];
const CODE: StepSpec = [
  "Código",
  "code",
  {
    mode: "all",
    source:
      "const abierto = 'o_abierto';\n$col('Pedido').create({ nota: 'nuevo', cliente: null });\nreturn [{ total: $fn('iva', { importe: 100 }) }];",
  },
  { connections: [{ ...newConnection("pedido"), create: { mode: "yes" } }] },
];

/** What the sharer has: one automation that calls another, a function and a page that starts it. */
function shared(s: UserStore) {
  ok(keepFunction(s, { fn: vat() }, OWNER));
  ok(keepFunction(s, { fn: { ...vat(), name: "sobra" } }, OWNER));
  const called = made(s, [
    ["Inicio", "manual", { [START_FROM]: ["automation"] }],
    ["Avisar", "notify", { text: { expr: "Listo" } }],
  ]);
  const names = new Map<string, string>();
  const main = ok(
    createAutomation(
      s,
      {
        ...docOf(
          [
            ["Inicio", "manual", { fields: [{ key: "nota", name: "Nota", type: "text" }] }],
            FIND,
            CODE,
            [
              "Crear",
              "collection",
              {
                collection: "pedido",
                action: "create",
                fields: [{ field: "nota", value: cite("$fn('iva', { importe: 2 })") }],
                permission: "yes",
              },
            ],
            ["Llamar", CALL_TYPE, { automation: called.id }],
          ],
          names,
        ),
        name: "Cerrar pedidos",
      },
      HAND,
    ),
  ).id;
  const client = s.list("t_cliente")[0]?.entity.id as string;
  const other = createPage(s, { title: "Otra" }, "d_portatil").id;
  const page = createPage(s, { title: "Pedidos" }, "d_portatil").id;
  const spec = {
    version: 1,
    onOpen: { flow: main, acts: true },
    blocks: [
      { id: "b_texto", type: "text", text: `Mira [Ana Ejemplo](boni:${client}) antes` },
      {
        id: "b_estado",
        type: "control",
        name: "Estado",
        kind: "option",
        collection: "t_pedido",
        field: "f_estado",
        value: "o_abierto",
        onChange: { flow: main, acts: true },
      },
      { id: "b_boton", type: "action", label: "Cerrar", does: "flow", flow: main },
      {
        id: "b_tabla",
        type: "database",
        source: "t_pedido",
        view: {
          layout: "table",
          hide: ["f_nota"],
          filter: [{ field: "f_estado", op: "is", value: "o_abierto" }],
          calc: { f_importe: "sum" },
        },
      },
      { id: "b_enlace", type: "page", page: other },
    ],
  };
  updatePage(s, page, { spec, icon: "📦" }, "d_portatil");
  return { main, called: called.id, page, other, client, step: (n: string) => names.get(n) };
}
const chosen = (over: Partial<PackageChosen> = {}): PackageChosen => ({
  name: "Cierre de pedidos",
  about: "Lo que hace falta para cerrarlos",
  automations: [],
  pages: [],
  views: [],
  ...over,
});
const packed = (s: UserStore, over: Partial<PackageChosen>) =>
  ok(exportPackage(s, chosen(over), OWNER)) as PackageMade;
const pkgOf = (m: PackageMade) => JSON.parse(m.text) as AutomationPackage;
const seen = (s: UserStore, text: string, choose: string[] = []) =>
  ok(previewPackage(s, { text, choose }, OWNER)) as PackagePlan;
const installed = (s: UserStore, text: string, choose: string[] = []) =>
  ok(installPackage(s, { text, choose, seen: seen(s, text, choose).seen }, OWNER));
const docIn = (s: UserStore, id: string): Automation => ok(automationView(s, id)).automation;
const named = (s: UserStore, name: string) =>
  s.journal.automations().find((a) => a.name === name)?.id as string;

let a: UserStore;
let mine: ReturnType<typeof shared>;
let file: PackageMade;
beforeEach(() => {
  a = sharer();
  mine = shared(a);
  file = packed(a, { pages: [mine.page] });
});

describe("AU-145: «Crear paquete»", () => {
  it("AU-145: takes what he chose and all it needs (the ones it calls, its collections, its functions), and says what stays behind", () => {
    expect(file.holds).toEqual({
      automations: ["Cerrar pedidos", "Revisar pedidos"],
      templates: [],
      collections: ["Pedido", "Cliente"],
      functions: ["iva"],
      pages: ["Pedidos"],
      views: [],
    });
    expect(file.left).toEqual([
      { what: "blocks", name: "Pedidos", n: 1 },
      { what: "rows", n: 1 },
      { what: "column", name: "zona", of: "Pedido" },
    ]);
  });

  it("AU-145: no row, id of a row, test, pinned output nor value of a record is in the file, and looking changes nothing", () => {
    for (const never of [
      "secreto de ejemplo",
      "Ciudad de ejemplo",
      mine.client,
      mine.other,
      mine.main,
    ])
      expect(file.text).not.toContain(never);
    const pkg = pkgOf(file);
    expect(pkg.pages[0]?.spec.blocks[0]).toMatchObject({ text: "Mira Ana Ejemplo antes" });
    expect(pkg.collections[0]?.fields.map((f) => f.key)).not.toContain("zona");
    const before = a.version();
    packed(a, { pages: [mine.page] });
    expect(a.version()).toBe(before);
  });

  it("AU-145: Boni's own do not go, one that others call is no template, and a shared device takes nothing out", () => {
    a.journal.createAutomation(
      { id: "leer-correo", by: "preset", created: NOW },
      {
        id: "leer-correo",
        name: "Leer correo",
        trigger: "manual",
        doc: JSON.stringify({ ...docIn(a, mine.called), id: "leer-correo" }),
        device: null,
        updated: NOW,
      },
    );
    expect(exportPackage(a, chosen({ automations: [{ id: "leer-correo" }] }), OWNER)).toEqual({
      error: "bad-request",
    });
    const doc = docIn(a, mine.main);
    const steps = doc.steps.map((s) =>
      s.type === CALL_TYPE ? { ...s, params: { ...s.params, automation: "leer-correo" } } : s,
    );
    ok(keepDraft(a, mine.main, { ...doc, steps }, HAND));
    const m = packed(a, { automations: [{ id: mine.main }, { id: mine.called, template: true }] });
    expect(m.left).toContainEqual({ what: "boni", name: "Leer correo" });
    expect(m.holds.templates).toEqual(["Revisar pedidos"]);
    ok(keepDraft(a, mine.main, doc, HAND));
    const again = packed(a, {
      automations: [{ id: mine.main }, { id: mine.called, template: true }],
    });
    expect(again.holds.templates).toEqual([]);
    expect(again.left).toContainEqual({ what: "template", name: "Revisar pedidos" });
    expect(exportPackage(a, chosen({ pages: [mine.page] }), SHARED)).toEqual({
      refused: "not-personal",
    });
    expect(exportPackage(a, chosen(), OWNER)).toEqual({ error: "bad-request" });
    expect(exportPackage(a, chosen({ pages: [mine.page], name: " " }), OWNER)).toEqual({
      refused: "package",
      problem: { why: "broken", where: "name" },
    });
  });
});

describe("AU-145: installing", () => {
  it("AU-145 · D-91 · installing a package publishes nothing and starts nothing: its automations arrive unpublished with every «Sí» lowered, and its pages without his word", () => {
    const b = account();
    const p = installed(b, file.text);
    expect(p.automations.map((x) => [x.name, x.state])).toEqual([
      ["Cerrar pedidos", "unpublished"],
      ["Revisar pedidos", "unpublished"],
    ]);
    for (const row of b.journal.automations())
      expect(row).toMatchObject({ published: null, enabled: false, by: `package:${p.id}` });
    const text = JSON.stringify(b.journal.automations().map((x) => docIn(b, x.id)));
    expect(text).not.toMatch(/"(mode|permission)":"yes"/);
    expect(text).toContain('"permission":"ask"');
    expect(b.journal.automationRunCounts().size).toBe(0);
    const spec = getPage(b, p.pages[0]?.id as string)?.spec as PageSpec;
    expect(JSON.stringify(spec)).not.toContain("acts");
    expect(spec.onOpen).toEqual({ flow: named(b, "Cerrar pedidos") });
    // Its collections arrive empty, and what he did not write is not said to be his.
    expect(p.collections.map((c) => c.name).sort()).toEqual(["Cliente", "Pedido"]);
    for (const c of p.collections) expect(b.count(c.id)).toBe(0);
    expect(b.schema().types.t_pedido?.label.integrity).toBe("imported");
    expect(b.get(p.pages[0]?.id as string)?.labels.f_title?.integrity).toBe("external");
  });

  it("AU-145: in an account with none of it, what it names is there: it is published and works", async () => {
    const b = account();
    const p = installed(b, file.text);
    const id = named(b, "Cerrar pedidos");
    const doc = docIn(b, id);
    expect(doc.steps.find((s) => s.name === "Llamar")?.params.automation).toBe(
      named(b, "Revisar pedidos"),
    );
    expect(b.journal.automationLayout(id)).toHaveLength(0);
    // «Lo que podrá hacer», as he will see it: each write asks.
    const v = ok(publishView(b, id));
    expect(
      v.abilities.filter((x) => x.action !== "read").map((x) => [x.collection, x.how]),
    ).toEqual([["pedido", "asks"]]);
    // A search of it on a row of his.
    createRow(b, "t_pedido", { f_nota: "mío", f_estado: "o_abierto" }, "d_portatil");
    const find = made(b, [["Inicio", "manual"], FIND]);
    expect(find.publish()).toMatchObject({ version: 1 });
    expect((await ran(b, find.id, find.step("Inicio"))).state).toBe("done");
    expect(p.pages).toEqual([{ id: listPages(b)[0]?.id, title: "Pedidos", icon: "📦" }]);
  });

  it("AU-145: his own collection of that name is used when it has what the package uses, with its ids, key and options wherever they are named", () => {
    const b = receiver("all");
    const plan = seen(b, file.text);
    expect(plan.collections.map((c) => [c.name, c.as, c.use, c.mine])).toEqual([
      ["Pedido", "pedido", "mine", true],
      ["Cliente", "Cliente", "mine", true],
    ]);
    const before = JSON.stringify(b.schema());
    const p = installed(b, file.text);
    // Nothing of his collections changes.
    expect(JSON.stringify(b.schema())).toBe(before);
    expect(p.collections).toEqual([]);
    const doc = docIn(b, named(b, "Cerrar pedidos"));
    const step = (n: string) => doc.steps.find((s) => s.name === n);
    expect(step("Buscar")?.params).toMatchObject({
      collection: "compras",
      where: [{ field: "estado", op: "is", value: "o_2" }],
    });
    expect(step("Código")?.params.source).toContain("const abierto = 'o_2'");
    expect(step("Código")?.params.source).toContain("$col('pedido').create");
    expect(step("Código")?.connections?.[0]?.collection).toBe("compras");
    const spec = getPage(b, p.pages[0]?.id as string)?.spec as PageSpec;
    const block = (id: string) => spec.blocks.find((x) => x.id === id);
    expect(block("b_estado")).toMatchObject({
      collection: "t_p7",
      field: "f_p7_e",
      value: "o_2",
    });
    expect(block("b_tabla")).toMatchObject({
      source: "t_p7",
      view: {
        hide: ["f_p7_n"],
        filter: [{ field: "f_p7_e", op: "is", value: "o_2" }],
        calc: { f_p7_i: "sum" },
      },
    });
  });

  it("AU-145: one of his that lacks a column gets a new one beside it, said before; and he may ask for a new one where his would do", () => {
    const b = receiver("some");
    const plan = seen(b, file.text);
    expect(plan.collections[0]).toMatchObject({ as: "Pedido (2)", use: "new", lacks: ["estado"] });
    expect(plan.collections[0]?.mine).toBeUndefined();
    installed(b, file.text);
    const doc = docIn(b, named(b, "Cerrar pedidos"));
    expect(doc.steps.find((s) => s.name === "Código")?.params.source).toContain(
      "$col('Pedido (2)')",
    );
    const made = userTypes(b).find((t) => t.name === "Pedido (2)");
    expect(doc.steps.find((s) => s.name === "Buscar")?.params.collection).toBe(made?.key);
    // Its relation goes to his own «Cliente», which would do.
    expect(made?.fields.find((f) => f.key === "cliente")?.relation?.target).toBe("t_c9");

    const c = receiver("all");
    const other = seen(c, file.text, ["t_pedido"]);
    expect(other.collections[0]).toMatchObject({ as: "Pedido (2)", use: "new", mine: true });
    // His «Pedido» points to his «Cliente»: with a new «Cliente» it cannot be the one used.
    const both = seen(c, file.text, ["t_cliente"]);
    expect(both.collections.map((x) => x.as)).toEqual(["Pedido (2)", "Cliente (2)"]);
  });

  it("AU-145: a function that does the same is the one he has; another of that name arrives with its own, and what calls it says it", () => {
    const b = account();
    ok(keepFunction(b, { fn: { ...vat(), about: "La mía" } }, OWNER));
    expect(seen(b, file.text).functions).toEqual([{ name: "iva", as: "iva", same: true }]);
    const c = account();
    ok(keepFunction(c, { fn: vat("return 0;") }, OWNER));
    expect(seen(c, file.text).functions).toEqual([{ name: "iva", as: "iva2", same: false }]);
    installed(c, file.text);
    const doc = docIn(c, named(c, "Cerrar pedidos"));
    expect(doc.steps.find((s) => s.name === "Código")?.params.source).toContain(
      "$fn('iva2', { importe: 100 })",
    );
    expect(JSON.stringify(doc.steps.find((s) => s.name === "Crear")?.params)).toContain(
      "$fn('iva2'",
    );
    expect(c.journal.savedFunctions().map((f) => f.name)).toEqual(["iva", "iva2"]);
  });

  it("D-100: taken away and installed again, its automations are held as he had them", () => {
    const b = account();
    const first = installed(b, file.text);
    const was = named(b, "Revisar pedidos");
    const type = b.schema().types;
    const pedido = Object.values(type).find((x) => x.name === "Pedido")?.id as string;
    const actor = `automation:${was}`;
    b.access.setGrant(actor, pedido, "propose", "user:d_portatil");
    const field = "$body";
    b.access.setPart({ actor, type: pedido, field, level: "none" }, "user:d_portatil");
    // One with rows is not taken away with it, and is the one it finds again.
    const title = type[pedido]?.titleField as string;
    b.create(
      pedido,
      { [title]: { value: "Uno", label: label("user", "personal", []) } },
      { actor: "user" },
    );
    ok(removePackage(b, first.id, OWNER));
    installed(b, file.text);
    const now = named(b, "Revisar pedidos");
    expect(now).not.toBe(was);
    expect(b.access.granted([`automation:${now}`], pedido)).toBe("propose");
    expect(b.access.limits([`automation:${now}`], pedido)?.field(field)).toBe("none");
    expect(b.access.granted([`automation:${named(b, "Cerrar pedidos")}`], pedido)).toBe("admin");
  });

  it("AU-145: what changed since he looked is not installed, nor twice when the first answer was lost", () => {
    const b = account();
    const plan = seen(b, file.text);
    createCollection(b, { name: "Pedido" }, "d_portatil");
    const late = { text: file.text, seen: plan.seen };
    expect(installPackage(b, late, OWNER)).toEqual({ refused: "stale" });
    expect(b.journal.automations()).toEqual([]);
    const now = { text: file.text, seen: seen(b, file.text).seen };
    ok(installPackage(b, now, OWNER));
    expect(installPackage(b, now, OWNER)).toEqual({ refused: "stale" });
    expect(b.journal.automationPackages()).toHaveLength(1);
    expect(seen(b, file.text).before).toBe(NOW);
  });

  it("AU-145: a file that is none, of a newer Boni, over a limit or broken inside is refused with why, and nothing of it stays", () => {
    const b = account();
    const why = (text: string) => {
      const r = previewPackage(b, { text }, OWNER);
      return "refused" in r && r.refused === "package" ? r.problem : r;
    };
    const pkg = pkgOf(file);
    const changed = (over: Partial<AutomationPackage> | Record<string, unknown>) =>
      JSON.stringify({ ...pkg, ...over });
    expect(why("hola")).toEqual({ why: "not" });
    expect(why('{"version":1}')).toEqual({ why: "not" });
    expect(why(changed({ format: PACKAGE_FORMAT + 1 }))).toEqual({ why: "newer" });
    expect(why(changed({ pages: Array(21).fill(pkg.pages[0]) }))).toEqual({
      why: "over",
      limit: "pages",
      max: 20,
    });
    expect(why(changed({ mas: 1 }))).toEqual({ why: "broken", where: "package" });
    const [first] = pkg.functions as [FunctionDoc];
    // Code that saves is no function, wherever it comes from.
    const writes = { ...first, code: "$col('Pedido').create({});" };
    expect(why(changed({ functions: [writes] }))).toEqual({
      why: "broken",
      where: "functions.0",
    });
    // A column the store does not take, found only as it is made: all of it goes back.
    const long = pkg.collections.map((c, i) =>
      i === 1
        ? {
            ...c,
            fields: [...c.fields, { ...c.fields[0], id: "f_z", key: "z", name: "Z" }],
            roles: { done: "f_z" },
          }
        : c,
    );
    const text = changed({ collections: long });
    const before = b.version();
    expect(installPackage(b, { text, seen: seen(b, text).seen }, OWNER)).toMatchObject({
      refused: "package",
      problem: { why: "broken" },
    });
    expect(b.version()).toBe(before);
    expect(userTypes(b)).toEqual([]);
    expect(b.journal.savedFunctions()).toEqual([]);
    expect(previewPackage(b, { text: file.text }, SHARED)).toEqual({ refused: "not-personal" });
    expect(installPackage(b, { text: file.text, seen: "" }, SHARED)).toEqual({
      refused: "not-personal",
    });
  });
});

describe("AU-145 · D-91 · what a file from outside cannot do", () => {
  const bare = (over: Partial<AutomationPackage>) =>
    JSON.stringify({
      ...pkgOf(file),
      automations: [],
      functions: [],
      pages: [],
      collections: [],
      ...over,
    });
  const nuevo = (id: string, key: string, name: string) => ({
    id,
    key,
    name,
    fields: [{ id: "f_t", key: "title", name: "Título", type: "text" as const }],
    titleField: "f_t",
    sensitivity: "personal" as const,
  });

  it("AU-145 · D-91 · one that names a collection of his without saying it is refused, in a step and in a page, and nothing of it stays", () => {
    const b = receiver("all");
    const before = b.version();
    const pkg = pkgOf(file);
    const [doc] = pkg.automations as [AutomationPackage["automations"][0]];
    const steps = doc.doc.steps.map((s) =>
      s.name === "Buscar" ? { ...s, params: { ...s.params, collection: "compras" } } : s,
    );
    const table = {
      id: "b1",
      type: "database",
      source: "t_p7",
      view: { layout: "table" },
    } as const;
    const [page] = pkg.pages as [AutomationPackage["pages"][0]];
    for (const [over, where] of [
      [
        {
          ...pkg,
          automations: [{ ...doc, doc: { ...doc.doc, steps } }, ...pkg.automations.slice(1)],
        },
        "automations.0",
      ],
      [{ pages: [{ ...page, spec: { version: 1, blocks: [table] } }] }, "pages.0"],
    ] as const) {
      const text = bare(over as never);
      const no = { refused: "package", problem: { why: "broken", where } };
      expect(previewPackage(b, { text }, OWNER)).toEqual(no);
      expect(installPackage(b, { text, seen: "" }, OWNER)).toEqual(no);
    }
    expect(b.version()).toBe(before);
  });

  it("AU-145 · D-91 · before he accepts it says what a page's buttons change, and that an automation uses a Boni action", () => {
    const b = account();
    const action = made(a, [
      ["Inicio", "manual"],
      ["Acción", "boni.action", { action: "entities.create", args: [], why: "" }],
    ]);
    const page = createPage(a, { title: "Botones" }, "d_portatil").id;
    const button = { type: "action", does: "action", collection: "t_pedido", label: "Ver" };
    const blocks = [
      { ...button, id: "b1", action: "entities.create", set: { f_nota: "x" } },
      { ...button, id: "b2", action: "entities.create", set: { f_nota: "y" } },
    ];
    updatePage(a, page, { spec: { version: 1, blocks } }, "d_portatil");
    const m = packed(a, { automations: [{ id: action.id }, { id: mine.called }], pages: [page] });
    const plan = seen(b, m.text);
    expect(plan.pages[0]?.can).toEqual([
      { collection: "pedido", name: "Pedido", action: "create" },
    ]);
    expect(plan.automations.map((x) => x.boni)).toEqual([true, undefined]);
  });

  it("AU-145: «Quitar» takes away a collection he put inside another of the same package, and «Deshacer» brings both back", () => {
    const b = account();
    const text = bare({
      collections: [nuevo("t_madre", "madre", "Madre"), nuevo("t_hija", "hija", "Hija")],
    });
    const p = installed(b, text);
    b.applySchema({ op: "set_parent", type: "t_hija", parent: "t_madre" }, { actor: "user" });
    expect(removePackage(b, p.id, OWNER)).toEqual({ stays: [] });
    expect(userTypes(b)).toEqual([]);
    expect(ok(restorePackage(b, p.id, OWNER)).collections).toHaveLength(2);
    expect(b.schema().types.t_hija?.parent).toBe("t_madre");
  });

  it("AU-145 · D-91 · the tests of a function, the senders and the mails of a copy of «Leer correo» stay behind, and it says so", () => {
    const tests = [{ name: "la de Ana", inputs: { importe: 4321 }, gives: 2160.5 }];
    ok(keepFunction(a, { fn: { ...vat(), name: "nomina", tests } }, OWNER));
    const id = made(a, [
      ["Inicio", "manual"],
      ["Regla", "boni.mailRule", { rules: [{ sender: "ejemplo.ana@example.com", do: "skip" }] }],
      ["Lectora", "boni.mailReader", { examples: [{ mail: "correo de ejemplo", want: "[]" }] }],
      [
        "Ordenar",
        "agent",
        { instructions: "Ordena", examples: [{ read: "nota: de Ana", want: "" }] },
      ],
      ["Avisar", "notify", { text: cite("$fn('nomina', { importe: 1 })") }],
    ]).id;
    const m = packed(a, { automations: [{ id }] });
    for (const never of ["4321", "la de Ana", "example.com", "correo de ejemplo", "nota: de Ana"])
      expect(m.text).not.toContain(never);
    expect(m.left).toEqual([
      { what: "mail", name: "Revisar pedidos" },
      { what: "examples", name: "Revisar pedidos" },
      { what: "tests", name: "nomina" },
    ]);
  });

  it("D-157 · D-91 · what «Preparar respuesta» says stays behind, and in a file that brings it arrives empty: only he writes it", () => {
    const PREPARE: StepSpec = ["Contestar", "boni.mailReply", { say: "palabras de quien la hizo" }];
    const id = made(a, [["Llega un correo", "boni.mail"], PREPARE]).id;
    const m = packed(a, { automations: [{ id }] });
    expect(m.text).not.toContain("palabras de quien la hizo");
    expect(m.left).toEqual([{ what: "say", name: "Revisar pedidos" }]);
    // One made by hand to bring them.
    const file = JSON.parse(m.text);
    for (const s of file.automations[0].doc.steps)
      if (s.type === "boni.mailReply") s.params.say = "palabras de quien la hizo";
    const text = JSON.stringify(file);
    const b = account();
    expect(seen(b, text).automations[0]).toMatchObject({ replies: true });
    installed(b, text);
    const [row] = b.journal.automations().filter((x) => x.by.startsWith("package:"));
    const draft = b.journal.automationDraft(row?.id as string)?.doc ?? "";
    expect(draft).toContain("boni.mailReply");
    expect(draft).not.toContain("palabras de quien la hizo");
    // As a template too.
    const template = JSON.parse(packed(a, { automations: [{ id, template: true }] }).text);
    for (const s of template.automations[0].doc.steps)
      if (s.type === "boni.mailReply") s.params.say = "palabras de quien la hizo";
    const offered = JSON.stringify(installed(account(), JSON.stringify(template)).templates);
    expect(offered).toContain("boni.mailReply");
    expect(offered).not.toContain("palabras de quien la hizo");
  });

  it("AU-145 · D-91 · a collection that is no more leaves its step to choose and its block behind: the file names nothing it does not bring", () => {
    const b = account();
    createCollection(b, { name: "Vieja" }, "d_portatil");
    const old = userTypes(b)[0] as { id: string; key: string };
    const step = made(b, [
      ["Inicio", "manual"],
      ["Buscar", "collection", { collection: old.key, action: "find", where: [] }],
    ]);
    const page = createPage(b, { title: "P" }, "d_portatil").id;
    const table = { id: "b1", type: "database", source: old.id, view: { layout: "table" } };
    updatePage(b, page, { spec: { version: 1, blocks: [table] } }, "d_portatil");
    b.applySchema({ op: "archive_type", type: old.id, archived: true }, { actor: "user" });
    const m = packed(b, { automations: [{ id: step.id }], pages: [page] });
    expect(pkgOf(m).automations[0]?.doc.steps[1]?.params.collection).toBe("");
    expect(m.left).toEqual([{ what: "blocks", name: "P", n: 1 }]);
  });
});

describe("AU-145: what is installed", () => {
  it("AU-145 · AU-61 · the list's «De» says the package, and the map draws together what came in it", () => {
    const b = account();
    const p = installed(b, file.text);
    const list = automationsCollection(b);
    const whose = list.type.fields.find((f) => f.id === SYS.automations.by)?.options;
    const [row] = list.rows;
    expect(whose?.find((o) => o.id === row?.values[SYS.automations.by])?.name).toBe(
      "Paquete «Cierre de pedidos»",
    );
    const id = named(b, "Cerrar pedidos");
    // The one it calls first: «Publicar» says so otherwise.
    for (const x of [named(b, "Revisar pedidos"), id])
      ok(publish(b, x, { rev: ok(automationView(b, x)).rev }, OWNER));
    const map = boniMap(b, { now: NOW, days: 7, tz: ZONE, mailType: null, mailAccount: null });
    expect(map.packs).toEqual({ [p.id]: "Cierre de pedidos" });
    const of = (kind: string) =>
      map.nodes.filter((n) => n.kind === kind && n.pack === p.id).map((n) => n.name);
    expect(of("collection").sort()).toEqual(["Cliente", "Pedido"]);
    expect(of("automation").sort()).toEqual(["Cerrar pedidos", "Revisar pedidos"]);
    expect(of("page")).toEqual(["Pedidos"]);
    ok(removePackage(b, p.id, OWNER));
    const after = boniMap(b, { now: NOW, days: 7, tz: ZONE, mailType: null, mailAccount: null });
    expect(after.packs).toEqual({});
  });

  it("AU-145 · AU-62 · D-91 · a copy of one of its automations is his, and what it says is still the package's (task 299)", () => {
    const b = account();
    const p = installed(b, file.text);
    const from = named(b, "Revisar pedidos");
    const copy = ok(duplicateAutomation(b, from, "Revisar pedidos (copia)", OWNER)).id;
    const again = ok(duplicateAutomation(b, copy, "Otra (copia)", OWNER)).id;
    const by = (id: string) => b.journal.automation(id)?.by ?? "";
    for (const id of [from, copy, again]) expect(wordsOfPackage(by(id))).toBe(p.id);
    // What an assistant connected to Boni is told of who made it (`automations_describe`).
    expect([copy, again].map(by)).toEqual([`package-copy:${p.id}`, `package-copy:${p.id}`]);
    // His in the rest: its «De», the map, what the package shows and what «Quitar» takes.
    const list = automationsCollection(b);
    const whose = (id: string) =>
      list.rows.find((r) => r.id === SYS.automations.automation + id)?.values[SYS.automations.by];
    expect([copy, again].map(whose)).toEqual([SYS.automations.user, SYS.automations.user]);
    expect(whose(from)).not.toBe(SYS.automations.user);
    ok(publish(b, copy, { rev: ok(automationView(b, copy)).rev }, OWNER));
    const map = boniMap(b, { now: NOW, days: 7, tz: ZONE, mailType: null, mailAccount: null });
    expect(map.nodes.find((n) => n.id === `auto:${copy}`)).toMatchObject({ pack: null });
    expect(packagesView(b).packages[0]?.automations).toHaveLength(2);
    ok(removePackage(b, p.id, OWNER));
    expect(
      b.journal
        .automations()
        .map((x) => x.id)
        .sort(),
    ).toEqual([copy, again].sort());
    // With the package gone, its words are no more his than before.
    expect(wordsOfPackage(by(copy))).toBe(p.id);
    expect(wordsOfPackage("user")).toBeNull();
  });

  it("AU-145 · AU-146 · its templates are offered while it is installed, and are no automation of his", () => {
    const m = packed(a, { automations: [{ id: mine.called, template: true }] });
    const b = account();
    const p = installed(b, m.text);
    expect(b.journal.automations()).toEqual([]);
    expect(p.templates.map((t) => t.doc.name)).toEqual(["Revisar pedidos"]);
    expect(packagesView(b).packages[0]?.templates[0]?.doc.steps).toHaveLength(2);
    // One that writes by itself is offered asking (AU-188).
    const writes = packed(a, { automations: [{ id: mine.main, template: true }] });
    const t = JSON.stringify(installed(account(), writes.text).templates);
    expect(t).toContain('"permission":"ask"');
    expect(t).not.toMatch(/"(mode|permission)":"yes"/);
    ok(removePackage(b, p.id, OWNER));
    expect(packagesView(b).packages).toEqual([]);
  });

  it("AU-145: «Quitar» takes away what it brought, leaves what he filled or changed and says it, and «Deshacer» brings it back", () => {
    const b = account();
    const p = installed(b, file.text);
    createRow(b, "t_pedido", { f_nota: "mío" }, "d_portatil");
    const his = made(b, [
      ["Inicio", "manual"],
      ["Código", "code", { mode: "all", source: "return [{ x: $fn('iva', { importe: 1 }) }];" }],
    ]);
    const gone = ok(removePackage(b, p.id, OWNER));
    // «Cliente» is empty, and a column of the one that stays points to it.
    expect(gone.stays).toEqual([
      { what: "function", name: "iva", why: "used" },
      { what: "collection", name: "Pedido", why: "rows" },
      { what: "collection", name: "Cliente", why: "used" },
    ]);
    expect(b.journal.automations().map((x) => x.id)).toEqual([his.id]);
    expect(b.journal.deletedAutomations()).toHaveLength(2);
    expect(listPages(b)).toEqual([]);
    expect(
      userTypes(b)
        .map((t) => t.name)
        .sort(),
    ).toEqual(["Cliente", "Pedido"]);
    expect(removePackage(b, p.id, OWNER)).toEqual({ error: "not-found" });
    const back = ok(restorePackage(b, p.id, OWNER));
    expect(back).toMatchObject({ ...p, automations: p.automations });
    expect(restorePackage(b, p.id, OWNER)).toEqual({ error: "not-found" });
    // With nothing of his in the way, all goes.
    setDeleted(b, his.id, true);
    const c = account();
    const q = installed(c, file.text);
    expect(ok(removePackage(c, q.id, OWNER)).stays).toEqual([]);
    expect(userTypes(c)).toEqual([]);
    expect(c.journal.savedFunctions()).toEqual([]);
    // And it can be installed again beside what went to the trash.
    expect(installed(c, file.text).collections).toHaveLength(2);
  });

  it("AU-145: «Quitar» takes nothing that something of his uses: an automation his calls with all it needs, an empty collection his page shows", () => {
    const b = account();
    const p = installed(b, file.text);
    const called = named(b, "Revisar pedidos");
    ok(publish(b, called, { rev: ok(automationView(b, called)).rev }, OWNER));
    const his = made(b, [
      ["Inicio", "manual"],
      ["Llamar", CALL_TYPE, { automation: called }],
    ]);
    const page = createPage(b, { title: "Mía" }, "d_portatil").id;
    const table = { id: "b_t", type: "database", source: "t_cliente", view: { layout: "table" } };
    updatePage(b, page, { spec: { version: 1, blocks: [table] } }, "d_portatil");
    expect(ok(removePackage(b, p.id, OWNER)).stays).toEqual([
      { what: "automation", name: "Revisar pedidos", why: "used" },
      { what: "collection", name: "Cliente", why: "used" },
    ]);
    expect(b.journal.automation(called)).toMatchObject({ deleted: false, enabled: true });
    expect(userTypes(b).map((t) => t.name)).toEqual(["Cliente"]);
    expect(
      b.journal
        .automations()
        .map((x) => x.id)
        .sort(),
    ).toEqual([called, his.id].sort());
    ok(restorePackage(b, p.id, OWNER));
    expect(
      userTypes(b)
        .map((t) => t.name)
        .sort(),
    ).toEqual(["Cliente", "Pedido"]);

    // Nor what a second copy uses: its collections are the first one's.
    const c = account();
    const first = installed(c, file.text);
    const second = installed(c, file.text);
    expect(second.collections).toEqual([]);
    expect(ok(removePackage(c, first.id, OWNER)).stays.map((x) => [x.name, x.why])).toEqual([
      ["iva", "used"],
      ["Pedido", "used"],
      ["Cliente", "used"],
    ]);
  });

  it("AU-145: a function he changed stays, and one whose name another took does not come back", () => {
    const b = account();
    const p = installed(b, file.text);
    const [fn] = b.journal.savedFunctions();
    ok(keepFunction(b, { id: fn?.id as string, rev: 1, fn: vat("return 7;") }, OWNER));
    expect(ok(removePackage(b, p.id, OWNER)).stays).toEqual([
      { what: "function", name: "iva", why: "changed" },
    ]);
    const c = account();
    const q = installed(c, file.text);
    expect(ok(removePackage(c, q.id, OWNER)).stays).toEqual([]);
    ok(keepFunction(c, { fn: vat("return 7;") }, OWNER));
    ok(restorePackage(c, q.id, OWNER));
    expect(c.journal.savedFunctions().map((f) => JSON.parse(f.doc).code)).toEqual(["return 7;"]);
  });

  it("AU-145 · D-91 · a file cannot ask that what he keeps in a new collection be less private than in one of his own", () => {
    const b = account();
    const pkg = pkgOf(file);
    const open = pkg.collections.map((c) => ({
      ...c,
      sensitivity: c.key === "pedido" ? "public" : "sensitive",
      fields: c.fields.map((f) => (f.key === "nota" ? { ...f, sensitivity: "public" } : f)),
    }));
    installed(b, JSON.stringify({ ...pkg, collections: open }));
    const type = b.schema().types.t_pedido;
    expect(type).toMatchObject({ sensitivity: "personal", label: { sensitivity: "personal" } });
    expect(type?.fields.find((f) => f.key === "nota")?.sensitivity).toBe("personal");
    expect(b.schema().types.t_cliente?.sensitivity).toBe("sensitive");
  });

  it("AU-145: the route's action makes a file, looks at it, installs it, takes it away and brings it back, from a personal device only", async () => {
    const act = (args: Record<string, unknown>, trust: "personal" | "shared" = "personal") =>
      runAction("automations.package", args, {
        store: a,
        trust,
        device: "d_portatil",
        zone: ZONE,
        registry: serverRegistry(),
      });
    const m = await act({
      do: "file",
      name: "Uno",
      about: "",
      automations: [{ id: mine.called }],
      pages: [],
    });
    const { text } = (m as { out: PackageMade }).out;
    const plan = ((await act({ do: "preview", text })) as { out: PackagePlan }).out;
    expect(plan.automations.map((x) => x.name)).toEqual(["Revisar pedidos"]);
    const p = (await act({ do: "install", text, seen: plan.seen })) as { out: { id: string } };
    expect(await act({ do: "remove", id: p.out.id }, "shared")).toEqual({
      out: { refused: "not-personal" },
    });
    expect(await act({ do: "remove", id: p.out.id })).toEqual({ out: { stays: [] } });
    expect(await act({ do: "restore", id: p.out.id })).toMatchObject({ out: { name: "Uno" } });
    expect(await act({ do: "file", automations: "todas" })).toEqual({ error: "bad-argument" });
    expect(await act({ do: "nada" })).toEqual({ error: "bad-argument" });
  });
});

describe("an installed package and who reaches what (docs/datos.md §6.4)", () => {
  it("DT-21: what a package's automation does is held to its level as any other's, listed before it is published, and kept when it is taken away and brought back", async () => {
    const make: StepSpec = [
      "Crear",
      "collection",
      {
        collection: "pedido",
        action: "create",
        fields: [{ field: "nota", value: "del paquete" }],
        permission: "yes",
      },
    ];
    const one = made(a, [["Inicio", "manual", { fields: [] }], make]);
    const b = receiver("all");
    const pack = installed(b, packed(a, { automations: [{ id: one.id }] }).text);
    const id = b.journal.automations()[0]?.id as string;
    const listed = () =>
      accessList(b, { devices: null, mailType: null })
        .find((t) => t.id === "t_p7")
        ?.actors.find((x) => x.actor === `automation:${id}`);
    expect(listed()).toMatchObject({ most: "propose", set: null, options: ["none", "read"] });
    ok(publish(b, id, { rev: ok(automationView(b, id)).rev }, OWNER));
    const start = docIn(b, id).steps.find((s) => s.type === "manual")?.id as string;
    expect((await ran(b, id, start)).proposal).not.toBeNull();
    b.access.setGrant(`automation:${id}`, "t_p7", "read", "user:d_portatil");
    const stopped = await ran(b, id, start);
    expect(stopped).toMatchObject({ state: "failed", proposal: null });
    expect(JSON.stringify(stopped.error)).toContain("permission.denied");
    ok(removePackage(b, pack.id, OWNER));
    ok(restorePackage(b, pack.id, OWNER));
    expect(listed()).toMatchObject({ set: "read", level: "read" });
  });
});
