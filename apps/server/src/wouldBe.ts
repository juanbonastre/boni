/**
 * The record a proposal of the Bandeja would make or leave, and what the models may know of it (D-175): a proposal is
 * read by the rules of the row it would become, so whoever could not read the row does not read what waits to be it.
 */
import {
  closedNow,
  fieldByName,
  levelsNow,
  optionFor,
  plain,
  typesCalled,
  type Val,
} from "@boni/agent";
import {
  ancestors,
  type FieldDef,
  relationIds,
  relationTargets,
  type Targets,
  type TypeDef,
} from "@boni/entities";
import {
  type AiLevel,
  BODY,
  kindsOf,
  levelRank,
  type ProposalRow,
  type StoredEntity,
  type UserStore,
  wholeOf,
} from "@boni/store";
import { ACCEPT_RUN } from "./automations/acceptRunName.ts";
import type { RunProposalView } from "./automations/proposal.ts";

export interface WouldBe {
  type: TypeDef;
  /** The record it is of, when it is there already. */
  about: StoredEntity | null;
  /** Its values once accepted, by field, those it has with those the proposal says. */
  values: StoredEntity["entity"]["values"];
  /** The fields the proposal writes (`$body`: its text). */
  writes: string[];
  /** It says a value for a column that is not there. */
  lost: boolean;
  /** The fields it says an option or a record for that nobody finds. */
  unsure: string[];
  /** The collection it takes its record to, from its own: one of those; null when it stays. */
  to: Unknown | null;
  /** It changes a collection, and no record of it. */
  bare: boolean;
}
/** It is of a record, and nobody knows which any more: of one of these collections, or of any when there is none. */
export interface Unknown {
  oneOf: TypeDef[];
}

/** What a proposal says of a row: of which record or collection, and with what values, as they were given. */
interface Said {
  about: unknown;
  type: unknown;
  values: [string, unknown][];
  bare?: boolean;
}
/** The rows a proposal is of: one, or the first of a run's that asked for several (`PROPOSAL_FIRST`). */
function saidBy(p: ProposalRow): Said[] {
  const run = (p.view as Partial<RunProposalView> | null)?.run;
  if (run)
    return run.first.flatMap((a): Said[] => {
      const values = Object.entries(a.values).map(([k, v]): [string, unknown] => [k, v.value]);
      return a.page ? [] : [{ about: a.row?.id, type: a.collection, values }];
    });
  const kept = (p.args as { values?: Record<string, Partial<Val> & { value?: unknown }> } | null)
    ?.values;
  const args: Record<string, unknown> = Object.fromEntries(
    Object.entries(kept ?? {}).map(([k, x]) => [k, x?.t ? plain(x as Val) : x?.value]),
  );
  const { values } = args;
  // The answer to a mail is of that mail.
  const about = args.id ?? args.mail;
  return [
    {
      about,
      type: args.type,
      values: values && typeof values === "object" ? Object.entries(values) : [],
      ...(about === undefined && values === undefined && p.tool !== "entities.create"
        ? { bare: true }
        : {}),
    },
  ];
}
/** What he made of it as he accepted it: other values, another collection, or a record he had already. */
function correctedBy(p: ProposalRow, said: Said[]): Said[] {
  const { type, values, into } = p.edits ?? {};
  const out: Said[] = into ? [{ about: into, type: undefined, values: [] }] : [];
  const [one, ...more] = said;
  if (!one || more.length || (!type && !values)) return out;
  const fixed = Object.entries(values ?? {}).map(([k, v]): [string, unknown] => [k, v.to]);
  // The last word for a field is his.
  return [...out, { ...one, type: type?.to ?? one.type, values: [...one.values, ...fixed] }];
}

/** The record each of those is, over one moment of the store: what a linked record is called is looked for once. */
function reader(base: UserStore) {
  const { types } = base.schema();
  const kinds = Object.values(types);
  const targets = new Map<string, Targets>();
  /** A linked record by its id or its title, among every one there is: a rule may go by the link to one no model reads. */
  const linked = (f: FieldDef, x: unknown): unknown => {
    if (typeof x !== "string" || !f.relation || base.get(x, { body: false })) return x;
    const { target } = f.relation;
    let all = targets.get(target);
    if (!all) {
      all = relationTargets(base.schema(), target, (t) =>
        base.list(t, { body: false }).map((s) => s.entity),
      );
      targets.set(target, all);
    }
    const [id, ...more] = relationIds(all, x);
    return id && !more.length ? id : x;
  };
  /** A value as the store would keep it, and whether the options and the records it names are there. */
  const kept = (f: FieldDef, x: unknown): { value: unknown; there: boolean } => {
    const chosen = f.type === "select" || f.type === "multiselect";
    if (!chosen && f.type !== "relation") return { value: x, there: true };
    const one = (y: unknown) => (chosen ? optionFor(f, y) : linked(f, y));
    const value = Array.isArray(x) ? x.map(one) : one(x);
    const there = (y: unknown) =>
      y === null || y === undefined || y === ""
        ? true
        : chosen
          ? !!f.options?.some((o) => o.id === y)
          : typeof y === "string" && !!base.get(y, { body: false });
    return { value, there: (Array.isArray(value) ? value : [value]).every(there) };
  };

  return (said: Said): WouldBe | Unknown | null => {
    const id = typeof said.about === "string" ? said.about : null;
    const about = id === null ? null : base.get(id, { body: false });
    if (id !== null && !about) {
      // Deleted for good: only its collection is known. An id of something else (an automation's) is of no record.
      const was = types[base.typesOf([id]).get(id) ?? ""];
      if (was) return { oneOf: [was] };
    }
    const named = typeof said.type === "string" ? typesCalled(kinds, said.type) : [];
    // By its key or its id it is that one, whatever another is called.
    const [first, ...more] = named.filter((x) => x.key === said.type || x.id === said.type);
    const [other, ...others] = first ? [first, ...more] : named;
    const t = about ? types[about.entity.type] : other;
    if (!t || (!about && others.length))
      return typeof said.type === "string" ? { oneOf: named } : null;
    const live = t.fields.filter((y) => !y.archived);
    const values: Record<string, unknown> = { ...about?.entity.values };
    const writes: string[] = [];
    const unsure = new Set<string>();
    let lost = false;
    for (const [k, x] of said.values) {
      if (k === BODY || k === "body") {
        writes.push(BODY);
        continue;
      }
      const f = live.find((y) => y.key === k || y.id === k || y.name === k) ?? fieldByName(t, k);
      if (!f) {
        lost = true;
        continue;
      }
      writes.push(f.id);
      const { value, there } = kept(f, x);
      values[f.id] = value;
      if (there) unsure.delete(f.id);
      else unsure.add(f.id);
    }
    return {
      type: t,
      about,
      values: values as WouldBe["values"],
      writes,
      lost,
      unsure: [...unsure],
      to:
        about && typeof said.type === "string" && other?.id !== t.id
          ? { oneOf: others.length || !other ? named : [other] }
          : null,
      bare: said.bare === true,
    };
  };
}

/** The record a proposal of one row would make or leave, for each of those asked at one moment. */
export function proposalRows(store: UserStore): (p: ProposalRow) => WouldBe | Unknown | null {
  const rowOf = reader(wholeOf(store));
  return (p) => {
    const [said, ...more] = saidBy(p);
    return said && !more.length ? rowOf(said) : null;
  };
}

/**
 * What the models may know of each proposal: the level of the record it would make or leave, and of the one it is of as
 * it is now, the most closed; by the choices of this one moment. Of one he accepted, also as he corrected it, and of
 * the records it made as they are now. `visible` for one of no record, and for a run's that asks for several, whose
 * card says how many and none of them; with `each`, that of the most closed of its rows, for who reads what they say.
 */
export function proposalLevels(store: UserStore, each = false): (p: ProposalRow) => AiLevel {
  const base = wholeOf(store);
  const closed = closedNow(base);
  if (!closed.some) return () => "visible";
  const level = levelsNow(base);
  const types = base.aiAccess();
  const rules = base.aiRules();
  const rowOf = reader(base);
  const most = (a: AiLevel, b: AiLevel) => (levelRank(b) > levelRank(a) ? b : a);
  const rulesOf = (t: TypeDef) => {
    const line = [t.id, ...ancestors(base.schema(), t.id)];
    return rules.filter((r) => line.includes(r.type));
  };
  /** The level of a record of a collection of which nothing else is known. */
  const worst = (t: TypeDef): AiLevel =>
    rulesOf(t).reduce<AiLevel>((a, r) => most(a, r.level), types[t.id] ?? "visible");
  const ofAny = ({ oneOf }: Unknown): AiLevel =>
    oneOf.length ? oneOf.map(worst).reduce(most, "visible") : "private";
  const ofRow = (said: Said): AiLevel => {
    const w = rowOf(said);
    if (!w) return "visible";
    // Of which collection is not known, so nor is whose rules hold for it.
    if ("oneOf" in w) return ofAny(w);
    if (w.bare) return types[w.type.id] ?? "visible";
    const { entity } = w.about ?? { entity: { id: "" } };
    const row = { entity: { ...entity, type: w.type.id, values: w.values }, labels: {} };
    const out = [
      level(row as unknown as StoredEntity),
      w.about ? level(w.about) : "visible",
      w.to ? ofAny(w.to) : "visible",
    ].reduce<AiLevel>(most, "visible");
    // What it says of a column that is gone, or of an option that is not there, may be what a rule goes by.
    const by = new Set(w.unsure);
    return rulesOf(w.type)
      .filter((r) => w.lost || Object.keys(kindsOf(r.filter, undefined)).some((f) => by.has(f)))
      .reduce((a, r) => most(a, r.level), out);
  };
  /** The records made by the «Sí» to it: those of its run, when an automation asked. */
  const made = (p: ProposalRow): string[] => {
    const run = (p.view as Partial<RunProposalView> | null)?.run?.run;
    const runs = base.journal.runsAccepting(p.id, p.decided ?? 0);
    return [...(p.tool === ACCEPT_RUN && run ? [run] : []), ...runs].flatMap((r) =>
      base
        .log({ run: r })
        .filter((op) => op.kind === "create" && op.undoes === null)
        .map((op) => op.target),
    );
  };
  return (p) => {
    const rows = saidBy(p);
    if (rows.length > 1 && !each) return "visible";
    if (p.status === "accepted" && closed.any(made(p))) return "private";
    return [...rows, ...correctedBy(p, rows)].map(ofRow).reduce(most, "visible");
  };
}
