/**
 * A cell of an automation's permissions as its decisions name it (AU-207), alone in a module that loads none of the
 * automations: the mail's code (mailPieces.ts) reads it without learning.ts, whose import of service.ts would
 * otherwise run the actions' registry before learning.ts has its functions.
 */
import type { WriteAction } from "@boni/automations";
import { CELL_AREA } from "../learning.ts";

/** A cell as the counts know it. */
export interface CellKey {
  automation: string;
  step: string;
  collection: string;
  action: WriteAction;
  /** The step's print (`cellPrint`): another one is another count. */
  print: string;
}

export const cellArea = (c: CellKey): string =>
  CELL_AREA + JSON.stringify([c.automation, c.step, c.collection, c.action, c.print]);

export function cellOfArea(area: string): CellKey | null {
  if (!area.startsWith(CELL_AREA)) return null;
  try {
    const v = JSON.parse(area.slice(CELL_AREA.length)) as unknown;
    if (!Array.isArray(v) || v.length !== 5 || !v.every((x) => typeof x === "string")) return null;
    const [automation, step, collection, action, print] = v as string[];
    if (action !== "create" && action !== "update" && action !== "remove") return null;
    return {
      automation: automation as string,
      step: step as string,
      collection: collection as string,
      action,
      print: print as string,
    };
  } catch {
    return null;
  }
}
