/**
 * What Boni's MCP says and does with automations (docs/automatizaciones.md AU-144, F16): the catalogue and the owner's
 * published automations (`automations_describe`, never a draft: D-55), a proposal that waits for his hand
 * (`automations_propose`, AU-140), a test that keeps nothing (`automations_test`) and the runs as codes and counts
 * (`automations_runs`). No text of his data and nothing a model wrote comes back as anything but a value: these answer
 * keys, ids, states and counts. `mcp.ts` registers them.
 */

import { randomUUID } from "node:crypto";
import { BAD_ANSWER, readStore, type ToolRegistry } from "@boni/agent";
import {
  ASK_PARAMS,
  type Automation,
  CATALOGUE,
  callsOf,
  type ParamSpec,
  parseAutomation,
  type Step,
  type StepTypeSpec,
  withoutDuring,
  withoutExamples,
} from "@boni/automations";
import { type Label, rolesOf } from "@boni/entities";
import { type AutomationRunRow, type Level, reaches, type UserStore } from "@boni/store";
import { declared } from "../accessList.ts";
import { proposalDoc, proposeAutomation } from "./assistant.ts";
import { boniOwn, refusalCode, stepErrorCode } from "./boni.ts";
import { libraryOf } from "./library.ts";
import { type Held, heldOf } from "./mailAgain.ts";
import { publishedOf } from "./published.ts";
import { summaryOf } from "./runs.ts";
import { isError, tryOnly } from "./service.ts";
import { linksOf } from "./starts.ts";
import { packaged, wordsOfPackage } from "./words.ts";

/**
 * The collections that do not exist for who asks («nada», or «No la ve» for the models with no rule that opens some of
 * its records, as `readStore` lists them): what names one is not said (DT-22).
 */
export function hidden(
  c: McpAutomationsCtx,
  /** The least that lets it be named. */
  need: Level = "know",
): { ids: ReadonlySet<string>; keys: ReadonlySet<string> } {
  const known = readStore(c.store.access.as(c.as)).schema().types;
  const shut = Object.values(c.store.schema().types).filter(
    (t) => !known[t.id] || (need !== "know" && !reaches(c.store.access.level(c.as, t.id), need)),
  );
  return { ids: new Set(shut.map((t) => t.id)), keys: new Set(shut.map((t) => t.key)) };
}

/** Whether a document names, as a whole word, a field that a collection it uses keeps from who asks (§6.6). */
export function namesHidden(c: McpAutomationsCtx, doc: unknown, types: Iterable<string>): boolean {
  const schema = c.store.schema().types;
  let text: string | null = null;
  for (const id of types) {
    const limits = c.store.access.limits(c.as, id);
    if (!limits?.hides) continue;
    for (const f of schema[id]?.fields ?? []) {
      if (limits.field(f.id) !== "none") continue;
      text ??= ` ${JSON.stringify(doc)} `;
      const words = [f.key, f.id, f.name].map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
      if (
        new RegExp(`(?<![\\p{L}\\p{N}_])(?:${words.join("|")})(?![\\p{L}\\p{N}_])`, "iu").test(text)
      )
        return true;
    }
  }
  return false;
}

/** At most this many runs in one answer (AU-144: «hasta 20 ejecuciones»). */
export const MAX_AUTOMATION_RUNS = 20;

export interface McpAutomationsCtx {
  store: UserStore;
  /** The collection the account's mails go to. */
  mailType: string | null;
  /** The assistant among the actors: a test reads no more than it may (DT-21). */
  as: readonly string[];
  device: string;
  now: () => number;
  run: string;
  tz: string;
  registry: ToolRegistry;
  /** Whose words the call's arguments are: a model's, from this device's MCP. */
  said: Label;
}

/** In which situations of his a call rings is told to no assistant, nor written by one (D-171). */
const told = (p: ParamSpec) => p.key !== ASK_PARAMS.callDuring;
const shown = (s: Step) => withoutDuring(withoutExamples(s));

/** A step type as an assistant writes it: its parameters and actions by key (the app words them in i18n.ts). */
const typeOf = (t: StepTypeSpec) => ({
  type: t.type,
  category: t.category,
  inputs: t.inputs,
  params: t.params.filter(told).map(paramOf),
  actions: t.actions.map((a) => ({
    key: a.key,
    effect: a.effect,
    destroys: a.destroys,
    mode: a.mode,
    outputs: a.outputs,
    params: a.params.filter(told).map(paramOf),
  })),
});

/** One parameter as a model reads it, the MCP's or the one the editor asks (asking.ts). */
export const paramOf = (p: ParamSpec): Record<string, unknown> => ({
  key: p.key,
  control: p.control,
  ...(p.required ? { required: true } : {}),
  ...(p.shape ? { shape: true } : {}),
  ...(p.control === "value" ? { of: p.of } : {}),
  ...(p.control === "choice" ? { options: p.options, ...(p.many ? { many: true } : {}) } : {}),
  ...(p.control === "list" ? { columns: p.columns.map(paramOf) } : {}),
  ...(p.when ? { when: p.when } : {}),
});

/**
 * The collections who asks may see and an automation write in (not closed to the AI, not Boni's), by key: a collection,
 * a field or a relation's target kept from it is not named, as one that is not there (D-92, DT-22).
 */
function collectionsOf(c: McpAutomationsCtx) {
  const schema = readStore(c.store.access.as(c.as)).schema();
  return Object.values(schema.types)
    .filter((t) => !t.system)
    .map((def) => {
      const roles = Object.entries(rolesOf(schema, def.id) as Record<string, string | undefined>);
      return {
        key: def.key,
        name: def.name,
        parent: def.parent ? (schema.types[def.parent]?.key ?? null) : null,
        fields: def.fields
          .filter((f) => !f.hidden && !f.archived)
          .map((f) => ({
            key: f.key,
            name: f.name,
            type: f.type,
            roles: [
              ...roles.filter(([, id]) => id === f.id).map(([r]) => r),
              ...(f.id === def.titleField ? ["title"] : []),
            ],
            relation: f.relation ? (schema.types[f.relation.target]?.key ?? null) : null,
          })),
      };
    });
}

/**
 * `automations_describe`: the catalogue of steps, the collections by key (those a model may
 * see, with their fields and roles), and the owner's automations as their published documents, never a draft (D-55). Boni's own («Leer correo»: its
 * rules quote his mail) are named, without their document; one never published has none either. Each says what starts it
 * and what of his pages it acts on (starts.ts, AU-139). One that uses a collection closed to who asks, or a field of one hidden from it, is
 * named alone. An «Agente»'s «Ejemplos» are not given: they hold values of his rows (D-118). Nor in which situations a call rings (D-171).
 */
export function describeAutomations(c: McpAutomationsCtx) {
  const links = linksOf(c.store);
  const { ids } = hidden(c);
  return {
    format:
      'An automation is {"name", "steps": [{"id", "name", "type", "params": {<key>: value}}], "arrows": [{"from": {"step", "output"}, "to": {"step", "input"}}]}: a trigger first, then steps of the catalogue joined by arrows (output "main", "yes", "no", "other" or "error"; input "main", or "a" and "b" of «Combinar»). A step\'s write may be "yes", "ask" or "no": a proposal always comes as "ask", and only the owner sets "yes" in Boni.',
    steps: CATALOGUE.map(typeOf),
    collections: collectionsOf(c),
    // «Funciones» (AU-147): what a code or an expression may call, by its inputs; its code stays in Boni.
    functions: libraryOf(c.store).map((f) => ({
      name: f.name,
      about: f.about,
      inputs: f.inputs,
      call: `$fn('${f.name}', { ${f.inputs.map((i) => `${i.name}: …`).join(", ")} })`,
    })),
    automations: c.store.journal.automations().map((r) => {
      const p = boniOwn(r.by) ? null : publishedOf(c.store, r.id);
      const uses = p ? [...declared(c.store, p.automation, c.mailType).keys()] : [];
      const shut = !!p && (uses.some((t) => ids.has(t)) || namesHidden(c, p.automation, uses));
      return {
        id: r.id,
        name: p?.automation.name ?? r.name,
        by: r.by,
        // What it says was written by whoever made the package it, or its original, came in (task 302).
        ...(wordsOfPackage(r.by) !== null ? { outside: true } : {}),
        enabled: r.enabled,
        published: p ? p.n : null,
        ...(p && !shut
          ? { automation: { ...p.automation, steps: p.automation.steps.map(shown) } }
          : {}),
        // What starts it and what of his pages it acts on (AU-139), Boni's own too: keys and ids.
        ...(shut ? {} : (links.get(r.id) ?? {})),
      };
    }),
  };
}

/**
 * `automations_propose`: a document checked as the
 * app checks it, every «Sí» lowered, tried dry with `fields` for its trigger, and left as an inert proposal for
 * the owner's hand in Boni (AU-140). Its problems, or what it waits for with the test's facts.
 */
export async function proposeForMcp(
  c: McpAutomationsCtx,
  input: {
    id?: string | null;
    automation?: unknown;
    fields?: Record<string, unknown>;
  },
) {
  const { fields, ...doc } = input;
  const now = c.now();
  const r = await proposeAutomation(c.store, c.registry, doc, {
    run: c.run,
    now,
    label: c.said,
    id: randomUUID(),
    dry: {
      now,
      zone: c.tz,
      device: c.device,
      as: c.as,
      ...(fields ? { fields: fields as never } : {}),
    },
  });
  if ("problems" in r) return { proposed: false, problems: r.problems };
  return {
    proposed: true,
    proposal: r.proposal,
    tested: r.tried,
    waitsFor:
      "The owner: he opens it as a draft in Boni, from his own device; nothing runs, nothing is published",
  };
}

/**
 * `automations_test`: one of the owner's automations tried as «Probar» tries it, its draft, or a document kept nowhere,
 * checked as a proposal is and then tried the same way; `fields` as the model gave them, nothing kept (`tryOnly`).
 * Facts: which steps ran, how many rows, what it would have written, and the codes of what failed.
 */
export async function testForMcp(
  c: McpAutomationsCtx,
  input: { id?: string; automation?: unknown; trigger?: string; fields?: Record<string, unknown> },
) {
  const none = { ran: [], steps: [], asked: 0 };
  if (input.automation !== undefined) {
    const p = proposalDoc(
      c.store,
      c.registry,
      {
        automation: input.automation,
        ...(input.id ? { id: input.id } : {}),
      },
      c.as,
    );
    if (!p.ok) return { state: "invalid", problems: p.problems, ...none };
    const r = await tryOnly(
      c.store,
      { automation: p.automation },
      {
        ...(input.trigger ? { trigger: input.trigger } : {}),
        ...(input.fields ? { fields: input.fields as never } : {}),
      },
      { device: c.device, now: c.now(), trust: "personal", zone: c.tz, as: c.as },
      c.said,
    );
    if (isError(r)) return { state: "invalid", problems: [`automation:${r.error}`], ...none };
    return r;
  }
  if (!input.id) return { state: "invalid", problems: ["automation:missing"], ...none };
  const r = await tryOnly(
    c.store,
    input.id,
    {
      ...(input.trigger ? { trigger: input.trigger } : {}),
      ...(input.fields ? { fields: input.fields as never } : {}),
    },
    { device: c.device, now: c.now(), trust: "personal", zone: c.tz, as: c.as },
    c.said,
  );
  if (isError(r)) return { state: "invalid", problems: [`automation:${r.error}`], ...none };
  return r;
}

/** A run as the MCP says it: ids, states, times and counts; never a text (its error's message, its reply, notice). */
export function runForMcp(
  r: AutomationRunRow,
  held?: ReadonlyMap<string, Held>,
  /** Collections, by key, that are not named to who asks. */
  hiddenKeys: ReadonlySet<string> = new Set(),
) {
  const s = summaryOf(r, held);
  const counts = (xs: readonly { collection: string; action: string; n: number }[] = []) =>
    xs
      .filter((x) => !hiddenKeys.has(x.collection))
      .map((x) => ({ collection: x.collection, action: x.action, n: x.n }));
  return {
    id: s.id,
    automation: s.automation,
    version: s.version,
    test: s.test,
    state: s.state,
    startedBy: s.startedBy,
    started: s.started,
    ended: s.ended,
    ms: s.ms,
    step: s.step,
    error: s.error ? stepErrorCode(s.error) : null,
    // What of a model's answer could not be used, by code: left out of what it did, or why it failed (task 345).
    ...(s.line?.left ? { left: s.line.left } : {}),
    ...(refusalCode(s.error ?? undefined) === BAD_ANSWER && s.error?.failure?.detail?.why
      ? { why: String(s.error.failure.detail.why).split(",") }
      : {}),
    // Said only of a mail's that found 20 runs waiting: `waiting`, it is read again by itself; `past`, it was.
    ...(s.held ? { held: s.held } : {}),
    undone: s.undone,
    written: counts(s.line?.writes),
    asked: counts(s.line?.asked),
  };
}

/**
 * `automations_runs`: up to 20 runs of one automation, or of all of them, the newest first, by the index (A-29: no
 * step and no row is read).
 */
export function runsForMcp(c: McpAutomationsCtx, input: { id?: string | null; limit?: number }) {
  const n = Math.min(MAX_AUTOMATION_RUNS, Math.max(1, Math.floor(input.limit ?? 10)));
  const ids = input.id ? [input.id] : c.store.journal.automations().map((r) => r.id);
  if (input.id) {
    const row = c.store.journal.automation(input.id);
    if (!row || row.deleted) return null;
  }
  const rows = ids
    .flatMap((id) => c.store.journal.automationRuns(id, { filter: "all", limit: n }))
    .sort((a, b) => b.at - a.at)
    .slice(0, n);
  const held = heldOf(c.store, rows);
  // How many rows of one it may not read were written is not said either.
  const keys = new Set(hidden(c, "read").keys);
  // Nor of one with records it does not know of: the number would tell of them. Nor how many of any other, by an
  // automation that reads one of those: it may write one for each.
  for (const t of Object.values(c.store.schema().types))
    if (c.store.access.limits(c.as, t.id)?.hidesRows) keys.add(t.key);
  const all = new Set(Object.values(c.store.schema().types).map((t) => t.key));
  const reads = new Map<string, boolean>();
  const read = (r: AutomationRunRow): boolean => {
    const key = `${r.automation} ${r.version}`;
    let is = reads.get(key);
    if (is === undefined) {
      is = readsHidden(c, r.automation, r.version);
      reads.set(key, is);
    }
    return is;
  };
  // The ids of a package's steps are its maker's too: a run may say the one it stopped at.
  const theirs = new Map(ids.map((id) => [id, packaged(c.store, id)]));
  return {
    runs: rows.map((r) => ({
      ...runForMcp(r, held, read(r) ? all : keys),
      ...(theirs.get(r.automation) ? { outside: true } : {}),
    })),
  };
}

/**
 * Whether a version of an automation (null: its draft), or one it calls, uses a collection with records hidden from who
 * asks. One that cannot be read may.
 */
export function readsHidden(
  c: McpAutomationsCtx,
  id: string,
  version: number | null,
  seen: Set<string> = new Set(),
): boolean {
  if (!c.store.access.limited(c.as) || seen.has(id)) return false;
  seen.add(id);
  const j = c.store.journal;
  const doc = (version === null ? j.automationDraft(id) : j.automationVersion(id, version))?.doc;
  let a: Automation;
  try {
    a = parseAutomation(JSON.parse(doc ?? ""));
  } catch {
    return true;
  }
  return (
    [...declared(c.store, a, c.mailType).keys()].some(
      (t) => c.store.access.limits(c.as, t)?.hidesRows,
    ) || callsOf(a).some((x) => readsHidden(c, x, j.automation(x)?.published ?? null, seen))
  );
}
