import { leaf } from "@boni/agent";
import { label } from "@boni/entities";
import type { ProposalRow, UserStore } from "@boni/store";
import { runRowOf } from "./automations/acceptRunName.ts";
import { closedRecords } from "./automations/closed.ts";
import { copiesOutside } from "./automations/copies.ts";
import type { GuideExample, MailGuide, MailRule, Target } from "./mail.ts";
import { proposalLevels } from "./wouldBe.ts";

/**
 * The reviewer (docs/nucleo.md 7.4b, point 3): it learns from the owner's decisions on the proposals that came
 * from his mail, and only proposes. A reader (`review_reading`) sees those decisions (someone else's text,
 * between markers) and may answer only rules from the guide's catalogue and ids of decisions; the code
 * checks every rule against the decisions themselves, builds the examples from the owner's own choices, and
 * measures the candidate guide by reading again mail he already decided. A suggestion is kept only if it
 * gets more of his decisions right; the owner accepts or rejects it.
 */

/** One of the owner's decisions on a proposal that came from a mail. */
export interface Decision {
  id: string;
  proposal: string;
  mail: string;
  sender: string;
  userIn: string;
  collection: string;
  title: string;
  due: string | null;
  accepted: boolean;
  /**
   * What the reading proposed when the owner corrected it before accepting (decided 2026-10-23): a prediction error,
   * like a rejection; `title` and `collection` above are then his.
   */
  corrected?: { title?: string; collection?: string };
  at: number;
  /** When the proposal was made (orders decisions taken at the same moment). */
  made: number;
}

export interface Suggestion {
  id: string;
  rules: MailRule[];
  examples: GuideExample[];
  /** The «Lectora»'s «Indicaciones» rewritten (AU-211, part 2b): only as a change of «Leer correo»'s draft. */
  instructions?: string;
  /** Decisions the current guide and the suggested one get right, out of `total` (mail read again). */
  before: number;
  after: number;
  total: number;
  at: number;
  /** The background run that measured it (its decision of docs/fiabilidad.md hangs from it). */
  run?: string;
}

/** The fewest decisions a review works on (learning.ts `REVIEW_EVERY` never asks for a look with fewer). */
export const MIN_DECISIONS = 10;
const MAX_DECISIONS = 60;
/**
 * Mail read again to measure, with each guide: «Medir releyendo»'s setting (`mails`, F7), never more than 20 (two
 * readings each, so a review fits in the day's 45 of automations/repeat.ts) nor fewer than 1; 20 when not given.
 */
export const MEASURE = 20;

export function measureMails(setting: unknown): number {
  const n = typeof setting === "number" && Number.isFinite(setting) ? Math.round(setting) : MEASURE;
  return Math.min(MEASURE, Math.max(1, n));
}

/** The mail whose plan made a proposal (its first step reads it). */
export function mailOfRun(store: UserStore, run: string): string | null {
  const r = store.journal.run(run);
  return r?.input ?? mailOfPlan(r?.plan);
}

/** The mail a plan reads first (a mail's reading starts by reading it), or null. */
export function mailOfPlan(plan: unknown): string | null {
  const first = (plan as { steps?: { tool?: string; args?: { id?: { lit?: unknown } } }[] } | null)
    ?.steps?.[0];
  return first?.tool === "entities.get" && typeof first.args?.id?.lit === "string"
    ? first.args.id.lit
    : null;
}

/**
 * The owner's decisions on proposals from mail of the collection `type`, oldest first (the latest 60): a proposal to create
 * of the engine of before, or one row of a «Leer correo» run's (AU-251), whose agent run keeps the mail it read and
 * whose title is under its collection's title field.
 */
export function decisions(
  store: UserStore,
  type: string,
  userInOf: (values: Record<string, unknown>) => string,
): Decision[] {
  const out: (Decision & { of: ProposalRow })[] = [];
  // A mail the owner has closed to the models since teaches nothing to one (AU-166).
  const closed = closedRecords(store);
  const schema = store.schema().types;
  const nameOf = (k: string) => Object.values(schema).find((t) => t.key === k)?.name ?? k;
  const titleKeyOf = (k: string) => {
    const t = Object.values(schema).find((x) => x.key === k);
    return t?.fields.find((f) => f.id === t.titleField)?.key ?? null;
  };
  for (const status of ["accepted", "rejected"] as const)
    for (const p of store.journal.proposals(status)) {
      const isRow = runRowOf(p) !== null;
      if ((p.tool !== "entities.create" && !isRow) || p.decided === null) continue;
      const mail = mailOfRun(store, p.run);
      const m = mail ? store.get(mail) : null;
      if (!m || m.entity.type !== type || closed(m)) continue;
      const rows = (p.view as { rows?: { arg: string; value: unknown }[] }).rows ?? [];
      const row = (a: string) => rows.find((r) => r.arg === a)?.value;
      const key = String(row("type") ?? "");
      const titleKey = isRow ? titleKeyOf(key) : "title";
      if (!titleKey) continue;
      const title = row(`values.${titleKey}`);
      if (typeof title !== "string") continue;
      const due = rows.find(
        (r) => r.arg.startsWith("values.") && /^\d{4}-\d{2}-\d{2}$/.test(String(r.value)),
      );

      // The owner's corrections: his title and collection, and what was proposed.
      const e = p.edits;
      const fixedTitle = e?.values?.[titleKey]?.to;
      const myTitle = typeof fixedTitle === "string" && fixedTitle !== title ? fixedTitle : null;
      const myKey = e?.type && e.type.to !== key ? e.type.to : null;
      out.push({
        of: p,
        id: "",
        proposal: p.id,
        mail: m.entity.id,
        sender: String(m.entity.values.f_de ?? "").toLowerCase(),
        userIn: userInOf(m.entity.values),
        collection: nameOf(myKey ?? key),
        title: myTitle ?? title,
        ...(myTitle || myKey
          ? {
              corrected: {
                ...(myTitle ? { title } : {}),
                ...(myKey ? { collection: nameOf(key) } : {}),
              },
            }
          : {}),
        due: due ? String(due.value) : null,
        accepted: status === "accepted",
        at: p.decided,
        made: p.created,
      });
    }
  // Nor what was proposed as a row his rules close to them (D-175): asked only of the latest, from the newest back.
  const level = proposalLevels(store);
  const latest: Decision[] = [];
  for (const { of, ...d } of out.sort((a, b) => a.at - b.at || a.made - b.made).reverse()) {
    if (latest.length === MAX_DECISIONS) break;
    if (level(of) === "visible") latest.push(d);
  }
  return latest.reverse().map((d, i) => ({ ...d, id: `d${i + 1}` }));
}

const matches = (rule: string, sender: string) =>
  rule.startsWith("@") ? sender.endsWith(rule) : sender === rule;

/**
 * Whether his decisions speak for the whole of `from`: a domain needs two senders of it, for what he made of one says
 * nothing of the others (one person's mail refused must not leave everybody at the same provider unread).
 */
const spokenFor = (from: string, mine: readonly Decision[]) =>
  !from.startsWith("@") || new Set(mine.map((d) => d.sender)).size > 1;

/**
 * A rule the reviewer suggested, kept only if the owner's decisions show it: "skip" when at least 3 decisions
 * match the sender and he rejected every one of them; "collection" when he accepted at least 2 of its
 * proposals and the collection is one of those marked. Never one the guide already has.
 */
export function checkRule(
  r: { from: string; action: string; collection: string | null },
  ds: readonly Decision[],
  targets: readonly Target[],
  guide: MailGuide,
  excluded: ReadonlySet<string> = new Set(),
): MailRule | null {
  const from = r.from.trim().toLowerCase();
  if (guide.rules.some((g) => g.from === from) || excluded.has(from)) return null;
  const mine = ds.filter((d) => matches(from, d.sender));
  if (!spokenFor(from, mine)) return null;
  if (r.action === "skip") {
    if (mine.length < 3 || mine.some((d) => d.accepted)) return null;
    return { id: `s-${from}`, from, action: "skip" };
  }
  const t = targets.find((x) => x.name === r.collection);
  if (!t?.id || mine.filter((d) => d.accepted).length < 2) return null;
  return { id: `s-${from}`, from, action: "collection", collection: t.id };
}

/**
 * The rules the owner's own corrections show, found by code and nothing else (docs/fiabilidad.md F4: the same change
 * repeated): a sender, or its domain, whose proposals he rejected three or more times and never accepted is
 * skipped; one whose proposals he moved to the same collection twice or more, and never kept elsewhere, goes
 * there. Each passes `checkRule` like a rule the model proposes, and is measured the same way before it is
 * suggested. A domain's rule, which needs two of its senders, covers their own.
 */
export function ruleCandidates(
  ds: readonly Decision[],
  targets: readonly Target[],
  guide: MailGuide,
  excluded: ReadonlySet<string> = new Set(),
): MailRule[] {
  const senders = new Set<string>();
  for (const d of ds) {
    const s = d.sender.trim().toLowerCase();
    const at = s.indexOf("@");
    if (at <= 0) continue;
    senders.add(s);
    senders.add(s.slice(at));
  }
  const out: MailRule[] = [];
  for (const from of senders) {
    const mine = ds.filter((d) => matches(from, d.sender));
    if (mine.length >= 3 && mine.every((d) => !d.accepted)) {
      const r = checkRule({ from, action: "skip", collection: null }, ds, targets, guide, excluded);
      if (r) out.push(r);
      continue;
    }
    const kept = mine.filter((d) => d.accepted);
    const moved = kept.filter((d) => d.corrected?.collection);
    const to = moved[0]?.collection;
    if (moved.length >= 2 && to && kept.every((d) => d.collection === to)) {
      const r = checkRule(
        { from, action: "collection", collection: to },
        ds,
        targets,
        guide,
        excluded,
      );
      if (r) out.push(r);
    }
  }
  return out.filter(
    (r) =>
      r.from.startsWith("@") ||
      !out.some((o) => o.from.startsWith("@") && o.action === r.action && r.from.endsWith(o.from)),
  );
}

/** A mail as the reader reads it (headers, then text), cut to what an example may hold. */
export function mailText(values: Record<string, unknown>, body: string | undefined): string {
  const v = (k: string) => (typeof values[`f_${k}`] === "string" ? String(values[`f_${k}`]) : "");
  const lines = [
    v("de") ? `De: ${v("de_nombre") ? `${v("de_nombre")} ` : ""}<${v("de")}>` : "",
    v("para") ? `Para: ${v("para")}` : "",
    v("cc") ? `Cc: ${v("cc")}` : "",
    v("asunto") ? `Asunto: ${v("asunto")}` : "",
  ].filter(Boolean);
  return `${lines.join("\n")}\n\n${body ?? ""}`.slice(0, 1500);
}

/** An example from one mail the owner decided: what he accepted from it (nothing, if he rejected it all). */
export function exampleOf(
  store: UserStore,
  mail: string,
  ds: readonly Decision[],
): GuideExample | null {
  const m = store.get(mail);
  if (!m) return null;
  const of = ds.filter((d) => d.mail === mail);
  return {
    id: `x-${mail}`,
    subject: String(m.entity.values.f_asunto ?? ""),
    from: String(m.entity.values.f_de ?? ""),
    mail: mailText(m.entity.values, m.entity.body),
    want: of
      .filter((d) => d.accepted)
      .map((d) => ({ module: d.due ? "events" : "tasks", title: d.title, due: d.due })),
  };
}

const words = (s: string) =>
  new Set(
    s
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 2),
  );
/** Whether two titles name the same thing (most of the shorter one's words are in the other). */
export function sameThing(a: string, b: string): boolean {
  const x = words(a);
  const y = words(b);
  if (!x.size || !y.size) return a.trim().toLowerCase() === b.trim().toLowerCase();
  let common = 0;
  for (const w of x) if (y.has(w)) common++;
  return common / Math.min(x.size, y.size) >= 0.6;
}

/**
 * How many of the owner's decisions on these mails a reading gets right: an accepted proposal is right if the
 * reading gives it again, a rejected one if it does not.
 */
export function score(ds: readonly Decision[], produced: Map<string, string[]>): number {
  let right = 0;
  for (const d of ds) {
    const got = (produced.get(d.mail) ?? []).some((t) => sameThing(t, d.title));
    if (got === d.accepted) right++;
  }
  return right;
}

/** The context the reviewer needs from Mails. */
/** What a review works on («Revisar instrucciones»'s pieces, D-51). */
export interface ReviewHost {
  store: UserStore;
  guide: MailGuide;
  targets: Target[];
  ds: Decision[];
  /**
   * Reads one mail by repeating «Leer correo»'s published «Lectora» with the candidate's change, or as published
   * (null): AU-211 part 2b, the measure of a change of its panels. The titles it keeps; null when it is not read.
   */
  repeat: (mail: string, c: ReviewCandidate | null) => Promise<string[] | null>;
  now: number;
  /** Rules (by sender) and examples (by id) the owner rejected before: never suggested again. */
  excluded: ReadonlySet<string>;
  /** Rules his corrections already show, found by code (`ruleCandidates`): suggested even if the model finds nothing. */
  candidates?: readonly MailRule[];
}

/** The reviewer's answer as its reader gives it: rules from the catalogue and the ids of decisions to learn from. */
export interface ReviewerAnswer {
  rules: { from: string; action: string; collection: string | null }[];
  examples: string[];
  /** The «Indicaciones» rewritten whole (AU-211, part 2b), or none. */
  instructions?: string | null;
}

/** What a review would suggest before it is measured: its rules and examples, and the guide they make. */
export interface ReviewCandidate {
  rules: MailRule[];
  examples: GuideExample[];
  /** The new «Indicaciones», when the «Revisora» wrote some that copy nothing of the decisions (part 2b). */
  instructions?: string;
  guide: MailGuide;
}

/**
 * «Tus decisiones» (the flow «Revisar la guía», docs/sistema.md §4.2): the owner's decisions as the reviewer reads them,
 * one line each. Their text quotes other people's mail: external, like the mail itself. Null with too few decisions
 * or no collection to send mail to (nothing to review).
 */
export function reviewInput(ds: readonly Decision[], targets: readonly Target[]) {
  if (ds.length < MIN_DECISIONS || !targets.length) return null;
  const lines = ds.map((d) =>
    [
      d.id,
      d.sender,
      d.userIn,
      d.title,
      d.collection,
      d.accepted ? "accepted" : "rejected",
      ...(d.corrected
        ? [
            `corrected from: ${[d.corrected.title, d.corrected.collection].filter(Boolean).join(" | ")}`,
          ]
        : []),
    ].join(" | "),
  );
  return leaf(lines.join("\n"), label("external", "personal", [{ kind: "mail", id: "review" }]));
}

/**
 * What the reviewer's answer and the rules found by code make (each rule checked against the decisions, the examples
 * built from the owner's own choices), or null when there is nothing to measure.
 */
export function reviewCandidate(
  h: Pick<ReviewHost, "store" | "guide" | "targets" | "ds" | "excluded" | "candidates">,
  out: ReviewerAnswer | null | undefined,
  /** Whether a new text may be proposed: «Leer correo» as an automation, its text not turned down this week. */
  text?: { allowed: boolean; outside: readonly string[] },
): ReviewCandidate | null {
  const { ds } = h;
  const found = h.candidates ?? [];
  if (!out && !found.length) return null;
  const rules = [
    ...found,
    ...(out?.rules ?? [])
      .map((x) => checkRule(x, ds, h.targets, h.guide, h.excluded))
      .filter((x): x is MailRule => !!x && !found.some((c) => c.from === x.from)),
  ];
  // An example is had by its id, or by its mail's text: one in «Leer correo»'s panel carries no id (AU-211).
  const have = new Set(h.guide.examples.flatMap((e) => [e.id, e.mail]));
  const mails = [
    ...new Set((out?.examples ?? []).map((id) => ds.find((d) => d.id === id)?.mail)),
  ].filter((m): m is string => !!m);
  const examples = mails
    .map((m) => exampleOf(h.store, m, ds))
    .filter(
      (e): e is GuideExample =>
        !!e && !have.has(e.id) && !have.has(e.mail) && !h.excluded.has(e.id),
    );
  const t = typeof out?.instructions === "string" ? out.instructions.trim() : "";
  const instructions =
    text?.allowed &&
    t &&
    t !== h.guide.instructions.trim() &&
    !copiesOutside(t, text.outside, h.guide.instructions)
      ? t
      : undefined;
  if (!rules.length && !examples.length && instructions === undefined) return null;
  return {
    rules,
    examples,
    ...(instructions !== undefined ? { instructions } : {}),
    guide: {
      ...h.guide,
      ...(instructions !== undefined ? { instructions } : {}),
      rules: [...h.guide.rules, ...rules],
      examples: [...h.guide.examples, ...examples].slice(-10),
    },
  };
}

/** The mail a candidate is measured on: the latest decided, never the mail its examples come from. */
export function measuredMail(
  ds: readonly Decision[],
  c: ReviewCandidate,
  mails: unknown = MEASURE,
): string[] {
  const shown = new Set(c.examples.map((e) => e.id.slice(2)));
  return [...new Set(ds.map((d) => d.mail).reverse())]
    .filter((m) => !shown.has(m))
    .slice(0, measureMails(mails));
}

/** «Medir releyendo»: how many of the owner's decisions today's guide and the candidate get right, reading that mail again. */
export async function measureCandidate(
  h: Pick<ReviewHost, "ds" | "repeat">,
  c: ReviewCandidate,
  mails: unknown = MEASURE,
): Promise<{ before: number; after: number; total: number }> {
  const measured = measuredMail(h.ds, c, mails);
  const on = h.ds.filter((d) => measured.includes(d.mail));
  const produce = async (with_: ReviewCandidate | null) => {
    const p = new Map<string, string[]>();
    for (const m of measured) p.set(m, (await h.repeat(m, with_)) ?? []);
    return p;
  };
  const before = score(on, await produce(null));
  const after = score(on, await produce(c));
  return { before, after, total: on.length };
}
