import { openDb } from "../db.ts";
import { normalizeSpec } from "./contract.ts";
import { V1Store } from "./store.ts";

/**
 * The charts an account was born with until D-178, invented by the first Boni: who had them keeps them, and the tests of
 * the money's charts go on using them. An account of today begins with none.
 */
export const FIRST_CHARTS = [
  {
    id: "spending-by-category",
    title: "Gasto del mes",
    kind: "hbar",
    x: { field: "group" },
    period: { kind: "this_month" },
    drilldown: true,
    color: "#60a5fa",
  },
  {
    id: "monthly-spending",
    title: "Gasto por mes",
    kind: "bar",
    x: { field: "date", granularity: "month" },
    period: { kind: "last_months", months: 12 },
    drilldown: true,
    color: "#a78bfa",
  },
  {
    id: "eating-out",
    title: "Comida fuera",
    kind: "line",
    x: { field: "date", granularity: "month" },
    period: { kind: "last_months", months: 12 },
    filters: [
      { field: "category", op: "prefix", values: ["comida/", "bebida/cafe", "bebida/alcohol"] },
      { field: "category", op: "not_prefix", values: ["comida/supermercado"] },
    ],
    color: "#fb923c",
  },
];

/** Gives them to an account, as one from before has them. */
export function withFirstCharts(store: V1Store, account = 1): V1Store {
  FIRST_CHARTS.forEach((raw, position) => {
    store.restoreChart(account, { chart: normalizeSpec(raw), position, widgets: [] });
  });
  return store;
}

/** The same to a server not started yet, by the file of its accounts: the desktop suites' real one. */
export function giveFirstCharts(file: string): void {
  const db = openDb(file);
  try {
    withFirstCharts(new V1Store(db));
  } finally {
    db.close();
  }
}
