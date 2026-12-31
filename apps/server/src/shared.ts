/**
 * A collection shared with another account of this server (docs/datos.md §12.3, DT-56 and DT-57, D-139). It stays in the
 * store of who shares it, and the other account reaches it by these routes alone, at the level it was given.
 *
 * - Two keys open it, both of the same time it was shared or changed (`Share.key`): the row that says who shares what
 *   with whom (`system.db`, `sharesOf`) and the permission in the owner's store (`Access.share`). With one of them
 *   alone, one of them from an old copy, or for an account that never had it, everything here is answered as for a
 *   collection that does not exist.
 * - What a guest gets is made here field by field from the store as they have it (`access.as`), never a record as it
 *   is: a new thing of a record or of a column is not theirs until this file says so. Neither is a sign that there is
 *   more: when a record was last changed, how many changes the store has, the ids of anything else.
 * - What they write carries `external` and is theirs in the log (DT-57): no text of theirs has the owner's authority.
 *
 * Owner:  GET    /api/shares                        -> { people, shares }
 *         PUT    /api/shares/:type/:account         { level, fields, was? } -> { people, shares }
 *         DELETE /api/shares/:type/:account         -> { people, shares }
 * Guest:  GET    /api/shared                        -> { collections }
 *         GET    /api/shared/:owner/:type/rows      ?after= &mark= -> { collection, rows, total, next, mark } | { mark, same }
 *         POST   /api/shared/:owner/:type/rows      { values, body?, id? } -> { row } | { proposed }
 *         GET    /api/shared/:owner/:type/rows/:id  -> { row }, with its text when it is shown
 *         PUT    /api/shared/:owner/:type/rows/:id  { values, was, body?, bodyWas? } -> { row } | { proposed }
 *         DELETE /api/shared/:owner/:type/rows/:id  { was?, bodyWas? } -> {} | { proposed }
 *         POST   /api/shared/:owner/:type/rows/:id/restore -> { row }, of one they deleted themselves
 */
import { createHash } from "node:crypto";
import { leaf, rec, type Val } from "@boni/agent";
import {
  type Entity,
  type Label,
  label,
  MAX_LONGTEXT,
  type TypeDef,
  type Value,
} from "@boni/entities";
import {
  addShare,
  dropShare,
  keepsServer,
  listAccounts,
  type SystemDb,
  sharesOf,
} from "@boni/identity";
import {
  BODY,
  canShow,
  guestActor,
  type Level,
  reaches,
  SHARE_LEVELS,
  type Share,
  type ShareLevel,
  StoreError,
  type UserStore,
} from "@boni/store";
import { textMark } from "@boni/views";
import type { AgentHost } from "./agent.ts";
import {
  createRow,
  DataError,
  type DataWho,
  isEmptyValue,
  mustBe,
  ROW_ID,
  RowChanged,
  refusedValues,
  removeRow,
  restoreRow,
  updateRow,
  userTypes,
  writesOf,
} from "./data.ts";
import { GUEST_RUN } from "./inboxCard.ts";
import { purged } from "./trash.ts";
import { signedField } from "./typeList.ts";

/** Rows in one answer, as a table of the owner's gives them (data.ts `ROW_LIMIT`). */
const PAGE = 2000;
/** Changes of one guest waiting in the owner's Bandeja at most: what is asked of them, not a way to fill it. */
export const WAITING_MAX = 100;
/** And how long they may be in all: every look at the Bandeja reads them whole. */
export const WAITING_SIZE = 4_000_000;

export interface SharedRow {
  id: string;
  values: Record<string, Value>;
  /** Its text, only when one row is asked for and the text is shown, and its mark (`textMark`). */
  body?: string;
  bodyMark?: string;
}
export interface SharedCollection {
  owner: { id: number; name: string };
  id: string;
  name: string;
  icon?: string;
  level: ShareLevel;
  title: string;
  /** Whether the text of its records is shown. */
  text: boolean;
  /** The column whose sign says whether it was spent or earned, when it is shown: a new record asks which (D-144). */
  signed?: string;
  fields: {
    id: string;
    name: string;
    type: string;
    options?: { id: string; name: string; color?: string }[];
  }[];
}
/** What an account shares, as its owner sees it. */
export interface OwnShare {
  type: string;
  account: number;
  name: string;
  level: ShareLevel;
  /** The fields shown (`$body`, the text); one made since is not among them. */
  fields: string[];
  /** Another each time it is shared or changed, or loses a column: what a change of it was made over (`was`). */
  key: string;
}

const missing = () => new DataError("not-found");
const accountOf = (said: string | undefined): number => {
  if (!said || !/^[1-9]\d{0,9}$/.test(said)) throw missing();
  return Number(said);
};

// ------------------------------------------------------------------ the owner's side

/** Who an account can share with: every other account, for the one that keeps the server; for any other, nobody new. */
const peopleFor = (db: SystemDb, account: number) =>
  keepsServer(db, account)
    ? listAccounts(db)
        .filter((a) => a.id !== account && !a.disabled)
        .map(({ id, name }) => ({ id, name }))
    : [];

/** What tells a share from any other look at it: a column that went, though it is made again, changes it too. */
const seenKey = ({ key, fields }: Share) =>
  createHash("sha256")
    .update(JSON.stringify([key, fields]))
    .digest("base64url")
    .slice(0, 22);

export function ownShares(db: SystemDb, store: UserStore, account: number) {
  const given = new Map(store.access.shares().map((g) => [`${g.type} ${g.actor}`, g]));
  const shares = sharesOf(db, account).flatMap((s): OwnShare[] => {
    const g = s.owner === account && given.get(`${s.type} ${guestActor(s.account)}`);
    if (!g || g.key !== s.key) return [];
    const { type, level, fields } = g;
    return [{ type, account: s.account, name: s.name, level, fields, key: seenKey(g) }];
  });
  return { people: peopleFor(db, account), shares, keeps: keepsServer(db, account) };
}

export function putShare(
  db: SystemDb,
  store: UserStore,
  account: number,
  device: string,
  type: string,
  who: string | undefined,
  body: Record<string, unknown>,
): void {
  const to = accountOf(who);
  // An account that does not keep the server shares with nobody new, and is not told which numbers are somebody's.
  const { shares } = ownShares(db, store, account);
  const known = [...peopleFor(db, account), ...shares.map(byAccount)];
  const person = known.find((p) => p.id === to);
  if (!person || !userTypes(store).some((t) => t.id === type)) throw missing();
  const level = SHARE_LEVELS.find((l) => l === body.level);
  if (!level) throw new DataError("bad-level");
  const { fields } = body;
  if (!Array.isArray(fields) || !fields.every((f) => typeof f === "string"))
    throw new DataError("bad-field");
  // Chosen over what was there before another device changed it, it would show again what that one hid.
  const now = shares.find((s) => s.type === type && s.account === to)?.key ?? null;
  if (body.was !== undefined && body.was !== now) throw new DataError("changed");
  const actor = guestActor(to);
  let key: string | null;
  try {
    key = store.access.share(actor, type, { level, fields }, `user:${device}`);
  } catch (e) {
    if (e instanceof StoreError && e.code !== "broken") throw new DataError("bad-field");
    throw e;
  }
  store.access.nameActor(actor, person.name);
  // The store first: until this second key is there, nothing is open.
  addShare(db, account, type, to, key ?? "");
}
const byAccount = (s: OwnShare) => ({ id: s.account, name: s.name });

export function removeShare(
  db: SystemDb,
  store: UserStore,
  account: number,
  device: string,
  type: string,
  who: string | undefined,
): void {
  const to = accountOf(who);
  // This one closes it by itself, whatever becomes of the other.
  const was = dropShare(db, account, type, to);
  const actor = guestActor(to);
  const had = store.access.shares().some((g) => g.type === type && g.actor === actor);
  if (had) store.access.share(actor, type, null, `user:${device}`);
  if (!was && !had) throw missing();
}

// ------------------------------------------------------------------ the guest's side

interface Open {
  owner: { id: number; name: string };
  /** The owner's store, whole; and as this guest has it. */
  whole: UserStore;
  store: UserStore;
  def: TypeDef;
  share: Share;
  who: DataWho;
}

function openShared(host: AgentHost, s: ReturnType<typeof sharesOf>[number]): Open | null {
  const whole = host.store(s.owner);
  const actor = guestActor(s.account);
  const share = whole.access.shares().find((g) => g.actor === actor && g.type === s.type);
  if (!share || share.key !== s.key || !reaches(whole.access.level([actor], s.type), "read"))
    return null;
  const store = whole.access.as([actor]);
  const def = userTypes(store).find((t) => t.id === s.type);
  if (!def) return null;
  return {
    owner: { id: s.owner, name: s.ownerName },
    whole,
    store,
    def,
    share,
    who: {
      meta: { actor: "user", by: actor },
      label: guestLabel(s.account),
    },
  };
}
const guestLabel = (account: number): Label =>
  label("external", "personal", [{ kind: "account", id: String(account) }]);

const showsText = (o: Open) => o.share.fields.includes(BODY);
const shownFields = (o: Open) =>
  o.def.fields.filter((f) => canShow(f) && o.share.fields.includes(f.id));

function collectionOf(o: Open): SharedCollection {
  const { def } = o;
  const fields = shownFields(o);
  const amount = signedField(o.whole, def.id);
  return {
    owner: o.owner,
    id: def.id,
    name: def.name,
    ...(def.icon ? { icon: def.icon } : {}),
    level: o.share.level,
    title: def.titleField,
    text: showsText(o),
    ...(amount && fields.some((f) => f.id === amount) ? { signed: amount } : {}),
    fields: fields.map((f) => ({
      id: f.id,
      name: f.name,
      type: f.type,
      ...(f.options
        ? { options: f.options.map(({ id, name, color }) => ({ id, name, color })) }
        : {}),
    })),
  };
}
function rowOf(o: Open, e: Entity, text = false): SharedRow {
  const values = Object.fromEntries(
    shownFields(o).flatMap((f) => {
      const v = e.values[f.id];
      return isEmptyValue(v) ? [] : [[f.id, v as Value]];
    }),
  );
  const body = e.body ?? "";
  return {
    id: e.id,
    values,
    ...(text && showsText(o) ? { body, bodyMark: textMark(body) } : {}),
  };
}

/** Everything shared with an account, by who shares it. */
export function sharedWithMe(db: SystemDb, host: AgentHost, account: number) {
  return sharesOf(db, account)
    .filter((s) => s.account === account)
    .flatMap((s) => {
      const o = openShared(host, s);
      return o ? [collectionOf(o)] : [];
    })
    .sort((a, b) => a.name.localeCompare(b.name, "es") || a.owner.id - b.owner.id);
}

/** Another one when what `GET /api/shared` answers is; null with nothing. It says no more than that answer does. */
export function sharedMark(db: SystemDb, host: AgentHost, account: number): string | null {
  let open: SharedCollection[];
  try {
    open = sharedWithMe(db, host, account);
  } catch {
    // Another's store that does not open keeps nobody from what is their own, which this goes with.
    return null;
  }
  if (!open.length) return null;
  return createHash("sha256").update(JSON.stringify(open)).digest("base64url").slice(0, 22);
}

/** What an answer was made of, for the next one to be «the same» at no cost. The number is never told. */
const last = new WeakMap<UserStore, Map<string, { of: string; mark: string }>>();

function rowsOf(o: Open, after: string | null, mark: string | null) {
  const of = JSON.stringify([o.whole.version(), o.share]);
  const key = `${o.who.meta.by} ${o.def.id}`;
  const known = last.get(o.whole) ?? new Map<string, { of: string; mark: string }>();
  last.set(o.whole, known);
  const had = known.get(key);
  if (!after && mark && had?.of === of && had.mark === mark) return { mark, same: true as const };
  // The newest first by when they were made: when one was last changed would tell of a change in what is hidden.
  const all = o.store
    .entities(o.def.id, { body: false })
    .filter((e) => e.type === o.def.id && e.deleted === undefined)
    .sort((a, b) => b.created - a.created || (a.id < b.id ? 1 : -1));
  const cut = /^(\d+),(.+)$/.exec(after ?? "");
  const at = cut && { created: Number(cut[1]), id: cut[2] as string };
  const left = at
    ? all.filter((e) => e.created < at.created || (e.created === at.created && e.id < at.id))
    : all;
  const page = left.slice(0, PAGE);
  const end = page.at(-1);
  const said = {
    collection: collectionOf(o),
    rows: page.map((e) => rowOf(o, e)),
    total: all.length,
    next: end && left.length > page.length ? `${end.created},${end.id}` : null,
  };
  if (after) return { ...said, mark: null };
  // Of every row there is, not of this page's alone: a change further down is one too.
  const whole = createHash("sha256").update(JSON.stringify([said.collection, said.total]));
  for (const e of all) whole.update(JSON.stringify(rowOf(o, e)));
  const now = whole.digest("base64url").slice(0, 22);
  known.set(key, { of, mark: now });
  return mark === now ? { mark, same: true as const } : { ...said, mark: now };
}

/** A row of the shared collection itself, not of one inside it, as this guest has it. */
function rowIn(o: Open, id: string, deleted = false): Entity {
  const e = o.store.get(id)?.entity;
  if (!e || e.type !== o.def.id || (e.deleted !== undefined) !== deleted) throw missing();
  return e;
}

/**
 * The id a record is made under, of the one the guest's device sent it with: theirs again each time it is sent, never
 * the one of a record there is, and so nothing is told of an id by asking with it.
 */
function idFor(o: Open, sent: string, again: number): string {
  const of = [o.who.meta.by, o.def.id, sent, again];
  const hash = createHash("sha256").update(JSON.stringify(of)).digest();
  const rest = [...hash.subarray(0, 16)].map((n) => ALPHABET[n % 32]).join("");
  return sent.slice(0, -16) + rest;
}
const ALPHABET = "0123456789abcdefghjkmnpqrstvwxyz";

/** What someone who only proposes would change, left in the owner's Bandeja, where it does nothing until he accepts. */
function propose(
  host: AgentHost,
  o: Open,
  action: "entities.create" | "entities.update" | "entities.delete",
  id: string | null,
  sent: { values?: unknown; body?: string | undefined } = {},
) {
  const { journal } = o.whole;
  const by = o.who.meta.by as string;
  const waiting = journal.waitingOf(GUEST_RUN, by);
  const size = JSON.stringify(sent).length;
  if (waiting.n >= WAITING_MAX || (waiting.n && waiting.size + size > WAITING_SIZE))
    throw new DataError("too-many", { max: WAITING_MAX });
  const l = o.who.label;
  const values: Record<string, Val> = {};
  for (const [field, w] of Object.entries(writesOf(o.store, o.def.id, sent.values ?? {}, o.who))) {
    const f = o.def.fields.find((x) => x.id === field);
    if (!f || o.store.misfit(o.def.id, field, w.value, id ?? undefined) !== null)
      throw refusedValues(o.def, { [field]: w.value });
    values[f.key] = leaf(w.value as never, w.label);
  }
  if (sent.body !== undefined) values[BODY] = leaf(sent.body, l);
  const args = {
    ...(action === "entities.create" ? { type: leaf(o.def.key, l) } : { id: leaf(id, l) }),
    ...(action === "entities.delete" ? {} : { values: rec(values, l) }),
  };
  host.proposeFor(o.owner.id, by, action, args, GUEST_RUN);
  return { proposed: true as const };
}

export interface SharedAsk {
  db: SystemDb;
  host: AgentHost;
  account: number;
  device: string;
  route: string;
  params: Readonly<Record<string, string | undefined>>;
  query: URLSearchParams;
  body: () => Promise<Record<string, unknown>>;
}

/** Answers one of the routes above, or throws a `DataError`. */
export async function sharing(a: SharedAsk): Promise<unknown> {
  const { db, host, account, params } = a;
  const type = params.type ?? "";
  if (/ \/api\/shares\b/.test(a.route)) {
    const store = host.store(account);
    if (a.route.startsWith("PUT "))
      putShare(db, store, account, a.device, type, params.account, await a.body());
    if (a.route.startsWith("DELETE "))
      removeShare(db, store, account, a.device, type, params.account);
    return ownShares(db, store, account);
  }
  if (a.route === "GET /api/shared") return { collections: sharedWithMe(db, host, account) };
  // The body first: what may be done is looked at when it is done, not when it began to arrive.
  const b = /^(POST|PUT|DELETE) .*rows(\/:id)?$/.test(a.route) ? await a.body() : {};
  const from = accountOf(params.owner);
  const row = sharesOf(db, account).find(
    (s) => s.account === account && s.owner === from && s.type === type,
  );
  const o = row && openShared(host, row);
  if (!o) throw missing();
  const id = params.id ?? "";
  if (a.route === "GET /api/shared/:owner/:type/rows")
    return rowsOf(o, a.query.get("after"), a.query.get("mark"));
  if (a.route === "GET /api/shared/:owner/:type/rows/:id")
    return { row: rowOf(o, rowIn(o, id), true) };

  const may = (need: Level) => reaches(o.share.level, need);
  if (!may("propose")) throw new DataError("read-only");
  const text = b.body;
  if (text !== undefined && typeof text !== "string") throw new DataError("bad-body");
  if (text !== undefined && !showsText(o)) throw new DataError("bad-field");
  if (text !== undefined && text.length > MAX_LONGTEXT)
    throw new DataError("too-long", { max: MAX_LONGTEXT });
  const back = (of: string) => ({ row: rowOf(o, rowIn(o, of), true) });
  /** Over what there is now and they had not seen, nothing is done: they are answered with it. */
  const unseen = <T>(change: () => T): T => {
    try {
      return change();
    } catch (e) {
      if (!(e instanceof RowChanged)) throw e;
      throw new DataError("changed", { fields: e.fields, ...back(id) });
    }
  };
  switch (a.route) {
    case "POST /api/shared/:owner/:type/rows": {
      // The answer to the first may have been lost: the same one again is the one there is, when it is theirs.
      let made: string | undefined;
      if (typeof b.id === "string" && ROW_ID.test(b.id))
        for (let again = 0; ; again++) {
          made = idFor(o, b.id, again);
          const there = o.whole.get(made, { body: false })?.entity;
          // One that was deleted, for good or not, or moved since is not theirs any more: it is made once more, and only
          // once.
          if (!there && !purged(o.whole, made)) break;
          if (there?.type === type && there.deleted === undefined) return back(made);
        }
      if (!may("write"))
        return propose(host, o, "entities.create", null, { values: b.values, body: text });
      const now = o.whole.batch(() => {
        const e = createRow(o.store, type, b.values ?? {}, o.who, made);
        if (text) updateRow(o.store, e.id, {}, o.who, text);
        return e.id;
      });
      return back(now);
    }
    case "PUT /api/shared/:owner/:type/rows/:id": {
      const e = rowIn(o, id);
      const { values, was, bodyWas } = b;
      if (!may("write")) {
        unseen(() =>
          mustBe(o.store, e, { values, was, ...(text === undefined ? {} : { bodyWas }) }),
        );
        return propose(host, o, "entities.update", id, { values, body: text });
      }
      unseen(() => updateRow(o.store, id, values, o.who, text, was, undefined, bodyWas));
      return back(id);
    }
    case "DELETE /api/shared/:owner/:type/rows/:id": {
      const e = rowIn(o, id);
      // As it was when they made it, for the undo of that: what was changed since is not deleted with it.
      const values = Object.fromEntries(Object.keys(b.was ?? {}).map((f) => [f, {}]));
      unseen(() => mustBe(o.store, e, { values, was: b.was, bodyWas: b.bodyWas }));
      if (!may("write")) return propose(host, o, "entities.delete", id);
      removeRow(o.store, id, o.who);
      return {};
    }
    case "POST /api/shared/:owner/:type/rows/:id/restore": {
      rowIn(o, id, true);
      const { seq } = o.whole.lastChange(id) ?? {};
      const by = seq === undefined ? undefined : o.whole.access.actorsOf([seq]).get(seq);
      if (!may("write") || by !== o.who.meta.by) throw missing();
      restoreRow(o.store, id, o.who);
      return back(id);
    }
  }
  throw missing();
}
