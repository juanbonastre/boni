/**
 * What a mail's Authentication-Results headers say (RFC 8601), and whether its sender is authenticated by them.
 *
 * Only the topmost header counts, and only when its authserv-id is the one the owner trusts (AU-250; decided
 * 2026-12-04: only the receiving side's header on top is read). The topmost is the last one added, by the side
 * that delivered the mail to his mailbox; everything below came before, and a mail can bring any of it, a header
 * that copies the trusted id included. A filter of his own that adds its header above the provider's is trusted by
 * its own id: «Autenticación» lists the servers seen on top. The sender is authenticated when that header says
 * `dmarc=pass` with `header.from` equal to the From address's domain, or `dkim=pass` with `header.d` equal to it. No
 * trusted id, another id on top, anything else: not authenticated.
 * Everything here came with the mail, from outside; the code reads it, never a model.
 */

/** One result of one header: the method, its result, and the two properties that name a domain. */
export interface AuthResult {
  method: string;
  result: string;
  /** `header.from` (DMARC), lower-case. */
  from?: string;
  /** `header.d` (DKIM), lower-case. */
  d?: string;
}
/** One Authentication-Results header: who wrote it (its authserv-id, lower-case) and its results. */
export interface AuthResults {
  authserv: string;
  results: AuthResult[];
}

/** At most this many headers and results are kept of one mail: a mail could bring any number. */
const MAX_HEADERS = 20;
const MAX_RESULTS = 20;

/** Drops RFC 5322 comments ("(…)", nested), outside quoted strings. */
function uncomment(s: string): string {
  let out = "";
  let depth = 0;
  let quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i] as string;
    if (quoted) {
      out += c;
      if (c === "\\" && i + 1 < s.length) out += s[++i];
      else if (c === '"') quoted = false;
    } else if (depth > 0) {
      if (c === "\\") i++;
      else if (c === "(") depth++;
      else if (c === ")") depth--;
    } else if (c === "(") {
      depth = 1;
      out += " ";
    } else {
      if (c === '"') quoted = true;
      out += c;
    }
  }
  return out;
}

/** Splits on `;` outside quoted strings. */
function split(s: string): string[] {
  const parts: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i] as string;
    if (quoted && c === "\\") {
      cur += c + (s[++i] ?? "");
      continue;
    }
    if (c === '"') quoted = !quoted;
    if (c === ";" && !quoted) {
      parts.push(cur);
      cur = "";
    } else cur += c;
  }
  parts.push(cur);
  return parts;
}

const unquote = (v: string) => (v.startsWith('"') ? v.slice(1, -1).replace(/\\(.)/g, "$1") : v);

/** One header's value as written: null when it has no authserv-id. */
export function parseAuthResults(value: string): AuthResults | null {
  const [head = "", ...rest] = split(uncomment(value));
  const authserv = (head.trim().split(/\s+/)[0] ?? "").toLowerCase();
  if (!/^[a-z0-9._-]{1,253}$/.test(authserv)) return null;
  const results: AuthResult[] = [];
  for (const part of rest) {
    const pairs = [
      ...part.matchAll(/(?<![a-z0-9_./-])([a-z0-9_./-]+)\s*=\s*("(?:[^"\\]|\\.)*"|[^\s;"]+)/gi),
    ];
    const [first, ...props] = pairs;
    if (!first || results.length >= MAX_RESULTS) continue;
    const method = (first[1] as string).toLowerCase().split("/", 1)[0] as string;
    if (method === "reason") continue;
    const r: AuthResult = { method, result: unquote(first[2] as string).toLowerCase() };
    for (const p of props) {
      const k = (p[1] as string).toLowerCase();
      const v = unquote(p[2] as string).toLowerCase();
      if (k === "header.from" && r.from === undefined) r.from = v;
      else if (k === "header.d" && r.d === undefined) r.d = v;
    }
    results.push(r);
  }
  return { authserv, results };
}

/** A mail's headers, in the order they come (topmost first), as the connector keeps them. */
export function authResultsOf(values: readonly string[]): AuthResults[] {
  return values
    .slice(0, MAX_HEADERS)
    .map(parseAuthResults)
    .filter((r): r is AuthResults => r !== null);
}

/**
 * Whether the mail from `from` (its From address) is authenticated by the server whose authserv-id is `trustedId`:
 * its topmost header has that id and says `dmarc=pass` for the From domain, or `dkim=pass` with that domain as `d`.
 * A header lower down is never read, whatever id it bears.
 */
export function authenticated(
  headers: readonly AuthResults[],
  from: string,
  trustedId: string | null | undefined,
): boolean {
  const id = (trustedId ?? "").trim().toLowerCase();
  const at = from.lastIndexOf("@");
  const domain = at > 0 ? from.slice(at + 1).toLowerCase() : "";
  if (!id || !domain) return false;
  const own = headers[0];
  if (!own || own.authserv !== id) return false;
  return own.results.some(
    (r) =>
      r.result === "pass" &&
      ((r.method === "dmarc" && r.from === domain) || (r.method === "dkim" && r.d === domain)),
  );
}
