/**
 * The web apps' own files as the server sends them (task 225, problem 410): read once and kept while the file on the
 * disk stays the same, compressed once for each way of compressing that a browser asks for (never on every request),
 * and named by an ETag, so that a page asked again (`no-cache`) answers 304. What is compressed already (a picture),
 * tiny or only for the developer tools (`.map`) goes out as it is, as before.
 */
import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import type { IncomingHttpHeaders } from "node:http";
import { extname } from "node:path";
import { promisify } from "node:util";
import { brotliCompress, constants, gzip } from "node:zlib";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".map": "application/json",
};

type Coding = "br" | "gzip";

/** What is text, so that compressing it is worth it. */
const TEXT = new Set([".html", ".js", ".css", ".json", ".svg"]);
/** Under this, the headers of a compressed answer weigh what it saves. */
const SMALL = 1024;

const br = promisify(brotliCompress);
const gz = promisify(gzip);
/** Brotli's 9 takes 0.2 s for the app's largest file, once and off the main thread; its 11 takes 4 s for 5 % less. */
const press: Record<Coding, (data: Buffer) => Promise<Buffer>> = {
  br: (data) =>
    br(data, {
      params: {
        [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT,
        [constants.BROTLI_PARAM_QUALITY]: 9,
        [constants.BROTLI_PARAM_SIZE_HINT]: data.length,
      },
    }),
  gzip: (data) => gz(data, { level: 9 }),
};

interface Kept {
  /** The file as it was read: when it was written and its size. */
  stamp: string;
  read: Promise<{ data: Buffer; hash: string }>;
  packed: Partial<Record<Coding, Promise<Buffer>>>;
}

export interface StaticAnswer {
  status: 200 | 304;
  headers: Record<string, string>;
  body?: Buffer;
}

/** The best way of compressing that `accept` (Accept-Encoding) takes, or null: `br;q=0` refuses it, `*` is any. */
export function codingFor(accept: string | undefined): Coding | null {
  const q = new Map<string, number>();
  for (const part of (accept ?? "").toLowerCase().split(",")) {
    const [name = "", ...params] = part.split(";").map((s) => s.trim());
    const said = params.find((p) => p.startsWith("q="));
    const n = said === undefined ? 1 : Number(said.slice(2));
    if (name) q.set(name, Number.isFinite(n) ? n : 0);
  }
  const of = (c: string) => q.get(c) ?? q.get("*") ?? 0;
  if (of("br") > 0 && of("br") >= of("gzip")) return "br";
  return of("gzip") > 0 ? "gzip" : null;
}

/** Whether `header` (If-None-Match) names `etag`: compared weakly, since a proxy may have marked it `W/`. */
const named = (header: string | undefined, etag: string): boolean =>
  (header ?? "").split(",").some((e) => {
    const one = e.trim();
    return one === "*" || one.replace(/^W\//, "") === etag;
  });

/** The files of the web apps, kept in memory by their path: as many as the apps' folders have. */
export function staticFiles() {
  const kept = new Map<string, Kept>();

  /** `file` as it is now: read again only when it changed, and once however many ask at a time. */
  const keep = (file: string, stamp: string): Kept => {
    const before = kept.get(file);
    if (before?.stamp === stamp) return before;
    const now: Kept = {
      stamp,
      read: readFile(file).then((data) => ({
        data,
        hash: createHash("sha256").update(data).digest("base64url").slice(0, 22),
      })),
      packed: {},
    };
    kept.set(file, now);
    // What could not be read is not kept: the next one tries again.
    now.read.catch(() => kept.get(file) === now && kept.delete(file));
    return now;
  };

  /** The answer for `file`, which exists: throws as `stat` and `readFile` do when it does not. */
  return async function answer(file: string, asked: IncomingHttpHeaders): Promise<StaticAnswer> {
    const ext = extname(file);
    const type = { "content-type": MIME[ext] ?? "application/octet-stream" };
    if (ext === ".map") {
      const data = await readFile(file);
      return {
        status: 200,
        headers: { ...type, "content-length": String(data.length) },
        body: data,
      };
    }
    const s = await stat(file);
    const it = keep(file, `${s.mtimeMs}-${s.size}`);
    const { data, hash } = await it.read;
    const text = TEXT.has(ext) && data.length >= SMALL;
    const accept = asked["accept-encoding"];
    const coding = text ? codingFor(Array.isArray(accept) ? accept.join(",") : accept) : null;
    // Each way of sending it has its own name, so that a cache never takes one for another.
    const etag = `"${hash}${coding ? `-${coding}` : ""}"`;
    const headers = { ...type, etag, ...(text ? { vary: "Accept-Encoding" } : {}) };
    if (named(asked["if-none-match"], etag)) return { status: 304, headers };
    let body = data;
    if (coding) {
      it.packed[coding] ??= press[coding](data);
      try {
        body = await it.packed[coding];
      } catch (e) {
        // Asked again, it is tried again.
        delete it.packed[coding];
        throw e;
      }
    }
    return {
      status: 200,
      headers: {
        ...headers,
        ...(coding ? { "content-encoding": coding } : {}),
        "content-length": String(body.length),
      },
      body,
    };
  };
}
