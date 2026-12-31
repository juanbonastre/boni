/**
 * An answer to a mail as the bytes a mailbox keeps (RFC 5322): plain text alone, to one person, in its thread. Every
 * value of it that came from outside (the name, the subject, the identifiers) is encoded or left out, so that none can
 * add a header (docs/internet.md IN-21, IN-23).
 */
export interface ReplyMail {
  /** The mailbox's own address; none when it goes by another name, and his mail puts it. */
  from: string | null;
  to: { name: string; address: string };
  /** The subject of the mail it answers. */
  subject: string;
  text: string;
  /** Its own identifier, without <>. */
  messageId: string;
  /** The identifier of the mail it answers, and those of its thread before it, oldest first. */
  inReplyTo: string | null;
  references: readonly string[];
  date: Date;
}

/** An address that can be written in a header as it is: no quotes, spaces nor letters outside ASCII. */
export function plainAddress(s: string): boolean {
  return (
    s.length <= 254 &&
    /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(
      s,
    )
  );
}

/** Its subject: the one of the mail it answers with «Re: » before it, once. */
export function replySubject(subject: string): string {
  const s = clean(subject).slice(0, 300);
  return /^re\s*:/i.test(s) ? s : `Re: ${s}`.trim();
}

/** What says how a text is drawn or where a line ends, out: it is one line of what is seen. */
const clean = (s: string) =>
  s
    .replace(/[\p{Cc}\u2028\u2029]+/gu, " ")
    .replace(/\p{Cf}/gu, "")
    .replace(/\s+/g, " ")
    .trim();

/** RFC 2047: one or more encoded words of up to 75 characters, cut between letters. */
function words(s: string): string {
  const out: string[] = [];
  let part = "";
  for (const c of s) {
    if (Buffer.byteLength(part + c) > 45) {
      out.push(part);
      part = "";
    }
    part += c;
  }
  if (part) out.push(part);
  return out.map((p) => `=?UTF-8?B?${Buffer.from(p).toString("base64")}?=`).join("\r\n ");
}

const plainText = (s: string) => /^[\x20-\x7e]*$/.test(s) && !s.includes("=?") && s.length <= 60;

function person(p: { name: string; address: string }): string {
  const name = clean(p.name).slice(0, 100);
  // A name with an address in it would read as another recipient.
  if (!name || name.includes("@")) return `<${p.address}>`;
  if (!plainText(name)) return `${words(name)}\r\n <${p.address}>`;
  return `"${name.replace(/[\\"]/g, (c) => `\\${c}`)}" <${p.address}>`;
}

/** An instant as a header writes it: «Thu, 31 Dec 2026 10:05:09 +0000». */
const dateOf = (d: Date) => d.toUTCString().replace(/GMT$/, "+0000");

/** A Message-ID that can go in a header as it is; any other is left out. */
const isId = (s: string) => /^[\x21-\x3b\x3d\x3f-\x7e]{1,300}$/.test(s) && s.includes("@");

export function replyMail(m: ReplyMail): Uint8Array {
  if ((m.from !== null && !plainAddress(m.from)) || !plainAddress(m.to.address))
    throw new Error("bad-address");
  if (!isId(m.messageId)) throw new Error("bad-identifier");
  const subject = replySubject(m.subject);
  const before = [...new Set([...m.references, ...(m.inReplyTo ? [m.inReplyTo] : [])])].filter(
    isId,
  );
  const lines = [
    ...(m.from === null ? [] : [`From: <${m.from}>`]),
    `To: ${person(m.to)}`,
    `Subject: ${plainText(subject) ? subject : words(subject)}`,
    `Date: ${dateOf(m.date)}`,
    `Message-ID: <${m.messageId}>`,
    ...(m.inReplyTo && isId(m.inReplyTo) ? [`In-Reply-To: <${m.inReplyTo}>`] : []),
    ...(before.length ? [`References: ${before.map((id) => `<${id}>`).join("\r\n ")}`] : []),
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: base64",
  ];
  const text = m.text.replace(/\r\n?|\n/g, "\r\n");
  const body = Buffer.from(text)
    .toString("base64")
    .replace(/.{76}(?=.)/g, "$&\r\n");
  return Buffer.from(`${lines.join("\r\n")}\r\n\r\n${body}\r\n`, "latin1");
}
