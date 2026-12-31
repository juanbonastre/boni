import { ImapConnection, ImapError, type ImapOptions, quote } from "./connection.ts";

/**
 * A read-only IMAP client (RFC 9051 / 3501), as small as Boni needs: log in, open a folder read-only, find
 * messages by UID or date, fetch them without marking them read. Read-only in three ways: the folder is
 * opened with EXAMINE, bodies are fetched with BODY.PEEK, and every command outside an allow-list is refused
 * before it is sent (no STORE, COPY, MOVE, EXPUNGE, APPEND, DELETE...). The credential itself can do more
 * (a Google app password can even send mail): it lives encrypted in Boni and only this code uses it.
 * The connection itself is connection.ts.
 */
const ALLOWED = new Set([
  "CAPABILITY",
  "LOGIN",
  "LIST",
  "EXAMINE",
  "UID SEARCH",
  "UID FETCH",
  "NOOP",
  "LOGOUT",
]);

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** A day as IMAP writes it in SEARCH SINCE ("17-Oct-2026"). */
export const imapDate = (day: string) => {
  const [y, m, d] = day.split("-").map(Number);
  return `${d}-${MONTHS[(m as number) - 1]}-${y}`;
};

export class ImapReader extends ImapConnection {
  protected readonly allowed = ALLOWED;

  static open(o: ImapOptions): Promise<ImapReader> {
    return ImapConnection.enter(ImapReader, o);
  }

  protected override command(name: string, args = "") {
    if (name === "UID FETCH" && /\bBODY\[/i.test(args))
      return Promise.reject(new ImapError("refused", "bodies are fetched with BODY.PEEK only"));
    return super.command(name, args);
  }

  /** UIDs of the messages after `afterUid`, or received since `day` (YYYY-MM-DD), ascending. */
  async search(q: { afterUid: number } | { since: string }): Promise<number[]> {
    const criteria =
      "afterUid" in q
        ? `UID ${Math.max(1, Math.floor(q.afterUid) + 1)}:*`
        : /^\d{4}-\d{2}-\d{2}$/.test(q.since)
          ? `SINCE ${imapDate(q.since)}`
          : null;
    if (!criteria) throw new ImapError("refused", "bad search");
    const uids = (await this.found(criteria)).map(Number);
    // "UID n:*" always matches the last message, even below n.
    const after = "afterUid" in q ? q.afterUid : 0;
    return [...new Set(uids)].filter((u) => u > after).sort((a, b) => a - b);
  }

  /**
   * One message's first `maxBytes` bytes (never marked read), its size, its arrival time and, from Gmail, its thread
   * id (a decimal number as text; `gmailThreadUrl` makes the address that opens it).
   */
  async fetch(
    uid: number,
    maxBytes = 2 * 1024 * 1024,
  ): Promise<{
    raw: Buffer;
    size: number;
    internalDate: string | null;
    gmailThread: string | null;
  } | null> {
    if (!Number.isInteger(uid) || uid <= 0) throw new ImapError("refused", "bad uid");
    const lines = await this.command(
      "UID FETCH",
      `${uid} (UID RFC822.SIZE INTERNALDATE${this.gmail ? " X-GM-THRID" : ""} BODY.PEEK[]<0.${Math.floor(maxBytes)}>)`,
    );
    const line = lines.find(
      (l) => /^\* \d+ FETCH/i.test(l.text) && new RegExp(`\\bUID ${uid}\\b`).test(l.text),
    );
    if (!line || !line.literals.length) return null;
    const size = Number(/RFC822\.SIZE (\d+)/i.exec(line.text)?.[1] ?? 0);
    const date = /INTERNALDATE "([^"]+)"/i.exec(line.text)?.[1];
    const parsed = date ? Date.parse(date.replace(/^(\d+)-(\w+)-(\d+)/, "$1 $2 $3")) : Number.NaN;
    return {
      raw: line.literals[line.literals.length - 1] as Buffer,
      size,
      internalDate: Number.isFinite(parsed) ? new Date(parsed).toISOString() : null,
      gmailThread: /X-GM-THRID (\d{1,20})/i.exec(line.text)?.[1] ?? null,
    };
  }

  /**
   * The Gmail thread of the message with this Message-ID in the open folder (task 68: a mail read before Boni kept
   * thread ids), or null: found by Gmail's own search (X-GM-RAW «rfc822msgid:»), read without its body.
   */
  async gmailThreadOf(messageId: string): Promise<string | null> {
    const id = messageId.trim().replace(/^<|>$/g, "");
    if (!this.gmail || !id || id.length > 300 || /[\s<>"']/.test(id)) return null;
    const uid = await this.uidOf(id);
    if (!uid) return null;
    const lines = await this.command("UID FETCH", `${uid} (UID X-GM-THRID)`);
    for (const l of lines) {
      const m = /X-GM-THRID (\d{1,20})/i.exec(l.text);
      if (m) return m[1] as string;
    }
    return null;
  }

  /** The UID of the message with this Message-ID (without <>) in the open folder: Gmail's own search, else HEADER. */
  private async uidOf(id: string): Promise<string | null> {
    const found = await this.found(
      this.gmail
        ? `X-GM-RAW ${quote(`rfc822msgid:${id}`)}`
        : `HEADER Message-ID ${quote(`<${id}>`)}`,
    );
    return found[0] ?? null;
  }

  /**
   * Whether the message with this Message-ID in the open folder was read (its `\Seen` flag; task 73: «si he abierto
   * el correo»), or null when it is not there. Only its flags are fetched, so nothing marks it read.
   */
  async seenOf(messageId: string): Promise<boolean | null> {
    const id = messageId.trim().replace(/^<|>$/g, "");
    if (!id || id.length > 300 || /[\s<>"']/.test(id)) return null;
    const uid = await this.uidOf(id);
    if (!uid) return null;
    const lines = await this.command("UID FETCH", `${uid} (UID FLAGS)`);
    for (const l of lines) {
      const m = /\bFLAGS \(([^()]*)\)/i.exec(l.text);
      if (m) return /(^|\s)\\Seen(\s|$)/i.test(m[1] as string);
    }
    return null;
  }

  /**
   * The folder with every message (RFC 6154's `\All`: Gmail's «All Mail», «Todos» in Spanish), by its flag and not its
   * name, which changes with the account's language; null when the server has none. Read-only: it only lists.
   */
  async allMailFolder(): Promise<string | null> {
    return (await this.folders()).find((f) => f.flags.includes("\\all"))?.name ?? null;
  }
}

/**
 * The address that opens a Gmail thread in that account (task 68, decided 2026-11-05: the mail itself opens, not
 * a search): its thread id in hex, and the account by its address so the right one opens when several
 * are signed in. Null for anything that is not a thread id.
 */
export function gmailThreadUrl(thread: string, account: string): string | null {
  if (!/^\d{1,20}$/.test(thread)) return null;
  const hex = BigInt(thread).toString(16);
  const who = /^[^\s@"<>]+@[^\s@"<>]+$/.test(account)
    ? `?authuser=${encodeURIComponent(account)}`
    : "";
  return `https://mail.google.com/mail/${who}#all/${hex}`;
}
