/** (test) «Mis datos» as a diagram, computed from an invented schema (task 59a, D-40). */
import { FIELD_TYPES } from "@boni/entities";
import { describe, expect, it } from "vitest";
import { translator } from "../i18n.ts";
import type { DataType } from "./agent.ts";
import {
  type Box,
  boundsOf,
  CARD_WIDTH,
  cardOf,
  diagramOf,
  edgePath,
  firstView,
  frameOf,
  HANDLE,
  layoutOf,
  loopLift,
  loopPath,
  type Placed,
} from "./diagram.ts";

const rowUi = { open: false, hidden: [], related: false, folded: [], widths: {}, views: [] };
const type = (t: Partial<DataType> & { id: string; name: string }): DataType => ({
  icon: "",
  titleField: "f_title",
  fields: [],
  count: 0,
  level: "visible",
  rules: [],
  rowUi,
  ...t,
});
const text = (id: string, name: string) => ({ id, name, type: "text" });
const TYPES: DataType[] = [
  type({ id: "t_area", name: "Área", count: 9, fields: [text("f_t", "Nombre")] }),
  type({
    id: "t_proyecto",
    name: "Proyecto",
    count: 81,
    fields: [
      text("f_t", "Título"),
      { id: "f_area", name: "Área", type: "relation", relation: { target: "t_area", many: false } },
    ],
  }),
  type({
    id: "t_agenda",
    name: "Agenda",
    fields: [
      text("f_t", "Título"),
      { id: "f_area", name: "Área", type: "relation", relation: { target: "t_area", many: false } },
    ],
  }),
  type({
    id: "t_tarea",
    name: "Tarea",
    parent: "t_agenda",
    count: 1722,
    level: "opaque",
    fields: [
      { ...text("f_t", "Título"), inherited: true },
      {
        id: "f_area",
        name: "Área",
        type: "relation",
        relation: { target: "t_area", many: false },
        inherited: true,
      },
      { id: "f_hecha", name: "Hecha", type: "checkbox" },
      {
        id: "f_proy",
        name: "Proyecto",
        type: "relation",
        relation: { target: "t_proyecto", many: false },
      },
    ],
  }),
  type({
    id: "t_evento",
    name: "Evento",
    parent: "t_agenda",
    count: 1125,
    fields: [{ id: "f_dia", name: "Día", type: "date" }],
  }),
  type({
    id: "t_correo",
    name: "Correos",
    readOnly: true,
    level: "private",
    fields: [
      text("f_asunto", "Asunto"),
      {
        id: "f_adj",
        name: "Adjuntos",
        type: "relation",
        relation: { target: "t_archivo", many: true },
      },
      { id: "f_otro", name: "Otro", type: "relation", relation: { target: "t_fuera", many: true } },
    ],
  }),
  type({ id: "t_archivo", name: "Archivos", count: 385 }),
  type({
    id: "t_calls",
    name: "Llamadas a modelos",
    system: true,
    fields: [text("f_t", "Modelo")],
  }),
];

describe("the diagram of the collections (task 59a)", () => {
  const d = diagramOf(TYPES);
  it("a card per collection with its own fields, a frame per mother, Boni's own records out", () => {
    expect(d.cards.map((c) => c.type)).toEqual([
      "t_area",
      "t_proyecto",
      "t_agenda",
      "t_tarea",
      "t_evento",
      "t_correo",
      "t_archivo",
    ]);
    expect(d.frames).toEqual([
      {
        id: frameOf("t_agenda"),
        type: "t_agenda",
        name: "Agenda",
        icon: "",
        level: "visible",
        frame: null,
      },
    ]);
    const tarea = d.cards.find((c) => c.type === "t_tarea");
    // The mother's fields are hers; the daughter's card lists only its own, inside her frame.
    expect(tarea?.fields.map((f) => f.name)).toEqual(["Hecha", "Proyecto"]);
    expect(tarea).toMatchObject({ frame: frameOf("t_agenda"), level: "opaque", count: 1722 });
    expect(d.cards.find((c) => c.type === "t_agenda")?.frame).toBe(frameOf("t_agenda"));
    expect(d.cards.find((c) => c.type === "t_area")?.frame).toBeNull();
    expect(d.cards.find((c) => c.type === "t_correo")?.readOnly).toBe(true);
  });
  it("an arrow per relation field, from the card that has it (never twice for an inherited one), to collections that exist", () => {
    expect(d.edges).toEqual([
      {
        id: "t_proyecto:f_area",
        from: cardOf("t_proyecto"),
        to: cardOf("t_area"),
        name: "Área",
        many: false,
      },
      {
        id: "t_agenda:f_area",
        from: cardOf("t_agenda"),
        to: cardOf("t_area"),
        name: "Área",
        many: false,
      },
      {
        id: "t_tarea:f_proy",
        from: cardOf("t_tarea"),
        to: cardOf("t_proyecto"),
        name: "Proyecto",
        many: false,
      },
      {
        id: "t_correo:f_adj",
        from: cardOf("t_correo"),
        to: cardOf("t_archivo"),
        name: "Adjuntos",
        many: true,
      },
    ]);
  });
  it("laid out: every card placed, no two overlapping, each frame around what it holds", () => {
    const l = layoutOf(d);
    expect(l.cards.map((c) => c.id).sort()).toEqual(d.cards.map((c) => c.id).sort());
    for (const a of l.cards)
      for (const b of l.cards)
        if (a !== b)
          expect(
            a.x + a.width <= b.x ||
              b.x + b.width <= a.x ||
              a.y + a.height <= b.y ||
              b.y + b.height <= a.y,
          ).toBe(true);
    const agenda = l.frames.find((f) => f.id === frameOf("t_agenda"));
    if (!agenda) throw new Error("no frame");
    for (const id of ["t_agenda", "t_tarea", "t_evento"].map(cardOf)) {
      const c = l.cards.find((x) => x.id === id);
      if (!c) throw new Error(id);
      expect(c.x).toBeGreaterThanOrEqual(agenda.x);
      expect(c.y).toBeGreaterThan(agenda.y + 20); // room for the frame's name
      expect(c.x + c.width).toBeLessThanOrEqual(agenda.x + agenda.width);
      expect(c.y + c.height).toBeLessThanOrEqual(agenda.y + agenda.height);
    }
    const area = l.cards.find((x) => x.id === cardOf("t_area"));
    expect(
      area &&
        (area.x >= agenda.x + agenda.width ||
          area.x + area.width <= agenda.x ||
          area.y >= agenda.y + agenda.height ||
          area.y + area.height <= agenda.y),
    ).toBe(true);
    // The same schema always gives the same picture.
    expect(layoutOf(d)).toEqual(l);
  });
});

/** Points of an arrow as it is drawn (its `M`, `L` and `C`), every few pixels. */
const drawnBy = (d: string) => {
  const out: { x: number; y: number }[] = [];
  let at = { x: 0, y: 0 };
  for (const [, op, rest] of d.matchAll(/([MLC])([^MLC]*)/g)) {
    const n = (rest ?? "").trim().split(/\s+/).map(Number);
    const p = (i: number) => ({ x: n[i] as number, y: n[i + 1] as number });
    const [a, b, c, e] =
      op === "C" ? [at, p(0), p(2), p(4)] : [op === "M" ? p(0) : at, at, p(0), p(0)];
    for (let i = 0; i <= 40; i++) {
      const k = i / 40;
      const mix = (w: "x" | "y") =>
        op === "C"
          ? (1 - k) ** 3 * a[w] +
            3 * (1 - k) ** 2 * k * b[w] +
            3 * (1 - k) * k * k * c[w] +
            k ** 3 * e[w]
          : a[w] + (e[w] - a[w]) * k;
      out.push({ x: mix("x"), y: mix("y") });
    }
    at = e;
  }
  return out;
};
const rel = (id: string, name: string, target: string, many = false) => ({
  id,
  name,
  type: "relation",
  relation: { target, many },
});
/** Tasks of projects and of people, projects of people: the arrow from the first to the last passes the middle one. */
const THREE = [
  type({ id: "t_p", name: "Personas", fields: [text("f_t", "Nombre"), text("f_c", "Correo")] }),
  type({
    id: "t_y",
    name: "Proyectos",
    fields: [text("f_t", "Título"), rel("f_r", "Responsable", "t_p")],
  }),
  type({
    id: "t_t",
    name: "Tareas",
    fields: [
      text("f_t", "Título"),
      rel("f_y", "Proyecto", "t_y"),
      rel("f_q", "Asignada a", "t_p", true),
      rel("f_v", "Revisada por", "t_p"),
      rel("f_a", "Bloqueada por", "t_t", true),
      rel("f_b", "Sigue a", "t_t"),
    ],
  }),
  type({ id: "t_v", name: "Viajes", fields: [rel("f_c", "Con", "t_p", true)] }),
  // The other way round: an arrow that goes back.
  type({ id: "t_n", name: "Notas", fields: [rel("f_t", "De la tarea", "t_t")] }),
  type({
    id: "t_s",
    name: "Sesiones",
    fields: [rel("f_n", "Nota", "t_n"), rel("f_p", "Con", "t_p")],
  }),
];
const BACK = [
  ...THREE.slice(0, 1),
  type({ id: "t_p2", name: "Equipos", fields: [rel("f_l", "Lidera", "t_p")] }),
  type({ id: "t_p", name: "Personas", fields: [rel("f_e", "Equipo", "t_p2")] }),
].slice(1);

describe("its arrows and its first view (task 223, problems 347 and 400)", () => {
  const apart = (a: Box, b: Box) =>
    a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
  /** A name's box by its corner (a route has it by its middle). */
  const corner = (b: Box): Box => ({ ...b, x: b.x - b.width / 2, y: b.y - b.height / 2 });
  for (const [what, types] of [
    ["the first schema", TYPES],
    [
      "an arrow that passes another card, two between the same two, two of a card with itself",
      THREE,
    ],
    ["two cards that point to each other", BACK],
  ] as const)
    it(`every relation is drawn and named, none behind a card: ${what}`, () => {
      const d = diagramOf(types);
      const l = layoutOf(d, 900);
      expect(l.routes.map((r) => r.id).sort()).toEqual(d.edges.map((e) => e.id).sort());
      const names = l.routes.map((r) => corner(r.label));
      const card = (id: string) => l.cards.find((c) => c.id === id) as Placed;
      for (const [i, n] of names.entries()) {
        for (const c of l.cards)
          expect(apart(n, c), `name ${l.routes[i]?.id} on ${c.id}`).toBe(true);
        for (const m of names.slice(i + 1)) expect(apart(n, m)).toBe(true);
      }
      for (const e of d.edges) {
        const route = l.routes.find((r) => r.id === e.id);
        const { d: path, label } =
          e.from === e.to
            ? loopPath(card(e.from), loopLift(d, e))
            : edgePath(card(e.from), card(e.to), route);
        expect(label).toMatchObject({ x: route?.label.x, y: route?.label.y });
        for (const p of drawnBy(path))
          for (const c of l.cards)
            expect(
              p.x <= c.x + 0.5 || p.x >= c.x + c.width - 0.5 || p.y <= c.y || p.y >= c.y + c.height,
              `${e.id} behind ${c.id}`,
            ).toBe(true);
      }
    });
  it("a card dragged away keeps its arrows, by the sides that face each other", () => {
    const box = (x: number, y: number) => ({ x, y, width: CARD_WIDTH, height: 100 });
    const ends = (d: string) => [drawnBy(d)[0], drawnBy(d).at(-1)];
    expect(ends(edgePath(box(0, 0), box(400, 200)).d)).toEqual([
      { x: 220, y: 50 },
      { x: 400, y: 250 },
    ]);
    expect(ends(edgePath(box(400, 0), box(0, 200)).d)).toEqual([
      { x: 400, y: 50 },
      { x: 220, y: 250 },
    ]);
    expect(ends(edgePath(box(0, 0), box(50, 200)).d)).toEqual([
      { x: 220, y: 50 },
      { x: 270, y: 250 },
    ]);
  });
  it("opens at its own size: its letters are read and a card's dot can be pressed; whole and in the middle when it fits, from its corner when it does not", () => {
    const stage = { width: 930, height: 630 };
    const many = Array.from({ length: 14 }, (_, i) =>
      type({
        id: `t_${i}`,
        name: `Colección ${i}`,
        fields: Array.from({ length: 6 }, (_, k) => text(`f_${k}`, `Campo ${k}`)),
      }),
    );
    for (const types of [TYPES, THREE, many, many.slice(0, 1)]) {
      const l = layoutOf(diagramOf(types), stage.width);
      const v = firstView(l, stage);
      expect(12 * v.zoom).toBeGreaterThanOrEqual(12);
      expect(HANDLE * v.zoom).toBeGreaterThanOrEqual(24);
      const b = boundsOf(l);
      expect(b.x + v.x).toBeGreaterThanOrEqual(0);
      expect(b.y + v.y).toBeGreaterThanOrEqual(0);
      if (b.height + 48 <= stage.height) expect(b.y + b.height + v.y).toBeLessThanOrEqual(630);
    }
    // Parts that share nothing go in rows as wide as the canvas: what does not fit is below.
    expect(boundsOf(layoutOf(diagramOf(many), stage.width)).width).toBeLessThanOrEqual(930);
  });
});

it("problem 402 · every kind of field a card shows has its word, in both languages", () => {
  for (const lang of ["es", "en"] as const) {
    const t = translator(lang);
    const has = (key: string) => t(key) !== key;
    expect(
      FIELD_TYPES.filter((k) => !has(`db.col.kinds.${k}`) && !has(`data.kind.${k}`)),
      lang,
    ).toEqual([]);
  }
});
