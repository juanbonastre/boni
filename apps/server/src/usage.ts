/**
 * Who reads and who writes each collection (docs/flujos.md §4.7, F6), for «Mis datos» and a collection's diagram: the
 * automations whose published version reads or writes it (never a draft, nothing run), the flows not converted whose
 * steps name it, and who did in the last thirty days (the audit's running activity, `systemCollections.ts`): the user
 * from his devices, an assistant through the MCP, a model's use, Boni's own work, and an automation by its runs, also
 * one that no longer names it or was deleted. Code only; the names are Boni's words and the user's own. It names every
 * automation and collection there is, so only his own devices are told (http.ts), never an assistant (D-92, D-100).
 */
import {
  AGENT_TYPE,
  type Automation,
  abilities,
  BONI_ACTION_TYPE,
  BONI_PARAMS,
  BONI_TRIGGERS,
  parseAutomation,
  type Step,
} from "@boni/automations";
import type { UserStore } from "@boni/store";
import { declared } from "./accessList.ts";
import { collectionNamed } from "./automations/collections.ts";
import { installed } from "./extensions.ts";
import { stepsOf } from "./flows.ts";
import { actorOf, automationIn, recentActivity } from "./systemCollections.ts";

export interface Who {
  /**
   * A flow's or an automation's id (a converted flow keeps its own), or the actor's (`user`, `mcp:<device>`,
   * `model:<use>`, `boni`).
   */
  id: string;
  name: string;
  /** `flow`: an automation too, so an app from before shows it. */
  kind: "flow" | "user" | "assistant" | "model" | "boni";
  /** How many: a flow's runs; an actor's records read or changed in the period. */
  n: number;
  /** A flow: whether it is on. */
  on?: boolean;
  /** An automation that wrote in the period and was deleted since. */
  gone?: true;
}
export interface Usage {
  days: number;
  /** By the collection's id. */
  types: Record<string, { reads: Who[]; writes: Who[] }>;
}

const READS = new Set(["entities.query", "entities.search", "entities.aggregate", "entities.get"]);
const WRITES = new Set(["entities.create", "entities.update", "entities.delete"]);
const litOf = (v: unknown): string | null =>
  v && typeof v === "object" && typeof (v as { lit?: unknown }).lit === "string"
    ? (v as { lit: string }).lit
    : null;

/** The step of Boni's that keeps each mail that arrives: its collection is the mailbox's, which its document cannot name. */
const KEEPS_MAIL = "boni.mailSave";

/**
 * An automation with only what its document says for sure. An «Acción de Boni» that takes its collection or its record
 * from the rows, or that searches with no collection, may reach any: «Quién llega» lists it in all, as a limit must, but
 * here it would say of every collection that it writes it. What it did write is known by its runs.
 */
function certain(a: Automation): Automation {
  return {
    ...a,
    steps: a.steps.flatMap((s) => {
      if (s.type !== BONI_ACTION_TYPE) return [s];
      const args = s.params[BONI_PARAMS.args];
      const fixed = (Array.isArray(args) ? args : []).filter(
        (x) => typeof (x as { value?: unknown } | null)?.value === "string",
      );
      const anywhere =
        s.params[BONI_PARAMS.action] === "entities.search" &&
        !fixed.some((x) => (x as { key?: unknown }).key === "type");
      return anywhere ? [] : [{ ...s, params: { ...s.params, [BONI_PARAMS.args]: fixed } }];
    }),
  };
}

/** What an extension's function reads, by the keys of the collections: of an «Acción de Boni» that runs one. */
function readByFunction(store: UserStore, s: Step): string[] {
  const args = s.type === BONI_ACTION_TYPE ? s.params[BONI_PARAMS.args] : null;
  const named = (Array.isArray(args) ? args : []).find(
    (x) => (x as { key?: unknown } | null)?.key === "funcion",
  ) as { value?: unknown } | undefined;
  if (typeof named?.value !== "string") return [];
  const [ext, name] = named.value.split("/");
  const of = installed(store).find((i) => i.manifest.id === ext)?.manifest.functions ?? [];
  return (of.find((f) => f.name === name)?.reads ?? []).map((r) => r.collection);
}

/**
 * The collections an automation reads and those it writes, by id. `declared` says the most it does in each, and one that
 * does both must be in both lists: so it is asked step by step too, a chat's page by what starts and answers it, and a
 * step that does both by itself, by its reads.
 */
function usesOf(store: UserStore, whole: Automation, mailType: string | null) {
  const a = certain(whole);
  const reads = new Set<string>();
  const writes = new Set<string>();
  const chat = a.steps
    .filter((s) => s.type === BONI_TRIGGERS.chat || s.type === AGENT_TYPE)
    .map((s) => ({ ...s, connections: [] }));
  for (const part of [a, { ...a, steps: chat }, ...a.steps.map((s) => ({ ...a, steps: [s] }))])
    for (const [type, level] of declared(store, part, mailType))
      (level === "read" ? reads : writes).add(type);
  const byKey = new Map(Object.values(store.schema().types).map((t) => [t.key, t.id]));
  for (const x of abilities(a, { collectionNamed: collectionNamed(store) })) {
    const type = byKey.get(x.collection);
    if (type && x.action === "read") reads.add(type);
  }
  for (const key of a.steps.flatMap((s) => readByFunction(store, s))) {
    const type = byKey.get(key);
    if (type) reads.add(type);
  }
  if (mailType && a.steps.some((s) => s.type === KEEPS_MAIL)) writes.add(mailType);
  return { reads, writes };
}

export function usageOf(
  store: UserStore,
  o: {
    now: number;
    tz: string;
    days?: number;
    /** The collection the account's mailbox writes in: what «Llega un correo» reads. */
    mailType?: string | null;
  },
): Usage {
  const days = o.days ?? 30;
  const types = store.schema().types;
  const byKey = new Map(Object.values(types).map((t) => [t.key, t.id]));
  const out: Usage["types"] = {};
  const add = (type: string, side: "reads" | "writes", w: Who) => {
    if (!types[type] || types[type].system) return;
    const u = out[type] ?? { reads: [], writes: [] };
    out[type] = u;
    const was = u[side].find((x) => x.id === w.id);
    if (was) was.n += w.kind === "flow" ? 0 : w.n;
    else u[side].push({ ...w });
  };
  // The flows: what their steps name, read or written.
  const flows = store.journal.flows();
  for (const f of flows) {
    const runs = store.journal.flowRuns(f.id).runs;
    for (const s of stepsOf(f.plan)) {
      if (s.op !== "call" || typeof s.tool !== "string") continue;
      const side = READS.has(s.tool) ? "reads" : WRITES.has(s.tool) ? "writes" : null;
      const key = litOf((s.args as Record<string, unknown> | undefined)?.type);
      const type = key ? byKey.get(key) : undefined;
      if (side && type)
        add(type, side, { id: f.id, name: f.name, kind: "flow", n: runs, on: f.enabled });
    }
  }
  // The automations: what their published version declares, as «Quién llega» lists it.
  const counts = store.journal.automationRunCounts();
  const automations = new Map<string, Who>();
  const mailType = o.mailType ?? null;
  for (const row of store.journal.automations()) {
    const who: Who = {
      id: row.id,
      name: row.name,
      kind: "flow",
      n: counts.get(row.id)?.runs ?? 0,
      on: row.enabled,
    };
    automations.set(row.id, who);
    // One turned back into its flow does nothing: the flow, listed above, runs.
    if (row.published === null || flows.some((f) => f.id === row.id)) continue;
    const version = store.journal.automationVersion(row.id, row.published);
    let doc: Automation;
    try {
      doc = parseAutomation(JSON.parse(version?.doc ?? ""));
    } catch {
      continue;
    }
    // A name changed in the draft waits for «Publicar», as on the map.
    who.name = doc.name;
    const does = usesOf(store, doc, mailType);
    for (const type of does.reads) add(type, "reads", who);
    for (const type of does.writes) add(type, "writes", who);
  }
  for (const row of store.journal.deletedAutomations())
    automations.set(row.id, {
      id: row.id,
      name: store.journal.automationName(row.id) ?? row.name,
      kind: "flow",
      n: counts.get(row.id)?.runs ?? 0,
      on: false,
      gone: true,
    });
  // Who did, in the period.
  for (const a of recentActivity(store, { now: o.now, tz: o.tz, days, automations: true })) {
    const automation = automationIn(a.by);
    const known = automation === null ? undefined : automations.get(automation);
    if (known) {
      if (a.writes) add(a.type, "writes", known);
      continue;
    }
    const who = actorOf(a.by);
    if (a.reads) add(a.type, "reads", { ...who, n: a.reads });
    if (a.writes) add(a.type, "writes", { ...who, n: a.writes });
  }
  // Flows first, then the most active.
  for (const u of Object.values(out))
    for (const side of [u.reads, u.writes])
      side.sort((a, b) => Number(b.kind === "flow") - Number(a.kind === "flow") || b.n - a.n);
  return { days, types: out };
}
