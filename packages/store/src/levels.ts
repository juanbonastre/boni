/** The levels of a permission (docs/datos.md §4.5, DT-20), from nothing to everything. */

import {
  ACCESS_LEVELS as LEVELS,
  type AccessLevel as Level,
  PART_LEVELS,
  type PartLevel,
} from "@boni/entities/shared";

/** Each one can do what those before it can. */
export { LEVELS, type Level, PART_LEVELS, type PartLevel };

const RANK = Object.fromEntries(LEVELS.map((l, i) => [l, i])) as Record<Level, number>;
/** Whether `level` reaches `need`. */
export const reaches = (level: Level, need: Level): boolean => RANK[level] >= RANK[need];
/** The least of several levels (DT-21): with none, everything. */
export const least = (...levels: readonly Level[]): Level =>
  levels.reduce((a, b) => (RANK[b] < RANK[a] ? b : a), "admin");
