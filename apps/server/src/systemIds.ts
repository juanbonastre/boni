/** The ids of Boni's own collections (systemCollections.ts, myData.ts, flowsCollection.ts), and which ids are theirs. */
import { SYS } from "@boni/views";

// Ids, fields and the «Qué» options are packages/views SYS (the template pages name them).
export const SYS_CALLS = SYS.calls.id;

export const SYS_ACTIVITY = SYS.activity.id;

export const SYS_RUNS = SYS.runs.id;

/** «Mis datos» (myData.ts): made apart, on each read, over these (it lists them too). */
export const SYS_DATA = SYS.data.id;

/** «Flujos» (flowsCollection.ts): made apart, on each read, from the account's flows. */
export const SYS_FLOWS_ID = SYS.flows.id;

export const SYSTEM_COLLECTIONS = [
  SYS_CALLS,
  SYS_ACTIVITY,
  SYS_RUNS,
  SYS_DATA,
  SYS_FLOWS_ID,
] as const;

export const isSystemCollection = (id: string) =>
  (SYSTEM_COLLECTIONS as readonly string[]).includes(id);
