/**
 * What «Ajustes → Bancos» takes of what he writes (banks.ts), with nothing only a server has: the stand-in of the browser
 * specs refuses the same (e2e-boni/server-rules.ts, T-28).
 */

/** Where the bank's site comes back to; whoever registers the application gives it there too. */
export const CALLBACK = "/api/agent/banks/callback";
/** The longest name of an account among his movements. */
export const LABEL_MAX = 60;

/** The name as it is kept, or null when it is none. */
export function accountLabel(v: unknown): string | null {
  const label = typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
  return label && label.length <= LABEL_MAX ? label : null;
}

/** The address to come back to, or null: the provider takes https alone, and this is Boni's own page. */
export function backAddress(v: unknown): string | null {
  let url: URL;
  try {
    url = new URL(typeof v === "string" ? v : "");
  } catch {
    return null;
  }
  const good =
    url.protocol === "https:" && url.pathname === CALLBACK && !url.search && !url.username;
  return good && url.href.length <= 500 ? url.href : null;
}
