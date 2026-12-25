import type { DatabaseSync } from "node:sqlite";
import { ancestors, type Schema, type TypeId } from "@boni/entities";
import { StoreError } from "./errors.ts";
import { type ObservationStore, seriesOf } from "./observations.ts";
import type { AiLevel, OpMeta, UserStore } from "./store.ts";

/**
 * Who reaches what (docs/datos.md §4.5 and §6.4, phase D4): the actors, one row each, and the permissions, each
 * (actor, collection, level). The owner sets them from a personal device; no tool of a model can.
 *
 * What the models see (`ai_access`, `ai_rules`, `zones`) stays where it was, so a server from before goes on reading
 * and writing it; the view `permissions` gives it with the rest as one list, as the actor `models`. What is written in
 * `grants` can only lower: an actor with no row of its own reaches what it reached before there were rows.
 */

/** From nothing to everything; each one can do what those before it can. */
export const LEVELS = ["none", "know", "read", "propose", "write", "admin"] as const;
export type Level = (typeof LEVELS)[number];
const RANK = Object.fromEntries(LEVELS.map((l, i) => [l, i])) as Record<Level, number>;
/** Whether `level` reaches `need`. */
export const reaches = (level: Level, need: Level): boolean => RANK[level] >= RANK[need];
/** The least of several levels (DT-21): with none, everything. */
export const least = (...levels: readonly Level[]): Level =>
  levels.reduce((a, b) => (RANK[b] < RANK[a] ? b : a), "admin");

export type ActorKind =
  | "person"
  | "assistant"
  | "automation"
  | "extension"
  | "connection"
  | "system";
export interface ActorRow {
  /** `user`, `user:<device>`, `mcp:<device>`, `automation:<id>`, `extension:<id>`, `connector`, `agent`, `system`… */
  id: string;
  kind: ActorKind;
  /** Null until somebody gives it (`nameActor`); an automation's and an extension's are kept after they are deleted. */
  name: string | null;
  /** The person it acts for; null for the person. */
  owner: string | null;
}
/** What the owner set for one actor in one collection, or in one series (`seriesScope`: `series:<id>`). */
export interface Grant {
  actor: string;
  type: TypeId;
  level: Level;
  at: number;
}
/** One line of the one list: `filter` null is the whole collection; `locked` needs an unlock to open. */
export interface Permission {
  actor: string;
  type: TypeId;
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

export interface Access {
  /** Every actor there has been, by id; one that a server from before wrote as is there too (DT-19). */
  actors(): ActorRow[];
  /** Gives an actor its name (its row, too, when it has written nothing yet); null leaves the one it has. */
  nameActor(id: string, name: string | null): void;
  /** The actor each operation cites, by its number. */
  actorsOf(seqs: readonly number[]): Map<number, string>;
  /** Every permission in one list (DT-20): what the models see, whole and by parts, and what each actor was given. */
  permissions(): Permission[];
  /** What the owner set, one row for each actor and collection, without what the models see. */
  grants(): Grant[];
  /** Sets an actor's level in a collection; null, or `admin`, takes its row away: it reaches what it did before. */
  setGrant(actor: string, type: TypeId, level: Level | null, by: string): void;
  /**
   * The level several actors have together in a collection, the least of theirs (DT-21: an automation, and those that
   * called it), each one's own or that of a collection above it, the most closed (A-06). For an assistant, the
   * models' level is its ceiling.
   */
  level(actors: readonly string[], type: TypeId): Level;
  /** The same, of their own rows alone: what the owner set for them, whatever the models see. */
  granted(actors: readonly string[], type: TypeId): Level;
  /** Whether any of these actors has a row of its own: without one there is nothing to look at. */
  limited(actors: readonly string[]): boolean;
  /**
   * The store as these actors have it (DT-22): `aiAccess` and `aiFloor` at least as closed as their own levels, so all
   * that is asked «may a model see this?» (a list, a search, a title, a sum) answers for them. The same store when
   * nothing was set for them. What the code keeps for each store (its caches, its turns) is of the store itself.
   */
  as(actors: readonly string[]): UserStore;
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
    put.run(id, kindOf(id), null, id === PERSON ? null : PERSON);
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

  const some = db.prepare("SELECT 1 FROM grants LIMIT 1");
  const ofActor = db.prepare("SELECT type, level FROM grants WHERE actor = ?");
  /** An actor's own level in a collection: its row there or in one above, the most closed. */
  const own = (actor: string): ((type: TypeId) => Level) => {
    const rows = new Map(
      (ofActor.all(actor) as { type: string; level: Level }[]).map((r) => [r.type, r.level]),
    );
    if (!rows.size) return () => "admin";
    const s = o.schema();
    return (type) => least(...[type, ...ancestors(s, type)].flatMap((t) => rows.get(t) ?? []));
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
            "SELECT actor, type, filter, level, locked FROM permissions ORDER BY type, actor",
          )
          .all() as {
          actor: string;
          type: string;
          filter: string | null;
          level: Level;
          locked: number;
        }[]
      ).map((r) => ({
        actor: r.actor,
        type: r.type,
        filter: r.filter === null ? null : (JSON.parse(r.filter) as unknown[]),
        level: r.level,
        locked: r.locked === 1,
      })),
    grants: () =>
      (
        db
          .prepare("SELECT actor, type, level, at FROM grants ORDER BY type, actor")
          .all() as unknown[]
      ).map((r) => ({ ...(r as Grant) })),
    setGrant(actor, type, level, by) {
      if (!canLimit(actor))
        throw new StoreError("invalid", `"${actor}" has no permissions of its own`);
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
    limited: (actors) =>
      some.get() !== undefined && actors.some((a) => ofActor.get(a) !== undefined),
    granted: (actors, type) =>
      some.get() === undefined ? "admin" : least(...actors.map((a) => own(a)(type))),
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
    as(actors) {
      const store = o.store();
      if (!api.limited(actors)) return store;
      /** Read at each call, as the models' levels are: a change applies at once. */
      const floor = (): Record<TypeId, AiLevel> => {
        const at = actors.map(own);
        return Object.fromEntries(
          Object.keys(o.schema().types).flatMap((t) => {
            const l = asAi(least(...at.map((level) => level(t))));
            return l ? [[t, l]] : [];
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
      return Object.assign(Object.create(store) as UserStore, seen);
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
    guard(meta: OpMeta, type: TypeId, need: Level): void {
      if (meta.accepted || some.get() === undefined) return;
      const actor = acting(meta);
      if (!reaches(own(actor)(type), need))
        throw new StoreError("forbidden", `${actor} may not ${need} in "${type}"`);
    },
    /** A transaction taken back may have taken an actor's row with it. */
    forget: () => known.clear(),
  };
}
