// A view's rows and columns (task 219): how they are ordered, what a new row starts with, what goes with a column.
import type { DatabaseView } from "@boni/views";
import { describe, expect, it } from "vitest";
import type { DataField, DataRow, DataType, DataValue } from "./agent.ts";
import { newRowValues } from "./newRow.ts";
import { OPTION_COLORS, optionColorName } from "./optionColor.ts";
import { sortRows } from "./rowOrder.ts";
import { fieldsInOrder, movedTo, withoutField } from "./viewColumns.ts";

const field = (id: string, type: string, more: Partial<DataField> = {}) =>
  ({ id, name: id, type, ...more }) as DataField;
const TYPE = {
  id: "t",
  name: "T",
  titleField: "title",
  fields: [
    field("title", "text"),
    field("state", "select", {
      options: [
        { id: "todo", name: "Por hacer" },
        { id: "done", name: "Hecha" },
      ],
    }),
    field("due", "date"),
    field("at", "datetime"),
    field("tags", "multiselect", { options: [{ id: "a", name: "a" }] }),
    field("n", "number"),
    field("ok", "checkbox"),
    field("of", "relation", { relation: { target: "p", many: false } }),
  ],
} as unknown as DataType;
const row = (id: string, values: Record<string, DataValue>): DataRow => ({
  id,
  values,
  updated: 0,
});
const order = (rows: DataRow[], sort: DatabaseView["sort"]) =>
  sortRows(rows, TYPE, { layout: "table", sort })
    .map((r) => r.id)
    .join("");

describe("a view's order (problem 173)", () => {
  const rows = [
    row("a", { state: "done", due: "2026-01-02" }),
    row("b", { state: "todo", due: "2026-01-03" }),
    row("c", { state: "todo" }),
    row("d", { state: "todo", due: "2026-01-01" }),
    row("e", {}),
  ];
  it("problem 173 · sorts by its second field where the first is the same, a list in its values' order", () => {
    expect(order(rows, { field: "state", more: [{ field: "due" }] })).toBe("dbcae");
    expect(order(rows, { field: "state", more: [{ field: "due", desc: true }] })).toBe("bdcae");
  });
  it("problem 173 · a row with no value goes last either way", () => {
    expect(order(rows, { field: "due" })).toBe("dabce");
    expect(order(rows, { field: "due", desc: true })).toBe("badce");
  });
  it("task 257 · a relation goes by the titles it shows, words with accents where a dictionary has them", () => {
    const of = [row("a", { of: "e_1" }), row("b", { of: "e_2" }), row("c", { of: "e_3" })];
    const titles = { e_1: "Zócalo", e_2: "Árbol", e_3: "Casa" };
    const sorted = (desc: boolean) =>
      sortRows(of, TYPE, { layout: "table", sort: { field: "of", desc } }, titles)
        .map((r) => r.id)
        .join("");
    expect([sorted(false), sorted(true)]).toEqual(["bca", "acb"]);
    const named = ["Zumo", "Ñu", "árbol", "Nuez", "casa"].map((title) => row(title, { title }));
    expect(
      sortRows(named, TYPE, { layout: "table", sort: { field: "title" } }).map((r) => r.id),
    ).toEqual(["árbol", "casa", "Nuez", "Ñu", "Zumo"]);
  });
  it("sorts instants by when they are, whatever offset they were written with", () => {
    const at = [
      row("a", { at: "2026-06-01T10:00:00+02:00" }),
      row("b", { at: "2026-06-01T09:00:00Z" }),
    ];
    expect(order(at, { field: "at" })).toBe("ab");
  });
});

describe("a new row in a filtered view (problem 109)", () => {
  const values = (...rules: Parameters<typeof newRowValues>[1] & object) =>
    newRowValues(TYPE, rules, "2026-12-22");
  it("problem 109 · takes the values the filter asks for, today among them", () => {
    expect(
      values(
        { field: "state", op: "is", value: "done" },
        { field: "due", op: "is", value: "today" },
        { field: "tags", op: "contains", value: "a" },
        { field: "ok", op: "checked" },
      ),
    ).toEqual({ state: "done", due: "2026-12-22", tags: ["a"], ok: true });
  });
  it("problem 314 · of a rule by several days, today when it is one of them, else the first", () => {
    const due = (value: string) => values({ field: "due", op: "is", value }).due;
    expect(due("this_week")).toBe("2026-12-22");
    expect(due("next_7_days")).toBe("2026-12-22");
    expect(due("2027-01-04/2027-01-10")).toBe("2027-01-04");
  });
  it("problem 109 · a rule that names no one value gives none; of a group by «o», its first", () => {
    expect(values({ field: "n", op: "gt", value: 10 })).toEqual({});
    // One of a value the list no longer has: the server would refuse the row.
    expect(values({ field: "tags", op: "contains", value: "gone" })).toEqual({});
    expect(
      values({
        join: "or",
        rules: [
          { field: "state", op: "is", value: "todo" },
          { field: "n", op: "is", value: 3 },
        ],
      }),
    ).toEqual({ state: "todo" });
  });
});

describe("a view's columns", () => {
  const ids = (l: { id: string }[]) => l.map((x) => x.id).join(" ");
  it("problem 172 · go where they are put, the title first, a new one beside its neighbour", () => {
    const own = [
      field("title", "text"),
      field("a", "text"),
      field("b", "text"),
      field("c", "text"),
    ];
    expect(ids(fieldsInOrder(own, "title", ["c", "a"]))).toBe("title c a b");
    expect(ids(movedTo(own, "c", "a"))).toBe("title c a b");
    expect(movedTo(own, "a", "a")).toBe(own);
  });
  it("problem 181 · a deleted column leaves the view's filter, order, sort and the rest", () => {
    const view: DatabaseView = {
      layout: "table",
      filter: [
        { field: "a", op: "is", value: "x" },
        { join: "or", rules: [{ field: "a", op: "empty" }] },
        { field: "b", op: "empty" },
      ],
      sort: { field: "a", more: [{ field: "b" }] },
      order: ["a", "b"],
      hide: ["a"],
      group: "a",
    };
    expect(withoutField(view, "a")).toEqual({
      layout: "table",
      filter: [{ field: "b", op: "empty" }],
      sort: { field: "b" },
      order: ["b"],
    });
  });
  it("problem 180 · a list's value has the colour it was given, else its place's", () => {
    const options = [
      { id: "a", name: "a" },
      { id: "b", name: "b", color: "red" },
    ] as never;
    expect(optionColorName(options, "a")).toBe("blue");
    expect(optionColorName(options, "b")).toBe("red");
    expect(OPTION_COLORS).toHaveLength(9);
  });
});
