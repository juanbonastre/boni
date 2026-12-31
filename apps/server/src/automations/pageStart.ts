/**
 * A page that starts an automation: a button pressed (buttons.ts) or an event of the page (pageEvents.ts). What it passes
 * is read from the saved page and checked against what the automation asks (docs/automatizaciones.md AU-111, AU-131).
 */
import { type Cell, type FieldLabel, ROW_FIELD } from "@boni/automations";
import { isDay, join, type Label } from "@boni/entities";
import type { UserStore } from "@boni/store";
import {
  type ButtonArg,
  type ButtonArgs,
  buttonValues,
  type ControlBlock,
  controlsOf,
  heldValue,
  type PageEventKind,
} from "@boni/views";
import type { Page } from "../pages.ts";
import { isRowOf } from "./collections.ts";
import { heldNow, heldWords, passLabel } from "./controls.ts";
import { type Startable, startableOf } from "./pages.ts";
import { type RunHand, startRun } from "./runs.ts";

export type Out = { status: number; body: unknown };

/**
 * The automation a button or an event of the page names, started as its form asks, once it is open to pages. A button of
 * before names a flow by its id, which its automation keeps.
 */
export async function startAutomation(
  store: UserStore,
  page: Page,
  { flow: id, inputs }: { flow: string; inputs?: ButtonArgs },
  by: { block: string; button: string; event?: PageEventKind; acts?: true },
  hand: RunHand,
  once?: string,
): Promise<Out> {
  const controls = controlsOf(page.spec.blocks);
  const said = passLabel(store, page.id);
  const a = startableOf(store, id);
  if (!a) {
    const row = store.journal.automation(id);
    const error =
      !row || row.deleted ? "no-flow" : row.published === null ? "unpublished" : "not-for-pages";
    return { status: 409, body: { error } };
  }
  const passed = passedTo(store, a.inputs, inputs, controls, said);
  if ("bad" in passed)
    return {
      status: 409,
      body: { error: "bad-value", key: passed.bad.key, name: passed.bad.name },
    };
  const { fields, labels, records, held } = passed;
  const r = await startRun(store, id, { trigger: a.trigger, fields }, hand, {
    page: {
      page: page.id,
      title: page.title,
      ...by,
      held,
      now: heldNow(controls),
      label: said,
      ...(Object.keys(labels).length ? { fields: labels } : {}),
      ...(Object.keys(records).length ? { records } : {}),
    },
    ...(once ? { once } : {}),
  });
  if ("error" in r)
    return { status: r.error === "not-found" ? 409 : 400, body: { error: "no-flow" } };
  if ("refused" in r)
    return {
      status: 409,
      body: {
        error: r.refused,
        ...("run" in r ? { automation: id, run: r.run } : {}),
        // What of it no longer holds (its block went), for the app to say it.
        ...("problems" in r ? { automation: id, problems: r.problems } : {}),
        ...("does" in r ? { automation: id, does: r.does } : {}),
      },
    };
  return {
    status: 200,
    body: { automation: { id, name: a.name, run: r.run.id, state: r.run.state } },
  };
}

/** What a page passes to an automation, as its trigger's fields take it. */
export interface Passed {
  fields: Record<string, Cell>;
  /** The fields with another label than the page's: a record's title, a control that holds nothing. */
  labels: Record<string, FieldLabel>;
  /** The records whose titles were passed, by field: one closed to the models stays closed (AU-166). */
  records: Record<string, string>;
  /** What the controls it passes held: another control of the page does not make its result old. */
  held: Record<string, string | number>;
}

/** What `inputs` pass now of the page's controls (`said`, the page's label); `bad`: the first that cannot be its field's. */
export function passedTo(
  store: UserStore,
  asks: Startable["inputs"],
  inputs: ButtonArgs | undefined,
  controls: readonly ControlBlock[],
  said: Label,
): Passed | { bad: Startable["inputs"][number] } {
  const { values, from } = buttonValues(inputs, controls);
  const fields: Record<string, Cell> = {};
  const labels: Record<string, FieldLabel> = {};
  const records: Record<string, string> = {};
  for (const input of asks) {
    const v = values[input.key] ?? null;
    const c = controls.find((x) => x.id === from[input.key]);
    // An event may name a control that went since: said, never passed as if it held nothing.
    const gone = from[input.key] !== undefined && !c;
    const cell = gone ? undefined : v === null || v === "" ? null : asInput(store, input, v, c);
    if (cell === undefined) return { bad: input };
    if (cell) {
      fields[input.key] = cell.value;
      // A record's title is said with where it came from, whoever wrote the page.
      if (cell.label) labels[input.key] = { label: join(said, cell.label), derived: false };
      if (cell.record) records[input.key] = cell.record;
    } else {
      fields[input.key] = null;
      // A control that holds nothing is everything, as in the page's own tables.
      if (c) labels[input.key] = { label: said, derived: false, any: true };
    }
  }
  const passed = new Set(Object.values(from));
  const held: Record<string, string | number> = {};
  for (const c of controls) if (passed.has(c.id)) held[c.id] = heldValue(c) ?? "";
  return { fields, labels, records, held };
}

/**
 * What a button passes as a field of the trigger takes it, by its type; undefined when it cannot be one. An option goes
 * by its name and a record by its title, as a person would type them (`heldWords`).
 */
function asInput(
  store: UserStore,
  { type, collection }: Startable["inputs"][number],
  v: ButtonArg,
  c: ControlBlock | undefined,
): { value: Cell; label?: Label; record?: string } | undefined {
  // A row goes by its id (AU-138): a control over a relation to that collection holds one.
  if (type === ROW_FIELD)
    return typeof v === "string" && isRowOf(store, v, collection) ? { value: v } : undefined;
  if (type === "number") {
    const n = typeof v === "number" ? v : Number(String(v).replace(",", "."));
    return Number.isFinite(n) ? { value: n } : undefined;
  }
  if (type === "checkbox")
    return typeof v === "boolean"
      ? { value: v }
      : v === "true" || v === "false"
        ? { value: v === "true" }
        : undefined;
  if (type === "date") return isDay(v) ? { value: v } : undefined;
  if (type === "datetime") {
    if (typeof v !== "number" && !isDay(String(v).slice(0, 10))) return undefined;
    const ms = typeof v === "number" ? v : Date.parse(String(v));
    return Number.isFinite(ms) ? { value: ms } : undefined;
  }
  if (typeof v === "boolean") return { value: String(v) };
  const said = heldWords(store, c, v);
  return { ...said, value: String(said.value).slice(0, 2000) };
}
