/** Automations on Boni's map (task 300; A-16): their steps in their frame, and the way one of their runs went. */
import type { Automation } from "@boni/automations";
import { describe, expect, it } from "vitest";
import { type MapNode, type MapView, parseMap, parseOrigin } from "../core/agent.ts";
import { LENS, lensOf } from "../core/flowLayout.ts";
import { runViewOf } from "./client.ts";
import { graphLayout, type RunOnMap, stepsWay, wayOfRun, withAsked } from "./onMap.ts";

const SIZE = { width: 200, height: 50, gapX: 60, gapY: 20 };
const arrow = (from: string, to: string, output = "main", name?: string) => ({
  from,
  output,
  to,
  ...(name ? { name } : {}),
});
/** The map as the server sends it, read as the app reads it. */
const mapOf = (nodes: object[], edges: object[]): MapView =>
  parseMap({ days: 7, nodes, edges, packs: {} }) as MapView;
const col = (id: string) => ({ id: `col:t_${id}`, kind: "collection", name: id, key: id });
const auto = (id: string, more: object = {}) => ({ id: `auto:${id}`, kind: "automation", ...more });
const INBOX = { id: "boni:inbox", kind: "boni", code: "inbox", through: true };

/** A run of `a_1`, as `GET automations/:id/runs/:run` says it. */
const runOf = (
  steps: Record<string, object>,
  run: object = {},
  more: object = {},
  doc: Pick<Automation, "steps" | "arrows"> = {
    steps: Object.keys(steps).map((id, i) => ({
      id,
      name: id,
      type: i ? "collection" : "manual",
      params: {},
    })) as unknown as Automation["steps"],
    arrows: [],
  },
): RunOnMap => ({
  ...runViewOf({
    run: { id: "r_1", automation: "a_1", version: 2, state: "done", startedBy: "user", ...run },
    automation: { version: 1, name: "Una", ...doc },
    trigger: Object.keys(steps)[0],
    steps: Object.fromEntries(
      Object.entries(steps).map(([id, s]) => [
        id,
        { state: "done", in: {}, out: {}, ms: 1, retries: 0, failed: 0, asked: 0, ...s },
      ]),
    ),
    ...more,
  }),
  owner: "auto:a_1",
});

describe("automations on the map (task 300)", () => {
  it("A-16 · its steps go downwards in its frame, branches side by side, each arrow with what its output is called", () => {
    const l = graphLayout(
      {
        steps: [
          { id: "ini", type: "manual" },
          { id: "si", type: "if" },
          { id: "a", type: "collection" },
          { id: "b", type: "notify" },
        ],
        arrows: [arrow("ini", "si"), arrow("si", "a", "yes"), arrow("si", "b", "no")],
      },
      SIZE,
      (a) => (a.output === "main" ? null : a.output),
    );
    const at = (id: string) => l.at.get(id) as { x: number; y: number };
    expect(at("ini").y).toBe(0);
    expect(at("si").y).toBe(70);
    expect(at("a").y).toBe(140);
    expect(at("b").y).toBe(140);
    // The first output on the left, no box over another, and all of it centred on 0 as a flow's.
    expect(at("b").x - at("a").x).toBeGreaterThanOrEqual(260);
    expect(at("a").x).toBe(-l.width / 2);
    expect(at("b").x + 200).toBe(l.width / 2);
    expect(l.height).toBe(3 * 50 + 2 * 20);
    expect(l.links).toEqual([
      { from: "ini", to: "si" },
      { from: "si", to: "a", lane: "yes" },
      { from: "si", to: "b", lane: "no" },
    ]);
  });

  it("A-16 · two outputs into the same step are one arrow with both names", () => {
    const l = graphLayout(
      {
        steps: [
          { id: "ruta", type: "switch" },
          { id: "a", type: "notify" },
        ],
        arrows: [arrow("ruta", "a", "r1", "Libros"), arrow("ruta", "a", "r2", "Discos")],
      },
      SIZE,
      (a) => a.name ?? null,
    );
    expect(l.links).toEqual([{ from: "ruta", to: "a", lane: "Libros · Discos" }]);
  });

  it("A-16 · the steps are read field by field, an arrow to none of them left out; an older server's automation has none", () => {
    const steps = [
      { id: "ini", type: "manual", name: "Inicio" },
      { id: 7 },
      { id: "l", type: "agent", ai: true },
    ];
    const [n, old] = mapOf(
      [
        auto("a_1", { graph: { steps, arrows: [arrow("ini", "l"), arrow("ini", "otro")] } }),
        auto("a_2"),
      ],
      [],
    ).nodes as [MapNode, MapNode];
    expect(n.graph).toEqual({
      steps: [
        { id: "ini", type: "manual", name: "Inicio" },
        { id: "l", type: "agent", ai: true },
      ],
      arrows: [arrow("ini", "l")],
    });
    expect(old.graph).toBeUndefined();
    // Past four hundred steps, the rest are not drawn, nor the arrows to them.
    const many = Array.from({ length: 401 }, (_, i) => ({ id: `s${i}`, type: "notify" }));
    const long = { steps: many, arrows: many.slice(1).map((s, i) => arrow(`s${i}`, s.id)) };
    const cut = mapOf([auto("a_3", { graph: long })], []).nodes[0]?.graph;
    expect([cut?.steps.length, cut?.arrows.length]).toEqual([400, 399]);
  });

  it("A-16 · «Solo con IA» keeps an automation with a step that asks a model, and no other", () => {
    const steps = (ai: boolean) => [{ id: "x", type: "agent", ...(ai ? { ai } : {}) }];
    const map = mapOf(
      [
        auto("lee", { graph: { steps: steps(true), arrows: [] } }),
        auto("no", { graph: { steps: steps(false), arrows: [] } }),
        col("libros"),
      ],
      [
        { from: "auto:lee", to: "col:t_libros", kind: "writes" },
        { from: "auto:no", to: "col:t_libros", kind: "writes" },
      ],
    );
    expect(lensOf(map, { ...LENS, ai: true }).nodes.map((n) => n.id)).toEqual([
      "auto:lee",
      "col:t_libros",
    ]);
  });

  it("A-16 · a run that a changed row started and that asked goes from its collection, through the Bandeja, to where it was accepted", () => {
    const map = mapOf(
      [col("libros"), col("tareas"), auto("a_1"), INBOX],
      [{ from: "auto:a_1", to: "col:t_tareas", kind: "writes", steps: ["crear"] }],
    );
    const v = (status: string) =>
      runOf(
        { ini: {}, crear: { asked: 1 } },
        {
          startedBy: "row.created",
          change: { what: "created", collection: "libros", name: "Libros", row: "x" },
          line: {
            writes: [],
            asked: [{ collection: "tareas", action: "create", n: 1 }],
            outside: false,
          },
        },
        { proposal: { id: "p_1", status } },
      );
    const waits = withAsked(map, v("pending"));
    expect(waits.edges.find((e) => e.kind === "proposes")).toMatchObject({
      from: "auto:a_1",
      to: "boni:inbox",
      steps: ["crear"],
      into: ["col:t_tareas"],
    });
    expect(waits.edges.some((e) => e.kind === "accepts")).toBe(false);
    const way = wayOfRun(v("pending"), waits);
    expect(way.from).toEqual(["col:t_libros"]);
    expect(way.did).toEqual(["ini", "crear"]);
    expect([...way.proposed]).toEqual(["crear"]);
    // While it waits, it has not reached its collection.
    expect(way.nodes.has("col:t_tareas")).toBe(false);
    const said = wayOfRun(v("accepted"), withAsked(map, v("accepted")));
    expect(said.accepted).toEqual(["col:t_tareas"]);
    expect([...said.edges]).toEqual([
      "col:t_libros>auto:a_1>starts",
      "auto:a_1>boni:inbox>proposes",
      "boni:inbox>col:t_tareas>accepts",
    ]);
  });

  it("A-16 · a mail's run comes from the connector through «Traer correo» and its collection; what it saved is where it ended", () => {
    const map = mapOf(
      [
        { id: "conn:mail", kind: "connector", code: "mail" },
        auto("trae"),
        col("correos"),
        auto("a_1"),
        col("gastos"),
        col("libros"),
      ],
      [
        { from: "conn:mail", to: "auto:trae", kind: "brings", steps: ["m"] },
        { from: "auto:trae", to: "col:t_correos", kind: "writes", steps: ["g"] },
        { from: "col:t_correos", to: "auto:a_1", kind: "starts", steps: ["ini"] },
        { from: "col:t_libros", to: "auto:a_1", kind: "reads", steps: ["buscar"] },
      ],
    );
    const v = runOf(
      { ini: {}, buscar: {}, crear: {}, avisar: { state: "skipped" } },
      {
        startedBy: "boni.mail",
        line: {
          writes: [{ collection: "gastos", action: "create", n: 2 }],
          asked: [],
          outside: true,
        },
      },
    );
    const way = wayOfRun(v, map);
    expect(way.from).toEqual(["conn:mail", "auto:trae", "col:t_correos"]);
    expect(way.wrote).toEqual(["col:t_gastos"]);
    // What it only read is not where it went, nor what it skipped a step it took.
    expect(way.nodes.has("col:t_libros")).toBe(false);
    expect(way.did).toEqual(["ini", "buscar", "crear"]);
    // «Traer correo» itself: the connector before it, the mails after it, though its line counts none.
    const own = { ...runOf({ m: {}, g: {} }), owner: "auto:trae" };
    const fetched = wayOfRun(own, map);
    expect([fetched.from, fetched.wrote]).toEqual([["conn:mail"], ["col:t_correos"]]);
  });

  it("A-16 · inside its frame every branch that brought rows to a step is lit, and none that brought it nothing", () => {
    const joined = (from: string, to: string, output = "main") => ({
      from: { step: from, output },
      to: { step: to, input: "main" },
    });
    const steps = ["ini", "si", "a", "b", "c", "fin"].map((id, i) => ({
      id,
      name: id,
      type: i ? "collection" : "manual",
      params: {},
    }));
    const v = runOf(
      {
        ini: { out: { main: 1 } },
        si: { out: { r1: 2, r2: 1, r3: 0 } },
        a: { out: { main: 2 } },
        b: { out: { main: 1 } },
        c: { state: "skipped" },
        fin: { state: "failed" },
      },
      {},
      {},
      {
        steps: steps as unknown as Automation["steps"],
        arrows: [
          joined("ini", "si"),
          joined("si", "a", "r1"),
          joined("si", "b", "r2"),
          joined("si", "c", "r3"),
          joined("a", "fin"),
          joined("b", "fin"),
          joined("c", "fin"),
        ],
      },
    );
    const { at, lit } = stepsWay(v);
    expect([...lit].sort()).toEqual(["a>fin", "b>fin", "ini>si", "si>a", "si>b"]);
    expect([...at]).toEqual([
      ["ini", 0],
      ["si", 1],
      ["a", 2],
      ["b", 2],
      ["fin", 3],
    ]);
  });

  it("A-16 · the automation that called it comes before it, and the one it called after it", () => {
    const map = mapOf([auto("madre"), auto("a_1"), auto("hija")], []);
    const v = runOf(
      { ini: {}, llamar: { called: { automation: "hija", runs: [] } } },
      { startedBy: "automation", from: { automation: "madre", name: "Madre", run: "r_0" } },
    );
    const way = wayOfRun(v, map);
    expect(way.from).toEqual(["auto:madre"]);
    expect(way.wrote).toEqual(["auto:hija"]);
  });

  it("A-16 · a page or the conversation that started it is on its way; the page is drawn with «Con páginas» off, and no other page", () => {
    const page = (id: string) => ({ id: `page:${id}`, kind: "page", name: id });
    const map = mapOf(
      [page("p_1"), page("p_2"), auto("a_1"), { id: "boni:chat", kind: "boni", code: "chat" }],
      [
        { from: "page:p_1", to: "auto:a_1", kind: "starts" },
        { from: "page:p_2", to: "auto:a_1", kind: "starts" },
        { from: "boni:chat", to: "auto:a_1", kind: "starts" },
      ],
    );
    const by = wayOfRun(
      runOf({ ini: {} }, { startedBy: "page", page: { page: "p_1", name: "Panel", block: "b" } }),
      map,
    );
    expect(by.from).toEqual(["page:p_1"]);
    const seen = lensOf(map, { ...LENS, center: "auto:a_1", keep: by.nodes });
    expect(seen.nodes.map((n) => n.id)).toEqual(["page:p_1", "auto:a_1", "boni:chat"]);
    expect(seen.edges.some((e) => e.from === "page:p_1")).toBe(true);
    const said = wayOfRun(runOf({ ini: {} }, { startedBy: "assistant", assistant: true }), map);
    expect(said.from).toEqual(["boni:chat"]);
  });

  it("A-22 · where a record comes from says the automation's run, and from an older server none", () => {
    const run = { id: "a_1", name: "Una", run: "r_1", at: 5, drawn: true };
    expect(parseOrigin({ by: "user", at: 5, automation: run })?.automation).toEqual(run);
    expect(parseOrigin({ by: "user", at: 5 })?.automation).toBeNull();
  });
});
