import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import type { WrappedKeys } from "@boni/store";

/**
 * The single Boni account (docs/nucleo.md, 6): one system.db for every app, with accounts (made by the
 * administrator, never by sign-up), devices with a trust level, device sessions (only the hash of a
 * token is stored) and each account's data key, wrapped. Nothing here holds a user's data: that lives
 * in the user's own store. The scrypt format and the session token hashing are the same as both old
 * servers', so their accounts and sessions move over as they are (import.ts).
 */

export type SystemDb = DatabaseSync;

export type DeviceKind = "desktop" | "phone" | "browser" | "tv" | "watch" | "speaker" | "unknown";
/** personal: confirms sensitive actions; shared: reads and proposes; ambient: speaks, never confirms. */
export type Trust = "personal" | "shared" | "ambient";
/** Where a session was opened: the full tailnet entry, the public allow-list, or moved from an old server. */
export type Listener = "tailnet" | "public" | "migrated";

export interface Account {
  id: number;
  name: string;
  /** The vault folder on the server, while collections still live there (the calendar's accounts). */
  vault: string | null;
}

/**
 * What an assistant's session may do through Boni's MCP (docs/extensiones.md §11, E3): read, write, propose
 * extensions. A session without a scope is an app's login, or a token made for all the server's routes; one that turns
 * out to be an assistant's gets every scope, and with it no other route (`assistantSession`).
 */
export const SCOPES = ["read", "write", "extensions:propose"] as const;
export type Scope = (typeof SCOPES)[number];

/** The app a session is of, as «Dispositivos» names it: Boni, or Boni Calendar. */
export const APPS = ["boni", "calendar"] as const;
export type App = (typeof APPS)[number];

export interface Device {
  id: string;
  name: string;
  kind: DeviceKind;
  trust: Trust;
  created: number;
  lastSeen: number;
}

const MIGRATIONS = [
  `CREATE TABLE accounts (
     id INTEGER PRIMARY KEY,
     name TEXT NOT NULL UNIQUE,
     pass TEXT NOT NULL,
     vault TEXT,
     created INTEGER NOT NULL,
     disabled INTEGER
   );
   CREATE TABLE devices (
     id TEXT PRIMARY KEY,
     account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
     name TEXT NOT NULL,
     kind TEXT NOT NULL,
     trust TEXT NOT NULL,
     created INTEGER NOT NULL,
     last_seen INTEGER NOT NULL,
     UNIQUE (account_id, name)
   );
   CREATE TABLE sessions (
     token_hash TEXT PRIMARY KEY,
     account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
     device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
     listener TEXT NOT NULL,
     created INTEGER NOT NULL,
     last_seen INTEGER NOT NULL
   );
   CREATE TABLE account_data (
     account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
     key TEXT NOT NULL,
     value TEXT NOT NULL,
     updated INTEGER NOT NULL,
     PRIMARY KEY (account_id, key)
   );
   CREATE TABLE push (
     token_hash TEXT PRIMARY KEY REFERENCES sessions(token_hash) ON DELETE CASCADE,
     account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
     endpoint TEXT NOT NULL,
     updated INTEGER NOT NULL
   );
   CREATE TABLE data_keys (
     account_id INTEGER PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
     wrapped BLOB NOT NULL
   );`,
  // What a session may do (an assistant's token, `cli.ts token --scope`); none is everything (an app's login).
  `ALTER TABLE sessions ADD COLUMN scope TEXT;`,
  // What a push address is for (task 62): «reminders», Boni Calendar asks for its reminders again; «notices», Boni's
  // app shows a notice of Boni's, which travels encrypted for that device alone with the Web Push keys it gave
  // (RFC 8291: p256dh, its public key; auth, its secret).
  `ALTER TABLE push ADD COLUMN kind TEXT NOT NULL DEFAULT 'reminders';
   ALTER TABLE push ADD COLUMN p256dh TEXT;
   ALTER TABLE push ADD COLUMN auth TEXT;`,
  // Whether the account keeps the server (task 372, D-125). Every account there was before goes on as it was: which of
  // them is its owner's cannot be told from here, and taking the update from him would be worse.
  `ALTER TABLE accounts ADD COLUMN keeps_server INTEGER NOT NULL DEFAULT 0;
   UPDATE accounts SET keeps_server = 1;`,
  // Which app a session is of (task 395, D-137): each signs in by its own route. One of before says it when that
  // app opens again (`sessionApp`), and an assistant's key is of none.
  `ALTER TABLE sessions ADD COLUMN app TEXT;`,
  // Which collections each account shares with which other (task 385, D-139): only that it does. What they may do there
  // is in the store of who shares it, and both are needed, with the same `key`, new each time it is shared or changed:
  // so an old copy of one of the two opens nothing, nor gives back a column or a level that was taken away.
  `CREATE TABLE shares (
     owner_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
     type TEXT NOT NULL,
     account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
     key TEXT NOT NULL,
     created INTEGER NOT NULL,
     PRIMARY KEY (owner_id, type, account_id),
     CHECK (owner_id <> account_id)
   ) WITHOUT ROWID;
   CREATE INDEX shares_account ON shares(account_id);`,
  // Whether the app of a push address knows a notice with no sound (task 424, D-171): one of before would sound it.
  `ALTER TABLE push ADD COLUMN silent INTEGER NOT NULL DEFAULT 0;`,
];

export function openSystemDb(path: string): SystemDb {
  const db = new DatabaseSync(path);
  // The server and the admin's commands share this file: a writer waits for the other.
  db.exec(
    "PRAGMA busy_timeout = 15000; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON;",
  );
  const version = (db.prepare("PRAGMA user_version").get() as { user_version: number })
    .user_version;
  for (let v = version; v < MIGRATIONS.length; v++) {
    db.exec("BEGIN");
    db.exec(MIGRATIONS[v] as string);
    db.exec(`PRAGMA user_version = ${v + 1}`);
    db.exec("COMMIT");
  }
  return db;
}

// ---------------------------------------------------------------- passwords and tokens

const SCRYPT = { N: 16384, r: 8, p: 1 };

/** `scrypt$salt$hash` (base64), exactly as both old servers write it. */
export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 32, SCRYPT);
  return `scrypt$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [kind, salt, hash] = stored.split("$");
  if (kind !== "scrypt" || !salt || !hash) return false;
  const want = Buffer.from(hash, "base64");
  const got = scryptSync(password, Buffer.from(salt, "base64"), want.length, SCRYPT);
  return got.length === want.length && timingSafeEqual(got, want);
}

/** How a session token is stored: its sha256 in hex (as both old servers). */
export const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");

// Hashed once: a login for a name that does not exist does the same work as a real one.
const DUMMY = hashPassword("not a real password, only for timing");

const NAME = /^[a-z0-9._-]{2,32}$/i;
export const MIN_PASSWORD = 12;
/** A session not used for this long ends (a lost or forgotten device stops being a way in). */
export const SESSION_IDLE_MS = 90 * 86_400_000;
/**
 * How often a session's and its device's `last_seen` are written, at most (task 43, 2026-11-04): the apps ask every
 * second, and each write is a commit to system.db; on the NAS a slow fsync held the server half a second per
 * request, every minute the owner used them. A minute's grain is plenty for a 90-day idle limit.
 */
export const SEEN_EVERY_MS = 60_000;

// ---------------------------------------------------------------- accounts

export function addAccount(
  db: SystemDb,
  name: string,
  password: string,
  opts: { vault?: string } = {},
): Account {
  if (!NAME.test(name)) throw new Error("A name is 2-32 letters, digits, . _ -");
  if (password.length < MIN_PASSWORD)
    throw new Error(`The password needs at least ${MIN_PASSWORD} characters`);
  // The first account keeps the server; one made after it is somebody else's until the administrator says otherwise.
  const r = db
    .prepare(
      "INSERT INTO accounts (name, pass, vault, created, keeps_server) VALUES (?, ?, ?, ?, NOT EXISTS (SELECT 1 FROM accounts))",
    )
    .run(name, hashPassword(password), opts.vault ?? null, Date.now());
  return { id: Number(r.lastInsertRowid), name, vault: opts.vault ?? null };
}

export function listAccounts(db: SystemDb): (Account & { sessions: number; disabled: boolean })[] {
  return (
    db
      .prepare(
        "SELECT a.id, a.name, a.vault, a.disabled, (SELECT count(*) FROM sessions s WHERE s.account_id = a.id) AS sessions FROM accounts a ORDER BY a.name",
      )
      .all() as {
      id: number;
      name: string;
      vault: string | null;
      disabled: number | null;
      sessions: number;
    }[]
  ).map((r) => ({
    id: r.id,
    name: r.name,
    vault: r.vault,
    sessions: r.sessions,
    disabled: !!r.disabled,
  }));
}

/**
 * Whether an account keeps the server (D-125): it sees and starts the server's update, reads what the whole server took
 * its time on and calls models with the server's own keys. Any other has its own data and nothing of the machine's.
 */
export function keepsServer(db: SystemDb, id: number): boolean {
  const r = db.prepare("SELECT keeps_server FROM accounts WHERE id = ?").get(id) as
    | { keeps_server: number }
    | undefined;
  return !!r?.keeps_server;
}

/** A collection an account shares with another (docs/datos.md §12.3). */
export interface SharedWith {
  owner: number;
  type: string;
  account: number;
  /** Which of the times it was shared this is (`Share.key` of the owner's store). */
  key: string;
  /** The names of the two. */
  ownerName: string;
  name: string;
}
/**
 * What an account shares and what is shared with it. An account that is disabled neither gives nor takes: its rows stay
 * for when it is back, and say nothing meanwhile.
 */
export function sharesOf(db: SystemDb, account: number): SharedWith[] {
  return db
    .prepare(
      `SELECT s.owner_id AS owner, s.type AS type, s.account_id AS account, s.key AS key, o.name AS ownerName, a.name AS name
         FROM shares s JOIN accounts o ON o.id = s.owner_id JOIN accounts a ON a.id = s.account_id
         WHERE (s.owner_id = ? OR s.account_id = ?) AND o.disabled IS NULL AND a.disabled IS NULL
         ORDER BY a.name, o.name, s.type`,
    )
    .all(account, account)
    .map((r) => ({ ...(r as unknown as SharedWith) }));
}
export function addShare(
  db: SystemDb,
  owner: number,
  type: string,
  account: number,
  key: string,
): void {
  db.prepare(
    `INSERT INTO shares (owner_id, type, account_id, key, created) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT DO UPDATE SET key = excluded.key`,
  ).run(owner, type, account, key, Date.now());
}
export function dropShare(db: SystemDb, owner: number, type: string, account: number): boolean {
  return (
    db
      .prepare("DELETE FROM shares WHERE owner_id = ? AND type = ? AND account_id = ?")
      .run(owner, type, account).changes > 0
  );
}

/** Only the administrator's command sets it (`cli.ts keeps-server`); one account at least always keeps it. */
export function setKeepsServer(db: SystemDb, name: string, keeps: boolean): void {
  const a = accountByName(db, name);
  if (!a) throw new Error(`No account "${name}"`);
  const others = db
    .prepare(
      "SELECT count(*) AS n FROM accounts WHERE keeps_server = 1 AND disabled IS NULL AND id <> ?",
    )
    .get(a.id) as { n: number };
  if (!keeps && !others.n) throw new Error(`${name} is the only account that keeps the server`);
  db.prepare("UPDATE accounts SET keeps_server = ? WHERE id = ?").run(keeps ? 1 : 0, a.id);
}

const accountByName = (db: SystemDb, name: string) =>
  db.prepare("SELECT id, name, vault, pass, disabled FROM accounts WHERE name = ?").get(name) as
    | (Account & { pass: string; disabled: number | null })
    | undefined;

/**
 * The account a person typed the name of: exactly that name, or, when none is, the only one that differs in its
 * capitals (a phone's keyboard writes «Elena»). Two that differ only there are told apart by them, as always.
 */
function accountTyped(db: SystemDb, name: string) {
  const same = db
    .prepare("SELECT id, name, vault, pass, disabled FROM accounts WHERE name = ? COLLATE NOCASE")
    .all(name) as unknown as (Account & { pass: string; disabled: number | null })[];
  return same.find((a) => a.name === name) ?? (same.length === 1 ? same[0] : undefined);
}

/** A new password ends every session of the account. */
export function setPassword(db: SystemDb, name: string, password: string): number {
  if (password.length < MIN_PASSWORD)
    throw new Error(`The password needs at least ${MIN_PASSWORD} characters`);
  const a = accountByName(db, name);
  if (!a) throw new Error(`No account "${name}"`);
  db.prepare("UPDATE accounts SET pass = ? WHERE id = ?").run(hashPassword(password), a.id);
  return revokeAll(db, name);
}

/**
 * The account's vault folder on the server, or none (decided 2026-10-23: no more vault): without one the
 * mirror writes nothing and the server reads no vault for it.
 */
export function setVault(db: SystemDb, name: string, vault: string | null): void {
  const a = accountByName(db, name);
  if (!a) throw new Error(`No account "${name}"`);
  db.prepare("UPDATE accounts SET vault = ? WHERE id = ?").run(vault || null, a.id);
}

// ---------------------------------------------------------------- devices and sessions

/** The trust a new device gets. Raising it later needs a personal device to confirm (setTrust). */
export function defaultTrust(kind: DeviceKind, listener: Listener): Trust {
  if (kind === "speaker") return "ambient";
  if (kind === "tv") return "shared";
  if (kind === "browser" && listener === "public") return "shared";
  return "personal";
}

function deviceRow(
  db: SystemDb,
  accountId: number,
  name: string,
  kind: DeviceKind,
  listener: Listener,
  now: number,
): Device {
  const found = db
    .prepare("SELECT * FROM devices WHERE account_id = ? AND name = ?")
    .get(accountId, name) as
    | {
        id: string;
        name: string;
        kind: DeviceKind;
        trust: Trust;
        created: number;
        last_seen: number;
      }
    | undefined;
  if (found)
    return {
      id: found.id,
      name: found.name,
      kind: found.kind,
      trust: found.trust,
      created: found.created,
      lastSeen: found.last_seen,
    };
  const d: Device = {
    id: randomUUID(),
    name,
    kind,
    trust: defaultTrust(kind, listener),
    created: now,
    lastSeen: now,
  };
  db.prepare(
    "INSERT INTO devices (id, account_id, name, kind, trust, created, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?)",
  ).run(d.id, accountId, d.name, d.kind, d.trust, d.created, d.lastSeen);
  return d;
}

/** A new session for a device, or null when the name or the password is wrong (same work either way). */
export function login(
  db: SystemDb,
  name: string,
  password: string,
  deviceName: string,
  opts: { kind?: DeviceKind; listener: Listener; app?: App },
): { token: string; account: Account; device: Device } | null {
  const a = accountTyped(db, name);
  const ok = verifyPassword(password, a?.pass ?? DUMMY);
  if (!a || !ok || a.disabled) return null;
  const now = Date.now();
  const device = deviceRow(
    db,
    a.id,
    deviceName.slice(0, 80) || "device",
    opts.kind ?? "unknown",
    opts.listener,
    now,
  );
  const token = randomBytes(32).toString("base64url");
  db.prepare(
    "INSERT INTO sessions (token_hash, account_id, device_id, listener, created, last_seen, app) VALUES (?, ?, ?, ?, ?, ?, ?)",
  ).run(tokenHash(token), a.id, device.id, opts.listener, now, now, opts.app ?? null);
  return { token, account: { id: a.id, name: a.name, vault: a.vault }, device };
}

/**
 * A session made by the admin for a device of an account, without its password (`cli.ts token`): what an
 * assistant's tools use (Boni's MCP). The token is shown once; only its hash is kept.
 */
export function issueSession(
  db: SystemDb,
  name: string,
  deviceName: string,
  opts: { kind?: DeviceKind; listener: Listener; scope?: readonly Scope[] },
): { token: string; device: Device } | null {
  const a = accountByName(db, name);
  if (!a || a.disabled) return null;
  const now = Date.now();
  const device = deviceRow(
    db,
    a.id,
    deviceName.slice(0, 80) || "device",
    opts.kind ?? "unknown",
    opts.listener,
    now,
  );
  const token = randomBytes(32).toString("base64url");
  db.prepare(
    "INSERT INTO sessions (token_hash, account_id, device_id, listener, created, last_seen, scope) VALUES (?, ?, ?, ?, ?, ?, ?)",
  ).run(
    tokenHash(token),
    a.id,
    device.id,
    opts.listener,
    now,
    now,
    opts.scope ? [...new Set(opts.scope)].join(",") : null,
  );
  return { token, device };
}

/** The account and device of a token, or null (unknown, idle too long, or the account is disabled). */
export function sessionOf(
  db: SystemDb,
  token: string | null | undefined,
  now = Date.now(),
): { account: Account; device: Device; scope: Scope[] | null } | null {
  if (!token) return null;
  const h = tokenHash(token);
  const r = db
    .prepare(
      `SELECT a.id, a.name, a.vault, a.disabled, s.last_seen, s.scope, d.id AS did, d.name AS dname, d.kind, d.trust, d.created AS dcreated
       FROM sessions s JOIN accounts a ON a.id = s.account_id JOIN devices d ON d.id = s.device_id WHERE s.token_hash = ?`,
    )
    .get(h) as
    | {
        id: number;
        name: string;
        vault: string | null;
        disabled: number | null;
        last_seen: number;
        scope: string | null;
        did: string;
        dname: string;
        kind: DeviceKind;
        trust: Trust;
        dcreated: number;
      }
    | undefined;
  if (!r || r.disabled) return null;
  if (now - r.last_seen > SESSION_IDLE_MS) {
    db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(h);
    return null;
  }
  if (now - r.last_seen >= SEEN_EVERY_MS) {
    db.prepare("UPDATE sessions SET last_seen = ? WHERE token_hash = ?").run(now, h);
    db.prepare("UPDATE devices SET last_seen = ? WHERE id = ?").run(now, r.did);
  }
  return {
    account: { id: r.id, name: r.name, vault: r.vault },
    device: {
      id: r.did,
      name: r.dname,
      kind: r.kind,
      trust: r.trust,
      created: r.dcreated,
      lastSeen: now,
    },
    scope:
      r.scope === null
        ? null
        : r.scope.split(",").filter((x): x is Scope => (SCOPES as readonly string[]).includes(x)),
  };
}

/**
 * Whether the session is still there and its account on: what an open stream asks before each thing it says (A-61). Unlike
 * `sessionOf` it writes nothing: a stream left open is not the device being used.
 */
export function sessionStands(db: SystemDb, token: string): boolean {
  return Boolean(
    db
      .prepare(
        "SELECT 1 FROM sessions s JOIN accounts a ON a.id = s.account_id WHERE s.token_hash = ? AND coalesce(a.disabled, 0) = 0",
      )
      .get(tokenHash(token)),
  );
}

/**
 * A session without a scope that calls Boni's MCP is an assistant's (no app calls it): from then on it has every scope,
 * so all its tools, and no other route of the server, the one that sets what assistants may reach among them (task
 * 283). Whether it was one to close.
 */
export function assistantSession(db: SystemDb, token: string): boolean {
  const r = db
    .prepare("UPDATE sessions SET scope = ? WHERE token_hash = ? AND scope IS NULL")
    .run(SCOPES.join(","), tokenHash(token));
  return Number(r.changes) > 0;
}

/**
 * The app of a session from before its app was kept, told by what it asks as it opens, which only that app does. Said once:
 * what it signed in as stands.
 */
export function sessionApp(db: SystemDb, token: string, app: App): void {
  const known = db.prepare("SELECT app FROM sessions WHERE token_hash = ?").get(tokenHash(token));
  if (known?.app) return;
  db.prepare(
    "UPDATE sessions SET app = ? WHERE token_hash = ? AND app IS NULL AND scope IS NULL",
  ).run(app, tokenHash(token));
}

export function logout(db: SystemDb, token: string): void {
  db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash(token));
}

/** Ends every session of an account (a lost phone with no name to tell, a new password). */
export function revokeAll(db: SystemDb, name: string): number {
  const r = db
    .prepare("DELETE FROM sessions WHERE account_id = (SELECT id FROM accounts WHERE name = ?)")
    .run(name);
  return Number(r.changes);
}

/** Ends the sessions of one device (new: the old servers could only end all of them). */
export function revokeDevice(db: SystemDb, name: string, device: string): number {
  const r = db
    .prepare(
      "DELETE FROM sessions WHERE device_id IN (SELECT d.id FROM devices d JOIN accounts a ON a.id = d.account_id WHERE a.name = ? AND (d.id = ? OR d.name = ?))",
    )
    .run(name, device, device);
  return Number(r.changes);
}

/**
 * What the administrator asks for by hand, a device or the whole account signed out: by the names as they were typed. One
 * that names nothing is an error that says what there is, never «0 sessions ended»: a lost phone would go on reading.
 * Two devices of the same name but for its capitals are two; the one that goes on is in `alike`.
 */
export function endSessions(
  db: SystemDb,
  name: string,
  device?: string,
): { account: string; device: string | null; ended: number; alike: string[] } {
  const a = accountTyped(db, name);
  if (!a) throw new Error(`No account "${name}"${listed(listAccounts(db).map((x) => x.name))}`);
  if (device === undefined)
    return { account: a.name, device: null, ended: revokeAll(db, a.name), alike: [] };
  const all = devicesOf(db, a.name);
  const plain = (s: string) => s.normalize("NFC").toLowerCase();
  const near = all.filter((d) => plain(d.name) === plain(device));
  const found =
    all.find((d) => d.id === device || d.name === device) ??
    (near.length === 1 ? near[0] : undefined);
  if (!found)
    throw new Error(`No device "${device}" of ${a.name}${listed(all.map((d) => d.name))}`);
  return {
    account: a.name,
    device: found.name,
    ended: revokeDevice(db, a.name, found.id),
    alike: near.filter((d) => d.id !== found.id && d.sessions > 0).map((d) => d.name),
  };
}
const listed = (names: string[]) => (names.length ? `; there is: ${names.join(", ")}` : "");

/** What a console says of `endSessions`. */
export function endedLine(r: ReturnType<typeof endSessions>): string {
  const what = r.device === null ? `every device of ${r.account}` : `"${r.device}"`;
  const alike = r.alike.length ? `; still signed in: ${r.alike.join(", ")}` : "";
  return `${r.ended} sessions ended (${what})${alike}`;
}

export function devicesOf(db: SystemDb, name: string): (Device & { sessions: number })[] {
  return (
    db
      .prepare(
        `SELECT d.*, (SELECT count(*) FROM sessions s WHERE s.device_id = d.id) AS sessions
         FROM devices d JOIN accounts a ON a.id = d.account_id WHERE a.name = ? ORDER BY d.name`,
      )
      .all(name) as {
      id: string;
      name: string;
      kind: DeviceKind;
      trust: Trust;
      created: number;
      last_seen: number;
      sessions: number;
    }[]
  ).map((d) => ({
    id: d.id,
    name: d.name,
    kind: d.kind,
    trust: d.trust,
    created: d.created,
    lastSeen: d.last_seen,
    sessions: d.sessions,
  }));
}

/** A way into the account that is open now, as its owner sees it in «Dispositivos» (D-137). */
export interface SignedIn {
  id: string;
  name: string;
  lastSeen: number;
  sessions: number;
  /** The very session that asks: it leaves by signing out, never from the list. */
  here: boolean;
  /** An assistant's key is among them (one with a scope): closed, it needs a new one, not the password. */
  assistant: boolean;
  /** The apps its sessions are of, in the order of `APPS`; none said by one of before that has not come back yet. */
  apps: App[];
}

/**
 * The account's devices with a session that still opens it, the one that asks first and then the last used. Others with
 * the name of the one that asks (every browser signs in as the same) are an entry of their own: they are not this one.
 */
export function signedInDevices(
  db: SystemDb,
  accountId: number,
  token: string,
  now = Date.now(),
): SignedIn[] {
  const rows = db
    .prepare(
      `SELECT d.id, d.name, s.token_hash = ? AS here, count(*) AS sessions, max(s.last_seen) AS last_seen,
         max(s.scope IS NOT NULL) AS assistant, group_concat(DISTINCT s.app) AS apps
       FROM sessions s JOIN devices d ON d.id = s.device_id
       WHERE s.account_id = ? AND s.last_seen >= ?
       GROUP BY d.id, here ORDER BY here DESC, last_seen DESC, d.name`,
    )
    .all(tokenHash(token), accountId, now - SESSION_IDLE_MS) as {
    id: string;
    name: string;
    here: number;
    sessions: number;
    last_seen: number;
    assistant: number;
    apps: string | null;
  }[];
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    lastSeen: r.last_seen,
    sessions: r.sessions,
    here: !!r.here,
    assistant: !!r.assistant,
    apps: APPS.filter((a) => r.apps?.split(",").includes(a)),
  }));
}

/**
 * Ends the sessions of one of the account's devices, all but the one that asks: how many, or null when the account has no
 * such device, one of somebody else's included. Closed already is 0, not an error: it is what was wanted.
 */
export function closeDevice(
  db: SystemDb,
  accountId: number,
  deviceId: string,
  token: string,
): number | null {
  if (!db.prepare("SELECT 1 FROM devices WHERE id = ? AND account_id = ?").get(deviceId, accountId))
    return null;
  const r = db
    .prepare("DELETE FROM sessions WHERE device_id = ? AND account_id = ? AND token_hash <> ?")
    .run(deviceId, accountId, tokenHash(token));
  return Number(r.changes);
}

/**
 * Changes a device's trust. Lowering it is always allowed; raising it needs another device of the
 * same account that is personal (`by`), so a shared screen cannot make itself personal.
 */
export function setTrust(
  db: SystemDb,
  deviceId: string,
  trust: Trust,
  by: { device: string } | { admin: true },
): void {
  const order: Trust[] = ["ambient", "shared", "personal"];
  const d = db.prepare("SELECT account_id, trust FROM devices WHERE id = ?").get(deviceId) as
    | { account_id: number; trust: Trust }
    | undefined;
  if (!d) throw new Error("No such device");
  if (order.indexOf(trust) > order.indexOf(d.trust) && !("admin" in by)) {
    const who = db.prepare("SELECT account_id, trust FROM devices WHERE id = ?").get(by.device) as
      | { account_id: number; trust: Trust }
      | undefined;
    if (
      !who ||
      who.account_id !== d.account_id ||
      who.trust !== "personal" ||
      by.device === deviceId
    )
      throw new Error("Only another personal device of the account can raise a device's trust");
  }
  db.prepare("UPDATE devices SET trust = ? WHERE id = ?").run(trust, deviceId);
}

// ---------------------------------------------------------------- data keys and account data

/** Where each account's data key is kept, wrapped (for @boni/store's wrappedKeyProvider; the user id is the account id). */
export function wrappedKeysIn(db: SystemDb): WrappedKeys {
  return {
    get: (id) => {
      const r = db.prepare("SELECT wrapped FROM data_keys WHERE account_id = ?").get(Number(id)) as
        | { wrapped: Uint8Array }
        | undefined;
      return r ? Buffer.from(r.wrapped) : null;
    },
    put: (id, wrapped) => {
      db.prepare("INSERT INTO data_keys (account_id, wrapped) VALUES (?, ?)").run(
        Number(id),
        wrapped,
      );
    },
  };
}
