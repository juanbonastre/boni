/** What a parameter of a step holds, and which of it is calculated when the step runs. */

/**
 * A value calculated when the step runs. Until F14c it is text with simple citations between `{{ }}`
 * (expression.ts), which the server resolves with no sandbox (AU-162); F14c lets JavaScript in (AU-22).
 */
export interface Expr {
  expr: string;
}

/**
 * What a parameter holds: a fixed value, an expression, or a structure of them (a list's rows, conditions, the
 * fields of a row). An object whose only key is `expr` is always an expression, at any depth: `isExpr`.
 */
export type ParamValue =
  | string
  | number
  | boolean
  | null
  | Expr
  | ParamValue[]
  | { [key: string]: ParamValue };

export const isExpr = (v: unknown): v is Expr =>
  typeof v === "object" &&
  v !== null &&
  !Array.isArray(v) &&
  Object.keys(v).length === 1 &&
  typeof (v as { expr?: unknown }).expr === "string";
