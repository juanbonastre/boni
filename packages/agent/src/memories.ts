/**
 * What Boni remembers of the owner (docs/preferencias.md) and which of it a model may have: the planner's memories, the
 * audit of what it saw and whoever lists them read it here, the same way.
 */
import { type Label, modelMaySee } from "@boni/entities";
import type { ProposalRow, StoredEntity, UserStore } from "@boni/store";
import { type ReadStore, readStore } from "./tools.ts";
import { deepLabel, type From, type Val } from "./values.ts";

export interface Memory {
  id: string;
  version: number;
  /** The field its words are in. */
  field: string;
  text: string;
  label: Label;
  /**
   * `used`: the planner has it. `asks`: a model wrote it before Boni asked («¿Lo recuerdo?»), and nobody said yes
   * (A-11). `closed`: it comes from something the owner keeps from the models, now or when it was read.
   */
  state: "used" | "asks" | "closed";
}

/**
 * Whether a proposal carries something the models may not have: a value read as such, or, with `store`, one from a
 * record the owner has closed to them since (a record gone is not a closed one).
 */
export function closedToModels(p: Pick<ProposalRow, "args">, store?: UserStore): boolean {
  const { values, origins } = p.args as { values?: Record<string, unknown>; origins?: From[] };
  const closed = (v: unknown) => {
    const l = (v as Val | null)?.t ? (deepLabel(v as Val) as Label | undefined) : undefined;
    return !!l && !modelMaySee(l);
  };
  if (Object.values(values ?? {}).some(closed)) return true;
  if (!store || !origins?.length) return false;
  const seen = readStore(store).getMany(origins.map((o) => o.e));
  return origins.some(
    (o, i) => store.get(o.e, { body: false }) !== null && !readable(seen[i] ?? null),
  );
}

const readable = (s: ReturnType<ReadStore["get"]>) =>
  s !== null && Object.values(s.labels).every(modelMaySee);

/** The question whose «Sí» made this memory, or null: it was the owner's own words, or it is older than the question. */
export function askedFor(store: UserStore, id: string): ProposalRow | null {
  const run = store.log({ target: id }).find((x) => x.kind === "create")?.run;
  const proposal = run ? store.journal.run(run)?.proposal : null;
  return proposal ? store.journal.proposal(proposal) : null;
}

/** Everything Boni remembers, oldest first, each with whether the planner has it. */
export function memoriesOf(store: UserStore): Memory[] {
  const def = store.schema().types.memory;
  const f = def?.fields.find((x) => x.key === "text");
  if (!def || !f) return [];
  const stateOf = (s: StoredEntity, l: Label): Memory["state"] => {
    if (!modelMaySee(l)) return "closed";
    if (l.integrity !== "user" && l.integrity !== "own" && l.integrity !== "imported")
      return "asks";
    const asked = askedFor(store, s.entity.id);
    return asked && closedToModels(asked, store) ? "closed" : "used";
  };
  return store.list(def.id).flatMap((s) => {
    const l = s.labels[f.id];
    const text = s.entity.values[f.id];
    if (!l || typeof text !== "string") return [];
    const { id, version } = s.entity;
    return [{ id, version, field: f.id, text, label: l, state: stateOf(s, l) }];
  });
}
