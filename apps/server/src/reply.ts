import type { IncomingMessage, ServerResponse } from "node:http";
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
  res.writeHead(status, {
    ...CORS,
    ...SAFE,
    "content-type": "application/json; charset=utf-8",
    ...kept,
    "content-length": Buffer.byteLength(text),
  });
  res.end(text);
}

/**
 * An attachment's bytes: always a download (never shown by a browser on this origin, where an SVG or an
 * HTML file could run script), in a sandbox if it is shown anyway.
 */
export function sendFile(res: ServerResponse, mime: string, data: Uint8Array): void {
  res.writeHead(200, {
    ...CORS,
    ...SAFE,
    "content-type": mime,
    "content-disposition": "attachment",
    "content-security-policy": "sandbox; default-src 'none'",
    "cache-control": "private, no-store",
    "content-length": data.byteLength,
  });
  res.end(data);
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

export async function bodyOf(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > 8_000_000) throw new Error("too large");
    chunks.push(c as Buffer);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  return text ? (JSON.parse(text) as Record<string, unknown>) : {};
}

export const header = (req: IncomingMessage, name: string): string | undefined => {
  const v = req.headers[name];
  return Array.isArray(v) ? v[0] : v;
};

export const tokenOf = (req: IncomingMessage): string | null => {
  const h = req.headers.authorization;
  return h?.startsWith("Bearer ") ? h.slice(7).trim() : null;
};
