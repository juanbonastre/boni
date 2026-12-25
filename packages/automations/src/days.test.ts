/** A day the calendar does not have is refused wherever a step takes one, never moved to the next that exists (task 294). */
import { expect, it } from "vitest";
import { inputFits } from "./agent.ts";
import { answerOf } from "./ai.ts";
import { answerFits } from "./people.ts";
import { fieldFits } from "./validate.ts";

const TAKES: Record<string, (day: string) => boolean> = {
  "what a reader fills in": (dia) =>
    "values" in
    answerOf({ reader: "fill", fields: [{ key: "dia", type: "date", line: "" }] }, { dia }, 1),
  "what a tool of an agent is given": (d) => inputFits("date", d),
  "an answer to «Preguntar»": (d) => answerFits({ text: "" } as never, "date", d),
  "a field another automation asks for": (d) => fieldFits("date", d),
};

it.each(Object.entries(TAKES))(
  "%s: a day that does not exist is refused, and a leap day taken",
  (_, takes) => {
    for (const day of ["2024-02-29", "2026-12-31"]) expect(takes(day), day).toBe(true);
    for (const day of ["2026-02-29", "2026-02-30", "2026-04-31", "2026-13-01"])
      expect(takes(day), day).toBe(false);
  },
);
