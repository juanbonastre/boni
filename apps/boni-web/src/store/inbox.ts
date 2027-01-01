/**
 * The Bandeja, and each conversation as a thing of its own: its name, its pin, its model and its state. Also who sees
 * what, what Boni learns, and its extensions.
 */

import type {
  AccessLevel,
  AccessPartEdit,
  AiLevel,
  CellName,
  HabitCard,
  LevelForAll,
  Reached,
  RunDetail,
} from "../core/agent.ts";
import { ApiError } from "../core/api.ts";
import { madeDraft } from "../core/drafts.ts";
import { resultOf } from "../core/talk.ts";
import { phoneLayout } from "../host.ts";
import { agent, away, configured, openSettings, rowsChanged } from "./connection.ts";
import {
  canLeaveChat,
  goneElsewhere,
  leftChat,
  loadConversations,
  openConversation,
  putTurns,
  SHARED_REFUSALS,
  setTalkMoved,
  setTurnsRead,
  talkMoved,
  turnsRead,
  unqueueOf,
} from "./conversations.ts";
import { broughtBack } from "./editing.ts";
import { openStart } from "./pages.ts";
import { showTab } from "./panels.ts";
import { openProposal } from "./proposals.ts";
import { openRow } from "./rows.ts";
import {
  type ChatEntry,
  decisionsRead,
  era,
  errorText,
  get,
  inboxSeen,
  set,
  useStore,
  type View,
} from "./state.ts";
import { agentCall, agentErrorText, sendTurn } from "./talk.ts";
import { loadInbox, loadRuns, toast } from "./toasts.ts";
import { loadDataTypes } from "./views.ts";

/** What a screen come back to by a reload reads for itself; the pages and the tree are read as the window opens. */
export async function readPlace(v: View) {
  if (v.kind === "row" && v.type) await openRow(v.type, v.id);
  else if (v.kind === "proposal") await openProposal(v.id);
  else if (v.kind === "log") await loadRuns();
  else if (v.kind === "collection" && (await loadDataTypes()))
    if (get().view === v && !get().dataTypes?.some((d) => d.id === v.type))
      // Deleted meanwhile: what the window opens on otherwise.
      await openStart(v);
}

// ------------------------------------------------------------ the conversation on several devices (task 324)
/** Every how long the conversation on the screen asks what was said elsewhere. */
const TALK_EVERY_MS = 4000;
/** The store's version the list was read at, and the open conversation's turns. */
let listRead = -1;
export const setListRead = (to: typeof listRead) => {
  listRead = to;
};
/** The server is from before and says no version: asked again only as the window comes to the front. */
let talkUnknown = false;
let talkSeen = 0;
let talkTimer: ReturnType<typeof setInterval> | null = null;
let askingTalk = false;

/**
 * The conversation is on the screen: while it is and the window is seen, what other devices and windows did in it, and
 * in the list, is asked every few seconds, and at once as the window comes back. The answer is how to stop.
 */
export function watchTalk(): () => void {
  if (!talkSeen++) {
    talkTimer = setInterval(() => void askTalk(), TALK_EVERY_MS);
    document.addEventListener("visibilitychange", talkBack);
    window.addEventListener("focus", talkBack);
    void askTalk();
  }
  return () => {
    if (--talkSeen || !talkTimer) return;
    clearInterval(talkTimer);
    talkTimer = null;
    document.removeEventListener("visibilitychange", talkBack);
    window.removeEventListener("focus", talkBack);
  };
}
const talkBack = () => {
  talkUnknown = false;
  void askTalk();
};

export async function askTalk(): Promise<void> {
  if (askingTalk || talkUnknown || away || document.visibilityState === "hidden") return;
  if (!configured(get().settings)) return;
  const [id, who, moved] = [get().conversationId, era, talkMoved];
  askingTalk = true;
  try {
    const n = await agent.talk(listRead, id, turnsRead?.id === id ? turnsRead.at : -1);
    if (who !== era) return;
    if (!n) {
      talkUnknown = true;
      return;
    }
    // Something was done here meanwhile: this answer may be from before it.
    if (moved !== talkMoved) return;
    listRead = n.version;
    if (n.conversations) set({ conversations: n.conversations });
    if (!id || get().conversationId !== id) return;
    if (n.gone) return goneElsewhere(id);
    if (n.turns) putTurns(id, n.turns, n.part);
    setTurnsRead({ id, at: n.version });
  } catch {
    // Without network, or the server busy: the next look says it.
  } finally {
    askingTalk = false;
  }
}
/**
 * The open conversation read again while a turn of it waits for no answer of his (an hour, another automation: AU-112,
 * AU-119, AU-142): what the run says then comes there, as `chat.runWaits` promises. Nothing is asked with none waiting,
 * nor while a turn goes on: the next minute reads it. `over`: a run that ended or stopped again, whose question may still
 * be on a card here though it was answered elsewhere (its card's id starts with the run's). Only the turns that wait
 * change, so what he is writing in another one stays; what fails is not said.
 */
export async function readWaiting(over?: string) {
  if (over) runsOver.add(over);
  const { conversationId: id, chat, chatBusy } = get();
  const stale = ({ result: r }: ChatEntry) =>
    r?.status === "waiting" &&
    (!r.pending || (r.pending.id.includes("/") && runsOver.has(r.pending.id.split("/")[0] ?? "")));
  // A run whose card is not here is nobody's to wait for.
  if (!chatBusy && !chat.some(stale)) runsOver.clear();
  if (!id || chatBusy || !chat.some(stale)) return;
  const read = await agent.conversation(id).catch(() => null);
  if (!read) return;
  const now = new Map(read.turns.map((x) => [x.run, resultOf(x)]));
  set((s) => {
    if (s.conversationId !== id || s.chatBusy) return {};
    const mended = s.chat.map((e) => {
      const result = stale(e) ? now.get(e.result?.run ?? "") : undefined;
      return result ? { ...e, result } : e;
    });
    runsOver.clear();
    return { chat: mended };
  });
}
/** The runs heard to end whose turns are still to be read again. */
const runsOver = new Set<string>();
/** A new conversation: the chat starts empty; the conversation is made with its first message. */
export function newConversation() {
  if (!canLeaveChat()) return;
  set((s) => ({
    ...leftChat(s, null),
    conversationId: null,
    chat: [],
    pointing: false,
    view: { kind: "chat" },
  }));
}
/** Something asked of Boni by a button of another screen, in a conversation of its own, which opens. */
export function askBoni(text: string) {
  openSettings(false);
  if (phoneLayout()) showTab("boni");
  // Kept where he is while a message of the open one is still leaving.
  if (!canLeaveChat()) return;
  newConversation();
  void sendTurn(text);
}
/** False when it could not be saved: what was typed is not in the list. */
export async function renameConversation(id: string, title: string): Promise<boolean> {
  const t = title.trim().slice(0, 120);
  if (!t) return true;
  try {
    const c = await agent.updateConversation(id, { title: t });
    setTalkMoved(talkMoved + 1);
    if (c)
      set((s) => ({ conversations: (s.conversations ?? []).map((x) => (x.id === id ? c : x)) }));
    return true;
  } catch (e) {
    toast(errorText(get().t, e));
    return false;
  }
}
/** Pinned on top of the list, or not: in the server's list, so on every device and after a restart. */
export async function pinConversation(id: string, pinned: boolean) {
  try {
    const c = await agent.updateConversation(id, { pinned });
    setTalkMoved(talkMoved + 1);
    if (c)
      set((s) => ({
        conversations: (s.conversations ?? [])
          .map((x) => (x.id === id ? c : x))
          .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.last - a.last),
      }));
  } catch (e) {
    toast(errorText(get().t, e));
  }
}
/**
 * To the trash, with its turns and Undo in the toast (task 211, problem 15). What was being written to it stays with
 * the device's drafts, and what waited to be sent joins it, so it is there again when the conversation comes back, by the toast or from «Papelera».
 */
export async function removeConversation(id: string) {
  const t = get().t;
  try {
    const asks = await agent.deleteConversation(id);
    setTalkMoved(talkMoved + 1);
    if (asks) void loadInbox();
    set((s) => ({ conversations: (s.conversations ?? []).filter((x) => x.id !== id) }));
    // What waited to be sent to it is not sent to the trash: it is its draft again.
    unqueueOf(id);
    const open = get().conversationId === id;
    if (open) newConversation();
    toast(t(asks ? "chats.deletedAsks" : "chats.deleted"), {
      label: t("toast.undo"),
      run: () =>
        void broughtBack(agent.restoreConversation(id))
          .then(async () => {
            await loadConversations();
            // Open again, if it was and nothing else was opened since.
            const s = get();
            if (open && s.view.kind === "chat" && !s.conversationId && !s.chat.length)
              await openConversation(id);
          })
          .catch((e) => toast(errorText(t, e))),
    });
  } catch (e) {
    toast(errorText(t, e));
  }
}
/** The model the open conversation plans with ("" for the account's); a new one is made to keep it. */
export async function chooseModel(model: string) {
  let id = get().conversationId;
  const mine = era;
  try {
    if (!id) {
      const made = await agent.newConversation();
      if (mine !== era) return;
      id = made.id;
      set((s) => ({
        conversationId: made.id,
        conversations: [made, ...(s.conversations ?? [])],
        chatDrafts: madeDraft(s.chatDrafts, made.id),
      }));
    }
    const c = await agent.updateConversation(id, { model });
    if (mine !== era) return;
    setTalkMoved(talkMoved + 1);
    if (c)
      set((s) => ({ conversations: (s.conversations ?? []).map((x) => (x.id === c.id ? c : x)) }));
  } catch (e) {
    if (mine === era) toast(errorText(get().t, e));
  }
}
export async function declinePending(entryId: string) {
  const e = get().chat.find((x) => x.id === entryId);
  const p = e?.result?.pending;
  if (!e?.result || p?.kind !== "confirm") return;
  const run = e.result.run;
  await agentCall(entryId, () => agent.decline(run, p.id));
}
/** Read once, where nothing has yet (a mail in a window of its own). */
export const firstInbox = () => {
  if (!inboxSeen) void loadInbox();
};
/**
 * «Preparar respuesta» on a mail (D-146): from what he says, a card that waits on the mail and in the Bandeja, which
 * does not come out for it: he has it in front. Why it could not be, in words, or null.
 */
export async function prepareReply(mail: string, say: string): Promise<string | null> {
  const t = get().t;
  try {
    const r = await agent.prepareReply(mail, say);
    if (r.error) return agentErrorText(t, r.error);
    for (const id of r.proposals) inboxSeen?.add(id);
    await loadInbox();
    return get().inbox.some((p) => r.proposals.includes(p.id)) ? null : t("mail.reply.inInbox");
  } catch (e) {
    if (e instanceof ApiError && SHARED_REFUSALS.has(e.code))
      return t("mail.error.personal-device-only");
    return errorText(t, e);
  }
}
/** A pause lifted or a suggestion answered (AU-209, AU-210): its card goes. */
export const dropLearning = (c: { automation: string } & CellName) =>
  set({
    cellNotices: get().cellNotices.filter(
      (x) =>
        !(
          x.automation === c.automation &&
          x.step === c.step &&
          x.collection === c.collection &&
          x.action === c.action
        ),
    ),
  });
/**
 * His answer to what Boni proposes of a situation (D-180): its card goes. Gone already (answered from another device, or
 * changed in Ajustes) it goes too, and that is said.
 */
export async function answerHabit(c: HabitCard, yes: boolean): Promise<boolean> {
  const { t } = get();
  try {
    await agent.answerHabit(c, yes);
  } catch (e) {
    const gone = e instanceof ApiError && e.status === 404;
    if (gone) await loadInbox();
    toast(gone ? t("inbox.habit.gone") : errorText(t, e));
    return false;
  }
  set({
    habitNotices: get().habitNotices.filter(
      (x) => x.situation !== c.situation || x.habit !== c.habit,
    ),
  });
  return true;
}
/** A suggestion of «Revisar instrucciones» taken or turned down (AU-211): its card goes. */
export const dropInstructions = (id: string) =>
  set({ instructionNotices: get().instructionNotices.filter((x) => x.id !== id) });
/** What a run did (its request and steps), for the Registro; null when it cannot be read. */
export async function loadRunDetail(id: string): Promise<RunDetail | null> {
  try {
    return await agent.runDetail(id);
  } catch {
    return null;
  }
}
/** "Undo what this request did": every change of that run, newest first, all or nothing. */
/** A change of his made by hand taken back from «Auditoría»; false when the record changed since (it is said). */
export async function undoHand(seqs: number[]): Promise<boolean> {
  const t = get().t;
  try {
    await agent.undoHand(seqs);
    toast(t("audit.undone"));
    rowsChanged();
    return true;
  } catch (e) {
    toast(e instanceof ApiError && e.status === 409 ? t("log.cannotUndo") : errorText(t, e));
    return false;
  }
}

/** The owner activates or rejects a proposed version, or goes back to the one before; false when it did not take. */
export async function decideExtension(
  id: string,
  action: "activate" | "reject" | "revert",
): Promise<boolean> {
  try {
    await agent.decideExtension(id, action);
    return true;
  } catch {
    toast(useStore.getState().t("ext.error"));
    return false;
  }
}

/** The owner turns an extension on or off; false when the server did not take it. */
export async function changeExtension(id: string, enabled: boolean): Promise<boolean> {
  try {
    await agent.setExtension(id, enabled);
    return true;
  } catch {
    toast(useStore.getState().t("ext.error"));
    return false;
  }
}

/** The owner's choice for one collection (a personal device only); true when the server took it. */
export async function changeVisibility(id: string, level: AiLevel | null): Promise<boolean> {
  const t = useStore.getState().t;
  try {
    await agent.setVisibility(id, level);
    // What is open behind says its level too.
    void loadDataTypes();
    return true;
  } catch (e) {
    toast(e instanceof ApiError && e.status === 403 ? t("ai.personal") : t("ai.failed"));
    return false;
  }
}

/**
 * The level of all the collections with none of their own (D-134). `asks`, when it opens some: how many, and the server's
 * word for them, to be sent again once he has read it. Done, its notice takes it back, and says how many that would open
 * if they are not the ones it closed.
 */
export async function changeVisibilityForAll(
  want: LevelForAll,
  asks: (n: number, opens: string) => void,
  done: (level: AiLevel) => void,
  again = false,
): Promise<boolean> {
  const t = useStore.getState().t;
  try {
    const back = await agent.setVisibilityForAll(want.level, want.opens);
    void loadDataTypes();
    done(want.level);
    const said = t("ai.all.changed", { level: t(`ai.level.${want.level}`) });
    if (!back || again) toast(said);
    else {
      const undo = (to: LevelForAll) =>
        void changeVisibilityForAll(
          to,
          (n, opens) =>
            toast(t("ai.opens", { n }), {
              label: t("ai.open"),
              run: () => undo({ level: to.level, opens }),
            }),
          done,
          true,
        );
      toast(said, { label: t("toast.undo"), run: () => undo(back) });
    }
    return true;
  } catch (e) {
    const b =
      e instanceof ApiError && e.code === "opens" ? (e.body as Record<string, unknown>) : null;
    if (typeof b?.opens === "number" && typeof b.which === "string") {
      asks(b.opens, b.which);
      return true;
    }
    toast(e instanceof ApiError && e.status === 403 ? t("ai.personal") : t("ai.failed"));
    return false;
  }
}

/** The same for one of those who reach it: null is everything it does by itself. */
export async function changeAccess(
  id: string,
  actor: string,
  level: AccessLevel | null,
): Promise<boolean> {
  const t = useStore.getState().t;
  try {
    await agent.setAccess(id, actor, level);
    return true;
  } catch (e) {
    toast(e instanceof ApiError && e.status === 403 ? t("ai.personal") : t("ai.failed"));
    return false;
  }
}

/** The same in a part of the collection: who reaches it now, or null when it was not saved, which is said. */
export async function changeAccessPart(
  id: string,
  actor: string,
  part: AccessPartEdit,
): Promise<Reached[] | null> {
  const t = useStore.getState().t;
  try {
    return await agent.setAccessPart(id, actor, part);
  } catch (e) {
    toast(e instanceof ApiError && e.status === 403 ? t("ai.personal") : t("ai.failed"));
    return null;
  }
}
/** The areas Boni decides in, for Settings «Decisiones»; what it cannot read, it throws. */
export async function loadDecisions() {
  const d = await agent.decisions();
  set(decisionsRead(d));
}

/** The owner turns «Aprender» (docs/preferencias.md §5): it flips at once and goes back if the server says no. */
export async function setLearning(on: boolean): Promise<boolean> {
  const { t, learning } = useStore.getState();
  set({ learning: on });
  try {
    const d = await agent.setLearning(on);
    set(decisionsRead(d));
    return true;
  } catch (e) {
    set({ learning });
    toast(e instanceof ApiError && e.status === 403 ? t("ai.personal") : t("decisions.failed"));
    return false;
  }
}
