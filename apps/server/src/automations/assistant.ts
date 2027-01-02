/**
 * What a model may do with an automation (docs/automatizaciones.md §5.12, phase F16: AU-140, AU-143, AU-144): propose
 * one, never make, change, publish or turn one on. A turn's `automations.create` and `automations.edit` (the policy
 * gives them P19 from a turn and from the MCP) and the MCP's `automations_propose` all come
 * here: the document is made (from the plan language through `planToAutomation`, or given whole), its «Modelo»s kept
 * as the person chose them (`keepOwnModels`, AU-243), every «Sí» lowered (`lowerYes`, AU-188), checked as «Publicar»
 * checks it, and kept as an inert proposal. Only the owner's hand on a personal device accepts it (`acceptAutomationProposal`,
 * from the Bandeja's route, never a tool), which reads the proposal by its id from what is stored, lowers every «Sí»
 * again and leaves a draft: never published, never on. «Guardar como automatización» (AU-143) makes a turn's plan a
 * draft the same way (`saveTurnAsAutomation`).
 */

import {
  checkPlan,
  codeLabel,
  confirmView,
  deepLabel,
  leaf,
  type Plan,
  plain,
  planToAutomation,
  readStore,
  rowCollectionIn,
  type Step,
  type ToolRegistry,
  type Val,
} from "@boni/agent";
import {
  type Ability,
  type Automation,
  abilities,
  blocking,
  type Cell,
  FORMAT,
  FormatError,
  keepOwnDuring,
  keepOwnExamples,
  keepOwnModels,
  lowerYes,
  OF_THE_WEB,
  parseAutomation,
  publishChecks,
  WEB_TYPE,
  withoutFunctions,
} from "@boni/automations";
import { join, type Label } from "@boni/entities";
import type { ProposalRow, UserStore } from "@boni/store";
import { askFromTurn } from "./asking.ts";
import { boniOwn } from "./boni.ts";
import { collectionNamed } from "./collections.ts";
import { attached, libraryOf } from "./library.ts";
import { aiProblems, contextOf, outsideOf } from "./publish.ts";
import {
  createAutomation,
  type Hand,
  isError,
  keepDraft,
  open,
  type Tried,
  tryOnly,
} from "./service.ts";

/** The two actions a model proposes with (A-35): a new automation, and a change of one of the owner's drafts. */
export const PROPOSING = ["automations.create", "automations.edit"] as const;
export const isAutomationProposal = (p: { tool: string } | null | undefined): boolean =>
  !!p && (PROPOSING as readonly string[]).includes(p.tool);

/** The id a proposal's document carries until the hand that accepts it makes the automation (its own is made then). */
const PROPOSED_ID = "a_propuesta";
const NAME_MAX = 80;
const code = codeLabel("automations");

const NO_WORDS = 'say in "words" what it has to do and when, or what changes in it, a new name too';
const blank = (): Automation => ({
  format: FORMAT,
  id: PROPOSED_ID,
  version: 0,
  // Its name is the conversation's model's to say, and no part of what the other one is given.
  name: "Nueva",
  steps: [],
  arrows: [],
  settings: {},
});

/** What is given: a document whole (the MCP, a turn's once written), or a name and a turn's plan to translate. */
export interface ProposalInput {
  /** The automation it changes (`automations.edit`); none: a new one. */
  id?: string | null;
  automation?: unknown;
  name?: unknown;
  plan?: unknown;
}

export type Proposed =
  | { ok: true; automation: Automation; id: string | null; rev: number | null }
  | { ok: false; problems: string[] };

/** The store with only the collections these actors know of: neither one closed to the models nor one at «nada». */
const knownBy = (store: UserStore, as: readonly string[]): UserStore =>
  Object.assign(Object.create(store) as UserStore, {
    schema: () => ({
      ...store.schema(),
      types: readStore(store.access.as(as)).schema().types,
    }),
  });

/**
 * A proposal's document, as it would be kept (AU-140, AU-144): made, its models kept, every «Sí» lowered and checked
 * as «Publicar» checks it. Nothing is written. A change starts from the owner's draft of now, whose `rev` it remembers.
 */
export function proposalDoc(
  store: UserStore,
  registry: ToolRegistry,
  input: ProposalInput,
  /** The assistant that writes it: a collection that is not there for it is told as one that does not exist (DT-22). */
  as: readonly string[] = [],
): Proposed {
  const known = as.length ? knownBy(store, as) : store;
  const id = typeof input.id === "string" && input.id ? input.id : null;
  const base = id ? open(store, id) : null;
  if (id && !base) return { ok: false, problems: ["automation:not-found"] };
  // Boni's own automations are changed by Boni's code (AU-221), not by a model's proposal.
  const row = id ? store.journal.automation(id) : null;
  if (row && boniOwn(row.by)) return { ok: false, problems: ["automation:boni-own"] };
  let doc: unknown;
  if (input.automation !== undefined && input.automation !== null) doc = input.automation;
  else {
    const name = typeof input.name === "string" ? input.name.trim() : "";
    if (!name || name.length > NAME_MAX) return { ok: false, problems: ["name:bad-name"] };
    const checked = checkPlan(input.plan, registry, { kind: "turn", trust: "personal" }, []);
    if (!checked.ok) return { ok: false, problems: checked.errors.slice(0, 20) };
    const c = planToAutomation({
      id: id ?? PROPOSED_ID,
      name,
      plan: checked.plan,
      trigger: undefined,
      from: "turn",
      rowCollection: rowCollectionIn(store),
    });
    if (!c.complete)
      return {
        ok: false,
        problems: c.untranslated.slice(0, 20).map((u) => `untranslated:${u.what}:${u.reason}`),
      };
    doc = c.automation;
  }
  let a: Automation;
  try {
    if (!doc || typeof doc !== "object" || Array.isArray(doc))
      throw new FormatError("", "not an object");
    // With the saved functions it calls (AU-147): the owner's, by name, never code that comes as one.
    a = attached(store, parseAutomation({ ...(doc as object), id: id ?? PROPOSED_ID }));
  } catch (e) {
    if (e instanceof FormatError) return { ok: false, problems: ["automation:bad-format"] };
    throw e;
  }
  if (!a.name.trim() || a.name.length > NAME_MAX) return { ok: false, problems: ["name:bad-name"] };
  const safe = kept(a, base?.automation);
  const problems = [
    // The address of a web is his to write and to allow (IN-07): a proposal comes without it, and says so in its card.
    // One of the situations he chose for a call may be gone: it is not the assistant's to see nor to mend (D-171).
    ...publishChecks(safe, contextOf(store, safe.id, {}, known)).blocks.filter(
      (p) => !OF_THE_WEB.has(p.code) && !(p.code === "situation.unknown" && p.detail?.gone),
    ),
    ...blocking(safe, aiProblems(store, safe)),
  ].map((p) => `${p.step ?? "automation"}:${p.code}`);
  // A model names only the collections it may see (D-18): one kept from the models, or one
  // that does not exist, is not proposed.
  const visible = new Set(Object.values(readStore(known).schema().types).map((t) => t.key));
  const all = new Set(Object.values(known.schema().types).map((t) => t.key));
  for (const x of abilities(safe, { collectionNamed: collectionNamed(known), outside: new Set() }))
    if (!visible.has(x.collection))
      problems.push(
        `${x.steps[0] ?? "automation"}:${all.has(x.collection) ? "closed-collection" : "unknown-collection"}`,
      );
  if (problems.length) return { ok: false, problems: [...new Set(problems)].slice(0, 20) };
  return { ok: true, automation: safe, id, rev: base?.draft.rev ?? null };
}

/** Where and when a proposal's dry run happens: the clock and zone of the server, as a test of the editor's. */
export interface DryHand {
  now: number;
  zone: string;
  device: string;
  /** The assistant that proposes it (`Hand.as`). */
  as?: readonly string[];
  /** What the trigger is given (the MCP's `fields`); a turn's proposal gives none. */
  fields?: Record<string, Cell>;
}

/**
 * «Probada en seco» (AU-140, AU-144): the document as it would be kept, run as «Probar» runs it, with nothing kept
 * (`tryOnly`). A test that cannot start or that fails at a step is a problem, by step and code; one that ends or
 * stops at a «Preguntar» (every write of a proposal asks) passes. Its facts, or its problems.
 */
export async function tryProposal(
  store: UserStore,
  doc: Automation,
  dry: DryHand,
  said: Label,
): Promise<{ tried: Tried } | { problems: string[] }> {
  const r = await tryOnly(
    store,
    { automation: doc },
    dry.fields ? { fields: dry.fields } : {},
    {
      device: dry.device,
      now: dry.now,
      trust: "personal",
      zone: dry.zone,
      ...(dry.as ? { as: dry.as } : {}),
    },
    said,
  );
  if (isError(r)) return { problems: [`automation:test-${r.error}`] };
  if (r.state === "invalid")
    return { problems: r.problems.length ? r.problems : ["automation:test-invalid"] };
  if (r.state === "failed") {
    // A web he has not allowed, or not tested, gives no rows to a dry run (IN-11): it goes as far as it can.
    const webs = new Set(doc.steps.filter((s) => s.type === WEB_TYPE).map((s) => s.id));
    const failed = r.steps.filter((x) => x.error);
    if (failed.length && failed.every((x) => webs.has(x.step) && UNASKED.has(x.error ?? "")))
      return { tried: r };
    const at = failed.map((x) => `${x.step}:${x.error}`);
    return {
      problems: at.length ? at.slice(0, 20) : [`${r.failedAt ?? "automation"}:test-failed`],
    };
  }
  return { tried: r };
}

/** Why a web gives nothing in a test that is not of his hand: the address is his to write, and the step to test. */
const UNASKED: ReadonlySet<string> = new Set(["web.address", "web.untested"]);

/**
 * The floor of every document no hand wrote (AU-188, AU-243): its «Modelo»s his, the «Ejemplos» it was not told of kept
 * (D-118), its calls in the situations he chose alone (D-171), and no «Sí» but those he gave.
 */
function kept(a: Automation, base: Automation | undefined): Automation {
  const had = base?.steps ?? [];
  const steps = keepOwnDuring(had, keepOwnExamples(had, a.steps));
  return lowerYes({ ...a, steps: keepOwnModels(base?.steps ?? null, steps) }, base);
}

/**
 * The arguments a proposal keeps (the turn's, through the agent's `proposalCheck`, and the MCP's): the document with
 * the label of what the model was given (`said`), and the automation and draft it is over with the code's.
 */
export function proposalArgs(p: Extract<Proposed, { ok: true }>, said: Label): Record<string, Val> {
  return {
    name: leaf(p.automation.name, said),
    automation: leaf(withoutFunctions(p.automation) as never, said),
    ...(p.id ? { id: leaf(p.id, code), rev: leaf(p.rev ?? 0, code) } : {}),
  };
}

/**
 * The turn's check of a proposing action (the agent's `proposalCheck`): the arguments kept, or why not. The document
 * is checked, then tried dry; the trigger is given nothing (a turn names no test input).
 */
export async function checkProposal(
  store: UserStore,
  registry: ToolRegistry,
  tool: string,
  args: Readonly<Record<string, Val>>,
  dry: DryHand,
): Promise<{ args: Record<string, Val> } | { errors: string[]; why?: string }> {
  if (!(PROPOSING as readonly string[]).includes(tool)) return { errors: ["not-a-proposal"] };
  const v = (k: string) => (args[k] ? plain(args[k] as Val) : undefined);
  const id = v("id");
  if (tool === "automations.edit" && (typeof id !== "string" || !id))
    return { errors: ["id:missing"] };
  const over = tool === "automations.edit" ? (id as string) : null;
  let automation: unknown = v("automation");
  // A model says it in words, and the one that writes automations writes it, as in «Pedir a Boni» (D-193).
  if (automation === undefined) {
    const name = String(v("name") ?? "")
      .trim()
      .slice(0, NAME_MAX);
    if (!over && !name) return { errors: ["name:bad-name"] };
    const words = String(v("words") ?? "").trim();
    if (!words) return { errors: ["words:missing"], why: NO_WORDS };
    const r = await askFromTurn(store, over, words, blank(), dry);
    if (!("automation" in r)) {
      if ("error" in r) return { errors: [`words:${r.error}`] };
      if (!("refused" in r)) return { errors: ["words:unfit"] };
      // One of his, or a saved function, may have someone else's words in it (a package's), and what is said could be theirs.
      return {
        errors: [`words:${r.refused}`],
        ...(r.refused === "cannot" && !over && !libraryOf(store).length ? { why: r.why } : {}),
      };
    }
    automation = name ? { ...r.automation, name } : r.automation;
  }
  const p = proposalDoc(store, registry, { id: over, automation });
  if (!p.ok) return { errors: p.problems };
  const labels = Object.values(args).map(deepLabel);
  const said = join(labels[0] as Label, ...labels.slice(1));
  const { fields: _none, ...bare } = dry;
  const tried = await tryProposal(store, p.automation, bare, said);
  if ("problems" in tried) return { errors: tried.problems };
  return { args: proposalArgs(p, said) };
}

/**
 * The MCP's `automations_propose` (AU-144): checked, tried dry with the `fields` the model gave its trigger, kept as
 * the same inert proposal, and its id with the test's facts.
 */
export async function proposeAutomation(
  store: UserStore,
  registry: ToolRegistry,
  input: ProposalInput,
  o: { run: string; now: number; label: Label; id: string; dry: DryHand },
): Promise<{ proposal: string; tried: Tried } | { problems: string[] }> {
  const p = proposalDoc(store, registry, input, o.dry.as);
  if (!p.ok) return { problems: p.problems };
  const tool = registry.get(p.id ? "automations.edit" : "automations.create");
  if (!tool) return { problems: ["automations:not-available"] };
  const tried = await tryProposal(store, p.automation, o.dry, o.label);
  if ("problems" in tried) return { problems: tried.problems };
  const args = proposalArgs(p, o.label);
  store.journal.addProposal({
    id: o.id,
    run: o.run,
    tool: tool.name,
    args: { values: args, origins: [] },
    view: confirmView(tool, { name: args.name as Val }, readStore(store)),
    sources: [],
    created: o.now,
  });
  return { proposal: o.id, tried: tried.tried };
}

/** What a proposal keeps, read back from the journal: the document, the automation and draft it is over. */
function storedOf(p: ProposalRow): { doc: unknown; id: string | null; rev: number | null } {
  const values = ((p.args as { values?: Record<string, unknown> } | null)?.values ?? {}) as Record<
    string,
    { t?: unknown; value?: unknown } | undefined
  >;
  const val = (k: string) => (values[k]?.t === "v" ? values[k]?.value : undefined);
  const id = val("id");
  const rev = val("rev");
  return {
    doc: val("automation"),
    id: p.tool === "automations.edit" && typeof id === "string" ? id : null,
    rev: typeof rev === "number" ? rev : null,
  };
}

/** One step of a proposal as its card says it in words: its type (the app names it) and the name the model gave. */
export interface ProposedStep {
  id: string;
  type: string;
  name: string;
}

/** A proposal of an automation as its card paints it (AU-140): every word a model wrote is shown as plain text. */
export interface AutomationProposalView {
  name: string;
  /** The automation it changes, with its name of now; null: a new one. */
  changes: { id: string; name: string } | null;
  steps: ProposedStep[];
  /** «Lo que podrá hacer» (AU-182): `abilities`, the function «Publicar» calls. */
  abilities: Ability[];
  outside: string[];
  /** A change over a draft that changed since: «Caducada», and accepting it is refused. */
  stale: boolean;
}

export function automationProposalView(
  store: UserStore,
  p: ProposalRow,
): AutomationProposalView | null {
  if (!isAutomationProposal(p)) return null;
  const s = storedOf(p);
  let a: Automation;
  try {
    a = parseAutomation(s.doc);
  } catch {
    return null;
  }
  const base = s.id ? open(store, s.id) : null;
  const outside = outsideOf(store, a);
  return {
    name: a.name.slice(0, NAME_MAX),
    changes: s.id ? { id: s.id, name: base?.automation.name ?? s.id } : null,
    steps: a.steps.map((x) => ({ id: x.id, type: x.type, name: x.name.slice(0, NAME_MAX) })),
    abilities: abilities(a, { collectionNamed: collectionNamed(store), outside }),
    outside: [...outside].sort(),
    stale: s.id !== null && (!base || base.draft.rev !== s.rev),
  };
}

export type AcceptAnswer =
  | { automation: string }
  | { error: "not-found" | "decided" | "personal-device-only" | "stale" | "invalid" };

/**
 * The owner's «Abrir borrador» on a proposal of an automation (AU-140): only from a personal device, read by its id from
 * what the journal keeps (never from the request), every «Sí» lowered again and its models kept, and kept as a draft:
 * a new automation, never published nor on, or one more save of his draft when that is the draft it was made over.
 */
export function acceptAutomationProposal(
  store: UserStore,
  id: string,
  who: { trust: string; device: string },
  now: number,
): AcceptAnswer {
  const p = store.journal.proposal(id);
  if (!p || !isAutomationProposal(p)) return { error: "not-found" };
  if (p.status !== "pending") return { error: "decided" };
  if (who.trust !== "personal") return { error: "personal-device-only" };
  const s = storedOf(p);
  const base = s.id ? open(store, s.id) : null;
  if (s.id && (!base || base.draft.rev !== s.rev)) return { error: "stale" };
  let a: Automation;
  try {
    a = parseAutomation({ ...(s.doc as object), id: s.id ?? PROPOSED_ID });
  } catch {
    return { error: "invalid" };
  }
  const safe = kept(a, base?.automation);
  const hand: Hand = { device: who.device, now };
  let made: string;
  if (s.id) {
    const r = keepDraft(store, s.id, safe, hand);
    if (isError(r)) return { error: "invalid" };
    made = s.id;
  } else {
    const r = createAutomation(store, safe, hand);
    if (isError(r)) return { error: "invalid" };
    made = r.id;
  }
  store.journal.setProposal(id, "accepted", now);
  return { automation: made };
}

/** A text of an answer with nothing in it that a step gives. */
const saidThen = (template: unknown) =>
  !!template && typeof template === "object" && "lit" in template;

/**
 * «Guardar como automatización» (AU-143): what a turn of his did, as a draft. The turn's plan, checked again as the
 * planner's is (A-01), through the same translator (`from: "turn"`), every «Sí» lowered: the owner's hand on a personal
 * device, on a turn of his own conversation. `name` is his: the app gives his message's words.
 */
export function saveTurnAsAutomation(
  store: UserStore,
  registry: ToolRegistry,
  run: string,
  name: unknown,
  who: { trust: string; device: string },
  now: number,
): { automation: string } | { error: string } {
  if (who.trust !== "personal") return { error: "personal-device-only" };
  const r = store.journal.run(run);
  if (!r || r.origin !== "turn" || r.flow) return { error: "not-found" };
  // `looks` is no word of a plan (`checkPlan`). A turn that looked before it answered (D-176) wrote its answer from what
  // it saw that day: the draft would say it again word for word every time, so it goes without it. When nothing but
  // reading is left there is nothing to save.
  const { looks, ...plan } = r.plan as Plan;
  if (looks) {
    plan.steps = plan.steps.filter((s) => !(s.op === "reply" && saidThen(s.data.template)));
    const reads = (s: Step) =>
      s.op === "read" || (s.op === "call" && registry.get(s.tool)?.effect === "read");
    if (plan.steps.every(reads)) return { error: "only-looked" };
  }
  const p = proposalDoc(store, registry, {
    name: typeof name === "string" ? name.trim().slice(0, NAME_MAX) : "",
    plan,
  });
  if (!p.ok) return { error: p.problems[0] ?? "invalid" };
  const made = createAutomation(store, kept(p.automation, undefined), { device: who.device, now });
  if (isError(made)) return { error: made.error };
  return { automation: made.id };
}
