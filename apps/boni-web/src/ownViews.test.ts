/** What the conversation's card of an own view opens with (D-170): its slots, and the automations only he picks. */
import { expect, it } from "vitest";
import { draftOf } from "./ownViews.ts";

const v = (value: unknown) => ({ t: "v", value, integrity: "user", sensitivity: "" });
const spec = {
  version: 1,
  shape: "cards",
  size: "m",
  slots: [
    { id: "que", name: "Qué", kind: "text" },
    { id: "prepara", name: "Preparar", kind: "automation" },
  ],
  pieces: [
    { type: "title" },
    { type: "value", slot: "que" },
    { type: "button", label: "Preparar", run: "prepara" },
  ],
};
const type = (slots: Record<string, string>) => ({
  id: "t_x",
  name: "Charlas",
  fields: [{ id: "f_que", name: "Qué", type: "text" }],
  rowUi: { views: [{ id: "v_1", name: "Fichas", layout: "own", own: { view: "e_1", slots } }] },
});
const reply = (slots: Record<string, string>, from: string | null = "e_1") => ({
  component: "own-view",
  data: {
    view: v(JSON.stringify(spec)),
    id: v("e_1"),
    name: v("Fichas"),
    collection: v("t_x"),
    slots: v(JSON.stringify(slots)),
    ...(from ? { from: v(from), version: v(1) } : {}),
  },
});
const slotsOf = (r: unknown, t: unknown) =>
  (draftOf(r as never, [t] as never) as { slots: unknown }).slots;

it("D-170 · a new drawing keeps the automation its tab had, and never one that the model names", () => {
  expect(slotsOf(reply({ que: "f_que" }), type({ prepara: "a_una" }))).toEqual({
    que: "f_que",
    prepara: "a_una",
  });
  expect(slotsOf(reply({ que: "f_que", prepara: "a_otra" }), type({ prepara: "a_una" }))).toEqual({
    que: "f_que",
    prepara: "a_una",
  });
  expect(slotsOf(reply({ que: "f_que", prepara: "a_otra" }), type({}))).toEqual({ que: "f_que" });
});
