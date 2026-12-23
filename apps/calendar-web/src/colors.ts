/** The calendars' colours, always of the palette, and what each is called: a code says nothing to who does not see it. */
import { PALETTE } from "@boni/calendar";
import { type Key, t } from "./i18n.ts";

export const COLORS: readonly string[] = Object.values(PALETTE);

const KEY = new Map(Object.entries(PALETTE).map(([name, hex]) => [hex as string, name]));

/** «Violeta» for `#a78bfa`; «Color» for one that is not of the palette. */
export function colorName(hex: string): string {
  const name = KEY.get(hex);
  return t((name ? `color.${name}` : "external.color") as Key);
}
