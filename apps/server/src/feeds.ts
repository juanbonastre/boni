import { fetchText, isBlockedAddress, NetSafetyError } from "@boni/net";

/**
 * The server downloads the external calendars of its accounts (phase 4), so a device needs no access
 * to Google or any other service, only to the server. A copy is kept in memory and reused for a few
 * minutes. Only public addresses are fetched, checked when connecting and on every redirect
 * (`@boni/net`): the server must not become a way into the NAS or the tailnet (`allowPrivate` only
 * for tests).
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

/** The last copy of each account's calendars, downloaded again when older than a few minutes. */
export class Feeds {
  private copies = new Map<string, FeedCopy & { url: string }>();
  private readonly fetcher: Fetcher;
  /** How each download went: null, or a code of why not (health.ts, task 208). */
  onDownload: ((userId: number, id: string, code: string | null) => void) | null = null;

  constructor(fetcher: Fetcher) {
    this.fetcher = fetcher;
  }

  async get(userId: number, id: string, url: string, fresh = false): Promise<FeedCopy> {
    const key = `${userId}:${id}`;
    const c = this.copies.get(key);
    if (c && c.url === url && !fresh && Date.now() - c.at < FRESH_MS)
      return { text: c.text, at: c.at };
    let text: string;
    try {
      text = await this.fetcher(url);
    } catch (e) {
      this.onDownload?.(userId, id, feedCode(e));
      throw e;
    }
    this.onDownload?.(userId, id, /BEGIN:VCALENDAR/i.test(text) ? null : "not-calendar");
    const copy = { url, text, at: Date.now() };
    this.copies.set(key, copy);
    return { text, at: copy.at };
  }

  /** The copy the server has of a calendar, however old, or null before its first download. */
  peek(userId: number, id: string, url: string): FeedCopy | null {
    const c = this.copies.get(`${userId}:${id}`);
    return c && c.url === url ? { text: c.text, at: c.at } : null;
  }

  /** Forgets copies of calendars an account no longer has. */
  keepOnly(userId: number, ids: readonly string[]): void {
    for (const key of this.copies.keys()) {
      const [u, id] = key.split(":");
      if (Number(u) === userId && !ids.includes(id as string)) this.copies.delete(key);
    }
  }
}
