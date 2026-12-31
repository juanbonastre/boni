// @vitest-environment-options { "url": "http://localhost/?sample" }
/**
 * The undo history: a step takes back what the edit changed on the rows of now, and nothing that came from elsewhere;
 * and the store over it (the steps passed over, the toast's own step, a discarded draft's).
 */
import {
  type CalendarView,
  type Collection,
  makeModel,
  type PropValue,
  type Row,
} from "@boni/calendar";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { type Step, stepOf, takeBack } from "./history.ts";

vi.mock("./idb.ts", () => ({
  kvStore: () => ({
    get: async () => null,
    put: async () => {},
    delete: async () => {},
    keys: async () => [],
  }),
}));
const { useApp } = await import("./store.ts");
const { aliases } = await import("./serverWriter.ts");

type Values = Record<string, PropValue>;
const collection = (id: string, columns: string[]): Collection => ({
  id,
  name: id,
  columns: columns.map((c) => ({ id: c, name: c, type: "text" })),
});
const view = (id: string, title: string, location: string, series = {}): CalendarView => ({
  id,
  collectionId: id,
  accountId: "acc",
  color: "#60a5fa",
  visible: true,
  mapping: {
    title,
    location,
    when: { kind: "split", date: "date", startTime: "start", endTime: "end" },
    ...series,
  },
});
const WHEN = ["date", "start", "end"];
/** Two calendars that keep a title and a place in columns of their own; «Nivel» is a property of the first alone. */
const model = makeModel(
  [
    collection("clases", ["titulo", "lugar", "nivel", "regla", "fuera", ...WHEN]),
    collection("planes", ["nombre", "sitio", ...WHEN]),
  ],
  [
    view("clases", "titulo", "lugar", { recurrence: "regla", exdates: "fuera" }),
    view("planes", "nombre", "sitio"),
  ],
  { defaultTz: "Europe/Madrid" },
);

const row = (id: string, values: Values = {}, more: Partial<Row> = {}): Row => ({
  id,
  collectionId: "clases",
  values: { titulo: id, date: "2026-10-22", start: "09:00", end: "10:00", ...values },
  created: 0,
  updated: 0,
  ...more,
});
const set = (r: Row, values: Values): Row => ({ ...r, values: { ...r.values, ...values } });
const take = (step: Step, rows: Row[], alias: Record<string, string> = {}) =>
  takeBack(step, rows, model, (id) => alias[id]);

const A = row("a", { lugar: "Aula 1" });
const B = row("b");
const C = row("c");

describe("a step taken back on the rows of now", () => {
  it("writes only the columns the edit changed; what arrived since stays, and redo is the same", () => {
    const edited = set(A, { lugar: "Aula 2" });
    const step = stepOf([A, B], [edited, B]);
    expect(step).toEqual([{ before: A, after: edited }]);
    // Meanwhile elsewhere: another event, this one's end and the other's title.
    const b = set(B, { titulo: "otro" });
    const undone = take(step, [set(edited, { end: "11:30" }), b, C]);
    expect(undone.rows).toEqual([set(A, { end: "11:30" }), b, C]);
    expect(undone.rows[1]).toBe(b);
    const later = [set(A, { end: "12:00" }), b, C];
    const redone = take(undone.done, later);
    expect(redone.rows).toEqual([set(edited, { end: "12:00" }), b, C]);
    expect(take(redone.done, redone.rows).rows).toEqual(later);
  });

  it("a column changed elsewhere after the step keeps that value; with nothing left, the rows are untouched", () => {
    const edited = set(A, { lugar: "Aula 2", start: "15:00", nivel: "alto" });
    const step = stepOf([A], [edited]);
    // The column the edit added goes; the place of elsewhere stays.
    expect(take(step, [set(edited, { lugar: "Aula 3" })]).rows).toEqual([
      set(A, { lugar: "Aula 3" }),
    ]);
    const all = [set(edited, { lugar: "Aula 3", start: "16:00", nivel: "bajo" })];
    const nothing = take(step, all);
    expect(nothing.rows).toBe(all);
    expect(nothing.done).toEqual([]);
  });

  it("a row made goes, also changed since, and redo brings it as it was then", () => {
    const step = stepOf([A], [A, B]);
    const changed = set(B, { end: "11:30" });
    const undone = take(step, [A, changed, C]);
    expect(undone.rows).toEqual([A, C]);
    expect(take(undone.done, undone.rows).rows).toEqual([A, C, changed]);
    // Removed elsewhere already: nothing to take back.
    expect(take(step, [A]).done).toEqual([]);
  });

  it("rows removed come back, but not one that is back already", () => {
    const step = stepOf([A, B, C], [C]);
    const b = set(B, { titulo: "vuelta" });
    const undone = take(step, [C, b]);
    expect(undone.rows).toEqual([C, b, A]);
    expect(take(undone.done, undone.rows).rows).toEqual([C, b]);
  });

  it("a row changed here and removed elsewhere since does not come back", () => {
    const step = stepOf([A, B], [set(A, { lugar: "Aula 2" }), set(B, { lugar: "Aula 2" })]);
    expect(take(step, [set(B, { lugar: "Aula 2" })]).rows).toEqual([B]);
  });

  it("the body is a column more", () => {
    const [was, is] = [row("a", {}, { body: "uno" }), row("a", {}, { body: "dos" })];
    const step = stepOf([was], [is]);
    expect(take(step, [set(is, { end: "11:30" })]).rows).toEqual([set(was, { end: "11:30" })]);
    const elsewhere = [row("a", {}, { body: "tres" })];
    expect(take(step, elsewhere).rows).toBe(elsewhere);
    expect(take(stepOf([A], [{ ...A, body: "uno" }]), [{ ...A, body: "uno" }]).rows).toEqual([A]);
  });

  it("a value the server gives back in another form is no change from elsewhere", () => {
    const edited = set(A, { lugar: null, nivel: 3, titulo: "x, y" });
    const step = stepOf([A], [edited]);
    const { lugar: _, ...values } = edited.values;
    const back = { ...edited, values: { ...values, nivel: "3", titulo: ["x", "y"] } };
    expect(take(step, [back]).rows).toEqual([A]);
    // A text is kept trimmed.
    const spaced = stepOf([A], [set(A, { titulo: "Con espacio " })]);
    expect(take(spaced, [set(A, { titulo: "Con espacio" })]).rows).toEqual([A]);
  });

  it("a list in the order the server keeps it is no change from elsewhere (task 396)", () => {
    const step = stepOf([set(A, { nivel: ["m"] })], [set(A, { nivel: ["m", "b"] })]);
    expect(take(step, [set(A, { nivel: ["b", "m"] })]).rows).toEqual([set(A, { nivel: ["m"] })]);
    const since = [set(A, { nivel: ["b", "m", "x"] })];
    expect(take(step, since).rows).toBe(since);
  });

  it("the days a step took out of a series go back, and one taken out elsewhere since stays out (task 396)", () => {
    const series = (days: string[] | null) => row("s", { fuera: days });
    const [first, second, other] = ["2026-11-19", "2026-11-05", "2026-11-26"] as const;
    const loose = row("l", { date: second });
    const step = stepOf([series([first])], [series([first, second]), loose]);
    // As the server gives them back: in their order.
    const undone = take(step, [series([second, first]), loose]);
    expect(undone.rows).toEqual([series([first])]);
    expect(take(undone.done, undone.rows).rows).toEqual([series([second, first]), loose]);
    expect(take(step, [series([second, first, other]), loose]).rows).toEqual([
      series([first, other]),
    ]);
    // The only one, and one put back elsewhere since.
    const one = stepOf([series(null)], [series([second]), loose]);
    expect(take(one, [series([second, other]), loose]).rows).toEqual([series([other])]);
    expect(take(step, [series([first]), loose]).rows).toEqual([series([first])]);
  });

  it("acts on the row a temporary id became, also after it was removed and made again", () => {
    const made = row("ev-1");
    const titled = set(made, { titulo: "Con título" });
    const alias = { "ev-1": "e_1", e_1: "e_2" };
    const now = { ...titled, id: "e_1" };
    const title = take(stepOf([made], [titled]), [now], alias);
    expect(title.rows).toEqual([{ ...made, id: "e_1" }]);
    expect(take(stepOf([], [made]), [now], alias).rows).toEqual([]);
    expect(take(stepOf([made], [titled]), [{ ...now, id: "e_2" }], alias).rows[0]?.id).toBe("e_2");
  });
});

describe("a move between calendars taken back", () => {
  const full = { ...set(A, { nivel: "alto", oculto: "x" }), body: "notas" };
  const moved: Row = {
    ...A,
    collectionId: "planes",
    values: { nombre: "a", sitio: "Aula 1", date: "2026-10-22", start: "09:00", end: "10:00" },
  };
  const step = stepOf([full], [moved]);

  it("brings back the row whole, with what its other calendar has no column for", () => {
    const undone = take(step, [moved, B]);
    expect(undone.rows).toEqual([full, B]);
    expect(take(undone.done, undone.rows).rows).toEqual([moved, B]);
  });

  it("keeps what changed elsewhere since, in the columns of the calendar it goes back to", () => {
    expect(take(step, [set(moved, { sitio: "Aula 9", end: "11:30" })]).rows).toEqual([
      set(full, { lugar: "Aula 9", end: "11:30" }),
    ]);
  });

  it("a row moved elsewhere since stays there, and the rest of the edit is taken back", () => {
    const place = stepOf([A], [set(A, { lugar: "Aula 2" })]);
    const there = set(moved, { sitio: "Aula 2" });
    expect(take(place, [there]).rows).toEqual([moved]);
    const back = [set(full, { end: "11:30" })];
    expect(take(step, back).rows).toBe(back);
  });
});

describe("the history in the store", () => {
  const app = () => useApp.getState();
  const ev = (id: string) => app().data.events.find((e) => e.id === id);
  /** Changed as another device does: the rows, and no history. */
  const elsewhere = (id: string, patch: { title?: string; location?: string }) => {
    const { past, future } = app();
    app().updateEvent(id, patch);
    useApp.setState({ past, future });
  };
  let ids: string[];
  beforeEach(() => {
    app().clearSelection();
    app().resetData();
    const day = app().today();
    ids = ["uno", "dos"].map((title) =>
      app().addEvent({ title, when: { kind: "allday", startDay: day, endDay: day } }),
    );
    app().clearSelection();
    useApp.setState({ past: [], future: [] });
  });
  const [first, second] = [() => ids[0] ?? "", () => ids[1] ?? ""];

  it("a step that changes nothing any more is passed over with no write, in undo and in redo", () => {
    app().updateEvent(first(), { title: "uno nuevo" });
    app().updateEvent(second(), { title: "dos nuevo" });
    elsewhere(second(), { title: "de otro sitio" });
    app().undo();
    expect([ev(first())?.title, ev(second())?.title]).toEqual(["uno", "de otro sitio"]);
    expect([app().past.length, app().future.length]).toEqual([0, 1]);
    elsewhere(first(), { title: "también" });
    const { rows } = app();
    app().redo();
    app().undo();
    expect(app().rows).toBe(rows);
  });

  it("the toast's «Deshacer» takes back its own step, never the one before", () => {
    app().updateEvent(first(), { location: "Aula 1" });
    app().editEvents([second()], { location: "Aula 2" }, true);
    const { toast } = app();
    expect(toast?.undo).toBe(app().past.at(-1));
    elsewhere(second(), { location: "Aula 3" });
    app().undo(toast?.undo);
    expect([ev(first())?.location, ev(second())?.location]).toEqual(["Aula 1", "Aula 3"]);
    elsewhere(second(), { location: "Aula 2" });
    // Another edit since: it stays.
    app().updateEvent(first(), { title: "uno nuevo" });
    app().undo(toast?.undo);
    expect([ev(first())?.title, ev(second())?.location]).toEqual(["uno nuevo", ""]);
    app().undo(toast?.undo);
    expect(app().past).toHaveLength(2);
  });

  it("a draft discarded takes its own steps with it, by either of its ids, and leaves the others", () => {
    app().updateEvent(first(), { title: "uno nuevo" });
    const when = { kind: "allday" as const, startDay: app().today(), endDay: app().today() };
    const draft = app().addEvent({ when });
    app().updateEvent(draft, { when: { ...when, endDay: when.endDay + 1 } });
    aliases.set(draft, "e_real");
    useApp.setState((s) => {
      const rows = s.rows.map((r) => (r.id === draft ? { ...r, id: "e_real" } : r));
      const data = { ...s.data, events: s.projector.project(rows) };
      return { rows, data, newEventId: "e_real", popoverId: "e_real", selectedId: "e_real" };
    });
    app().clearSelection();
    expect(ev("e_real")).toBeUndefined();
    expect(app().past).toHaveLength(1);
    app().undo();
    app().redo();
    expect([ev(first())?.title, ev("e_real"), ev(draft)]).toEqual([
      "uno nuevo",
      undefined,
      undefined,
    ]);
  });

  it("keeps the last 100 steps", () => {
    for (let i = 0; i < 102; i++) app().updateEvent(first(), { title: `título ${i}` });
    expect(app().past).toHaveLength(100);
    for (let i = 0; i < 102; i++) app().undo();
    expect(ev(first())?.title).toBe("título 1");
  });
});
