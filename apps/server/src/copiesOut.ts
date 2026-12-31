/**
 * The account's copies (backups.ts), given to its own desktop app to keep on another computer (task 359, D-115): the
 * list of them, and a file of them a part at a time. Only what is sealed leaves: the account's own copies, their files,
 * and system.db's copy sealed with secret.key (`sealSystemCopy`), which is never here itself. The disk is read a part at a
 * time, one for everybody: whoever asks sets the pace.
 */
import { createHash, createHmac } from "node:crypto";
import { open, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { type CopiesSeen, type CopyState, SEALED, SYSTEM_SEALED } from "./backups.ts";

/** The most of a file given at once. */
export const COPY_PART = 4 * 1024 * 1024;

/** A file as it is now: whoever has one with this size and this instant (epoch ms) has it. */
interface OutFile {
  name: string;
  size: number;
  made: number;
}
export interface CopiesList {
  /** Which data these copies are of: another server, or an account made again, never continues the ones kept elsewhere. */
  id: string;
  /** The account's sealed copies, with the list of the files each names. */
  copies: (OutFile & { state: CopyState; list: OutFile | null })[];
  system: OutFile[];
  /** False: this account does not keep the server, so `system` is empty and its copies are whole without it. */
  keeps: boolean;
  files: OutFile[];
}

/** Requests at once, in all: each holds a part in memory until it is sent, and a computer asks for one at a time. */
const AT_ONCE = 8;

const FILE = /^[0-9a-f]{64}$/;
const LIST = ".files";

export class CopiesOut {
  private seen: CopiesSeen;
  private keyOf: (account: number) => Buffer;
  /** Who keeps the server: system.db is everybody's, so its copy goes to nobody else (DT-54). */
  private keeps: (account: number) => boolean;
  private last: Promise<unknown> = Promise.resolve();
  private going = 0;

  constructor(
    seen: CopiesSeen,
    keyOf: (account: number) => Buffer,
    keeps: (account: number) => boolean,
  ) {
    this.seen = seen;
    this.keyOf = keyOf;
    this.keeps = keeps;
  }

  /** Room for one more request, to be left with what it gives; null when there are too many. */
  enter(): (() => void) | null {
    if (this.going >= AT_ONCE) return null;
    this.going++;
    let left = false;
    return () => {
      if (!left) this.going--;
      left = true;
    };
  }

  /** One thing read at a time, in the order they were asked. */
  private next<T>(read: () => Promise<T>): Promise<T> {
    const mine = this.last.then(read);
    this.last = mine.catch(() => undefined);
    return mine;
  }

  /** Whether a name is one of the account's that may leave. Everything asked for goes through here: it is a path. */
  private may(account: number, name: string): boolean {
    if (SYSTEM_SEALED.test(name)) return this.keeps(account);
    const files = `user-${account}-files/`;
    if (name.startsWith(files)) return FILE.test(name.slice(files.length));
    const copy = name.endsWith(LIST) ? name.slice(0, -LIST.length) : name;
    return Number(SEALED.exec(copy)?.[1] ?? -1) === account;
  }

  private async look(name: string): Promise<OutFile | null> {
    const at = await stat(join(this.seen.dir, name)).catch(() => null);
    return at?.isFile() ? { name, size: at.size, made: Math.floor(at.mtimeMs) } : null;
  }

  list(account: number): Promise<CopiesList> {
    return this.next(async () => {
      const all = async (names: string[]) => {
        const out: OutFile[] = [];
        for (const n of names) {
          const f = await this.look(n);
          if (f) out.push(f);
        }
        return out;
      };
      const names = (await readdir(this.seen.dir).catch(() => [] as string[])).sort();
      const mine = names.filter((n) => !SYSTEM_SEALED.test(n) && this.may(account, n));
      const copies: CopiesList["copies"] = [];
      for (const f of await all(mine.filter((n) => !n.endsWith(LIST))))
        copies.push({
          ...f,
          state: this.seen.stateOf(f.name),
          list: await this.look(f.name + LIST),
        });
      const folder = `user-${account}-files`;
      const inside = await readdir(join(this.seen.dir, folder)).catch(() => [] as string[]);
      return {
        id: createHmac("sha256", this.keyOf(account))
          .update("boni-copies")
          .digest("hex")
          .slice(0, 16),
        copies,
        system: await all(names.filter((n) => SYSTEM_SEALED.test(n) && this.may(account, n))),
        keeps: this.keeps(account),
        files: await all(inside.filter((n) => FILE.test(n)).map((n) => `${folder}/${n}`)),
      };
    });
  }

  /** A part of a file from the byte `from`, with the sha256 of what the disk gave; null when there is no such file. */
  part(
    account: number,
    name: string,
    from: number,
  ): Promise<{ size: number; made: number; sha256: string; bytes: Buffer } | null> {
    if (!this.may(account, name) || !Number.isSafeInteger(from) || from < 0)
      return Promise.resolve(null);
    return this.next(async () => {
      const file = await open(join(this.seen.dir, name), "r").catch((e) => {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw e;
      });
      if (!file) return null;
      try {
        // Of the file that is open, which another made over it does not change.
        const { size, mtimeMs } = await file.stat();
        const bytes = Buffer.alloc(Math.max(0, Math.min(COPY_PART, size - from)));
        let at = 0;
        while (at < bytes.length) {
          const { bytesRead } = await file.read(bytes, at, bytes.length - at, from + at);
          if (!bytesRead) throw new Error(`${name} is shorter than it was`);
          at += bytesRead;
        }
        const sha256 = createHash("sha256").update(bytes).digest("hex");
        return { size, made: Math.floor(mtimeMs), sha256, bytes };
      } finally {
        await file.close();
      }
    });
  }
}
