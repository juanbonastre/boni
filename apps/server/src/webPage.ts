/**
 * Reading a web page from the chat, on the server's side (docs/internet.md IN-33, D-154): the page asked with the narrow
 * request of @boni/net (`askWeb`: public addresses only, `https`, a `GET` with nothing of his), its text taken out here, with
 * no browser and no script run, and today's pages counted. Who may ask, and which address, is the core's (`page.ts` of
 * @boni/agent, P35). The switch is the one of searching: whether the conversation goes out to the internet at all.
 */
import { PAGE_LIMITS, type PageRead, type Pages, ToolError } from "@boni/agent";
import { pageText } from "@boni/mail";
import { askWeb, type WebAnswer, WebError, type WebKeyHeader } from "@boni/net";
import type { UserStore } from "@boni/store";
import { dayOf } from "./automations/mailCap.ts";
import { searchOn } from "./webSearch.ts";

const COUNT = "page";

export const pagesToday = (store: UserStore, now: number, zone: string): number =>
  store.journal.spent(dayOf(now, zone), COUNT);

/** How a page is asked: a test puts its own. */
export type AskPage = (address: string) => Promise<WebAnswer>;
/**
 * The narrow request for a page, of the chat and of an automation's «Consultar una web» that reads one (D-165): only the
 * second may bring a key of the owner's (IN-30).
 */
export const askPage = (address: string, key?: WebKeyHeader): Promise<WebAnswer> =>
  askWeb(address, {
    maxBytes: PAGE_LIMITS.bytes,
    timeoutMs: PAGE_LIMITS.timeoutMs,
    redirects: PAGE_LIMITS.redirects,
    page: true,
    ...(key ? { key } : {}),
  });

const WHY: Readonly<Record<WebError["code"], string>> = {
  // Within its own site: round and round until it leaves a cookie, or to an address with a session in it.
  shape: "page-loop",
  redirects: "page-loop",
  "other-site": "page-moved",
  keyed: "page-moved",
  "not-public": "page-private",
  certificate: "page-certificate",
  "no-answer": "page-silent",
  "too-large": "page-large",
};

/** The character set a page says of itself, when its answer says none: in its first letters, as browsers look for it. */
const META = /<meta\s[^<>]{0,300}?charset\s{0,5}=\s{0,5}["']?([a-z0-9_-]{2,40})/i;

/** What a text may start with to say how it is written: over anything else that says it. */
const MARKS: readonly [Buffer, string][] = [
  [Buffer.from([0xef, 0xbb, 0xbf]), "utf-8"],
  [Buffer.from([0xff, 0xfe]), "utf-16le"],
  [Buffer.from([0xfe, 0xff]), "utf-16be"],
];
/** The bytes as text: by what the answer says, by what the page says, else UTF-8, else the Windows of before. */
function decoded(type: string, body: Buffer): string {
  const mark = MARKS.find(([bytes]) => body.subarray(0, bytes.length).equals(bytes))?.[1];
  const meta = META.exec(body.subarray(0, 2_048).toString("latin1"))?.[1];
  const said =
    mark ??
    /charset\s{0,5}=\s{0,5}"?([a-z0-9_-]{2,40})/i.exec(type)?.[1] ??
    // Read letter by letter to find it, so it cannot be in one of two bytes a letter, whatever it says.
    (meta && /^utf-?16/i.test(meta) ? "utf-8" : meta);
  for (const as of [...(said ? [said] : []), "utf-8"])
    try {
      return new TextDecoder(as, { fatal: true }).decode(body);
    } catch {
      // Not that one, or one nobody knows.
    }
  // A letter cut in two does not make the rest of the page another's: more whole ones than broken say it is UTF-8.
  const most = new TextDecoder("utf-8").decode(body);
  const broken = most.split("\ufffd").length - 1;
  if ((most.match(/[\u0080-\ufffc]/g)?.length ?? 0) > broken) return most;
  return new TextDecoder("windows-1252").decode(body);
}

/** At most `max` letters, cut where a line or a word ends when one is near. */
function start(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = text.slice(0, max);
  const at = Math.max(head.lastIndexOf("\n"), head.lastIndexOf(" "));
  return at > max * 0.9 ? head.slice(0, at) : head.replace(/[\ud800-\udbff]$/, "");
}

/**
 * What an answer says, as a page read by someone; throws why it says nothing. `mask`: what takes out of it the key it was
 * asked with (IN-37), before anything is cut, as half a key is not found after.
 */
export function readPage(answer: WebAnswer, mask: (text: string) => string = (x) => x): PageRead {
  if (answer.status < 200 || answer.status >= 300)
    throw new ToolError(`page-status-${answer.status}`);
  const mime = (answer.type.split(";")[0] as string).trim().toLowerCase();
  const html = mime === "text/html" || mime === "application/xhtml+xml";
  if (
    mime === "application/pdf" ||
    /^(?:ï»¿)?\s{0,20}%PDF-/.test(answer.body.subarray(0, 40).toString("latin1"))
  )
    throw new ToolError("page-pdf");
  if (!html && mime !== "" && !mime.startsWith("text/")) throw new ToolError("page-type");
  const raw = mask(decoded(answer.type, answer.body));
  if (raw.includes("\u0000")) throw new ToolError("page-type");
  const read =
    html || /^\s*<(?:!doctype|html)/i.test(raw)
      ? pageText(raw)
      : { title: "", text: raw.trim(), cut: false };
  const page = { title: mask(read.title), text: mask(read.text), cut: read.cut };
  // Nothing to read without running its scripts, which nobody does here.
  if (!/[\p{L}\p{N}]/u.test(page.text)) throw new ToolError("page-empty");
  const text = start(page.text, PAGE_LIMITS.text);
  return {
    address: answer.address,
    title: start(page.title, PAGE_LIMITS.title) || new URL(answer.address).hostname,
    text,
    whole: !page.cut && text.length === page.text.length,
  };
}

/** What reads pages for one account. */
export function accountPages(o: {
  store: () => UserStore;
  now: () => number;
  zone: string;
  ask?: AskPage | undefined;
}): Pages {
  return {
    on: () => searchOn(o.store()),
    left: () => Math.max(0, PAGE_LIMITS.perDay - pagesToday(o.store(), o.now(), o.zone)),
    asked: () => o.store().journal.spend(dayOf(o.now(), o.zone), COUNT, 1),
    read: async (address) => {
      try {
        return readPage(await (o.ask ?? askPage)(address));
      } catch (e) {
        throw e instanceof WebError ? new ToolError(WHY[e.code]) : e;
      }
    },
  };
}
