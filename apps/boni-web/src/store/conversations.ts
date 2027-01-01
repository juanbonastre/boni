/**
 * The conversations: their list, the open one and its turns.
 */

import type { ModelKind, TurnView } from "../core/agent.ts";
import { ApiError } from "../core/api.ts";
import { type Back, draftIn, draftToNew, madeDraft, withQueued } from "../core/drafts.ts";
import { unsent as notHere, talkOf } from "../core/talk.ts";
import { phoneLayout } from "../host.ts";
import { agent, toMain } from "./connection.ts";
import { broughtBack } from "./editing.ts";
import {
  type ChatEntry,
  errorText,
  get,
  hostRef,
  type Queued,
  type Said,
  type State,
  set,
  type TalkPlace,
} from "./state.ts";
import { sayAsked, sayLoaded, toast } from "./toasts.ts";

export const showChat = () => void (toMain("talk") || set({ view: { kind: "chat" } }));
/** The Bandeja over the main area («Ampliar» of its panel, which closes); it loads its proposals when it opens. */
export const showInbox = () =>
  void (toMain("inbox") || set({ view: { kind: "inbox" }, inboxOpen: false }));
/** One that waits as it goes back to the bar: its first message made a conversation, or was to, with its id. */
export const waited = ({ id, conversation, request, pointed, unheard }: Queued): Back => ({
  conversation,
  request,
  pointed,
  ...(unheard ? { unheard } : conversation ? {} : { sent: id }),
});
/** A conversation's messages that wait, back in its bar. */
export const unqueueOf = (conversation: string | null) =>
  set((s) => {
    const back = s.chatQueue.filter((q) => q.conversation === conversation).map(waited);
    return back.length
      ? {
          chatQueue: s.chatQueue.filter((q) => q.conversation !== conversation),
          chatDrafts: withQueued(s.chatDrafts, back),
        }
      : {};
  });
/** Whether files can be dropped here (a host that sends them: the desktop app and a browser). */
export const canDrop = () => !!hostRef.uploadFile;
/** The cards being answered that went with their conversation, deleted on another device: their words follow the rest to the new bar. */
export const goneCards = new Set<string>();

// ------------------------------------------------------------ conversations (docs/conversacion.md 3.1)
export async function loadConversations() {
  try {
    set({ conversations: await agent.conversations() });
    sayLoaded("conversations", null);
  } catch (e) {
    sayAsked("conversations", e);
    if (get().conversations === null) set({ conversations: [] });
  }
}
export async function loadModelChoices(kind: ModelKind) {
  try {
    const c = await agent.modelChoices(kind);
    set({ modelChoices: { ...get().modelChoices, [kind]: c ?? undefined } });
  } catch {
    // An older server, or none: what was there stays; without any, «Modelo» offers «El de la cuenta» alone.
  }
}
/**
 * Reads again the choices of every kind already read (the chat's chip, an open step's «Modelo», a row «De la
 * cuenta»), so a model added, removed or tagged in «Modelos» is offered without remounting what shows them.
 * «Modelos» calls it when its list changes and when it closes; a kind never read stays unread.
 */
export async function reloadModelChoices() {
  await Promise.all(
    (Object.keys(get().modelChoices) as ModelKind[]).map((kind) => loadModelChoices(kind)),
  );
}
/**
 * A conversation of the list, its turns as the server keeps them. `over`: in Boni's window, over what is open. On the
 * phone it is always in «Boni», whichever tab it was opened from.
 */
export async function openConversation(id: string, over = false) {
  if (toMain(`conversation:${id}`) || !canLeaveChat()) return;
  // Left while Boni answered in it: as it goes on, or as it failed; done, the server has it.
  const away = get().chatsAway[id];
  set((s) => ({
    ...leftChat(s, id),
    conversationId: id,
    chat: away ?? (id === s.conversationId && s.chatBusy ? s.chat : []),
    pointing: false,
    ...(phoneLayout() ? { tab: "boni" as const } : {}),
    ...(over && s.view.kind !== "chat" && !phoneLayout()
      ? { boniWindow: s.boniWindow === "right" ? ("right" as const) : ("float" as const) }
      : { view: { kind: "chat" } as const }),
  }));
  const s = get();
  if (s.chatBusy && (s.live?.conversation ?? id) === id) return;
  await loadTurns(id);
}
/** The conversations where `q` was said, with the line of each; null from a server of before. */
export const findTalks = (q: string) => agent.findTalks(q);
/** Whether an entry of the conversation is that place's turn: one sent from here has only its run in common. */
export const isAt = (e: ChatEntry, at: TalkPlace) =>
  e.id === at.turn || (!!at.run && e.result?.run === at.run);
/** The conversation a search found, taken to the message that says it (ChatView moves to `talkAt`). */
export async function openTalkAt(at: TalkPlace, over = false) {
  if (toMain(`conversation:${at.conversation}:${at.turn}:${at.run}`) || !canLeaveChat()) return;
  set({ talkAt: at });
  await openConversation(at.conversation, over);
  // Gone meanwhile, or not read: it is at its end, as any that is opened.
  if (get().talkAt === at && !get().chat.some((e) => isAt(e, at))) set({ talkAt: null });
}
export const talkShown = () => set({ talkAt: null });
/** The first turn of a new conversation has no conversation to come back to until the server makes it (a moment). */
export const canLeaveChat = () => !get().chatBusy || !!get().live?.conversation;
/**
 * The open conversation left for `next`: kept as it is while it has a turn going on, messages waiting or one that did
 * not arrive, which only this device has. Of one never made, what did not arrive goes back to the new one's bar.
 */
export function leftChat(s: State, next: string | null): Pick<State, "chatsAway" | "chatDrafts"> {
  const { [next ?? ""]: _back, ...away } = s.chatsAway;
  const id = s.conversationId;
  const { chatDrafts } = s;
  if (id === null)
    return { chatsAway: away, chatDrafts: withQueued(chatDrafts, notArrived(null, s.chat)) };
  const going =
    id !== next &&
    (s.chat.some(notHere) ||
      (s.chatBusy && s.chat.some((e) => e.id === s.live?.entry || (!e.result && !e.error))) ||
      s.chatQueue.some((q) => q.conversation === id));
  return { chatsAway: going ? { ...away, [id]: s.chat } : away, chatDrafts };
}
/** The messages of a conversation that did not arrive (`which`), as what waits to be sent is kept. */
export const notArrived = (
  conversation: string | null,
  chat: readonly ChatEntry[],
  which: (e: ChatEntry) => boolean = notHere,
): Said[] =>
  chat.filter(which).map(({ request, pointed = [], sent }) => ({
    conversation,
    request,
    pointed,
    ...(sent ? { sent } : {}),
  }));
/**
 * A conversation's turns, as the server keeps them, into the one shown now (core/talk.ts). `quiet`: the one the device
 * remembered (I-35), which may be gone: then a new one starts, with nothing said.
 * What he sent while they were on their way is not among them: it stays, under them (task 222, problem 120).
 */
export async function loadTurns(id: string, quiet = false) {
  const turnsOf = (s: State) => (s.conversationId === id ? s.chat : s.chatsAway[id]);
  const before = new Set(turnsOf(get())?.map((e) => e.id));
  const moved = talkMoved;
  try {
    const r = await agent.conversation(id);
    // A turn of his went or ended meanwhile: this says nothing of it, and the next look reads it whole.
    const old = moved !== talkMoved;
    putTurns(id, r.turns, old);
    if (r.version !== undefined && !old) turnsRead = { id, at: r.version };
  } catch (e) {
    if (!quiet || turnsOf(get())?.some((x) => !before.has(x.id))) {
      if (e instanceof ApiError && e.status === 404) goneElsewhere(id);
      else toast(errorText(get().t, e));
      return;
    }
    // Kept after a restart but not read back (deleted on another device, or the server out of reach): a new
    // conversation, never one whose turns are not shown; what was being written to it goes to the new one.
    const gone = e instanceof ApiError && e.status === 404;
    if (get().conversationId === id)
      set((s) => ({
        conversationId: null,
        chat: [],
        chatDrafts: draftToNew(s.chatDrafts, id, gone),
      }));
  }
}
/** What the server keeps of a conversation, joined with what is shown of it. `part`: not all of it, or not the latest. */
export function putTurns(id: string, turns: readonly TurnView[], part: boolean) {
  set((s) => {
    const open = s.conversationId === id;
    const here = open ? s.chat : s.chatsAway[id];
    // Left meanwhile with nothing going on in it: the server has it all.
    if (!here) return {};
    const chat = talkOf(here, turns, { part, live: s.live?.entry ?? null });
    if (chat === here) return {};
    return open ? { chat } : { chatsAway: { ...s.chatsAway, [id]: chat } };
  });
}
export let turnsRead: { id: string; at: number } | null = null;
export const setTurnsRead = (to: { id: string; at: number } | null) => {
  turnsRead = to;
};
/** Goes up with everything this window does to a conversation: an answer asked for before it is not looked at. */
export let talkMoved = 0;
export const setTalkMoved = (to: typeof talkMoved) => {
  talkMoved = to;
};
export const readTalkWhole = () => {
  turnsRead = null;
};

/**
 * A conversation open here was deleted on another device: a new one is opened, with what he was writing and what did
 * not arrive in its bar, and «Restaurar» brings it back with them. A turn going on here ends first.
 */
export function goneElsewhere(id: string) {
  const s = get();
  if (s.conversationId !== id || (s.chatBusy && (s.live?.conversation ?? id) === id)) return;
  const t = s.t;
  unqueueOf(id);
  readTalkWhole();
  for (const e of s.chat) if (e.result?.pending) goneCards.add(e.result.pending.id);
  set((x) => {
    const chatDrafts = withQueued(x.chatDrafts, notArrived(id, x.chat));
    return {
      conversationId: null,
      chat: [],
      conversations: x.conversations?.filter((c) => c.id !== id) ?? null,
      // A new one already begun keeps its own words: these wait with the conversation.
      chatDrafts: draftIn(chatDrafts, null).text ? chatDrafts : draftToNew(chatDrafts, id, true),
    };
  });
  toast(t("chats.goneElsewhere"), {
    label: t("obs.trash.restore"),
    run: () =>
      void broughtBack(agent.restoreConversation(id))
        .then(async () => {
          talkMoved++;
          await loadConversations();
          const now = get();
          if (now.conversationId || now.chat.length) return;
          if (!draftIn(now.chatDrafts, id).text)
            set((x) => ({ chatDrafts: madeDraft(x.chatDrafts, id) }));
          await openConversation(id);
        })
        .catch((e) => toast(errorText(t, e))),
  });
}
/** A shared device reads the inbox and decides nothing of a run (decision 15): the server's words for it. */
export const SHARED_REFUSALS = new Set(["accept-on-a-personal-device", "personal-device-only"]);
