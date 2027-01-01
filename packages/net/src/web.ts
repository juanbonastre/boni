import type { LookupAddress } from "node:dns";
import https from "node:https";
import { headerFault, keyFault, siteFault } from "@boni/entities";
import { isBlockedAddress } from "./address.ts";
import { NetSafetyError, safeLookup, systemResolve } from "./fetch.ts";

/**
 * One request to a web, of an automation (docs/internet.md, IN-01, IN-04, IN-10) or for a page the owner asks to read in
 * the chat (`page`, IN-33): narrower than `fetchText`, which the
 * calendars use and which accepts `http`, any port and a redirect to another site.
 *
 * It only reads: `GET`, no body, no cookies, and always the same headers, so nothing but the address says anything; with a
 * key of the owner's (`key`, IN-30), one header more, and then no redirect is followed at all (IN-36). `https` at its usual port with a certificate valid for that name; public addresses only, looked at when
 * connecting; a redirect is followed only within the same site. It gives the answer's bytes as they came, with what
 * they say to be: reading them is the caller's.
 */
export interface WebAnswer {
  status: number;
  /** The `content-type` it came with, as it came; empty when it said none. */
  type: string;
  body: Buffer;
  /** Where it ended, after what it sent to within the site. */
  address: string;
}

/** Why there is no answer. `shape`: the address may not be asked (`siteFault`). */
export class WebError extends Error {
  readonly code:
    | "shape"
    | "not-public"
    | "certificate"
    | "no-answer"
    | "other-site"
    | "redirects"
    | "keyed"
    | "too-large";
  /** `other-site` and `keyed`: the host it wanted to send to. */
  readonly host: string | undefined;
  constructor(code: WebError["code"], message: string, host?: string) {
    super(message);
    this.name = "WebError";
    this.code = code;
    this.host = host;
  }
}

/** Tests only, against a server of the test itself: never read from a setting nor from the environment. */
export interface WebTestOptions {
  resolve?: (host: string) => Promise<LookupAddress[]>;
  isBlocked?: (ip: string) => boolean;
  /** Connects to this port while the address keeps the usual one. */
  port?: number;
  /** The certificate of the test's server. */
  ca?: string;
}

/** The header a key goes in, as `keyHeader` of @boni/entities writes it. */
export interface WebKeyHeader {
  name: string;
  value: string;
}

const HEADERS = {
  accept: "application/json, text/csv;q=0.9, text/plain;q=0.8",
  "accept-encoding": "identity",
  "user-agent": "Boni",
} as const;
/** For a page someone reads: the page before the data a site may have at the same address. */
const PAGE_HEADERS = {
  ...HEADERS,
  accept: "text/html, application/xhtml+xml;q=0.9, text/plain;q=0.8, */*;q=0.1",
} as const;

type Once = { status: number; location: string | null; type: string; body: Buffer };

function getOnce(
  url: URL,
  maxBytes: number,
  headers: Readonly<Record<string, string>>,
  signal: AbortSignal,
  test: WebTestOptions,
): Promise<Once> {
  const lookup = safeLookup(test.resolve ?? systemResolve, test.isBlocked ?? isBlockedAddress);
  return new Promise((resolve, reject) => {
    const large = () => reject(new WebError("too-large", "the answer is too large"));
    const req = https.request(
      url,
      {
        method: "GET",
        agent: false,
        lookup,
        signal,
        headers,
        rejectUnauthorized: true,
        ...(test.port === undefined ? {} : { port: test.port }),
        ...(test.ca === undefined ? {} : { ca: test.ca }),
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const type = res.headers["content-type"] ?? "";
        const location = status >= 300 && status < 400 ? (res.headers.location ?? null) : null;
        if (location !== null || status < 200 || status >= 300) {
          // What an error or a redirect says is not read.
          res.destroy();
          resolve({ status, location, type, body: Buffer.alloc(0) });
          return;
        }
        if (Number(res.headers["content-length"] ?? 0) > maxBytes) {
          large();
          res.destroy();
          return;
        }
        const parts: Buffer[] = [];
        let size = 0;
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > maxBytes) {
            // Settle first: once cut, the response may still end as if nothing happened.
            large();
            res.destroy();
            return;
          }
          parts.push(chunk);
        });
        res.on("end", () =>
          // One cut before its end is no answer: never half of it.
          res.complete
            ? resolve({ status, location: null, type, body: Buffer.concat(parts) })
            : reject(new WebError("no-answer", "the answer was cut")),
        );
        res.on("error", reject);
      },
    );
    req.on("error", reject);
    req.end();
  });
}

/** The codes Node gives a certificate it does not take: whatever begins so, and the ones of OpenSSL by name. */
const isCertificate = (code: string) =>
  code.startsWith("ERR_TLS_CERT") ||
  code.startsWith("CERT_") ||
  code.startsWith("UNABLE_TO_") ||
  code.includes("SELF_SIGNED") ||
  code === "HOSTNAME_MISMATCH";

function errorOf(e: unknown): WebError {
  if (e instanceof WebError) return e;
  if (e instanceof NetSafetyError) return new WebError("not-public", e.message);
  const code = String((e as NodeJS.ErrnoException)?.code ?? "");
  if (isCertificate(code))
    return new WebError("certificate", `its certificate is refused: ${code}`);
  return new WebError("no-answer", `no answer${code ? `: ${code}` : ""}`);
}

/** The same site for whoever wrote its address: with «www.» or without it. */
const bare = (url: URL): string => url.origin.replace("://www.", "://");

/**
 * Asks one address (see above). Any status is an answer; what is not one throws `WebError`. With a `key`, one that
 * redirects is `keyed`: where it goes next is the site's word, and the key was given for this address.
 */
export async function askWeb(
  address: string,
  o: { maxBytes: number; timeoutMs: number; redirects: number; page?: boolean; key?: WebKeyHeader },
  test: WebTestOptions = {},
): Promise<WebAnswer> {
  const fixed: Readonly<Record<string, string>> = o.page ? PAGE_HEADERS : HEADERS;
  if (o.key && (headerFault(o.key.name) || keyFault(o.key.value.replace(/^Bearer /, ""))))
    throw new WebError("shape", "the key cannot go in a header");
  const headers = o.key ? { ...fixed, [o.key.name]: o.key.value } : fixed;
  const signal = AbortSignal.timeout(o.timeoutMs);
  let url: URL | null = null;
  let next = address;
  for (let hop = 0; hop <= o.redirects; hop++) {
    const fault = siteFault(next);
    if (fault) throw new WebError("shape", `the address may not be asked: ${fault}`);
    url = new URL(next);
    let r: Once;
    try {
      r = await getOnce(url, o.maxBytes, headers, signal, test);
    } catch (e) {
      throw errorOf(e);
    }
    if (r.location === null)
      return { status: r.status, type: r.type, body: r.body, address: url.href };
    let to: URL;
    try {
      to = new URL(r.location, url);
    } catch {
      throw new WebError("redirects", "it sends nowhere");
    }
    if (o.key) throw new WebError("keyed", "a request with a key follows no redirect", to.hostname);
    // Another site, another port or `http` is another place: the owner allowed this one.
    if (o.page ? bare(to) !== bare(url) : to.origin !== url.origin)
      throw new WebError("other-site", "it sends to another site", to.hostname);
    next = to.href;
  }
  throw new WebError("redirects", "too many redirects");
}
