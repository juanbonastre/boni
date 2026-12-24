/**
 * A page's button pressed (docs/sistema.md §4.6 points 4 and 5, D-60): the server reads the button and the values it
 * passes from the saved page (never from what the app says), and runs what it names as a turn of the owner's: an action of
 * the one list as a plan of one call, or a flow by hand with its form filled (its trigger is «Botón», `manual`). The
 * policy decides it as that action (its confirmation, its Undo); what it passes carries the label of whoever wrote
 * the page last (the owner's when his device or Boni's code did, the model's when a run did).
 *
 * A button that names an automation starts its published version, if its «Disparado por el usuario» is open to pages
 * (docs/automatizaciones.md AU-111, AU-131, phase F17): the same «Ejecutar» as his hand's (automations/runs.ts), with
 * «Campos que pide» filled from the button. It answers as soon as it started; the app follows the run. What a page starts
 * by itself, as a control changes or as it opens (AU-116), comes by the same way with its `event` (automations/pageEvents.ts).
 */
import { conversation, fieldName, leaf, rec, runnableNames, typeName, type Val } from "@boni/agent";
import { type Cell, type FieldLabel, ROW_FIELD } from "@boni/automations";
import { type FieldDef, join, type Label, type TypeDef } from "@boni/entities";
import type { UserStore } from "@boni/store";
import {
  BUTTON_ACTIONS,
  type ButtonArg,
  type ButtonArgs,
  type ButtonBlock,
  buttonDoes,
  buttonValues,
  type ControlBlock,
  controlsOf,
  heldValue,
  type PageEventKind,
  pressedAs,
  RECORD_ACTIONS,
  VALUE_ACTIONS,
} from "@boni/views";
import type { AgentHost } from "./agent.ts";
import { isRowOf } from "./automations/collections.ts";
import { heldNow, heldWords, passLabel } from "./automations/controls.ts";
import { onceOf } from "./automations/once.ts";
import { startEvent } from "./automations/pageEvents.ts";
import { type Startable, startableOf } from "./automations/pages.ts";
import { type RunHand, startRun } from "./automations/runs.ts";
import { getPage, type Page } from "./pages.ts";
import { withTouched } from "./runInfo.ts";

type Who = { account: number; device: string; trust: "personal" | "shared" | "ambient" };
export type Out = { status: number; body: unknown };
const ID = /^[A-Za-z0-9_-]{1,80}$/;
const LIVE = /^[A-Za-z0-9-]{8,80}$/;

/** A record's title, as a flow's form takes it (the text a person would type). */
function titleOf(store: UserStore, id: string): string | null {
  const s = store.get(id);
  if (!s || s.entity.deleted !== undefined) return null;
  const def = store.schema().types[s.entity.type];
  const v = def ? s.entity.values[def.titleField] : undefined;
  return typeof v === "string" ? v : null;
}

/** What a control holds, as text for a flow's form: an option's name, a record's title, a month, a number. */
function asText(store: UserStore, v: ButtonArg, c: ControlBlock | undefined): string | null {
  if (c?.kind === "option" && typeof v === "string") {
    const f = c.collection
      ? store.schema().types[c.collection]?.fields.find((x) => x.id === c.field)
      : undefined;
    if (f?.type === "relation") return titleOf(store, v);
    const o = f?.options?.find((x) => x.id === v);
    if (o) return o.name;
  }
  return String(v);
}

/** A value of the button as a field of the record takes it; null when it cannot be one. */
function asField(f: FieldDef, v: ButtonArg): unknown {
  switch (f.type) {
    case "number":
    case "duration": {
      const n = typeof v === "number" ? v : Number(String(v).replace(",", "."));
      return Number.isFinite(n) ? n : null;
    }
    case "money": {
      const n = typeof v === "number" ? v : Number(String(v).replace(",", "."));
      // The same default the store's other writers give an amount that names no currency (calendarStore.ts).
      return Number.isFinite(n) ? { amount: n, currency: "EUR" } : null;
    }
    case "checkbox":
      return typeof v === "boolean" ? v : v === "true" ? true : v === "false" ? false : null;
    case "multiselect":
      return [String(v)];
    case "relation":
      return f.relation?.many ? [String(v)] : String(v);
    default:
      return typeof v === "boolean" ? null : String(v);
  }
}

export async function pressButton(host: AgentHost, who: Who, raw: unknown): Promise<Out> {
  const b = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const hand = { device: who.device, now: Date.now(), trust: who.trust, zone: host.tz };
  if (b.event !== undefined) {
    if (!host.hasData) return { status: 503, body: { error: "no-store" } };
    return startEvent(host.store(who.account), b, hand);
  }
  if (
    typeof b.page !== "string" ||
    !ID.test(b.page) ||
    typeof b.block !== "string" ||
    !ID.test(b.block)
  )
    return { status: 400, body: { error: "bad-request" } };
  if (!host.hasData) return { status: 503, body: { error: "no-store" } };
  const store = host.store(who.account);
  const page = getPage(store, b.page);
  const button = page?.spec.blocks.find((x) => x.id === b.block);
  if (!page || !button) return { status: 404, body: { error: "not-found" } };
  if (button.type !== "action") return { status: 409, body: { error: "not-a-button" } };
  const does = buttonDoes(button);
  if (does !== "action" && does !== "flow") return { status: 409, body: { error: "not-run-here" } };
  const controls = controlsOf(page.spec.blocks);
  // `as`: the button and the controls he was looking at. An app of before does not say it.
  if (typeof b.as === "string" && b.as !== pressedAs(button, controls))
    return { status: 409, body: { error: "page-changed" } };
  const said = passLabel(store, page.id);
  if (does === "flow" && button.flow) {
    const from = { block: button.id, button: button.label };
    const what = { flow: button.flow, inputs: button.inputs };
    const started = await startAutomation(store, page, what, from, hand, onceOf(b.once));
    if (started) return started;
  }
  // The rest is a turn of the agent's: not with the models off.
  if (!host.onFor(who.account)) return { status: 503, body: { error: "agent-off" } };
  const asked =
    typeof b.conversation === "string" && ID.test(b.conversation) ? b.conversation : null;
  const c = asked ? conversation(store, asked) : null;
  const live = typeof b.live === "string" && LIVE.test(b.live) ? b.live : null;
  const base = {
    text: `«${button.label}»`,
    origin: { kind: "turn" as const, trust: who.trust, device: who.device },
    ...(c ? { conversation: c.id } : {}),
    ...(live ? { live: host.liveStart(who.account, live) } : {}),
  };
  const run =
    does === "flow"
      ? flowTurn(store, button, controls, said)
      : actionTurn(store, button, controls, said);
  if ("error" in run) return { status: 409, body: run };
  const r = await host.agent(who.account).turn({ ...base, ...run });
  if (r.proposals.length) host.emit(who.account, "proposals", { n: r.proposals.length });
  return { status: 200, body: withTouched(store, r) };
}

/**
 * The automation a button or an event of the page names, started as its form asks; null when it names a flow of before,
 * which a button runs as it did (a converted flow keeps its id: its button starts the automation once it is open to pages,
 * and until then its flow).
 */
export async function startAutomation(
  store: UserStore,
  page: Page,
  { flow: id, inputs }: { flow: string; inputs?: ButtonArgs },
  by: { block: string; button: string; event?: PageEventKind; acts?: true },
  hand: RunHand,
  once?: string,
): Promise<Out | null> {
  const controls = controlsOf(page.spec.blocks);
  const said = passLabel(store, page.id);
  const a = startableOf(store, id);
  if (!a) {
    const row = store.journal.automation(id);
    if (!row || store.journal.flow(id)) return null;
    const error = row.deleted
      ? "no-flow"
      : row.published === null
        ? "unpublished"
        : "not-for-pages";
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

/** A civil day, and an instant with its offset or its zone. */
const DAY = /^\d{4}-\d{2}-\d{2}$/;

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
  if (type === "date") return DAY.test(String(v)) ? { value: String(v) } : undefined;
  if (type === "datetime") {
    const ms = typeof v === "number" ? v : Date.parse(String(v));
    return Number.isFinite(ms) ? { value: ms } : undefined;
  }
  if (typeof v === "boolean") return { value: String(v) };
  const said = heldWords(store, c, v);
  return { ...said, value: String(said.value).slice(0, 2000) };
}

/** A flow by hand, as «Ejecutar» runs it (agent.ts), its form filled with what the button passes. */
function flowTurn(
  store: UserStore,
  button: ButtonBlock,
  controls: readonly ControlBlock[],
  said: Label,
) {
  const f = button.flow ? store.journal.flow(button.flow) : null;
  if (!f) return { error: "no-flow" } as const;
  // Off while it cannot be converted (AU-150): the engine of before does not run it.
  if (store.journal.flowOff(f.id)) return { error: "flow-unconvertible" } as const;
  const names = runnableNames(f.trigger);
  if (!names || names.includes("today")) return { error: "not-manual" } as const;
  const { values, from } = buttonValues(button.inputs, controls);
  const bind: Record<string, Val> = {};
  for (const n of names) {
    const v = values[n] ?? null;
    const c = controls.find((x) => x.id === from[n]);
    const text = v === null ? "" : (asText(store, v, c) ?? "");
    // A record's title with its own label, as an automation takes it (`asInput`).
    const own = v === null || typeof v === "boolean" ? undefined : heldWords(store, c, v).label;
    bind[n] = leaf(text.slice(0, 2000), own ? join(said, own) : said);
  }
  return { flow: { id: f.id, version: f.version, by: f.by, plan: f.plan, bind } };
}

/** An action of the list as a plan of one call: its collection, the record a control holds, the values it sets. */
function actionTurn(
  store: UserStore,
  button: ButtonBlock,
  controls: readonly ControlBlock[],
  said: Label,
) {
  const tool = button.action;
  // Only the actions a button may run, whatever a page saved some other way says (D-60).
  if (!tool || !(BUTTON_ACTIONS as readonly string[]).includes(tool))
    return { error: "no-action" } as const;
  const def: TypeDef | undefined = button.collection
    ? store.schema().types[button.collection]
    : undefined;
  if (!def || def.system || def.archived) return { error: "no-collection" } as const;
  const args: Record<string, unknown> = {};
  const bind: Record<string, Val> = {};
  if (RECORD_ACTIONS.includes(tool)) {
    const id = buttonValues({ record: button.record ?? "" }, controls).values.record;
    if (typeof id !== "string" || !id) return { error: "empty-value", key: "record" } as const;
    const s = store.get(id);
    if (!s || s.entity.deleted !== undefined || s.entity.type !== def.id)
      return { error: "no-record" } as const;
    bind.record = leaf(id, said);
    args.id = { ref: "$record" };
  } else args.type = { lit: typeName(def) };
  if (VALUE_ACTIONS.includes(tool)) {
    const fields: Record<string, Val> = {};
    for (const [k, v] of Object.entries(buttonValues(button.set, controls).values)) {
      const f = def.fields.find((x) => x.id === k && !x.archived);
      if (!f) return { error: "no-field", key: k } as const;
      // A control that holds nothing, or a value left empty, leaves its field as it is (or empty, for a new record).
      if (v === null || v === "") continue;
      const value = asField(f, v);
      if (value === null) return { error: "bad-value", key: k } as const;
      fields[fieldName(f)] = leaf(value as never, said);
    }
    if (!Object.keys(fields).length && tool === "entities.update")
      return { error: "empty-value", key: "set" } as const;
    bind.values = rec(fields, said);
    args.values = { ref: "$values" };
  }
  return {
    button: {
      plan: { version: 1, steps: [{ id: "s1", op: "call", tool, args }] },
      bind,
      lit: said,
    },
  };
}
