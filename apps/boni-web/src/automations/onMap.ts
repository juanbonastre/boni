/**
 * An automation's steps and its runs on Boni's map (docs/sistema.md §4.4, task 300): where its steps go inside its frame,
 * downwards in the order they run, and the way one of its runs went, from what started it to where it
 * wrote, as the map says a flow's. Pure: from the map and the run's view (`client.runView`), never its rows.
 */
import type { Automation, StepsGraph } from "@boni/automations";
import { MAP_DEVICES, type MapEdge, type MapNode } from "../core/agent.ts";
import type { StepLayout } from "../core/flowLayout.ts";
import type { RunView } from "./client.ts";
import { CARD, tidy } from "./places.ts";
import { treeOrder } from "./runs.ts";

/** The Bandeja, as the map names it. */
const INBOX = "boni:inbox";

/** A run on the map: its view and the automation's node. */
export type RunOnMap = RunView & { owner: string };

/**
 * Its steps inside its frame, centred on 0 as a flow's (`stepLayout`): downwards in the order they run, the branches side
 * by side, which is «Ordenar»'s order on the canvas turned, so that the map's own arrows come in and go out by the sides. An
 * arrow for each two steps joined, with what `say` calls the outputs it leaves by.
 */
export function graphLayout(
  graph: StepsGraph,
  size: { width: number; height: number; gapX: number; gapY: number },
  say: (a: StepsGraph["arrows"][number]) => string | null,
): StepLayout {
  const places = tidy({
    steps: graph.steps.map((s) => ({ ...s, name: s.name ?? "", params: {} })),
    arrows: graph.arrows.map((a) => ({
      from: { step: a.from, output: a.output },
      to: { step: a.to, input: "main" },
    })),
  } as unknown as Automation);
  const cells = graph.steps.map((s) => {
    const p = places[s.id] ?? { x: 0, y: 0 };
    return {
      id: s.id,
      across: p.y / (CARD.height + CARD.gapY),
      down: p.x / (CARD.width + CARD.gapX),
    };
  });
  const left = Math.min(...cells.map((c) => c.across));
  const top = Math.min(...cells.map((c) => c.down));
  const far = (at: "across" | "down", from: number) => Math.max(...cells.map((c) => c[at])) - from;
  const width = far("across", left) * (size.width + size.gapX) + size.width;
  const links = new Map<string, { from: string; to: string; lane?: string }>();
  const known = new Set(graph.steps.map((s) => s.id));
  for (const a of graph.arrows) {
    if (!known.has(a.from) || !known.has(a.to)) continue;
    const key = JSON.stringify([a.from, a.to]);
    const words = [links.get(key)?.lane, say(a)].filter(Boolean).join(" · ");
    links.set(key, { from: a.from, to: a.to, ...(words ? { lane: words } : {}) });
  }
  return {
    at: new Map(
      cells.map((c) => [
        c.id,
        {
          x: (c.across - left) * (size.width + size.gapX) - width / 2,
          y: (c.down - top) * (size.height + size.gapY),
        },
      ]),
    ),
    links: [...links.values()],
    width,
    height: far("down", top) * (size.height + size.gapY) + size.height,
  };
}

/** The way a run went over the map: the boxes and arrows it lights, and in which order (FlowMap.tsx `wayOrder`). */
export interface Way {
  nodes: Set<string>;
  edges: Set<string>;
  /** What brought it, in order, and where it ended: by the Bandeja, and straight. */
  from: string[];
  accepted: string[];
  wrote: string[];
  /** The steps that did something, in the order they ran. */
  did: string[];
  proposed: Set<string>;
  owner: string;
  /** The steps that told the devices. */
  told: Set<string>;
}

/**
 * What brought something into a box of the map (the mail into its collection): a connector straight in, or through what it
 * starts («Traer correo», D-50), each added to the way.
 */
export function broughtTo(
  edges: readonly MapEdge[],
  owner: string,
  to: string,
  way: Pick<Way, "from"> & { add: (from: string, to: string, kind: string) => void },
): void {
  for (const e of edges) {
    if (e.to !== to) continue;
    if (e.kind === "brings") {
      way.add(e.from, to, "brings");
      way.from.push(e.from);
    } else if (
      e.kind === "writes" &&
      e.from !== owner &&
      edges.some((x) => x.to === e.from && x.kind === "brings")
    ) {
      broughtTo(edges, owner, e.from, way);
      way.add(e.from, to, "writes");
      way.from.push(e.from);
    }
  }
}

/** The step did something: it ran, or it was where the run stopped or waits. */
const DID: ReadonlySet<string> = new Set(["done", "failed", "waiting", "stopped"]);

/** The steps of a run that did something, in the order they ran. */
export const stepsDone = (v: Pick<RunView, "automation" | "steps">): string[] =>
  (v.automation ? treeOrder(v.automation, v.steps) : Object.keys(v.steps)).filter((id) =>
    DID.has(v.steps[id]?.state ?? ""),
  );
/**
 * The way it went inside its frame: each step that did something by its place along it, and the arrows its rows went
 * by (`from>to`), all the branches that came together in a step and none that brought it nothing.
 */
export function stepsWay(v: RunView): { at: Map<string, number>; lit: Set<string> } {
  const did = stepsDone(v);
  const at = new Map(did.map((id) => [id, 0]));
  const lit = new Set<string>();
  // In the order they ran, so that a step's place is known before the ones after it.
  for (const id of did)
    for (const { from, to } of v.automation?.arrows ?? []) {
      const was = at.get(to.step);
      if (from.step !== id || was === undefined || !v.steps[id]?.out[from.output]) continue;
      lit.add(`${id}>${to.step}`);
      at.set(to.step, Math.max(was, (at.get(id) ?? 0) + 1));
    }
  return { at, lit };
}

/** The steps that asked, and the ones that told the devices. */
const asksIn = (v: RunView): string[] =>
  Object.entries(v.steps)
    .filter(([, s]) => s.asked > 0 || (s.writes?.asked ?? 0) > 0)
    .map(([id]) => id);
export const tellsIn = (v: RunView): string[] =>
  Object.entries(v.steps)
    .filter(([, s]) => s.notices?.sent && s.notices.notices.length)
    .map(([id]) => id);
const keyed = (nodes: readonly MapNode[], key: string) =>
  nodes.find((n) => n.kind === "collection" && n.key === key)?.id;

/**
 * The map with the arrows only the run says: what it asked, through the Bandeja and, accepted, into its collections. The
 * version on the map may not ask it (the run is of another), and an older server's draws it as «escribe». What it told is `withTold`'s.
 */
export function withAsked<M extends { nodes: readonly MapNode[]; edges: readonly MapEdge[] }>(
  map: M,
  v: RunOnMap,
): M {
  const known = new Set(map.nodes.map((n) => n.id));
  const into = (v.run.line?.asked ?? []).flatMap((c) => keyed(map.nodes, c.collection) ?? []);
  if (!into.length || !known.has(v.owner) || !known.has(INBOX)) return map;
  const more: MapEdge[] = [
    { from: v.owner, to: INBOX, kind: "proposes", n: null, steps: asksIn(v), outside: false, into },
    ...(v.proposal?.status === "accepted" ? [...new Set(into)] : []).map(
      (to): MapEdge => ({ from: INBOX, to, kind: "accepts", n: null, steps: [], outside: false }),
    ),
  ];
  const same = (a: MapEdge, b: MapEdge) => a.from === b.from && a.to === b.to && a.kind === b.kind;
  return {
    ...map,
    // One the map has already says these too: the steps that asked, and where to.
    edges: [
      ...map.edges.map((e) => {
        const m = more.find((x) => same(x, e));
        return m?.into
          ? {
              ...e,
              steps: [...new Set([...e.steps, ...m.steps])],
              into: [...new Set([...(e.into ?? []), ...m.into])],
            }
          : e;
      }),
      ...more.filter((m) => !map.edges.some((e) => same(e, m))),
    ],
  };
}

/** The way a run went over the map, whose arrows are already with the run's own (`withAsked`, `withTold`). */
export function wayOfRun(
  v: RunOnMap,
  map: { nodes: readonly MapNode[]; edges: readonly MapEdge[] },
): Way {
  const { owner } = v;
  const did = stepsDone(v);
  const way: Way = {
    nodes: new Set([owner]),
    edges: new Set(),
    from: [],
    accepted: [],
    wrote: [],
    did,
    proposed: new Set(asksIn(v)),
    owner,
    told: new Set(tellsIn(v)),
  };
  const known = new Set(map.nodes.map((n) => n.id));
  const add = (a: string, b: string, kind: string) => {
    way.nodes.add(a);
    way.nodes.add(b);
    way.edges.add(`${a}>${b}>${kind}`);
  };
  const came = (from: string, kind = "starts") => {
    if (!known.has(from) || way.from.includes(from)) return;
    broughtTo(map.edges, owner, from, { from: way.from, add });
    way.from.push(from);
    add(from, owner, kind);
  };
  // What started it: what the run says (the change of a row, the automation that called it or failed, a page, the
  // conversation), else what the map joins to the trigger it started in (a mail, the mailbox).
  const change = v.run.change ? keyed(map.nodes, v.run.change.collection) : undefined;
  if (change) came(change);
  if (v.run.from) came(`auto:${v.run.from.automation}`);
  if (v.run.page) came(`page:${v.run.page.page}`);
  if (v.run.assistant) came("boni:chat");
  if (!way.from.length)
    for (const e of map.edges)
      if (
        e.to === owner &&
        (e.kind === "brings" || (e.kind === "starts" && e.from.startsWith("col:"))) &&
        e.steps.includes(v.trigger)
      )
        came(e.from, e.kind);
  const ends = (to: string | undefined, kind: string) => {
    if (!to || !known.has(to)) return;
    add(owner, to, kind);
    if (!way.wrote.includes(to)) way.wrote.push(to);
  };
  for (const c of v.run.line?.writes ?? [])
    if (c.n > 0) ends(keyed(map.nodes, c.collection), "writes");
  // «Traer correo» keeps mails by its own code, which its line does not count: its arrow, when that step ran.
  const ran = new Set(did);
  const alone = map.edges.some((e) => e.to === owner && e.kind === "brings");
  for (const e of map.edges) {
    if (e.from !== owner || !e.steps.some((s) => ran.has(s))) continue;
    if (e.kind === "writes" && alone) ends(e.to, "writes");
    if (e.kind === "shows" || e.kind === "controls" || e.kind === "opens") ends(e.to, e.kind);
  }
  const asked = (v.run.line?.asked ?? []).flatMap((c) => keyed(map.nodes, c.collection) ?? []);
  if (asked.length) {
    const accepted = v.proposal?.status === "accepted";
    if (known.has(INBOX)) {
      add(owner, INBOX, "proposes");
      if (accepted)
        for (const c of asked) {
          add(INBOX, c, "accepts");
          if (!way.accepted.includes(c)) way.accepted.push(c);
        }
    } else if (accepted) for (const c of asked) ends(c, "writes");
  }
  // The automations it called.
  for (const id of did) {
    const called = v.steps[id]?.called?.automation;
    if (called) ends(`auto:${called}`, "starts");
  }
  if (way.told.size && known.has(MAP_DEVICES)) add(owner, MAP_DEVICES, "tells");
  return way;
}
