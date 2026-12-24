import type { Duplex } from "node:stream";
import { connect as tlsConnect } from "node:tls";

/**
 * A read-only IMAP client (RFC 9051 / 3501), as small as Boni needs: log in, open a folder read-only, find
 * messages by UID or date, fetch them without marking them read. Read-only in three ways: the folder is
 * opened with EXAMINE, bodies are fetched with BODY.PEEK, and every command outside an allow-list is refused
 * before it is sent (no STORE, COPY, MOVE, EXPUNGE, APPEND, DELETE...). The credential itself can do more
 * (a Google app password can even send mail): it lives encrypted in Boni and only this code uses it.
 * TLS always (port 993); tests pass `connect` to talk to a fake server without it.
 */
export interface ImapOptions {
  host: string;
  port?: number;
  user: string;
  password: string;
  /** How long one line of an answer may take (30 s); a whole answer and a connection, `ANSWER_WAITS` and `OPEN_WAITS` of it. */
  timeoutMs?: number;
  /** Tests only: the connection (plain TCP to a fake server). */
  connect?: () => Duplex;
}

export class ImapError extends Error {
  /** "auth" (wrong user or password), "network", "timeout", "protocol", "refused" (a command not allowed). */
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

/** One untagged or tagged response: its line (literals replaced by `{n}`) and the literals in order. */
interface Line {
  text: string;
  literals: Buffer[];
}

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
const MAX_LITERAL = 30 * 1024 * 1024;
/** Bytes of one line, at most (a search's answer is one line with every number). */
const MAX_LINE = 8 * 1024 * 1024;
/** Bytes a server may answer to one command, at most, each line counted as `LINE_COST` more: what is held of it. */
const MAX_ANSWER = 64 * 1024 * 1024;
const LINE_COST = 200;
/**
 * How long the server is waited for, in times what one line may take: a whole answer (2 minutes) and all of a
 * connection's (10 minutes). Counted while waiting and not from when it opened, so what is done with each mail takes
 * nothing of it. Without them a server that answers a line every few seconds keeps a check of the mailbox for hours
 * (task 242).
 */
const ANSWER_WAITS = 4;
const OPEN_WAITS = 20;

/**
 * A login refused for a reason that passes: RFC 5530's response codes, and what Gmail says without one. Never one whose
 * code says it is the password, whatever its words («Invalid password, try again»).
 */
const PASSING =
  /^NO (?!\[(?:AUTHENTICATIONFAILED|AUTHORIZATIONFAILED|EXPIRED)\])(?:\[(?:UNAVAILABLE|INUSE|LIMIT|SERVERBUG)\]|.*\b(?:too many (?:simultaneous )?(?:connections|sessions)|temporar(?:y|ily)|try again later)\b)/i;

/** A string as an IMAP quoted string; CR and LF can never be in one (they would end the command). */
export function quote(s: string): string {
  if (/[\r\n\0]/.test(s)) throw new ImapError("refused", "a value with a line break");
  return `"${s.replace(/[\\"]/g, (c) => `\\${c}`)}"`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** A day as IMAP writes it in SEARCH SINCE ("17-Oct-2026"). */
export const imapDate = (day: string) => {
  const [y, m, d] = day.split("-").map(Number);
  return `${d}-${MONTHS[(m as number) - 1]}-${y}`;
};

export class ImapReader {
  private socket: Duplex;
  private buf = Buffer.alloc(0);
  /** What arrived after `buf` and cannot end a response yet, so it is joined once and not at each piece (A-55). */
  private more: Buffer[] = [];
  private size = 0;
  /** Bytes a literal under way needs; 0 while a line's end is what is awaited. */
  private need = 0;
  /** The response under way: what was read of it is not read again when more arrives. */
  private under: Line = { text: "", literals: [] };
  /** What was held of the answer to the command under way. */
  private held = 0;
  private lines: Line[] = [];
  private waiting: (() => void) | null = null;
  private failed: ImapError | null = null;
  private tag = 0;
  private timeoutMs: number;
  /** How long the server was waited for, since the connection opened. */
  private waited = 0;
  /**
   * The server speaks Gmail's extension (X-GM-EXT-1, task 68): a mail's thread id is fetched with it, so the app can
   * open the mail itself in Gmail instead of a search.
   */
  gmail = false;

  private constructor(socket: Duplex, timeoutMs: number) {
    this.socket = socket;
    this.timeoutMs = timeoutMs;
    socket.on("data", (d: Buffer) => {
      if (this.failed) return;
      const last = this.more.at(-1) ?? this.buf;
      const ends = d.includes("\r\n") || (d[0] === 10 && last[last.length - 1] === 13);
      this.more.push(d);
      this.size += d.length;
      if (this.need ? this.size < this.need : !ends) {
        if (!this.need && this.size > MAX_LINE) this.tooLarge("a line too large");
        return;
      }
      this.buf = Buffer.concat([this.buf, ...this.more]);
      this.more = [];
      this.parse();
      this.size = this.buf.length;
    });
    socket.on("error", (e) => this.fail(new ImapError("network", e.message)));
    socket.on("close", () => this.fail(new ImapError("network", "connection closed")));
  }

  static async open(o: ImapOptions): Promise<ImapReader> {
    const timeoutMs = o.timeoutMs ?? 30_000;
    const socket =
      o.connect?.() ??
      tlsConnect({ host: o.host, port: o.port ?? 993, servername: o.host, minVersion: "TLSv1.2" });
    const r = new ImapReader(socket, timeoutMs);
    const greeting = await r.next();
    if (!/^\* (OK|PREAUTH)\b/i.test(greeting.text))
      throw new ImapError("protocol", "the server did not greet");
    let after: Line[];
    try {
      after = await r.command("LOGIN", `${quote(o.user)} ${quote(o.password)}`);
    } catch (e) {
      r.close();
      // Refused for now (too many connections, a server that is down for a while): not the password's fault.
      if (e instanceof ImapError && e.code === "protocol" && !PASSING.test(e.message))
        throw new ImapError("auth", "the server refused the user or password");
      throw e;
    }
    // Its capabilities: said after the login by most servers (Gmail does), else asked; a server that does not
    // answer is taken as plain IMAP.
    let caps = after.find((l) => /^\* CAPABILITY\b/i.test(l.text))?.text ?? "";
    if (!caps)
      caps =
        (await r.command("CAPABILITY").catch(() => [] as Line[])).find((l) =>
          /^\* CAPABILITY\b/i.test(l.text),
        )?.text ?? "";
    r.gmail = /\bX-GM-EXT-1\b/i.test(caps);
    return r;
  }

  private fail(e: ImapError) {
    if (!this.failed) this.failed = e;
    this.waiting?.();
  }

  private tooLarge(what: string) {
    this.fail(new ImapError("protocol", what));
    this.socket.destroy();
    this.buf = Buffer.alloc(0);
    this.more = [];
    this.lines = [];
  }

  /** Splits what arrived into responses, a literal `{n}` at a line's end being the next n bytes. */
  private parse() {
    let at = 0;
    for (;;) {
      if (this.need) {
        if (this.buf.length < at + this.need) break;
        this.under.literals.push(Buffer.from(this.buf.subarray(at, at + this.need)));
        at += this.need;
        this.need = 0;
      }
      const eol = this.buf.indexOf("\r\n", at);
      if (eol < 0) break;
      const piece = this.buf.subarray(at, eol).toString("latin1");
      const n = Number(/\{(\d{1,9})\}$/.exec(piece)?.[1] ?? -1);
      if (n > MAX_LITERAL) {
        this.tooLarge("a literal too large");
        return;
      }
      this.under.text += piece;
      this.held += eol + 2 - at + Math.max(n, 0) + LINE_COST;
      at = eol + 2;
      if (this.held > MAX_ANSWER) {
        this.tooLarge("an answer too large");
        return;
      }
      if (n === 0) this.under.literals.push(Buffer.alloc(0));
      else if (n > 0) this.need = n;
      if (n >= 0) continue;
      this.lines.push(this.under);
      this.under = { text: "", literals: [] };
      this.waiting?.();
    }
    this.buf = this.buf.subarray(at);
  }

  /** The next line, waited for up to `most` more of its command's time. */
  private next(most = this.timeoutMs): Promise<Line> {
    const from = performance.now();
    const left = Math.max(
      0,
      Math.min(this.timeoutMs, most, OPEN_WAITS * this.timeoutMs - this.waited),
    );
    const line = new Promise<Line>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting = null;
        const e = new ImapError("timeout", "the server did not answer in time");
        this.fail(e);
        reject(e);
        this.socket.destroy();
      }, left);
      const check = () => {
        const line = this.lines.shift();
        if (line) {
          clearTimeout(timer);
          this.waiting = null;
          resolve(line);
        } else if (this.failed) {
          clearTimeout(timer);
          this.waiting = null;
          reject(this.failed);
        } else this.waiting = check;
      };
      check();
    });
    return line.finally(() => {
      this.waited += performance.now() - from;
    });
  }

  /** One command; its untagged responses, or ImapError("protocol") when it ends in NO or BAD. */
  private async command(name: string, args = ""): Promise<Line[]> {
    if (!ALLOWED.has(name)) throw new ImapError("refused", `IMAP command not allowed: ${name}`);
    if (name === "UID FETCH" && /\bBODY\[/i.test(args))
      throw new ImapError("refused", "bodies are fetched with BODY.PEEK only");
    const tag = `B${++this.tag}`;
    this.held = 0;
    this.socket.write(`${tag} ${name}${args ? ` ${args}` : ""}\r\n`);
    const untagged: Line[] = [];
    const until = this.waited + ANSWER_WAITS * this.timeoutMs;
    for (;;) {
      const line = await this.next(until - this.waited);
      if (line.text.startsWith(`${tag} `)) {
        if (!/^\S+ OK\b/i.test(line.text))
          throw new ImapError("protocol", line.text.slice(tag.length + 1, 200));
        return untagged;
      }
      untagged.push(line);
    }
  }

  /** Opens a folder read-only: its UIDVALIDITY (UIDs mean nothing across a change of it) and size. */
  async examine(
    folder = "INBOX",
  ): Promise<{ uidValidity: number; uidNext: number; exists: number }> {
    const lines = await this.command("EXAMINE", quote(folder));
    const num = (re: RegExp) => {
      for (const l of lines) {
        const m = re.exec(l.text);
        if (m) return Number(m[1]);
      }
      return 0;
    };
    return {
      uidValidity: num(/\[UIDVALIDITY (\d+)\]/i),
      uidNext: num(/\[UIDNEXT (\d+)\]/i),
      exists: num(/^\* (\d+) EXISTS/i),
    };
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
    const lines = await this.command("UID SEARCH", criteria);
    const uids = lines
      .filter((l) => /^\* SEARCH\b/i.test(l.text))
      .flatMap((l) =>
        l.text
          .replace(/^\* SEARCH/i, "")
          .trim()
          .split(/\s+/),
      )
      .filter((x) => /^\d+$/.test(x))
      .map(Number);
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
    const found = await this.command(
      "UID SEARCH",
      this.gmail
        ? `X-GM-RAW ${quote(`rfc822msgid:${id}`)}`
        : `HEADER Message-ID ${quote(`<${id}>`)}`,
    );
    return (
      found
        .filter((l) => /^\* SEARCH\b/i.test(l.text))
        .flatMap((l) =>
          l.text
            .replace(/^\* SEARCH/i, "")
            .trim()
            .split(/\s+/),
        )
        .find((x) => /^\d+$/.test(x)) ?? null
    );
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
    const lines = await this.command("LIST", `"" "*"`);
    for (const l of lines) {
      const m = /^\* LIST \(([^)]*)\) (?:"(?:[^"\\]|\\.)*"|NIL) (.+)$/i.exec(l.text);
      if (!m || !/(^|\s)\\All(\s|$)/i.test(m[1] as string)) continue;
      const name = (m[2] as string).trim();
      if (/^\{\d+\}$/.test(name)) return l.literals[0]?.toString("utf8") ?? null;
      if (name.startsWith('"')) return name.slice(1, -1).replace(/\\(["\\])/g, "$1");
      return name;
    }
    return null;
  }

  close(): void {
    if (!this.failed && this.socket.writable) {
      this.socket.write(`B${++this.tag} LOGOUT\r\n`);
      this.socket.end();
    }
    this.failed ??= new ImapError("network", "closed");
  }

  /** Tests: a command as an attacker-controlled caller would try it. */
  _try(name: string, args = ""): Promise<Line[]> {
    return this.command(name, args);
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
