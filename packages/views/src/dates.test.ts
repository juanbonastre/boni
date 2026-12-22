// Where a date-time falls on a person's clock (`wallClock`), at the edges: just past midnight in winter and in
// summer, and the two nights the clock changes. Fixed instants, never the machine's zone.

import { describe, expect, it } from "vitest";
import { instantMs, wallClock } from "./dates.ts";

const MADRID = "Europe/Madrid";
const at = (v: string, zone = MADRID) => {
  const { day, time } = wallClock(v, zone);
  return `${day} ${time}`;
};

describe("a date-time on the person's clock", () => {
  it("just past midnight is already the new day, in winter and in summer, in UTC or with an offset", () => {
    expect(at("2026-12-22T23:05:00.000Z")).toBe("2026-12-23 00:05");
    expect(at("2026-12-22T23:30:00Z")).toBe("2026-12-23 00:30");
    expect(at("2026-12-23T00:30:00+01:00")).toBe("2026-12-23 00:30");
    expect(at("2026-07-14T22:05:00.000Z")).toBe("2026-07-15 00:05");
    expect(at("2026-07-14T22:30Z")).toBe("2026-07-15 00:30");
    expect(at("2026-07-15T00:30:00+02:00")).toBe("2026-07-15 00:30");
    // The minute before midnight is still the day before; the year turns with the day.
    expect(at("2026-12-31T22:59:59.999Z")).toBe("2026-12-31 23:59");
    expect(at("2026-12-31T23:00:00Z")).toBe("2027-01-01 00:00");
    // Written far away, read here; read far away.
    expect(at("2026-12-22T18:30:00-05:00")).toBe("2026-12-23 00:30");
    expect(at("2026-12-22T23:30:00Z", "America/Bogota")).toBe("2026-12-22 18:30");
  });

  it("the two nights the clock changes: 2:00 to 3:00 in March, 3:00 to 2:00 in October", () => {
    expect(at("2026-03-28T23:30:00Z")).toBe("2026-03-29 00:30");
    expect(at("2026-03-29T00:59:00Z")).toBe("2026-03-29 01:59");
    expect(at("2026-03-29T01:00:00Z")).toBe("2026-03-29 03:00");
    expect(at("2026-03-29T22:30:00Z")).toBe("2026-03-30 00:30");
    expect(at("2026-10-24T22:30:00Z")).toBe("2026-10-25 00:30");
    expect(at("2026-10-25T00:30:00Z")).toBe("2026-10-25 02:30");
    expect(at("2026-10-25T01:30:00Z")).toBe("2026-10-25 02:30");
    expect(at("2026-10-25T23:30:00Z")).toBe("2026-10-26 00:30");
  });

  it("a day, or a date-time with no zone, is read as it is written", () => {
    expect(at("2026-12-23")).toBe("2026-12-23 ");
    expect(at("2026-12-23T00:30")).toBe("2026-12-23 00:30");
    expect(instantMs("2026-12-23")).toBeNull();
    expect(instantMs("2026-12-23T00:30")).toBeNull();
    expect(instantMs("2026-13-40T00:30:00Z")).toBeNull();
    expect(instantMs("2026-12-23T00:30:00+01:00")).toBe(Date.UTC(2026, 11, 22, 23, 30));
  });
});
