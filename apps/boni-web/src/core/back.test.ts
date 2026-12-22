import { expect, test } from "vitest";
import { type BackCloses, type BackState, backStep, stepsBack } from "./back.ts";

const HOME: BackState = {
  settingsOpen: false,
  discardAsk: false,
  panel: null,
  chatList: false,
  rowHistory: false,
  tab: "home",
  view: { kind: "home" },
};
/** Everything Back closes from here, in order. */
const all = (s: BackState): BackCloses[] => {
  const step = backStep(s);
  return step ? [step.closes, ...all({ ...s, ...step.leaves })] : [];
};

test("problem 28 · Back closes one thing at a time, down to Inicio, and the steps are counted", () => {
  expect(stepsBack(HOME)).toBe(0);
  // Inicio with the last page kept under it is still Inicio.
  expect(stepsBack({ ...HOME, view: { kind: "page", id: "e_1" } })).toBe(0);
  const note: BackState = {
    ...HOME,
    tab: "pages",
    view: { kind: "row", type: "t_libro", id: "e_1" },
  };
  expect(all(note)).toEqual(["row", "place", "tab"]);
  expect(all({ ...note, rowHistory: true, panel: { kind: "block", id: "b1" } })).toEqual([
    "panel",
    "rowHistory",
    "row",
    "place",
    "tab",
  ]);
  expect(stepsBack({ ...note, settingsOpen: true })).toBe(4);
});

test("problem 28 · a chart's detail, a conversation's screen and the map go back to where they were", () => {
  expect(all({ ...HOME, view: { kind: "chart", id: "c", drill: "x" } })).toEqual([
    "drill",
    "chart",
  ]);
  expect(all({ ...HOME, tab: "boni", view: { kind: "log" } })).toEqual(["chatScreen", "tab"]);
  expect(
    all({
      ...HOME,
      tab: "pages",
      view: {
        kind: "flows",
        map: { center: null, back: { tab: "boni", view: { kind: "log" } }, n: 1 },
      },
    }),
  ).toEqual(["map", "chatScreen", "tab"]);
});
