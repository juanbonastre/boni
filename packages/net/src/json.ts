/**
 * One request to a service's API, with its method, headers and body (a bank's provider, docs/bancos.md): the same care
 * as `fetchText` (public addresses only, checked when connecting; size and time limited), over https alone. Unlike it,
 * it follows no redirect, for its headers carry a key, and a refusal is an answer: the service says why in its body.
 */
import { promises as dns } from "node:dns";
import http from "node:http";
import https from "node:https";
import { isIP } from "node:net";
import { isBlockedAddress } from "./address.ts";
import { NetSafetyError, safeLookup } from "./fetch.ts";

export interface JsonRequest {
  method: "GET" | "POST" | "PUT" | "DELETE";
  headers?: Record<string, string>;
  body?: string;
  /** Most bytes read from the answer (default 10 MB). */
  maxBytes?: number;
  /** For the whole of it (default 30 s). */
  timeoutMs?: number;
  /** Tests only: private addresses, and plain http, are allowed. */
  allowPrivate?: boolean;
}

/** What it answered; `json` is null when that is no JSON. */
export async function requestJson(
  address: string,
  o: JsonRequest,
): Promise<{ status: number; json: unknown }> {
  const url = new URL(address);
  const plain = !!o.allowPrivate && url.protocol === "http:";
  if (url.protocol !== "https:" && !plain)
    throw new NetSafetyError("scheme", "Only https addresses");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const blocked = o.allowPrivate ? () => false : isBlockedAddress;
  if (isIP(host) && blocked(host))
    throw new NetSafetyError("not-public", "That address is not public");
  const maxBytes = o.maxBytes ?? 10_000_000;
  const signal = AbortSignal.timeout(o.timeoutMs ?? 30_000);
  const body = o.body === undefined ? undefined : Buffer.from(o.body, "utf8");
  return new Promise((resolve, reject) => {
    const fail = (e: Error) =>
      reject(signal.aborted ? new NetSafetyError("timeout", "The request took too long") : e);
    const req = (plain ? http : https).request(
      url,
      {
        method: o.method,
        agent: false,
        lookup: safeLookup((h) => dns.lookup(h, { all: true, verbatim: true }), blocked),
        signal,
        headers: {
          "accept-encoding": "identity",
          "user-agent": "Boni",
          ...o.headers,
          ...(body ? { "content-length": String(body.length) } : {}),
        },
      },
      (res) => {
        const parts: Buffer[] = [];
        let size = 0;
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > maxBytes) {
            reject(new NetSafetyError("too-large", "The response is too large"));
            res.destroy();
            return;
          }
          parts.push(chunk);
        });
        res.on("end", () => {
          let json: unknown = null;
          try {
            json = JSON.parse(Buffer.concat(parts).toString("utf8"));
          } catch {
            // No JSON: its status says how it went.
          }
          resolve({ status: res.statusCode ?? 0, json });
        });
        res.on("error", fail);
      },
    );
    req.on("error", fail);
    req.end(body);
  });
}
