/**
 * «Leer correo»'s pieces on the server (docs/automatizaciones.md §5.17, AU-249, AU-250, AU-252, AU-255; phase F16
 * S2b): Boni's code over the row the engine hands each one, never a plan of the old engine. Every row a piece gives
 * is made here, by code, from the mail as stored and from what its reader answered as checked; a row's `id` names
 * the mail it came from, and each piece reads that mail again from the store (it must be in the mail collection).
 *
 * - «Regla del remitente»: the table of its panel (`rules`). «No leer» drops the row unless his hand started the run;
 *   «A una colección» marks the row with the collection the «Decisora» takes then.
 * - «Leer invitación»: the row passes, and the .ics's event becomes a row of its own unless a calendar of his already
 *   holds it. It creates nothing.
 * - «Lectora»: one read of the mail (and of what that sender already has waiting, as outside text), one row per
 *   thing it found; with the website of his where he does it, when he has told Boni of one for that (sites.ts).
 * - «Plegar hilo»: what the thread already proposed the same is dropped; what it changed keeps the earlier one as
 *   `before`. Putting that «Antes» on the card and withdrawing the earlier card are the card's (AU-251, mail.ts
 *   `foldThread`): a failed run must withdraw nothing, so nothing is withdrawn before the run's own card exists.
 * - «Decisora»: the rule's collection, or the only one, without a model; else two reads with the options in both
 *   orders, agreement and calibration as the old decider did (`decideChoice`), sure from 0.6; below it the row leaves
 *   by «Duda» (`BONI_DOUBT`). A collection he closed to the models is no option, so what is for it is a doubt.
 * - «Rellenadora»: the collection chosen (after «Preguntar», his answer, matched only against the «Decisora»'s own
 *   collections in the version that runs), its title, day and hours in their fields, and one read for the fields
 *   with closed values. When he answered, that read failing leaves those fields empty: what he said is proposed.
 * - «Buscar relaciones»: the relations the mail plainly names, found by code, in the fields still empty.
 *
 * `known` (AU-250) is his own decisions only: see `knownSender`.
 */

import {
  BAD_ANSWER,
  calibrate,
  checkFill,
  checkReadMessage,
  closedNow,
  type Filled,
  type FillField,
  type Left,
  type LeftWhy,
  leaveOut,
  leftCount,
  levelsOf,
  modulesOf,
  READ_LIMITS,
  type Reading,
  resolve,
} from "@boni/agent";
import {
  ANSWER_FIELD,
  ASK_PARAMS,
  ASK_TYPE,
  type Automation,
  BONI_DOUBT,
  BONI_PARAMS,
  type BoniAnswer,
  type BoniCall,
  type Cell,
  CHOSEN,
  EXAMPLE_SOURCE,
  PIECE_SITES,
  type Row,
} from "@boni/automations";
import { join, type Label, label, rolesOf } from "@boni/entities";
import { type AuthResult, type AuthResults, authenticated } from "@boni/mail";
import type { ProposalRow, UserStore } from "@boni/store";
import { decidedLike, wouldAccept } from "../autoAccept.ts";
import { beyondDay, sameInvitation, spanKept } from "../invitation.ts";
import { samePlace } from "../invitationPlace.ts";
import { clockRows, instantsOf } from "../invitationWhen.ts";
import { CELL_AREA } from "../learning.ts";
import { EXAMPLE } from "../proposalReading.ts";
import { sitesOf } from "../sites.ts";
import { likeTitle, normalizeTitle, repeated, whenOf, whenParts } from "../thread.ts";
import { proposalLevels } from "../wouldBe.ts";
import { ACCEPT_RUN } from "./acceptRunName.ts";
import { BoniFault } from "./boniFault.ts";
import { cellOfArea } from "./cells.ts";
import { asKept } from "./closed.ts";
import { doubtOptions, NONE_OPTION } from "./mailAutomation.ts";
import type { RunProposalView } from "./proposal.ts";

/** What the mail's code gives the pieces of one store (mail.ts `Mails.hooksFor`): the connector's, never a row's. */
export interface MailHooks {
  /** The mail collection's type id. */
  type: string;
  /** His mailbox's address: where he is among a mail's recipients is worked out from it. */
  mailbox: string;
  /**
   * The authserv-id of his provider's own Authentication-Results, from the mailbox's stored settings (never from a
   * mail); null while unset, and then nobody is authenticated (`authenticatedMail`).
   */
  trustedAuthserv: string | null;
  /** The mail as the reader reads it: its headers that have a value, its text, its attachments' text. */
  text(values: Record<string, unknown>, body: string | undefined): string;
  /** `to`, `cc` or `group`. */
  userIn(values: Record<string, unknown>): "to" | "cc" | "group";
  /** Whether a mail's invitation asks for nothing: one of his external calendars holds it, or it was called off. */
  noInvitation(mail: string): Promise<boolean>;
  /** The relations the mail plainly names in a collection (by key): field key → record id, found by code. */
  relations(mail: string, collection: string): Record<string, string>;
  /**
   * A collection (by key) as a target: its date, time and end-time fields by key, its fields to fill. `closed`: he
   * keeps it from the models, so none is told of it and it has nothing to fill; only code writes into it.
   */
  target(collection: string): {
    date: string | null;
    time: string | null;
    endTime: string | null;
    fill: FillField[];
    closed?: true;
  } | null;
  /** The other mails of the thread of `mail`, and of the same invitation, kept in the last `days` days. */
  threadMails(mail: string, days: number): Set<string>;
  /** The mail an old engine's proposal came from (its run's input), or "". */
  mailOfProposal(p: ProposalRow): string;
  /** When he last asked for his mail to be read again («Volver a leer»): no failure from before counts as a try. */
  rereadAt?(): number | undefined;
  /** Whether his event of the invitation in a mail was taken away before `at` (epoch ms): invited again, it is new. */
  eventGone?(mail: Mail, at: number): boolean;
}

/** The longest a pending title goes to the «Lectora», and how many (AU-255). */
export const PENDING_TITLES = { n: 20, chars: 200 } as const;
/** Sure enough to choose a collection: the old decider's threshold (`CHOICE_THRESHOLDS`). */
export const DECIDE_AT = 0.6;
const ADDRESS = /^[^\s@]+@[a-z0-9.-]+\.[a-z]{2,}$/i;
const DAY = 86_400_000;

/** A stored mail of the mail collection, by the id a row names; null for anything else. */
function mailOf(store: UserStore, hooks: MailHooks, id: Cell | undefined) {
  if (typeof id !== "string" || !id) return null;
  const e = store.get(id);
  if (!e || e.entity.deleted !== undefined || e.entity.type !== hooks.type) return null;
  return e;
}
type Mail = NonNullable<ReturnType<typeof mailOf>>;

/** The label of a stored mail: every field's, joined (from outside, its sender's). */
export function mailLabel(e: Mail): Label {
  const all = Object.values(e.labels);
  const [first, ...rest] = all;
  return first ? join(first, ...rest) : label("external", "personal", [], true);
}

/**
 * The sender of a stored mail as the connector kept it: the `mail:` source of its label, which must be its only one
 * and equal its `f_de` (a parsed address, lower-case). Null on any doubt. Never its display name, Reply-To or text.
 */
export function senderOf(e: Mail): string | null {
  const l = mailLabel(e);
  const mails = l.sources.filter((s) => s.kind === "mail");
  if (mails.length !== 1) return null;
  const from = e.entity.values.f_de;
  const id = (mails[0] as { id: string }).id.toLowerCase();
  if (typeof from !== "string" || from.toLowerCase() !== id || !ADDRESS.test(id)) return null;
  return id;
}

/**
 * Whether the server he trusts authenticated the stored mail's sender (packages/mail `authenticated`, RFC 8601): the
 * topmost Authentication-Results as the connector kept them (`f_autenticacion`, labelled as the rest of the mail, its
 * only source the sender's), read only when it bears the trusted authserv-id of «Autenticación» (AU-250). No trusted
 * id, no header kept, another id on top, a pass for another domain, a top that cannot be read: false.
 */
export function authenticatedMail(e: Mail, sender: string, trustedId: string | null): boolean {
  if (!trustedId) return false;
  const raw = e.entity.values.f_autenticacion;
  const l = e.labels.f_autenticacion;
  const srcs = l?.sources.filter((x) => x.kind === "mail") ?? [];
  if (typeof raw !== "string" || srcs.length !== 1 || srcs[0]?.id.toLowerCase() !== sender)
    return false;
  let headers: unknown;
  try {
    headers = JSON.parse(raw);
  } catch {
    return false;
  }
  if (!Array.isArray(headers)) return false;
  // Only the topmost header is read (AU-250): one that is not well formed is not skipped for the next, it fails.
  const h = headers[0] as unknown;
  if (
    !h ||
    typeof h !== "object" ||
    typeof (h as AuthResults).authserv !== "string" ||
    !Array.isArray((h as AuthResults).results)
  )
    return false;
  const top: AuthResults = {
    authserv: (h as AuthResults).authserv,
    results: ((h as AuthResults).results as unknown[]).flatMap((r) =>
      r &&
      typeof r === "object" &&
      typeof (r as AuthResult).method === "string" &&
      typeof (r as AuthResult).result === "string"
        ? [r as AuthResult]
        : [],
    ),
  };
  return authenticated([top], sender, trustedId);
}

/**
 * «Solo conocidos» (AU-250): whether `row` came from a mail whose sender his provider authenticated
 * (`authenticatedMail`) and whom the owner himself made known for `collection`. Fails closed: without the provider's
 * authentication nobody is known, however many decisions. Of his own decisions: `decidedLike(store)` (autoAccept.ts, over `store.journal.proposals("accepted")`
 * and `store.journal.proposals("rejected")` of `entities.create` with a mail source) under the key
 * `entities.create\0mail:<sender>\0<collection>`, judged by `wouldAccept`. The sender is the stored mail's (`senderOf`,
 * by the row's `id`), and the row must carry that mail's source and no other; nothing a mail carries, a reader wrote
 * or a model answered decides it. Any doubt is false, which only narrows a «Sí» to a proposal.
 */
export function knownSender(
  store: UserStore,
  hooks: MailHooks | null,
  row: Row,
  collection: string,
): boolean {
  if (!hooks) return false;
  const e = mailOf(store, hooks, row.json.id);
  if (!e) return false;
  const sender = senderOf(e);
  if (!sender) return false;
  // The «Ejemplos» of the «Lectora»'s panel carry their own outside source, which names no sender: passed over.
  const mails = row.label.sources
    .filter((s) => s.kind === "mail" && s.id !== EXAMPLE_SOURCE.id)
    .map((s) => s.id.toLowerCase());
  if (!mails.length || mails.some((m) => m !== sender)) return false;
  if (!authenticatedMail(e, sender, hooks.trustedAuthserv)) return false;
  const key = `entities.create\u0000mail:${sender}\u0000${collection}`;
  const prior = [
    ...(decidedLike(store, key).get(key) ?? []),
    ...undoneOf(store, hooks, sender, collection),
  ].sort((a, b) => a.at - b.at);
  return wouldAccept(prior.map((x) => x.right));
}

/**
 * What a «Sí» saved in `collection` from the mail of `sender` and he undid, corrected or deleted: his decisions too. What
 * he left alone is none: it was saved without him, and never makes a sender known.
 */
function undoneOf(
  store: UserStore,
  hooks: MailHooks,
  sender: string,
  collection: string,
): { at: number; right: boolean }[] {
  return store.journal.decisionsSince(CELL_AREA, 0).flatMap((d) => {
    if (d.outcome !== "do" || d.result !== "wrong") return [];
    const cell = cellOfArea(d.area);
    if (cell?.action !== "create" || cell.collection !== collection) return [];
    const e = mailOf(store, hooks, mailOfRun(store, d.run));
    if (!e || senderOf(e) !== sender) return [];
    return [{ at: d.resultAt ?? d.at, right: false }];
  });
}

/** The title field's key of a collection, by key. */
function titleKeyOf(store: UserStore, collection: string): string | null {
  const t = Object.values(store.schema().types).find((x) => x.key === collection);
  return t?.fields.find((f) => f.id === t.titleField)?.key ?? null;
}

/** The mail in a run's trigger's row, as the run keeps it. */
function mailIn(fields: string | undefined): string {
  try {
    const id = (JSON.parse(fields ?? "{}") as { id?: unknown }).id;
    return typeof id === "string" ? id : "";
  } catch {
    return "";
  }
}

/** The mail a run of the new engine read: its trigger's row's `id`. */
const mailOfRun = (store: UserStore, run: string) =>
  mailIn(store.journal.automationRun(run)?.fields);

/** The run of an automation a proposal is of, or "". */
const runOfProposal = (p: ProposalRow) =>
  p.tool === ACCEPT_RUN ? String((p.args as RunArgs).values?.run?.value ?? "") : "";

/** One thing already asked or made: its title and what its values say of its day and hours. */
interface Item {
  /** The proposal that asked it; null for what a «Sí» saved with none. */
  proposal: ProposalRow | null;
  at: number;
  title: string;
  rows: { arg: string; value?: unknown }[];
  /** The key of the collection it goes to. */
  collection: string;
}

const typeNamed = (store: UserStore, key: string) =>
  Object.values(store.schema().types).find((t) => t.key === key);
/** The rows of what goes to `collection`, with its day and its hour told apart. */
const clocked = (store: UserStore, collection: string, rows: Item["rows"]) =>
  clockRows(store, typeNamed(store, collection), rows);

/** The things a proposal of a mail asks to create: the old engine's one, or the first of a run's. */
function itemsOf(store: UserStore, p: ProposalRow): Item[] {
  if (p.tool === "entities.create") {
    const rows = (p.view as { rows?: { arg: string; value?: unknown }[] }).rows ?? [];
    const t = rows.find((r) => r.arg === "values.title")?.value;
    const collection = String(rows.find((r) => r.arg === "type")?.value ?? "");
    return typeof t === "string" && t
      ? [
          {
            proposal: p,
            at: p.created,
            title: t,
            rows: clocked(store, collection, rows),
            collection,
          },
        ]
      : [];
  }
  if (p.tool !== ACCEPT_RUN) return [];
  const first = (p.view as Partial<RunProposalView>).run?.first ?? [];
  return first.flatMap((a) => {
    if (a.action !== "create") return [];
    const key = titleKeyOf(store, a.collection);
    const t = key ? a.values[key]?.value : undefined;
    if (typeof t !== "string" || !t) return [];
    const own = Object.entries(a.values).map(([k, v]) => ({ arg: `values.${k}`, value: v.value }));
    const rows = clocked(store, a.collection, own);
    return [{ proposal: p, at: p.created, title: t, rows, collection: a.collection }];
  });
}

/**
 * What a run saved, as it saved it: with a «Sí» nothing was proposed, so only the log tells (AU-18: each operation
 * carries its run). What he changed, undid or deleted since is there too.
 */
function savedBy(store: UserStore, run: string): Item[] {
  const types = store.schema().types;
  return store.log({ run }).flatMap((op) => {
    if (op.kind !== "create" || op.undoes !== null) return [];
    const made = (op.after as { entity?: { type?: string; values?: Record<string, unknown> } })
      ?.entity;
    const def = made?.type ? types[made.type] : undefined;
    const title = def && made?.values?.[def.titleField];
    if (!def || typeof title !== "string" || !title) return [];
    const own = def.fields.map((f) => ({ arg: `values.${f.key}`, value: made?.values?.[f.id] }));
    const rows = clockRows(store, def, own);
    return [{ proposal: null, at: op.at, title, rows, collection: def.key }];
  });
}

/** What a row says of its day and hours, as far as `collection` can keep them: one with no hour says none. */
function whenIn(store: UserStore, collection: string, rows: Item["rows"]): string {
  const def = typeNamed(store, collection);
  // A day and its hour in one field say both.
  const both = !!def && !!rolesOf(store.schema(), def.id).start;
  const has = (type: string) =>
    !def || both || def.fields.some((f) => f.type === type && !f.archived);
  const { day, start, end } = whenParts(rows);
  const said = [has("date") ? day : null, ...(has("time") ? [start, end] : [])];
  return whenOf(said.map((value) => ({ arg: "values.", value })));
}

/** The mail a proposal came from, on either engine. */
const mailOfProposal = (store: UserStore, hooks: MailHooks, p: ProposalRow) =>
  p.tool === ACCEPT_RUN ? mailOfRun(store, runOfProposal(p)) : hooks.mailOfProposal(p);
interface RunArgs {
  values?: { run?: { value?: unknown } };
}

/** The source of what he wrote in an automation's own steps (ownerLabels.ts `automationLabel`): every row's card has it. */
const OWN = "user-edit:automation:";

/**
 * What `sender` already has waiting (AU-255): the titles of the pending proposals whose every source of outside is
 * a mail of that sender (what the automation itself says aside: its panels, their «Ejemplos»), latest first, each once, at most 20 of 200 characters. Read from the journal's pending
 * proposals of both engines; one he corrected is never among them (a pending one has no edits).
 */
export function pendingTitles(
  store: UserStore,
  sender: string,
  open: (p: ProposalRow) => boolean = () => true,
): string[] {
  const mine = `mail:${sender}`;
  const titles = store.journal
    .proposals("pending")
    .filter((p) => {
      if (p.edits || !open(p)) return false;
      const outside = p.sources.filter(
        (s) =>
          !s.startsWith("code:") &&
          !s.startsWith("model:") &&
          // What he told Boni of his websites (sites.ts), as his panels.
          !s.startsWith("guide:") &&
          !s.startsWith(OWN) &&
          s !== EXAMPLE,
      );
      return outside.length > 0 && outside.every((s) => s.toLowerCase() === mine);
    })
    .sort((a, b) => b.created - a.created)
    .flatMap((p) => itemsOf(store, p).map((i) => i.title.slice(0, PENDING_TITLES.chars)));
  return [...new Set(titles)].slice(0, PENDING_TITLES.n);
}

/** A value of the step's panel, as resolved by the engine. */
const param = (call: BoniCall, key: string): Cell | undefined => call.values[key]?.value;

/** The rows of a table parameter. */
const tableOf = (v: Cell | undefined): Record<string, Cell>[] =>
  Array.isArray(v)
    ? v.filter(
        (r): r is Record<string, Cell> => typeof r === "object" && r !== null && !Array.isArray(r),
      )
    : [];

/** The collections of a «Decisora»'s panel, by key, each once. */
export function deciderKeys(v: Cell | undefined): string[] {
  const keys = (Array.isArray(v) ? v : []).flatMap((r) =>
    typeof r === "string"
      ? [r]
      : typeof r === "object" && r !== null && !Array.isArray(r) && typeof r.collection === "string"
        ? [r.collection]
        : [],
  );
  return [...new Set(keys)];
}

/** The row a piece gives on, made by code: the mail's id and only what code set. */
function out(json: Record<string, Cell>, output?: string): BoniAnswer & { rows: unknown[] } {
  return { rows: [{ ...(output ? { output } : {}), json }], label: CODE_LABEL };
}
const CODE_LABEL = label("own", "public", [{ kind: "code", id: "mail" }]);
const none = (): BoniAnswer => ({ rows: [], label: CODE_LABEL });

/** A day or hour as the reading gives it, or null. */
const textOr = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

/** An answer as its check judged it: what is good in it, how many things that is, and what could not be used. */
interface Judged<T> {
  value: T;
  kept: number;
  left: Left;
}
type Read<T> = Judged<T> & { label: Label };

/** The answer was cut off by the call's length (`ProviderError` «max-tokens»): nothing of it came. */
const CUT = "model-max-tokens";
/** The refusals that say a model answered nothing of use for this mail, not that none could be asked. */
const UNUSABLE: ReadonlySet<string> = new Set([
  BAD_ANSWER,
  CUT,
  "model-refusal",
  "model-not-json",
  "model-bad-body",
]);

/** The first `n` things of `left`. */
const atMost = (left: Left, n: number): Left => {
  const some: Left = {};
  let room = n;
  for (const [why, many] of Object.entries(left) as [LeftWhy, number][]) {
    if (room <= 0) break;
    leaveOut(some, why, Math.min(many, room));
    room -= many;
  }
  return some;
};

/**
 * Two readings of the same mail as one: everything good of the first, and what only the second gives (task 345). The
 * second lists again what the first had, sometimes in other words: each thing of the first stands for one alike of the
 * second, so two alike things of one mail are still two. What the first left out and the second gives no thing for is
 * left out all the same, and said.
 */
export function bothReadings(was: Judged<Reading>, now: Judged<Reading>): Judged<Reading> {
  const rest = [...now.value.all];
  const take = (same: (title: string) => boolean) => {
    const at = rest.findIndex((x) => same(x.title));
    if (at >= 0) rest.splice(at, 1);
    return at >= 0;
  };
  const reworded = was.value.all.filter(
    (i) => !take((t) => normalizeTitle(t) === normalizeTitle(i.title)),
  );
  for (const i of reworded) take((t) => likeTitle(t, i.title));
  const missing = leftCount(was.left) - rest.length;
  const left =
    leftCount(now.left) >= missing ? { ...now.left } : atMost(was.left, Math.max(0, missing));
  const room = READ_LIMITS.items - was.value.all.length;
  if (rest.length > room) leaveOut(left, "count", rest.length - room);
  const all = [...was.value.all, ...rest.slice(0, room)];
  const value = { all } as unknown as Reading;
  for (const { module, ...item } of all) {
    value[module] ??= [];
    value[module].push(item);
  }
  return { value, kept: all.length, left };
}

/** How many fields of a fill have a value. */
const filledIn = (f: Filled) => Object.values(f.values).filter((v) => v !== null).length;

/** Two fills of the same thing as one: each field as the first gave it, or else the second. */
function bothFills(was: Judged<Filled>, now: Judged<Filled>): Judged<Filled> {
  const values = { ...now.value.values };
  for (const [k, v] of Object.entries(was.value.values)) if (v !== null) values[k] = v;
  const value = { values, note: was.value.note ?? now.value.note };
  const kept = filledIn(value);
  return { value, kept, left: atMost(now.left, Object.keys(values).length - kept) };
}

/**
 * What a reader answered, checked, and asked once more when something of it could not be used (AU-59), saying what by
 * code. What is good in either answer stays (`both`, task 345): one bad thing never takes the good ones with it. When
 * neither has a good thing and something was left out, the piece fails, also if the second only says there is nothing;
 * after an answer that could not be read at all, a second good one that says there is nothing is believed.
 */
async function readChecked<T>(
  call: BoniCall,
  r: Parameters<NonNullable<BoniCall["read"]>>[0],
  check: (answer: unknown) => Judged<T> | null,
  both: (was: Judged<T>, now: Judged<T>) => Judged<T>,
): Promise<Read<T> | { refused: string; why?: string }> {
  if (!call.read) throw new BoniFault("no-reader");
  const first = await call.read(r);
  let was: Read<T> | null = null;
  let bad: Left;
  if ("refused" in first) {
    if (first.refused !== CUT) return first;
    bad = { cut: 1 };
  } else {
    const got = check(first.answer);
    // Past the most a mail gives it is not asked again: the first ones are good, and it would give as many.
    if (got && Object.keys(got.left).every((k) => k === "count"))
      return { ...got, label: first.label };
    if (got) was = { ...got, label: first.label };
    bad = got ? got.left : { answer: 1 };
  }
  const second = await call.read({ ...r, again: { fault: Object.keys(bad).join(",") } });
  const got = "refused" in second ? null : check(second.answer);
  const now = got && !("refused" in second) ? { ...got, label: second.label } : null;
  const best = was && now ? { ...both(was, now), label: join(was.label, now.label) } : (now ?? was);
  if (best && (best.kept || !leftCount(best.left))) return best;
  if ("refused" in second) return second;
  return { refused: BAD_ANSWER, why: Object.keys(got && best ? best.left : { answer: 1 }).join() };
}

/** Keeps in the step's record what was left out of an answer that was used (`AiRecord.left`). */
const sayLeft = (call: BoniCall, left: Left): void => {
  for (const [why, n] of Object.entries(left)) call.left?.(why, n);
};

/**
 * The collection his answer names, among the «Decisora»'s: by its key, by its name now, or as the question's option it
 * was, which keeps the name it had when the version was made (one renamed while the question waited): the only option
 * that is no collection's name now, or else by its place. Null when nobody can tell which it was.
 */
function answeredKey(
  store: UserStore,
  doc: Automation | undefined,
  panel: readonly string[],
  answer: Cell,
): string | null | undefined {
  const types = Object.values(store.schema().types);
  const names = doubtOptions(
    panel.map((key) => ({ key, name: types.find((t) => t.key === key)?.name ?? key })),
  );
  const named =
    panel.find((k, i) => k === answer || names[i] === answer) ??
    // One that shared its name when the version was made said its key beside it.
    panel.find((k) => typeof answer === "string" && answer.endsWith(` (${k})`));
  if (named || answer === NONE_OPTION) return named;
  for (const s of doc?.steps ?? []) {
    const options = s.type === ASK_TYPE ? s.params[ASK_PARAMS.options] : null;
    // As Boni draws them: every collection in the «Decisora»'s order, then «Ninguna».
    if (!Array.isArray(options) || options.length !== panel.length + 1) continue;
    const at = options.indexOf(answer as never);
    const renamed = panel.filter((_, i) => !options.includes(names[i] as never));
    if (at < 0 || !renamed.length) continue;
    const old = options.filter((o) => o !== NONE_OPTION && !names.includes(o as string));
    if (renamed.length === 1 && old.length === 1) return renamed[0];
    // Several: by its place, unless one that keeps its name says that he put them in another order.
    const placed = names.every((n, i) => !options.includes(n as never) || options[i] === n);
    return placed ? panel[at] : null;
  }
  return undefined;
}

/** The «Decisora» of the version that runs: its collections, by key. */
export const panelCollections = (doc: Automation | undefined): string[] => {
  const d = doc?.steps.find((s) => s.type === "boni.mailDecider");
  return d ? deciderKeys(d.params[BONI_PARAMS.collections] as Cell) : [];
};

/**
 * One unit of a «Leer correo» piece, or null when `call` is none of them (the port then runs it as before). `doc`:
 * the version that runs, as stored (the «Rellenadora» matches an answer only against its «Decisora»).
 */
export async function runMailPiece(
  store: UserStore,
  hooks: MailHooks | null,
  call: BoniCall,
  doc: Automation | undefined,
): Promise<BoniAnswer | null> {
  const run = PIECES[call.type];
  if (!run) return null;
  if (!hooks) throw new BoniFault("no-mailbox");
  const row = call.row;
  if (!row) return none();
  const e = mailOf(store, hooks, row.json.id);
  if (!e) throw new BoniFault("not-a-mail");
  return run({ store, hooks, call, doc, row, e: asKept(store, e) });
}

interface Ctx {
  store: UserStore;
  hooks: MailHooks;
  call: BoniCall;
  doc: Automation | undefined;
  row: Row;
  e: Mail;
}

const PIECES: Record<string, (c: Ctx) => Promise<BoniAnswer>> = {
  "boni.mailRule": async ({ call, row, e }) => {
    const from = String(e.entity.values.f_de ?? "").toLowerCase();
    const rule = tableOf(param(call, BONI_PARAMS.rules)).find((r) => {
      const s = typeof r.sender === "string" ? r.sender.toLowerCase().trim() : "";
      return !!s && (s.startsWith("@") ? from.endsWith(s) : from === s);
    });
    if (rule?.do === "skip") return call.startedBy === "user" ? out({ ...row.json }) : none();
    const json: Record<string, Cell> = { id: e.entity.id };
    if (rule?.do === "collection" && typeof rule.collection === "string")
      json.rule = rule.collection;
    return out(json);
  },

  "boni.mailInvitation": async ({ hooks, row, e }) => {
    const v = e.entity.values;
    const rows: { json: Record<string, Cell> }[] = [{ json: { ...row.json } }];
    const uid = textOr(v.f_evento_uid);
    const title = textOr(v.f_evento_titulo);
    if (uid && title && !(await hooks.noInvitation(e.entity.id)))
      rows.push({
        json: {
          id: e.entity.id,
          ...(typeof row.json.rule === "string" ? { rule: row.json.rule } : {}),
          kind: "events",
          invitation: true,
          title: title.slice(0, 200),
          due: textOr(v.f_evento_dia),
          start: textOr(v.f_evento_inicio),
          end: textOr(v.f_evento_fin),
          quote: "",
        },
      });
    return { rows, label: CODE_LABEL };
  },

  "boni.mailReader": async ({ store, hooks, call, row, e }) => {
    if (typeof row.json.kind === "string") return out({ ...row.json });
    const v = e.entity.values;
    const mail = mailLabel(e);
    const sender = senderOf(e);
    // What that sender has waiting, and an invitation's title: from outside, in their own markers (AU-255).
    const aside = label("external", "personal", sender ? [{ kind: "mail", id: sender }] : [], true);
    const inv = textOr(v.f_evento_uid) ? textOr(v.f_evento_titulo) : null;
    // Nor what is waiting from a mail he has closed to the models since (AU-166).
    const closed = closedNow(store);
    // Nor one that would become a row he keeps from them (D-175).
    const level = proposalLevels(store, true);
    const open = (p: ProposalRow) =>
      !closed.some || (!closed.has(mailOfProposal(store, hooks, p)) && level(p) === "visible");
    const pending = sender ? pendingTitles(store, sender, open) : [];
    const known = [...(inv ? [inv.slice(0, PENDING_TITLES.chars)] : []), ...pending].slice(
      0,
      PENDING_TITLES.n,
    );
    const raw = param(call, BONI_PARAMS.modules);
    const mods = modulesOf(Array.isArray(raw) ? (raw as string[]) : ["tasks", "events"]);
    const sites = sitesOf(store).slice(0, PIECE_SITES.n);
    const got = await readChecked<Reading>(
      call,
      {
        texts: [
          { value: hooks.text(v, e.entity.body), label: mail, derived: false },
          ...known.map((t) => ({ value: t, label: join(aside, mail), derived: false })),
        ],
        userIn: hooks.userIn(v),
        ...(sites.length
          ? { sites: sites.map((s) => ({ value: s.said, label: s.label, derived: false })) }
          : {}),
      },
      (a) => {
        const x = checkReadMessage(a, mods, sites.length);
        return x && { value: x.reading, kept: x.reading.all.length, left: x.left };
      },
      bothReadings,
    );
    if ("refused" in got) throw new BoniFault(got.refused, got.why);
    sayLeft(call, got.left);
    const base: Record<string, Cell> = { id: e.entity.id };
    if (typeof row.json.rule === "string") base.rule = row.json.rule;
    return {
      rows: got.value.all.map((i) => ({
        json: {
          ...base,
          kind: i.module,
          title: i.title,
          due: i.due ?? null,
          start: i.start ?? null,
          end: i.end ?? null,
          quote: i.quote ?? "",
          // The website of his he does it in, by its id: the card reads its address (D-142).
          ...(i.site ? { [CHOSEN.site]: sites[i.site - 1]?.id ?? null } : {}),
        },
      })),
      label: join(got.label, mail),
    };
  },

  "boni.fold": async ({ store, hooks, call, row, e }) => {
    const title = typeof row.json.title === "string" ? row.json.title : "";
    if (!title) return out({ ...row.json });
    const days =
      typeof param(call, BONI_PARAMS.days) === "number"
        ? (param(call, BONI_PARAMS.days) as number)
        : 60;
    const id = e.entity.id;
    const thread = hooks.threadMails(id, days);
    // A mail read again (his «Volver a leer», or a run that failed half way) has what it made before too; «Probar» reads
    // it afresh.
    const mails = call.test ? thread : new Set([...thread, id]);
    if (!mails.size) return out({ ...row.json });
    const since = Math.min(Date.now() - days * DAY, e.entity.created);
    // The runs that read them, asked once (A-15): the mail of each of theirs.
    const runs = new Map(
      store.journal.automationRunsSince(call.automation, since).flatMap((r) => {
        const mail = mailIn(r.fields);
        return mails.has(mail) ? [[r.id, mail] as const] : [];
      }),
    );
    // A mail read for the first time, alone in its thread: nothing to compare it with.
    const converted = store.journal.flowConversion(call.automation)?.changed ?? 0;
    if (!thread.size && runs.size <= 1 && e.entity.created > converted) return out({ ...row.json });
    const mailOfIt = (p: ProposalRow) =>
      p.tool === ACCEPT_RUN ? runs.get(runOfProposal(p)) : hooks.mailOfProposal(p);
    const when = whenOf(
      ["due", "start", "end"].map((k) => ({ arg: `values.${k}`, value: row.json[k] })),
    );
    // An invitation sent again under another title is the same event (task 278).
    const invited = row.json.invitation === true;
    const sure = (m: Mail) => authenticatedMail(m, senderOf(m) ?? "", hooks.trustedAuthserv);
    const again = (i: Item & { mail?: string }) => {
      const m = invited && i.mail ? store.get(i.mail) : null;
      return (
        !!m &&
        sameInvitation(m, e, sure) &&
        likeTitle(i.title, textOr(m.entity.values.f_evento_titulo) ?? "")
      );
    };
    const earlier = store.journal
      .proposals()
      .filter(
        (p) =>
          p.created >= since &&
          p.status !== "stale" &&
          (p.tool === "entities.create" || p.tool === ACCEPT_RUN) &&
          mails.has(mailOfIt(p) ?? ""),
      )
      .flatMap((p) => itemsOf(store, p).map((i) => ({ ...i, mail: mailOfIt(p) })))
      .concat([...runs].flatMap(([run, mail]) => savedBy(store, run).map((i) => ({ ...i, mail }))))
      .filter((i) => {
        if (!again(i)) return likeTitle(i.title, title);
        const m = i.proposal?.status === "pending" ? null : store.get(i.mail ?? "");
        return !m || !hooks.eventGone?.(m, e.entity.created);
      });
    const own = ["due", "start", "end"].map((k) => ({ arg: `values.${k}`, value: row.json[k] }));
    const sameWhen = (i: Item & { mail?: string }) => {
      const m = i.mail && again(i) ? store.get(i.mail) : null;
      const beyond = m && beyondDay(m.entity.values, e.entity.values);
      // Another place or link is news only while its card waits: one he refused stays refused (task 306).
      const waits = i.proposal?.status === "pending";
      if (m && waits && !samePlace(m.entity.values, e.entity.values)) return false;
      return beyond === "same" || beyond === "other"
        ? beyond === "same"
        : whenIn(store, i.collection, own) === whenIn(store, i.collection, i.rows);
    };
    const said = earlier.map((i) => ({
      ...i,
      mail: i.mail ?? "",
      at: store.get(i.mail ?? "", { body: false })?.entity.created ?? 0,
      // Compared as its collection keeps it: a task saved with no hour is the same as the mail's at ten.
      // An invitation says more than a day and its hours: until what day it lasts, and on which it repeats.
      when: sameWhen(i) ? when : null,
      // This very mail said it, or its card waits.
      stands: i.mail === id || i.proposal?.status === "pending",
    }));
    // What a card asked is the same thing with an alike title, in its thread. In this very mail two things may be alike
    // («Enviar el contrato», «Enviar el contrato firmado»), and what was saved alone he may not have seen: only the same
    // title is the same thing there, and another is asked. An invitation says itself which event it is.
    const same = said.filter(
      (i) =>
        (i.mail !== id && (i.proposal || again(i))) ||
        normalizeTitle(i.title) === normalizeTitle(title),
    );
    // His hand asks for it again («Proponer tarea», «Reintentar»): it is a card, unless one waits already.
    const byHand = call.startedBy === "user";
    const counted = byHand ? same.filter((i) => i.proposal?.status === "pending") : same;
    // Another hour of the invitation that still waits was never his: back at the one he accepted, it goes on only for
    // the connector to withdraw that one, and this one with it (mail.ts `foldThread`).
    const between = counted.filter(
      (i) =>
        i.proposal?.status === "pending" &&
        i.mail !== id &&
        i.at <= e.entity.created &&
        whenOf(i.rows) !== when &&
        again(i),
    );
    const rest = counted.filter((i) => !between.includes(i));
    if (repeated(rest, when) && !between.length) return none();
    const prev = said.sort((a, b) => b.at - a.at)[0];
    if (!prev) return out({ ...row.json });
    return out({
      ...row.json,
      [CHOSEN.before]: { proposal: prev.proposal?.id ?? null, ...whenParts(prev.rows) },
    });
  },

  "boni.mailDecider": async ({ store, hooks, call, row, e }) => {
    const keys = deciderKeys(param(call, BONI_PARAMS.collections));
    const title = typeof row.json.title === "string" ? row.json.title : "";
    const rule = typeof row.json.rule === "string" ? row.json.rule : null;
    if (!keys.length || !title) return none();
    const chosen = (key: string) => out({ ...row.json, [CHOSEN.collection]: key });
    if (rule && keys.includes(rule)) return chosen(rule);
    if (keys.length === 1) return chosen(keys[0] as string);
    const doubt = () => out({ ...row.json }, BONI_DOUBT);
    const open = keys.filter((k) => {
      const t = hooks.target(k);
      return t && !t.closed;
    });
    if (open.length < 2) return doubt();
    const quote = typeof row.json.quote === "string" ? row.json.quote : "";
    const text = `${hooks.text(e.entity.values, e.entity.body)}\n\nElemento: ${title}${quote ? `\n«${quote}»` : ""}`;
    const ask = async (options: string[]) => {
      if (!call.read) throw new BoniFault("no-reader");
      const r = await call.read({
        texts: [{ value: text, label: mailLabel(e), derived: false }],
        options,
      });
      if ("refused" in r) return r;
      const a = r.answer as { choice?: unknown; confidence?: unknown };
      return typeof a?.choice === "string" && typeof a.confidence === "number"
        ? { choice: a.choice, confidence: a.confidence }
        : { refused: BAD_ANSWER };
    };
    const c = await ask(open);
    // No decision model in «Modelos», or no answer of its of any use (task 345): nobody decides, he is asked. Failing
    // would take the mail's other things with this one.
    const undecided = (why: string) => {
      if (why === "no-model" || UNUSABLE.has(why)) return doubt();
      throw new BoniFault(why);
    };
    if ("refused" in c) return undecided(c.refused);
    const r = await ask([...open].reverse());
    if ("refused" in r) return undecided(r.refused);
    // As the old decider (agent.ts `decideChoice`): sure only when both orders agree, with the lesser confidence,
    // calibrated by what came of its earlier choices.
    const p =
      c.choice === r.choice && open.includes(c.choice) ? Math.min(c.confidence, r.confidence) : 0;
    const sure = calibrate(p, levelsOf(store.journal.decisions("choice", 200)));
    return resolve(sure, "A", true, { ask: 0, do: DECIDE_AT }) === "do"
      ? chosen(c.choice)
      : doubt();
  },

  "boni.mailFiller": async ({ store, hooks, call, row, e, doc }) => {
    const panel = panelCollections(doc);
    const answer = row.json[ANSWER_FIELD];
    // After «Preguntar», his answer names the collection, only among the «Decisora»'s.
    const key =
      answer !== undefined
        ? answeredKey(store, doc, panel, answer)
        : typeof row.json[CHOSEN.collection] === "string" &&
            panel.includes(row.json[CHOSEN.collection] as string)
          ? (row.json[CHOSEN.collection] as string)
          : undefined;
    const title = typeof row.json.title === "string" ? row.json.title : "";
    // Said as a failure, never in silence nor in another's place.
    if (key === null) throw new BoniFault("no-collection");
    if (!key || !title) return none();
    const t = hooks.target(key);
    const titleKey = titleKeyOf(store, key);
    // Archived since: said as a failure, never in silence.
    if (!t || !titleKey) throw new BoniFault("no-collection");
    const values: Record<string, Cell> = { [titleKey]: title };
    const due = textOr(row.json.due);
    const start = textOr(row.json.start);
    const end = textOr(row.json.end);
    if (t.date && due) values[t.date] = due;
    if (t.time && start) values[t.time] = start;
    if (t.endTime && end) values[t.endTime] = end;
    // An invitation says exactly when: also where the collection keeps the day and the hour in one field.
    const def = row.json.invitation === true ? typeNamed(store, key) : undefined;
    if (def) Object.assign(values, instantsOf(store, def, spanKept(e.entity.values)));
    const fields = fillOf(store, key, t.fill);
    let lab = CODE_LABEL;
    let note: string | null = null;
    if (fields.length) {
      const read = readChecked<Filled>(
        call,
        {
          texts: [
            {
              value: `${hooks.text(e.entity.values, e.entity.body)}\n\nElemento: ${title}`,
              label: mailLabel(e),
              derived: false,
            },
          ],
          collection: key,
        },
        (a) => {
          const x = checkFill(a, fields);
          return x && { value: x.filled, kept: filledIn(x.filled), left: x.left };
        },
        bothFills,
      );
      const got = await (answer === undefined
        ? read
        : read.catch((err) => {
            if (err instanceof BoniFault) return { refused: err.code, why: undefined };
            throw err;
          }));
      if ("refused" in got) {
        // What the mail asks is read already: a fill nobody can use leaves its fields empty and takes nothing with it.
        const why = got.why ?? (got.refused === CUT ? "cut" : "answer");
        if (UNUSABLE.has(got.refused))
          sayLeft(call, Object.fromEntries(why.split(",").map((c) => [c, 1])));
        else if (answer === undefined) throw new BoniFault(got.refused);
      } else {
        sayLeft(call, got.left);
        for (const [k, v] of Object.entries(got.value.values))
          if (values[k] === undefined) values[k] = v as Cell;
        note = got.value.note;
        lab = got.label;
      }
    }
    const json: Record<string, Cell> = {
      ...row.json,
      [CHOSEN.collection]: key,
      [CHOSEN.values]: values,
      ...(note ? { [CHOSEN.note]: note } : {}),
    };
    delete json[ANSWER_FIELD];
    return { rows: [{ json }], label: lab };
  },

  "boni.mailRelations": async ({ hooks, row, e }) => {
    const key = row.json[CHOSEN.collection];
    const given = row.json[CHOSEN.values];
    if (
      typeof key !== "string" ||
      typeof given !== "object" ||
      given === null ||
      Array.isArray(given)
    )
      return out({ ...row.json });
    const values = { ...(given as Record<string, Cell>) };
    for (const [k, id] of Object.entries(hooks.relations(e.entity.id, key)))
      if (values[k] === undefined || values[k] === null) values[k] = id;
    return out({ ...row.json, [CHOSEN.values]: values });
  },
};

/**
 * The fields the «Rellenadora» fills in a collection: its closed choices and checkboxes from its definition, never
 * a relation (whose options are his records' titles: «Buscar relaciones» sets those by code).
 */
export function fillOf(store: UserStore, key: string, fill?: FillField[]): FillField[] {
  const t = Object.values(store.schema().types).find((x) => x.key === key);
  if (!t) return [];
  const relation = new Set(t.fields.filter((f) => f.type === "relation").map((f) => f.key));
  return (fill ?? []).filter((f) => !relation.has(f.key));
}
