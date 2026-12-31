/**
 * An automation on the owner's screen, as the planner gets it (docs/sistema.md §4.7, task 292): what screen.ts says of a
 * flow of before, said of an automation. Its name, whether it is on, what starts it, the collections it works with
 * and its steps, each with its settings and the steps it goes on to; and a step alone. Read from what the store
 * holds: his draft where he has it open or it was never published, else the version that runs.
 */
import { codeLabel, leaf, list, rec, typeName, type Val } from "@boni/agent";
import {
  AGENT_PARAMS,
  AGENT_TYPE,
  type Automation,
  abilities,
  BONI_PARAMS,
  callsOf,
  type Execution,
  executionOrder,
  isBoniType,
  isTrigger,
  MAIN,
  parseAutomation,
  type Step,
  stepType,
  watchOf,
} from "@boni/automations";
import type { Label, TypeDef } from "@boni/entities";
import type { AutomationRunRow, UserStore } from "@boni/store";
import { declared } from "./accessList.ts";
import { boniOwn } from "./automations/boni.ts";
import { runReadClosed } from "./automations/closed.ts";
import { collectionNamed } from "./automations/collections.ts";
import { publishedOf } from "./automations/published.ts";
import type { RunRecord } from "./automations/record.ts";
import { automationLabel } from "./automations/service.ts";
import { askPlace } from "./automations/waits.ts";
import { packaged, wordsOfPackage } from "./automations/words.ts";
import { type SeenIn, seenIn } from "./screenRefs.ts";

/** The most steps of an automation, and lines of a step's settings, given with it. */
const MAX_STEPS = 40;
const MAX_ARGS = 8;
const MAX_ARG = 200;

const code = codeLabel("screen");

/** An automation as it is said: its document, and where it stands. */
interface Seen {
  id: string;
  doc: Automation;
  on: boolean;
  published: boolean;
  /** The document is his draft and says other than the version that runs. */
  draft: boolean;
  /** `package`: it came in one, or is a copy of one that did (`wordsOfPackage`). */
  by: "boni" | "package" | "user";
  /** One of Boni's own: its steps' settings are never said, as its rules and examples quote his mail (`boniOwn`). */
  own: boolean;
  /** Of a version of before, or of a run, whose steps are of what it ran (task 300): which. */
  at?: { version: number | null; run?: AutomationRunRow };
  /** Whose words its names and settings are: his, or from outside when a package someone else made wrote them. */
  words: Label;
}

/** What it does, without its version: whether a draft says other than what runs. */
const does = (a: Automation) => JSON.stringify([a.name, a.steps, a.arrows, a.settings]);

/** A step's id as the editor makes it (`newStepId`): no sentence fits. One in a package's file may be any text. */
const MADE = /^s_[0-9a-z]{1,8}$/;

/**
 * What a step holds of his data: a reader's rules (senders) and examples, also in a copy of Boni's own, and an
 * «Agente»'s examples (D-118).
 */
const ofHisData = (s: Step, param: string) =>
  (isBoniType(s.type) && (param === BONI_PARAMS.rules || param === BONI_PARAMS.examples)) ||
  (s.type === AGENT_TYPE && param === AGENT_PARAMS.examples);

function seen(store: UserStore, id: string, asDraft: boolean): Seen | null {
  const row = store.journal.automation(id);
  if (!row || row.deleted) return null;
  let runs: Automation | null = null;
  try {
    runs = publishedOf(store, id)?.automation ?? null;
  } catch {
    // As the draft below: the message goes on without it.
  }
  const kept = asDraft || !runs ? store.journal.automationDraft(id) : null;
  let draft: Automation | null = null;
  try {
    draft = kept && parseAutomation(JSON.parse(kept.doc));
  } catch {
    // A draft this version of Boni cannot read: what runs is said, if anything does.
  }
  const doc = draft ?? runs;
  if (!doc) return null;
  const packed = wordsOfPackage(row.by) !== null;
  return {
    id,
    doc,
    on: row.enabled,
    published: runs !== null,
    draft: !!draft && !!runs && does(draft) !== does(runs),
    by: boniOwn(row.by) ? "boni" : packed ? "package" : "user",
    own: boniOwn(row.by),
    words: { ...automationLabel(id), ...(packed ? { integrity: "external" as const } : {}) },
  };
}

/** What an automation was in one of its versions, or in one of its runs; null when that is no longer kept. */
function seenBefore(store: UserStore, id: string, which: SeenIn): Seen | null {
  const now = seen(store, id, false);
  if (!now) return null;
  const run = "run" in which ? store.journal.automationRun(which.run) : null;
  if ("run" in which && run?.automation !== id) return null;
  const version = "run" in which ? (run?.version ?? null) : which.version;
  // A test ran his draft as it was then, kept with it.
  const kept =
    run?.doc ?? (version === null ? null : store.journal.automationVersion(id, version)?.doc);
  if (!kept) return null;
  try {
    const doc = parseAutomation(JSON.parse(kept));
    return { ...now, doc, draft: false, at: { version, ...(run ? { run } : {}) } };
  } catch {
    return null;
  }
}

/** Why a step failed, as the code's word for it: never its message, which may quote a row. */
const faultOf = (r: RunRecord): string | undefined => {
  const e = r.error;
  return e && (e.why?.code ?? e.ai?.code ?? e.people?.code ?? e.failure?.code ?? e.rule ?? "other");
};

/** Its steps in the order they run; the ones no trigger reaches, or that go in a circle, after. */
function ordered(doc: Automation): Step[] {
  const ids: string[] = [];
  for (const t of doc.steps.filter(isTrigger)) {
    try {
      ids.push(...executionOrder(doc, t.id));
    } catch {
      // A draft may hold a circle: its steps are said as they were saved.
    }
  }
  const at = new Map([...new Set(ids)].map((id, i) => [id, i]));
  const place = (s: Step) => at.get(s.id) ?? at.size;
  return [...doc.steps].sort((a, b) => place(a) - place(b));
}

/**
 * How the screen says automations, over the collections the models may read whole (`open`); `mailType`, the one the
 * account's mail comes into, which «Llega un correo» reads without naming it. What names a collection
 * they may not is left out: its key, its name, and the settings of every step of an automation that works with one,
 * whose expressions name that collection's fields.
 */
export function automationReader(
  store: UserStore,
  open: (id: string) => TypeDef | null,
  mailType: string | null,
) {
  const types = Object.values(store.schema().types);
  const byKey = new Map(types.map((t) => [t.key, t]));
  const closed = types.filter((t) => !open(t.id));
  /** Whether a text names a collection closed to the models, by its key as a word or by its name. */
  const names = (text: string) =>
    closed.some(
      (t) =>
        new RegExp(`(^|[^A-Za-z0-9_])${t.key}([^A-Za-z0-9_]|$)`).test(text) ||
        (t.name.length > 2 && text.toLowerCase().includes(t.name.toLowerCase())),
    );

  /** The collections each step works with, by key: what it reads or writes, and what it hears (AU-47, AU-113). */
  const works = (doc: Automation): Map<string, Set<string>> => {
    const out = new Map<string, Set<string>>();
    const add = (step: string, key: string) =>
      out.set(step, (out.get(step) ?? new Set<string>()).add(key));
    for (const l of abilities(doc, { collectionNamed: collectionNamed(store) }))
      for (const s of l.steps) add(s, l.collection);
    for (const s of doc.steps) {
      const w = watchOf(s);
      if (w) add(s.id, w.collection);
    }
    return out;
  };
  /** Every collection it reaches (`declared`), and those of the ones it calls, whose rows go on into its steps. */
  const reached = (doc: Automation): Set<string> => {
    const out = new Set<string>();
    const asked = new Set<string>();
    const add = (a: Automation) => {
      for (const id of declared(store, a, mailType).keys()) out.add(id);
      for (const id of callsOf(a)) {
        if (asked.has(id)) continue;
        asked.add(id);
        const called = seen(store, id, false);
        if (called) add(called.doc);
      }
    };
    add(doc);
    return out;
  };
  const readable = (keys: Iterable<string>): Val[] =>
    [...keys].flatMap((k) => {
      const t = byKey.get(k);
      const def = t && open(t.id);
      return def ? [leaf(typeName(def), code)] : [];
    });

  /** A word of the document's structure: the code's, but in a package's, whose file may say anything there. */
  const part = (a: Seen, text: string, made: boolean) =>
    leaf(text, a.by === "package" && !made ? a.words : code);

  const stepsOf = (a: Seen): { step: Step; value: Val }[] => {
    const at = works(a.doc);
    // One closed collection in it, also one no step names (the mail, a related one, a page's figures): no step says
    // its settings, as what one reads goes on to the next.
    // Neither does one of before over a collection that is no longer there: nothing says what the owner had chosen.
    const shut =
      a.own ||
      [...reached(a.doc)].some((id) => !open(id)) ||
      (!!a.at && [...at.values()].some((keys) => [...keys].some((k) => !byKey.has(k))));
    return ordered(a.doc).map((step) => {
      const into = readable(at.get(step.id) ?? []);
      const args = shut
        ? []
        : Object.entries(step.params)
            .filter(([k]) => !ofHisData(step, k))
            .filter(([, v]) => v !== null && v !== "" && v !== undefined)
            .map(([k, v]) => `${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`)
            .filter((x) => !names(x))
            .slice(0, MAX_ARGS)
            .map((x) => leaf(x.slice(0, MAX_ARG), a.words));
      const to = a.doc.arrows
        .filter((x) => x.from.step === step.id)
        .map((x) =>
          x.from.output === MAIN
            ? part(a, x.to.step, MADE.test(x.to.step))
            : part(a, `${x.from.output}: ${x.to.step}`, false),
        );
      return {
        step,
        value: rec(
          {
            id: part(a, step.id, MADE.test(step.id)),
            type: part(a, step.type, stepType(step.type) !== undefined),
            ...(step.name && !names(step.name) ? { name: leaf(step.name, a.words) } : {}),
            ...(into.length ? { collections: list(into, code) } : {}),
            ...(step.settings?.off ? { off: leaf(true, code) } : {}),
            ...(args.length ? { args: list(args, a.words) } : {}),
            ...(to.length ? { to: list(to, code) } : {}),
          },
          code,
        ),
      };
    });
  };
  const named = (a: Seen): Record<string, Val> => ({
    id: leaf(a.id, code),
    name: leaf(a.doc.name, a.words),
  });

  /** Whether what is said runs: nothing published yet, or his draft with changes. */
  const stands = (a: Seen): Record<string, Val> => ({
    published: leaf(a.published, code),
    ...(a.draft ? { draft: leaf(true, code) } : {}),
    // The version, or the run, that he is looking at: `current` when that version is the one that runs now.
    ...(a.at && a.at.version !== null
      ? {
          version: leaf(a.at.version, code),
          current: leaf(store.journal.automation(a.id)?.published === a.at.version, code),
        }
      : {}),
    ...(a.at?.run
      ? {
          run: rec(
            {
              id: leaf(a.at.run.id, code),
              state: leaf(a.at.run.state, code),
              ...(a.at.run.test ? { test: leaf(true, code) } : {}),
            },
            code,
          ),
        }
      : {}),
  });

  /** An automation, by reference: `asDraft` where he has it open. Null when it is gone. */
  const automation = (id: string, asDraft: boolean): Val | null => {
    const a = seen(store, id, asDraft);
    if (!a) return null;
    const steps = stepsOf(a);
    const cols = readable(new Set([...works(a.doc).values()].flatMap((keys) => [...keys])));
    const triggers = steps.filter((x) => isTrigger(x.step));
    const rest = steps.filter((x) => !isTrigger(x.step)).slice(0, MAX_STEPS);
    return rec(
      {
        kind: leaf("automation", code),
        ...named(a),
        on: leaf(a.on, code),
        ...stands(a),
        by: leaf(a.by, code),
        triggers: list(
          triggers.slice(0, MAX_STEPS).map((x) => x.value),
          code,
        ),
        ...(cols.length ? { collections: list(cols, code) } : {}),
        steps: list(
          rest.map((x) => x.value),
          code,
        ),
      },
      code,
    );
  };
  /**
   * What a step did in a run: how it ended and, with rows, how many came in and out by each input and output. How many
   * says something of what they are, so it is kept when the run worked with anything the models may not read whole.
   */
  const didIn = (
    a: Seen,
    run: AutomationRunRow,
    stepId: string,
    mayHide: (type: string) => boolean,
    records = store.journal.automationRunSteps(run.id),
  ): Record<string, Val> => {
    const kept = records.find((s) => s.step === stepId);
    if (!kept) return { did: leaf(run.pruned === null ? "not-reached" : "not-kept", code) };
    const r = JSON.parse(kept.record) as RunRecord;
    const fault = faultOf(r);
    const told =
      !run.test &&
      !readClosed(run.id) &&
      [...reached(a.doc)].every((c) => !!open(c) && !mayHide(c));
    // An output's name may be the owner's words, or a package's («Según»'s cases).
    const counts = (by: Record<string, number>) =>
      list(
        Object.entries(by).map(([name, n]) => part(a, `${name}: ${n}`, name === MAIN)),
        code,
      );
    return {
      did: leaf(r.state, code),
      ...(fault ? { error: leaf(fault, code) } : {}),
      ...(told ? { in: counts(r.in), out: counts(r.out) } : {}),
    };
  };
  /**
   * A step pointed at on its canvas or lit there, its trigger as one more; null when it is gone. On the canvas of a run or
   * of a version of before (`flow` says which, `seenIn`), the step of that one, which today's may not have.
   */
  const step = (
    flow: string,
    stepId: string,
    asDraft: boolean,
    mayHide: (type: string) => boolean,
  ): Val | null => {
    const { id, seen: which } = seenIn(flow);
    const froms = which
      ? [() => seenBefore(store, id, which)]
      : // A step his draft no longer has may still be the version's that runs.
        (asDraft ? [true, false] : [false]).map((d) => () => seen(store, id, d));
    for (const from of froms) {
      const a = from();
      const found = a && stepsOf(a).find((x) => x.step.id === stepId);
      if (a && found)
        return rec(
          {
            kind: leaf(isTrigger(found.step) ? "trigger" : "step", code),
            automation: rec({ ...named(a), ...stands(a) }, code),
            step: found.value,
            ...(a.at?.run ? didIn(a, a.at.run, stepId, mayHide) : {}),
          },
          code,
        );
    }
    return null;
  };
  /**
   * The run he is looking at (task 351): which it is, how it ended, when, and what each of its steps did, as pointing at the
   * step says it; the one that failed is always there. It goes with every message, pointed at or not, so when the run
   * read anything closed to the models no step says what it did: that one went on and another did not says what was
   * there. Null when it is gone, or no longer keeps what it ran.
   */
  const ran = (runId: string, mayHide: (type: string) => boolean): Val | null => {
    const row = store.journal.automationRun(runId);
    const a = row && seenBefore(store, row.automation, { run: runId });
    if (!row || !a) return null;
    const records = store.journal.automationRunSteps(runId);
    const shut = readClosed(runId) || [...reached(a.doc)].some((c) => !open(c) || mayHide(c));
    const all = ordered(a.doc);
    const failed = all.findIndex((s) => s.id === row.step);
    const steps = all.filter((_, i) => i < MAX_STEPS || (i === failed && !shut));
    return rec(
      {
        id: leaf(runId, code),
        automation: rec(named(a), code),
        state: leaf(row.state, code),
        ...(row.test ? { test: leaf(true, code) } : {}),
        at: leaf(new Date(row.at).toISOString(), code),
        steps: list(
          steps.map((s) =>
            rec(
              {
                id: part(a, s.id, MADE.test(s.id)),
                type: part(a, s.type, stepType(s.type) !== undefined),
                ...(s.name && !names(s.name) ? { name: leaf(s.name, a.words) } : {}),
                ...(shut ? {} : didIn(a, row, s.id, mayHide, records)),
              },
              code,
            ),
          ),
          code,
        ),
        ...(all.length > steps.length ? { more: leaf(all.length - steps.length, code) } : {}),
      },
      code,
    );
  };
  /** `runReadClosed`; a run of a version this server cannot read counts as closed. */
  const readClosed = (run: string): boolean => {
    try {
      return runReadClosed(store, run);
    } catch {
      return true;
    }
  };
  /**
   * The one whose run asks in a card of the Bandeja, by its id and name; null when the card is no automation's. `told`:
   * whether what it asks may be said. It was made from what the run read, so it is kept when any of that is closed to
   * the models: a collection it works with (closed, opaque, or one that may keep rows from them, `mayHide`), a record it
   * read, or what another automation handed it, which its label says.
   */
  const asks = (
    card: unknown,
    mayHide: (type: string) => boolean,
  ): { ref: Val | null; told: boolean } | null => {
    const place = askPlace(card);
    if (!place) return null;
    const a = seen(store, place.automation, false);
    if (!a) return { ref: null, told: false };
    const wait = store.journal.automationWait(place.run);
    const asked = wait && (JSON.parse(wait.execution) as Execution).steps[place.step]?.ask;
    const q = asked ? asked.questions[place.i] : undefined;
    const told =
      !!q &&
      !q.label.noModel &&
      !(q.options ?? []).some((o) => o.label.noModel) &&
      !readClosed(place.run) &&
      [...reached(a.doc)].every((id) => !!open(id) && !mayHide(id));
    return { ref: rec(named(a), code), told };
  };
  /** Whether a step's place on the screen may be said: its id is part of it, and a package's may be words. */
  const placeable = (flow: string, stepId: string): boolean =>
    MADE.test(stepId) || !packaged(store, seenIn(flow).id);
  return { automation, step, ran, asks, placeable };
}
