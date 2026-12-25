/**
 * «Mis datos» as a diagram (task 59a; decided 2026-11-04: the collections as a database diagram, how they relate and
 * what the AI sees): computed from the schema the server gives (`DataType`), never drawn by hand (D-40). A collection
 * is a card with its own fields; a mother is a frame that holds her own card and her daughters' (docs/clases.md
 * §2); a relation field is an arrow from the card that has it to the collection it points to (to a mother's own
 * card: her whole branch answers, D-18). Boni's own records stay out: they are not the user's data. Dagre lays it
 * out, left to right, mothers as clusters, and gives each arrow its way between the cards with room for its name
 * (task 223: one passed behind a card, its name with it); the frames are drawn around what they hold.
 */
import dagre from "@dagrejs/dagre";
import type { AiLevel, DataType } from "./agent.ts";

export interface DiagramField {
  id: string;
  name: string;
  type: string;
  relation: { target: string; many: boolean } | null;
}
/** A collection's card: its own fields, inside its mother's frame when it has one. */
export interface DiagramCard {
  id: string;
  type: string;
  name: string;
  icon: string;
  count: number | undefined;
  level: AiLevel;
  readOnly: boolean;
  frame: string | null;
  fields: DiagramField[];
  /**
   * A collection outside the one whose diagram this is, drawn because a relation joins them (F6): its card without
   * its fields, outside any frame.
   */
  related: boolean;
  /** Lines under its fields (who writes it, who reads it), for its height. */
  lines: number;
}
/** A mother's frame: around her own card and her daughters' cards and frames. */
export interface DiagramFrame {
  id: string;
  type: string;
  name: string;
  icon: string;
  level: AiLevel;
  frame: string | null;
}
/** A relation: from the card whose field it is to the card of the collection it points to. */
export interface DiagramEdge {
  id: string;
  from: string;
  to: string;
  name: string;
  many: boolean;
}
export interface Diagram {
  /** Outer frames first, so whoever draws them meets a frame before what it holds. */
  frames: DiagramFrame[];
  cards: DiagramCard[];
  edges: DiagramEdge[];
}

export const cardOf = (type: string): string => `card:${type}`;
export const frameOf = (type: string): string => `frame:${type}`;

/**
 * The diagram of all the user's collections («Mis datos»), or of one (`root`, its «Diagrama» view, F6): her branch,
 * her daughters inside her frame, and, as plain cards, the collections a relation joins to it either way.
 */
export function diagramOf(
  types: readonly DataType[],
  root: string | null = null,
  lines: (type: string) => number = () => 0,
): Diagram {
  const all = types.filter((t) => !t.system);
  const inBranch = new Set<string>();
  if (root) {
    const add = (id: string) => {
      inBranch.add(id);
      for (const d of all) if (d.parent === id && !inBranch.has(d.id)) add(d.id);
    };
    add(root);
  }
  const related = new Set<string>();
  if (root)
    for (const t of all)
      for (const f of t.fields) {
        const target = f.relation?.target;
        if (!target || f.inherited) continue;
        if (inBranch.has(t.id) && !inBranch.has(target)) related.add(target);
        if (!inBranch.has(t.id) && inBranch.has(target)) related.add(t.id);
      }
  const own = root ? all.filter((t) => inBranch.has(t.id) || related.has(t.id)) : all;
  const byId = new Map(own.map((t) => [t.id, t]));
  // The root's mother and a related collection's are not drawn: they stand alone.
  const motherOf = (t: DataType) =>
    t.parent && byId.has(t.parent) && !related.has(t.id) && t.id !== root ? t.parent : null;
  const mothers = new Set(own.map(motherOf).filter((m): m is string => m !== null));
  const depth = (t: DataType): number => {
    const m = motherOf(t);
    return m ? 1 + depth(byId.get(m) as DataType) : 0;
  };
  const frames: DiagramFrame[] = own
    .filter((t) => mothers.has(t.id))
    .sort((a, b) => depth(a) - depth(b))
    .map((t) => {
      const m = motherOf(t);
      return {
        id: frameOf(t.id),
        type: t.id,
        name: t.name,
        icon: t.icon,
        level: t.level,
        frame: m ? frameOf(m) : null,
      };
    });
  const cards: DiagramCard[] = own.map((t) => {
    const m = motherOf(t);
    return {
      id: cardOf(t.id),
      type: t.id,
      name: t.name,
      icon: t.icon,
      count: t.count,
      level: t.level,
      readOnly: !!t.readOnly,
      frame: mothers.has(t.id) ? frameOf(t.id) : m ? frameOf(m) : null,
      fields: related.has(t.id)
        ? []
        : t.fields
            .filter((f) => !f.inherited)
            .map((f) => ({
              id: f.id,
              name: f.name,
              type: f.type,
              relation: f.relation ? { target: f.relation.target, many: f.relation.many } : null,
            })),
      related: related.has(t.id),
      lines: lines(t.id),
    };
  });
  const edges: DiagramEdge[] = [];
  // A related card shows no fields: its relations into the branch are drawn from the types themselves.
  const fieldsOf = (c: DiagramCard): DiagramField[] =>
    c.related
      ? (byId.get(c.type)?.fields ?? [])
          .filter((f) => !f.inherited && f.relation && inBranch.has(f.relation.target))
          .map((f) => ({
            id: f.id,
            name: f.name,
            type: f.type,
            relation: f.relation ? { target: f.relation.target, many: f.relation.many } : null,
          }))
      : c.fields;
  for (const c of cards)
    for (const f of fieldsOf(c))
      if (f.relation && byId.has(f.relation.target))
        edges.push({
          id: `${c.type}:${f.id}`,
          from: c.id,
          to: cardOf(f.relation.target),
          name: f.name,
          many: f.relation.many,
        });
  return { frames, cards, edges };
}

/** A card is this wide; its height follows its fields. */
export const CARD_WIDTH = 220;
const CARD_HEAD = 38;
const FIELD_ROW = 20;
const LINE_ROW = 18;
export const cardHeight = (fields: number, lines = 0): number =>
  CARD_HEAD + Math.max(1, fields) * FIELD_ROW + 8 + (lines ? lines * LINE_ROW + 6 : 0);

/** Room a frame leaves around what it holds, and above it for its name. */
const FRAME_PAD = 16;
const FRAME_HEAD = 34;

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface Placed extends Box {
  id: string;
}
/** An arrow's way: level stretches one after another, joined by curves in the gaps between cards; and its name. */
export interface Route {
  id: string;
  /** Between the two cards, never over one: `x0` to `x1` as the arrow goes, at `y`. */
  by: { x0: number; x1: number; y: number }[];
  /** Where its name is, by its middle. */
  label: Box;
}
export interface Layout {
  frames: Placed[];
  cards: Placed[];
  routes: Route[];
}
type Point = { x: number; y: number };

/** An arrow's name as it is written on it, and the room it takes (11 px letters, cut at the widest). */
export const labelOf = (e: DiagramEdge, many: string): string =>
  e.many ? `${e.name} · ${many}` : e.name;
export const LABEL_MAX = 170;
const LABEL_HEIGHT = 18;
const labelWidth = (e: DiagramEdge) =>
  Math.min(LABEL_MAX, 14 + 6.6 * (e.name.length + (e.many ? 9 : 0)));

/** A relation of a card with itself goes over it, one above another; `LOOP_SIDE`, how far out of its sides. */
const LOOP_ROW = 26;
const LOOP_SIDE = 48;
const loopsOf = (d: Diagram, id: string) => d.edges.filter((e) => e.from === id && e.to === id);
const loopRoom = (n: number) => (n ? n * LOOP_ROW + LABEL_HEIGHT / 2 : 0);
/** How far over its card a relation with itself passes (the first the nearest). */
export const loopLift = (d: Diagram, e: DiagramEdge): number =>
  (loopsOf(d, e.from).findIndex((x) => x.id === e.id) + 1) * LOOP_ROW;

/**
 * Where everything goes (absolute, top-left corners): dagre places the cards and the arrows, the frames wrap theirs.
 * `room`: how wide the canvas is; parts that share nothing go side by side while they fit in it.
 */
export function layoutOf(d: Diagram, room = ROW_WIDTH): Layout {
  const sizes = new Map(
    d.cards.map((c) => [
      c.id,
      { width: CARD_WIDTH, height: cardHeight(c.related ? 0 : c.fields.length, c.lines) },
    ]),
  );
  const { cards: placed, routes } = placeCards(d, sizes, room);
  const cards: Placed[] = d.cards.map((c) => {
    const p = placed.get(c.id) ?? { x: 0, y: 0 };
    const s = sizes.get(c.id) as { width: number; height: number };
    return { id: c.id, x: p.x, y: p.y, width: s.width, height: s.height };
  });
  // What a card takes with its relations with itself, over it.
  const whole = new Map(
    cards.map((c) => {
      const up = loopRoom(loopsOf(d, c.id).length);
      return [c.id, { ...c, y: c.y - up, height: c.height + up }];
    }),
  );
  // Frames from the inside out: the innermost first, so an outer one wraps the inner ones already sized.
  const frames: Placed[] = [];
  const byFrame = new Map<string, Placed>();
  for (const f of [...d.frames].reverse()) {
    const inside: Placed[] = [
      ...[...whole.values()].filter((c) => d.cards.find((x) => x.id === c.id)?.frame === f.id),
      ...frames.filter((x) => d.frames.find((y) => y.id === x.id)?.frame === f.id),
    ];
    const x0 = Math.min(...inside.map((p) => p.x)) - FRAME_PAD;
    const y0 = Math.min(...inside.map((p) => p.y)) - FRAME_HEAD;
    const x1 = Math.max(...inside.map((p) => p.x + p.width)) + FRAME_PAD;
    const y1 = Math.max(...inside.map((p) => p.y + p.height)) + FRAME_PAD;
    const box = { id: f.id, x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
    frames.push(box);
    byFrame.set(f.id, box);
  }
  frames.reverse();
  for (const e of d.edges) {
    const at = e.from === e.to && cards.find((c) => c.id === e.from);
    if (!at) continue;
    const label = {
      x: at.x + at.width / 2,
      y: at.y - loopLift(d, e),
      width: labelWidth(e),
      height: LABEL_HEIGHT,
    };
    routes.push({ id: e.id, by: [], label });
  }
  return { frames, cards, routes };
}

/** All of a layout in one box: its cards, frames and names. */
export function boundsOf(l: Layout): Box {
  const boxes: Box[] = [
    ...l.cards,
    ...l.frames,
    ...l.routes.map((r) => ({
      ...r.label,
      x: r.label.x - (r.by.length ? r.label.width / 2 : CARD_WIDTH / 2 + LOOP_SIDE),
      width: r.by.length ? r.label.width : CARD_WIDTH + 2 * LOOP_SIDE,
      y: r.label.y - r.label.height / 2,
    })),
  ];
  if (!boxes.length) return { x: 0, y: 0, width: 0, height: 0 };
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return {
    x,
    y,
    width: Math.max(...boxes.map((b) => b.x + b.width)) - x,
    height: Math.max(...boxes.map((b) => b.y + b.height)) - y,
  };
}

/** What a card's dot takes to be pressed, at its own size (styles.css `.dg-card … .source`). */
export const HANDLE = 24;
const VIEW_PAD = 24;
/**
 * The canvas as it opens: everything at its own size, so it is read and a card's dot can be pressed (task 223: made
 * small enough to show it all, its letters were 5 px high). In the middle when it fits; else from its top left corner.
 */
export function firstView(l: Layout, stage: { width: number; height: number }) {
  const b = boundsOf(l);
  const at = (from: number, size: number, room: number) =>
    size + 2 * VIEW_PAD <= room ? (room - size) / 2 - from : VIEW_PAD - from;
  return { x: at(b.x, b.width, stage.width), y: at(b.y, b.height, stage.height), zoom: 1 };
}

const middle = (b: Box) => b.y + b.height / 2;
/** A curve from a point to another, level at both ends: it stays between them. */
const curve = (a: Point, b: Point) => {
  const mid = (a.x + b.x) / 2;
  return `C ${mid} ${a.y} ${mid} ${b.y} ${b.x} ${b.y}`;
};
/**
 * An arrow drawn between two cards: by its route while both are where they were laid out (`route`), else straight from
 * one to the other (one was dragged). It leaves and lands by the sides that face each other.
 */
export function edgePath(from: Box, to: Box, route?: Route): { d: string; label: Point } {
  const [r, l] = [from.x + from.width, to.x];
  const back = to.x + to.width <= from.x;
  const a = { x: back ? from.x : r, y: middle(from) };
  const b = { x: back ? to.x + to.width : l, y: middle(to) };
  if (route) {
    let d = `M ${a.x} ${a.y}`;
    let at = a;
    for (const s of route.by) {
      d += ` ${curve(at, { x: s.x0, y: s.y })} L ${s.x1} ${s.y}`;
      at = { x: s.x1, y: s.y };
    }
    return { d: `${d} ${curve(at, b)}`, label: route.label };
  }
  if (back || r <= l)
    return {
      d: `M ${a.x} ${a.y} ${curve(a, b)}`,
      label: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    };
  // One over the other: out by the right of both.
  const end = { x: to.x + to.width, y: middle(to) };
  const out = Math.max(a.x, end.x) + 70;
  return {
    d: `M ${a.x} ${a.y} C ${out} ${a.y} ${out} ${end.y} ${end.x} ${end.y}`,
    label: { x: (a.x + end.x + 6 * out) / 8, y: (a.y + end.y) / 2 },
  };
}
/** A relation of a card with itself: out of its right side, over it and back into its left. */
export function loopPath(card: Box, lift: number): { d: string; label: Point } {
  const [r, y] = [card.x + card.width, middle(card)];
  const top = card.y - lift;
  const mid = card.x + card.width / 2;
  return {
    d: `M ${r} ${y} C ${r + LOOP_SIDE} ${y} ${r + LOOP_SIDE} ${top} ${r} ${top} L ${card.x} ${top} C ${card.x - LOOP_SIDE} ${top} ${card.x - LOOP_SIDE} ${y} ${card.x} ${y}`,
    label: { x: mid, y: top },
  };
}

/** Components that share nothing are set side by side (rows at most this wide), not one under another. */
const ROW_WIDTH = 1500;
const COMPONENT_GAP = 60;

/**
 * Each card's top-left corner: dagre places each connected part (relations, and a mother with her daughters as a
 * cluster), and the parts go side by side, left to right, in rows; a grid if dagre fails.
 */
function placeCards(
  d: Diagram,
  sizes: Map<string, { width: number; height: number }>,
  room: number,
): { cards: Map<string, Point>; routes: Route[] } {
  const out = new Map<string, Point>();
  const routes: Route[] = [];
  let x = 0;
  let y = 0;
  let rowHeight = 0;
  for (const part of partsOf(d)) {
    const { cards: placed, routes: ways } = placePart(part, sizes);
    let width = 0;
    let height = 0;
    for (const [id, p] of placed) {
      const s = sizes.get(id) as { width: number; height: number };
      width = Math.max(width, p.x + s.width + FRAME_PAD);
      height = Math.max(height, p.y + s.height + FRAME_PAD);
    }
    if (x > 0 && x + width > room) {
      x = 0;
      y += rowHeight + COMPONENT_GAP;
      rowHeight = 0;
    }
    for (const [id, p] of placed) out.set(id, { x: p.x + x, y: p.y + y });
    for (const w of ways)
      routes.push({
        id: w.id,
        by: w.by.map((s) => ({ x0: s.x0 + x, x1: s.x1 + x, y: s.y + y })),
        label: { ...w.label, x: w.label.x + x, y: w.label.y + y },
      });
    x += width + COMPONENT_GAP;
    rowHeight = Math.max(rowHeight, height);
  }
  return { cards: out, routes };
}

/** The diagram split into its connected parts: joined by an arrow, or by being in one mother's frame. */
function partsOf(d: Diagram): Diagram[] {
  const parent = new Map(d.cards.map((c) => [c.id, c.id]));
  const find = (id: string): string => {
    const p = parent.get(id) ?? id;
    if (p === id) return id;
    const root = find(p);
    parent.set(id, root);
    return root;
  };
  const union = (a: string, b: string) => {
    if (parent.has(a) && parent.has(b)) parent.set(find(a), find(b));
  };
  for (const e of d.edges) union(e.from, e.to);
  const ownCard = new Map(d.frames.map((f) => [f.id, cardOf(f.type)]));
  for (const c of d.cards) if (c.frame) union(c.id, ownCard.get(c.frame) as string);
  for (const f of d.frames)
    if (f.frame) union(ownCard.get(f.id) as string, ownCard.get(f.frame) as string);
  const parts = new Map<string, Diagram>();
  for (const c of d.cards) {
    const root = find(c.id);
    const part = parts.get(root) ?? { frames: [], cards: [], edges: [] };
    part.cards.push(c);
    parts.set(root, part);
  }
  for (const part of parts.values()) {
    const ids = new Set(part.cards.map((c) => c.id));
    part.frames = d.frames.filter((f) => ids.has(ownCard.get(f.id) as string));
    part.edges = d.edges.filter((e) => ids.has(e.from) && ids.has(e.to));
  }
  return [...parts.values()];
}

/** One part by dagre (its mothers as clusters), from the origin; a row if dagre fails. */
function placePart(
  d: Diagram,
  sizes: Map<string, { width: number; height: number }>,
): { cards: Map<string, Point>; routes: Route[] } {
  const out = new Map<string, Point>();
  const loops = new Map(d.cards.map((c) => [c.id, loopRoom(loopsOf(d, c.id).length)]));
  try {
    // Several arrows from one card to another are several: each with its way and its name.
    const g = new dagre.graphlib.Graph({ compound: true, multigraph: true });
    g.setGraph({ rankdir: "LR", nodesep: 28, ranksep: 70, marginx: 0, marginy: 0 });
    g.setDefaultEdgeLabel(() => ({}));
    for (const f of d.frames) g.setNode(f.id, { label: f.name });
    for (const f of d.frames) if (f.frame) g.setParent(f.id, f.frame);
    for (const c of d.cards) {
      const s = sizes.get(c.id) as { width: number; height: number };
      // A card wants room around it for its frame, and above it for the frame's name.
      g.setNode(c.id, {
        width: s.width + 2 * FRAME_PAD,
        height: s.height + FRAME_HEAD + (loops.get(c.id) ?? 0),
      });
      if (c.frame) g.setParent(c.id, c.frame);
    }
    const ways = d.edges.filter((e) => e.from !== e.to);
    for (const e of ways)
      g.setEdge(e.from, e.to, { width: labelWidth(e), height: LABEL_HEIGHT, labelpos: "c" }, e.id);
    dagre.layout(g);
    let minX = Infinity;
    let minY = Infinity;
    for (const c of d.cards) {
      const n = g.node(c.id);
      const s = sizes.get(c.id) as { width: number; height: number };
      if (!n || !Number.isFinite(n.x) || !Number.isFinite(n.y)) throw new Error("no position");
      const over = FRAME_HEAD + (loops.get(c.id) ?? 0);
      const p = { x: n.x - s.width / 2, y: n.y - s.height / 2 + over / 2 };
      out.set(c.id, p);
      minX = Math.min(minX, p.x - FRAME_PAD);
      minY = Math.min(minY, p.y - over);
    }
    // A column holds cards or names, in line: an arrow crosses it level, as far as its widest goes, and turns between.
    const near = (a: number, b: number) => Math.abs(a - b) < 1;
    const half = (x: number) =>
      d.cards.some((c) => near(g.node(c.id).x, x))
        ? CARD_WIDTH / 2
        : Math.max(
            0,
            ...ways.flatMap((e) =>
              near(g.edge(e.from, e.to, e.id).x, x) ? labelWidth(e) / 2 : [],
            ),
          );
    const routes = ways.map((e): Route => {
      const way = g.edge(e.from, e.to, e.id);
      const forth = g.node(e.from).x < g.node(e.to).x ? 1 : -1;
      return {
        id: e.id,
        // Its first and last points are the cards' own.
        by: way.points.slice(1, -1).map((p: Point) => ({
          x0: p.x - forth * half(p.x) - minX,
          x1: p.x + forth * half(p.x) - minX,
          y: p.y - minY,
        })),
        label: { x: way.x - minX, y: way.y - minY, width: labelWidth(e), height: LABEL_HEIGHT },
      };
    });
    for (const [id, p] of out) out.set(id, { x: p.x - minX, y: p.y - minY });
    return { cards: out, routes };
  } catch {
    let x = FRAME_PAD;
    for (const c of d.cards) {
      out.set(c.id, { x, y: FRAME_HEAD + (loops.get(c.id) ?? 0) });
      x += CARD_WIDTH + 2 * FRAME_PAD + 40;
    }
    return { cards: out, routes: [] };
  }
}
