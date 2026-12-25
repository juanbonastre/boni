import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fetchText, isBlockedAddress, NetSafetyError } from "@boni/net";

/**
 * The server downloads the external calendars of its accounts (phase 4), so a device needs no access
 * to Google or any other service, only to the server. A copy is kept and reused for a few minutes. Only
 * public addresses are fetched, checked when connecting and on every redirect (`@boni/net`): the server
 * must not become a way into the NAS or the tailnet (`allowPrivate` only for tests).
 */
export interface FeedCopy {
  text: string;
  at: number;
}

export type Fetcher = (url: string) => Promise<string>;

const FRESH_MS = 10 * 60_000;

/** Loopback, private, link-local, the tailnet's 100.64/10 and every other non-public address. */
export const isPrivateAddress = isBlockedAddress;

/** Downloads a calendar: public addresses only, redirects checked too, size and time limited. */
export function makeFetcher(opts: { allowPrivate?: boolean } = {}): Fetcher {
  return async (address) => {
    try {
      const r = await fetchText(address.replace(/^webcal:\/\//i, "https://"), {
        allowPrivate: !!opts.allowPrivate,
        maxBytes: 10_000_000,
        timeoutMs: 20_000,
        maxRedirects: 4,
      });
      return r.text;
    } catch (e) {
      if (e instanceof NetSafetyError && e.code === "too-large")
        throw new Error("The calendar is too large");
      throw e;
    }
  };
}

/** Why a download failed, as a fixed code: what the other server said never goes on. */
export function feedCode(e: unknown): string {
  if (e instanceof NetSafetyError) {
    const status = e.code === "http" ? /^HTTP (\d{3})$/.exec(e.message)?.[1] : undefined;
    return status ? `http-${status}` : e.code;
  }
  const code = (e as { code?: unknown } | null)?.code;
  // A name that does not resolve, a connection refused or cut: Node's own codes.
  return typeof code === "string" && /^E[A-Z_]+$/.test(code) ? "network" : "failed";
}

/** Why a text that arrived cannot take the place of the calendar known: a page instead of one, or one cut half-way. */
function brokenBy(text: string, was: string | undefined): Error | null {
  if (!/BEGIN:VCALENDAR/i.test(text)) return new Error("not-ical");
  const ends = (t: string) => /END:VCALENDAR\s*$/i.test(t.slice(-200));
  const open = text.lastIndexOf("BEGIN:VEVENT") > text.lastIndexOf("END:VEVENT");
  return !ends(text) && (open || (was !== undefined && ends(was)))
    ? new Error("The calendar came cut")
    : null;
}

/** What a feed says, without the moment of each download that some services write in every event. */
const said = (text: string) => text.replace(/^DTSTAMP[:;].*$/gm, "");
const hash = (text: string) => createHash("sha256").update(text).digest("base64url");

/**
 * The last good copy of each account's calendars, downloaded again when older than a few minutes. A download that
 * fails, or brings no calendar, leaves the copy there was: its events and their reminders are still the best known
 * (task 278, D-96). With `dir` each copy is kept on disk too, so a restart does not lose it.
 */
export class Feeds {
  private copies = new Map<string, FeedCopy & { url: string }>();
  /** Those on their way: who asks meanwhile shares them. */
  private coming = new Map<string, { url: string; copy: Promise<FeedCopy> }>();
  /** Those already looked for on disk. */
  private looked = new Set<string>();
  private readonly fetcher: Fetcher;
  private readonly dir: ((userId: number) => string) | null;
  /** How each download went: null, or a code of why not (health.ts, task 208). */
  onDownload: ((userId: number, id: string, code: string | null) => void) | null = null;
  /** A calendar says something else than its last copy, or is known for the first time. */
  onChange: ((userId: number, id: string) => void) | null = null;

  constructor(fetcher: Fetcher, dir: ((userId: number) => string) | null = null) {
    this.fetcher = fetcher;
    this.dir = dir;
  }

  async get(userId: number, id: string, url: string, fresh = false): Promise<FeedCopy> {
    const c = this.peek(userId, id, url);
    if (c && !fresh && Date.now() - c.at < FRESH_MS) return c;
    const key = `${userId}:${id}`;
    const on = this.coming.get(key);
    if (on?.url === url) return on.copy;
    const copy = this.download(userId, id, url).finally(() => {
      if (this.coming.get(key)?.copy === copy) this.coming.delete(key);
    });
    this.coming.set(key, { url, copy });
    return copy;
  }

  private async download(userId: number, id: string, url: string): Promise<FeedCopy> {
    const key = `${userId}:${id}`;
    let text: string;
    try {
      text = await this.fetcher(url);
    } catch (e) {
      this.onDownload?.(userId, id, feedCode(e));
      throw e;
    }
    const was = this.peek(userId, id, url);
    const broken = brokenBy(text, was?.text);
    if (broken) {
      this.onDownload?.(userId, id, broken.message === "not-ical" ? "not-calendar" : "failed");
      throw broken;
    }
    this.onDownload?.(userId, id, null);
    const copy = { url, text, at: Date.now() };
    // Taken away, or given another address, while it came.
    if (this.coming.get(key)?.url === url) {
      this.copies.set(key, copy);
      if (was && was.text !== text && said(was.text) === said(text)) return { text, at: copy.at };
      if (was?.text !== text) await this.write(userId, id, copy);
      if (was?.text !== text) this.onChange?.(userId, id);
    }
    return { text, at: copy.at };
  }

  /** The copy the server has of a calendar, however old, or null before its first download. */
  peek(userId: number, id: string, url: string): FeedCopy | null {
    const key = `${userId}:${id}`;
    if (!this.copies.has(key) && !this.looked.has(key)) {
      this.looked.add(key);
      const kept = this.read(userId, id, url);
      if (kept) this.copies.set(key, kept);
    }
    const c = this.copies.get(key);
    return c && c.url === url ? { text: c.text, at: c.at } : null;
  }

  /**
   * The best copy that can be had in `waitMs`: a fresh one, else the last there was; null when there is none. A calendar
   * that does not answer never holds who asks, nor takes its events from them.
   */
  async latest(userId: number, id: string, url: string, waitMs = 10_000): Promise<FeedCopy | null> {
    const got = this.get(userId, id, url).catch(() => null);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>((r) => {
      timer = setTimeout(() => r(null), waitMs);
    });
    const copy = await Promise.race([got, late]);
    clearTimeout(timer);
    return copy ?? this.peek(userId, id, url);
  }

  /** Forgets copies of calendars an account no longer has. */
  keepOnly(userId: number, ids: readonly string[]): void {
    const gone = (key: string) => {
      const [u, id] = key.split(":");
      return Number(u) === userId && !ids.includes(id as string);
    };
    for (const m of [this.copies, this.coming])
      for (const key of m.keys()) if (gone(key)) m.delete(key);
    if (!this.dir) return;
    try {
      const dir = this.dir(userId);
      for (const f of readdirSync(dir))
        if (!ids.includes(f.replace(/\.json$/, ""))) rmSync(join(dir, f), { force: true });
    } catch {
      // No folder: none was kept.
    }
  }

  private file(userId: number, id: string): string | null {
    return this.dir && /^[\w-]{1,64}$/.test(id) ? join(this.dir(userId), `${id}.json`) : null;
  }

  /** The address is a secret: the file says only its hash, to know the copy is of the calendar asked for. */
  private async write(userId: number, id: string, c: FeedCopy & { url: string }): Promise<void> {
    const file = this.file(userId, id);
    if (!file) return;
    try {
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
      const tmp = `${file}.${randomUUID()}.tmp`;
      await writeFile(tmp, JSON.stringify({ of: hash(c.url), at: c.at, text: c.text }), {
        mode: 0o600,
      });
      // Taken away while it was written.
      if (this.copies.get(`${userId}:${id}`) === c) await rename(tmp, file);
      else await rm(tmp, { force: true });
    } catch (e) {
      console.warn(`external ${id}: its copy could not be kept (${(e as Error).message})`);
    }
  }

  private read(userId: number, id: string, url: string): (FeedCopy & { url: string }) | null {
    const file = this.file(userId, id);
    if (!file) return null;
    try {
      const v = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
      return v.of === hash(url) && typeof v.text === "string" && typeof v.at === "number"
        ? { url, text: v.text, at: v.at }
        : null;
    } catch {
      return null;
    }
  }
}
