/**
 * What an automation keeps from the models (AU-166, docs/nucleo.md §7.3): the label of what it reads of a record the
 * owner closed to them, and of rows read before he closed it (a run that waited, a kept test, a pin), which are asked
 * again before a model gets them. The engine refuses what carries `noModel`; code goes on computing with it.
 */
import { closedNow, levelsNow } from "@boni/agent";
import {
  type AskRecord,
  type Automation,
  arrowAncestors,
  assistantTrigger,
  BONI_TRIGGERS,
  CALL_TYPE,
  callTrigger,
  PAGE_READ_TYPE,
  parseAutomation,
  permissions,
  type Row,
  START_FROM,
  type StepRecord,
  touches,
} from "@boni/automations";
import { join, type Label, label } from "@boni/entities";
import type { StoredEntity, UserStore } from "@boni/store";

/** One object per label, as the rows of a collection share theirs (AU-162). */
const marked = new WeakMap<Label, Label>();
/** `l` as no model may have it. */
export function closedLabel(l: Label): Label {
  if (l.noModel) return l;
  let out = marked.get(l);
  if (!out) {
    out = { ...l, noModel: true };
    marked.set(l, out);
  }
  return out;
}

/** Whether the owner keeps each record given from the models, by what he has chosen now: asked once per read. */
export function closedRecords(store: UserStore): (e: StoredEntity) => boolean {
  const level = levelsNow(store);
  return (e) => level(e) !== "visible";
}

/** A record as a model's step is to read it now: every value labelled closed when the owner keeps it from them. */
export function asKept(store: UserStore, e: StoredEntity): StoredEntity {
  if (!closedRecords(store)(e)) return e;
  const labels = Object.fromEntries(Object.entries(e.labels).map(([f, l]) => [f, closedLabel(l)]));
  return { ...e, labels };
}

/**
 * When the owner last closed something of what each step of `a` works with: its collection, its connections' and those
 * its related rows are of. A step he closed nothing of is not there.
 */
function closedAtSteps(store: UserStore, a: Automation): Map<string, number> {
  const at = store.aiClosedAt();
  const types = Object.values(store.schema().types);
  const byKey = new Map(types.map((t) => [t.key, t]));
  const out = new Map<string, number>();
  const add = (step: string, type: string | undefined) => {
    const t = type === undefined ? undefined : at.get(type);
    if (t !== undefined) out.set(step, Math.max(t, out.get(step) ?? 0));
  };
  const related = new Set(a.steps.filter((s) => s.params.related === true).map((s) => s.id));
  for (const t of touches(a)) {
    const type = byKey.get(t.collection);
    add(t.step, type?.id);
    if (related.has(t.step)) for (const f of type?.fields ?? []) add(t.step, f.relation?.target);
  }
  for (const s of a.steps)
    for (const p of permissions(s.connections ?? [])) add(s.id, byKey.get(p.collection)?.id);
  return out;
}

/** The record a row is: the one it was read from, or the mail one of Boni's triggers names by its id. */
const recordOf = (row: Row, boni: boolean): string | null =>
  row.origin?.id ?? (boni && typeof row.json.id === "string" ? row.json.id : null);

/** The steps of `a` whose rows hold what a page's controls held: «Leer valores», and the trigger pages start. */
const pageSteps = (a: Automation) =>
  new Set(
    a.steps
      .filter((s) => s.type === PAGE_READ_TYPE || s.params[START_FROM] !== undefined)
      .map((s) => s.id),
  );

/** Says in a label which record's title a control held (`heldWords`): the row of a page names none (AU-166). */
export const titleOf = (l: Label, record: string): Label =>
  join(l, { ...l, sensitivity: "public", sources: [{ kind: "code", id: `${HELD}${record}` }] });
const HELD = "title:";

/** The records whose titles a page's row holds. */
const heldIn = (row: Row): string[] =>
  [row.label, ...Object.values(row.fields ?? {}).map((f) => f.label)].flatMap((l) =>
    l.sources.flatMap((s) =>
      s.kind === "code" && s.id.startsWith(HELD) ? [s.id.slice(HELD.length)] : [],
    ),
  );

/** The steps of `a` whose rows Boni's code makes at the start (a mail, a chat's message). */
const boniTriggers = (a: Automation) => {
  const types = new Set<string>(Object.values(BONI_TRIGGERS));
  return new Set(a.steps.filter((s) => types.has(s.type)).map((s) => s.id));
};

/** Whether the owner closed anything to the models from `when` on. */
export const closedSince = (store: UserStore, when: number): boolean =>
  Math.max(0, ...store.aiClosedAt().values()) >= when;

/**
 * The steps of `a` whose rows came from the run of another automation (AU-112): «Llamar automatización», and the trigger
 * another one started it by, or the assistant with what a turn had read (AU-142). Nothing kept here says what that one
 * read, so they go by anything closed since.
 */
const fromOthers = (a: Automation, records: Record<string, Pick<StepRecord, "out">>) => {
  const came = (step: string | undefined, by: (s: Label["sources"][number]) => boolean) =>
    Object.values((step && records[step]?.out) || {})
      .flat()
      .some((r) => r.label.sources.some(by));
  const given = new Set<string | undefined>();
  const call = callTrigger(a)?.id;
  if (came(call, (s) => s.id.startsWith("automation:"))) given.add(call);
  const assistant = assistantTrigger(a)?.id;
  if (came(assistant, (s) => s.kind === "turn")) given.add(assistant);
  return a.steps.filter((s) => s.type === CALL_TYPE || given.has(s.id)).map((s) => s.id);
};

/**
 * The records of steps that ran before, for a run that takes them as they were kept, with what the owner has closed to
 * the models since marked so. `ran`: when each step ran; what it read from then on is labelled as it was then.
 *
 * A row that is a record goes by that record. One a step made, and what a step added to a row on its way, say no record:
 * all the rows after a step that read something closed since are closed whole, and so are those of a step that adds
 * related rows, since nothing kept says which part of a row came from where. What a «Preguntar» offers goes the same way:
 * the option he chooses is a value of the rows that follow, with its label.
 */
export function closeKept<R extends Pick<StepRecord, "out" | "ask">>(
  store: UserStore,
  a: Automation,
  records: Record<string, R>,
  ran: (step: string) => number,
): Record<string, R> {
  const closed = closedNow(store);
  if (!closed.some) return records;
  const at = closedAtSteps(store, a);
  const latest = Math.max(0, ...store.aiClosedAt().values());
  const boni = boniTriggers(a);
  const pages = pageSteps(a);
  const chats = new Set([
    ...a.steps.filter((s) => s.type === BONI_TRIGGERS.chat).map((s) => s.id),
    ...fromOthers(a, records),
  ]);
  const related = new Set(a.steps.filter((s) => s.params.related === true).map((s) => s.id));
  /** The steps with a row kept open whose record is closed now, whenever it was closed. */
  const stale = new Set<string>();
  const shut = new Map<Row, boolean>();
  for (const [step, r] of Object.entries(records)) {
    const rows = Object.values(r.out).flat();
    const ids = rows.map((x) => recordOf(x, boni.has(step)));
    closed.any(ids.filter((id) => id !== null));
    rows.forEach((row, i) => {
      const id = ids[i];
      const yes = !!id && closed.has(id);
      shut.set(row, yes);
      if (yes && !row.label.noModel) stale.add(step);
    });
    if (pages.has(step) && closed.any(rows.flatMap(heldIn))) stale.add(step);
  }
  /**
   * Whether `step` had something closed after `when`: a chat's message brings the answers before it, and another
   * automation what it read, of anything.
   */
  const tainted = (step: string, when: number) =>
    stale.has(step) || (chats.has(step) ? latest : (at.get(step) ?? 0)) >= when;
  const before = new Map(Object.keys(records).map((s) => [s, arrowAncestors(a, s)]));
  const close = (row: Row): Row => ({
    ...row,
    label: closedLabel(row.label),
    ...(row.fields
      ? {
          fields: Object.fromEntries(
            Object.entries(row.fields).map(([k, f]) => [k, { ...f, label: closedLabel(f.label) }]),
          ),
        }
      : {}),
  });
  return Object.fromEntries(
    Object.entries(records).map(([step, r]) => {
      const when = ran(step);
      const own = tainted(step, when);
      const all =
        (own && (related.has(step) || chats.has(step))) ||
        [...(before.get(step) ?? [])].some((s) => s !== step && tainted(s, when));
      if (!own && !all) return [step, r];
      const out = Object.fromEntries(
        Object.entries(r.out).map(([name, rows]) => [
          name,
          rows.map((x) => (all || shut.get(x) || !x.origin ? close(x) : x)),
        ]),
      );
      return [step, { ...r, out, ...(r.ask ? { ask: closedAsk(r.ask) } : {}) }];
    }),
  );
}

/** A question that waits, with what it says and offers closed. */
const closedAsk = (a: AskRecord): AskRecord => ({
  ...a,
  questions: a.questions.map((q) => ({
    ...q,
    label: closedLabel(q.label),
    ...(q.options
      ? { options: q.options.map((o) => ({ ...o, label: closedLabel(o.label) })) }
      : {}),
  })),
});

/**
 * Whether a run that ended worked with something the owner has closed to the models since: what it answered, and what
 * its steps read and proposed, goes to no model from then on: nor what the ones it called did. False for a run that is no
 * automation's.
 */
export function runReadClosed(store: UserStore, run: string): boolean {
  const inside = store.journal.automationRunsInside(run).map((r) => r.id);
  return [run, ...inside].some((r) => oneReadClosed(store, r));
}
function oneReadClosed(store: UserStore, run: string): boolean {
  const closed = closedNow(store);
  if (!closed.some) return false;
  const j = store.journal;
  const r = j.automationRun(run);
  const v = r?.version == null ? null : j.automationVersion(r.automation, r.version);
  if (!r || !v) return false;
  const a = parseAutomation(JSON.parse(v.doc));
  const at = closedAtSteps(store, a);
  const boni = boniTriggers(a);
  const pages = pageSteps(a);
  const when = r.started ?? r.at;
  const steps = j
    .automationRunSteps(run)
    .filter((s) => at.has(s.step) || boni.has(s.step) || pages.has(s.step));
  if (steps.some((s) => (at.get(s.step) ?? 0) >= when)) return true;
  // Closed before it ran, or by what a record says now: the rows it kept open are asked one by one.
  return steps.some((s) => {
    const out = (JSON.parse(s.record) as { out?: Record<string, number> }).out ?? {};
    return Object.entries(out).some(([name, n]) =>
      closed.any(
        (j.automationRunRows(run, s.step, name, 0, n) as Row[])
          .filter((x) => !x.label.noModel)
          .flatMap((x) => [
            ...(pages.has(s.step) ? heldIn(x) : []),
            ...[recordOf(x, boni.has(s.step))].filter((id) => id !== null),
          ]),
      ),
    );
  });
}
