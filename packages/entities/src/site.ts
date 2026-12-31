/**
 * Which web addresses an automation may ask (docs/internet.md, IN-04), said by their shape alone: nobody is asked for
 * the name, so the editor, the server and the download itself say the same with this one function. Pure on purpose:
 * no Node, the app imports it. Where the name leads is looked at when connecting (address.ts, web.ts).
 */

/** Why an address may not be asked, as a key each app words. */
export const SITE_FAULTS = [
  "shape", // not an address
  "long", // over `WEB_ADDRESS_MAX`
  "scheme", // not https
  "port", // a port of its own
  "user", // a name and a password in front
  "number", // an IP number instead of a name
  "private", // a name of a private network, or with no dot
  "key", // something that looks like a key in it
] as const;
export type SiteFault = (typeof SITE_FAULTS)[number];

/** The longest address, once whole (IN-10). */
export const WEB_ADDRESS_MAX = 500;

/** The endings that are never the public internet: what a home network, a tailnet and a machine call themselves. */
const PRIVATE_ENDINGS = [
  "local",
  "localhost",
  "localdomain",
  "internal",
  "intranet",
  "lan",
  "home",
  "corp",
  "private",
  "home.arpa",
  "ts.net",
  "test",
  "invalid",
  "onion",
] as const;

// Credential-bearing query names (the narrow list of Hermes' url_safety.py: words such as "key" or
// "code" are left out on purpose, ordinary pages use them).
const CREDENTIAL_PARAMS = new Set([
  "access_token",
  "api_key",
  "apikey",
  "auth_token",
  "authorization",
  "awsaccesskeyid",
  "client_secret",
  "credential",
  "credentials",
  "jwt",
  "password",
  "passwd",
  "secret",
  "session_id",
  "signature",
  "token",
  "x-amz-security-token",
  "x-amz-signature",
  "x_amz_security_token",
  "x_amz_signature",
]);

/** The first query parameter of `address` that carries a credential (with a value), if any. */
export function credentialParam(address: string): string | null {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  for (const [name, value] of url.searchParams)
    if (value && CREDENTIAL_PARAMS.has(name.toLowerCase())) return name;
  return null;
}

/** Why this address may not be asked, or null when its shape is right. */
export function siteFault(address: string): SiteFault | null {
  if (address.length > WEB_ADDRESS_MAX) return "long";
  // What the parser would drop or read another way (spaces, line breaks, `\`) is not an address as it is shown.
  if (/[\s\\]/.test(address)) return "shape";
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return "shape";
  }
  if (url.protocol !== "https:") return "scheme";
  if (!/^https:\/\/[^/?#]/i.test(address)) return "shape";
  if (url.username || url.password || /^[^/?#]*@/.test(address.slice("https://".length)))
    return "user";
  // The parser drops the port of always: any written one is refused.
  if (url.port || /:\d*$/.test(/^[^/?#]*/.exec(address.slice("https://".length))?.[0] ?? ""))
    return "port";
  const host = url.hostname;
  // The parser has already turned «0x7f.1» and «2130706433» into four numbers.
  if (host.startsWith("[") || /^\d+(\.\d+)*$/.test(host)) return "number";
  if (!host.includes(".") || host.endsWith(".") || host.startsWith(".")) return "private";
  if (PRIVATE_ENDINGS.some((e) => host === e || host.endsWith(`.${e}`))) return "private";
  return credentialParam(address) ? "key" : null;
}
