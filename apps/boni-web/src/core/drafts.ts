/**
 * What the owner is writing to a conversation and has not sent (docs/sistema.md §4.7, F9; task 85): its text and what he
 * pointed at for it (`Ctrl+Shift+E`). One draft per conversation, the same on its screen and in Boni's window, kept
 * when either closes. The conversation that is not made yet (it is made with its first message) has one too, which
 * goes with it when it is made.
 */
import { type Pointed, pointKey } from "./pointing.ts";

/**
 * A message that left with no answer, its words in the bar again: the server may have it (task 346). Found there, by
 * the id it was sent with, it leaves the bar; sent again as it is, it goes with the same id, so it is there once.
 */
export interface Unheard {
  sent: string;
  /** Where it was sent; null: to one not made then, or deleted since. */
  conversation: string | null;
  request: string;
  pointed: Pointed[];
}
export interface Draft {
  text: string;
  pointed: Pointed[];
  unheard?: Unheard[];
}
/** The drafts, by conversation id (`NEW_DRAFT` for the one not made yet). */
export type Drafts = Readonly<Record<string, Draft>>;

const NEW_DRAFT = "new";
const NO_DRAFT: Draft = { text: "", pointed: [] };
const keyOf = (conversation: string | null) => conversation ?? NEW_DRAFT;

/** A conversation's draft (null: the one not made yet); the same empty one for every conversation without any. */
export const draftIn = (drafts: Drafts, conversation: string | null): Draft =>
  drafts[keyOf(conversation)] ?? NO_DRAFT;

/** The drafts with a conversation's changed. An empty one is no draft: nothing is kept of it. */
export function withDraft(
  drafts: Drafts,
  conversation: string | null,
  change: (d: Draft) => Draft,
): Drafts {
  const k = keyOf(conversation);
  const next = change(drafts[k] ?? NO_DRAFT);
  const { [k]: _was, ...rest } = drafts;
  return next.text || next.pointed.length ? { ...rest, [k]: next } : rest;
}

/**
 * The conversation not made yet is `made` now: what is being written to it (typed or pointed at while the server
 * made it) is that conversation's draft, never left for the next new one.
 */
export function madeDraft(drafts: Drafts, made: string): Drafts {
  const { [NEW_DRAFT]: draft, ...rest } = drafts;
  return draft ? { ...rest, [made]: draft } : rest;
}

/**
 * A conversation kept on the device that could not be read back (gone, or the server out of reach): what was being
 * written to it becomes the new conversation's draft, unless that one already has its own (I-35). `gone`: deleted.
 */
export function draftToNew(drafts: Drafts, conversation: string, gone: boolean): Drafts {
  const { [conversation]: draft, ...rest } = drafts;
  if (!draft || rest[NEW_DRAFT]) return rest;
  const { unheard } = draft;
  // Deleted, what had left for it is not sent there again.
  const moved =
    gone && unheard
      ? { ...draft, unheard: unheard.map((u) => ({ ...u, conversation: null })) }
      : draft;
  return { ...rest, [NEW_DRAFT]: moved };
}

/** Words back in their conversation's bar; `sent`: the id they left with, when the server may have them. */
export interface Back {
  conversation: string | null;
  request: string;
  pointed: Pointed[];
  sent?: string;
  /** Those that are in `request`, when it is a whole draft. */
  unheard?: Unheard[] | undefined;
}
/** Messages that waited for the turn going on, back in their conversations' bars, before what is written there now. */
export function withQueued(drafts: Drafts, queue: readonly Back[]): Drafts {
  return [...queue].reverse().reduce(
    (all, q) =>
      withDraft(all, q.conversation, (d) => ({
        text: [q.request, d.text].filter(Boolean).join("\n"),
        pointed: [...q.pointed, ...d.pointed],
        ...both(q.unheard ?? (q.sent ? [unheardOf(q, q.sent)] : []), d.unheard),
      })),
    drafts,
  );
}
const unheardOf = ({ conversation, request, pointed }: Back, sent: string): Unheard => ({
  sent,
  conversation,
  request,
  pointed,
});
/** What was not heard of in two drafts that become one: each once. */
export function both(
  a: readonly Unheard[] = [],
  b: readonly Unheard[] = [],
): Pick<Draft, "unheard"> {
  const unheard = [...a, ...b.filter((u) => !a.some((x) => x.sent === u.sent))];
  return unheard.length ? { unheard } : {};
}

/** `text` without the lines `words`, whole; null when they are not there as they were sent. */
function withoutLines(text: string, words: string): string | null {
  const at = `\n${text}\n`.indexOf(`\n${words}\n`);
  if (at < 0) return null;
  const [before, after] = [text.slice(0, Math.max(at - 1, 0)), text.slice(at + words.length + 1)];
  return [before, after].filter(Boolean).join("\n");
}
/**
 * The drafts without the messages the server had after all (`has`, by the id each was sent with): they are in their
 * conversation. One he changed since is what he is writing now: it stays. The same drafts when there is none.
 */
export function withoutHeard(drafts: Drafts, has: (sent: string) => boolean): Drafts {
  return Object.entries(drafts).reduce((all, [k, d]) => {
    if (!d.unheard?.some((u) => has(u.sent))) return all;
    const conversation = k === NEW_DRAFT ? null : k;
    return withDraft(all, conversation, ({ unheard = [], ...was }) => {
      let { text, pointed } = was;
      for (const u of unheard) {
        const rest = has(u.sent) ? withoutLines(text, u.request) : null;
        if (rest === null) continue;
        const its = new Set(u.pointed.map((p) => pointKey(p.ref)));
        text = rest;
        pointed = pointed.filter((p) => !its.has(pointKey(p.ref)));
      }
      return { text, pointed, ...both(unheard.filter((u) => !has(u.sent))) };
    });
  }, drafts);
}
