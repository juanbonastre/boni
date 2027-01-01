/**
 * What was made or typed here and the server does not have yet, kept on the device until it goes: the rows made
 * without network and the file of what waits.
 */

import { type PageSpec, textMark } from "@boni/views";
import type { DataRow, FoundOutside, Found as FoundRecord, PageInfo } from "../core/agent.ts";
import { ApiError, NotHereError, OfflineError, TimeoutError } from "../core/api.ts";
import { deviceZone } from "../core/clock.ts";
import {
  type MadeEntry,
  type NewRow,
  names,
  type Refused,
  renamedIn,
  rowOfMade,
} from "../core/made.ts";
import {
  type BodyMade,
  type KeptWrite,
  merged,
  overRow,
  type RowWrite,
  type UnsentWrite,
} from "../core/unsent.ts";
import { MadeHere } from "../offline/made.ts";
import { above } from "./above.ts";
import {
  agent,
  changeMade,
  forgetSoon,
  isOffline,
  keptAgent,
  MEANWHILE_MS,
  noneDone,
  noSession,
  offlineCopy,
  reach,
  rowsChanged,
  sayFromCopy,
  unanswered,
  unreached,
} from "./connection.ts";
import {
  account,
  era,
  errorText,
  get,
  hostRef,
  type Leaving,
  set,
  setUnsent,
  store,
  unsent,
} from "./state.ts";

/** A row made here is not in the copy: it is as it waits. */
const keptRow = keptAgent.dataRow;
keptAgent.dataRow = async (id) => {
  const made = madeHere.row(id);
  return made ? rowOfMade(made) : keptRow(id);
};
/** What was made and deleted here and the server does not have yet (docs/datos.md §11.6). */
export const madeHere = new MadeHere({
  change: changeMade,
  user: () => account,
  can: () => agent.offlineCan(),
  make: (e) => agent.makeRow(e),
  drop: (e) => agent.dropRow(e.id, e),
  later: (e) => (!unreached(e) ? null : e instanceof ApiError && !noSession(e) ? "failed" : "out"),
  refused: whyRefused,
  made: (...a) => above.rowArrived(...a),
  dropped: (...a) => above.dropArrived(...a),
  renamed: (type, was, now) => {
    setUnsent(
      unsent.map((w) => {
        if (w.kind !== "row" || !Object.values(w.values).some((v) => names(v, new Set([was]))))
          return w;
        const values = Object.fromEntries(
          Object.entries(w.values).map(([f, v]) => [f, renamedIn(v, was, now)]),
        );
        return { ...w, values, at: Math.max(Date.now(), w.at + 1) };
      }),
    );
    if (unsentKept) keepUnsent();
    rowsChanged(type);
  },
  changed: madeChanged,
  alone: (fn) => alone("boni-made", fn),
});
above.madeHere = madeHere;

/**
 * Something to show, asked of the server; when it does not answer, of this device's copy (docs/datos.md §11.5), and
 * then `fromCopy` says of when it is, by `what` (none: nothing on the screen says it). Only for what is shown: what
 * decides whether something is still there, or is written, asks the server alone.
 */
export async function orKept<T>(
  what: string | null,
  ask: (a: typeof agent) => Promise<T>,
  /**
   * With the server there, what this device keeps, given while the server's comes (DT-52): only for what is not on the
   * screen yet. The answer is always the server's, and whoever asked puts it over this one.
   */
  meanwhile?: (kept: T) => void,
): Promise<T> {
  const mine = era;
  const kept = async () => {
    const got = await ask(keptAgent);
    if (what !== null && mine === era) sayFromCopy(what, offlineCopy.lastAt);
    return got;
  };
  // Of a row the server does not have yet there is only what is here.
  const id = what?.slice(what.indexOf(":") + 1);
  if (id && madeHere.row(id)) return ask(keptAgent);
  // Known to be out of reach: the copy at once, not after another wait.
  if (get().lost) {
    try {
      return await kept();
    } catch (e) {
      if (e instanceof NotHereError) throw e;
    }
  }
  let waits = true;
  if (meanwhile)
    setTimeout(async () => {
      if (!waits || mine !== era || !offlineCopy.keeps()) return;
      const got = await ask(keptAgent).catch(() => null);
      forgetSoon();
      if (got !== null && waits && mine === era) meanwhile(got);
    }, MEANWHILE_MS);
  try {
    const got = await ask(agent).finally(() => {
      waits = false;
    });
    if (what !== null && mine === era) sayFromCopy(what, null);
    return got;
  } catch (e) {
    if (!unanswered(e) || mine !== era) throw e;
    return await kept().catch((no) => {
      throw no instanceof NotHereError ? no : e;
    });
  }
}

/**
 * What «Buscar» finds by the words typed (task 169): the server says it, and without it this device's copy does, as it
 * goes through the texts (docs/datos.md §11.5): `told` more than once, the last time with nothing `more` to come.
 */
export async function findRecords(
  q: string,
  told: (r: {
    rows: FoundRecord[];
    /** Of his external calendars, and those not looked in (task 386). */
    external?: readonly FoundOutside[];
    missing?: readonly string[];
    kept?: { at: number; missing: readonly string[]; more: boolean };
  }) => void,
  still: () => boolean,
): Promise<void> {
  const mine = era;
  const on = () => still() && mine === era;
  const here = () =>
    offlineCopy.find(
      q,
      ({ rows, at, missing, more }) => told({ rows, kept: { at, missing, more } }),
      on,
    );
  if (
    get().lost &&
    (await here().then(
      () => true,
      () => false,
    ))
  )
    return;
  try {
    const found = await agent.dataSearch(q, deviceZone());
    if (on()) told(found);
  } catch (e) {
    if (!unanswered(e) || !on()) throw e;
    await here().catch(() => {
      throw e;
    });
  }
}
export let pending: {
  id: string;
  patch: { title?: string; icon?: string; spec?: PageSpec };
  timer: ReturnType<typeof setTimeout>;
} | null = null;
export const setPending = (
  to: {
    id: string;
    patch: { title?: string; icon?: string; spec?: PageSpec };
    timer: ReturnType<typeof setTimeout>;
  } | null,
) => {
  pending = to;
};

/** The rows made and deleted here before the server said it had them, for «Deshacer»: they may be nowhere else. */
export const neverSent = new Map<string, NewRow>();
/**
 * What this device cannot keep for later (a browser, a server of before, a file, a duplicate): out of reach, that and
 * that nothing was done (problem 294). A request that got lost with the server there may have been done: that is not
 * said of it.
 */
export const notDone = async (e: unknown): Promise<string | null> => {
  if (e instanceof TimeoutError) return errorText(get().t, e);
  if (!(e instanceof OfflineError)) return null;
  // Its failure has just asked whether the server is there: the answer, or two seconds at most.
  if (!isOffline(get()))
    await Promise.race([reach.settled(), new Promise((ok) => setTimeout(ok, 2000))]);
  return isOffline(get()) ? noneDone(e) : null;
};
/** The server's text that each open row's is made on, and the marks of those sent from here since (task 245). */
export const noteMade = new Map<string, BodyMade>();
export const noteIs = (id: string, text: string) =>
  noteMade.set(id, { base: text, was: [textMark(text)] });

export const UNSENT_FILE = "unsent.json";
/** The device's copy holds some: it is written again as they are answered. */
export let unsentKept = false;
export const setUnsentKept = (to: typeof unsentKept) => {
  unsentKept = to;
};
/** When the page last kept the list on the device (epoch ms), and what it kept then. */
export let keptAt = 0;
export const setKeptAt = (to: typeof keptAt) => {
  keptAt = to;
};
/** How many times it has. */
export let keptN = 0;
export let keptThen: readonly UnsentWrite[] = [];
/** The writes this window has kept or read there, by path and time: any other was left by another window. */
export const seen = new Set<string>();
export const keyOf = (w: UnsentWrite) => `${w.path}@${w.at}`;
/** The last save that left did not reach the server: said once, until one does. */
export let unreachable = false;
export const setUnreachable = (to: typeof unreachable) => {
  unreachable = to;
};
/** What other accounts left on this device. */
let others: KeptWrite[] = [];
export const setOthers = (to: KeptWrite[]) => {
  others = to;
};
/**
 * Texts other windows left on the device (a tab closed before its answer) of notes this one has open or with something
 * of its own waiting: sent apart, as that window would have (`sendLeft`), never over this one's nor it over them.
 */
export let leftNotes: RowWrite[] = [];
export const setLeftNotes = (to: RowWrite[]) => {
  leftNotes = to;
};
export let toNotice: Leaving[] = [];
export const setToNotice = (to: Leaving[]) => {
  toNotice = to;
};

/** The whole list, each write with its account. */
export const forDevice = (): KeptWrite[] => [
  // The desktop's main process has what other windows left already, and joins what it is given by its path.
  ...[
    // One entry for each row, as the page reads it at its start: what was typed since over what was refused.
    ...(hostRef.desktop || !toNotice.length
      ? unsent
      : [...toNotice.map((x) => x.w), ...unsent].reduce<UnsentWrite[]>(merged, [])),
    ...(hostRef.desktop ? [] : leftNotes),
  ].map((w) => (account ? { ...w, by: account } : w)),
  ...others,
];

/** The last list did not fit on the device (a browser with no room left, task 267), and whether that is said. */
export let noRoom = false;
/** The list on the device: at once where the host can (the desktop's main process, a browser's localStorage). */
export function keepUnsent() {
  if (!unsent.length && !others.length && !unsentKept) return;
  const list = forDevice();
  const text = JSON.stringify(list);
  if (hostRef.keepUnsent) {
    noRoom = hostRef.keepUnsent(text) === false;
  } else if (list.length) void store.write(UNSENT_FILE, text).catch(() => undefined);
  else void store.remove(UNSENT_FILE).catch(() => undefined);
  unsentKept = unsent.length + leftNotes.length + toNotice.length > 0;
  hostRef.embed?.waits?.(unsentKept);
  sayWaiting();
  keptAt = Date.now();
  keptN++;
  keptThen = unsent;
  for (const w of unsent) seen.add(keyOf(w));
}

/**
 * What the page settled itself (refused, held in the notice, let go of), out of the desktop's list, which joins the
 * ones its windows keep and only takes out by itself what the server took (unsent.cjs). `at`: when it was sent; with
 * none, all of each, whatever hour its device had then (a clock put back would leave it there).
 */
export function letGo(list: readonly UnsentWrite[], at?: number) {
  const until = (w: UnsentWrite) => at ?? Math.max(w.at, Date.now());
  if (hostRef.desktop && list.length)
    hostRef.keepUnsent?.(JSON.stringify(list.map((w) => ({ ...w, at: until(w), dropped: true }))));
}

/**
 * The last write sent of each field (`<path> <field>`), by its turn: a refusal of an older one, whose answer came
 * late, says nothing of the value it has now.
 */
export const lastSent = new Map<string, number>();

/** Why the server did not take a row made or deleted here, to be said with it. */
export function whyRefused(e: unknown): Refused {
  if (!(e instanceof ApiError)) return { code: "" };
  const { type, collection, purged } = (e.body ?? {}) as Record<string, unknown>;
  return {
    code: purged === true ? "purged" : e.code,
    ...(typeof type === "string" ? { type } : {}),
    ...(typeof collection === "string" ? { collection } : {}),
  };
}

/** The list of what was made here is another (`was`, before). */
function madeChanged(was: readonly MadeEntry[]) {
  for (const e of was)
    if (e.kind === "new-row" && !madeHere.row(e.id) && noteMade.has(e.id))
      // It went to the server with this text, from here, another window or the app: what is written now is made on it.
      noteIs(e.id, e.body);
  sayWaiting();
}

/** What waits to be sent, for the bar and its list. */
export function sayWaiting() {
  const { waits } = get();
  if (waits.unsent !== unsent || waits.made !== madeHere.entries)
    set({ waits: { unsent, made: madeHere.entries } });
}

/** The cells of the notice on the device, so a window closed or loaded again before the person decides has them. */
export const HELD_FILE = "held-cells.json";
/** `job` with no other window doing its own of that name at the same time. */
export function alone<T>(name: string, job: () => Promise<T>): Promise<T> {
  // The types of the lib say it gives back what `job` does.
  const locked = (navigator as Partial<Navigator>).locks?.request(name, job);
  return (locked as Promise<T> | undefined) ?? job();
}

/**
 * Rows as the server gave them, with what was typed here and has not reached it, and without those deleted here. All of
 * collection `type`: with those made here in it and in the ones inside it.
 */
export const withTyped = (got: DataRow[], type?: string) => {
  const rows = madeHere.over(got, type === undefined ? [] : withDaughters(type));
  return unsent.length ? rows.map((r) => overRow(r, unsent)) : rows;
};
/** A collection and those inside it, at any depth. */
function withDaughters(type: string): string[] {
  const all = get().dataTypes ?? [];
  const out = [type];
  for (const id of out)
    for (const d of all) if (d.parent === id && !out.includes(d.id)) out.push(d.id);
  return out;
}
export const notAway = (id: string) => {
  const held = get().held.filter((h) => h.kind === "cell" || !h.away || h.id !== id);
  if (held.length !== get().held.length) set({ held });
};

/** The pages' list with the names typed here that have not reached the server, the one being typed too. */
export const pagesOver = <P extends PageInfo>(list: P[]): P[] => {
  const typed = new Map(
    unsent.flatMap((w) =>
      w.kind === "page" && w.patch.title !== undefined ? [[w.id, w.patch.title] as const] : [],
    ),
  );
  if (pending?.patch.title !== undefined) typed.set(pending.id, pending.patch.title);
  return typed.size ? list.map((p) => ({ ...p, title: typed.get(p.id) ?? p.title })) : list;
};

export let resending = false;
export const setResending = (to: typeof resending) => {
  resending = to;
};
