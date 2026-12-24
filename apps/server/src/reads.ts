// The reads that hold the server for long and are done by another thread (DT-36; readThreads.ts): a collection's rows for the app, and an assistant's reading of a whole collection. The same functions the server runs itself when that thread is not there.
import type { Seen, UserStore } from "@boni/store";
import { systemColumns } from "./audit.ts";
import { listRows } from "./data.ts";
import { mcpRead } from "./mcp.ts";

/** What is asked of the thread, about one account's store. */
export type Ask =
  | { read: "rows"; type: string; after: string | null }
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
/** What an assistant's tool answers, as text or as the words of its refusal, and what of the owner's it saw. */
export type McpRead = ({ text: string } | { refused: string }) & { seen: Seen[] };

export type Answer<A extends Ask> = A extends { read: "rows" } ? RowsRead : McpRead;

/** The rows of one of the user's collections, their columns and where «GET /api/data/changes» goes on from. */
export function rowsRead(store: UserStore, type: string, after: string | null) {
  const out = listRows(store, type, undefined, after);
  const ids = out.rows.map((r) => r.id);
  return {
    ids,
    body: { ...out, columns: systemColumns(store, ids), version: store.version() },
  };
}

/** One read, of the store as it is at one moment. */
export function readFor(store: UserStore, ask: Ask): RowsRead | McpRead {
  return store.still(() => {
    if (ask.read === "mcp") return mcpRead(store, ask.tool, ask.args, ask.now, ask.tz, ask.device);
    const { ids, body } = rowsRead(store, ask.type, ask.after);
    return { ids, json: new TextEncoder().encode(JSON.stringify(body)) };
  });
}
