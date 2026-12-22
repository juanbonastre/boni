/** What went wrong with a connection or a download, in words that say what to look at: never a bare code. */
import { type Key, t } from "./i18n.ts";
import { RemoteError } from "./remote.ts";

/**
 * A server's address as typed, whole: a missing `https://` is added (`http://` for an address of the home network: a
 * number, a name with no dot or a port of its own). Null when it is no address.
 */
export function serverAddress(typed: string): string | null {
  const text = typed.trim().replace(/\/+$/, "");
  const [, scheme, rest = ""] = /^(https?:\/\/)?(.*)$/i.exec(text) ?? [];
  // A number may be an IPv6 one, in brackets: `[2001:db8::7]:8787`.
  const [, host = "", port] = /^(\[[\da-f:.]+\]|[^\s/:@]+)(:\d{1,5})?(\/\S*)?$/i.exec(rest) ?? [];
  if (!host) return null;
  const home = /^[\d.]+$/.test(host) || !/^[^[].*\./.test(host) || port !== undefined;
  const url = `${scheme?.toLowerCase() ?? (home ? "http://" : "https://")}${rest}`;
  return URL.canParse(url) ? url : null;
}

const hostOf = (url: string): string => (URL.canParse(url) ? new URL(url).host : url);

/** Why a server did not let this device in, or does not answer. */
export function serverProblem(e: unknown, url: string): string {
  const host = hostOf(url);
  if (e instanceof RemoteError) {
    if (e.kind === "unauthorized") return t("server.badLogin");
    if (e.kind === "too-many") return t("server.tooMany");
    if (e.kind === "network") return t("server.noAnswer", { host });
    if (e.transient || (e.status ?? 0) >= 500) return t("server.failing", { host });
  }
  // An answer Boni would not give: a page, a «not found».
  return t("server.notBoni", { host });
}

const FEED: readonly [RegExp, Key][] = [
  [/^not-ical$/, "external.notIcal"],
  [/ENOTFOUND|EAI_AGAIN|Unable to resolve host|ERR_NAME_NOT_RESOLVED/i, "external.noHost"],
  [/not public/i, "external.private"],
  [/too large/i, "external.tooLarge"],
  [/too long|timed? ?out/i, "external.slow"],
  [/HTTP 40[13]\b|credential/i, "external.denied"],
  [/HTTP 4(04|10)\b/i, "external.gone"],
  [/Too many redirects|HTTP \d/i, "external.failing"],
  [
    /ECONN|EHOSTUNREACH|ENETUNREACH|Failed to (fetch|connect)|NetworkError|network/i,
    "external.noAnswer",
  ],
  [/certificate|SSL|TLS/i, "external.certificate"],
];

/** Why an external calendar was not downloaded, from what the downloader said (the server's, the desktop's, the phone's). */
export function feedProblem(message = ""): string {
  const key = FEED.find(([said]) => said.test(message))?.[1] ?? "external.failing";
  const host = /(?:ENOTFOUND|EAI_AGAIN) (\S+)|resolve host "([^"]+)"/.exec(message);
  return t(key, { host: host?.[1] ?? host?.[2] ?? t("external.itsServer") });
}
