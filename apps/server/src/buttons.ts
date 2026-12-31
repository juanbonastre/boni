/**
 * A page's button pressed (docs/sistema.md §4.6 points 4 and 5, D-60): the server reads the button and the values it
 * passes from the saved page (never from what the app says), and runs what it names as a turn of the owner's: an action of
 * the one list as a plan of one call. The policy decides it as that action (its confirmation, its Undo); what it passes
 * carries the label of whoever wrote the page last (the owner's when his device or Boni's code did, the model's when a
 * run did).
 *
 * A button that names an automation starts its published version, if its «Disparado por el usuario» is open to pages
 * (docs/automatizaciones.md AU-111, AU-131, phase F17): the same «Ejecutar» as his hand's (automations/runs.ts), with
 * «Campos que pide» filled from the button. It answers as soon as it started; the app follows the run. What a page starts
 * by itself, as a control changes or as it opens (AU-116), comes by the same way with its `event` (automations/pageEvents.ts).
 */

import type { IncomingMessage } from "node:http";
import { conversation, fieldName, leaf, rec, typeName, type Val } from "@boni/agent";
import type { FieldDef, Label, TypeDef } from "@boni/entities";
import type { UserStore } from "@boni/store";
import {
  BUTTON_ACTIONS,
  type ButtonArg,
  type ButtonBlock,
  buttonDoes,
  buttonValues,
  type ControlBlock,
  controlsOf,
  pressedAs,
  RECORD_ACTIONS,
  VALUE_ACTIONS,
} from "@boni/views";
import type { AgentHost } from "./agent.ts";
import { passLabel } from "./automations/controls.ts";
import { onceOf } from "./automations/once.ts";
import { startEvent } from "./automations/pageEvents.ts";
import { type Out, startAutomation } from "./automations/pageStart.ts";
import { getPage } from "./pages.ts";
import { withTouched } from "./runInfo.ts";

type Who = { account: number; device: string; trust: "personal" | "shared" | "ambient" };
const ID = /^[A-Za-z0-9_-]{1,80}$/;
const LIVE = /^[A-Za-z0-9-]{8,80}$/;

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

/** `req`: the request that waits for it; once its session is closed, a turn of the button's stops (D-148). */
export async function pressButton(
  host: AgentHost,
  who: Who,
  raw: unknown,
  req: IncomingMessage,
): Promise<Out> {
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
    return startAutomation(store, page, what, from, hand, onceOf(b.once));
  }
  // An action is a turn of the agent's: not with the models off.
  if (!host.onFor(who.account)) return { status: 503, body: { error: "agent-off" } };
  const asked =
    typeof b.conversation === "string" && ID.test(b.conversation) ? b.conversation : null;
  const c = asked ? conversation(store, asked) : null;
  const live = typeof b.live === "string" && LIVE.test(b.live) ? b.live : null;
  const base = {
    text: `«${button.label}»`,
    origin: { kind: "turn" as const, trust: who.trust, device: who.device },
    ...(c ? { conversation: c.id } : {}),
  };
  const shown = live ? host.liveStart(who.account, live) : null;
  const run = actionTurn(store, button, controls, said);
  if ("error" in run) return { status: 409, body: run };
  const r = await host.waitedFor(who.account, req, null, (started) =>
    host.agent(who.account).turn({ ...base, ...run, live: host.told(started, shown) }),
  );
  if (r.proposals.length) host.emit(who.account, "proposals", { n: r.proposals.length });
  return { status: 200, body: withTouched(store, r) };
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
