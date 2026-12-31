/** Which rows a figure is, as the server's code said it (D-08): what the answer and the kept conversation both say. */

/** What a `rows_of` says, when it is well formed (an automation's cited figure too, AU-137). */
export function rowsOfVal(v: unknown): RowsOf | null {
  const o = v as { page?: unknown; block?: unknown; values?: unknown } | null;
  if (!o || typeof o !== "object" || typeof o.page !== "string" || typeof o.block !== "string")
    return null;
  const values: Record<string, string | number> = {};
  if (o.values && typeof o.values === "object")
    for (const [k, x] of Object.entries(o.values))
      if (typeof x === "string" || typeof x === "number") values[k] = x;
  return { page: o.page, block: o.block, values };
}

/** Which rows a block's figure is: its page, its block and the page's values then. */
export interface RowsOf {
  page: string;
  block: string;
  values: Record<string, string | number>;
}
