import { randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { isDeepStrictEqual } from "node:util";
import {
  ancestors,
  type FieldDef,
  type Schema,
  type SchemaOp,
  type TypeId,
  type Value,
} from "@boni/entities";
import { StoreError } from "./errors.ts";
import { LEVELS, type Level, least, type PartLevel, reaches } from "./levels.ts";
import { type ObservationStore, seriesOf } from "./observations.ts";
import { type Limits, openParts, type Part, seenBy, TEXT } from "./parts.ts";
import type { AiLevel, OpMeta, UserStore } from "./store.ts";

/**
 * Who reaches what (docs/datos.md §4.5 and §6.4, phase D4): the actors, one row each, and the permissions, each
 * (actor, collection, level). The owner sets them from a personal device; no tool of a model can.
 *
 * A row may also be of one part of a collection (parts.ts, §6.6): a field, or the records a filter matches.
 *
 * What the models see (`ai_access`, `ai_rules`, `zones`) stays where it was, so a server from before goes on reading
 * and writing it; the view `permissions` gives it with the rest as one list, as the actor `models`. What is written in
 * `grants` can only lower: an actor with no row of its own reaches what it reached before there were rows.
 */

export type ActorKind =
  | "person"
  | "guest"
  | "assistant"
  | "automation"
  | "extension"
  | "connection"
  | "system";
export interface ActorRow {
  /** `user`, `user:<device>`, `account:<n>`, `mcp:<device>`, `automation:<id>`, `extension:<id>`, `connector`, `agent`… */
  id: string;
  kind: ActorKind;
  /** Null until somebody gives it (`nameActor`); an automation's and an extension's are kept after they are deleted. */
  name: string | null;
  /** The person it acts for; null for the person, and for another account's, who acts for nobody here. */
  owner: string | null;
}
/** What another account's person can be let do in a collection: neither its columns nor sharing it. */
export const SHARE_LEVELS = ["read", "propose", "write"] as const satisfies readonly Level[];
export type ShareLevel = (typeof SHARE_LEVELS)[number];
/**
 * A collection shared with another account's person (docs/datos.md §12.3, DT-56). The rule is the other way round than
 * for the rest: with no row there is nothing, and with one, only this collection (none inside it) and the fields named.
 */
export interface Share {
  actor: string;
  type: TypeId;
  level: ShareLevel;
  /** The fields they see (`$body`: its text). One that is not here is hidden, so a column made later is too. */
  fields: string[];
  /** Another each time it is shared or changed: kept outside this store too, it tells an old copy of it from what it says now. */
  key: string;
  at: number;
}
/** What the owner set for one actor in one collection, or in one series (`seriesScope`: `series:<id>`). */
export interface Grant {
  actor: string;
  type: TypeId;
  level: Level;
  at: number;
}
/** One line of the one list: with `field` and `filter` null, the whole collection; `locked` needs an unlock to open. */
export interface Permission {
  actor: string;
  type: TypeId;
  /** One field of it alone (`$body`: its text), and `filter`, some of its records alone. */
  field: string | null;
  filter: unknown[] | null;
  level: Level;
  locked: boolean;
}

/** The models as one actor: what `aiAccess` and `aiRules` say of them. */
export const MODELS = "models";
/** The mailbox's connection, as `ops.actor` has always named it. */
export const CONNECTION = "connector";
const PERSON = "user";

const KIND_BY_PREFIX: readonly (readonly [string, ActorKind])[] = [
  ["user:", "person"],
  ["account:", "guest"],
  ["mcp:", "assistant"],
  ["automation:", "automation"],
  ["extension:", "extension"],
];
/** What sort of actor an id is. */
export function kindOf(id: string): ActorKind {
  if (id === PERSON) return "person";
  if (id === "agent" || id === MODELS) return "assistant";
  if (id === CONNECTION) return "connection";
  return KIND_BY_PREFIX.find(([p]) => id.startsWith(p))?.[1] ?? "system";
}
/** The person of another account of this server, as an actor of the store of who shares with them. */
export const guestActor = (account: number): string => `account:${account}`;
/** The columns that say nothing outside their store: a record of another collection, a file. */
const STAYS: ReadonlySet<string> = new Set(["relation", "file"]);
/** Whether a column can be shown to another account's person; one in the trash, or kept but not shown, cannot. */
export const canShow = (f: Pick<FieldDef, "type" | "archived" | "hidden">): boolean =>
  !f.archived && !f.hidden && !STAYS.has(f.type);
/** The kinds the owner can limit collection by collection; the models have their own levels (`setAiAccess`). */
const LIMITED: ReadonlySet<ActorKind> = new Set([
  "assistant",
  "automation",
  "extension",
  "connection",
]);
export const canLimit = (id: string): boolean =>
  id !== "agent" && id !== MODELS && LIMITED.has(kindOf(id));

/**
 * The actor of a change (DT-19): its automation when its run is one's, else who the audit says. An extension's
 * functions are one actor, and so are the models Boni's own assistant calls.
 */
export function actorOf(o: {
  actor: string;
  device?: string | null;
  by?: string | null;
  automation?: string | null;
}): string {
  if (o.automation) return `automation:${o.automation}`;
  const by = o.by ?? (o.actor === "user" ? `user:${o.device ?? "?"}` : o.actor);
  if (by.startsWith("extension:")) return by.split("/")[0] as string;
  return by.startsWith("model:") ? "agent" : by;
}

/** Its migration. It may run again on a database that has it: a test rewinds the version. */
export function accessMigration(db: DatabaseSync): void {
  db.exec(`CREATE TABLE IF NOT EXISTS actors (
     id TEXT PRIMARY KEY, kind TEXT NOT NULL, name TEXT, owner TEXT
   ) WITHOUT ROWID;
   CREATE TABLE IF NOT EXISTS grants (
     actor TEXT NOT NULL, type TEXT NOT NULL,
     level TEXT NOT NULL CHECK (level IN ('none', 'know', 'read', 'propose', 'write', 'admin')),
     at INTEGER NOT NULL, by TEXT NOT NULL,
     PRIMARY KEY (actor, type)
   ) WITHOUT ROWID;
   DROP VIEW IF EXISTS permissions;
   CREATE VIEW permissions AS
     SELECT 'models' AS actor, type, NULL AS filter,
       CASE level WHEN 'visible' THEN 'admin' WHEN 'opaque' THEN 'know' ELSE 'none' END AS level,
       level = 'private' AS locked FROM ai_access
     UNION ALL SELECT 'models', type, filter,
       CASE level WHEN 'visible' THEN 'admin' WHEN 'opaque' THEN 'know' ELSE 'none' END,
       level = 'private' FROM ai_rules
     UNION ALL SELECT actor, type, NULL, level, 0 FROM grants;`);
}

/** Which fields of a shared collection its guest sees, and which of the times it was shared this is. It may run again, as the one above. */
export function shareMigration(db: DatabaseSync): void {
  const has = db.prepare("SELECT 1 FROM pragma_table_info('grants') WHERE name = 'shown'").get();
  if (!has)
    db.exec("ALTER TABLE grants ADD COLUMN shown TEXT; ALTER TABLE grants ADD COLUMN key TEXT;");
}

/** Where a store somebody limited has keeps the whole one it is over (`wholeOf`). */
const WHOLE = Symbol("whole");
/** The owner's own store, of one `access.as` gave; itself, when it is that one. For code that decides, never to show. */
export const wholeOf = (store: UserStore): UserStore =>
  (store as UserStore & { [WHOLE]?: UserStore })[WHOLE] ?? store;
const HIDES = Symbol("hides");
/** Whether the owner keeps some collection, field or record from whom `access.as` gave this store to; as it is now. */
export const hidesSome = (store: UserStore): boolean =>
  (store as UserStore & { [HIDES]?: () => boolean })[HIDES]?.() ?? false;

export interface Access {
  /** Every actor there has been, by id; one that a server from before wrote as is there too (DT-19). */
  actors(): ActorRow[];
  /** Gives an actor its name (its row, too, when it has written nothing yet); null leaves the one it has. */
  nameActor(id: string, name: string | null): void;
  /** The name an actor was given (`nameActor`); null while it has none. */
  nameOf(id: string): string | null;
  /** The actor each operation cites, by its number. */
  actorsOf(seqs: readonly number[]): Map<number, string>;
  /** Every permission in one list (DT-20): what the models see, whole and by parts, and what each actor was given. */
  permissions(): Permission[];
  /** What the owner set, one row for each actor and collection, without what the models see nor what he shares. */
  grants(): Grant[];
  /** The collections shared with other accounts' people, one row for each person and collection. */
  shares(): Share[];
  /** Shares a collection with a guest (`guestActor`), as it says from now on, and gives its `key`; null, no more. */
  share(
    actor: string,
    type: TypeId,
    how: { level: ShareLevel; fields: readonly string[] } | null,
    by: string,
  ): string | null;
  /** Sets an actor's level in a collection; null, or `admin`, takes its row away: it reaches what it did before. */
  setGrant(actor: string, type: TypeId, level: Level | null, by: string): void;
  /** The parts of collections the owner limited, one row for each actor and part (parts.ts, §6.6). */
  parts(): Part[];
  /**
   * Limits a part for an actor: a new one, or (`id`, or the same field) one there is. A part only lowers: the least of
   * it and the collection's own level holds. Gives its id.
   */
  setPart(
    part: { id?: string; actor: string; type: TypeId; level: PartLevel } & (
      | { field: string; filter?: null }
      | { filter: unknown[]; field?: null; kinds?: Part["kinds"] }
    ),
    by: string,
  ): string;
  removePart(id: string): void;
  /** What these actors are let do in the parts of a collection; null when none is limited for them. */
  limits(actors: readonly string[], type: TypeId): Limits | null;
  /**
   * The level these actors have to make one change: the collection's (`granted`) and, of its parts, the records it
   * touches, as they are and as it leaves them, and the fields it writes. Without `id`, a new record.
   */
  reach(
    actors: readonly string[],
    type: TypeId,
    change: { id?: string; writes?: Readonly<Record<string, unknown>> },
  ): Level;
  /** What the owner set for one actor, whole and by parts, set for another too (a copy of an automation). */
  copyGrants(from: string, to: string, by: string): void;
  /** What holds in one collection made to hold in another too, for everyone, the models included: only closes. */
  carry(from: TypeId, to: TypeId, by: string): void;
  /** What holds in one field made to hold in another of the collection that takes its values. */
  carryField(type: TypeId, from: string, to: string, by: string): void;
  /**
   * The level several actors have together in a collection, the least of theirs (DT-21: an automation, and those that
   * called it), each one's own or that of a collection above it, the most closed (A-06). For an assistant, the
   * models' level is its ceiling.
   */
  level(actors: readonly string[], type: TypeId): Level;
  /**
   * The same, of their own rows alone: what the owner set for them, whatever the models see. Whoever has a part of it
   * limited does not change its columns: `write` at most.
   */
  granted(actors: readonly string[], type: TypeId): Level;
  /** Whether any of these actors has a row of its own: without one there is nothing to look at. */
  limited(actors: readonly string[]): boolean;
  /**
   * The store as these actors have it (DT-22): `aiAccess` and `aiFloor` at least as closed as their own levels, so all
   * that is asked «may a model see this?» (a list, a search, a title, a sum) answers for them; and without the fields
   * and the records hidden from them (`seenBy`), as if they were not there, for whoever reads it. The same store when
   * nothing was set for them. What the code keeps for each store (its caches, its turns) is of the store itself.
   * `over`: a store already seen so by somebody, or by the models, whose limits hold too.
   */
  as(actors: readonly string[], over?: UserStore): UserStore;
}

/** The models' level an actor's level is at least as closed as; null when it closes nothing. */
const asAi = (level: Level): AiLevel | null =>
  level === "none" ? "restricted" : level === "know" ? "opaque" : null;
/** What a level of the models lets them do; theirs change columns too. */
const fromAi = (level: AiLevel | undefined): Level =>
  level === undefined || level === "visible" ? "admin" : level === "opaque" ? "know" : "none";
const CLOSED: Record<AiLevel, number> = { visible: 0, opaque: 1, restricted: 2, private: 3 };

/** Up to which operation the actors were looked at: one a server from before wrote has no row until then. */
const SEEN = "actors/upTo";

export function openAccess(
  db: DatabaseSync,
  o: {
    now: () => number;
    tx: <T>(fn: () => T) => T;
    schema: () => Schema;
    readOnly: boolean;
    store: () => UserStore;
    observations: ObservationStore;
  },
) {
  const known = new Set<string>();
  const put = db.prepare(
    "INSERT INTO actors (id, kind, name, owner) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO NOTHING",
  );
  const add = (id: string) => {
    if (known.has(id)) return;
    const kind = kindOf(id);
    put.run(id, kind, null, id === PERSON || kind === "guest" ? null : PERSON);
    known.add(id);
  };
  const automationOf = db.prepare("SELECT automation FROM automation_runs WHERE id = ?");
  const acting = (meta: OpMeta): string =>
    actorOf({
      ...meta,
      automation: meta.run
        ? (automationOf.get(meta.run) as { automation: string } | undefined)?.automation
        : null,
    });

  /** The rows of who wrote while a server from before served, or before there were rows. */
  function catchUp(): void {
    if (o.readOnly) return;
    const upTo = Number(
      (
        db.prepare("SELECT value FROM settings WHERE key = ?").get(SEEN) as
          | { value: string }
          | undefined
      )?.value ?? 0,
    );
    const last = Number(
      (db.prepare("SELECT max(seq) AS n FROM ops").get() as { n: number }).n ?? 0,
    );
    if (last <= upTo) return;
    o.tx(() => {
      add(PERSON);
      const rows = db
        .prepare(
          `SELECT DISTINCT o.actor AS actor, o.device AS device, o.by AS by, r.automation AS automation
             FROM ops o LEFT JOIN automation_runs r ON r.id = o.run WHERE o.seq > ?`,
        )
        .all(upTo) as { actor: string; device: string; by: string; automation: string }[];
      for (const r of rows) add(actorOf(r));
      db.prepare(
        "INSERT INTO settings (key, value, updated) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated = excluded.updated",
      ).run(SEEN, String(last), o.now());
    });
  }

  const sharedWith = db.prepare(
    "SELECT actor, type, level, shown, key, at FROM grants WHERE actor = ? ORDER BY type",
  );
  const shareOf = (r: unknown): Share => {
    const { shown, ...g } = r as Omit<Share, "fields"> & { shown: string | null };
    return {
      ...g,
      key: g.key ?? "",
      fields: shown === null ? [] : (JSON.parse(shown) as string[]),
    };
  };
  const isGuest = (actor: string) => kindOf(actor) === "guest";
  const sharesOf = (actor: string): Share[] => sharedWith.all(actor).map(shareOf);
  /** What of a shared collection its guest does not see, as parts of it at «nada»: all that was not named. */
  const unshown = (actor: string): Part[] => {
    if (!isGuest(actor)) return [];
    const { types } = o.schema();
    return sharesOf(actor).flatMap(({ type, fields, at }) => {
      const def = types[type];
      const gone = (def?.fields ?? []).filter((f) => !canShow(f) || !fields.includes(f.id));
      return [...gone.map((f) => f.id), ...(fields.includes(TEXT) ? [] : [TEXT])].map((field) => ({
        ...{ id: `${actor} ${type} ${field}`, actor, type, field, filter: null, kinds: null },
        ...{ level: "none" as const, at, own: true as const },
      }));
    });
  };
  const parts = openParts(db, {
    now: o.now,
    schema: o.schema,
    zone: () => o.store().zone,
    also: unshown,
  });
  const some = db.prepare("SELECT 1 FROM grants LIMIT 1");
  const nameOf = db.prepare("SELECT name FROM actors WHERE id = ?");
  const ofActor = db.prepare("SELECT type, level FROM grants WHERE actor = ?");
  /** An actor's own level in a collection: its row there or in one above, the most closed. */
  const own = (actor: string): ((type: TypeId) => Level) => {
    if (isGuest(actor)) {
      const shares = new Map(sharesOf(actor).map((x) => [x.type, x]));
      return (type) => {
        const [x, def] = [shares.get(type), o.schema().types[type]];
        // Its title may be another column since, one that was not shown to them.
        return x && def && !def.archived && x.fields.includes(def.titleField) ? x.level : "none";
      };
    }
    const rows = new Map(
      (ofActor.all(actor) as { type: string; level: Level }[]).map((r) => [r.type, r.level]),
    );
    const held = parts.of([actor]).length > 0;
    if (!rows.size && !held) return () => "admin";
    const s = o.schema();
    // The mail's own columns are code's, which adds the ones a new version brings: parts take nothing of that.
    const shapes = actor === CONNECTION;
    return (type) =>
      least(
        ...[type, ...ancestors(s, type)].flatMap((t) => rows.get(t) ?? []),
        ...(held && !shapes && parts.touch(actor, type) ? (["write"] as const) : []),
      );
  };
  const mustLimit = (actor: string) => {
    if (!canLimit(actor))
      throw new StoreError("invalid", `"${actor}" has no permissions of its own`);
  };

  const api: Access = {
    actors() {
      catchUp();
      const names = new Map(
        (
          db.prepare("SELECT id, name FROM automation_drafts").all() as {
            id: string;
            name: string;
          }[]
        ).map((r) => [`automation:${r.id}`, r.name]),
      );
      return (
        db.prepare("SELECT id, kind, name, owner FROM actors ORDER BY id").all() as unknown[]
      ).map((r) => {
        const row = { ...(r as ActorRow) };
        return { ...row, name: names.get(row.id) ?? row.name };
      });
    },
    nameActor(id, name) {
      const was = db.prepare("SELECT name FROM actors WHERE id = ?").get(id) as
        | { name: string | null }
        | undefined;
      if (was && (name === null || was.name === name)) return;
      o.tx(() => {
        add(id);
        if (name !== null)
          db.prepare("UPDATE actors SET name = ? WHERE id = ? AND name IS NOT ?").run(
            name,
            id,
            name,
          );
      });
    },
    nameOf: (id) => (nameOf.get(id) as { name: string | null } | undefined)?.name ?? null,
    actorsOf(seqs) {
      const q = db.prepare(
        `SELECT o.actor AS actor, o.device AS device, o.by AS by, r.automation AS automation
           FROM ops o LEFT JOIN automation_runs r ON r.id = o.run WHERE o.seq = ?`,
      );
      return new Map(
        seqs.flatMap((seq) => {
          const r = q.get(seq) as Parameters<typeof actorOf>[0] | undefined;
          return r ? [[seq, actorOf(r)] as const] : [];
        }),
      );
    },
    permissions: () =>
      (
        db
          .prepare(
            "SELECT actor, type, field, filter, level, locked FROM permissions ORDER BY type, actor",
          )
          .all() as {
          actor: string;
          type: string;
          field: string | null;
          filter: string | null;
          level: Level;
          locked: number;
        }[]
      ).map((r) => ({
        actor: r.actor,
        type: r.type,
        field: r.field,
        filter: r.filter === null ? null : (JSON.parse(r.filter) as unknown[]),
        level: r.level,
        locked: r.locked === 1,
      })),
    grants: () =>
      (
        db
          .prepare("SELECT actor, type, level, at FROM grants ORDER BY type, actor")
          .all() as unknown[]
      )
        .map((r) => ({ ...(r as Grant) }))
        .filter((g) => !isGuest(g.actor)),
    shares: () =>
      db
        .prepare("SELECT actor, type, level, shown, key, at FROM grants ORDER BY type, actor")
        .all()
        .map(shareOf)
        .filter((g) => isGuest(g.actor)),
    share(actor, type, how, by) {
      if (!isGuest(actor)) throw new StoreError("invalid", `"${actor}" is not another account`);
      return o.tx(() => {
        if (!how) {
          db.prepare("DELETE FROM grants WHERE actor = ? AND type = ?").run(actor, type);
          return null;
        }
        const t = o.schema().types[type];
        if (!t || t.archived) throw new StoreError("not-found", `no type ${type}`);
        if (t.system) throw new StoreError("invalid", `"${type}" is one of Boni's own types`);
        if (!(SHARE_LEVELS as readonly string[]).includes(how.level))
          throw new StoreError("invalid", `bad level ${how.level}`);
        const can = new Set([TEXT, ...t.fields.filter(canShow).map((f) => f.id)]);
        const wrong = how.fields.find((f) => !can.has(f));
        if (wrong !== undefined) throw new StoreError("invalid", `"${wrong}" cannot be shown`);
        // Without its title a record is nothing to show.
        const fields = [...new Set([t.titleField, ...how.fields])];
        const key = randomBytes(12).toString("base64url");
        add(actor);
        db.prepare(
          "INSERT INTO grants (actor, type, level, at, by, shown, key) VALUES (?, ?, ?, ?, ?, ?, ?) " +
            "ON CONFLICT (actor, type) DO UPDATE SET level = excluded.level, at = excluded.at, by = excluded.by, " +
            "shown = excluded.shown, key = excluded.key",
        ).run(actor, type, how.level, o.now(), by, JSON.stringify(fields), key);
        return key;
      });
    },
    setGrant(actor, type, level, by) {
      mustLimit(actor);
      if (level !== null && !LEVELS.includes(level))
        throw new StoreError("invalid", `bad level ${level}`);
      o.tx(() => {
        const t = o.schema().types[type];
        const series = seriesOf(type);
        if (series === null ? !t : !o.observations.one(series))
          throw new StoreError("not-found", `no type ${type}`);
        if (t?.system) throw new StoreError("invalid", `"${type}" is one of Boni's own types`);
        add(actor);
        if (level === null || level === "admin")
          db.prepare("DELETE FROM grants WHERE actor = ? AND type = ?").run(actor, type);
        else
          db.prepare(
            "INSERT INTO grants (actor, type, level, at, by) VALUES (?, ?, ?, ?, ?) " +
              "ON CONFLICT (actor, type) DO UPDATE SET level = excluded.level, at = excluded.at, by = excluded.by",
          ).run(actor, type, level, o.now(), by);
      });
    },
    parts: parts.list,
    setPart(part, by) {
      mustLimit(part.actor);
      return o.tx(() => {
        const id = parts.set(
          { ...part, field: part.field ?? null, filter: part.filter ?? null },
          by,
        );
        add(part.actor);
        return id;
      });
    },
    removePart: (id) => o.tx(() => parts.remove(id)),
    limits: (actors, type) => parts.moment(actors)(type),
    reach(actors, type, { id, writes = {} }) {
      const whole = api.granted(actors, type);
      const limits = api.limits(actors, type);
      if (!limits) return whole;
      const before = id === undefined ? null : (o.store().get(id, { body: false })?.entity ?? null);
      const after = { values: { ...before?.values, ...(writes as Record<string, Value>) } };
      return least(whole, limits.change({ before, after, fields: Object.keys(writes) }));
    },
    copyGrants(from, to, by) {
      for (const g of api.grants())
        if (g.actor === from) api.setGrant(to, g.type, least(g.level, own(to)(g.type)), by);
      o.tx(() => {
        for (const t of new Set(parts.of([from]).map((p) => p.type)))
          parts.carry(t, t, by, { from, to });
      });
    },
    carry(from, to, by) {
      o.tx(() => {
        for (const g of api.grants())
          if (g.type === from) {
            const had = ofActor.all(g.actor) as { type: string; level: Level }[];
            const level = least(g.level, had.find((r) => r.type === to)?.level ?? "admin");
            api.setGrant(g.actor, to, level, by);
          }
        parts.carry(from, to, by);
      });
    },
    carryField: (type, from, to, by) => o.tx(() => parts.carryField(type, from, to, by)),
    limited: (actors) =>
      actors.some(isGuest) ||
      (some.get() !== undefined && actors.some((a) => ofActor.get(a) !== undefined)) ||
      parts.of(actors).length > 0,
    granted: (actors, type) => least(...actors.map((a) => own(a)(type))),
    level(actors, type) {
      const series = seriesOf(type);
      const ceiling = !actors.some((a) => kindOf(a) === "assistant")
        ? "admin"
        : fromAi(
            series === null
              ? o.store().aiAccess()[type]
              : (o.observations.one(series)?.ai ?? "restricted"),
          );
      return least(ceiling, api.granted(actors, type));
    },
    as(actors, over) {
      const store = over ?? o.store();
      if (!api.limited(actors)) return store;
      /** Read at each call, as the models' levels are: a change applies at once. */
      const floor = (): Record<TypeId, AiLevel> => {
        const at = actors.map(own);
        const under = store.aiFloor();
        return Object.fromEntries(
          Object.keys(o.schema().types).flatMap((t) => {
            const l = asAi(least(...at.map((level) => level(t))));
            const was = under[t];
            const both = l && was ? (CLOSED[l] > CLOSED[was] ? l : was) : (l ?? was);
            return both ? [[t, both]] : [];
          }),
        );
      };
      const seen: Partial<UserStore> = {
        aiFloor: floor,
        aiAccess() {
          const out = store.aiAccess();
          for (const [t, l] of Object.entries(floor()))
            if (CLOSED[l] > CLOSED[out[t] ?? "visible"]) out[t] = l;
          return out;
        },
      };
      return Object.assign(
        Object.create(store) as UserStore,
        parts.of(actors).length ? seenBy(store, () => parts.moment(actors)) : {},
        seen,
        {
          [WHOLE]: o.store(),
          [HIDES]: () =>
            hidesSome(store) ||
            parts.of(actors).some((p) => p.level === "none") ||
            Object.keys(o.schema().types).some((t) => actors.some((a) => asAi(own(a)(t)))),
        },
      );
    },
  };

  return {
    api,
    /** The row of who makes a change, before it is logged. */
    cite(meta: OpMeta): void {
      add(acting(meta));
    },
    /**
     * The floor under every write (DT-20, DT-21), whatever the code above decided: what an actor may not do is not
     * done. What the owner accepted (`accepted`) is his; so is what he does by hand, which has no rows.
     */
    guard(meta: OpMeta, type: TypeId, need: Level, change?: Parameters<Limits["change"]>[0]): void {
      if (meta.accepted) return;
      const actor = acting(meta);
      const limits = change && parts.moment([actor])(type);
      if (!reaches(least(own(actor)(type), limits ? limits.change(change) : "admin"), need))
        throw new StoreError("forbidden", `${actor} may not ${need} in "${type}"`);
    },
    /** A record moved to another collection leaves none of its parts behind (`guard` for the two of them). */
    guardMove(meta: OpMeta, from: TypeId, to: TypeId): void {
      if (meta.accepted) return;
      const actor = acting(meta);
      if (!parts.kept(actor, from, to))
        throw new StoreError("forbidden", `${actor} may not move this out of "${from}"`);
    },
    /**
     * After a change of the collections (`prev`: as they were): what a guest was shown is these columns and this
     * collection, not whatever is called the same later, for both ids come from names. One gone takes its share with
     * it. A column that changed its id is followed; one that went, that is defined in another collection now, or that is
     * of a kind that cannot be shown is no longer among them, though it is of another again: its values are others (a
     * link made text says another record's title). The title stays wherever it is defined: it is the record's name.
     */
    reshaped(prev: Schema, op: SchemaOp): void {
      if (some.get() === undefined) return;
      const { types } = o.schema();
      for (const x of api.shares()) {
        const [had, def] = [prev.types[x.type], types[x.type]];
        if (!def) {
          db.prepare("DELETE FROM grants WHERE actor = ? AND type = ?").run(x.actor, x.type);
          continue;
        }
        const fields = x.fields.flatMap((id) => {
          if (id === TEXT) return id;
          const was = had?.fields.find((f) => f.id === id);
          const at = was?.from ?? x.type;
          const now = op.op === "set_field_id" && op.field === id && op.type === at ? op.to : id;
          const is = def.fields.find((f) => f.id === now);
          if (!was || !is || STAYS.has(is.type)) return [];
          const title = was.id === had?.titleField && now === def.titleField;
          return title || (is.from ?? x.type) === at ? now : [];
        });
        if (isDeepStrictEqual(fields, x.fields)) continue;
        db.prepare("UPDATE grants SET shown = ? WHERE actor = ? AND type = ?").run(
          JSON.stringify(fields),
          x.actor,
          x.type,
        );
      }
    },
    /** A transaction taken back may have taken an actor's row with it. */
    forget: () => known.clear(),
  };
}
