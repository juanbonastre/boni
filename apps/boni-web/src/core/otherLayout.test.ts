import { expect, it } from "vitest";
import type { Tab, View } from "../store.ts";
import { placeIn } from "./otherLayout.ts";

const HOME: View = { kind: "home" };
it("problem 68 · each place of the computer opens in the phone's layout, and is the same one on the way back", () => {
  const places: [View, Tab, View][] = [
    [{ kind: "page", id: "p1" }, "pages", { kind: "page", id: "p1" }],
    [{ kind: "collection", type: "t_x" }, "pages", { kind: "collection", type: "t_x" }],
    [{ kind: "row", type: "t_x", id: "r1" }, "pages", { kind: "row", type: "t_x", id: "r1" }],
    [{ kind: "allPages" }, "pages", HOME],
    [{ kind: "chat" }, "boni", HOME],
    [{ kind: "log" }, "boni", { kind: "log" }],
    [{ kind: "inbox" }, "inbox", HOME],
    [
      { kind: "proposal", id: "c1", back: HOME },
      "inbox",
      { kind: "proposal", id: "c1", back: HOME },
    ],
    [{ kind: "today" }, "home", HOME],
  ];
  for (const [view, tab, there] of places) {
    const phone = placeIn(true, { tab: "home", view });
    expect(phone).toEqual({ tab, view: there });
    expect(placeIn(false, phone).view).toEqual(view);
  }
});
