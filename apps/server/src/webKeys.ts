/**
 * The keys his automations ask a web with (docs/internet.md §12, D-183): each of one site (IN-30), written once by his
 * hand and sealed with the account's key, as the ones of «Modelos». Everybody else knows its name, its site and how it
 * is sent (`WebKeyInfo`); the key itself leaves this file only through `webKeyFor`, for the request that carries it
 * (automations/web.ts), and through nothing else (IN-37).
 */
import {
  AUTHORIZATION,
  keyHeader,
  type WebKeyInfo,
  type WebKeyWrong,
  webKeyWrong,
} from "@boni/entities";
import { open, seal, type UserStore } from "@boni/store";

const KEYS = "webs/keys";

type Kept = WebKeyInfo & { key: string };

/** The account's key of each open store, given by the server as it opens it: a store alone never says a key. */
const sealers = new WeakMap<UserStore, () => Buffer | null>();
export const sealWebKeysWith = (store: UserStore, key: () => Buffer | null): void =>
  void sealers.set(store, key);

function kept(store: UserStore): Kept[] {
  const v = store.setting(KEYS);
  const by = v && sealers.get(store)?.();
  if (!v || !by) return [];
  try {
    return JSON.parse(open(by, Buffer.from(v, "base64"), KEYS).toString("utf8")) as Kept[];
  } catch {
    // Sealed with another account's key: as if there were none, and the steps say theirs is missing.
    return [];
  }
}

function keep(store: UserStore, by: Buffer, keys: readonly Kept[]): void {
  store.setSetting(
    KEYS,
    keys.length
      ? seal(by, Buffer.from(JSON.stringify(keys), "utf8"), KEYS).toString("base64")
      : null,
  );
}

const info = ({ id, name, site, header, bearer }: Kept): WebKeyInfo => ({
  id,
  name,
  site,
  header,
  bearer,
});

/** What there is, without any key. */
export const webKeys = (store: UserStore): WebKeyInfo[] =>
  kept(store)
    .map(info)
    .sort((a, b) => a.name.localeCompare(b.name));

/** The site of a key, or undefined when it is not there. */
export const siteOfKey = (store: UserStore, id: string): string | undefined =>
  kept(store).find((k) => k.id === id)?.site;

/** A key as a request carries it, and as it is taken out of the answer; null when it is not there. */
export function webKeyFor(
  store: UserStore,
  id: string,
): { site: string; secret: string; header: { name: string; value: string } } | null {
  const k = kept(store).find((x) => x.id === id);
  return k ? { site: k.site, secret: k.key, header: keyHeader(k, k.key) } : null;
}

/**
 * Keeps a key his device made the id of, so that a request sent twice is one key. Of one that was there, what comes
 * replaces it but for its site. Says why not (`webKeyWrong`), or null.
 */
export function keepWebKey(
  store: UserStore,
  id: string,
  b: Record<string, unknown>,
): WebKeyWrong | "no-store" | null {
  const by = sealers.get(store)?.();
  if (!by) return "no-store";
  const all = kept(store);
  const wrong = webKeyWrong(id, b, all);
  if (wrong) return wrong;
  const had = all.find((k) => k.id === id);
  const next: Kept = {
    id,
    name: String(b.name).trim(),
    site: String(b.site),
    header: b.header === undefined ? AUTHORIZATION : String(b.header),
    bearer: b.bearer === true,
    key: b.key === undefined ? (had as Kept).key : String(b.key),
  };
  keep(store, by, had ? all.map((k) => (k === had ? next : k)) : [...all, next]);
  return null;
}

/** Deletes a key for good: a step that asks with it says it is missing. Whether there was one. */
export function forgetWebKey(store: UserStore, id: string): boolean {
  const by = sealers.get(store)?.();
  const all = kept(store);
  const left = all.filter((k) => k.id !== id);
  if (!by || left.length === all.length) return false;
  keep(store, by, left);
  return true;
}
