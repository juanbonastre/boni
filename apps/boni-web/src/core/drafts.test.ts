/** (test) The message being written to each conversation (F9, task 85): kept apart, never lost, never another's. */
import { describe, expect, it } from "vitest";
import { readKept } from "./boniWindow.ts";
import {
  type Drafts,
  draftIn,
  draftToNew,
  madeDraft,
  withDraft,
  withoutHeard,
  withQueued,
} from "./drafts.ts";
import type { Pointed } from "./pointing.ts";

const chart: Pointed = {
  ref: { kind: "block", page: "gastos", block: "b3" },
  title: "Gráfica: Gasto del mes",
};
const typed = (drafts: Drafts, conversation: string | null, text: string) =>
  withDraft(drafts, conversation, (d) => ({ ...d, text }));

describe("drafts (F9, task 85)", () => {
  it("each conversation keeps what is being written to it, the one not made yet too", () => {
    let drafts: Drafts = {};
    drafts = typed(drafts, null, "una nueva");
    drafts = typed(drafts, "c1", "sigue esta");
    drafts = withDraft(drafts, "c1", (d) => ({ ...d, pointed: [chart] }));
    expect(draftIn(drafts, null)).toEqual({ text: "una nueva", pointed: [] });
    expect(draftIn(drafts, "c1")).toEqual({ text: "sigue esta", pointed: [chart] });
    expect(draftIn(drafts, "c2")).toEqual({ text: "", pointed: [] });
    // One with nothing has the same empty draft every time (a component reading it is not painted again).
    expect(draftIn(drafts, "c2")).toBe(draftIn(drafts, "c3"));
  });

  it("an empty draft is not kept", () => {
    let drafts = typed({}, "c1", "algo");
    drafts = typed(drafts, "c1", "");
    expect(drafts).toEqual({});
    // Its text sent, what was pointed at for the next message is still a draft.
    drafts = withDraft({}, "c1", () => ({ text: "", pointed: [chart] }));
    expect(Object.keys(drafts)).toEqual(["c1"]);
  });

  it("what is typed while the server makes the conversation is that conversation's, not the next new one's", () => {
    // Enter on a new conversation: the bar is emptied, and the conversation is being made.
    let drafts = typed({}, null, "primer mensaje");
    drafts = typed(drafts, null, "");
    // Before the server answers, the owner writes on and points at a chart.
    drafts = typed(drafts, null, "y otra cosa");
    drafts = withDraft(drafts, null, (d) => ({ ...d, pointed: [chart] }));
    drafts = madeDraft(drafts, "c9");
    expect(draftIn(drafts, "c9")).toEqual({ text: "y otra cosa", pointed: [chart] });
    expect(draftIn(drafts, null)).toEqual({ text: "", pointed: [] });
    // Nothing was being written: nothing to carry.
    expect(madeDraft({}, "c9")).toEqual({});
  });

  it("a kept conversation not read back gives its draft to the new one, never over the new one's own (I-35)", () => {
    const d = {
      k_gone: { text: "lo que escribía", pointed: [] },
      k_2: { text: "otra", pointed: [] },
    };
    expect(draftToNew(d, "k_gone", true)).toEqual({ k_2: d.k_2, new: d.k_gone });
    const mine = { ...d, new: { text: "mía", pointed: [] } };
    expect(draftToNew(mine, "k_gone", true)).toEqual({ k_2: d.k_2, new: mine.new });
    expect(draftToNew({}, "k_gone", true)).toEqual({});
  });

  it("problem 120 · messages that waited go back to their own conversation's bar, in order and before what is written there", () => {
    const drafts = withQueued(typed({}, "c1", "a medio escribir"), [
      { conversation: "c1", request: "primero", pointed: [chart] },
      { conversation: "c1", request: "segundo", pointed: [] },
      { conversation: "c2", request: "de otra", pointed: [] },
    ]);
    expect(draftIn(drafts, "c1")).toEqual({
      text: "primero\nsegundo\na medio escribir",
      pointed: [chart],
    });
    expect(draftIn(drafts, "c2").text).toBe("de otra");
  });

  it("task 346 · a message that had arrived leaves the bar with what was pointed at for it, and nothing else does", () => {
    const back = { conversation: "c1", request: "sí", pointed: [chart], sent: "s1" };
    const other = { conversation: "c1", request: "dos\nlíneas", pointed: [], sent: "s2" };
    const drafts = withQueued(typed({}, "c1", "sí, y leche"), [back, other]);
    expect(draftIn(drafts, "c1").text).toBe("sí\ndos\nlíneas\nsí, y leche");
    expect(withoutHeard(drafts, () => false)).toBe(drafts);
    const first = withoutHeard(drafts, (x) => x === "s1");
    expect(draftIn(first, "c1")).toMatchObject({
      text: "dos\nlíneas\nsí, y leche",
      pointed: [],
      unheard: [{ sent: "s2" }],
    });
    expect(withoutHeard(first, () => true)).toEqual({ c1: { text: "sí, y leche", pointed: [] } });
    // Alone, nothing of it is left; changed since, it is what he is writing now.
    expect(withoutHeard(withQueued({}, [back]), () => true)).toEqual({});
    const changed = typed(withQueued({}, [back]), "c1", "sí, claro");
    expect(withoutHeard(changed, () => true)).toEqual({
      c1: { text: "sí, claro", pointed: [chart] },
    });
  });

  it("task 346 · moved to the new conversation, it says where it was sent, but to one deleted", () => {
    const d = withQueued({}, [{ conversation: "c1", request: "hola", pointed: [], sent: "s1" }]);
    const where = (gone: boolean) => draftIn(draftToNew(d, "c1", gone), null).unheard;
    expect(where(false)).toMatchObject([{ sent: "s1", conversation: "c1" }]);
    expect(where(true)).toMatchObject([{ sent: "s1", conversation: null }]);
    // Kept on the device and read back.
    expect(readKept(JSON.parse(JSON.stringify({ drafts: d }))).drafts).toEqual(d);
  });
});
