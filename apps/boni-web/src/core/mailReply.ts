/**
 * The answer to a mail as its card shows it (docs/internet.md F20b, D-146): what the server says of whom it goes to and
 * of the text, read again here, and what the card works out itself as he corrects it. Nothing of it is ever markup.
 */
import { LIST_READERS, type ListReaders, oneOf } from "@boni/entities/shared";

/** What the server takes: the answer, and what he says to have it written. */
export const REPLY_MAX = 10_000;
export const SAY_MAX = 2_000;

export interface MailReply {
  /** The mail it answers, by its id. */
  mail: string;
  to: { name: string; address: string };
  subject: string;
  /** The automation that prepared it, by its name; null when he asked for it. */
  by: string | null;
  text: string;
  /** The text as it was written: what the server leaves when it is told no other. */
  written: string;
  /** The mail asked to be answered at another address («»: it is from before that was kept, so it is not known). */
  replyTo: string | null;
  /** Nobody proved that its sender wrote it. */
  unproved: boolean;
  /** It came through a list: the answer goes to who wrote it, or to everyone in it, or it is not known. */
  list: ListReaders | null;
  /** The mail was changed here since it came. */
  touched: boolean;
  /** Addresses in the text that neither he nor the mail gave. */
  links: string[];
  /** What the mail asks for that he did not say and the text leaves out. */
  asks: string[];
  /** Warnings on the address, the name or the subject (`mark.*`). */
  marks: string[];
  /** Another mail of the conversation came after it was written. */
  later: boolean;
  /** It was cut while it was left: it may be in his drafts already. */
  unsure: boolean;
  /** It is being left at this moment, from here or from another device. */
  leaving: boolean;
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const texts = (v: unknown) =>
  (Array.isArray(v) ? v : []).filter((x): x is string => typeof x === "string").slice(0, 20);

/** `view`: the card kept with the proposal. `now`: what the server says of it at this moment. */
export function parseMailReply(view: unknown, now: unknown): MailReply | null {
  const r = isObj(view) ? view.reply : null;
  if (!isObj(r) || !isObj(r.to)) return null;
  const mail = text(r.mail, 80);
  const address = text(r.to.address, 400);
  if (!mail || !address) return null;
  const warn = isObj(r.warn) ? r.warn : {};
  const at = isObj(now) ? now : {};
  return {
    mail,
    to: { name: text(r.to.name, 400), address },
    subject: text(r.subject, 1000),
    by: isObj(r.by) ? text(r.by.name, 200) : null,
    // What he had when it could not be left, from here or from another device.
    text: text(at.text, REPLY_MAX) || text(r.text, REPLY_MAX),
    written: text(r.text, REPLY_MAX),
    replyTo: typeof warn.replyTo === "string" ? warn.replyTo.slice(0, 400) : null,
    unproved: warn.unproved === true,
    list: oneOf(LIST_READERS, warn.list),
    touched: warn.touched === true,
    links: texts(r.links),
    asks: texts(r.asks).map((x) => x.slice(0, 100)),
    marks: texts(r.marks),
    later: at.later === true,
    unsure: at.unsure === true,
    leaving: at.leaving === true,
  };
}

/** The server's own (`replyGaps` of @boni/agent). */
const GAP = /(?:[[［][\s*_]*faltan?(?![\p{L}\p{N}])|[(（][\s*_]*faltan?\s?:)[^\])］）\n]*/iu;
/** The first gap left for him to fill («[falta: el día]»), where it is in the text; null with none. */
export function replyGapAt(said: string): { start: number; end: number } | null {
  const at = GAP.exec(said);
  if (!at) return null;
  const end = at.index + at[0].length;
  return { start: at.index, end: /[\])］）]/.test(said[end] ?? "") ? end + 1 : end };
}

/** The addresses that nobody gave and are still in the text he has now. */
export const linksLeft = (links: readonly string[], said: string) =>
  links.filter((l) => said.includes(l));
