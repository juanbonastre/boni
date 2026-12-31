/**
 * A chart of any collection (D-178), as the server draws it (apps/server/src/anyCharts.ts), for the stand-in server of
 * fixtures.ts: over the rows it gives of that collection, whatever they are, with the same engine and the same refusals.
 */
import type { Entity, TypeDef } from "../packages/entities/src/index.ts";
import {
  type CollectionChart,
  chartGone,
  collectionChartRows,
  computeCollectionChart,
} from "../packages/views/src/index.ts";

interface Asked {
  spec: CollectionChart;
  types: (TypeDef & { parent?: string })[];
  rows: { id: string; values: Entity["values"]; updated?: number }[];
  titles: Record<string, string>;
  /** Asked for the rows of one of its points (null: all it counts), and not for its numbers. */
  point?: string | null;
}

export function chartEngine(a: Asked, today: string): { status: number; body: unknown } {
  const types = Object.fromEntries(a.types.map((x) => [x.id, x]));
  const gone = chartGone(a.spec, types);
  if (gone)
    return { status: 422, body: { error: { code: `${gone}_gone`, message: `${gone} gone` } } };
  const rows = a.rows.map((r) => ({
    created: 1,
    version: 1,
    ...r,
    updated: r.updated ?? 1,
    type: a.spec.collection,
  })) as Entity[];
  const read = {
    today,
    zone: "Europe/Madrid",
    titleOf: (id: string) => a.titles[id] ?? a.rows.find((r) => r.id === id)?.id ?? null,
  };
  if (a.point === undefined)
    return {
      status: 200,
      body: {
        ...computeCollectionChart(a.spec, types, rows, read),
        computed_at: `${today}T10:00:00.000Z`,
      },
    };
  const counted = collectionChartRows(a.spec, types, rows, { ...read, point: a.point });
  return {
    status: 200,
    body: {
      type: a.spec.collection,
      rows: counted.map(({ id, values, updated }) => ({ id, values, updated })),
      total: counted.length,
      titles: a.titles,
    },
  };
}
