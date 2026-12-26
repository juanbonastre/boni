import { describe, expect, it } from "vitest";
import { parseActors, parseUndoneBy } from "./audit.ts";
import { sinceOf } from "./undoSince.ts";

describe("«Deshacer lo que hizo…» (docs/datos.md DT-17)", () => {
  it("each choice is a moment of the device's zone, also on the day the clock changes", () => {
    const tz = "Europe/Madrid";
    const now = Date.parse("2026-10-26T10:30:00Z");
    expect(sinceOf("hour", now, tz)).toBe(now - 3_600_000);
    expect(sinceOf("today", now, tz)).toBe(Date.parse("2026-10-25T23:00:00Z"));
    // The 25th has 25 hours there.
    expect(sinceOf("yesterday", now, tz)).toBe(Date.parse("2026-10-24T22:00:00Z"));
    expect(sinceOf("week", now, tz)).toBe(Date.parse("2026-10-18T22:00:00Z"));
    expect(sinceOf("other", now, tz)).toBeNull();
  });

  it("an answer it does not know is read as nothing done, never as a failure of the screen", () => {
    expect(parseActors({ actors: [{ who: "mcp:x", changes: 2 }, { changes: 1 }, 3] })).toEqual([
      { who: "mcp:x", changes: 2, records: 0, last: 0 },
    ]);
    expect(parseUndoneBy(null)).toMatchObject({ changes: 0, kept: [], keptAll: 0, run: null });
    expect(
      parseUndoneBy({ changes: 3, records: 2, kept: [{ target: "e", field: "f", by: "agent" }] }),
    ).toMatchObject({ changes: 3, records: 2, keptAll: 1 });
    // The name of the automation that changed it after (task 335), and none for a name that is no text.
    const by = "automation:a1";
    const { kept } = parseUndoneBy({
      kept: [
        { by, name: "Repaso" },
        { by, name: 3 },
      ],
    });
    expect(kept.map((k) => k.name)).toEqual(["Repaso", undefined]);
  });
});
