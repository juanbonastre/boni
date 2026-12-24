import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { closeSync, fsyncSync, openSync, readSync, renameSync, rmSync, writeSync } from "node:fs";

/**
 * Per-user keys (docs/nucleo.md, 5.2). Every user has a random 32-byte data key; it is stored only
 * wrapped (sealed) with a key above it. On the NAS that is the server's master key, as `secret.key`
 * today; in the hosted product it would be released by attestation or by the user's device. The
 * store and the backups are the same code whichever provider gives the key.
 */

export interface KeyProvider {
  dataKey(userId: string): Buffer;
}

/** Where wrapped data keys live (system.db in the server; a map in tests). */
export interface WrappedKeys {
  get(userId: string): Buffer | null;
  put(userId: string, wrapped: Buffer): void;
}

const IV = 12;
const TAG = 16;

/** AES-256-GCM: iv (12) + tag (16) + ciphertext. Tampering makes `open` throw. */
export function seal(key: Buffer, plain: Buffer, aad = ""): Buffer {
  if (key.length !== 32) throw new Error("A key is 32 bytes");
  const iv = randomBytes(IV);
  const c = createCipheriv("aes-256-gcm", key, iv);
  c.setAAD(Buffer.from(aad));
  const body = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]);
}

/** All of `data` at the end of `fd`: a disk about to fill may take only a part of a write, and says so only in its count. */
function writeAll(fd: number, data: Uint8Array): void {
  let at = 0;
  while (at < data.byteLength) at += writeSync(fd, data, at, data.byteLength - at);
}

/**
 * `seal` for a file, a megabyte at a time, into `dest` (same format: iv, tag, body; the tag is written last
 * in its place). The server's container has 512 MB: a store with its attachments sealed in memory took three
 * times its size and the container was killed at every start, before the day's copy was done (2026-10-23).
 * On disk when it returns (synced), so a name given to it afterwards never stands for half a file.
 */
export function sealFile(key: Buffer, src: string, dest: string, aad = ""): void {
  if (key.length !== 32) throw new Error("A key is 32 bytes");
  const iv = randomBytes(IV);
  const c = createCipheriv("aes-256-gcm", key, iv);
  c.setAAD(Buffer.from(aad));
  const input = openSync(src, "r");
  const out = openSync(dest, "w", 0o600);
  try {
    writeAll(out, iv);
    writeAll(out, Buffer.alloc(TAG));
    const chunk = Buffer.alloc(1 << 20);
    for (;;) {
      const n = readSync(input, chunk, 0, chunk.length, null);
      if (n === 0) break;
      writeAll(out, c.update(chunk.subarray(0, n)));
    }
    writeAll(out, c.final());
    writeSync(out, c.getAuthTag(), 0, TAG, IV);
    fsyncSync(out);
  } finally {
    closeSync(input);
    closeSync(out);
  }
}

/** The plain bytes of a file sealed by `sealFile`, a megabyte at a time; they count only if it ends without throwing. */
function* opened(key: Buffer, src: string, aad: string): Generator<Buffer> {
  if (key.length !== 32) throw new Error("A key is 32 bytes");
  const input = openSync(src, "r");
  try {
    const head = Buffer.alloc(IV + TAG);
    // Read in sequence (no explicit position: it would not move the file's own position for the loop below).
    if (readSync(input, head, 0, head.length, null) < head.length)
      throw new Error("Not a sealed box");
    const d = createDecipheriv("aes-256-gcm", key, head.subarray(0, IV));
    d.setAAD(Buffer.from(aad));
    d.setAuthTag(head.subarray(IV, IV + TAG));
    const chunk = Buffer.alloc(1 << 20);
    for (;;) {
      const n = readSync(input, chunk, 0, chunk.length, null);
      if (n === 0) break;
      yield d.update(chunk.subarray(0, n));
    }
    yield d.final(); // throws when the tag does not match
  } finally {
    closeSync(input);
  }
}

/**
 * `open` for a file sealed by `sealFile` (or `seal`), a megabyte at a time, into `dest`: the plain text goes to
 * `dest.partial` and becomes `dest` only once the tag checks at the end and it is on disk; a wrong key or a changed byte
 * removes it and throws, leaving nothing behind (restoring a copy must not hold it whole in memory either: sealFile's
 * lesson).
 */
export function openFile(key: Buffer, src: string, dest: string, aad = ""): void {
  const partial = `${dest}.partial`;
  let out: number | null = null;
  try {
    for (const c of opened(key, src, aad)) {
      out ??= openSync(partial, "w", 0o600);
      writeAll(out, c);
    }
    out ??= openSync(partial, "w", 0o600);
    fsyncSync(out);
    closeSync(out);
    out = null;
    renameSync(partial, dest);
  } catch (e) {
    if (out !== null) closeSync(out);
    rmSync(partial, { force: true });
    throw e;
  }
}

/** The sha256 of what a sealed file holds, with nothing of it written anywhere; it throws as `openFile` does. */
export function sealedHash(key: Buffer, src: string, aad = ""): string {
  const h = createHash("sha256");
  for (const c of opened(key, src, aad)) h.update(c);
  return h.digest("hex");
}

export function open(key: Buffer, sealed: Buffer, aad = ""): Buffer {
  if (key.length !== 32) throw new Error("A key is 32 bytes");
  if (sealed.length < IV + TAG) throw new Error("Not a sealed box");
  const d = createDecipheriv("aes-256-gcm", key, sealed.subarray(0, IV));
  d.setAAD(Buffer.from(aad));
  d.setAuthTag(sealed.subarray(IV, IV + TAG));
  return Buffer.concat([d.update(sealed.subarray(IV + TAG)), d.final()]);
}

/** The NAS's provider: data keys wrapped with the server's master key, made the first time. */
export function wrappedKeyProvider(master: Buffer, wrapped: WrappedKeys): KeyProvider {
  return {
    dataKey(userId) {
      const aad = `boni-data-key:${userId}`; // a wrapped key only opens as the key of its own user
      const stored = wrapped.get(userId);
      if (stored) return open(master, stored, aad);
      const key = randomBytes(32);
      wrapped.put(userId, seal(master, key, aad));
      return key;
    },
  };
}
