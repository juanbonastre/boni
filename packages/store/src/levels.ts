/** The levels of a permission (docs/datos.md §4.5, DT-20), from nothing to everything. */

/** Each one can do what those before it can. */
export const LEVELS = ["none", "know", "read", "propose", "write", "admin"] as const;
export type Level = (typeof LEVELS)[number];
const RANK = Object.fromEntries(LEVELS.map((l, i) => [l, i])) as Record<Level, number>;
/** Whether `level` reaches `need`. */
export const reaches = (level: Level, need: Level): boolean => RANK[level] >= RANK[need];
/** The least of several levels (DT-21): with none, everything. */
export const least = (...levels: readonly Level[]): Level =>
  levels.reduce((a, b) => (RANK[b] < RANK[a] ? b : a), "admin");

/** A part is hidden, only read, or changed by asking. What is let more needs no part. */
export const PART_LEVELS = ["none", "read", "propose"] as const satisfies readonly Level[];
export type PartLevel = (typeof PART_LEVELS)[number];
