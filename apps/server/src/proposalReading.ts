/** What a kept proposal says, read back: its rows, its suggested time and which others are like it. */
import { EXAMPLE_SOURCE } from "@boni/automations";
import type { ProposalRow, UserStore } from "@boni/store";
import { runRowOf } from "./automations/acceptRunName.ts";

export const TIME_AREA = "time";

/** The source of the «Ejemplos» of a «Lectora» (packages/automations ai.ts), as a proposal keeps it. */
export const EXAMPLE = `${EXAMPLE_SOURCE.kind}:${EXAMPLE_SOURCE.id}`;

export interface TimeDetail {
  proposal: string;
  start: string;
  end: string;
  startKey: string;
  endKey: string | null;
}

/** The decision of a suggested time on a proposal, or null. */
export const timeDecisionOf = (store: UserStore, p: ProposalRow) =>
  store.journal
    .decisionsOf(p.run)
    .find((d) => d.area === TIME_AREA && (d.detail as TimeDetail | null)?.proposal === p.id) ??
  null;

/** The values by field key a time suggested on a proposal would set: taking it corrects nothing of it. */
export function timeSuggested(store: UserStore, p: ProposalRow): Record<string, string> {
  const det = timeDecisionOf(store, p)?.detail as TimeDetail | null | undefined;
  if (!det) return {};
  return { [det.startKey]: det.start, ...(det.endKey ? { [det.endKey]: det.end } : {}) };
}

export type Row = { arg: string; value?: unknown; detail?: unknown; role?: string };

export const rowsOf = (p: ProposalRow): Row[] =>
  ((p.view as { rows?: Row[] } | null)?.rows ?? []) as Row[];

export const textOf = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));

/**
 * The proposal's source as a key ("mail:<sender>"): what "like it" compares. A mail's proposal carries other sources
 * before its sender's (the reading's extension, the code: 2026-11-05, F7, its first source was the extension's, so
 * every mail's proposals of a collection were "like" each other and «Solo» never found the owner's decisions). The
 * «Ejemplos» of the «Lectora»'s panel are a source from outside too, and name no sender: passed over.
 */
export const sourceKey = (p: ProposalRow) =>
  (p.sources.find((s) => s.startsWith("mail:") && s !== EXAMPLE) ?? p.sources[0] ?? "").replace(
    /@[0-9a-f]{12}$/,
    "",
  );

/**
 * Proposals "like" each other: the same tool, source and collection. One row of a run's proposal (AU-251) is a
 * proposal to create, under the same key as one of the engine of before: his decisions on either count together.
 */
export const likeKey = (p: ProposalRow) => {
  const src = sourceKey(p);
  const tool = runRowOf(p) !== null ? "entities.create" : p.tool;
  return src
    ? `${tool}\u0000${src}\u0000${textOf(rowsOf(p).find((r) => r.arg === "type")?.value)}`
    : "";
};
