/**
 * One conversation with Boni open in several places (docs/conversacion.md §3.1, task 324): what the server keeps of it
 * joined with what this device shows. A turn is the same one by its run, by the id its device sent it with, or by its
 * record; the server says what came of each and their order, and what only this device has stays: a message on its way,
 * one that did not arrive, a card's error, the steps he saw.
 */
import type { TurnResult, TurnView } from "./agent.ts";
import type { Pointed } from "./pointing.ts";

/** A turn as the conversation shows it. */
export interface Talked {
  id: string;
  request: string;
  result: TurnResult | null;
  error: string | null;
  /** What was pointed at for it: its chips, shown with the message (I-33). */
  pointed?: Pointed[];
  /** The owner edited its message (§3.1): its run was taken back and a later turn redid it. */
  corrected?: boolean;
  /** The run it corrects, for «Reintentar» to correct the same one when it did not arrive. */
  corrects?: string;
  /** The id it was sent with: sent again, it goes with the same one, so the server never does it twice. */
  sent?: string;
  /** When the server took it, which says its place; absent until it is read back. */
  at?: number;
  /** Boni is on it, and not for this window: it was sent from another device, or this one lost the wait. */
  working?: boolean;
}

/** What came of a turn, as the server keeps it. */
export const resultOf = (x: TurnView): TurnResult => ({
  run: x.run,
  status: x.status,
  replies: x.replies,
  pending: x.pending,
  proposals: x.proposals,
  notices: x.notices,
  ...(x.instead ? { instead: x.instead } : {}),
  error: x.error,
  // Whether its «Deshacer» has something left (a corrected turn's has not).
  ...(x.changed !== undefined ? { changed: x.changed } : {}),
  ...(x.several ? { several: true as const } : {}),
});

/** On its way from here: neither answered nor failed yet, or going on after an answer to its card (`live`). */
const goes = (e: Talked, live: string | null) => (!e.result && !e.error) || e.id === live;
/** It never arrived, as far as this device knows: only here. */
export const unsent = (e: Talked): boolean => !!e.error && !e.result?.run;

const said = (r: TurnResult) =>
  JSON.stringify([
    r.run,
    r.status,
    r.replies,
    r.pending,
    r.instead ?? null,
    r.error,
    r.changed ?? null,
    r.several ?? null,
  ]);
/** What is known now of a turn: the same object when it says the same, so nothing on the screen moves for it. */
function resultNow(was: TurnResult | null, x: TurnView): TurnResult {
  const now = resultOf(x);
  if (was?.run !== now.run) return now;
  if (said(was) === said(now)) return was;
  // What the turn's record does not keep, the answer said.
  return {
    ...now,
    proposals: now.proposals.length ? now.proposals : was.proposals,
    notices: now.notices.length ? now.notices : was.notices,
    ...(was.corrects ? { corrects: was.corrects } : {}),
  };
}

function joined<E extends Talked>(e: E, x: TurnView, live: string | null): E {
  if (goes(e, live)) return e.at === x.at ? e : { ...e, at: x.at };
  const result = resultNow(e.result, x);
  const [corrected, working] = [x.corrected, x.working === true];
  const same = result === e.result;
  if (same && e.at === x.at && !!e.corrected === corrected && !!e.working === working) return e;
  const { corrected: _c, working: _w, ...rest } = e;
  return {
    ...(rest as E),
    at: x.at,
    result,
    // Why his last press on it failed stays while the turn is as it was.
    error: same ? e.error : null,
    ...(corrected ? { corrected } : {}),
    ...(working ? { working } : {}),
  };
}

const fresh = (x: TurnView): Talked => ({
  id: x.id,
  request: x.request,
  ...(x.pointed.length ? { pointed: x.pointed } : {}),
  ...(x.corrected ? { corrected: true } : {}),
  ...(x.sent ? { sent: x.sent } : {}),
  ...(x.working ? { working: true } : {}),
  at: x.at,
  result: resultOf(x),
  error: null,
});

/**
 * The conversation as it stands: `here`, what this device shows; `turns`, what the server keeps, whole or (`part`) only
 * the turns that changed. The same list when nothing did. What did not arrive stays under the message it was written
 * after; one on its way is the last until the server has it.
 */
export function talkOf<E extends Talked>(
  here: readonly E[],
  turns: readonly TurnView[],
  o: { part?: boolean; live?: string | null } = {},
): E[] {
  const live = o.live ?? null;
  const left = new Set(turns);
  const of = (e: E) =>
    [...left].find(
      (x) => x.run === e.result?.run || (!!x.sent && x.sent === e.sent) || x.id === e.id,
    );
  const order = new Map(turns.map((x, i) => [x, i]));
  type Group = { at: number; n: number; items: E[] };
  const groups: Group[] = [];
  for (const e of here) {
    const x = of(e);
    if (x) left.delete(x);
    // The server kept it once and no longer does.
    else if (!o.part && !goes(e, live) && !unsent(e)) continue;
    const now = x ? joined(e, x, live) : e;
    const last = groups.at(-1);
    if (now.at !== undefined)
      groups.push({ at: now.at, n: x ? (order.get(x) ?? 0) : -1, items: [now] });
    else if (goes(now, live) || !last)
      groups.push({ at: Number.POSITIVE_INFINITY, n: 0, items: [now] });
    else last.items.push(now);
  }
  for (const x of left) groups.push({ at: x.at, n: order.get(x) ?? 0, items: [fresh(x) as E] });
  const all = groups
    .sort((a, b) => (a.at === b.at ? a.n - b.n : a.at - b.at))
    .flatMap((g) => g.items);
  return all.length === here.length && all.every((e, i) => e === here[i]) ? (here as E[]) : all;
}
