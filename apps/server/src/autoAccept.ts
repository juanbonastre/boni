// Accepting a mail's proposals alone: the code's rule, measured over the owner's decisions, and the area «Aceptar solas» of the procedure (docs/fiabilidad.md).
import { randomUUID } from "node:crypto";
import { type Agent, backOff, type CostClass, resolve } from "@boni/agent";
import type { ProposalRow, UserStore } from "@boni/store";
import { runRowOf } from "./automations/acceptRunName.ts";
import { likeKey } from "./inboxCard.ts";
import { CELL_AREA } from "./learning.ts";
import { mailOfRun } from "./mailReview.ts";
import { corrected } from "./proposalEdits.ts";

/**
 * When Boni accepts a proposal alone ("pseudoaceptado", decided 2026-10-23: measure first; he turns it on when it is
 * right often enough, and the rule may change as it is seen). The code decides, never a model: a proposal to create
 * something from a mail, when the owner already decided at least `MIN` like it (same sender, same collection) and the
 * last `WINDOW` of those he accepted as they were (nothing corrected: a correction means the reading was wrong). The inbox shows the prediction and the Registro how often it would have been right. Since F3 of
 * docs/fiabilidad.md it is an area of the procedure, `AUTO_AREA`, class B with its «Solo» switch: with it on,
 * `acceptAlone` accepts what the rule says and writes each as a decision the owner judges by leaving it (right) or
 * undoing or deleting it (wrong); three wrong in a row or a fifth of the last turn the switch off on its own.
 */
export const MIN = 3;
export const WINDOW = 5;
export const AUTO_AREA = "mail.accept";
export const AUTO_COST: CostClass = "B";
/** Today's rule as the area's thresholds: alone only when every one of the last `WINDOW` was kept as proposed. */
export const AUTO_THRESHOLDS = { ask: 0, do: 1 } as const;
/** A proposal accepted alone and neither undone nor deleted in this long was right. */
export const JUDGE_AFTER = 7 * 24 * 3_600_000;
/** The store setting with each area's «Solo»: `{ [area]: { on, at, by } }`. */
const SETTING = "decisions/auto";

/** A decision that counts as "right as proposed": accepted with nothing of it corrected (proposalEdits.ts). */
export const asProposed = (store: UserStore, p: ProposalRow): boolean =>
  p.status === "accepted" && !corrected(store, p);

export function wouldAccept(prior: readonly boolean[]): boolean {
  return prior.length >= MIN && prior.slice(-WINDOW).every(Boolean);
}

/**
 * The rule as a confidence (docs/fiabilidad.md §3.5: today's numbers are the first thresholds): below `MIN` decided
 * there is no basis, 0; from there, the share of the last `WINDOW` kept as proposed, so 1 is `wouldAccept`.
 */
export function confidence(prior: readonly boolean[]): number {
  if (prior.length < MIN) return 0;
  const last = prior.slice(-WINDOW);
  return last.filter(Boolean).length / last.length;
}

// ------------------------------------------------------------------ the «Solo» switch, per area

export interface AutoState {
  on: boolean;
  at: number;
  /** Who turned it last: the owner in Settings, or Boni backing off. */
  by: "owner" | "boni";
}

export function autoStates(store: UserStore): Record<string, AutoState> {
  try {
    const v = JSON.parse(store.setting(SETTING) ?? "{}") as unknown;
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    const out: Record<string, AutoState> = {};
    for (const [k, s] of Object.entries(v as Record<string, unknown>)) {
      if (!s || typeof s !== "object") continue;
      const x = s as Record<string, unknown>;
      out[k] = {
        on: x.on === true,
        at: typeof x.at === "number" ? x.at : 0,
        by: x.by === "boni" ? "boni" : "owner",
      };
    }
    return out;
  } catch {
    return {};
  }
}

export const autoOn = (store: UserStore, area: string): boolean =>
  autoStates(store)[area]?.on === true;

export function setAutoState(
  store: UserStore,
  area: string,
  on: boolean,
  by: AutoState["by"],
  at: number,
): void {
  store.setSetting(SETTING, JSON.stringify({ ...autoStates(store), [area]: { on, at, by } }));
}

// ------------------------------------------------------------------ the owner's decisions, replayed

/** What a decision of the area was about: the proposal, and the run that accepted it when Boni did. */
interface AutoDetail {
  proposal?: string;
  run?: string;
}
const detailOf = (d: { detail: unknown }): AutoDetail =>
  d.detail && typeof d.detail === "object" ? (d.detail as AutoDetail) : {};

/** The area's decisions to accept alone, by proposal: what the owner made of each (null while unjudged). */
export function aloneByProposal(store: UserStore): Map<string, "right" | "wrong" | null> {
  const out = new Map<string, "right" | "wrong" | null>();
  for (const d of store.journal.decisions(AUTO_AREA, 1000)) {
    const id = detailOf(d).proposal;
    if (d.outcome === "do" && id) out.set(id, d.result);
  }
  return out;
}

/** The runs in which Boni accepted a proposal alone (the Registro names them so). */
export function aloneRuns(store: UserStore): Set<string> {
  const out = new Set<string>();
  for (const d of store.journal.decisions(AUTO_AREA, 1000)) {
    const run = detailOf(d).run;
    if (d.outcome === "do" && run) out.add(run);
  }
  return out;
}

/**
 * The decided proposals to create something from a mail, in the order they were decided, each with whether it
 * was right as proposed. One Boni accepted alone counts by what the owner made of it (kept: right; undone: wrong), and
 * not until he did: Boni's own acceptances never vouch for themselves. One row of a run he accepted and then undid,
 * corrected or deleted is wrong, as its cell judged it (automations/learning.ts): the last of his acts counts.
 */
function decided(
  store: UserStore,
  like: (p: ProposalRow) => boolean = () => true,
): { p: ProposalRow; right: boolean }[] {
  const alone = aloneByProposal(store);
  const undone = new Set(
    store.journal
      .decisionsSince(CELL_AREA, 0)
      .flatMap((d) => (d.result === "wrong" ? [detailOf(d).proposal ?? ""] : [])),
  );
  return [...store.journal.proposals("accepted"), ...store.journal.proposals("rejected")]
    .filter(
      (p) =>
        // One row of a run's proposal (AU-251) is decided as one of before: the same key (`likeKey`).
        (p.tool === "entities.create" || runRowOf(p) !== null) &&
        p.decided !== null &&
        // A mail's: its sender is among its sources, not always the first (inboxCard.ts `sourceKey`).
        p.sources.some((s) => s.startsWith("mail:")) &&
        like(p),
    )
    .sort((a, b) => (a.decided ?? 0) - (b.decided ?? 0) || a.created - b.created)
    .flatMap((p) => {
      if (!alone.has(p.id)) return [{ p, right: asProposed(store, p) && !undone.has(p.id) }];
      const r = alone.get(p.id);
      return r ? [{ p, right: r === "right" }] : [];
    });
}

/** For each kind of proposal (likeKey), when each was decided and whether it was right as proposed, oldest first; `only`, one. */
export function decidedLike(
  store: UserStore,
  only?: string,
): Map<string, { at: number; right: boolean }[]> {
  const out = new Map<string, { at: number; right: boolean }[]>();
  for (const { p, right } of decided(store, only ? (p) => likeKey(p) === only : undefined)) {
    const k = likeKey(p);
    if (!k) continue;
    const one = { at: p.decided ?? 0, right };
    const l = out.get(k);
    if (l) l.push(one);
    else out.set(k, [one]);
  }
  return out;
}

/** For each kind of proposal (likeKey), whether each decision was right as proposed, oldest first. */
export const decisionHistory = (store: UserStore): Map<string, boolean[]> =>
  new Map([...decidedLike(store)].map(([k, l]) => [k, l.map((x) => x.right)]));

/**
 * His decisions on the mail's proposals of the engine of before that create in the collection `key`, oldest first,
 * each right when accepted as proposed: they count under the cell «Crear» of that collection of «Crear en la
 * elegida» (AU-250). One row of a run's proposal is not among them: its cell judged it already (AU-251). They are
 * read once, the first time one is asked for, however many collections a list counts (A-15).
 */
export function mailDecisions(store: UserStore): (key: string) => boolean[] {
  let all: Map<string, boolean[]> | null = null;
  return (key) => {
    if (!all) {
      all = new Map();
      for (const { p, right } of decided(store)) {
        if (p.tool !== "entities.create") continue;
        const k = likeKey(p).split("\u0000")[2] ?? "";
        all.set(k, [...(all.get(k) ?? []), right]);
      }
    }
    return all.get(key) ?? [];
  };
}

/**
 * The rule replayed over the past decisions (each judged only by what came before it): of the last `LAST`,
 * how many Boni would have accepted alone, and how many of those were kept as proposed. What earns the area its
 * «Solo» (docs/fiabilidad.md §3.4), and what the Registro shows.
 */
export const LAST = 200;
export function measure(store: UserStore): { decided: number; would: number; right: number } {
  const seen = new Map<string, boolean[]>();
  const all = decided(store);
  const from = Math.max(0, all.length - LAST);
  let would = 0;
  let right = 0;
  all.forEach(({ p, right: ok }, i) => {
    const k = likeKey(p);
    const prior = k ? (seen.get(k) ?? []) : [];
    if (i >= from && k && wouldAccept(prior)) {
      would++;
      if (ok) right++;
    }
    if (k) seen.set(k, [...prior, ok]);
  });
  return { decided: all.length - from, would, right };
}

// ------------------------------------------------------------------ accepting alone, and judging it

/** What `acceptAlone` needs of the agent: accepting a proposal under the policy, without judging the run itself. */
type Acceptor = Pick<Agent, "acceptProposal">;

/**
 * With «Solo» on, the proposals of a mail just read: each is a decision of the area, written down with its
 * confidence; the ones the rule is sure of are accepted here (the acceptance run is theirs to undo), the rest wait
 * in the inbox as always. Judges the earlier ones first, so a back-off stops this before it accepts anything; the
 * switch is read again before each, so turning it off stops at once what is left. `known`: whether the sender of the
 * mail is who it says (its provider's authentication, AU-250): with no word of it nothing is accepted alone. What a
 * reply changed of something already proposed, or a mail read again after his decision on it, waits for him: accepting
 * it would make the same thing twice.
 */
export async function acceptAlone(
  store: UserStore,
  agent: Acceptor,
  ids: readonly string[],
  now: number,
  known: (p: ProposalRow) => boolean,
): Promise<number> {
  judgeAlone(store, now);
  if (!autoOn(store, AUTO_AREA)) return 0;
  const history = decisionHistory(store);
  let n = 0;
  for (const id of ids) {
    const p = store.journal.proposal(id);
    if (!p || p.status !== "pending" || p.tool !== "entities.create") continue;
    if (!autoOn(store, AUTO_AREA)) break;
    const k = likeKey(p);
    if (!k) continue;
    const conf = known(p) && !p.before && !again(store, p) ? confidence(history.get(k) ?? []) : 0;
    const outcome = resolve(conf, AUTO_COST, true, AUTO_THRESHOLDS);
    const base = {
      id: randomUUID(),
      run: p.run,
      area: AUTO_AREA,
      cost: AUTO_COST,
      p: conf,
      at: now,
    };
    if (outcome !== "do") {
      store.journal.addDecision({ ...base, outcome, detail: { proposal: id } });
      continue;
    }
    const r = await agent.acceptProposal(id, "personal", undefined, { judge: false });
    if (!r.run) {
      console.warn(`mail: proposal ${id} not accepted alone (${r.error ?? r.status})`);
      continue;
    }
    store.journal.addDecision({ ...base, outcome: "do", detail: { proposal: id, run: r.run } });
    n++;
  }
  return n;
}

/** Whether the mail a proposal comes from had another he decided, or Boni accepted: it was read again. */
function again(store: UserStore, p: ProposalRow): boolean {
  const mail = mailOfRun(store, p.run);
  if (!mail) return false;
  return [...store.journal.proposals("accepted"), ...store.journal.proposals("rejected")].some(
    (x) => x.run !== p.run && x.tool === p.tool && mailOfRun(store, x.run) === mail,
  );
}

/** How many of the area's decisions are read to judge the ones taken alone: more than a week of asked ones between. */
const JUDGED = 1000;

/**
 * What the owner made of the proposals Boni accepted alone: undone, or its new entry deleted, is wrong at once; left
 * for `JUDGE_AFTER` is right, and then the reading's own decisions (its collection, its fields) were right too, as
 * when he accepts as proposed. Then the back-off: the switch goes off on its own after three wrong in a row or a
 * fifth of the last twenty (docs/fiabilidad.md §3.3), counting what it accepted since he last turned it on: the misses
 * that turned it off before were heard then.
 */
export function judgeAlone(store: UserStore, now: number): void {
  const rows = store.journal.decisions(AUTO_AREA, JUDGED);
  for (const d of rows) {
    if (d.outcome !== "do" || d.result) continue;
    const run = detailOf(d).run;
    if (!run) continue;
    const ops = store.runOps(run);
    if (!ops.length) continue;
    const gone =
      !store.runUndoable(run) ||
      ops.some((o) => {
        if (o.kind !== "create") return false;
        const made = store.get(o.target)?.entity;
        // In the trash, or gone from it for good.
        return !made || made.deleted !== undefined;
      });
    if (gone) store.journal.setDecisionResult(d.id, "wrong", now);
    else if (now - d.at >= JUDGE_AFTER) {
      store.journal.setDecisionResult(d.id, "right", now);
      for (const x of store.journal.decisionsOf(d.run))
        if (x.outcome === "do" && !x.result) store.journal.setDecisionResult(x.id, "right", now);
    }
  }
  const state = autoStates(store)[AUTO_AREA];
  if (!state?.on) return;
  const judged = store.journal
    .decisions(AUTO_AREA, JUDGED)
    .filter((d) => d.outcome === "do" && d.result && d.at >= state.at);
  if (backOff(judged.map((d) => d.result === "right")))
    setAutoState(store, AUTO_AREA, false, "boni", now);
}
