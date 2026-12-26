// The reads that hold the server for long and are done by another thread (DT-36; readThreads.ts): a collection's rows for the app, and an assistant's reading of a whole collection. The same functions the server runs itself when that thread is not there.
import { gzipSync } from "node:zlib";
import type { Seen, UserStore } from "@boni/store";
import { systemColumns } from "./audit.ts";
import { type CopyAsked, type CopyFor, copyRead } from "./copy.ts";
import { listRows } from "./data.ts";
import { mcpRead } from "./mcp.ts";

/** What is asked of the thread, about one account's store. */
export type Ask =
  | { read: "rows"; type: string; after: string | null }
  | { read: "copy"; asked: CopyAsked; who: CopyFor; gzip: boolean }
  | {
      read: "mcp";
      tool: string;
      args: Record<string, unknown>;
      now: number;
      tz: string;
      device: string;
    };

/** A collection's rows as the app gets them, already written as JSON, and which they are (the audit's). */
export interface RowsRead {
  json: Uint8Array<ArrayBuffer>;
  ids: string[];
}
/** A part of a device's copy, written as JSON (compressed when asked so), and how many records it carries. */
export interface CopyRead {
  json: Uint8Array<ArrayBuffer>;
  records: number;
}
/** What an assistant's tool answers, as text or as the words of its refusal, and what of the owner's it saw. */
export type McpRead = ({ text: string } | { refused: string }) & { seen: Seen[] };

export type Answer<A extends Ask> = A extends { read: "rows" }
  ? RowsRead
  : A extends { read: "copy" }
    ? CopyRead
    : McpRead;

const written = (body: unknown) => new TextEncoder().encode(JSON.stringify(body));

/** The rows of one of the user's collections, their columns and where «GET /api/data/changes» goes on from. */
export function rowsRead(store: UserStore, type: string, after: string | null) {
  const out = listRows(store, type, undefined, after);
  const ids = out.rows.map((r) => r.id);
  return {
    ids,
    body: {
      ...out,
      columns: systemColumns(store, ids),
      version: store.version(),
      names: store.journal.automationNamesMark(),
    },
  };
}

/** One read, of the store as it is at one moment. */
export function readFor<A extends Ask>(store: UserStore, asked: A): Answer<A> {
  const ask: Ask = asked;
  const read = (): RowsRead | CopyRead | McpRead => {
    if (ask.read === "mcp") return mcpRead(store, ask.tool, ask.args, ask.now, ask.tz, ask.device);
    if (ask.read === "copy") {
      const body = copyRead(store, ask.asked, ask.who);
      const json = written(body);
      return {
        json: ask.gzip ? new Uint8Array(gzipSync(json, { level: 5 })) : json,
        records: body.rows.length,
      };
    }
    const { ids, body } = rowsRead(store, ask.type, ask.after);
    return { ids, json: written(body) };
  };
  return store.still(read) as Answer<A>;
}
