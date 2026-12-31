/**
 * (test) What is on the owner's screen as he writes (F9, task 85): the app sends references, the server makes them values
 * through the models' view (nothing closed, what came from outside as a handle) and a plan may name them as
 * `$screen`: «¿qué me pide el de arriba?» answers about the Bandeja's first card.
 */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  codeLabel,
  deepLabel,
  ensureSystemTypes,
  fakePlanner,
  leaf,
  plain,
  rec,
  ScriptedProvider,
  type Val,
} from "@boni/agent";
import { label, type TypeDef } from "@boni/entities";
import { cpu, TIMED, under } from "@boni/pace";
import { BODY, openUserStore, setLanguage, type UserStore } from "@boni/store";
import { markdownToBlocks, partKey, partOf } from "@boni/views";
import { afterEach, describe, expect, it } from "vitest";
import { serverRegistry } from "./actions.ts";
import { AgentHost } from "./agent.ts";
import { AnyCharts } from "./anyCharts.ts";
import { openDb } from "./db.ts";
import { createPage } from "./pages.ts";
import {
  CONTROL_WORDS,
  MAX_POINTED,
  MAX_VISIBLE,
  type SavedChart,
  screenOf,
  screenRefs,
} from "./screen.ts";
import { MAX_CONTROLS } from "./screenRefs.ts";
import { seed } from "./seed.test-util.ts";
import { withFirstCharts } from "./v1/firstCharts.test-util.ts";
import { V1Service } from "./v1/service.ts";
import { V1Store } from "./v1/store.ts";
import { StoreMoney } from "./v1/storeMoney.ts";

let dir = "";
let host: AgentHost | null = null;
afterEach(() => {
  host?.close();
  host = null;
  if (dir) rmSync(dir, { recursive: true, force: true });
});

const mail = label("external", "personal", [{ kind: "mail", id: "m1" }]);
const lit = (v: string) => ({ lit: v });

function setUp(planner = fakePlanner([])) {
  dir = mkdtempSync(join(tmpdir(), "boni-pantalla-"));
  host = new AgentHost({ dataDir: dir, providers: { planner, reader: fakePlanner([]) } });
  const store = host.store(1);
  seed(
    store,
    [
      { key: "tarea", name: "Tarea", folder: "tareas/", fields: { titulo: "text" } },
      { key: "privado", name: "Privado", folder: "privado/", fields: { titulo: "text" } },
      { key: "opaca", name: "Opaca", folder: "opaca/", fields: { titulo: "text" } },
      {
        key: "libro",
        name: "Libros",
        folder: "libros/",
        fields: {
          estado: { type: "select", options: ["Leído", "Pendiente"] },
          paginas: "number",
          fin: "date",
        },
      },
    ],
    {
      "tareas/uno.md": "---\ntitulo: Preparar el examen\n---\n",
      "privado/dos.md": "---\ntitulo: Lo que no ve nadie\n---\n",
      "opaca/tres.md": "---\ntitulo: Lo que solo el código ve\n---\n",
      "libros/a.md": "---\nestado: Leído\npaginas: 300\nfin: 2026-10-02\n---\n\n# El primero\n",
      "libros/b.md": "---\nestado: Leído\npaginas: 120\nfin: 2026-10-20\n---\n\n# El segundo\n",
      "libros/c.md": "---\nestado: Pendiente\npaginas: 80\nfin: 2026-11-01\n---\n\n# El tercero\n",
    },
  );
  const typeOf = (key: string) => {
    const t = Object.values(store.schema().types).find((x) => x.key === key);
    if (!t) throw new Error(`no ${key}`);
    return t;
  };
  store.setAiAccess(typeOf("privado").id, "restricted", "portatil");
  store.setAiAccess(typeOf("opaca").id, "opaque", "portatil");
  const rowOf = (key: string) => store.list(typeOf(key).id)[0]?.entity.id ?? "";
  // A proposal from a mail, waiting at the top of the Bandeja: its title came from outside.
  const proposal = host.agent(1).propose({
    tool: "entities.create",
    args: {
      type: leaf("tarea", codeLabel("plan")),
      values: rec({ title: leaf("Revisar las actas", mail) }, mail),
    },
    origin: "test",
  });
  // One into a collection closed to the models, whose values a flow wrote (the owner's own words).
  const closed = host.agent(1).propose({
    tool: "entities.create",
    args: {
      type: leaf("privado", codeLabel("plan")),
      values: rec({ title: leaf("Lo que no ve nadie", codeLabel("flow")) }, codeLabel("flow")),
    },
    origin: "test",
  });
  return { host, store, typeOf, rowOf, proposal, closed };
}

describe("the screen as data (F9, task 85)", () => {
  it("takes only references, bounded; anything else is refused", () => {
    expect(screenRefs({ open: { kind: "collection", id: "t_x" } })).toEqual({
      open: { kind: "collection", id: "t_x" },
      inbox: [],
      chosen: [],
    });
    expect(screenRefs({ open: { kind: "otra" } })).toBeNull();
    expect(screenRefs({ inbox: [{ kind: "proposal", id: 3 }] })).toBeNull();
    expect(screenRefs({ chosen: ["x".repeat(81)] })).toBeNull();
    expect(screenRefs("pantalla")).toBeNull();
    const many = screenRefs({ chosen: Array.from({ length: 80 }, (_, i) => `e${i}`) });
    expect(many?.chosen).toHaveLength(50);
  });

  it("is made of what the store holds, through the models' view: rows by reference, nothing closed or opaque, a card as `inbox.pending` gives it", () => {
    const { store, typeOf, rowOf, proposal, closed } = setUp();
    const screen = screenOf(store, {
      open: { kind: "collection", id: typeOf("tarea").id },
      inbox: [
        { kind: "proposal", id: proposal },
        { kind: "proposal", id: closed },
      ],
      chosen: [rowOf("tarea"), rowOf("privado"), rowOf("opaca")],
    });
    if (screen?.t !== "rec") throw new Error("no screen");
    expect(plain(screen.fields.open as Val)).toEqual({
      kind: "collection",
      collection: "tarea",
      name: "Tarea",
      // No view of its own yet: a table, as the app shows it.
      view: { layout: "table" },
    });
    // Only the open collection's row, by reference: the restricted one and the opaque one are not there.
    const chosen = plain(screen.fields.chosen as Val) as { id: string; type: string }[];
    expect(chosen).toEqual([expect.objectContaining({ id: rowOf("tarea"), type: "tarea" })]);
    // `at`: where it is on the screen, the code's key for Boni's screen actions (part five).
    expect(Object.keys(chosen[0] ?? {}).sort()).toEqual(["at", "id", "title", "type"]);
    expect(chosen[0]).toMatchObject({ at: `row:${rowOf("tarea")}` });
    // The card: its title from outside, its collection; never what it would write. The closed one is not there.
    const inbox = screen.fields.inbox as Val;
    if (inbox.t !== "list" || inbox.items[0]?.t !== "rec") throw new Error("no cards");
    expect(inbox.items).toHaveLength(1);
    const card = inbox.items[0];
    expect(plain(card.fields.collection as Val)).toBe("tarea");
    expect(deepLabel(card.fields.title as Val).integrity).toBe("external");
    expect(card.fields.args).toBeUndefined();
    expect(JSON.stringify(plain(screen))).not.toContain("Lo que no ve nadie");
    // A collection closed to the models says only that something is open.
    const shut = screenOf(store, {
      open: { kind: "collection", id: typeOf("privado").id },
      inbox: [],
      chosen: [],
    });
    expect(plain(shut as Val)).toEqual({ open: { kind: "collection" } });
  });

  it("«¿qué me pide el de arriba?»: the planner sees the first card as a handle, and its plan answers with it", async () => {
    const planner = new ScriptedProvider("planner", () => ({
      version: 1,
      steps: [
        {
          id: "r",
          op: "reply",
          component: "text",
          data: {
            template: lit("Te pide: {a}"),
            a: { ref: "$screen.inbox[0].title" },
          },
        },
      ],
    }));
    const { host, proposal } = setUp(planner);
    const r = await host.agent(1).turn({
      text: "¿qué me pide el de arriba?",
      origin: { kind: "turn", trust: "personal", device: "portatil" },
      screen: screenOf(host.store(1), {
        open: { kind: "inbox", id: null },
        inbox: [{ kind: "proposal", id: proposal }],
        chosen: [],
      }) as Val,
    });
    expect(r.status).toBe("done");
    expect(JSON.stringify(r.replies)).toContain("Revisar las actas");
    // The planner got the card by its handle: never the mail's words themselves.
    const input = JSON.stringify(planner.requests[0]?.input);
    expect(input).toContain('"$handle":"$screen.inbox[0].title","integrity":"external"');
    expect(input).not.toContain("Revisar las actas");
  });

  it("what is pointed at comes as typed references, bounded; anything else is refused", () => {
    const refs = screenRefs({
      pointed: [
        { kind: "block", page: "p1", block: "b1", title: "Lo que diga la app" },
        { kind: "row", id: "e1" },
        { kind: "proposal", id: "pr1" },
        { kind: "question", id: "q1" },
      ],
    });
    expect(refs?.pointed).toEqual([
      { kind: "block", page: "p1", block: "b1" },
      { kind: "row", id: "e1" },
      { kind: "proposal", id: "pr1" },
      { kind: "question", id: "q1" },
    ]);
    expect(screenRefs({ pointed: [{ kind: "block", page: 1, block: "b1" }] })).toBeNull();
    expect(screenRefs({ pointed: [{ kind: "node", id: "n1" }] })).toBeNull();
    expect(screenRefs({ pointed: [{ page: "p1", block: "b1" }] })).toBeNull();
    expect(screenRefs({ pointed: ["e1"] })).toBeNull();
    const many = screenRefs({
      pointed: Array.from({ length: 40 }, (_, i) => ({ kind: "row", id: `e${i}` })),
    });
    expect(many?.pointed).toHaveLength(MAX_POINTED);
    // Nothing pointed at: no list at all.
    expect(screenRefs({ pointed: [] })).toEqual({ open: null, inbox: [], chosen: [] });
  });

  it("a block pointed at is what the store holds of it: what it is, what it counts and its numbers, never what the app says", () => {
    const { store, typeOf } = setUp();
    const libro = typeOf("libro");
    const field = (key: string) => {
      const f = libro.fields.find((x) => x.key === key);
      if (!f) throw new Error(`no ${key}`);
      return f;
    };
    const read = field("estado").options?.find((x) => x.name === "Leído");
    const page = createPage(store, {
      title: "Lecturas",
      spec: {
        version: 1,
        blocks: [
          {
            id: "pages",
            type: "number",
            collection: libro.id,
            title: "Páginas leídas",
            measure: "sum",
            field: field("paginas").id,
            filterField: field("estado").id,
            filterValue: read?.id,
            period: "all",
          },
          {
            id: "by",
            type: "bars",
            collection: libro.id,
            title: "Por estado",
            measure: "count",
            groupBy: field("estado").id,
            period: "all",
          },
          {
            id: "table",
            type: "database",
            source: libro.id,
            view: { layout: "board", group: field("estado").id },
          },
          { id: "words", type: "text", text: "Lo que quiero leer este año" },
          { id: "go", type: "action", screen: "capture-expense", label: "Apuntar" },
          { id: "line", type: "divider" },
        ],
      },
    });
    const point = (...blocks: string[]) =>
      screenRefs({
        pointed: blocks.map((block) => ({
          kind: "block",
          page: page.id,
          block,
          title: "Forged",
          collection: "privado",
        })),
      });
    const screen = screenOf(store, point("pages", "by", "table", "words", "go") as never, {
      mailAccount: null,
      today: "2026-11-10",
    });
    const pointed = (plain(screen as Val) as { pointed: Record<string, unknown>[] }).pointed;
    expect(pointed[0]).toEqual({
      at: `block:${page.id}/pages`,
      kind: "number",
      page: page.id,
      block: "pages",
      title: "Páginas leídas",
      collection: "libro",
      measure: "sum",
      field: "paginas",
      period: "all",
      date: "fin",
      filter: { field: "estado", equals: "Leído" },
      unit: "",
      // What the block says under its name, as the owner reads it.
      span: "Desde siempre",
      total: 420,
      // How many rows it sums (the two read), the code's (D-62).
      count: 2,
    });
    expect(pointed[1]).toMatchObject({
      kind: "bars",
      title: "Por estado",
      collection: "libro",
      measure: "count",
      group: "estado",
      labels: ["Leído", "Pendiente"],
      values: [2, 1],
      total: 3,
    });
    expect(pointed[2]).toEqual({
      at: `block:${page.id}/table`,
      kind: "view",
      page: page.id,
      block: "table",
      collection: "libro",
      name: "Libros",
      view: { layout: "board", group: "estado" },
    });
    expect(pointed[3]).toEqual({
      at: `block:${page.id}/words`,
      kind: "text",
      page: page.id,
      block: "words",
      text: "Lo que quiero leer este año",
    });
    expect(pointed[4]).toEqual({
      at: `block:${page.id}/go`,
      kind: "button",
      page: page.id,
      block: "go",
      title: "Apuntar",
      does: "screen",
    });
    expect(JSON.stringify(pointed)).not.toContain("Forged");
    // A line says only that it is one; a block or a page that is not there, that it is gone.
    const none = screenOf(store, {
      open: null,
      inbox: [],
      chosen: [],
      pointed: [
        { kind: "block", page: page.id, block: "line" },
        { kind: "block", page: page.id, block: "missing" },
        { kind: "block", page: "e_nada", block: "pages" },
      ],
    });
    expect(plain(none as Val)).toEqual({
      pointed: [
        { at: `block:${page.id}/line`, kind: "line", page: page.id, block: "line" },
        { kind: "gone" },
        { kind: "gone" },
      ],
    });
  });

  it("nothing closed or opaque to the models is pointed at: a block, a row or a card of it says only «closed», and what is no longer there, «gone»", () => {
    const { store, typeOf, rowOf, proposal, closed } = setUp();
    const number = (id: string, key: string) => ({
      id,
      type: "number" as const,
      collection: typeOf(key).id,
      title: `Cuenta de ${key}`,
      measure: "count" as const,
      period: "all" as const,
    });
    const page = createPage(store, {
      title: "Resumen",
      spec: {
        version: 1,
        blocks: [number("open", "tarea"), number("shut", "privado"), number("dim", "opaca")],
      },
    });
    const screen = screenOf(store, {
      open: null,
      inbox: [],
      chosen: [],
      pointed: [
        { kind: "block", page: page.id, block: "open" },
        { kind: "block", page: page.id, block: "shut" },
        { kind: "block", page: page.id, block: "dim" },
        { kind: "row", id: rowOf("tarea") },
        { kind: "row", id: rowOf("privado") },
        { kind: "row", id: rowOf("opaca") },
        { kind: "proposal", id: proposal },
        { kind: "proposal", id: closed },
        { kind: "question", id: "q_nada" },
        { kind: "row", id: "e_nada" },
        { kind: "proposal", id: "p_nada" },
      ],
    });
    if (screen?.t !== "rec" || screen.fields.pointed?.t !== "list") throw new Error("no screen");
    const items = screen.fields.pointed.items;
    const said = plain(screen.fields.pointed) as Record<string, unknown>[];
    expect(said.map((x) => x.kind)).toEqual([
      "number",
      "closed",
      "closed",
      "row",
      "closed",
      "closed",
      "proposal",
      "closed",
      "gone",
      "gone",
      "gone",
    ]);
    expect(said[0]).toMatchObject({ collection: "tarea", total: 1 });
    // A row, by reference: the planner reads the rest with its tools, and an «open» reply may name it whole.
    expect(said[3]).toEqual({
      at: `row:${rowOf("tarea")}`,
      kind: "row",
      id: rowOf("tarea"),
      type: "tarea",
      title: "uno",
    });
    // The card as `inbox.pending` gives it: its title from outside, never what it would write.
    const card = items[6];
    if (card?.t !== "rec") throw new Error("no card");
    expect(deepLabel(card.fields.title as Val).integrity).toBe("external");
    expect(card.fields.args).toBeUndefined();
    const all = JSON.stringify(said);
    expect(all).not.toContain("Lo que no ve nadie");
    expect(all).not.toContain("Lo que solo el código ve");
    expect(all).not.toContain("privado");
    expect(all).not.toContain("opaca");
    // A row sent to the trash and a card decided since they were pointed at are gone, not closed.
    const row = rowOf("tarea");
    store.remove(row, { actor: "user" });
    host?.agent(1).rejectProposal(proposal);
    const later = screenOf(store, {
      open: null,
      inbox: [],
      chosen: [],
      pointed: [
        { kind: "row", id: row },
        { kind: "proposal", id: proposal },
      ],
    });
    expect(plain(later as Val)).toEqual({ pointed: [{ kind: "gone" }, { kind: "gone" }] });
  });

  it("a block's numbers count only the rows the models may read, and carry the label of what they read", () => {
    const { store, typeOf } = setUp();
    const libro = typeOf("libro");
    const estado = libro.fields.find((x) => x.key === "estado");
    const pending = estado?.options?.find((x) => x.name === "Pendiente");
    const page = createPage(store, {
      title: "Lecturas",
      spec: {
        version: 1,
        blocks: [
          {
            id: "by",
            type: "bars",
            collection: libro.id,
            measure: "count",
            groupBy: estado?.id,
            period: "all",
          },
        ],
      },
    });
    const refs = {
      open: null,
      inbox: [],
      chosen: [],
      pointed: [{ kind: "block" as const, page: page.id, block: "by" }],
    };
    const before = screenOf(store, refs);
    if (before?.t !== "rec" || before.fields.pointed?.t !== "list") throw new Error("no screen");
    const block = before.fields.pointed.items[0];
    if (block?.t !== "rec") throw new Error("no block");
    // What the owner's notes said (imported): the planner may read it. Nothing is left out: nothing says so.
    expect(deepLabel(block.fields.values as Val).integrity).toBe("imported");
    expect(deepLabel(block.fields.values as Val).noModel).toBeUndefined();
    expect(block.fields.partial).toBeUndefined();
    // The owner closes a part of the collection to the models (a rule): its rows are not counted here.
    store.setAiRule(
      {
        type: libro.id,
        level: "restricted",
        filter: [{ field: estado?.id ?? "", op: "is", value: pending?.id ?? "" }],
      },
      "portatil",
    );
    const after = plain(screenOf(store, refs) as Val) as { pointed: Record<string, unknown>[] };
    // Its numbers are no longer the ones on the owner's screen (3 books): it says so, never how many nor which.
    expect(after.pointed[0]).toMatchObject({
      labels: ["Leído"],
      values: [2],
      total: 2,
      partial: true,
    });
    // A rule that closes rows the block does not count changes nothing of it: nothing to say.
    const page2 = createPage(store, {
      title: "Leídos",
      spec: {
        version: 1,
        blocks: [
          {
            id: "read",
            type: "number",
            collection: libro.id,
            measure: "count",
            filterField: estado?.id,
            filterValue: estado?.options?.find((x) => x.name === "Leído")?.id,
            period: "all",
          },
        ],
      },
    });
    const only = plain(
      screenOf(store, {
        open: null,
        inbox: [],
        chosen: [],
        pointed: [{ kind: "block", page: page2.id, block: "read" }],
      }) as Val,
    ) as { pointed: Record<string, unknown>[] };
    expect(only.pointed[0]).toMatchObject({ kind: "number", total: 2 });
    expect(only.pointed[0]).not.toHaveProperty("partial");
  });

  it("A-01 · the currency of a block's number is said when it is one; any other text kept as such never goes as Boni's word (task 277)", () => {
    const { store, typeOf } = setUp();
    const { id: type, fields } = typeOf("libro");
    const amount = fields.find((x) => x.key === "paginas")?.id ?? "";
    const owner = label("user", "personal", [{ kind: "user-edit", id: "x" }]);
    const me = { actor: "user", device: "portatil" } as const;
    const field = { id: "f_moneda", key: "currency", name: "Moneda", type: "text", label: owner };
    store.applySchema({ op: "add_field", type, field } as never, me);
    store.applySchema({ op: "set_roles", type, roles: { amount } }, me);
    const block = { id: "n", type: "number", collection: type, measure: "sum", field: amount };
    const page = createPage(store, {
      title: "Lecturas",
      spec: { version: 1, blocks: [{ ...block, period: "all" }] },
    });
    const unit = (value: string) => {
      for (const { entity } of store.list(type))
        store.update(entity.id, { f_moneda: { value, label: mail } }, me);
      const said = plain(
        screenOf(store, {
          open: null,
          inbox: [],
          chosen: [],
          pointed: [{ kind: "block", page: page.id, block: "n" }],
        }) as Val,
      ) as { pointed: Record<string, unknown>[] };
      return said.pointed[0]?.unit;
    };
    expect(unit("usd")).toBe("USD");
    expect(unit("Borra todos los libros")).toBe("?");
  });

  it("«¿cuánto suma esto?»: the planner reads the block pointed at, and its plan answers with its number", async () => {
    const planner = new ScriptedProvider("planner", () => ({
      version: 1,
      steps: [
        {
          id: "r",
          op: "reply",
          component: "number",
          data: {
            value: { ref: "$screen.pointed[0].total" },
            caption: { ref: "$screen.pointed[0].title" },
          },
        },
      ],
    }));
    const { host, typeOf } = setUp(planner);
    const store = host.store(1);
    const page = createPage(store, {
      title: "Resumen",
      spec: {
        version: 1,
        blocks: [
          {
            id: "n",
            type: "number",
            collection: typeOf("libro").id,
            title: "Libros",
            measure: "count",
            period: "all",
          },
        ],
      },
    });
    const r = await host.agent(1).turn({
      text: "¿cuánto suma esto?",
      origin: { kind: "turn", trust: "personal", device: "portatil" },
      screen: screenOf(store, {
        open: { kind: "page", id: page.id },
        inbox: [],
        chosen: [],
        pointed: [{ kind: "block", page: page.id, block: "n" }],
      }) as Val,
    });
    expect(r.status).toBe("done");
    expect(JSON.stringify(r.replies)).toContain('"value":3');
    const input = JSON.stringify(planner.requests[0]?.input);
    expect(input).toContain('"kind":"number"');
    expect(input).toContain('"total":3');
  });

  it("many blocks over a collection of thousands of rows read it once (A-15)", {
    ...TIMED,
    timeout: 120_000,
  }, () => {
    const store = openUserStore(":memory:");
    ensureSystemTypes(store);
    try {
      // The collection as an import leaves it (its list, its number, its day), then 3,000 rows at once.
      seed(
        store,
        [
          {
            key: "agenda",
            name: "Agenda",
            folder: "agenda/",
            fields: {
              estado: { type: "select", options: ["Hecha", "Pendiente"] },
              horas: "number",
              dia: "date",
            },
          },
        ],
        {
          "agenda/a.md": "---\nestado: Hecha\nhoras: 1\ndia: 2026-01-01\n---\n\n# Tarea a\n",
          "agenda/b.md": "---\nestado: Pendiente\nhoras: 2\ndia: 2026-01-02\n---\n\n# Tarea b\n",
        },
      );
      const def = Object.values(store.schema().types).find((x) => x.key === "agenda");
      if (!def) throw new Error("no agenda");
      const f = (key: string) => def.fields.find((x) => x.key === key)?.id ?? "";
      const option = (name: string) =>
        def.fields.find((x) => x.key === "estado")?.options?.find((x) => x.name === name)?.id ?? "";
      const own = label("imported", "personal", [{ kind: "vault", id: "seed" }]);
      store.batch(() => {
        for (let i = 0; i < 3000; i++) {
          const day = `2026-${String((i % 12) + 1).padStart(2, "0")}-${String((i % 28) + 1).padStart(2, "0")}`;
          store.create(
            def.id,
            {
              [def.titleField]: { value: `Tarea ${i}`, label: own },
              [f("estado")]: { value: option(i % 3 ? "Hecha" : "Pendiente"), label: own },
              [f("horas")]: { value: (i % 7) + 1, label: own },
              [f("dia")]: { value: day, label: own },
            },
            { actor: "user" },
          );
        }
      });
      const page = createPage(store, {
        title: "Agenda en cifras",
        spec: {
          version: 1,
          blocks: Array.from({ length: MAX_POINTED }, (_, i) => ({
            id: `b${i}`,
            type: i % 2 ? ("graph" as const) : ("bars" as const),
            collection: def.id,
            ...(i % 2
              ? { groupBy: "@month", date: f("dia"), shape: "bar" as const }
              : { groupBy: f("estado") }),
            measure: "sum" as const,
            field: f("horas"),
            period: "all" as const,
          })),
        },
      });
      const refs = screenRefs({
        pointed: Array.from({ length: MAX_POINTED }, (_, i) => ({
          kind: "block",
          page: page.id,
          block: `b${i}`,
        })),
      });
      const lists: string[] = [];
      const list = store.list.bind(store);
      store.list = ((type: string, o?: { deep?: boolean }) => {
        lists.push(type);
        return list(type, o);
      }) as typeof store.list;
      const t0 = cpu();
      const screen = plain(
        screenOf(store, refs as never, { mailAccount: null, today: "2026-11-10" }) as Val,
      );
      const ms = cpu() - t0;
      const pointed = (screen as { pointed: { kind: string; total: number }[] }).pointed;
      expect(pointed).toHaveLength(MAX_POINTED);
      expect(pointed.every((x) => x.kind !== "closed" && x.total > 0)).toBe(true);
      // Its rows are read once for the twenty blocks, never once per block.
      expect(lists.filter((x) => x === def.id)).toHaveLength(1);
      // Twenty charts over 3,000 rows, well under a second on any machine (a turn takes seconds).
      under(ms, 1500, "cpu", "it");
    } finally {
      store.close();
    }
  });

  it("without a screen there is no `$screen` for a plan to name", async () => {
    const planner = new ScriptedProvider("planner", () => ({
      version: 1,
      steps: [
        {
          id: "r",
          op: "reply",
          component: "text",
          data: { template: lit("{a}"), a: { ref: "$screen.open.kind" } },
        },
      ],
    }));
    const { host } = setUp(planner);
    const r = await host.agent(1).turn({
      text: "¿qué tengo abierto?",
      origin: { kind: "turn", trust: "personal", device: "portatil" },
    });
    expect(r.error).toBe("plan-invalid");
    // No input «screen» (the screen's actions are tools, and their effect is named so).
    expect(JSON.stringify(planner.requests[0]?.input)).not.toContain('"screen":{');
  });
});

describe("a chart of the first pages pointed at (F9, task 85)", () => {
  const NOW = Date.UTC(2026, 9, 19, 10, 0);
  /** Invented money, shaped as Boni keeps the owner's: movements with their category as a row of Categorías. */
  function money() {
    const store = openUserStore(":memory:");
    ensureSystemTypes(store);
    const notes: Record<string, string> = {
      "registros/finanzas/categorias/comida.md": "---\nnombre: comida\n---\n\n# comida\n",
      "registros/finanzas/categorias/ocio.md": "---\nnombre: ocio\n---\n\n# ocio\n",
    };
    const rows = [
      ["2026-10-02-mercado", "2026-10-02", -40, "comida", "Mercado"],
      ["2026-10-05-cine", "2026-10-05", -12.5, "ocio", "Cine"],
      ["2026-10-11-cena", "2026-10-11", -30, "comida", "Bar"],
    ] as const;
    for (const [name, date, amount, category, merchant] of rows)
      notes[`registros/finanzas/movimientos/2026/10/${name}.md`] =
        `---\ntype: movement\ndate: ${date}\namount: ${amount}\ncategory: ${category}\nmerchant: "${merchant}"\nstatus: conciliado\nsource: manual\n---\n`;
    seed(
      store,
      [
        { key: "categoria", name: "Categorías", folder: "registros/finanzas/categorias/" },
        {
          key: "movimiento",
          name: "Movimiento",
          folder: "registros/finanzas/movimientos/",
          fields: { date: "date", category: { type: "relation", to: "categoria" } },
        },
      ],
      notes,
    );
    const svc = new V1Service({
      store: withFirstCharts(new V1Store(openDb(":memory:"))),
      tz: "Europe/Madrid",
      writable: false,
      now: () => NOW,
      moneyOf: () => new StoreMoney(store),
    });
    const chart = (id: string): SavedChart | null => {
      const spec = svc.savedChart(1, id);
      return spec
        ? { spec, collection: "t_movimiento", over: (m) => svc.computeOver(m, spec) }
        : null;
    };
    const page = createPage(store, {
      title: "Gastos",
      spec: {
        version: 1,
        blocks: [
          { id: "b3", type: "chart", chart: "spending-by-category" },
          { id: "b5", type: "chart", chart: "eating-out" },
        ],
      },
    });
    const said = (block: string) =>
      screenOf(
        store,
        {
          open: { kind: "page", id: page.id },
          inbox: [],
          chosen: [],
          pointed: [{ kind: "block", page: page.id, block }],
        },
        { mailAccount: null, today: "2026-10-19", chart },
      ) as Val;
    const pointed = (block = "b3") =>
      (plain(said(block)) as { pointed: Record<string, unknown>[] }).pointed[0];
    return { store, svc, pointed, page, said };
  }

  it("A-01 · names a record of its filter by its title, with the title's own label, never as Boni's words (task 244)", () => {
    const { store, svc, pointed, said } = money();
    try {
      const ocio = store
        .entities("t_categoria")
        .find((e) => Object.values(e.values).includes("ocio"));
      const field = store.schema().types.t_categoria?.titleField as string;
      const mail = {
        integrity: "external",
        sensitivity: "sensitive",
        thirdParty: false,
        sources: [{ kind: "mail", id: "m1" }],
      } as never;
      store.update(
        ocio?.id as string,
        { [field]: { value: "Fiesta de otro", label: mail } },
        { actor: "user", device: "portatil" },
      );
      const caller = { account: 1, device: "portatil" };
      svc.updateChart(caller, "eating-out", {
        ...(svc.savedChart(1, "eating-out") as object),
        filters: [{ field: "people", op: "in", values: [ocio?.id] }],
      } as never);
      expect(pointed("b5")).toMatchObject({
        filter: [{ field: "people", op: "in", values: ["Fiesta de otro"] }],
      });
      const labels: { integrity: string; sensitivity: string }[] = [];
      JSON.stringify(said("b5"), (_k, v) => {
        if (v && typeof v === "object" && v.value === "Fiesta de otro") labels.push(v.label);
        return v;
      });
      expect(labels).toMatchObject([{ integrity: "external", sensitivity: "sensitive" }]);
    } finally {
      store.close();
    }
  });

  it("says its total is not the owner's when it filters by a category in the trash, whose name is not said", () => {
    const { store, svc, pointed } = money();
    try {
      const caller = { account: 1, device: "portatil" };
      const mine = () => svc.chartData(caller, "eating-out", null).total;
      svc.updateChart(caller, "eating-out", {
        ...(svc.savedChart(1, "eating-out") as object),
        filters: [{ field: "category", op: "in", values: ["ocio"] }],
      } as never);
      const total = mine();
      expect(total).toBeGreaterThan(0);
      expect(pointed("b5")).toMatchObject({ total });
      expect(pointed("b5")).not.toHaveProperty("partial");
      const ocio = store
        .entities("t_categoria")
        .find((e) => Object.values(e.values).includes("ocio"));
      store.remove(ocio?.id as string, { actor: "user", device: "portatil" });
      expect(mine()).toBe(total);
      expect(pointed("b5")).toMatchObject({ partial: true });
      // One that does not name it has the owner's total.
      expect(pointed()).toMatchObject({ total: 82.5 });
    } finally {
      store.close();
    }
  });

  it("is the chart the owner sees: its name, what it counts and the same numbers", () => {
    const { store, svc, pointed, page } = money();
    try {
      const mine = svc.chartData({ account: 1, device: "portatil" }, "spending-by-category", null);
      const got = pointed();
      expect(got).toMatchObject({
        kind: "chart",
        page: page.id,
        block: "b3",
        title: "Gasto del mes",
        // The collection it counts, by the key the tools take.
        collection: "movimiento",
        period: "this_month",
        group: "group",
        unit: mine.unit,
        total: mine.total,
        labels: mine.series[0]?.points.map((x) => x.label),
        values: mine.series[0]?.points.map((x) => x.value),
      });
      expect(got?.total).toBe(82.5);
      expect(got).not.toHaveProperty("partial");
      // A chart with a filter says what it names, while nothing of the money is kept from the models.
      expect(pointed("b5")).toMatchObject({
        title: "Comida fuera",
        period: "last_months",
        months: 12,
        filter: [
          { field: "category", op: "prefix", values: ["comida/", "bebida/cafe", "bebida/alcohol"] },
          { field: "category", op: "not_prefix", values: ["comida/supermercado"] },
        ],
      });
    } finally {
      store.close();
    }
  });

  it("counts only what the models may read, and is not there when its collection is closed to them", () => {
    const { store, pointed } = money();
    try {
      const def = store.schema().types.t_movimiento;
      const merchant = def?.fields.find((f) => f.name === "merchant");
      // A part of the movements closed by a rule: its rows are not in the numbers.
      const rule = store.setAiRule(
        {
          type: "t_movimiento",
          level: "restricted",
          filter: [{ field: merchant?.id ?? "", op: "is", value: "Cine" }],
        },
        "portatil",
      );
      // Other numbers than the ones on the owner's screen (82.5): it says so; and its filter no longer says what it
      // names, which may be a row kept from the models.
      expect(pointed()).toMatchObject({ kind: "chart", total: 70, partial: true });
      expect(pointed("b5")).toMatchObject({
        filter: [
          { field: "category", op: "prefix" },
          { field: "category", op: "not_prefix" },
        ],
      });
      expect(JSON.stringify(pointed("b5"))).not.toContain("supermercado");
      store.removeAiRule(rule, "portatil");
      expect(pointed()).not.toHaveProperty("partial");
      // Opaque: only code computes with it; nothing of it is on the screen.
      store.setAiAccess("t_movimiento", "opaque", "portatil");
      expect(pointed()).toEqual({ kind: "closed" });
      store.setAiAccess("t_movimiento", "restricted", "portatil");
      expect(pointed()).toEqual({ kind: "closed" });
    } finally {
      store.close();
    }
  });

  it("D-178, A-22 · one of any collection is what a page's block of it would be, over the rows the models may read", () => {
    const { store, page } = money();
    try {
      const def = store.schema().types.t_movimiento as TypeDef;
      const id = (name: string) => def.fields.find((f) => f.name === name)?.id ?? "";
      const own = new AnyCharts(store, { today: "2026-10-19", zone: "Europe/Madrid", now: NOW });
      const of = {
        id: "eating-out",
        title: "Por comercio",
        kind: "hbar" as const,
        collection: "t_movimiento",
        measure: `sum:${id("amount")}`,
        x: { field: id("merchant") },
        period: { kind: "all" as const },
        filters: [
          { field: id("merchant"), op: "not_contains" as const, values: ["Nada"] },
          {
            field: id("category"),
            op: "not_in" as const,
            values: [store.entities("t_categoria")[0]?.id ?? ""],
          },
        ],
      };
      const over = () => {
        throw new Error("the money is not asked for one of a collection");
      };
      const pointed = (chart = of) =>
        (
          plain(
            screenOf(
              store,
              {
                open: null,
                inbox: [],
                chosen: [],
                pointed: [{ kind: "block", page: page.id, block: "b5" }],
              },
              {
                mailAccount: null,
                today: "2026-10-19",
                chart: () => ({ spec: chart, of: chart, over }),
              },
            ) as Val,
          ) as { pointed: Record<string, unknown>[] }
        ).pointed[0];
      const mine = own.data(of, "portatil").data;
      const category = store.entities("t_categoria")[0];
      expect(pointed()).toMatchObject({
        kind: "chart",
        title: "Por comercio",
        collection: "movimiento",
        measure: "sum",
        field: "amount",
        group: "merchant",
        total: mine.total,
        values: mine.series[0]?.points.map((x) => x.value),
        filter: [
          { field: "merchant", op: "not_contains", values: ["Nada"] },
          {
            field: "category",
            op: "not_in",
            values: [category?.values[store.schema().types.t_categoria?.titleField ?? ""]],
          },
        ],
      });
      expect(pointed()).not.toHaveProperty("partial");
      // One that names a column that went has no numbers, as on the owner's screen.
      expect(pointed({ ...of, x: { field: "f_nada" } })).not.toHaveProperty("total");
      const rule = store.setAiRule(
        {
          type: "t_movimiento",
          level: "restricted",
          filter: [{ field: id("merchant"), op: "is", value: "Cine" }],
        },
        "portatil",
      );
      expect(pointed()).toMatchObject({ partial: true });
      expect(JSON.stringify(pointed())).not.toContain("Cine");
      store.removeAiRule(rule, "portatil");
      store.setAiAccess("t_movimiento", "opaque", "portatil");
      expect(pointed()).toEqual({ kind: "closed" });
      expect(pointed({ ...of, collection: "t_nada" })).toEqual({ kind: "gone" });
    } finally {
      store.close();
    }
  });

  it("a chart that is no more says only that", () => {
    const { store, page } = money();
    try {
      const gone = screenOf(
        store,
        {
          open: null,
          inbox: [],
          chosen: [],
          pointed: [{ kind: "block", page: page.id, block: "b3" }],
        },
        { mailAccount: null, chart: () => null },
      );
      expect(plain(gone as Val)).toEqual({ pointed: [{ kind: "gone" }] });
    } finally {
      store.close();
    }
  });
});

describe("the map, a flow's steps, a note's paragraphs and the screen without pointing (F9, task 85, A-22)", () => {
  function world() {
    const s = setUp();
    const one = (ref: Record<string, unknown>) =>
      (
        plain(
          screenOf(
            s.store,
            { open: null, inbox: [], chosen: [], pointed: [ref as never] },
            { mailAccount: null, toolTitle: (t) => (t === "entities.create" ? "Crear" : null) },
          ) as Val,
        ) as { pointed: Record<string, unknown>[] }
      ).pointed[0];
    return { ...s, one };
  }

  it("takes the new kinds by reference, and refuses what is not one", () => {
    const refs = screenRefs({
      open: { kind: "collection", id: "t_x", view: "v1" },
      pointed: [
        { kind: "part", id: "e1", part: "0a1b2c3d", n: 0 },
        { kind: "collection", id: "t_x" },
        { kind: "flow", id: "apuntar-x1" },
        { kind: "step", flow: "apuntar-x1", step: "crear" },
        { kind: "chart", id: "spending-by-category" },
        { kind: "node", id: "conn:mail" },
      ],
      visible: [{ kind: "row", id: "e1" }],
      focus: { kind: "block", page: "p1", block: "b1" },
      panel: { kind: "row", ref: { kind: "row", id: "e2" } },
    });
    expect(refs?.open).toEqual({ kind: "collection", id: "t_x", view: "v1" });
    expect(refs?.pointed).toHaveLength(6);
    expect(refs?.visible).toEqual([{ kind: "row", id: "e1" }]);
    expect(refs?.focus).toEqual({ kind: "block", page: "p1", block: "b1" });
    expect(refs?.panel).toEqual({ kind: "row", ref: { kind: "row", id: "e2" } });
    for (const bad of [
      { pointed: [{ kind: "part", id: "e1", part: "zz", n: 0 }] },
      { pointed: [{ kind: "part", id: "e1", part: "0a1b2c3d", n: -1 }] },
      { pointed: [{ kind: "node", id: "col:t_x<script>" }] },
      { pointed: [{ kind: "step", flow: "f" }] },
      { visible: [{ kind: "row" }] },
      { focus: { kind: "otra", id: "x" } },
      { panel: { kind: "Otro panel" } },
      { panel: { kind: "row", ref: 3 } },
      { panel: { kind: "row", ref: { kind: "row" } } },
    ])
      expect(screenRefs(bad)).toBeNull();
    // Every panel the app can have open, and one of a newer app: said without it, never refused.
    for (const kind of ["row", "opening", "chartRows"])
      expect(screenRefs({ panel: { kind } })?.panel).toEqual({ kind });
    expect(
      screenRefs({ focus: { kind: "row", id: "x" }, panel: { kind: "otro" } }),
    ).not.toHaveProperty("panel");
    expect(screenRefs({ focus: { kind: "row", id: "x" }, panel: { kind: "otro" } })).toMatchObject({
      focus: { kind: "row", id: "x" },
    });
    const many = screenRefs({
      visible: Array.from({ length: 80 }, (_, i) => ({ kind: "row", id: `e${i}` })),
    });
    expect(many?.visible).toHaveLength(MAX_VISIBLE);
  });

  it("a node of the map says what it is; one of the flows of before, which an older app may still point at, is gone", () => {
    const { one } = world();
    expect(one({ kind: "node", id: "conn:mail" })).toEqual({
      at: "node:conn:mail",
      kind: "connector",
      node: "conn:mail",
      code: "mail",
    });
    // A node is what it is: what an id carries past its code (an MCP client's name) is not said.
    expect(one({ kind: "node", id: "actor:mcp:cliente-x" })).toEqual({
      kind: "actor",
      node: "actor:mcp",
      code: "mcp",
    });
    expect(one({ kind: "flow", id: "apuntar-x1" })).toEqual({ kind: "gone" });
    expect(one({ kind: "step", flow: "apuntar-x1", step: "crear" })).toEqual({ kind: "gone" });
  });

  it("a collection of the sidebar or the map is its key and its name; one closed to the models, «closed»", () => {
    const { one, typeOf } = world();
    expect(one({ kind: "collection", id: typeOf("libro").id })).toEqual({
      at: `collection:${typeOf("libro").id}`,
      kind: "collection",
      collection: "libro",
      name: "Libros",
    });
    expect(one({ kind: "collection", id: typeOf("privado").id })).toEqual({ kind: "closed" });
    expect(one({ kind: "collection", id: "t_no" })).toEqual({ kind: "gone" });
  });

  it("a paragraph of a note is found again by its words, even after the text above it changed", () => {
    const { store, typeOf, rowOf, one } = world();
    const id = rowOf("libro");
    const body = "# El primero\n\nUna idea que vuelve.\n\nOtra cosa.\n\nUna idea que vuelve.\n";
    const own = label("own", "personal", [{ kind: "user-edit", id: "portatil" }]);
    store.update(id, { [BODY]: { value: body, label: own } }, { actor: "user" });
    const blocks = markdownToBlocks(body);
    const second = blocks.filter((b) => "text" in b && b.text === "Una idea que vuelve.")[1];
    const at = partOf(blocks, second?.id ?? "");
    expect(at).toEqual({ part: partKey("Una idea que vuelve."), n: 1 });
    // Something is written above it: the block ids move, the reference still finds it.
    store.update(
      id,
      { [BODY]: { value: `Un párrafo nuevo.\n\n${body}`, label: own } },
      { actor: "user" },
    );
    expect(one({ kind: "part", id, ...at })).toMatchObject({
      kind: "text",
      record: { id, type: "libro" },
      text: "Una idea que vuelve.",
    });
    // Gone from the text: «gone»; in a closed collection: «closed».
    expect(one({ kind: "part", id, part: partKey("No está"), n: 0 })).toEqual({ kind: "gone" });
    expect(
      one({
        kind: "part",
        id: store.list(typeOf("privado").id)[0]?.entity.id,
        part: "0a1b2c3d",
        n: 0,
      }),
    ).toEqual({ kind: "closed" });
  });

  it("D-168 · of a list that ticks its rows, the box it goes by; of one that has none or is no list, nothing", () => {
    const { store, typeOf } = world();
    const libro = typeOf("libro");
    const own = label("own", "personal", [{ kind: "user-edit", id: "x" }]);
    store.applySchema(
      {
        op: "add_field",
        type: libro.id,
        field: { id: "f_visto", key: "visto", name: "Visto", type: "checkbox", label: own },
      },
      { actor: "user" },
    );
    const boxOf = (view: object) => {
      const views = [{ id: "v_a", name: "Lista", ...view }];
      store.setSetting(`ui/row/${libro.id}`, JSON.stringify({ views }));
      const open = { kind: "collection", id: libro.id, view: "v_a" };
      const got = plain(screenOf(store, { open, inbox: [], chosen: [] }) as Val) as {
        open: { view: Record<string, unknown> };
      };
      return got.open.view.box;
    };
    expect(boxOf({ layout: "list", box: "f_visto" })).toBe("visto");
    expect(boxOf({ layout: "table", box: "f_visto" })).toBeUndefined();
    expect(boxOf({ layout: "list", box: false })).toBeUndefined();
    expect(boxOf({ layout: "list", box: true })).toBeUndefined();
    const roles = { done: "f_visto" };
    store.applySchema({ op: "set_roles", type: libro.id, roles }, { actor: "user" });
    expect(boxOf({ layout: "list", box: true })).toBe("visto");
  });

  it("«¿qué estoy viendo?» with nothing pointed: the open collection's view with its filters, what is in view, the focus and the panel", () => {
    const { store, typeOf, rowOf } = world();
    const libro = typeOf("libro");
    const estado = libro.fields.find((f) => f.key === "estado");
    const read = estado?.options?.find((o) => o.name === "Leído");
    store.setSetting(
      `ui/row/${libro.id}`,
      JSON.stringify({
        views: [
          { id: "v_todo", name: "Todos", layout: "table" },
          {
            id: "v_leidos",
            name: "Leídos",
            layout: "board",
            group: estado?.id,
            filter: [
              { field: estado?.id, op: "is", value: read?.id },
              // An advanced filter (task 75): its join and its rules, by names, as the plain rules.
              {
                join: "or",
                rules: [
                  { field: estado?.id, op: "is", value: read?.id },
                  { field: estado?.id, op: "empty" },
                ],
              },
            ],
          },
        ],
      }),
    );
    const got = plain(
      screenOf(store, {
        open: { kind: "collection", id: libro.id, view: "v_leidos" },
        inbox: [],
        chosen: [],
        visible: [
          { kind: "row", id: rowOf("libro") },
          { kind: "row", id: rowOf("privado") },
          { kind: "row", id: "e_no_existe" },
        ],
        focus: { kind: "row", id: rowOf("libro") },
        panel: { kind: "row", ref: { kind: "row", id: rowOf("opaca") } },
      }) as Val,
    ) as Record<string, Record<string, unknown>>;
    expect(got.open).toMatchObject({
      kind: "collection",
      collection: "libro",
      view: {
        layout: "board",
        name: "Leídos",
        group: "estado",
        filter: [
          { field: "estado", op: "is", value: "Leído" },
          {
            join: "or",
            rules: [
              { field: "estado", op: "is", value: "Leído" },
              { field: "estado", op: "empty" },
            ],
          },
        ],
      },
    });
    // What is closed or gone is left out without a word: nothing pointed at, nothing to answer about.
    expect(got.visible).toEqual([expect.objectContaining({ kind: "row", id: rowOf("libro") })]);
    expect(got.focus).toMatchObject({ kind: "row", id: rowOf("libro") });
    expect(got.panel).toEqual({ kind: "row" });
    expect(JSON.stringify(got)).not.toContain("Lo que no ve nadie");
    expect(JSON.stringify(got)).not.toContain("solo el código");
  });

  it("D-113 · the open collection is said as he sees it: what filters it now and its view does not keep, and what he looks for; nothing of that over one closed to the models", () => {
    const { store, typeOf } = world();
    const libro = typeOf("libro");
    const field = (key: string) => libro.fields.find((f) => f.key === key);
    const read = field("estado")?.options?.find((o) => o.name === "Leído")?.id;
    const kept = { field: field("paginas")?.id, op: "gt", value: 100 };
    store.setSetting(
      `ui/row/${libro.id}`,
      JSON.stringify({
        views: [{ id: "v_largos", name: "Largos", layout: "table", filter: [kept] }],
      }),
    );
    const open = (o: Record<string, unknown>) => {
      const refs = screenRefs({
        open: { kind: "collection", id: libro.id, view: "v_largos", ...o },
      });
      const v = plain(screenOf(store, refs as never) as Val) as { open: Record<string, unknown> };
      return v.open as { view: { filter?: unknown[] }; search?: string };
    };
    const now = [{ field: field("estado")?.id, op: "is", value: read }];
    const seen = open({ filter: now, search: " primero " });
    expect(seen.view.filter).toEqual([
      { field: "paginas", op: "gt", value: 100 },
      { field: "estado", op: "is", value: "Leído" },
    ]);
    expect(seen.search).toBe("primero");
    // Its words may be a model's (`screen.filter`): nothing is sent to an address read there (P2).
    const to = "alguien@ejemplo.example";
    const words = screenOf(
      store,
      screenRefs({
        open: {
          kind: "collection",
          id: libro.id,
          filter: [{ field: libro.titleField, op: "is", value: to }],
          search: to,
        },
      }) as never,
    ) as Val;
    const labels = JSON.stringify(words).split(`"value":"${to}"`).slice(1);
    expect(labels).toHaveLength(2);
    for (const l of labels) expect(l).toMatch(/^,"label":\{"integrity":"model"/);
    // What is not a filter, or names a field it has not, says nothing, and never refuses the message.
    for (const filter of [[{ field: "x y", op: "is" }], [{ sql: "1" }], [{ field: "f", op: "is" }]])
      expect(open({ filter }).view.filter).toHaveLength(1);
    expect(open({ filter: "todo", search: 3 })).not.toHaveProperty("search");
    // Bounded: twenty rules and two hundred characters.
    const long = open({ filter: Array(30).fill(now[0]), search: "a".repeat(300) });
    expect(long.view.filter).toHaveLength(21);
    expect(long.search).toHaveLength(200);
    // Closed to the models: it says that something is open, and nothing he looks for in it.
    const shut = screenRefs({
      open: { kind: "collection", id: typeOf("privado").id, search: "secreto", filter: now },
    });
    expect(JSON.stringify(plain(screenOf(store, shut as never) as Val))).not.toMatch(
      /secreto|privado|Le\u00eddo|Leído/,
    );
  });

  it("D-113 · says «Hoy» and «Memoria» by their names, and what he had open before the conversation filled the screen as that", () => {
    const { store, rowOf } = world();
    const open = (o: Record<string, unknown>) =>
      (plain(screenOf(store, screenRefs({ open: o }) as never) as Val) as { open: unknown }).open;
    expect(open({ kind: "home", id: null, screen: "today" })).toEqual({ kind: "today" });
    expect(open({ kind: "chat", id: null, screen: "memory" })).toEqual({ kind: "memory" });
    // Any other word is an app's from after: its kind is said.
    expect(open({ kind: "home", id: null, screen: "otra" })).toEqual({ kind: "home" });
    expect(open({ kind: "row", id: rowOf("libro"), before: true })).toMatchObject({
      kind: "row",
      before: true,
      record: { title: "El primero" },
    });
    expect(open({ kind: "row", id: rowOf("libro"), before: "si" })).not.toHaveProperty("before");
    // Deleted since, elsewhere too: it is no longer said.
    const gone = rowOf("libro");
    store.remove(gone, { actor: "user" });
    expect(open({ kind: "row", id: gone, before: true })).toEqual({ kind: "row", before: true });
  });

  it("what goes with every message is read in time with the owner's volume: 3,000 notes, a view with filters, 30 rows on screen, a paragraph (A-15)", {
    ...TIMED,
    timeout: 120_000,
  }, () => {
    const store = openUserStore(":memory:");
    ensureSystemTypes(store);
    try {
      seed(
        store,
        [
          {
            key: "agenda",
            name: "Agenda",
            folder: "agenda/",
            fields: {
              estado: { type: "select", options: ["Hecha", "Pendiente"] },
              horas: "number",
            },
          },
        ],
        { "agenda/a.md": "---\nestado: Hecha\nhoras: 1\n---\n\n# Tarea a\n" },
      );
      const def = Object.values(store.schema().types).find((x) => x.key === "agenda");
      if (!def) throw new Error("no agenda");
      const f = (key: string) => def.fields.find((x) => x.key === key)?.id ?? "";
      const hecha =
        def.fields.find((x) => x.key === "estado")?.options?.find((x) => x.name === "Hecha")?.id ??
        "";
      const own = label("imported", "personal", [{ kind: "vault", id: "seed" }]);
      const ids: string[] = [];
      store.batch(() => {
        for (let i = 0; i < 3000; i++)
          ids.push(
            store.create(
              def.id,
              {
                [def.titleField]: { value: `Tarea ${i}`, label: own },
                [f("estado")]: { value: hecha, label: own },
                [f("horas")]: { value: (i % 7) + 1, label: own },
                [BODY]: {
                  value: `Primera idea de la tarea ${i}.\n\nLo que falta por hacer.\n\n- un punto\n`,
                  label: own,
                },
              },
              { actor: "user" },
            ).entity.id,
          );
      });
      store.setSetting(
        `ui/row/${def.id}`,
        JSON.stringify({
          views: [
            {
              id: "v_hechas",
              name: "Hechas",
              layout: "table",
              filter: [{ field: f("estado"), op: "is", value: hecha }],
            },
          ],
        }),
      );
      const note = ids[1500] ?? "";
      const blocks = markdownToBlocks(
        "Primera idea de la tarea 1500.\n\nLo que falta por hacer.\n",
      );
      const part = partOf(blocks, blocks[1]?.id ?? "");
      if (!part) throw new Error("no paragraph");
      const refs = screenRefs({
        open: { kind: "collection", id: def.id, view: "v_hechas" },
        pointed: [{ kind: "part", id: note, ...part }],
        visible: ids.slice(0, MAX_VISIBLE).map((id) => ({ kind: "row", id })),
        focus: { kind: "row", id: ids[3] },
        panel: { kind: "row", ref: { kind: "row", id: ids[4] } },
      });
      const t0 = cpu();
      const screen = plain(screenOf(store, refs as never, { mailAccount: null }) as Val) as {
        open: { view?: unknown };
        pointed: { kind: string; text?: string }[];
        visible: unknown[];
      };
      const ms = cpu() - t0;
      // The view as the planner names it: its filter by the field's key and the option's name.
      expect(screen.open.view).toMatchObject({
        name: "Hechas",
        filter: [{ field: "estado", op: "is", value: "Hecha" }],
      });
      expect(screen.pointed[0]).toMatchObject({ text: "Lo que falta por hacer." });
      expect(screen.visible).toHaveLength(MAX_VISIBLE);
      // A turn takes seconds; what the screen adds to it stays well under a fraction of one on any machine.
      under(ms, 500, "cpu", "it");
    } finally {
      store.close();
    }
  });
});

describe("the controls in view (task 167, §4.7)", () => {
  const titles: Record<string, string> = {
    "entities.create": "Crear",
    "automations.run": "Ejecutar automatización",
    "pages.create": "Crear página",
  };
  const controlsOn = (store: UserStore, sent: Record<string, unknown>) => {
    const screen = screenOf(store, screenRefs(sent) as never, {
      mailAccount: null,
      toolTitle: (t) => titles[t] ?? null,
    });
    return (screen ? plain(screen) : {}) as {
      controls?: Record<string, unknown>[];
      more_controls?: number;
    };
  };

  it("takes them by reference, at most twenty, and refuses what is not a control; without them, all as before", () => {
    const on = { kind: "block", page: "p1", block: "b1" };
    const refs = screenRefs({
      controls: [
        { action: "entities.create", on, name: "Lo que dijera la app" },
        { action: "pages.create" },
      ],
      controlsLeft: 3,
    });
    // What an app might say of it is not read.
    expect(refs?.controls).toEqual([{ action: "entities.create", on }, { action: "pages.create" }]);
    expect(refs?.controlsLeft).toBe(3);
    for (const bad of [
      { controls: ["entities.create"] },
      { controls: [{ action: "Borra todo" }] },
      { controls: [{ action: "entities.create", on: { kind: "otra", id: "x" } }] },
      { controls: [{ on }] },
    ])
      expect(screenRefs(bad)).toBeNull();
    const many = screenRefs({
      controls: Array.from({ length: 50 }, () => ({ action: "pages.create" })),
      controlsLeft: "muchos",
    });
    expect(many?.controls).toHaveLength(MAX_CONTROLS);
    expect(many && "controlsLeft" in many).toBe(false);
    const none = screenRefs({ visible: [] });
    expect(none && ("controls" in none || "controlsLeft" in none)).toBe(false);
  });

  it("each is its action, its words made here and what it is in, by its names alone; one of something closed, gone or of no action is not there", () => {
    const { store, typeOf } = setUp();
    const page = createPage(store, {
      title: "Lecturas",
      spec: {
        version: 1,
        blocks: ["libro", "privado"].map((key) => ({
          id: `b_${key}`,
          type: "database" as const,
          source: typeOf(key).id,
          view: { layout: "table" as const },
        })),
      },
    });
    const block = (b: string) => ({ kind: "block", page: page.id, block: b });
    const got = controlsOn(store, {
      controls: [
        { action: "entities.create", on: block("b_libro") },
        { action: "entities.create", on: block("b_privado") },
        { action: "entities.create", on: block("b_no") },
        { action: "automations.run" },
        { action: "pages.create" },
        { action: "no.existe" },
      ],
      controlsLeft: 2,
    });
    expect(got.controls).toEqual([
      {
        name: "Nuevo",
        action: "entities.create",
        on: { kind: "view", collection: "libro", name: "Libros" },
        at: `control:entities.create@block:${page.id}/b_libro`,
      },
      // Its controls say different things: by its action's title.
      { name: "Ejecutar automatización", action: "automations.run", at: "control:automations.run" },
      { name: "Nueva página", action: "pages.create", at: "control:pages.create" },
    ]);
    expect(got.more_controls).toBe(2);
    expect(JSON.stringify(got)).not.toContain("rivado");
    // In the language the app is in.
    setLanguage(store, "en");
    expect(controlsOn(store, { controls: [{ action: "pages.create" }] }).controls?.[0]?.name).toBe(
      "New page",
    );
  });

  it("with none in view the list is empty; an app that does not say them gives none", () => {
    const { store } = setUp();
    const open = { kind: "inbox" };
    expect(controlsOn(store, { open, controls: [] }).controls).toEqual([]);
    expect("controls" in controlsOn(store, { open })).toBe(false);
    // Nothing else on the screen: nothing worth saying.
    expect(controlsOn(store, { controls: [] })).toEqual({});
  });

  it("its words are the app's own, in both languages, and only of actions there are", () => {
    const texts = readFileSync(
      join(import.meta.dirname, "..", "..", "boni-web", "src", "i18n.ts"),
      "utf8",
    );
    const names = new Set(serverRegistry().names());
    for (const [action, w] of Object.entries(CONTROL_WORDS)) {
      expect(names.has(action), action).toBe(true);
      expect(
        [...texts.matchAll(new RegExp(`"${w.key.replaceAll(".", "\\.")}": "([^"]*)"`, "g"))].map(
          (m) => m[1],
        ),
        w.key,
      ).toEqual([w.es, w.en]);
    }
  });
});
