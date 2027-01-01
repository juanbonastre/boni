/**
 * «Publicar», «Versiones», the switch and «Eliminadas» on the server (docs/automatizaciones.md §5.8, phase F14d S1:
 * AU-95, AU-96, AU-98, AU-182, AU-188, AU-191, AU-194). A draft never runs for real: only a published version does,
 * and `runPublished` is the one function that runs one for real (and `resumePublished` the one that goes on with a
 * run that waited for an answer, AU-203). They take the automation's id, never a document:
 * the document it runs and the «Sí» its policy reads both come from the version the store keeps (A-37).
 *
 * What a publish does, in order (AU-95, AU-96):
 * 1. Only from a personal device (decision 13 of §10): setting a «Sí» and publishing are his hand's; a shared one
 *    looks and tests. The route refuses it before the action (http.ts), and this refuses it again.
 * 2. The draft's `rev` the screen shows: a draft changed since by another device is not published (`stale`).
 *    Nor is one that calls a saved function changed since (`function-changed`): the version takes a copy of it, and
 *    what the screen showed was with the one of before (AU-147).
 * 3. The same document as the one that runs (by its print) is nothing to publish (`unchanged`).
 * 4. `publishChecks` over the collections of today, with the names the running version kept (AU-192, `keptKey`): a
 *    problem on a step a trigger reaches stops it (`blocked`, with the problems), whatever the app sent.
 * 5. One new row of `automation_versions`, that never changes, with the document as it will run (its `version` is
 *    its number) and the names its code cites (`keptNames`); it becomes the one that runs, and the first one turns
 *    the switch on (AU-194, decision 12).
 * «Volver a esta» (AU-98) is the same publish with an old version's document instead of the draft: the draft is not
 * touched, and the old version keeps its «Sí», which «Publicar» shows before (decision 13).
 */

import { codeLabel, type Trust, turnByRun } from "@boni/agent";
import {
  type Ability,
  AGENT_TYPE,
  type Automation,
  type AutomationDiff,
  abilities,
  assistantTrigger,
  BONI_TRIGGERS,
  type Box,
  blocking,
  CannotRun,
  type Cell,
  CHANGE_LIMITS,
  CHAT_ROW,
  type ChatMessage,
  type CodeContext,
  type CodeProblem,
  callKindOf,
  callsOf,
  callTrigger,
  chatStart,
  type DoesAlone,
  diffAutomations,
  doesAlone,
  type Execution,
  type FieldLabel,
  type GivenAnswer,
  isChangeType,
  isSame,
  type KeptNames,
  keptNames,
  type Look,
  limitsOf,
  lowerYes,
  type Problem,
  parseAutomation,
  publishChecks,
  type RunDeps,
  resume,
  run as runAutomation,
  SITUATION_TYPE,
  type StartedBy,
  type Step,
  stepPrints,
  UPLOAD_TYPE,
  type Watch,
  type WebSite,
  watchOf,
  webSites,
} from "@boni/automations";
import { type Label, label } from "@boni/entities";
import type { AutomationVersionInfo, UserStore } from "@boni/store";
import { controlsOf } from "@boni/views";
import { automationLabel, handLabel } from "../ownerLabels.ts";
import { getPage } from "../pages.ts";
import { sha256 } from "../sha256.ts";
import { situationNames, situationRings } from "../situations.ts";
import { siteOfKey } from "../webKeys.ts";
import { boniContextFor, boniOf } from "./boni.ts";
import { sandboxBox } from "./box.ts";
import {
  actorOfAutomation,
  type CallStart,
  calledShape,
  callStartOf,
  changeStartOf,
  mayRead,
  runningOnes,
  turnStartOf,
} from "./calls.ts";
import { changedRow, typeOfKey } from "./changedRow.ts";
import { collectionNamed, reachStore, storeCollections } from "./collections.ts";
import { failureNames } from "./failures.ts";
import { pausedDoc } from "./learning.ts";
import { mayCall } from "./library.ts";
import { modelsOf } from "./modelsOf.ts";
import { pageStartOf, pageTargets, passedNow } from "./pages.ts";
import { publishedOf } from "./published.ts";
import { cancelWaits } from "./runs.ts";
import { scheduleColumn } from "./scheduleColumn.ts";
import {
  BAD,
  type Hand,
  isError,
  keptTests,
  NOT_FOUND,
  open,
  runDeps,
  type ServiceError,
  testedFields,
} from "./service.ts";
import { entering, rowLabelled } from "./words.ts";

/** The print of a document as a version keeps it: its JSON with `version` 0, so a draft and a version compare. */
export const docHash = (a: Automation): string => sha256(JSON.stringify({ ...a, version: 0 }));

/** Why a publish, a switch or a run for real did nothing, beside the service's own errors. */
export type Refusal =
  /** Not from a personal device (decision 13). */
  | { refused: "not-personal" }
  /** The draft changed since the screen read it: its `rev` now. */
  | { refused: "stale"; rev: number }
  /** A saved function it calls changed, or is gone, since the screen showed it (AU-147): which ones. */
  | { refused: "function-changed"; names: string[] }
  /** The same document as the one that runs. */
  | { refused: "unchanged" }
  /** A problem on a step a trigger reaches (AU-96). */
  | { refused: "blocked"; problems: Problem[] }
  /** Never published: nothing to switch on or to run. */
  | { refused: "unpublished" }
  /** Off (AU-194): no run starts for real. */
  | { refused: "off" }
  /**
   * The row it was to start with is not there: in the trash, of another collection (AU-138), deleted for good (AU-113);
   * or no longer there for it, what the owner lets it lowered since (DT-21).
   */
  | { refused: "no-row" }
  /** A page starts it by itself, and it does something that wants his word, which is not given (AU-116, D-79). */
  | { refused: "needs-word"; automation: string; does: DoesAlone[] }
  /** The assistant's (AU-142): another version was published after his yes, while the run waited its turn. */
  | { refused: "other-version" }
  /** The run did not start: the trigger, or a field of it, is not the version's (`CannotRun`). */
  | { refused: "invalid"; problems: Problem[] };

const refused = (x: unknown): x is Refusal => typeof x === "object" && x !== null && "refused" in x;

/** The key of a collection by its type id and back, from the schema of now. */
function schemaKeys(store: UserStore) {
  const types = Object.values(store.schema().types);
  return {
    typeOf: (key: string) => types.find((t) => t.key === key)?.id,
    nameOf: (key: string) => types.find((t) => t.key === key && !t.archived)?.name,
  };
}

/** What validating a document for publishing reads: today's collections and names, and the names a version kept. */
export function contextOf(
  store: UserStore,
  id: string,
  kept: KeptNames,
  /** The store as whoever writes the document knows it (`knownBy`): what is not there for it is not found. */
  known = store,
): CodeContext {
  const cols = storeCollections(known, {
    actor: "user",
    device: null,
    zone: "UTC",
    own: automationLabel(id),
  });
  const keys = schemaKeys(known);
  return {
    collection: (key) => cols.shape(key),
    collectionNamed: collectionNamed(known),
    collectionName: (key) => keys.nameOf(key),
    keptKey: (step, name) => kept[step]?.[name],
    // The AI steps are step types where a model can be called (AU-57, AU-199): a server with «Modelos».
    ...(modelsOf(store) ? { ai: true } : {}),
    // «Preguntar», «Avisar» and «Responder» are step types: the server asks and tells through its port (AU-203,
    // waits.ts `peoplePort`), with or without models.
    people: true,
    pages: (page) => pageTargets(store, page),
    controls: (page) => {
      const p = getPage(store, page);
      return p ? controlsOf(p.spec.blocks).map((c) => c.id) : undefined;
    },
    // Boni's steps validate where a run would reach Boni's code (boni.ts).
    ...boniContextFor(store, id),
    // The other automations it calls (AU-112), as they run now.
    calls: (to) => calledShape(store, id, to),
    web: true,
    webKey: (of) => siteOfKey(store, of),
    situation: (of) => situationNames(store).some((s) => s.id === of),
    rings: (of) => situationRings(store, of),
  };
}

/**
 * What stops publishing an AI step that only the server can tell (AU-166, AU-199, AU-241): a «Modelo» that would not
 * answer now — a model's id the gate no longer offers for the step's kind (AU-235), a tag «Sin modelo» or whose model
 * has an old evaluation (AU-238), in Boni's pieces too (AU-245) — as `param.value` on `model` (a version already
 * published keeps its own while its key exists, PR 490 choice 6); and a collection no model may read connected to an «Agente» (`connection.notAllowed`
 * with `why: "private"`, on `connections`). Both are errors of the step; `blocking` keeps those a trigger reaches.
 */
export function aiProblems(store: UserStore, a: Automation): Problem[] {
  const m = modelsOf(store);
  if (!m) return [];
  const out: (Problem | CodeProblem)[] = [];
  const reach = reachStore(store, "UTC");
  for (const step of [...a.steps].sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0))) {
    const kind = callKindOf(step.type);
    if (!kind) continue;
    const model = step.params.model;
    if (typeof model === "string" && model !== "") {
      const r = m.models.resolveModel(m.account, kind, model);
      if ("refused" in r || !m.models.offered(m.account, r.id, kind))
        out.push({ code: "param.value", severity: "error", step: step.id, param: "model" });
    }
    if (step.type === AGENT_TYPE)
      for (const c of step.connections ?? [])
        if (reach.privateTo(c.collection))
          out.push({
            code: "connection.notAllowed",
            severity: "error",
            step: step.id,
            param: "connections",
            detail: { collection: c.collection, why: "private" },
          });
  }
  // A code problem goes in the same list as `publishChecks`'s own (it casts them the same way).
  return out as Problem[];
}

/**
 * Of the collections a document reads, the ones that hold a value from outside today (AU-182, AU-170): one query per
 * collection over its labels (`holdsOutside`), reading no row whole.
 */
export function outsideOf(store: UserStore, a: Automation): Set<string> {
  const keys = schemaKeys(store);
  const read = abilities(a, { collectionNamed: collectionNamed(store) })
    .filter((l) => l.action === "read")
    .map((l) => l.collection);
  const out = new Set<string>();
  for (const key of new Set(read)) {
    const type = keys.typeOf(key);
    if (type && store.journal.holdsOutside(type)) out.add(key);
  }
  return out;
}

/** What «Publicar» shows (AU-96), for the draft of now or, for «Volver a esta», for an old version's document. */
export interface PublishView {
  /** The draft's `rev` this was read with: what the publish sends back (AU-95). */
  rev: number;
  /** The number of the version that runs, or null. */
  running: number | null;
  /** Never published: publishing turns it on (AU-194). */
  first: boolean;
  /** The same document as the one that runs: nothing to publish. */
  same: boolean;
  /** What changes against the version that runs; null when none runs. */
  diff: AutomationDiff | null;
  /** What stops the publish, and what is worth a look. */
  blocks: Problem[];
  looks: Look[];
  /** «Lo que podrá hacer», with «con datos de fuera» from `outside`. */
  abilities: Ability[];
  /** The keys of the collections it reads that hold a value from outside today. */
  outside: string[];
  /** What it writes that starts automations (AU-113). */
  starts: StartedByWriting[];
  /** The sites it asks, each with the triggers that start it (IN-08). */
  webs: WebSite[];
  /** The saved functions it would run with (AU-147), each by its name with its print: sent back, as `rev` is. */
  functions: Record<string, string>;
}

/** The functions a document runs with, by name, each with the print of its inputs and code. */
const functionPrints = (a: Automation): Record<string, string> =>
  Object.fromEntries((a.functions ?? []).map((f) => [f.name, sha256(JSON.stringify(f))]));

/** One automation that what another writes in a collection may start: `back`, itself, or one that writes what it hears. */
export interface StartedByWriting {
  collection: string;
  /** Null: itself. */
  name: string | null;
  back?: true;
}
const HEARD_AS = { create: "created", update: "updated", remove: "trashed" } as const;

/**
 * The automations that are on and hear what `a` writes (AU-113), itself or by the ones it calls, so publishing says it. A
 * circle, also one that comes back through a third, is said and not refused: a repeated task writes where it listens, and
 * no chain passes twice through one (changes.ts).
 */
function startedByWriting(store: UserStore, id: string, a: Automation): StartedByWriting[] {
  const collections = { collectionNamed: collectionNamed(store) };
  const running = runningOnes(store);
  const one = (x: string) =>
    x === id
      ? {
          name: a.name,
          on: true,
          steps: a.steps,
          calls: callsOf(a),
          watches: a.steps.flatMap(heardBy),
        }
      : running.get(x);
  /** What it writes and in which collection, and whether one of its steps may put a file there. */
  const ownWrites = once((x: string): Wrote[] => {
    const steps = one(x)?.steps ?? [];
    return abilities({ ...a, steps: [...steps] }, collections).flatMap((l) => {
      if (l.action === "read") return [];
      const files = filesOf(store, l.collection);
      const file = steps.some((s) => l.steps.includes(s.id) && writesFile(s, files));
      return [
        { collection: l.collection, as: HEARD_AS[l.action], file: l.action !== "remove" && file },
      ];
    });
  });
  const writesOf = (x: string) => {
    const through = new Set([x]);
    for (const y of through) for (const c of one(y)?.calls ?? []) through.add(c);
    return [...through].flatMap(ownWrites);
  };
  const startsOf = once((x: string) => {
    const wrote = writesOf(x);
    return [id, ...running.keys()].flatMap((to, i) => {
      const v = i > 0 && to === id ? undefined : one(to);
      const heard = (w: Watch) =>
        wrote.some(
          (y) =>
            y.collection === w.collection &&
            (w.type === UPLOAD_TYPE ? y.file : w.on.includes(y.as)),
        );
      return v?.on ? v.watches.filter(heard).map((w) => ({ to, name: v.name, w })) : [];
    });
  });
  /** Whether what `x` starts comes back to this one, within the links a chain may have. */
  const comesBack = (x: string, links: number): boolean =>
    links > 0 && startsOf(x).some((y) => y.to === id || comesBack(y.to, links - 1));
  const out = new Map<string, StartedByWriting>();
  for (const { to, name, w } of startsOf(id)) {
    const { collection } = w;
    const back = to === id || comesBack(to, CHANGE_LIMITS.links - 1);
    out.set(`${to} ${collection}`, {
      collection,
      name: to === id ? null : name,
      ...(back ? { back: true as const } : {}),
    });
  }
  return [...out.values()];
}
/** `f`, worked out once for each id. */
const once = <T>(f: (id: string) => T) => {
  const had = new Map<string, T>();
  return (id: string): T => {
    if (!had.has(id)) had.set(id, f(id));
    return had.get(id) as T;
  };
};
type Wrote = { collection: string; as: (typeof HEARD_AS)[keyof typeof HEARD_AS]; file: boolean };
const heardBy = (s: Step) => watchOf(s) ?? [];
/** The keys of a collection's fields of files. */
const filesOf = (store: UserStore, collection: string): ReadonlySet<string> =>
  new Set(
    typeOfKey(store, collection)?.fields.flatMap((f) =>
      f.type === "file" && !f.archived ? [f.key] : [],
    ),
  );
/** Whether a step may put a file in one of these fields: one that lists its fields, only if it names one. */
const writesFile = (s: Step, files: ReadonlySet<string>): boolean => {
  const { fields } = s.params;
  return Array.isArray(fields)
    ? fields.some((f) => files.has(String((f as { field?: unknown } | null)?.field)))
    : files.size > 0;
};

/** The document a publish or its screen is about: the draft, or with `version` that version's document. */
function subjectOf(
  store: UserStore,
  id: string,
  version: number | undefined,
): { automation: Automation; rev: number; draft: boolean } | ServiceError {
  const o = open(store, id);
  if (!o) return NOT_FOUND;
  if (version === undefined) return { automation: o.automation, rev: o.draft.rev, draft: true };
  if (!Number.isInteger(version)) return BAD;
  const v = store.journal.automationVersion(id, version);
  if (!v) return NOT_FOUND;
  return { automation: parseAutomation(JSON.parse(v.doc)), rev: o.draft.rev, draft: false };
}

/** Whether a draft is the version that runs, as last compared: by its `rev`, that version and, if it calls any, the functions. */
const compared = new WeakMap<
  UserStore,
  Map<string, { of: string; calls: boolean; changes: boolean }>
>();
/**
 * Of these automations, those whose draft is not the version that runs («Con cambios», AU-95), as the editor's header
 * compares them: a list says it of each. Two documents are read only when one of them is another since the last time.
 */
export function unpublishedChanges(
  store: UserStore,
  automations: readonly { id: string; rev: number; published: number | null }[],
): ReadonlySet<string> {
  const was = compared.get(store) ?? new Map();
  const now: typeof was = new Map();
  compared.set(store, now);
  let functions: string | null = null;
  const library = () => {
    functions ??= store.journal
      .savedFunctions()
      .map((f) => `${f.id}.${f.rev}`)
      .join();
    return functions;
  };
  const out = new Set<string>();
  for (const { id, rev, published } of automations) {
    if (published === null) continue;
    const at = `${rev}.${published}`;
    let c = was.get(id);
    if (!c || c.of !== (c.calls ? `${at}.${library()}` : at)) {
      try {
        const o = open(store, id);
        const v = store.journal.automationVersion(id, published);
        if (!o || !v) continue;
        const calls = mayCall(o.draft.doc);
        const changes =
          v.hash !== docHash(o.automation) &&
          !isSame(diffAutomations(parseAutomation(JSON.parse(v.doc)), o.automation));
        c = { of: calls ? `${at}.${library()}` : at, calls, changes };
      } catch {
        // One this server cannot read (a later one's) says nothing here: the list has the rest all the same.
        continue;
      }
    }
    now.set(id, c);
    if (c.changes) out.add(id);
  }
  return out;
}

/** What the screen «Publicar» reads (AU-96, AU-98: `version` for «Volver a esta»). A read: it keeps nothing. */
export function publishView(
  store: UserStore,
  id: string,
  version?: number,
): PublishView | ServiceError {
  const subject = subjectOf(store, id, version);
  if (isError(subject)) return subject;
  const a = subject.automation;
  const running = publishedOf(store, id);
  const kept = keptTests(store, id);
  const prints = stepPrints(a, testedFields(store, a, kept), sha256);
  const checks = publishChecks(a, contextOf(store, id, running?.names ?? {}), {
    kept: Object.fromEntries([...kept].map(([step, t]) => [step, t.print])),
    prints,
    // A pinned output is worth a look (AU-93): a real run does not use it.
    pinned: store.journal.automationPins(id).map((p) => p.step),
  });
  checks.blocks.push(...blocking(a, aiProblems(store, a)));
  const outside = outsideOf(store, a);
  return {
    rev: subject.rev,
    running: running?.n ?? null,
    first: store.journal.automation(id)?.published === null,
    same: running !== null && running.hash === docHash(a),
    diff: running ? diffAutomations(running.automation, a) : null,
    blocks: checks.blocks,
    looks: checks.looks,
    abilities: abilities(a, { collectionNamed: collectionNamed(store), outside }),
    outside: [...outside].sort(),
    starts: startedByWriting(store, id, a),
    webs: webSites(a),
    functions: functionPrints(a),
  };
}

/** What a request says the screen showed, of the shape `PublishView.functions` has. */
export const isPrints = (v: unknown): v is Record<string, string> =>
  !!v &&
  typeof v === "object" &&
  !Array.isArray(v) &&
  Object.values(v).every((x) => typeof x === "string");

export interface PublishRequest {
  /** The draft's `rev` the screen showed. Not read with `version`: the draft is not what is published. */
  rev?: number;
  /**
   * The functions the screen showed (`PublishView.functions`): the draft has those of now, and its `rev` says nothing of
   * them. Absent from an app of before, which cannot say it. Not read with `version`, which keeps its own.
   */
  functions?: Readonly<Record<string, string>>;
  /** «Volver a esta» (AU-98): the number of the version whose document is published again, as a new one. */
  version?: number;
}

/** «Publicar» and «Volver a esta»: see the top of this file. */
export function publish(
  store: UserStore,
  id: string,
  request: PublishRequest,
  hand: Hand & { trust: Trust },
): { version: number; enabled: boolean } | Refusal | ServiceError {
  if (hand.trust !== "personal") return { refused: "not-personal" };
  if (!request || typeof request !== "object") return BAD;
  const subject = subjectOf(store, id, request.version);
  if (isError(subject)) return subject;
  if (subject.draft && request.rev !== subject.rev) {
    if (!Number.isInteger(request.rev)) return BAD;
    return { refused: "stale", rev: subject.rev };
  }
  const a = subject.automation;
  if (subject.draft && request.functions) {
    const now = functionPrints(a);
    const seen = request.functions;
    const names = [...new Set([...Object.keys(now), ...Object.keys(seen)])]
      .filter((n) => now[n] !== seen[n])
      .sort();
    if (names.length) return { refused: "function-changed", names };
  }
  return publishDoc(store, id, a, publishedOf(store, id), hand);
}

/**
 * Makes `a` the version that runs, over `running`, or says why not. «Publicar», and a page's chat changed in its block
 * (chatSettings.ts), which publishes over the version that runs without what the draft has unpublished.
 */
export function publishDoc(
  store: UserStore,
  id: string,
  a: Automation,
  running: ReturnType<typeof publishedOf>,
  hand: Hand,
): { version: number; enabled: boolean } | Extract<Refusal, { refused: "unchanged" | "blocked" }> {
  if (running && running.hash === docHash(a)) return { refused: "unchanged" };
  const blocks = [
    ...publishChecks(a, contextOf(store, id, running?.names ?? {})).blocks,
    ...blocking(a, aiProblems(store, a)),
  ];
  if (blocks.length) return { refused: "blocked", problems: blocks };
  const n = (store.journal.automationVersions(id)[0]?.n ?? 0) + 1;
  const done = store.journal.publishAutomation(
    {
      id,
      doc: JSON.stringify({ ...a, version: n }),
      hash: docHash(a),
      at: hand.now,
      device: hand.device,
      by: "user",
      names: JSON.stringify(keptNames(a, collectionNamed(store))),
    },
    n,
    // Its «Programada» hours, read by the scheduler without the document; they count from now (AU-114).
    scheduleColumn(a),
  );
  return { version: done.n, enabled: done.enabled };
}

/** «Versiones» (AU-98): each version without its document, which runs, and the switch. */
export function versionsOf(
  store: UserStore,
  id: string,
): { versions: AutomationVersionInfo[]; running: number | null; enabled: boolean } | ServiceError {
  const row = store.journal.automation(id);
  if (!row || row.deleted) return NOT_FOUND;
  return {
    versions: store.journal.automationVersions(id),
    running: row.published,
    enabled: row.enabled,
  };
}

/**
 * One version to look at (AU-98): its document as it runs, who and when, and the names its code cited with the key
 * each was (AU-192, `keptNames`): the editor reads the running one's to mark a citation of the draft by a name that
 * collection no longer has (`code.collectionRenamed`) and to offer to rewrite it, as publishing would refuse it.
 */
export function versionOf(
  store: UserStore,
  id: string,
  n: number,
): (AutomationVersionInfo & { automation: Automation; names: KeptNames }) | ServiceError {
  const row = store.journal.automation(id);
  if (!row || row.deleted) return NOT_FOUND;
  if (!Number.isInteger(n)) return BAD;
  const v = store.journal.automationVersion(id, n);
  if (!v) return NOT_FOUND;
  const { doc: text, names, ...info } = v;
  return {
    ...info,
    automation: parseAutomation(JSON.parse(text)),
    names: JSON.parse(names) as KeptNames,
  };
}

/**
 * The switch (AU-194): only a published automation has one, only from a personal device. Turning it on starts
 * nothing: what was due while it was off does not run (AU-114).
 */
export function setEnabled(
  store: UserStore,
  id: string,
  enabled: boolean,
  hand: Hand & { trust: Trust },
): { enabled: boolean } | Refusal | ServiceError {
  if (hand.trust !== "personal") return { refused: "not-personal" };
  const row = store.journal.automation(id);
  if (!row || row.deleted) return NOT_FOUND;
  if (typeof enabled !== "boolean") return BAD;
  if (row.published === null) return { refused: "unpublished" };
  store.journal.setAutomationEnabled(id, enabled, hand.now);
  // Turned off, what waited for an answer is cancelled (AU-203): turning it on again starts nothing.
  if (!enabled) cancelWaits(store, id, hand.now);
  return { enabled };
}

/**
 * How Boni's code starts a run of one of Boni's automations (F16 S2c, AU-220): its trigger's row as that code made it
 * («El gasto llega al aviso»: the month's spending and the budget, the code's own figures). Only code passes it; a
 * request never does, and it starts no automation of a person's.
 */
export interface BoniStart {
  row: { json: Record<string, Cell>; label: Label };
}

export interface RunRequest {
  /** The trigger it starts in. */
  trigger: string;
  /** What that trigger asks, by field key, as the owner typed them: labelled as his, from his device. */
  fields: Record<string, Cell>;
}

/**
 * The one function that runs an automation for real (AU-95): its published version, read from the store, on. It
 * takes no document: whatever else a request carries never reaches the engine as the automation to run. Deleted,
 * never published or off, nothing starts (AU-191, AU-194). `run`: the run's id, which every operation it saves
 * carries in the log; the execution names the version it ran (`automation.version`). `watch.onStep` is told as each
 * step starts and ends, which is how runs.ts keeps the run as it goes (AU-99); it reaches nothing the run decides.
 * `watch.boni` is how Boni's code starts its own (`BoniStart`): refused for an automation that is not Boni's.
 */
export async function runPublished(
  store: UserStore,
  id: string,
  request: RunRequest,
  hand: Hand & { trust: Trust; zone: string },
  run: string,
  box: Box = sandboxBox(),
  watch: Pick<RunDeps, "onStep" | "calls" | "mostMs" | "web"> & {
    boni?: BoniStart;
    chat?: ChatMessage;
  } = {},
  startedBy: StartedBy,
): Promise<Execution | Refusal | ServiceError> {
  const { boni: start, chat: message, ...seen } = watch;
  // Boni's code starts Boni's automations, and any automation of his at its «Llega un correo» with the mail it just
  // read (AU-220): never another trigger of one of his.
  if (start && !boniOf(store, id) && !mailTriggered(store, id, request?.trigger)) return BAD;
  const row = store.journal.automation(id);
  if (!row || row.deleted) return NOT_FOUND;
  if (row.published === null) return { refused: "unpublished" };
  if (!row.enabled) return { refused: "off" };
  if (
    !request ||
    typeof request.trigger !== "string" ||
    !request.fields ||
    typeof request.fields !== "object" ||
    Array.isArray(request.fields)
  )
    return BAD;
  const version = publishedOf(store, id);
  if (!version) return NOT_FOUND;
  // Another automation calls it (AU-112): only by the trigger that lets it, whatever has been published since.
  const call = callStartOf(store.journal.automationRun(run));
  // Its cells paused by what Boni learned ask instead (AU-210): lowered, never raised, the version as it is.
  const automation = pausedDoc(store, id, inChat(version.automation, call));
  // A message of a page's chat (AU-137): its row is `chatStart`'s over the stored version, the message and the page's
  // values each with the label the server read; by hand («Ejecutar»), what he typed in the run's form is his. A page
  // other than the one its stored trigger names starts nothing.
  const chatRun = chatTriggered(automation, request.trigger);
  // Started by a page's button (AU-111): what it passed carries the page writer's label, never the hand's that pressed.
  const button = pageStartOf(store, run);
  // Nobody pressed anything (AU-116): judged by the version that runs now, which may be newer than when it was queued.
  if (button?.event && !button.acts) {
    const does = doesAlone(automation, { collectionNamed: collectionNamed(store) });
    if (does.length) return { refused: "needs-word", automation: id, does };
  }
  if (call && callTrigger(automation)?.id !== request.trigger)
    return { refused: "invalid", problems: [] };
  // A change of a row started it (AU-113, AU-117): that row, as it is now that its turn has come.
  const change = changeStartOf(store.journal.automationRun(run));
  const heard = automation.steps.find((s) => s.id === request.trigger);
  const mine = store.access.as([actorOfAutomation(id)]);
  const changed = change && heard ? changedRow(mine, heard, change, hand.zone) : null;
  if (change && !changed) return { refused: "no-row" };
  // It may have been allowed that row when it was queued, or the first time (DT-21): it is given none it may not read.
  const about = change?.row ?? (heard?.type === BONI_TRIGGERS.mail ? start?.row.json.id : null);
  if (typeof about === "string" && !mayRead(store, [actorOfAutomation(id)], about))
    return { refused: "no-row" };
  if (isChangeType(heard?.type) && !changed) return { refused: "invalid", problems: [] };
  // The assistant started it (AU-142): the same, by the trigger that lets it. One he repeats himself (no turn) is his.
  const turn = turnStartOf(store.journal.automationRun(run));
  if (turn?.run && assistantTrigger(automation)?.id !== request.trigger)
    return { refused: "invalid", problems: [] };
  // His yes was to the version of his card, and the run may have waited behind others since.
  if (turn?.run && turn.version !== undefined && turn.version !== version.n)
    return { refused: "other-version" };
  const given = call ?? turn;
  const chat = chatRun
    ? chatStart(automation, message ?? typedChat(request.fields, handLabel(hand.device)))
    : null;
  if ((message && !chatRun) || (chatRun && chat?.trigger !== request.trigger)) return BAD;
  try {
    return await runAutomation(
      {
        automation,
        trigger: request.trigger,
        // Typed by his hand, or the hour a «Programada» was due: the code's, not his device's; Boni's, as its code
        // made it.
        // What a package's words made reads here as it does to any step of this one (words.ts).
        fields: rowLabelled(
          start
            ? start.row
            : (changed ??
                chat?.fields ?? {
                  json: request.fields,
                  label: given?.label ?? button?.label ?? startLabel(startedBy, hand),
                  ...(button?.fields ? { fields: passedNow(store, button) } : {}),
                  ...(startedBy === "failure"
                    ? { fields: failureNames(store, request.fields) }
                    : {}),
                  ...(given ? { fields: given.fields, path: given.path } : {}),
                }),
          entering(store, id),
        ),
        test: false,
        startedBy,
      },
      {
        ...runDeps(store, id, hand, box, run, { automation, names: version.names }),
        ...seen,
      },
    );
  } catch (e) {
    if (e instanceof CannotRun) return { refused: "invalid", problems: [...(e.problems ?? [])] };
    throw e;
  }
}

/** Called from a page's chat, every «Sí» is read as «Preguntar»: the chat writes nothing alone through another (A-46). */
const inChat = (a: Automation, call: CallStart | null) => (call?.chat ? lowerYes(a) : a);

/** Whether anything this run was answered was said in a call with the phone locked (D-127), in this wait or one before. */
export const wasOverheard = (
  kept: Pick<Execution, "steps">,
  answers: Record<string, (GivenAnswer | null)[]>,
): boolean =>
  Object.values(kept.steps).some((r) => r.ask?.overheard) ||
  Object.values(answers).some((all) => all.some((a) => a?.overheard));

/** Whose the trigger's row is when nothing else says: the code's at its hour, in a situation or for a failure, else his hand's. */
const startLabel = (startedBy: StartedBy, hand: Hand): Label =>
  startedBy === "schedule" ||
  startedBy === "failure" ||
  startedBy === SITUATION_TYPE ||
  isChangeType(startedBy)
    ? codeLabel(startedBy)
    : handLabel(hand.device);

/** What a block of a page is fed from: the run, with the version it ran, or the step that failed. */
export type FedRun = { run: Execution; automation: Automation } | { failed: string };

/** The most a run that feeds a block takes, whatever its automation allows itself: somebody looks at the page. */
const FEED_MS = 20_000;

/**
 * A run only to read, for a block of a page (AU-135, pageFeed.ts, which has seen that the version published now does
 * nothing else): that version, read from the store as `runPublished` reads it, run as a test, so nothing it asked for
 * could be written even if it changed meanwhile, and nothing is kept of it. `label`: what the page passes, as a button's.
 */
export async function runToFeed(
  store: UserStore,
  id: string,
  request: RunRequest,
  { label, fields }: { label: Label; fields: Record<string, FieldLabel> },
  hand: Hand & { trust: Trust; zone: string },
): Promise<FedRun> {
  const version = publishedOf(store, id);
  if (!version) return { failed: "" };
  const { automation, names } = version;
  const ms = Math.min(limitsOf(automation).ms, FEED_MS);
  const held = {
    ...automation,
    settings: { ...automation.settings, limits: { ...automation.settings.limits, ms } },
  };
  try {
    const run = await runAutomation(
      {
        automation: held,
        trigger: request.trigger,
        fields: {
          json: request.fields,
          label,
          ...(Object.keys(fields).length ? { fields } : {}),
        },
        test: true,
        feed: true,
        // Nobody pressed anything: the restrictive side.
        startedBy: "schedule",
      },
      runDeps(store, id, hand, sandboxBox(), undefined, { automation: held, names }),
    );
    if (run.state === "done") return { run, automation };
    const at = run.error?.step;
    return { failed: automation.steps.find((s) => s.id === at)?.name ?? "" };
  } catch (e) {
    if (e instanceof CannotRun) return { failed: "" };
    throw e;
  }
}

/** What a waiting run started with, as the store keeps it: its version's number, never a document (AU-95). */
export interface ResumeRequest {
  /** The version it started with (`automation_runs.version`). */
  version: number;
  trigger: string;
  fields: Record<string, Cell>;
  startedBy: StartedBy;
}

/**
 * The other way a run for real reaches the engine (AU-95, AU-203): a run that waited for an answer goes on, with the
 * version it started with, read from the store by its number, and the lowest «Sí» between that version's and the one
 * published now (`lowerYes`, AU-125: a step that is not the same in both asks, so waiting never keeps a «Sí» the owner
 * took back), and a cell paused since (AU-210, `pausedDoc`). Like `runPublished`, it takes no document. That version
 * gone, nothing goes on (`NOT_FOUND`); runs.ts checks the switch and the deletion before.
 */
export async function resumePublished(
  store: UserStore,
  id: string,
  request: ResumeRequest,
  hand: Hand & { trust: Trust; zone: string },
  run: string,
  going: { kept: Execution; answers: Record<string, (GivenAnswer | null)[]>; box: Box },
  watch: Pick<RunDeps, "onStep" | "calls"> = {},
): Promise<Execution | ServiceError> {
  const v = store.journal.automationVersion(id, request.version);
  if (!v) return NOT_FOUND;
  const started = parseAutomation(JSON.parse(v.doc));
  // Another automation called it (AU-112): what it gave, with its labels.
  const call = callStartOf(store.journal.automationRun(run));
  // And a cell paused since it started asks too (AU-210), as does one called from a page's chat, and one with an answer
  // said to a locked phone (D-127): all only lower.
  const lowest = inChat(lowerYes(started, publishedOf(store, id)?.automation), call);
  const automation = pausedDoc(
    store,
    id,
    wasOverheard(going.kept, going.answers) ? lowerYes(lowest) : lowest,
  );
  const names = JSON.parse(v.names) as KeptNames;
  const chatRun = chatTriggered(automation, request.trigger);
  // A chat's message keeps the label it was written with across the wait, read from its turn (AU-137): never raised
  // by who answers, so a shared device's stays ambient when a personal one answers. No turn naming the run (typed in
  // «Ejecutar»), or one kept without who wrote it, goes on as from outside.
  // A page's button passed what it passed: the same labels after the wait (AU-111).
  const button = pageStartOf(store, run);
  // The assistant started it (AU-142): the same.
  const given = call ?? turnStartOf(store.journal.automationRun(run));
  const own = chatRun
    ? (turnByRun(store, run)?.requestLabel ?? OUTSIDE_AGAIN)
    : (given?.label ?? button?.label ?? startLabel(request.startedBy, hand));
  return resume(
    {
      automation,
      trigger: request.trigger,
      fields: rowLabelled(
        {
          json: request.fields,
          label: own,
          // A chat's run that waited (AU-137): the store keeps its row, not the labels its values and its last messages
          // had, so they go on as from outside (a model does not see them, and nothing of theirs is saved alone).
          ...(chatRun ? { fields: RESUMED_CHAT } : button?.fields ? { fields: button.fields } : {}),
          ...(request.startedBy === "failure"
            ? { fields: failureNames(store, request.fields) }
            : {}),
          ...(given ? { fields: given.fields, path: given.path } : {}),
        },
        entering(store, id),
      ),
      test: false,
      startedBy: request.startedBy,
    },
    { ...runDeps(store, id, hand, going.box, run, { automation, names }), ...watch },
    going.kept,
    going.answers,
  );
}

/** Whether `trigger` is a «Llega un correo» of the version of `id` that runs (AU-220). */
export function mailTriggered(store: UserStore, id: string, trigger: unknown): boolean {
  if (typeof trigger !== "string") return false;
  const row = store.journal.automation(id);
  if (!row || row.deleted || row.published === null) return false;
  const v = store.journal.automationVersion(id, row.published);
  if (!v) return false;
  return parseAutomation(JSON.parse(v.doc)).steps.some(
    (s) => s.id === trigger && s.type === BONI_TRIGGERS.mail,
  );
}

/** Whether `trigger` is the automation's «Mensaje de chat» (AU-137). */
const chatTriggered = (a: Automation, trigger: string) =>
  a.steps.some((s) => s.id === trigger && s.type === BONI_TRIGGERS.chat);

/** A chat's row typed by his hand in «Ejecutar»: the message, the page and the values, all his. */
function typedChat(fields: Record<string, Cell>, own: Label): ChatMessage {
  const values = fields[CHAT_ROW.values];
  return {
    text: { value: String(fields[CHAT_ROW.message] ?? ""), label: own, derived: false },
    page: String(fields[CHAT_ROW.page] ?? ""),
    ...(values && typeof values === "object" && !Array.isArray(values)
      ? {
          values: Object.fromEntries(
            Object.entries(values).map(([k, x]) => [k, { value: x, label: own, derived: false }]),
          ),
        }
      : {}),
  };
}

const OUTSIDE_AGAIN = label("external", "personal", [{ kind: "code", id: "resumed-chat" }]);
const RESUMED_CHAT = {
  [CHAT_ROW.values]: { label: OUTSIDE_AGAIN, derived: true },
  [CHAT_ROW.chat]: { label: OUTSIDE_AGAIN, derived: true },
};

export { refused as isRefusal };
