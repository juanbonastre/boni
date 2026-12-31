/** A day the calendar does not have is refused wherever the server takes one, never moved to the next that exists (task 294). */

import type { FieldDef } from "@boni/entities";
import { label } from "@boni/entities";
import { openUserStore } from "@boni/store";
import { describe, expect, it } from "vitest";
import { serverDates } from "./automations/dates.ts";
import { passedTo } from "./automations/pageStart.ts";
import { whenOf } from "./inboxCard.ts";
import { valueFor } from "./proposalEdits.ts";

const L = label("user", "public", []);
const ZONE = "Europe/Madrid";
const store = openUserStore(":memory:");
const field = (type: "date" | "datetime") =>
  ({ id: "f", key: "f", name: "F", type, label: L }) as FieldDef;
const pressed = (type: string, value: string) =>
  !("bad" in passedTo(store, [{ key: "dia", name: "Día", type }] as never, { dia: value }, [], L));

/** Whether each place takes a day. */
const TAKES: Record<string, (day: string) => boolean> = {
  "a proposal's day corrected": (d) => valueFor(field("date"), d, () => true) !== undefined,
  "a proposal's moment corrected": (d) =>
    valueFor(field("datetime"), `${d}T10:00`, () => true) !== undefined,
  "a card's day": (d) =>
    whenOf({} as never, undefined, [{ arg: "values.dia", value: d }] as never).day === d,
  "a button's day": (d) => pressed("date", d),
  "a button's moment": (d) => pressed("datetime", `${d}T10:00:00Z`),
  "a step's day": (d) => {
    try {
      return serverDates.add(d, 0, "days", ZONE) === d;
    } catch {
      return false;
    }
  },
  "a step's moment": (d) => {
    try {
      return !!serverDates.add(`${d}T10:00:00Z`, 1, "hours", ZONE);
    } catch {
      return false;
    }
  },
};

describe("a day that does not exist (task 294)", () => {
  it.each(Object.entries(TAKES))("%s: refused, and a leap day taken", (_, takes) => {
    for (const day of ["2024-02-29", "2026-12-31"]) expect(takes(day), day).toBe(true);
    for (const day of ["2026-02-29", "2026-02-30", "2026-04-31", "2026-13-01"])
      expect(takes(day), day).toBe(false);
  });
});
