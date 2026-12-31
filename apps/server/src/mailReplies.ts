/**
 * Answering a mail, on the server's side (docs/internet.md F20b, IN-20 to IN-24, D-146): whom an answer goes to, what who
 * writes it is given, and leaving it in his mailbox's drafts. The text is written and shown by the core (`reply.ts` of
 * @boni/agent); the way into the mailbox is the drafts' own (`ImapDrafts` of @boni/mail), which cannot send.
 *
 * Everything here is taken from the mail as the connector kept it, by code: its sender (`senderOf`), whether his provider
 * vouches for them, and what they already had of its thread. A subject says nothing of whose a thread is.
 */

import { createHash } from "node:crypto";
import type { Duplex } from "node:stream";
import {
  type ConfirmView,
  leafFrom,
  list,
  REPLY_LIMITS,
  type ReadStore,
  type Replies,
  type ReplyFor,
  rec,
  ToolError,
  type Val,
} from "@boni/agent";
import { type Label, modelMaySee } from "@boni/entities";
import type { ListReaders } from "@boni/entities/shared";
import { ImapDrafts, ImapError, plainAddress, replyMail, replySubject } from "@boni/mail";
import type { ProposalRow, UserStore } from "@boni/store";
import { dayOf } from "./automations/mailCap.ts";
import { authenticatedMail, mailLabel, senderOf } from "./automations/mailPieces.ts";

type Kept = NonNullable<ReturnType<UserStore["get"]>>;

/** What the mail's connector gives of an account's mailbox. */
export interface ReplyBox {
  /** The mail collection's type id. */
  type: string;
  host: string;
  port: number;
  user: string;
  password: string;
  trustedAuthserv: string | null;
  /** The subject the connector writes in a mail that had none. */
  untitled: string;
}
export interface ReplyDeps {
  store: UserStore;
  box: ReplyBox;
  now: () => number;
  zone: string;
  /** Tests only: the IMAP connection. */
  connect?: () => Duplex;
}

const WRITTEN = "reply-written";
const PREPARED = "reply-prepared";
const LEFT = "reply-left";
/**
 * What the cards he said yes to have been through on their way to the mailbox, by their proposals: from just before a card
 * counts as accepted until its draft is there. So one that is accepted and still here was cut half way.
 */
const TRIED = "mail/replies-tried";
interface Tried {
  /** The text he said yes to last: the card shows it, wherever it is opened again. Left out of the oldest ones. */
  text?: string;
  /** Its drafts' identifiers that began to go out: any of them may be in the mailbox. */
  ids: string[];
  /** It went out and nobody said whether it arrived. */
  unsure?: true;
}

/** An address nobody reads: what answers it is lost. */
const NO_REPLY =
  /(?:^|[-+._])(?:no[-._]?(?:reply|responder|contestar|respondre)|do[-._]?not[-._]?(?:reply|respond)|mailer-daemon|postmaster|bounces?)(?:[-+._=]|@)/i;

const text = (v: unknown): string => (typeof v === "string" ? v : "");
const idOf = (v: unknown): string => text(v).trim().replace(/^<|>$/g, "");
/** A mail that says itself which thread it is of: it answers another, or it is the first. Never one joined by its subject. */
const joined = (e: Kept): boolean =>
  !!idOf(e.entity.values.f_en_respuesta_a) ||
  (!!idOf(e.entity.values.f_id_mensaje) &&
    idOf(e.entity.values.f_hilo) === idOf(e.entity.values.f_id_mensaje));
const when = (e: Kept): number => Date.parse(text(e.entity.values.f_fecha)) || e.entity.created;

function mailIn(store: Pick<UserStore, "get">, type: string, id: string): Kept | null {
  const e = store.get(id);
  return e && e.entity.deleted === undefined && e.entity.type === type ? e : null;
}

/**
 * Whether a field says what the mail said as it came: its only source is its sender. Whoever may change the collection (a
 * person it is shared with, an assistant, an automation, he himself) writes with another.
 */
const came = (e: Kept, field: string): boolean => {
  const l = e.labels[field];
  if (!l) return true;
  const [only, ...more] = l.sources;
  return (
    !more.length &&
    only?.kind === "mail" &&
    l.integrity === "external" &&
    only.id.toLowerCase() === text(e.entity.values.f_de).toLowerCase()
  );
};
/** What is said to be its sender's word: to who writes the answer, and on the card. */
const WORDS = ["$body", "f_asunto", "f_de_nombre"];
/** What says of which thread a mail is and whom it went to. */
const PLACE = ["f_hilo", "f_en_respuesta_a", "f_id_mensaje", "f_destinatarios"];

/** Which mailbox it is: the one the card was made for is the one it goes to. */
const boxOf = (box: ReplyBox): string => `${box.user}@${box.host}`.toLowerCase();

/**
 * Who reads an answer to a mail that came through a list: everyone in it when its sender is the list's own address, as some
 * lists write it (`through`: the address that writes to it and its identifier, which is that address with a dot).
 */
function listed(address: string, through: string): ListReaders {
  if (through === "-") return "unknown";
  return through.split(" ").some((x) => x === address || x === address.replace("@", "."))
    ? "everyone"
    : "one";
}

/** Whom an answer to this mail goes to, and what the card says of them; a ToolError when it can go to nobody. */
function addressed(e: Kept, box: ReplyBox): Omit<ReplyFor, "read" | "from"> {
  const address = senderOf(e);
  if (!address || !plainAddress(address)) throw new ToolError("reply-no-sender");
  if (NO_REPLY.test(address)) throw new ToolError("reply-no-reply");
  const v = e.entity.values;
  const asked = came(e, "f_responder_a") ? v.f_responder_a : null;
  const others =
    typeof asked === "string"
      ? asked
          .split(/,\s*/)
          .filter((a) => a && a.toLowerCase() !== address)
          .join(", ")
      : null;
  const subject = text(v.f_asunto);
  const through = came(e, "f_lista") ? text(v.f_lista) : "-";
  return {
    box: boxOf(box),
    to: { name: text(v.f_de_nombre), address },
    subject: replySubject(subject === box.untitled ? "" : subject),
    warn: {
      ...(others === null ? { replyTo: "" } : others ? { replyTo: others } : {}),
      ...(authenticatedMail(e, address, box.trustedAuthserv) ? {} : { unproved: true as const }),
      ...(through ? { list: listed(address, through) } : {}),
      ...(WORDS.every((f) => came(e, f)) ? {} : { touched: true as const }),
    },
  };
}

/** A mail as who writes the answer is given it, each part with its own label. */
function given(e: Kept, letters: number): Val {
  const l = mailLabel(e);
  const at = (field: string, value: string) =>
    leafFrom(value, e.labels[field] ?? l, {
      e: e.entity.id,
      v: e.entity.version,
      f: field,
      t: e.entity.type,
    });
  const v = e.entity.values;
  return rec(
    {
      from: at("f_de_nombre", text(v.f_de_nombre)),
      date: at("f_fecha", text(v.f_fecha)),
      subject: at("f_asunto", text(v.f_asunto)),
      text: at("$body", (e.entity.body ?? "").slice(0, letters)),
    },
    l,
  );
}

/**
 * The mails of its thread that the one answered already had (IN-22): the ones they wrote and the ones that went to them
 * too, only when his provider vouches that it is them and the thread is the one the mails themselves say.
 */
function hadBefore(store: UserStore, seen: ReadStore, e: Kept, box: ReplyBox, who: string): Kept[] {
  const thread = text(e.entity.values.f_hilo);
  if (!thread || !joined(e) || !authenticatedMail(e, who, box.trustedAuthserv)) return [];
  const ids = store
    .findByValue("f_hilo", thread)
    .filter((x) => x.type === box.type && x.id !== e.entity.id)
    .map((x) => x.id);
  const theirs = (x: Kept) =>
    senderOf(x) === who
      ? authenticatedMail(x, who, box.trustedAuthserv)
      : // Only the addresses it went to: the name beside one says whatever its sender wrote.
        text(x.entity.values.f_destinatarios).split(" ").includes(who);
  const shown = (l: Record<string, Label>) => Object.values(l).every(modelMaySee);
  return seen
    .getMany(ids)
    .filter(
      (x): x is Kept =>
        !!x &&
        joined(x) &&
        [...WORDS, ...PLACE].every((f) => came(x, f)) &&
        theirs(x) &&
        shown(x.labels) &&
        when(x) <= when(e),
    )
    .sort((a, b) => when(a) - when(b))
    .slice(-REPLY_LIMITS.before);
}

const triedOf = (store: UserStore): Record<string, Tried> => {
  try {
    const kept: unknown = JSON.parse(store.setting(TRIED) ?? "{}");
    return kept && typeof kept === "object" && !Array.isArray(kept)
      ? (kept as Record<string, Tried>)
      : {};
  } catch {
    return {};
  }
};
/** How many cards are remembered with their text, and how many in all by the drafts that may be there. */
const TEXTS = 50;
const CARDS = 1000;
/**
 * Writes what an answer's card has been through, or takes it out. One he discarded stays: it comes back with «Deshacer», or
 * later from the Registro, and what may be in his drafts is still there.
 */
function setTried(store: UserStore, id: string, next: Tried | null): void {
  const all = Object.entries(triedOf(store)).filter(([k]) => k !== id);
  if (next) all.push([id, next]);
  const old = all
    .slice(0, -TEXTS)
    .filter(([, x]) => x.ids.length)
    .map(([k, { text: _, ...x }]) => [k, x]);
  store.setSetting(
    TRIED,
    JSON.stringify(Object.fromEntries([...old.slice(-CARDS), ...all.slice(-TEXTS)])),
  );
}

/** The answers being left right now: their cards are there still, for no other device to take them for decided. */
export const leavingNow = (store: UserStore): ProposalRow[] =>
  Object.keys(triedOf(store)).flatMap((id) => {
    const p = store.journal.proposal(id);
    return p?.status === "accepted" ? [p] : [];
  });

/**
 * A server that stopped while it left an answer: its card waits again, with the text he said yes to, and says that it may
 * be in the drafts only when it had begun to go out. Once, when the account's store is opened.
 */
export function reopenCutReplies(store: UserStore): void {
  for (const id of Object.keys(triedOf(store)))
    if (store.journal.proposal(id)?.status === "accepted") store.journal.reopenProposal(id);
}

/** The answers of an account that has a mailbox (reply.ts of @boni/agent). */
export function repliesOf(d: ReplyDeps): Replies {
  const { store, box } = d;
  const spent = (what: string) => store.journal.spent(dayOf(d.now(), d.zone), what);
  const spend = (what: string) => store.journal.spend(dayOf(d.now(), d.zone), what, 1);
  return {
    of(seen, id) {
      const whole = mailIn(store, box.type, id);
      if (!whole) throw new ToolError("reply-not-a-mail");
      const e = seen.get(id) as Kept | null;
      if (!e) throw new ToolError("reply-closed");
      const to = addressed(whole, box);
      const before = hadBefore(store, seen, whole, box, to.to.address);
      const mail = given(e, REPLY_LIMITS.mail);
      return {
        ...to,
        from: [id, ...before.map((x) => x.entity.id)],
        read: rec(
          {
            mail,
            ...(before.length
              ? {
                  before: list(
                    before.map((x) => given(x, REPLY_LIMITS.beforeText)),
                    mail.label,
                  ),
                }
              : {}),
          },
          mail.label,
        ),
      };
    },
    left: () => Math.max(0, REPLY_LIMITS.writtenPerDay - spent(WRITTEN)),
    wrote: () => spend(WRITTEN),
    preparedLeft: () => Math.max(0, REPLY_LIMITS.preparedPerDay - spent(PREPARED)),
    prepared: () => spend(PREPARED),
    began: (proposal, said) =>
      setTried(store, proposal, {
        ids: [],
        ...triedOf(store)[proposal],
        text: said,
      }),
    async leave({ proposal, mail, text: said, shown }) {
      const before = triedOf(store)[proposal];
      const had: Tried = {
        text: said,
        ids: before?.ids ?? [],
        ...(before?.unsure ? { unsure: true } : {}),
      };
      const keep = (next: Tried | null) => setTried(store, proposal, next);
      // Whatever stops it from here on, the card waits again with this text and with what was known of it.
      keep(had);
      if (shown.box !== boxOf(box)) throw new ToolError("reply-other-box");
      const e = mailIn(store, box.type, mail);
      if (!e) throw new ToolError("reply-gone");
      const now = addressed(e, box);
      // What the card said is what he said yes to: a mail corrected since says another thing.
      if (now.to.address !== shown.to.address || now.subject !== shown.subject)
        throw new ToolError("reply-changed");
      if (spent(LEFT) >= REPLY_LIMITS.leftPerDay) throw new ToolError("reply-left-day");
      const own = plainAddress(box.user) ? box.user : null;
      // Its own identifier, by its card and its words: pressing again finds the one that is there.
      const mark = createHash("sha256").update(`${proposal}\n${said}`).digest("hex").slice(0, 40);
      const messageId = `boni-${mark}@${own ? own.slice(own.lastIndexOf("@") + 1).toLowerCase() : "boni.invalid"}`;
      const answers = idOf(e.entity.values.f_id_mensaje) || null;
      const raw = replyMail({
        from: own,
        to: shown.to,
        subject: shown.subject,
        text: said,
        messageId,
        inReplyTo: answers,
        references: [
          ...(joined(e) ? [idOf(e.entity.values.f_hilo)] : []),
          idOf(e.entity.values.f_en_respuesta_a),
        ],
        date: new Date(d.now()),
      });
      const gone: Tried = { text: said, ids: [...new Set([...had.ids, messageId])].slice(-20) };
      let sending = false;
      let into: ImapDrafts | null = null;
      try {
        into = await ImapDrafts.open({
          host: box.host,
          port: box.port,
          user: box.user,
          password: box.password,
          timeoutMs: 15_000,
          ...(d.connect ? { connect: d.connect } : {}),
        });
        const there = await into.leave(messageId, raw, {
          tried: had.ids,
          sending: () => {
            sending = true;
            keep({ ...gone, unsure: true });
          },
        });
        // One he said yes to before, with other words: a second one beside it is not what he wants.
        if (there && there !== messageId) {
          keep({ ...had, unsure: true });
          throw new ToolError("reply-other-text");
        }
        keep(null);
        spend(LEFT);
      } catch (err) {
        if (err instanceof ToolError) throw err;
        const code = err instanceof ImapError ? err.code : "network";
        if (code === "unsure") {
          keep({ ...gone, unsure: true });
          throw new ToolError("reply-unsure");
        }
        // The mailbox did not take this one; of those tried before, what was known: it may be slow to show them.
        if (sending) keep(had);
        throw new ToolError(
          code === "auth"
            ? "reply-auth"
            : code === "no-drafts"
              ? "reply-no-drafts"
              : code === "protocol" && sending
                ? "reply-refused"
                : "reply-mailbox",
        );
      } finally {
        into?.close();
      }
    },
  };
}

/**
 * What the card of an answer that waits says besides what it was made with: a later mail of its thread came, it may be in
 * the drafts already, and the text he said yes to when it could not be left, if it was another.
 */
export function replyNow(
  store: UserStore,
  p: Pick<ProposalRow, "id" | "created" | "view" | "status">,
): { later?: true; unsure?: true; text?: string; leaving?: true } {
  const card = (p.view as ConfirmView | null)?.reply;
  const e = card ? store.get(card.mail) : null;
  const thread = text(e?.entity.values.f_hilo);
  // By what the mails say themselves: one joined by its subject, or an old one read late, is no news.
  const later =
    !!e &&
    !!thread &&
    joined(e) &&
    store.findByValue("f_hilo", thread).some((found) => {
      const x = found.id === e.entity.id ? null : store.get(found.id);
      return !!x && x.entity.created > p.created && joined(x) && when(x) > when(e);
    });
  const tried = triedOf(store)[p.id];
  return {
    ...(later ? { later: true as const } : {}),
    ...(tried?.unsure ? { unsure: true as const } : {}),
    ...(tried?.text !== undefined && tried.text !== card?.text ? { text: tried.text } : {}),
    ...(p.status === "accepted" ? { leaving: true as const } : {}),
  };
}
