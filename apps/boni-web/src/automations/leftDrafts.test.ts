/** (test) What an editor owed as its account left: kept once, by the editor that left it (A-61, task 328). */
import type { Automation } from "@boni/automations";
import { beforeEach, expect, test, vi } from "vitest";
import {
  allLeft,
  amendLeft,
  editorsLeft,
  keepLeft,
  type LeftDraft,
  leftOf,
  madeLeft,
  onLeaving,
} from "./leftDrafts.ts";

const left = (name: string, by: string): LeftDraft => ({
  once: "e_1",
  rev: 1,
  draft: { name, steps: [] } as unknown as Automation,
  places: {},
  asked: false,
  unanswered: [],
  by,
});
const nameOf = (id: string | null) => leftOf("elena", id)?.draft.name;

beforeEach(() => {
  const data = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  });
  return () => vi.unstubAllGlobals();
});

test("A-61 · an answer that comes late changes only what its own editor left", () => {
  keepLeft("elena", "a_1", "e_1", left("Una", "ed1"));
  amendLeft("elena", "a_1", "e_1", "ed1", left("Una, después", "ed1"));
  expect(nameOf("a_1")).toBe("Una, después");
  // Opened again and left again, by another editor: the first one's late answer says nothing of it.
  keepLeft("elena", "a_1", "e_1", left("La nueva", "ed2"));
  amendLeft("elena", "a_1", "e_1", "ed1", null);
  amendLeft("elena", "a_1", "e_1", "ed1", left("La vieja", "ed1"));
  expect(nameOf("a_1")).toBe("La nueva");
  // Opened again and saved: nothing comes back.
  keepLeft("elena", "a_1", "", null);
  amendLeft("elena", "a_1", "e_1", "ed2", left("La nueva", "ed2"));
  expect(allLeft("elena")).toEqual([]);
  expect(allLeft("marta")).toEqual([]);
});

test("A-61 · one made after all goes with its id", () => {
  keepLeft("elena", null, "e_1", left("Una", "ed1"));
  expect(nameOf(null)).toBe("Una");
  madeLeft("elena", "e_1", "ed1", "a_9");
  expect(allLeft("elena")).toEqual([{ id: "a_9", name: "Una" }]);
});

test("A-61 · every editor that may owe something keeps it as the account leaves, once", () => {
  const [one, two] = [vi.fn(), vi.fn()];
  onLeaving(one);
  onLeaving(two)();
  editorsLeft();
  editorsLeft();
  expect(one).toHaveBeenCalledTimes(1);
  expect(two).not.toHaveBeenCalled();
});
