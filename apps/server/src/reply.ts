import type { IncomingMessage, ServerResponse } from "node:http";
import { PAGE_LIMITS } from "@boni/views";
import { timed } from "./perf.ts";

/**
 * The desktop and Android apps are not served from here (another origin), so the API allows any
 * origin. That is safe because access is by a bearer token the app holds, never by cookies a browser
 * would send on its own.
 */
export const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, content-type",
  "access-control-allow-methods": "GET, POST, PUT, DELETE, OPTIONS",
  "access-control-max-age": "600",
};

/** On every answer: no guessing of types, no referrer, HTTPS from now on (Funnel and serve are HTTPS). */
export const SAFE = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "strict-transport-security": "max-age=31536000",
};

/**
 * For an answer whose address says its bytes (a file's sha256): the device that asked keeps it and never asks again,
 * for the session that asked alone (another token of the same browser, another account's, asks anew); no proxy does.
 */
export const KEPT = {
  "cache-control": "private, max-age=31536000, immutable",
  vary: "Authorization",
};

/** `kept`: how long it is good for, when it is not only for now. */
export function send(
  res: ServerResponse,
  status: number,
  body: unknown,
  kept: Record<string, string> = { "cache-control": "no-store" },
): void {
  // A big answer (the calendar's snapshot) holds the thread while it is written out: named when it takes long.
  const text = timed("an answer written as JSON", 200, () => JSON.stringify(body));
  sendWritten(res, status, Buffer.from(text), kept);
}

/** `send`, for an answer already written as JSON (by the thread that read it: readThreads.ts). */
export function sendWritten(
  res: ServerResponse,
  status: number,
  json: Uint8Array,
  kept: Record<string, string> = { "cache-control": "no-store" },
): void {
  if (endedMeanwhile(res.req)) {
    // A change that may be made is not answered at all, as when the network fails: «not signed in» would say it is not.
    if ((status < 400 || status >= 500) && res.req.method !== "GET") return void res.destroy();
    status = 401;
    json = ENDED(res.req);
    kept = { "cache-control": "no-store" };
  }
  res.writeHead(status, {
    ...CORS,
    ...SAFE,
    "content-type": "application/json; charset=utf-8",
    ...kept,
    "content-length": json.byteLength,
  });
  res.end(json);
}

/**
 * A file sent a part at a time, each written when the last has gone out (a dropped file may be 1 GB, A-24); stops
 * when the device goes away.
 */
export async function sendFileChunks(
  res: ServerResponse,
  mime: string,
  size: number,
  chunks: Iterable<Uint8Array>,
): Promise<void> {
  res.writeHead(200, {
    ...CORS,
    ...SAFE,
    "content-type": mime,
    "content-disposition": "attachment",
    "content-security-policy": "sandbox; default-src 'none'",
    "cache-control": "private, no-store",
    "content-length": size,
  });
  for (const c of chunks) {
    if (res.destroyed) return;
    // Cut short: the device sees that it is not whole.
    if (!stillStands(res.req)) return void res.destroy();
    if (!res.write(c))
      await new Promise<void>((ok) => {
        const go = () => {
          res.off("drain", go);
          res.off("close", go);
          ok();
        };
        res.on("drain", go);
        res.on("close", go);
      });
  }
  res.end();
}

/** The most a request's body in JSON may weigh, and what is read (and let go) of a longer one. */
export const MAX_BODY = PAGE_LIMITS.size;
const MAX_READ = 64_000_000;
/** A body over `MAX_BODY`: answered 413 `too-large` (http.ts), so the app says it and does not send it again. */
export class TooLarge extends Error {
  constructor() {
    super("too large");
  }
}

/** A body that is not what every route takes, an object in JSON: answered 400 `bad-body` (http.ts), never as a failure. */
export class BadBody extends Error {
  constructor() {
    super("bad body");
  }
}

/** The session of a request, closed from elsewhere while its body was arriving: answered 401 (http.ts), nothing done. */
export class SessionEnded extends Error {
  constructor() {
    super("session ended");
  }
}

/** Whether each request's session still stands; one with no session asks nothing. */
const sessions = new WeakMap<IncomingMessage, () => boolean>();
/** The requests whose session was open as they started. */
const cameIn = new WeakSet<IncomingMessage>();
export const watchSession = (req: IncomingMessage, stands: () => boolean): void => {
  sessions.set(req, stands);
  if (stands()) cameIn.add(req);
};
/**
 * Whether the session a request came with is still open: it is checked as the request starts, and what takes long to
 * arrive or to be sent (a slow network, a big file) asks again, so a device closed meanwhile writes and reads no more
 * (A-61).
 */
export const stillStands = (req: IncomingMessage): boolean => sessions.get(req)?.() ?? true;

/**
 * Whether the session a request came with was closed since it started, and so nothing of the account is answered to it
 * (D-148). Not known (the server is closing, its database first) is no: a 401 makes a device delete its copy.
 */
export const endedMeanwhile = (req: IncomingMessage): boolean => {
  if (!cameIn.has(req)) return false;
  try {
    return !stillStands(req);
  } catch {
    return false;
  }
};
/** Stops a change that waited for something long, before it is made, if its session was closed meanwhile (D-148). */
export const stillIn = (req: IncomingMessage): void => {
  if (endedMeanwhile(req)) throw new SessionEnded();
};
/** What a request of a closed session is answered, in the words of each API (v1/http.ts has its own). */
const ENDED = (req: IncomingMessage): Uint8Array =>
  Buffer.from(
    JSON.stringify({
      error: req.url?.startsWith("/api/v1/")
        ? { code: "unauthorized", message: "La sesión ha terminado: vuelve a entrar" }
        : "unauthorized",
    }),
  );

/** A request's body as JSON, whatever it is; nothing sent is an empty object. */
export async function jsonOf(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  // To its end even when it is over: cut in the middle, the connection closes and the device sees no answer.
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > MAX_READ) throw new TooLarge();
    if (size <= MAX_BODY) chunks.push(c as Buffer);
    else chunks.length = 0;
  }
  if (!stillStands(req)) throw new SessionEnded();
  if (size > MAX_BODY) throw new TooLarge();
  const text = Buffer.concat(chunks).toString("utf8");
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new BadBody();
  }
}

/** A request's body, an object (`null` is an empty one); anything else is `BadBody`. */
export async function bodyOf(req: IncomingMessage): Promise<Record<string, unknown>> {
  const b = (await jsonOf(req)) ?? {};
  if (typeof b !== "object" || Array.isArray(b)) throw new BadBody();
  return b as Record<string, unknown>;
}

export const header = (req: IncomingMessage, name: string): string | undefined => {
  const v = req.headers[name];
  return Array.isArray(v) ? v[0] : v;
};

export const tokenOf = (req: IncomingMessage): string | null => {
  const h = req.headers.authorization;
  return h?.startsWith("Bearer ") ? h.slice(7).trim() : null;
};
