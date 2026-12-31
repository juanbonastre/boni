/**
 * D-170 · AU-145: the owner's own views in a package (docs/vistas.md §7): which go, how they arrive in another account, that
 * no model is told of what somebody else drew, and what «Quitar» does with the ones in use.
 */
import { ensureSystemTypes, readStore } from "@boni/agent";
import { type AutomationPackage, FORMAT } from "@boni/automations";
import { newId } from "@boni/entities";
import { openUserStore, type UserStore } from "@boni/store";
import { OWN_LIMITS, type OwnViewSpec, type PageSpec } from "@boni/views";
import { beforeEach, describe, expect, it } from "vitest";
import { rowUiOf, setRowUi, tabsOf } from "../data.ts";
import { viewsTold } from "../ownViewActions.ts";
import {
  createView,
  getView,
  listViews,
  placeView,
  removeView,
  restoreView,
  updateView,
  viewDetail,
} from "../ownViews.ts";
import { createPage, getPage } from "../pages.ts";
import { screenOf } from "../screen.ts";
import { seed } from "../seed.test-util.ts";
import { exportPackage, type PackageChosen, type PackageMade, packable } from "./packageExport.ts";
import {
  installPackage,
  type PackagePlan,
  packagesView,
  previewPackage,
  removePackage,
  restorePackage,
} from "./packages.ts";
import { NOW, OWNER, ok, ZONE } from "./run.test-util.ts";

const SPEC: OwnViewSpec = {
  version: 1,
  shape: "cards",
  slots: [
    // Called as its column is, in the file: only what it takes changes with the account.
    { id: "f_paginas", name: "Páginas", kind: "number" },
    { id: "prepara", name: "Preparar", kind: "automation" },
  ],
  calcs: [{ id: "mitad", name: "La mitad", code: "$json.f_paginas / 2" }],
  pieces: [
    { type: "title" },
    { type: "bar", slot: "f_paginas", of: 500 },
    { type: "value", slot: "mitad" },
    { type: "button", label: "Preparar", run: "prepara" },
  ],
};
const PLAIN: OwnViewSpec = { version: 1, shape: "rows", slots: [], pieces: [{ type: "title" }] };

const account = (): UserStore => {
  const s = openUserStore(":memory:", { now: () => NOW });
  ensureSystemTypes(s);
  return s;
};
const books = (s: UserStore) =>
  seed(s, [{ key: "libro", name: "Libro", folder: "libros/", fields: { paginas: "number" } }], {
    "libros/uno.md": "---\npaginas: 300\n---\n# Uno de ejemplo\n",
  });
const view = (s: UserStore, name: string, spec: OwnViewSpec) =>
  createView(s, { id: newId("e"), name, spec }).view;
const packed = (s: UserStore, over: Partial<PackageChosen>) => {
  const all = { name: "Vistas de ejemplo", about: "", automations: [], pages: [], views: [] };
  return ok(exportPackage(s, { ...all, ...over }, OWNER)) as PackageMade;
};
const pkgOf = (text: string) => JSON.parse(text) as AutomationPackage;
const seen = (s: UserStore, text: string) => ok(previewPackage(s, { text }, OWNER)) as PackagePlan;
const install = (s: UserStore, text: string) =>
  ok(installPackage(s, { text, seen: seen(s, text).seen }, OWNER));
/** What a model is told of the tab he has open. */
const told = (s: UserStore, view?: string) =>
  JSON.stringify(
    screenOf(
      s,
      { inbox: [], chosen: [], open: { kind: "collection", id: "t_libro", view } } as never,
      { zone: ZONE } as never,
    ),
  );
const table = (s: UserStore, page: string) => {
  const b = getPage(s, page)?.spec.blocks[0];
  return b?.type === "database" ? b : undefined;
};

let a: UserStore;
let ficha: ReturnType<typeof view>;
let page: string;
beforeEach(() => {
  a = account();
  books(a);
  ficha = view(a, "Ficha", SPEC);
  view(a, "Suelta", PLAIN);
  const own = { view: ficha.id, slots: { f_paginas: "f_paginas", prepara: `a_${"0".repeat(26)}` } };
  const spec = {
    version: 1,
    blocks: [{ id: "b_1", type: "database", source: "t_libro", view: { layout: "own", own } }],
  } as PageSpec;
  page = createPage(a, { title: "Lecturas", spec }, "d_portatil").id;
});

describe("D-170 · AU-145: own views in a package", () => {
  it("D-170 · the ones he chooses go, and the ones his pages draw with; a file with none is as it was", () => {
    expect(packable(a).views.map((v) => v.name)).toEqual(["Ficha", "Suelta"]);
    const made = packed(a, { pages: [page] });
    expect(made.holds).toMatchObject({ pages: ["Lecturas"], views: ["Ficha"] });
    // Which automation its button starts is for whoever installs it.
    expect(made.left).toEqual([{ what: "starts", name: "Lecturas" }]);
    expect(made.text).not.toContain("a_0000");
    expect(pkgOf(made.text)).toMatchObject({ format: 2, views: [{ id: ficha.id, spec: SPEC }] });
    const alone = packed(a, { views: [ficha.id] });
    expect(alone.holds).toMatchObject({ pages: [], collections: [], views: ["Ficha"] });
    const none = createPage(a, { title: "Nada" }, "d_portatil").id;
    const before = pkgOf(packed(a, { pages: [none] }).text);
    expect(before.format).toBe(1);
    expect(before).not.toHaveProperty("views");
    // One in the trash leaves its table behind, and is no choice.
    removeView(a, ficha.id, ficha.version);
    expect(packed(a, { pages: [page] }).left).toContainEqual({
      what: "blocks",
      name: "Lecturas",
      n: 1,
    });
    expect(
      exportPackage(
        a,
        { name: "x", about: "", automations: [], pages: [], views: [ficha.id] },
        OWNER,
      ),
    ).toHaveProperty("error");
  });

  it("D-170 · it arrives with its page, with that account's columns; one like his is his, one of that name gets another", () => {
    const { text } = packed(a, { pages: [page], views: [ficha.id, listViews(a)[1]?.id as string] });
    const b = account();
    const his = view(b, "La mía", PLAIN);
    view(b, "Ficha", { ...PLAIN, shape: "cards" });
    const plan = seen(b, text);
    expect(plan.views).toEqual([
      { name: "Ficha", as: "Ficha 2", same: false, spec: SPEC },
      { name: "Suelta", as: "La mía", same: true, spec: PLAIN },
    ]);
    const p = install(b, text);
    expect(p.views.map((v) => v.name)).toEqual(["Ficha 2"]);
    expect(listViews(b)).toHaveLength(3);
    const got = p.views[0]?.id as string;
    const drawn = table(b, p.pages[0]?.id as string);
    expect(drawn?.view.own).toEqual({ view: got, slots: { f_paginas: "f_paginas" } });
    expect(viewDetail(b, got)).toMatchObject({
      from: "Vistas de ejemplo",
      uses: [{ type: drawn?.source }],
    });
    expect(viewDetail(b, got)).not.toHaveProperty("madeFor");
    expect(viewDetail(b, his.id)).not.toHaveProperty("from");
    // Over a collection of his with other ids, the slot keeps its name and takes his column.
    const own = pkgOf(text);
    const c = account();
    const moved = JSON.stringify({
      ...own,
      collections: own.collections.map((x) => ({
        ...x,
        fields: x.fields.map((f) => (f.id === "f_paginas" ? { ...f, id: "f_otra" } : f)),
      })),
      pages: own.pages.map((x) => ({
        ...x,
        spec: JSON.parse(JSON.stringify(x.spec).replace(':"f_paginas"', ':"f_otra"')),
      })),
    });
    books(c);
    const there = install(c, moved);
    expect(table(c, there.pages[0]?.id as string)?.view.own?.slots).toEqual({
      f_paginas: "f_paginas",
    });
  });

  it("D-170 · D-91 · no model is told of one, nor of its name in a tab, nor of a copy, nor once he renames it", () => {
    const { text } = packed(a, { views: [ficha.id] });
    const b = account();
    books(b);
    const got = install(b, text).views[0]?.id as string;
    placeView(b, got, { type: "t_libro", slots: { f_paginas: "f_paginas" } });
    const copy = createView(b, {
      id: newId("e"),
      name: "Copia",
      spec: SPEC,
      madeFor: "t_libro",
      from: got,
    }).view;
    const ro = readStore(b);
    expect(viewsTold(ro, ["Ficha", "Copia"])).toEqual([]);
    expect(ro.get(got)).toBeNull();
    expect(ro.get(copy.id)).toBeNull();
    updateView(b, got, { name: "Ficha con otro nombre", base: getView(b, got)?.version });
    expect(readStore(b).get(got)).toBeNull();
    expect(b.get(got)?.labels.f_name?.integrity).toBe("external");
    expect(rowUiOf(b, "t_libro").views.map((v) => v.name)).toContain("Ficha");
    const tab = rowUiOf(b, "t_libro").views.at(-1)?.id;
    expect(told(b, tab)).toContain("Libro");
    expect(told(b, tab)).not.toContain("Ficha");
    // Nor once the tab is a table again, which keeps its name and the view it had.
    const { views } = rowUiOf(b, "t_libro");
    setRowUi(b, "t_libro", {
      views: views.map((v) => (v.id === tab ? { ...v, layout: "table" } : v)),
    });
    expect(rowUiOf(b, "t_libro").views.at(-1)).toMatchObject({ name: "Ficha", own: { view: got } });
    expect(told(b, tab)).not.toContain("Ficha");
    // One in the trash marks its copy too, and coming back with another name its words are as they were.
    removeView(b, got, getView(b, got)?.version as number);
    const late = createView(b, { id: newId("e"), name: "Tardía", spec: SPEC, from: got }).view;
    expect(readStore(b).get(late.id)).toBeNull();
    expect(b.get(late.id)?.labels.f_spec?.integrity).toBe("external");
    view(b, "Ficha con otro nombre", PLAIN);
    expect(restoreView(b, got).name).toBe("Ficha con otro nombre 2");
    expect(b.get(got)?.labels.f_name?.integrity).toBe("external");
  });

  it("D-170 · D-91 · a file whose view is broken, hides its text, reads what it does not say or is not in it is refused", () => {
    const own = pkgOf(packed(a, { pages: [page] }).text);
    const b = account();
    const why = (over: object) =>
      previewPackage(b, { text: JSON.stringify({ ...own, ...over }) }, OWNER);
    const spec = (s: object) => ({ views: [{ ...own.views[0], spec: { ...SPEC, ...s } }] });
    const calc = (code: string) => spec({ calcs: [{ id: "mitad", name: "La mitad", code }] });
    const at = (where: string) => ({ refused: "package", problem: { why: "broken", where } });
    expect(why({})).toHaveProperty("seen");
    expect(why(spec({ html: "<b>" }))).toEqual(at("views.0"));
    expect(why(calc("$json.f_paginas + $json.secreto"))).toEqual(at("views.0"));
    expect(why(calc("$json.f_paginas /* \u202e */"))).toEqual(at("views.0"));
    expect(why({ views: [{ ...own.views[0], name: "x\u202e" }] })).toEqual(at("views.0"));
    // A space with no width, a mark of direction: it would look as one of his.
    for (const c of ["\u200b", "\u200e", "\u200f", "\u061c"]) {
      expect(why({ views: [{ ...own.views[0], name: `Ficha${c}` }] })).toEqual(at("views.0"));
      expect(why(calc(`$json.f_paginas /* ${c} */`))).toEqual(at("views.0"));
    }
    expect(why({ views: [{ ...own.views[0], name: "👩\u200d🚀" }] })).toHaveProperty("seen");
    // A slot over a column the file does not say could be one of his that he is not told of.
    const slot = JSON.stringify(own.pages).replace(':"f_paginas"', ':"f_secreto"');
    expect(slot).toContain("f_secreto");
    expect(why({ pages: JSON.parse(slot) })).toEqual(at("pages.0"));
    expect(why({ views: [] })).toEqual(at("pages.0"));
    expect(why({ views: [own.views[0], own.views[0]] })).toEqual(at("views"));
    expect(why({ format: 1 })).toEqual(at("package"));
    expect(why({ format: 3 })).toEqual({ refused: "package", problem: { why: "newer" } });
    const many = Array.from({ length: 21 }, (_, i) => ({
      id: newId("e"),
      name: `V ${i}`,
      spec: PLAIN,
    }));
    expect(why({ views: many })).toEqual({
      refused: "package",
      problem: { why: "over", limit: "views", max: 20 },
    });
    // An automation a page of it names for a button is not started by it: the slot arrives empty.
    const flow = `a_${"1".repeat(26)}`;
    const wired = (with_: object[]) => ({
      automations: with_,
      pages: JSON.parse(
        JSON.stringify(own.pages).replace(
          '"f_paginas":"f_paginas"',
          (x) => `${x},"prepara":"${flow}"`,
        ),
      ),
    });
    expect(why(wired([]))).toEqual(at("pages.0"));
    expect(listViews(b)).toEqual([]);
    const steps = [
      { id: "s_uno", name: "Disparado por el usuario", type: "start.manual", params: {} },
    ];
    const doc = { format: FORMAT, id: flow, version: 0, name: "Preparar", steps, arrows: [] };
    const flows = [{ doc: { ...doc, settings: {} }, places: [] }];
    const p = install(b, JSON.stringify({ ...own, ...wired(flows) }));
    expect(p.automations).toHaveLength(1);
    expect(table(b, p.pages[0]?.id as string)?.view.own?.slots).toEqual({
      f_paginas: "f_paginas",
    });
  });

  it("D-170 · before he says yes he is told that a view's button changes rows; his views changed meanwhile, he looks again", () => {
    const spec: OwnViewSpec = {
      ...PLAIN,
      slots: [{ id: "f_paginas", name: "Páginas", kind: "number" }],
      pieces: [{ type: "title" }, { type: "button", label: "Vaciar", set: { f_paginas: 0 } }],
    };
    const { text } = packed(a, { pages: [page] });
    const own = pkgOf(text);
    const with_ = JSON.stringify({ ...own, views: [{ ...own.views[0], spec }] });
    const b = account();
    expect(seen(b, text).pages[0]?.can).toEqual([]);
    const plan = seen(b, with_);
    expect(plan.pages[0]?.can).toMatchObject([{ name: "Libro", action: "update" }]);
    view(b, "Ficha", PLAIN);
    expect(installPackage(b, { text: with_, seen: plan.seen }, OWNER)).toEqual({
      refused: "stale",
    });
    expect(listViews(b)).toHaveLength(1);
  });

  it("D-170 · AU-145 · no row's id goes in a drawing, nor the view a table had before, nor a column that does not go", () => {
    const row = newId("e");
    const spec: OwnViewSpec = {
      ...PLAIN,
      pieces: [{ type: "title" }, { type: "note", text: `Mira ${row}` }],
    };
    const noted = view(a, "Con nota", spec);
    const made = packed(a, { views: [noted.id] });
    expect(made.text).not.toContain(row);
    expect(made.left).toContainEqual({ what: "rows", n: 1 });
    // A table again, it still keeps which view it had: here, and not in the file.
    const block = getPage(a, page)?.spec.blocks[0] as { view: object };
    const blocks = [{ ...block, view: { ...block.view, layout: "table" } }];
    const was = createPage(a, { title: "Tabla", spec: { version: 1, blocks } }, "d_portatil").id;
    expect(table(a, was)?.view.own?.view).toBe(ficha.id);
    const plain = packed(a, { pages: [was] });
    expect(plain.text).not.toContain(ficha.id);
    expect(plain.holds.views).toEqual([]);
    a.applySchema({ op: "archive_field", type: "t_libro", field: "f_paginas" } as never, {
      actor: "user",
    });
    expect(table(a, page)?.view.own?.slots).toHaveProperty("f_paginas");
    const gone = pkgOf(packed(a, { pages: [page] }).text);
    expect(gone.pages[0]?.spec.blocks[0]).toMatchObject({ view: { own: { slots: {} } } });
  });

  it("D-170 · with no room for its views nothing of it is installed, nor brought back", () => {
    const { text } = packed(a, { pages: [page] });
    const b = account();
    const fill = (n: number) => {
      while (listViews(b).length < n)
        view(b, `V ${listViews(b).length}`, {
          ...PLAIN,
          pieces: [{ type: "title" }, { type: "note", text: `n ${listViews(b).length}` }],
        });
    };
    const p = install(b, text);
    ok(removePackage(b, p.id, OWNER));
    fill(OWN_LIMITS.views);
    const full = { refused: "views-full", max: OWN_LIMITS.views };
    expect(restorePackage(b, p.id, OWNER)).toEqual(full);
    expect(getPage(b, p.pages[0]?.id as string)).toBeNull();
    expect(previewPackage(b, { text }, OWNER)).toEqual(full);
    expect(packagesView(b).packages).toEqual([]);
  });

  it("D-170 · «Quitar» takes its views to the trash but the ones a tab or a page of his draws with, and «Deshacer» brings them back", () => {
    const { text } = packed(a, { pages: [page], views: [listViews(a)[1]?.id as string] });
    const b = account();
    const p = install(b, text);
    const [two, one] = p.views.map((v) => v.id) as [string, string];
    expect(ok(removePackage(b, p.id, OWNER)).stays).toEqual([]);
    expect([getView(b, one), getView(b, two)]).toEqual([null, null]);
    const back = ok(restorePackage(b, p.id, OWNER));
    expect(back.views).toEqual(p.views);
    expect(table(b, p.pages[0]?.id as string)?.view.own?.view).toBe(one);
    seed(b, [{ key: "juego", name: "Juego", folder: "juegos/" }], {});
    const type = "t_juego";
    placeView(b, two, { type, slots: {} });
    expect(ok(removePackage(b, p.id, OWNER)).stays).toContainEqual({
      what: "view",
      name: "Suelta",
      why: "used",
    });
    expect(getView(b, two)).not.toBeNull();
    expect(tabsOf(b, type).at(-1)?.own?.view).toBe(two);
  });

  it("D-170 · «Quitar» takes a view whose only tab goes with its collection, leaves the one a page of his has, and one of two packages until the last", () => {
    const { text } = packed(a, { pages: [page] });
    const b = account();
    const p = install(b, text);
    const id = p.views[0]?.id as string;
    const type = table(b, p.pages[0]?.id as string)?.source as string;
    placeView(b, id, { type, slots: {} });
    expect(ok(removePackage(b, p.id, OWNER)).stays).toEqual([]);
    expect(getView(b, id)).toBeNull();
    ok(restorePackage(b, p.id, OWNER));
    expect(getView(b, id)).not.toBeNull();

    const c = account();
    books(c);
    const [one, two] = [install(c, text), install(c, text)];
    expect(listViews(c)).toHaveLength(1);
    const same = one.views[0]?.id as string;
    ok(removePackage(c, one.id, OWNER));
    expect(getView(c, same)).not.toBeNull();
    expect(table(c, two.pages[0]?.id as string)?.view.own?.view).toBe(same);
    const mine = {
      version: 1,
      blocks: [
        {
          id: "b_1",
          type: "database",
          source: "t_libro",
          view: { layout: "own", own: { view: same, slots: {} } },
        },
      ],
    } as PageSpec;
    const his = createPage(c, { title: "Mía", spec: mine }, "d_portatil").id;
    expect(ok(removePackage(c, two.id, OWNER)).stays).toContainEqual({
      what: "view",
      name: "Ficha",
      why: "used",
    });
    expect(table(c, his)?.view.own?.view).toBe(same);
    expect(getView(c, same)).not.toBeNull();
  });
});
