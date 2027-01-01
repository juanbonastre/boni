/**
 * The key a web is asked with (docs/internet.md §12, IN-30, IN-34, IN-37): for which site it is, how it is sent and what
 * it may be made of. Pure, as `site.ts`: the app says it while he writes, the server refuses it and the request checks it
 * again. The key itself is only ever in the server; `mask` takes it out of what a site answers.
 */
import { siteFault } from "./site.ts";

/** How many keys an account keeps, and how long a name and a key are. */
export const WEB_KEYS = { max: 50, name: 60, header: 60, min: 8, chars: 4096 } as const;

/** The header most services take a key in. */
export const AUTHORIZATION = "Authorization";

/** What is known of a key everywhere but where it is sealed: never the key. */
export interface WebKeyInfo {
  id: string;
  name: string;
  /** The only site it goes to («api.example.org»), letter by letter the one of the address. */
  site: string;
  header: string;
  /** With `Bearer` in front. */
  bearer: boolean;
}

/** The headers a request always carries, and the ones that change where it goes, how it is read or who asks. */
const TAKEN = new Set([
  ...["accept", "accept-encoding", "user-agent", "host", "connection", "cookie", "set-cookie"],
  ...["content-length", "content-type", "content-encoding", "transfer-encoding", "te", "trailer"],
  ...["upgrade", "expect", "keep-alive", "range", "via", "forwarded", "origin", "referer"],
  ...["http2-settings", "date", "x-http-method", "x-http-method-override", "x-method-override"],
]);
const TAKEN_STARTS = ["proxy-", "sec-", "x-forwarded-", "if-", "access-control-"] as const;

/** Why a header may not carry a key, or null: `shape`, its name; `taken`, it says something else. */
export function headerFault(name: string): "shape" | "taken" | null {
  if (name.length > WEB_KEYS.header || !/^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/.test(name))
    return "shape";
  const low = name.toLowerCase();
  return TAKEN.has(low) || TAKEN_STARTS.some((s) => low.startsWith(s)) ? "taken" : null;
}

/** Why a text is no key, or null: it goes in a header as it is, so visible signs alone, with no space among them. */
export function keyFault(key: string): "short" | "long" | "shape" | null {
  if (!/^[\x21-\x7e]*$/.test(key)) return "shape";
  return key.length < WEB_KEYS.min ? "short" : key.length > WEB_KEYS.chars ? "long" : null;
}

/** Why a key is not kept, by its name. */
export type WebKeyWrong =
  | "bad-request"
  | "not-found"
  | "web-key-many"
  | "web-key-name"
  | "web-key-site"
  | "web-key-header"
  | "web-key-shape";
const ID = /^k_[0-9a-z]{10,40}$/;

/**
 * What is wrong with a key as it comes, or null: `kept`, the ones there are. Of one that is there, its site never
 * changes, as the key was given to that one; and without `key` it keeps the one it had.
 */
export function webKeyWrong(
  id: string,
  b: Record<string, unknown>,
  kept: readonly WebKeyInfo[],
): WebKeyWrong | null {
  if (!ID.test(id)) return "bad-request";
  const had = kept.find((k) => k.id === id);
  const name = typeof b.name === "string" ? b.name.trim() : "";
  if (!name || name.length > WEB_KEYS.name) return "web-key-name";
  const site = typeof b.site === "string" ? b.site : "";
  // As the address of a step names it: what the parser would write another way would never be the same.
  if (siteFault(`https://${site}/`) || new URL(`https://${site}/`).hostname !== site)
    return "web-key-site";
  if (had && had.site !== site) return "web-key-site";
  const header = b.header === undefined ? AUTHORIZATION : b.header;
  if (typeof header !== "string" || headerFault(header)) return "web-key-header";
  if (typeof b.bearer !== "boolean") return "bad-request";
  if (b.key === undefined && !had) return "not-found";
  if (b.key !== undefined && (typeof b.key !== "string" || keyFault(b.key))) return "web-key-shape";
  return !had && kept.length >= WEB_KEYS.max ? "web-key-many" : null;
}

/** The header a key goes in, as it is sent. */
export const keyHeader = (
  k: Pick<WebKeyInfo, "header" | "bearer">,
  key: string,
): { name: string; value: string } => ({
  name: k.header,
  value: k.bearer ? `Bearer ${key}` : key,
});

/** What is left where a key was. */
export const MASK = "***";

/** The signs HTML gives a name to, among the ones a key may have. */
const NAMED: Readonly<Record<string, string>> = {
  ...{ "!": "excl", '"': "quot", "#": "num", $: "dollar", "%": "percnt", "&": "amp", "'": "apos" },
  ...{ "(": "lpar", ")": "rpar", "*": "ast|midast", "+": "plus", ",": "comma", ".": "period" },
  ...{ "/": "sol", ":": "colon", ";": "semi", "<": "lt", "=": "equals", ">": "gt", "?": "quest" },
  ...{ "@": "commat", "[": "lsqb|lbrack", "\\": "bsol", "]": "rsqb|rbrack", "^": "Hat" },
  ...{
    _: "lowbar|UnderBar",
    "`": "grave",
    "{": "lcub|lbrace",
    "|": "verbar|vert",
    "}": "rcub|rbrace",
  },
};

/** A sign of a key however a program may write it, the longest way first. */
function signed(c: string): string {
  const n = c.charCodeAt(0);
  const hex = n.toString(16);
  const name = NAMED[c] ? `|${NAMED[c]}` : "";
  const own = /[A-Za-z0-9]/.test(c) ? c : `\\x${hex}`;
  // A bar before another is that one's: two of a key are four in a JSON.
  const plain = c === "\\" ? "\\\\{1,2}(?:u005c|x5c)?" : `\\\\{0,3}(?:u00${hex}|x${hex}|${own})`;
  return `%(?:25){0,2}${hex}|&(?:amp;)?(?:#0{0,5}${n}|#x0{0,5}${hex}${name});?|${plain}`;
}

/**
 * Takes a key out of a text a site wrote (IN-37), in any case: whole, as it is or as an address writes it; and sign by
 * sign, as each program chooses which ones it writes another way: for an address (`%2B`, once or twice), in a JSON inside
 * another (`\/`, `\u002b`) or in a page (`&#43;`, `&plus;`). Walked here and not by one expression: of a long key it would
 * be too large, and what says so says the key.
 */
export function masker(key: string): (text: string) => string {
  const forms = [...new Set([key, encodeURIComponent(key), encodeURI(key)])]
    .sort((a, b) => b.length - a.length)
    .map((f) => f.replace(/[.*+?^${}()|[\]\\/-]/g, "\\$&"));
  const whole = new RegExp(forms.join("|"), "gi");
  const first = new RegExp(signed(key.charAt(0)), "gi");
  const each = new Map([...new Set(key)].map((c) => [c, new RegExp(signed(c), "iy")]));
  const rest = [...key].slice(1).map((c) => each.get(c) as RegExp);
  /** Where the key that starts at a first sign ends, or -1. */
  const end = (text: string, from: number): number => {
    let at = from;
    for (const sign of rest) {
      sign.lastIndex = at;
      if (!sign.test(text)) return -1;
      at = sign.lastIndex;
    }
    return at;
  };
  return (said) => {
    const text = said.replace(whole, () => MASK);
    let out = "";
    let from = 0;
    first.lastIndex = 0;
    for (let m = first.exec(text); m; m = first.exec(text)) {
      const to = end(text, first.lastIndex);
      if (to >= 0) {
        out += text.slice(from, m.index) + MASK;
        from = to;
      }
      first.lastIndex = to < 0 ? m.index + 1 : to;
    }
    return out + text.slice(from);
  };
}
