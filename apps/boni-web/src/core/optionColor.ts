/** The colours of a list's values: Notion's, by name. A value with none takes its place's in a cycle. */
import type { DataField } from "./agent.ts";

/** Names the server takes too (data.ts, OPTION_COLORS). */
export const OPTION_COLORS = [
  "gray",
  "brown",
  "orange",
  "yellow",
  "green",
  "blue",
  "purple",
  "pink",
  "red",
] as const;
export type OptionColor = (typeof OPTION_COLORS)[number];
const CYCLE: readonly OptionColor[] = [
  "blue",
  "green",
  "purple",
  "orange",
  "pink",
  "yellow",
  "red",
  "brown",
  "gray",
];

export const colorVar = (c: OptionColor) => `var(--opt-${c})`;

/** The colour a value is painted in, by its name. */
export function optionColorName(options: DataField["options"], id: string): OptionColor {
  const i = options?.findIndex((o) => o.id === id) ?? 0;
  const own = options?.[i]?.color;
  return OPTION_COLORS.find((c) => c === own) ?? CYCLE[Math.max(0, i) % CYCLE.length] ?? "gray";
}
export const optionColor = (f: DataField, id: string) => colorVar(optionColorName(f.options, id));
