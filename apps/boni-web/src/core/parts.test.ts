import { USE_DAYS_LATE, USE_PARTS } from "@boni/views";
import { describe, expect, it } from "vitest";
import type { View } from "../store.ts";
import { oneMore, partsOn, type Shown, without } from "./parts.ts";

const none: Shown = {
  ready: true,
  view: { kind: "home" },
  tab: "home",
  panel: null,
  boniWindow: "closed",
  settingsOpen: false,
  findOpen: false,
  trash: null,
  yourViews: null,
  sharing: null,
  inboxOpen: false,
  inboxAsked: false,
};
const on = (s: Partial<Shown>, phone = false) => [...partsOn({ ...none, ...s }, phone)];
const view = (v: object) => ({ view: v as View });

describe("D-199 · which parts are on the screen", () => {
  it("what fills it, by its kind and never by which one it is", () => {
    expect(on(view({ kind: "today" }))).toEqual(["screen.today"]);
    expect(on(view({ kind: "page", id: "turquesino" }))).toEqual(["screen.page"]);
    expect(on(view({ kind: "audit" }))).toEqual(["screen.log"]);
    expect(on(view({ kind: "flows" }))).toEqual(["screen.automations"]);
    expect(on(view({ kind: "flows", automation: "aut_1" }))).toEqual(["screen.automation"]);
    expect(on(view({ kind: "flows", map: true }))).toEqual(["screen.map"]);
    expect(on(none)).toEqual([]);
  });

  it("on the phone its tabs, and Inicio over the last page", () => {
    expect(on({ tab: "home", ...view({ kind: "page", id: "p" }) }, true)).toEqual(["screen.home"]);
    expect(on({ tab: "pages", ...view({ kind: "page", id: "p" }) }, true)).toEqual(["screen.page"]);
    expect(on({ tab: "boni" }, true)).toEqual(["screen.chat"]);
    expect(on({ tab: "inbox" }, true)).toEqual(["screen.inbox"]);
  });

  it("what is open over it, and the Bandeja only when it was asked for", () => {
    const over = { settingsOpen: true, findOpen: true, trash: {} as never, inboxOpen: true };
    expect(on(over)).toEqual(["over.settings", "over.search", "over.trash"]);
    expect(on({ inboxOpen: true, inboxAsked: true })).toEqual(["screen.inbox"]);
    expect(on({ ready: false, settingsOpen: true })).toEqual([]);
  });
});

describe("D-199 · the counts on the device", () => {
  it("one more by day and part, and never more days than the server takes", () => {
    let c = oneMore(oneMore({}, "2027-01-02", "shortcut"), "2027-01-02", "shortcut");
    expect(c).toEqual({ "2027-01-02": { shortcut: 2 } });
    for (let d = 0; d < 40; d++)
      c = oneMore(c, new Date(Date.UTC(2027, 1, 1 + d)).toISOString().slice(0, 10), "shortcut");
    expect(Object.keys(c)).toHaveLength(USE_DAYS_LATE);
    expect(Object.keys(c)[0]).toBe("2027-03-12");
  });

  it("what was counted while the rest was on its way stays", () => {
    const sent = { "2027-01-01": { shortcut: 2 }, "2027-01-02": { shortcut: 1 } };
    const now = oneMore(oneMore(sent, "2027-01-02", "shortcut"), "2027-01-02", "over.search");
    expect(without(now, sent)).toEqual({ "2027-01-02": { shortcut: 1, "over.search": 1 } });
    expect(without(sent, sent)).toEqual({});
  });

  it("every part has one word of its own", () => {
    expect(new Set(USE_PARTS).size).toBe(USE_PARTS.length);
    for (const p of USE_PARTS) expect(p).toMatch(/^[a-z]+(\.[a-z_]+)?$/);
  });
});
