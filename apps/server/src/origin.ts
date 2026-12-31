/**
 * «¿De dónde viene?» (docs/sistema.md §4.4, F8): who made a record and from what, read from the operation log and the
 * journal. A record a flow proposed leads to that flow's run, the mail that started it and the «Aceptar» that made
 * it; one the user, an assistant by the MCP, an import or the mail's connector wrote says who and when. The app draws
 * the run on the map; nothing here is a model's word.
 */

import {
  closedToModels,
  type PendingProposal,
  REPLY_TOOL,
  type RecordOrigin,
  type RunAsks,
  readStore,
} from "@boni/agent";
import type { TypeDef } from "@boni/entities";
import type { OriginBy } from "@boni/entities/shared";
import {
  closedToAi,
  languageOf,
  type ProposalRow,
  type RecentOp,
  type RunRow,
  type UserStore,
} from "@boni/store";
import { nameOfActor } from "./actorNames.ts";
import { aloneByProposal, aloneRuns } from "./autoAccept.ts";
import { changeStartOf } from "./automations/calls.ts";
import type { RunProposalView } from "./automations/proposal.ts";
import { triggerMail } from "./automations/triggerMail.ts";
import { packaged } from "./automations/words.ts";
import { MAIL_FLOW } from "./boniIds.ts";
import { takenTitle } from "./clashes.ts";
import { mapOwnerOf } from "./flowMap.ts";
import { ASSISTANT_RUN, GUEST_RUN, proposedWhen } from "./inboxCard.ts";
import { mailOfRun } from "./mailReview.ts";
import { whatOf } from "./runInfo.ts";
import { proposalLevels } from "./wouldBe.ts";

export interface Origin {
  /** Who made it: a flow's run, the conversation, the user, an assistant by the MCP, another account's person (shared.ts), an
   * import, the mail's connector, or Boni's own code. */
  by: OriginBy;
  /** When it was made. */
  at: number;
  /** The user's device, or the name of the assistant or of the other person. */
  device: string | null;
  /** The run that made it or proposed it, and the node of the map it belongs to: the app draws it there. */
  run: {
    id: string;
    flow: string | null;
    flowVersion: number | null;
    started: number;
    owner: string | null;
  } | null;
  /**
   * The automation's run that made it or proposed it (task 300), and the automation's name now; `by` says who wrote it as
   * before (one started by his hand, or accepted, writes as his), for an app that does not know of this. `drawn`: the
   * map has it (it is published), so the app can draw the run there.
   */
  automation?: { id: string; name: string; run: string; at: number; drawn: boolean };
  /** The record that started that run (a mail), by its title and collection. */
  input: { id: string; title: string; collection: string } | null;
  /** It came through the Bandeja: what was proposed (its title as proposed), when it was proposed and accepted, and
   * whether Boni accepted it alone. */
  proposal: { title: string; created: number; decided: number | null; alone: boolean } | null;
  /** It was made from a stretch of what Boni records (docs/datos.md DT-28): the series and from when to when. */
  series: { id: string; from: number; to: number } | null;
}

/** A stretch of a series as a label's source names it, and back. */
export const seriesSource = (id: string, from: number, to: number) =>
  ({ kind: "series", id: `${id}/${from}-${to}` }) as const;
const SERIES_SOURCE = /^([a-z0-9-]+)\/(\d+)-(\d+)$/;

const text = (v: unknown, max = 120): string =>
  typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";

/** A proposal's title as the Bandeja shows it (its view's title row, or its collection's title field's), as text. */
function proposedTitle(p: ProposalRow, language: "es" | "en", def?: TypeDef): string {
  // The answer to a mail (D-146): its words and whom it goes to are in its card, never in a title.
  if (p.tool === REPLY_TOOL.name)
    return language === "en" ? "Reply to an email" : "Respuesta a un correo";
  const taken = takenTitle(p);
  if (taken !== null) return text(taken);
  const v = (p.view ?? {}) as { rows?: { arg?: unknown; value?: unknown }[]; title?: unknown };
  const rows = Array.isArray(v.rows) ? v.rows : [];
  const key = def?.fields.find((f) => f.id === def.titleField)?.key;
  const row =
    rows.find((r) => r.arg === "values.title") ??
    (key ? rows.find((r) => r.arg === `values.${key}`) : undefined);
  // «¿Lo recuerdo?» (task 157): the words it would remember, whole, since his yes from a turn's card is to them.
  const words = row ? undefined : rows.find((r) => r.arg === "text")?.value;
  if (words !== undefined) return text(words, Number.POSITIVE_INFINITY);
  return text(row?.value ?? v.title);
}

/** The proposals that say what is in the records they come from. */
const WORDS_OF: ReadonlySet<string> = new Set(["memory.save", REPLY_TOOL.name]);

/** At most this many of the rows a run asked to change are named on the card that asks his yes to it. */
const ASKED_ROWS = 3;

/** The run whose changes a proposal would save, as its card in the Bandeja says them; null for any other proposal. */
export const runOf = (p: ProposalRow): RunProposalView["run"] | null =>
  (p.view as Partial<RunProposalView> | null)?.run ?? null;

/** What a run's proposal would do (task 256): the automation, how many changes of each kind, and the first rows. */
function runAsks(store: UserStore, run: RunProposalView["run"]): RunAsks {
  const types = Object.values(store.schema().types);
  const rows = run.first.flatMap((a) => {
    const def = types.find((t) => t.key === a.collection);
    const title = def?.fields.find((f) => f.id === def.titleField)?.key;
    // A row it creates has its title among what it would save.
    const v = a.row ? a.row.title : title ? a.values[title]?.value : null;
    return typeof v === "string" && v.trim() ? [text(v)] : [];
  });
  return { name: text(run.name), counts: run.counts, rows: rows.slice(0, ASKED_ROWS) };
}

/** The same in a line, for what names a proposal by its title: «Tarea de la mañana (crear 4 en Tareas)». */
function asksTitle(asks: RunAsks, language: "es" | "en"): string {
  const verbs =
    language === "en"
      ? { create: "create", update: "change", trash: "move to the bin" }
      : { create: "crear", update: "modificar", trash: "mandar a la papelera" };
  const on = language === "en" ? "in" : "en";
  const parts = asks.counts.map((c) => `${verbs[c.action]} ${c.n} ${on} ${c.name ?? c.collection}`);
  return parts.length ? `${asks.name} (${parts.join(", ")})` : asks.name;
}

/**
 * Who ran a run, its flow and the record that started it: a reading from before flows (no flow on its run) is «Leer
 * correo»'s, as the map counts it, started by the mail its plan read first.
 */
function ranBy(
  store: UserStore,
  run: RunRow,
  mailAccount: string | null,
): { by: Origin["by"]; flow: string | null; input: string | null } {
  const by: Origin["by"] = run.flow
    ? "flow"
    : run.origin === ASSISTANT_RUN || run.origin === GUEST_RUN
      ? run.origin
      : run.turn || run.origin === "turn"
        ? "chat"
        : whatOf(store, run, mailAccount).kind === "mail"
          ? "flow"
          : "boni";
  const flow = run.flow ?? (by === "flow" ? MAIL_FLOW : null);
  const input = run.input ?? (by === "flow" ? mailOfRun(store, run.id) : null);
  return { by, flow, input };
}

/** Who wrote an operation of no run, by what the log keeps of its writer. */
const wroteBy = (by: string): Origin["by"] => {
  if (by.startsWith("user")) return "user";
  if (by.startsWith("mcp:")) return "assistant";
  if (by.startsWith("account:")) return "guest";
  if (by === "import") return "import";
  if (by.startsWith("connector")) return "connector";
  return "boni";
};

/** Where a record comes from, or null when the store has no such record. */
export function recordOrigin(
  store: UserStore,
  id: string,
  o: { mailAccount: string | null },
): Origin | null {
  if (!store.get(id)) return null;
  const now = store.get(id);
  const ops = store.log({ target: id });
  const made = ops.find((x) => x.kind === "create") ?? ops[0];
  if (!made) return null;
  const j = store.journal;
  let run: RunRow | null = made.run ? j.run(made.run) : null;
  let proposal: ProposalRow | null = null;
  let alone = false;
  if (run?.origin === "accepted") {
    // An «Aceptar»: the proposal it applied (kept since 2026-11-06; before, the one accepted as it started).
    proposal =
      (run.proposal ? j.proposal(run.proposal) : null) ?? j.proposalAcceptedNear(run.started, 2000);
    alone = aloneRuns(store).has(run.id);
    run = proposal ? j.run(proposal.run) : null;
  }
  const ran = run ? ranBy(store, run, o.mailAccount) : null;
  // An automation's run, that wrote it, or asked it and he accepted it (AU-193: what is accepted is written as the run's).
  const auto = made.run && !run ? j.automationRun(made.run) : null;
  const its = auto ? j.automation(auto.automation) : null;
  const asked = auto?.proposal ? j.proposal(auto.proposal) : null;
  // Each row may have its own card (AU-251): the one accepted as this was written; of several at once, none by its title.
  const taken = (asked ? j.proposalsOf(asked.run) : []).filter(
    (p) => p.status === "accepted" && Math.abs((p.decided ?? 0) - made.at) <= 2000,
  );
  if (taken[0]) {
    proposal = taken[0];
    alone = aloneByProposal(store).has(proposal.id);
  }
  const who = ran?.by ?? wroteBy(made.by);
  const flow = ran?.flow ?? null;
  const stretch = Object.values(now?.labels ?? {})
    .flatMap((l) => l.sources)
    .flatMap((x) => (x.kind === "series" ? [SERIES_SOURCE.exec(x.id)] : []))
    .find((m) => m !== null);
  /** An automation's card by the words of its one row; none when it has none, or is of several rows. */
  const cardTitle = (p: ProposalRow): string => {
    if (taken.length > 1 || runOf(p)?.row === undefined) return "";
    const type = now ? store.schema().types[now.entity.type] : undefined;
    const said = proposedTitle(p, languageOf(store), type);
    return said === (p.view as { title?: unknown }).title ? "" : said;
  };
  const input = (() => {
    const at =
      ran?.input ??
      (auto ? (triggerMail(store, auto.id) ?? changeStartOf(auto)?.row) : null) ??
      null;
    const s = at ? store.get(at) : null;
    const t = s ? store.schema().types[s.entity.type] : undefined;
    if (!at || !s || !t) return null;
    return { id: at, title: text(s.entity.values[t.titleField]), collection: t.name };
  })();
  return {
    by: who,
    at: made.at,
    device:
      who === "guest"
        ? nameOfActor(store, run?.device ?? made.by)
        : who === "assistant"
          ? (run?.device ?? made.by.slice("mcp:".length, 40))
          : who === "user"
            ? made.device
            : null,
    run: run
      ? {
          id: run.id,
          flow,
          flowVersion: run.flowVersion,
          started: run.started,
          owner: mapOwnerOf(store, run, o.mailAccount),
        }
      : null,
    ...(auto && its
      ? {
          automation: {
            id: its.id,
            name: text(j.automationDraft(its.id)?.name),
            run: auto.id,
            at: auto.started ?? auto.at,
            // The map has only what is published and not deleted: of another, the app says its name.
            drawn: its.published !== null && !its.deleted,
          },
        }
      : {}),
    input,
    proposal: proposal
      ? {
          title: auto ? cardTitle(proposal) : proposedTitle(proposal, languageOf(store)),
          created: proposal.created,
          decided: proposal.decided,
          alone,
        }
      : null,
    series: stretch
      ? { id: stretch[1] as string, from: Number(stretch[2]), to: Number(stretch[3]) }
      : null,
  };
}

/**
 * Who made one change of the log, as `originFacts` says who made a record: the owner on a device, the conversation, an
 * assistant, or the automation or flow whose run it was (one he accepted from the Bandeja is that run's).
 */
export function changeFacts(
  store: UserStore,
  op: Pick<RecentOp, "by" | "device" | "run">,
  o: { mailAccount: string | null },
): Pick<RecordOrigin, "by" | "device" | "flow"> {
  const j = store.journal;
  const auto = op.run ? j.automationRun(op.run) : null;
  const its = auto ? j.automation(auto.automation) : null;
  if (auto && its)
    return {
      by: "flow",
      device: null,
      flow: automationFact(store, its.id, j.automationDraft(its.id)?.name ?? "", auto.version),
    };
  let run = op.run ? j.run(op.run) : null;
  if (run?.origin === "accepted") {
    const p = run.proposal ? j.proposal(run.proposal) : null;
    run = p ? j.run(p.run) : null;
  }
  const ran = run ? ranBy(store, run, o.mailAccount) : null;
  const by = ran?.by ?? wroteBy(op.by);
  const flow = ran?.flow ? j.flow(ran.flow) : null;
  return {
    by,
    device:
      by === "guest"
        ? nameOfActor(store, run?.device ?? op.by)
        : by === "assistant"
          ? (run?.device ?? op.by.slice("mcp:".length, 40))
          : by === "user"
            ? op.device
            : null,
    flow: ran?.flow ? { id: ran.flow, name: flow?.name ?? ran.flow, version: null } : null,
  };
}

/** An automation as a model is told of it, in a flow's place: its name from outside when a package's (AU-145). */
const automationFact = (
  store: UserStore,
  id: string,
  name: string,
  version: number | null,
): NonNullable<RecordOrigin["flow"]> => ({
  id,
  name: text(name),
  version,
  ...(packaged(store, id) ? { outside: true as const } : {}),
});

/**
 * The same, for a model (the planner's `entities.origin`, the MCP's `origin`; task 86: asked «¿De dónde viene?» in the
 * conversation, the planner could only look for mails with that name): the flow or the automation by its name, and the record that started
 * the run by its id alone, so that whoever reads it reads it as the models may see it.
 */
export function originFacts(
  store: UserStore,
  id: string,
  o: { mailAccount: string | null },
): RecordOrigin | null {
  const x = recordOrigin(store, id, o);
  if (!x) return null;
  const flow = x.run?.flow ? store.journal.flow(x.run.flow) : null;
  // An automation's (task 311): its log may say the owner, who started it or accepted it; what made it is asked.
  const a = x.automation;
  return {
    by: a ? "flow" : x.by,
    at: x.at,
    device: a ? null : x.device,
    flow: x.run?.flow
      ? { id: x.run.flow, name: flow?.name ?? x.run.flow, version: x.run.flowVersion }
      : a
        ? automationFact(store, a.id, a.name, store.journal.automationRun(a.run)?.version ?? null)
        : null,
    input: x.input?.id ?? null,
    proposal: x.proposal
      ? { created: x.proposal.created, decided: x.proposal.decided, alone: x.proposal.alone }
      : null,
    run: x.run?.id ?? null,
  };
}

/** The proposals waiting in the Bandeja, newest first, each with who proposed it and from what (`inbox.pending`). */
export function pendingFacts(
  store: UserStore,
  o: { mailAccount: string | null },
): PendingProposal[] {
  const j = store.journal;
  const types = Object.values(store.schema().types);
  const seen = new Set(Object.values(readStore(store).schema().types).map((t) => t.key));
  const language = languageOf(store);
  const levelOf = proposalLevels(store);
  return j
    .proposals("pending")
    .slice()
    .sort((a, b) => b.created - a.created)
    .map((p) => {
      const run = j.run(p.run);
      const ran = run ? ranBy(store, run, o.mailAccount) : null;
      const asked = runOf(p);
      // One card per row (AU-251) goes to that row's collection, as a proposal to create does.
      const key =
        asked?.row !== undefined
          ? asked.counts[0]?.collection
          : (p.args as { values?: { type?: { value?: unknown } } }).values?.type?.value;
      const type =
        typeof key === "string" ? types.find((t) => t.key === key || t.id === key) : undefined;
      const flow = ran?.flow ? j.flow(ran.flow) : null;
      const when = proposedWhen(store, p);
      const asks = asked && asked.row === undefined ? runAsks(store, asked) : null;
      // It names collections: with one the models may not see, no model reads it.
      // A turn that went by something closed to them made it (D-133): neither.
      const decided = (p.args as { closed?: unknown }).closed === true;
      // The models may know of it what they may of the row it would be (D-175).
      const level = levelOf(p);
      const hidden = !!asks?.counts.some((c) => c.collection !== "" && !seen.has(c.collection));
      return {
        id: p.id,
        title: asks ? asksTitle(asks, language) : proposedTitle(p, language, type),
        ...(asks ? { asks } : {}),
        type: type?.id ?? null,
        ...(when.day ? { day: when.day } : {}),
        ...(when.day && when.start ? { start: when.start } : {}),
        created: p.created,
        by: asked ? "flow" : (ran?.by ?? "boni"),
        flow: ran?.flow
          ? { id: ran.flow, name: flow?.name ?? ran.flow, version: run?.flowVersion ?? null }
          : asked
            ? automationFact(store, asked.automation, asked.name, asked.version)
            : null,
        input: ran?.input ?? null,
        // The run its card hangs from draws nothing: the automation's own is on the map.
        run: asked ? null : (run?.id ?? null),
        // Of a memory, also what was closed since it was asked: its title is its words, whole. And of the answer to a
        // mail: that it waits tells of the mail.
        ...(decided || closedToAi(level) ? { decided: true as const } : {}),
        ...(hidden || decided || closedToModels(p, WORDS_OF.has(p.tool) ? store : undefined)
          ? { closed: true as const }
          : level !== "visible"
            ? { closed: true as const, byRow: true as const }
            : {}),
      };
    });
}
