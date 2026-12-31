/**
 * The box a list ticks to mark a row done (D-168): the one its collection says that means done, or another the view
 * names. The phone's lists go by it too, and where the view does not say, by its collection's, as they always have.
 */
import { boxOfView, type DatabaseView } from "@boni/views";
import type { DataField, DataRow, DataType, DoneLook } from "./agent.ts";
import { fieldEditable } from "./agent.ts";

/** The box a collection marks its records done with, by its roles (`DataType.done`). */
export const doneOf = (def: DataType): DataField | undefined =>
  def.done ? def.fields.find((f) => f.id === def.done) : undefined;

/** The boxes a list of the collection may go by: those a person ticks. None in Boni's own, which are not his data. */
export const boxesOf = (def: DataType): DataField[] =>
  def.system ? [] : def.fields.filter((f) => f.type === "checkbox" && fieldEditable(def, f.id));

/** The box a view goes by; none when it says none, is no list, or the column is gone or is no box any more. */
export const viewBox = (def: DataType, view: DatabaseView): DataField | undefined => {
  const id = boxOfView(view, def.done);
  return id ? def.fields.find((f) => f.id === id && f.type === "checkbox") : undefined;
};
/** On the phone every view is a list: one that says nothing of its box goes by its collection's. */
export const phoneBox = (def: DataType, view: DatabaseView): DataField | undefined =>
  boxOfView(view, def.done) === undefined ? doneOf(def) : viewBox(def, view);

/** What a view keeps for its box: its collection's is not named, so that the list follows it if it changes. */
export const keptBox = (def: DataType, box: DataField | undefined): string | boolean =>
  box ? box.id === def.done || box.id : false;

/** A view as it becomes a list: by the box of its collection or, if it says none, by its first one; its settings change it. */
export function asList<V extends DatabaseView>(def: DataType | undefined, view: V): V {
  if (view.layout !== "list" || view.box !== undefined || !def) return view;
  const boxes = boxesOf(def);
  const box = boxes.find((f) => f.id === def.done) ?? boxes[0];
  return box ? { ...view, box: keptBox(def, box) } : view;
}

/** How a row ticked by `box` looks: as its collection says of the box that means done (D-173); by another, struck through. */
export const lookBy = (def: DataType, box: DataField | undefined): DoneLook | undefined =>
  box && box.id === def.done ? def.doneLook : undefined;

/** Whether the collection keeps events too and `box` is the one that tells its tasks from them (D-140). */
export const eventsBy = (def: DataType, box: DataField | undefined): boolean =>
  !!def.events && !!box && box.id === def.done;

/**
 * A row's box, with the rule of Boni Calendar and of «Hoy» (D-140): in a collection that keeps events too, one whose box
 * holds nothing is an event, which has none to tick and is neither to do nor done.
 */
export const rowBox = (def: DataType, row: DataRow, box: DataField): DataField | undefined =>
  eventsBy(def, box) && (row.values[box.id] ?? null) === null ? undefined : box;
