import type { Duplex } from "node:stream";
import { connect as tlsConnect } from "node:tls";

/**
 * A connection to a mail server by IMAP (RFC 9051 / 3501): it logs in, sends a command and waits for its answer with a
 * bound on the time and on what it holds. What each use of it may ask is its own closed list of commands (`allowed`): the
 * one that reads (imap.ts) and the one that leaves a draft (drafts.ts). Anything else is refused before it is sent, and
 * neither can send a mail. TLS always (port 993); tests pass `connect` to talk to a fake server without it.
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
  /**
   * "auth" (wrong user or password), "network", "timeout", "protocol", "refused" (a command not allowed), "unsure" (what it
   * was given went out and the answer never came).
   */
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

/** One untagged or tagged response: its line (literals replaced by `{n}`) and the literals in order. */
export interface Line {
  text: string;
  literals: Buffer[];
}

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

export abstract class ImapConnection {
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
  /** The commands this use of the mailbox may send. */
  protected abstract readonly allowed: ReadonlySet<string>;

  constructor(socket: Duplex, timeoutMs: number) {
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

  /** Connects and logs in, for the use of the mailbox that `made` is. */
  protected static async enter<T extends ImapConnection>(
    made: new (socket: Duplex, timeoutMs: number) => T,
    o: ImapOptions,
  ): Promise<T> {
    const timeoutMs = o.timeoutMs ?? 30_000;
    const socket =
      o.connect?.() ??
      tlsConnect({ host: o.host, port: o.port ?? 993, servername: o.host, minVersion: "TLSv1.2" });
    const r = new made(socket, timeoutMs);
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

  /**
   * One command; its untagged responses, or ImapError("protocol") when it ends in NO or BAD. `literal`: bytes that go after
   * it once the server says to go on («{n}» is added here); lost from then on, whether it did it is not known ("unsure").
   */
  protected async command(name: string, args = "", literal?: Uint8Array): Promise<Line[]> {
    if (!this.allowed.has(name))
      throw new ImapError("refused", `IMAP command not allowed: ${name}`);
    const tag = `B${++this.tag}`;
    this.held = 0;
    const size = literal ? ` {${literal.length}}` : "";
    this.socket.write(`${tag} ${name}${args ? ` ${args}` : ""}${size}\r\n`);
    const untagged: Line[] = [];
    const until = this.waited + ANSWER_WAITS * this.timeoutMs;
    let given = !literal;
    for (;;) {
      const line = await this.next(until - this.waited).catch((e) => {
        if (literal && given)
          throw new ImapError("unsure", "cut before the server said it was done");
        throw e;
      });
      if (!given && line.text.startsWith("+")) {
        given = true;
        this.socket.write(Buffer.concat([literal as Uint8Array, Buffer.from("\r\n")]));
        continue;
      }
      if (line.text.startsWith(`${tag} `)) {
        if (!/^\S+ OK\b/i.test(line.text))
          throw new ImapError("protocol", line.text.slice(tag.length + 1, 200));
        // Done before it asked for the bytes: they never went out.
        if (!given) throw new ImapError("protocol", "said it was done without taking it");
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

  /** The account's folders: each one's name as the server writes it, and its marks (RFC 6154), in small letters. */
  protected async folders(): Promise<{ name: string; flags: string[] }[]> {
    const out: { name: string; flags: string[] }[] = [];
    for (const l of await this.command("LIST", `"" "*"`)) {
      const m = /^\* LIST \(([^)]*)\) (?:"(?:[^"\\]|\\.)*"|NIL) (.+)$/i.exec(l.text);
      if (!m) continue;
      const said = (m[2] as string).trim();
      const name = /^\{\d+\}$/.test(said)
        ? l.literals[0]?.toString("utf8")
        : said.startsWith('"')
          ? said.slice(1, -1).replace(/\\(["\\])/g, "$1")
          : said;
      if (name)
        out.push({ name, flags: (m[1] as string).toLowerCase().split(/\s+/).filter(Boolean) });
    }
    return out;
  }

  /** The UIDs a search gives in the open folder, as the server orders them. */
  protected async found(criteria: string): Promise<string[]> {
    return (await this.command("UID SEARCH", criteria))
      .filter((l) => /^\* SEARCH\b/i.test(l.text))
      .flatMap((l) =>
        l.text
          .replace(/^\* SEARCH/i, "")
          .trim()
          .split(/\s+/),
      )
      .filter((x) => /^\d+$/.test(x));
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
