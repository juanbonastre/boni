/**
 * The flows of before made automations on the server (docs/automatizaciones.md §5.15, AU-150, AU-225 to AU-228; phase
 * F16 S1). When an account's store is first opened (agent.ts `store`), each flow of the person's that is started by
 * hand or at its hours becomes an automation with the same id, in one transaction per flow (`adoptFlow`), and from
 * then on only the new engine runs it (AU-228): the old scheduler and `flows()` no longer see it, «Ejecutar» of its
 * page buttons and `flows.run` start its published version. It is repeatable: an opening after the first converts
 * only what is new.
 *
 * - **What converts.** A flow not deleted, every version of it the person's (`by: "user"`: Boni's own four and any
 *   other preset stay flows until S2 moves them with their callers), with a trigger by hand or by the clock
 *   (`runnableNames`). Each version is translated (`planToAutomation`, pure) and passed through `lowerYes`, so no «Sí»
 *   is born (decision 13); the versions that translate whole keep their number in order and their date and author,
 *   «Convertida» naming the flow version (AU-225). The rest are counted as `skipped`.
 * - **What is off.** A flow whose running version does not translate whole (a step with no step yet: an update or a
 *   delete by id, a reader that names no collection, …), or that `publishChecks` would block over the collections of
 *   today, is `kept`: its row says why, step by step, and it is off on both engines while so (`flowOff`, AU-150;
 *   decided 2026-12-03: off at once), its switch as he left it. Each opening tries again; one that converts later is
 *   born off (AU-225). His flow started by what the new engine does not start yet (a record that arrives) is `kept`
 *   too, its reason `trigger`, and off the same way. Nothing is lost or deleted. Boni's own are never off for this:
 *   their code converts them, and one kept goes on in the engine of before (AU-221).
 * - **Its hours.** The automation's hours count from its last run of before (or the flow's save if it never ran), as
 *   the old scheduler counted them: no hour runs twice, none is skipped (AU-226).
 * - **Its runs.** Every finished run of before is copied as a «De antes» row of the automation, with its id, so
 *   «Deshacer lo que hizo» still undoes it (AU-227): in chunks of `COPY_CHUNK`, the server free between them.
 * - **Back.** «Volver al formato anterior» turns the automation off and the flow runs again (decision 21); «Convertir otra
 *   vez» undoes that while the flow has no version the automation lacks.
 *
 * Nothing of the flow is deleted or changed (its versions, its draft, `runs`, `run_steps`): the old engine sleeps.
 *
 * **Boni's own (F16 S2c, AU-221, AU-226).** Boni's flows are not converted at the opening: the code that starts each
 * converts it (`convertBoniFlows`, several in one transaction or none) when it brings it up to date, as only it knows
 * when (models.ts for «Aviso del presupuesto»). Each is translated with Boni's triggers and pieces
 * (`planToAutomation`'s `boni`, `bound`), every version whoever saved it, and the automation is Boni's
 * (`BONI_AUTHOR`). From then on Boni's version follows what its code makes (`followBoniFlow`): a new version, Boni's,
 * published only while the one that runs is Boni's too, so a version the owner published stays as he left it; its «Sí»
 * lowered against the one that runs (`lowerYes`), so none is ever born. One drawn by hand (AU-254: «Leer correo»,
 * «Revisar instrucciones») follows its drawing instead (`followDrawn`): a new drawing comes «De Boni» with the panels
 * of the version that runs, and waits in «Versiones» over one whose drawing he changed.
 */

import {
  CHANGES,
  type Change,
  chatTrigger,
  type Plan,
  planToAutomation,
  rowCollectionIn,
  runnableNames,
} from "@boni/agent";
import {
  type Automation,
  type BoniAutomation,
  blocking,
  keptNames,
  lowerYes,
  type Problem,
  parseAutomation,
  publishChecks,
  stopsRun,
} from "@boni/automations";
import type {
  AdoptedVersion,
  ConversionReason,
  FlowAdoption,
  FlowRow,
  UserStore,
} from "@boni/store";
import { pageTypes } from "../pageChat.ts";
import { getPage } from "../pages.ts";
import { type AutomationModels, wireAutomationModels } from "./ai.ts";
import { BONI_AUTHOR, BONI_STORED, onNewEngine, wireBoni } from "./boni.ts";
import { collectionNamed } from "./collections.ts";
import { aiProblems, contextOf, docHash } from "./publish.ts";
import { scheduleColumn } from "./scheduler.ts";
import { publishedOf, triggerOf } from "./service.ts";

/** Runs of before copied per write: a write of 200 summary rows keeps the server free between them (A-15). */
export const COPY_CHUNK = 200;

/** What one flow came to. */
export type FlowOutcome =
  | { id: string; state: "converted"; versions: number; skipped: number; changes: Change[] }
  | { id: string; state: "kept"; reasons: ConversionReason[]; skipped: number; changes: Change[] }
  /** Not the conversion's: Boni's or a preset's, or started by something else than his hand, the clock or a chat. */
  | { id: string; state: "left"; why: LeftWhy }
  /** Converted, reverted or kept before, with nothing new: no write. */
  | { id: string; state: "already" };

/**
 * How one of Boni's own flows is translated (F16 S2c): which of Boni's automations it is, as the caller knows it from
 * where the flow is stored. The names its code binds are the flow version's own inputs (`FlowRow.inputs`).
 */
export interface BoniFlow {
  id: string;
  boni: BoniAutomation;
  /**
   * An automation Boni's code draws for itself from its configuration (AU-254: «Leer correo» from the mail's
   * settings), instead of translating the flow's plan: only the version that runs is adopted, drawn; the older ones
   * are not translated (counted `skipped`), and a version saved by him keeps the flow on the engine of before (`his`).
   * Afterwards a new drawing is followed as a new version of Boni's (`followDrawn`, AU-221), never a new plan. Null:
   * it cannot be drawn now (kept, tried again).
   */
  draw?: (store: UserStore) => Automation | null;
  /** «Lo que cambia» of a drawn one (AU-254), from its configuration of before; none without it. */
  changes?: (store: UserStore) => Change[];
}

type LeftWhy = "notTheUsers" | "trigger";

/**
 * Why a flow is not the conversion's, or null when it is. Boni's are, whoever saved a version and whatever starts them.
 * A page's chat is (AU-137, the switch): its message goes the published way once it is converted (chatTurn.ts), and
 * one that does not translate whole stays on the engine of before, saying why.
 */
function leftOut(versions: readonly FlowRow[], b?: BoniFlow): LeftWhy | null {
  if (b) return versions.length ? null : "trigger";
  if (versions.some((v) => v.by !== "user")) return "notTheUsers";
  const latest = versions[0];
  if (!latest || (runnableNames(latest.trigger) === null && !chatTrigger(latest.trigger)))
    return "trigger";
  return null;
}

/**
 * A page chat's collections as its translation takes them (AU-137): those its page shows now, by key (D-61), read
 * from the page the flow's chat trigger names. Undefined for a flow that is no chat.
 */
function chatOf(store: UserStore, f: FlowRow): { collections: string[] } | undefined {
  const t = chatTrigger(f.trigger);
  if (!t) return undefined;
  const p = getPage(store, t.page);
  const types = store.schema().types;
  return {
    collections: (p ? pageTypes(store, p.spec.blocks) : []).flatMap((id) =>
      types[id] ? [types[id].key] : [],
    ),
  };
}

/** The names a flow version's code binds: its inputs (flows.ts `inputsOf`), each a field of its trigger's row. */
const boundOf = (f: FlowRow): string[] =>
  (Array.isArray(f.inputs) ? (f.inputs as { id?: unknown }[]) : [])
    .map((i) => i.id)
    .filter((id): id is string => typeof id === "string");

/** A flow version as an automation, its «Sí» lowered, or why it has no step for some of its plan. */
function translate(
  f: FlowRow,
  b: BoniFlow | undefined,
  chat: { collections: readonly string[] } | undefined,
  rowCollection: (id: string) => string | null,
):
  | { ok: true; automation: Automation; changes: Change[] }
  | { ok: false; reasons: ConversionReason[]; changes: Change[] } {
  const c = planToAutomation({
    id: f.id,
    name: f.name,
    plan: f.plan as Plan,
    trigger: f.trigger,
    from: "flow",
    ...(b ? { boni: b.boni, bound: boundOf(f) } : {}),
    ...(chat ? { chat } : {}),
    rowCollection,
  });
  if (!c.complete)
    return {
      ok: false,
      reasons: c.untranslated.map((u) => ({ step: u.step ?? "", what: u.what, reason: u.reason })),
      changes: c.changes,
    };
  // The translator lowers every «Sí» already; asked again here, so this file alone keeps decision 13.
  return { ok: true, automation: lowerYes(c.automation), changes: c.changes };
}

/**
 * The version that runs of a flow Boni's code draws (`BoniFlow.draw`), its «Sí» lowered: only one of Boni's own
 * versions; one he saved stays his (`his`), on the engine of before, as he left it.
 */
function drawn(
  store: UserStore,
  latest: FlowRow,
  draw: (store: UserStore) => Automation | null,
  changes: Change[],
): ReturnType<typeof translate> {
  if (latest.by !== "preset")
    return { ok: false, reasons: [{ step: "", what: "version", reason: "his" }], changes };
  const a = draw(store);
  if (!a) return { ok: false, reasons: [{ step: "", what: "draw", reason: "notReady" }], changes };
  return { ok: true, automation: lowerYes(a), changes };
}

/** A problem that would stop publishing the running version, as a reason to keep the flow. */
const blockedReason = (p: Problem): ConversionReason => ({
  step: p.step ?? "",
  what: p.code,
  reason: "blocked",
});

/** What a Boni step validates with while its automation is not stored yet: the one the caller named (`BoniFlow`). */
function checksOf(store: UserStore, id: string, b?: BoniFlow) {
  const c = contextOf(store, id, {});
  return b && c.boni ? { ...c, boni: { automation: b.boni } } : c;
}

/**
 * One flow (see the top of this file), or nothing when it is not the conversion's or was reached before. A flow
 * `kept` before is tried again: the translator may know more now.
 */
export function convertFlow(store: UserStore, id: string, now: number): FlowOutcome {
  const p = prepareFlow(store, id, now);
  if (!("adoption" in p)) return p;
  // No «Sí» arrives but by his hand (AU-188, decision 13): the draft is lowered where it is written.
  const adoption = withDraft(p, lowerYes(p.running));
  return store.journal.adoptFlow(adoption) ? p.outcome : { id, state: "already" };
}

/**
 * Boni's flows that go together (AU-226), converted in one transaction or none:
 * while one of them stays (it does not translate whole, or a check would block it), every other stays too, on the
 * engine of before, and nothing is written but the kept one's row. Repeatable as `convertFlow`.
 */
export function convertBoniFlows(
  store: UserStore,
  flows: readonly BoniFlow[],
  now: number,
): FlowOutcome[] {
  const prepared = flows.map((b) => prepareFlow(store, b.id, now, b));
  const adopt = prepared.filter((p) => "adoption" in p);
  if (!adopt.length || adopt.length + prepared.filter(isAlready).length !== prepared.length)
    return prepared.map((p) => ("adoption" in p ? { id: p.outcome.id, state: "already" } : p));
  store.batch(() => {
    // As `convertFlow`: each draft lowered where it is written (AU-188).
    for (const p of adopt)
      if (!store.journal.adoptFlow(withDraft(p, lowerYes(p.running))))
        throw new Error(`${p.adoption.id} was converted meanwhile: none is`);
  });
  return prepared.map((p) => ("adoption" in p ? p.outcome : p));
}

const isAlready = (p: FlowOutcome | Prepared) => !("adoption" in p) && p.state === "already";

/** A conversion ready to write: all of it but its draft, which the writer lowers (`lowerYes`) and adds. */
interface Prepared {
  adoption: Omit<FlowAdoption, "draft">;
  name: string;
  running: Automation;
  outcome: FlowOutcome;
}

/** The adoption with its draft: `draft`, the running document as the writer lowered it. */
const withDraft = (p: Prepared, draft: Automation): FlowAdoption => ({
  ...p.adoption,
  draft: {
    name: p.name,
    trigger: triggerOf(draft),
    doc: JSON.stringify(draft),
    device: null,
    updated: p.adoption.at,
  },
});

/** What converting one flow would write, or what it came to when there is nothing to write (a `kept` row is). */
function prepareFlow(
  store: UserStore,
  id: string,
  now: number,
  b?: BoniFlow,
): FlowOutcome | Prepared {
  const j = store.journal;
  const before = j.flowConversion(id);
  if (before && before.state !== "kept") return { id, state: "already" };
  const versions = j.flowVersions(id);
  const latest = versions[0];
  const why = leftOut(versions, b);
  const keep = (reasons: ConversionReason[], skipped: number, changes: Change[]): FlowOutcome => {
    const same =
      before &&
      before.skipped === skipped &&
      JSON.stringify(before.reasons) === JSON.stringify(reasons) &&
      JSON.stringify(before.changes) === JSON.stringify(changes);
    if (!same) j.keepFlow(id, now, { reasons, skipped, changes });
    return same ? { id, state: "already" } : { id, state: "kept", reasons, skipped, changes };
  };
  // His flow started by something the new engine does not start yet (a record that arrives): kept, so off like the
  // rest he has that cannot be converted (decided 2026-12-03: what the previous version left may be removed, it is
  // unused; nothing is deleted here). Never one under the id of one of Boni's, whatever its versions say (AU-221).
  if (latest && why === "trigger" && !b && !(id in BONI_STORED))
    return keep(
      [{ step: "", what: `trigger:${triggerKind(latest.trigger)}`, reason: "trigger" }],
      0,
      [],
    );
  if (!latest || why) return { id, state: "left", why: why ?? "trigger" };
  const running = b?.draw
    ? drawn(
        store,
        latest,
        b.draw,
        CHANGES.filter((c) => b.changes?.(store).includes(c)),
      )
    : translate(latest, b, chatOf(store, latest), rowCollectionIn(store));
  if (!running.ok) return keep(running.reasons, versions.length - 1, running.changes);
  const blocks = [
    ...publishChecks(running.automation, checksOf(store, id, b)).blocks.filter(stopsRun),
    ...blocking(running.automation, aiProblems(store, running.automation)),
  ];
  if (blocks.length) return keep(blocks.map(blockedReason), versions.length - 1, running.changes);
  // Every version that translates whole, oldest first; the running one is the last.
  const named = collectionNamed(store);
  const adopted: AdoptedVersion[] = [];
  let skipped = 0;
  for (const v of [...versions].reverse()) {
    // A drawn one adopts the version that runs alone: the older ones were the plan's, never translated.
    const t =
      v === latest
        ? running
        : b?.draw
          ? null
          : translate(v, b, chatOf(store, v), rowCollectionIn(store));
    if (!t) {
      skipped++;
      continue;
    }
    if (!t.ok) {
      skipped++;
      continue;
    }
    const n = adopted.length + 1;
    adopted.push({
      flow: v.version,
      doc: JSON.stringify({ ...t.automation, version: n }),
      hash: docHash(t.automation),
      at: v.created,
      by: v.by,
      names: JSON.stringify(keptNames(t.automation, named)),
    });
  }
  const last = j.flowRuns(id).last;
  const adoption: Omit<FlowAdoption, "draft"> = {
    id,
    // Boni's are Boni's whoever saved the version that runs (`boniOf`); a person's, the person's.
    by: b ? BONI_AUTHOR : latest.by,
    created: versions[versions.length - 1]?.created ?? latest.created,
    at: now,
    versions: adopted,
    // A flow of his that was off because it could not be converted is born off, with its notice (AU-225, AU-150):
    // he turns it on; it never comes back running on its own.
    enabled: latest.enabled && !j.flowOff(id),
    schedule: scheduleColumn(running.automation),
    // AU-226: as the old scheduler counted (flowScheduler.ts `dueSlot`): after the save and after its last run.
    since: Math.max(latest.created, last ?? 0),
    skipped,
    changes: running.changes,
  };
  return {
    adoption,
    // A drawn one is named as Boni draws it («Revisar instrucciones», once «Revisar la guía»: AU-211).
    name: b?.draw ? running.automation.name : latest.name,
    running: running.automation,
    outcome: {
      id,
      state: "converted",
      versions: adopted.length,
      skipped,
      changes: running.changes,
    },
  };
}

/**
 * Boni's converted flow kept current with what its code makes today (F16 S2c): the flow's
 * latest version (flows.ts `ensureFlow` keeps saving Boni's there) translated as at the conversion. Published as a
 * new version by Boni only when the one that runs is Boni's and is not that same document, its «Sí» lowered against
 * the one that runs (`lowerYes`: nothing that was «Preguntar» becomes «Sí»); the draft follows only while it was the
 * running document. A version the owner published runs as he left it, and nothing is written. What it did: `published`,
 * `same`, `his` (the owner's runs), or `not` (not converted, or the version does not translate whole or would be blocked).
 */
export function followBoniFlow(
  store: UserStore,
  b: BoniFlow,
  now: number,
): "published" | "waits" | "same" | "his" | "not" {
  const j = store.journal;
  // A drawn one (AU-254, AU-221) follows Boni's drawing, never the flow's plan.
  if (b.draw) return followDrawn(store, b, b.draw, now);
  if (j.flowConversion(b.id)?.state !== "converted") return "not";
  const row = j.automation(b.id);
  if (!row || row.deleted || row.by !== BONI_AUTHOR) return "not";
  const running = publishedOf(store, b.id);
  const runningInfo = j.automationVersions(b.id).find((v) => v.n === row.published);
  if (!running || !runningInfo) return "not";
  if (runningInfo.by !== BONI_AUTHOR) return "his";
  // Only a version of Boni's code is followed: one saved by a person is never published as Boni's.
  const latest = j.flowVersions(b.id)[0];
  if (!latest || latest.by !== "preset") return "not";
  const t = translate(latest, b, undefined, rowCollectionIn(store));
  if (!t.ok) return "not";
  const next = lowerYes(t.automation, running.automation);
  if (docHash(next) === running.hash) return "same";
  const blocks = [
    ...publishChecks(next, contextOf(store, b.id, running.names)).blocks.filter(stopsRun),
    ...blocking(next, aiProblems(store, next)),
  ];
  if (blocks.length) return "not";
  const draft = j.automationDraft(b.id);
  const n = (j.automationVersions(b.id)[0]?.n ?? 0) + 1;
  store.batch(() => {
    j.publishAutomation(
      {
        id: b.id,
        doc: JSON.stringify({ ...next, version: n }),
        hash: docHash(next),
        at: now,
        device: null,
        by: BONI_AUTHOR,
        names: JSON.stringify(keptNames(next, collectionNamed(store))),
      },
      n,
      scheduleColumn(next),
    );
    // A draft the owner changed stays his; one that was the running document follows it.
    if (draft && docHash(parseAutomation(JSON.parse(draft.doc))) === running.hash)
      j.saveAutomationDraft({
        id: b.id,
        name: next.name,
        trigger: triggerOf(next),
        doc: JSON.stringify({ ...next, version: 0 }),
        device: null,
        updated: now,
      });
  });
  return "published";
}

/**
 * What a drawing is apart from its panels (AU-221): its steps by id and type, its arrows and its settings. Two
 * documents with the same drawing differ only in what the owner sets in the steps' panels (rules, instructions,
 * examples, collections, days, models, a cell's «Permiso») and in names.
 */
export function drawingOf(a: Automation): string {
  return JSON.stringify({
    steps: a.steps.map((x) => `${x.id}:${x.type}`).sort(),
    arrows: a.arrows
      .map((x) => `${x.from.step}.${x.from.output}>${x.to.step}.${x.to.input}`)
      .sort(),
    settings: a.settings,
  });
}

/**
 * Boni's drawing as it is now with the panels of the version that runs (AU-221): each step of the drawing that the
 * running version has with the same id and type keeps that step's parameters, connections and settings, over the
 * drawing's own, and the automation keeps its name. A step Boni added comes as drawn.
 */
export function withPanelsOf(drawn: Automation, running: Automation): Automation {
  const theirs = new Map(running.steps.map((x) => [x.id, x]));
  return {
    ...drawn,
    name: running.name,
    steps: drawn.steps.map((x) => {
      const r = theirs.get(x.id);
      if (!r || r.type !== x.type) return x;
      return {
        ...x,
        params: { ...x.params, ...r.params },
        ...(r.settings ? { settings: r.settings } : {}),
        ...(r.connections ? { connections: r.connections } : {}),
      };
    }),
  };
}

/**
 * A new version of Boni's drawing (AU-221): when what Boni draws today is a different drawing (`drawingOf`) from its
 * last version («De Boni»), the drawing is added as Boni's, with the panels of the version that runs
 * (`withPanelsOf`) and every «Sí» kept only where its step's fingerprint did not change (`lowerYes`, AU-188). It runs
 * if the one that runs is Boni's or has Boni's last drawing (he changed only panels); over one whose drawing he changed
 * it waits in «Versiones» (`waits`), and the list says so. `same`: nothing new; `not`: not converted, not Boni's, it
 * cannot be drawn now, or the new one would be blocked.
 */
function followDrawn(
  store: UserStore,
  b: BoniFlow,
  draw: NonNullable<BoniFlow["draw"]>,
  now: number,
): "published" | "waits" | "same" | "not" {
  const j = store.journal;
  if (j.flowConversion(b.id)?.state !== "converted") return "not";
  const row = j.automation(b.id);
  if (!row || row.deleted || row.by !== BONI_AUTHOR) return "not";
  const running = publishedOf(store, b.id);
  const versions = j.automationVersions(b.id);
  const lastBoni = versions.find((v) => v.by === BONI_AUTHOR);
  if (!running || !lastBoni) return "not";
  const boniDoc = j.automationVersion(b.id, lastBoni.n);
  const raw = draw(store);
  if (!boniDoc || !raw) return "not";
  // Read as a stored one is, so a drawing equal to the one kept compares equal (defaults filled the same way).
  const drawn = parseAutomation(raw);
  const before = drawingOf(parseAutomation(JSON.parse(boniDoc.doc)));
  if (drawingOf(drawn) === before) return "same";
  const next = lowerYes(withPanelsOf(drawn, running.automation), running.automation);
  const runningBy = versions.find((v) => v.n === running.n)?.by;
  const runs = runningBy === BONI_AUTHOR || drawingOf(running.automation) === before;
  const n = (versions[0]?.n ?? 0) + 1;
  const version = {
    id: b.id,
    doc: JSON.stringify({ ...next, version: n }),
    hash: docHash(next),
    at: now,
    device: null,
    by: BONI_AUTHOR,
    names: JSON.stringify(keptNames(next, collectionNamed(store))),
  };
  if (!runs) {
    j.offerAutomationVersion(version, n);
    return "waits";
  }
  const blocks = [
    ...publishChecks(next, contextOf(store, b.id, running.names)).blocks.filter(stopsRun),
    ...blocking(next, aiProblems(store, next)),
  ];
  // Blocked over the collections of today: it waits too, for him to look at it (it never runs blocked).
  if (blocks.length) {
    j.offerAutomationVersion(version, n);
    return "waits";
  }
  const draft = j.automationDraft(b.id);
  store.batch(() => {
    j.publishAutomation(version, n, scheduleColumn(next));
    // A draft he changed stays his; one that was the running document follows it.
    if (draft && docHash(parseAutomation(JSON.parse(draft.doc))) === running.hash)
      j.saveAutomationDraft({
        id: b.id,
        name: next.name,
        trigger: triggerOf(next),
        doc: JSON.stringify({ ...next, version: 0 }),
        device: null,
        updated: now,
      });
  });
  return "published";
}

/**
 * Whether Boni has a version of one of its automations newer than the one that runs and not published (AU-221): what
 * the list says («Boni tiene una versión nueva»). One read of its versions, without their documents.
 */
export function boniWaiting(store: UserStore, id: string): boolean {
  const row = store.journal.automation(id);
  if (!row || row.deleted || row.by !== BONI_AUTHOR || row.published === null) return false;
  const latest = store.journal.automationVersions(id)[0];
  return !!latest && latest.n > row.published && latest.by === BONI_AUTHOR;
}

/**
 * Boni's flows that go together, converted (`convertBoniFlows`) while one is not yet, then each kept current
 * (`followBoniFlow`): what the code that starts them calls when it brings them up to date. A flow the owner sent back
 * («Volver al formato anterior») stays on the engine of before; one that could not convert is tried again next time.
 */
export function keepBoniFlows(store: UserStore, flows: readonly BoniFlow[], now: number): void {
  if (flows.some((f) => !onNewEngine(store, f.id))) convertBoniFlows(store, flows, now);
  for (const f of flows) followBoniFlow(store, f, now);
}

/** Every flow of the store (see the top of this file), each in its own transaction. */
export function convertFlows(store: UserStore, now: number): FlowOutcome[] {
  return store.journal.flows().map((f) => convertFlow(store, f.id, now));
}

/**
 * The runs of before of every converted flow not copied yet, `COPY_CHUNK` at a time with the server free between
 * chunks (`setImmediate`); `alive` stops it when the store was closed. Resolves with how many were copied.
 */
export async function copyBeforeRuns(
  store: UserStore,
  now: number,
  alive: () => boolean = () => true,
): Promise<number> {
  let copied = 0;
  if (!alive()) return copied;
  for (const c of store.journal.flowConversions()) {
    if (c.state !== "converted" || c.copied !== null) continue;
    for (;;) {
      if (!alive()) return copied;
      const n = store.journal.copyBeforeRuns(c.id, COPY_CHUNK, now);
      copied += n;
      if (n === 0) break;
      await new Promise((r) => setImmediate(r));
    }
  }
  return copied;
}

/** «Volver al formato anterior» (decision 21): false when the flow was not converted. */
export const revertFlow = (store: UserStore, id: string, now: number): boolean =>
  store.journal.revertFlow(id, now);

/** «Convertir otra vez»: `changed` when the flow got a version while it ran as before, `no` when not reverted. */
export const reconvertFlow = (store: UserStore, id: string, now: number) =>
  store.journal.reconvertFlow(id, now);

/**
 * What the conversion would do, for the deploy to read on a copy of a store before the real one (`boni conversion`,
 * cli.ts): counts, step types, the keys of «Lo que cambia» and why each kept flow stays; flows by their order, never
 * a name, a text or a value of the person's. `replay`: whether a flow's last run can be given again to its automation
 * («Probar»): one by the clock (its hour is the input), or by hand with no form; a form's answers are not kept with
 * the runs of before (`runs` keeps only the mail that started one), so those flows say `inputsNotKept`.
 *
 * `off`: his flows that will be off because they cannot be converted (AU-150), each with why; `leftForTrigger`: of
 * those, apart, the ones off for what starts them (a record that arrives), with its kind. Both by their order; with `names` (`--detalle`, for him to read before a release, never kept), with their names.
 */
export interface ConversionReport {
  flows: number;
  converted: number;
  kept: number;
  left: number;
  versions: number;
  skipped: number;
  runsToCopy: number;
  stepTypes: Record<string, number>;
  changes: Record<string, number>;
  reasons: Record<string, number>;
  replay: Record<"byClock" | "byHand" | "inputsNotKept" | "neverRan", number>;
  off: { n: number; name?: string; reasons: string[] }[];
  leftForTrigger: { n: number; name?: string; trigger: string }[];
  each: {
    n: number;
    state: FlowOutcome["state"];
    trigger: "manual" | "schedule" | "other";
    versions: number;
    runs: number;
    steps: string[];
    reasons: string[];
  }[];
}

/** What starts a flow, as its trigger of before names it (`created`, `connector`, `learning`, `spending`…). */
function triggerKind(t: unknown): string {
  if (!t || typeof t !== "object") return "none";
  const keys = Object.keys(t).filter((k) => (t as Record<string, unknown>)[k] !== undefined);
  return (
    keys.find((k) => ["created", "connector", "learning", "spending", "chat"].includes(k)) ??
    keys[0] ??
    "none"
  );
}

/** Runs the conversion on `store` (a copy: it writes) and words what it did as `ConversionReport`. */
export function conversionReport(
  store: UserStore,
  now: number,
  o: { names?: boolean } = {},
): ConversionReport {
  const r: ConversionReport = {
    flows: 0,
    converted: 0,
    kept: 0,
    left: 0,
    versions: 0,
    skipped: 0,
    runsToCopy: 0,
    stepTypes: {},
    changes: {},
    reasons: {},
    replay: { byClock: 0, byHand: 0, inputsNotKept: 0, neverRan: 0 },
    off: [],
    leftForTrigger: [],
    each: [],
  };
  const add = (m: Record<string, number>, k: string) => {
    m[k] = (m[k] ?? 0) + 1;
  };
  store.journal.flows().forEach((f, i) => {
    r.flows++;
    const outcome = convertFlow(store, f.id, now);
    const named = o.names ? { name: f.name } : {};
    const t = f.trigger as { manual?: unknown; schedule?: unknown } | null;
    const trigger = t?.manual === true ? "manual" : t?.schedule ? "schedule" : "other";
    const runs = store.journal.flowRuns(f.id).runs;
    const row: ConversionReport["each"][number] = {
      n: i + 1,
      state: outcome.state,
      trigger,
      versions: store.journal.flowVersions(f.id).length,
      runs,
      steps: [],
      reasons: [],
    };
    if (outcome.state === "converted") {
      r.converted++;
      r.versions += outcome.versions;
      r.skipped += outcome.skipped;
      r.runsToCopy += runs;
      for (const c of outcome.changes) add(r.changes, c);
      const doc = store.journal.automationDraft(f.id)?.doc;
      const a = doc ? (JSON.parse(doc) as Automation) : null;
      row.steps = (a?.steps ?? []).map((s) => s.type);
      for (const s of row.steps) add(r.stepTypes, s);
      const inputs = trigger === "manual" ? (runnableNames(f.trigger) ?? []) : [];
      add(
        r.replay,
        runs === 0
          ? "neverRan"
          : trigger === "schedule"
            ? "byClock"
            : inputs.length
              ? "inputsNotKept"
              : "byHand",
      );
    } else if (outcome.state === "kept") {
      r.kept++;
      r.skipped += outcome.skipped;
      row.reasons = outcome.reasons.map((x) => `${x.what}:${x.reason}`);
      for (const x of row.reasons) add(r.reasons, x);
    } else if (outcome.state === "left") {
      r.left++;
      row.reasons = [outcome.why];
      add(r.reasons, outcome.why);
    }
    // Off from this opening on, whether this run kept it or an earlier opening did (AU-150).
    const off = store.journal.flowOff(f.id);
    if (off) r.off.push({ n: row.n, ...named, reasons: off.map((x) => `${x.what}:${x.reason}`) });
    if (off?.some((x) => x.reason === "trigger"))
      r.leftForTrigger.push({ n: row.n, ...named, trigger: triggerKind(f.trigger) });
    r.each.push(row);
  });
  return r;
}

/** What a stand-in of the dry report is asked when a run would call a model: never, in a conversion. */
const noCall = (): never => {
  throw new Error("conversion-check: no model is called");
};

/**
 * The server's wiring of Boni's code and «Modelos» (main.ts) as the dry report needs it, with no agent made and no
 * sealed key read (`boni conversion-check`, cli.ts): so `publishChecks` sees what it sees on the server, and a flow
 * with a Boni step or a reader converts in the report as it would at the deploy. Boni is reached, as for every
 * account; AI steps are step types (`ai`). A step that names a model of its own would ask «Modelos» for it, which
 * needs the account's keys: the stand-in answers that it does not answer, so such a flow shows as kept (blocked) in
 * the report, the cautious side; the conversion of S1 names no model on any step. Returns the undoing.
 */
export function wireDryConversion(account: number): () => void {
  wireBoni({ reaches: () => true, agentOf: noCall });
  const models: AutomationModels["models"] = {
    stepProvider: noCall,
    overBudget: noCall,
    resolveModel: () => ({ refused: "no-model" }),
    offered: () => false,
  };
  wireAutomationModels({ models, accountOf: () => account });
  return () => {
    wireBoni(null);
    wireAutomationModels(null);
  };
}
