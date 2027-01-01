/**
 * Answering what Boni asks or proposes in the conversation: its buttons, its questions and its «Sí».
 */

import { type AskAnswer, type ConversationSummary, columnHome } from "../core/agent.ts";
import { ApiError } from "../core/api.ts";
import { newId } from "../core/clock.ts";
import { dropped, uploadEnd } from "../core/uploads.ts";
import { phoneLayout } from "../host.ts";
import { pageChanged } from "./catchUp.ts";
import { changeColumn } from "./collections.ts";
import { agent, giveBack, ownWindow } from "./connection.ts";
import { goneCards, openConversation } from "./conversations.ts";
import { putDraft } from "./drafts.ts";
import { pageSaved, pageStored, undoRun } from "./pages.ts";
import { openBoniWindow } from "./screen.ts";
import {
  account,
  type ChatEntry,
  era,
  errorText,
  get,
  hostRef,
  type Outgoing,
  type Said,
  type State,
  set,
} from "./state.ts";
import { agentCall, answeredHere, entryOf, turnOf } from "./talk.ts";
import { toast } from "./toasts.ts";
import { nextUploadKey, sendUp } from "./uploads.ts";
import { loadDataTypes } from "./views.ts";

/**
 * A page's button that runs an action (docs/sistema.md §4.6, D-60): the page is saved first (the server reads the
 * button and what it passes from the saved page), then its turn runs in a new conversation. An action done at once says so where the owner is, with «Deshacer»; a turn that waits on him (a
 * confirmation, a question), answers or fails opens Boni's window on it.
 */
/** `as`: the button and the controls he pressed it with (`pressedAs`): the server runs it with no others. */
export async function pressButton(page: string, block: string, name: string, as?: string) {
  if (get().chatBusy || get().pressing) return;
  set({ pressing: `${page}:${block}` });
  try {
    await pressed(page, block, name, as);
  } finally {
    set({ pressing: null });
  }
}
async function pressed(page: string, block: string, name: string, as?: string) {
  const t = get().t;
  const from = whereNow();
  const mine = era;
  await pageSaved(page);
  if (mine !== era) return;
  const request = `«${name}»`;
  const entry = newId();
  let conversation: string | undefined;
  try {
    const made = await agent.newConversation();
    conversation = made.id;
    // His account left meanwhile: nothing of it goes to the next one's window, nor runs as the next one's.
    if (mine !== era) return;
    set((s) => ({ conversations: [{ ...made, title: request }, ...(s.conversations ?? [])] }));
  } catch {
    if (mine !== era) return;
    conversation = undefined;
  }
  set({
    conversationId: conversation ?? null,
    chat: [{ id: entry, request, result: null, error: null }],
  });
  let changed = false;
  await agentCall(entry, (live) =>
    agent.press(page, block, as, conversation, live).catch((e) => {
      changed = e instanceof ApiError && e.code === "page-changed";
      throw e;
    }),
  );
  if (mine !== era) return;
  if (changed) return pressedOther(page);
  const done = entryOf(entry);
  const r = done?.result;
  if (r && !done?.error && r.status === "done" && !r.pending && !r.replies.length) {
    if (r.changed)
      toast(t("button.done", { label: name }), {
        label: t("toast.undo"),
        run: () => void undoRun(r.run),
      });
    return;
  }
  // Another conversation opened meanwhile: the answer was said there (`sayAnswered`), and that one stays.
  if (conversation && get().conversationId !== conversation) return;
  if (phoneLayout()) answeredOnPhone(from, name);
  else showAnswered();
}
/**
 * The open conversation's answer, in Boni's window. From a window of its own (task 170) the main one opens it; one that
 * failed is nowhere but here, and here it stays, with its «Reintentar».
 */
function showAnswered() {
  if (ownWindow && get().chat.at(-1)?.error) set({ view: { kind: "chat" } });
  else openBoniWindow("float");
}
/** The open conversation on the phone, which has no window: in «Boni», and Back returns to where he was (task 297). */
const inBoni = () => set({ tab: "boni", view: { kind: "chat" } });
/**
 * The same for a turn that took its time (task 301): in front of him if he is still where he pressed (`from`) and is not
 * writing; anywhere else, said, with the way to it. Nothing when he has it in front already.
 */
function answeredOnPhone(from: string, name: string) {
  const { tab, view, chat, conversationId, t } = get();
  if (tab === "boni" && (view.kind === "chat" || view.kind === "home")) return;
  if (whereNow() === from && !isWriting()) return inBoni();
  toast(t(chat.at(-1)?.error ? "chats.notAnswered" : "chats.answered", { name }), {
    label: t("chats.openIt"),
    run: () =>
      conversationId && conversationId !== get().conversationId
        ? void openConversation(conversationId)
        : inBoni(),
  });
}
/** Where he is, to know whether he is still there when something he started ends. */
export const whereNow = (): string => JSON.stringify([get().tab, get().view, get().panel]);
export const isWriting = () =>
  document.activeElement?.matches(
    "textarea, [contenteditable='true'], input:not([type='checkbox'], [type='radio'])",
  ) === true;
/**
 * The server's page is not what he was looking at as he pressed: nothing ran. Said why, and the page read again: a change
 * of his that is not saved, or one made elsewhere (another device, an automation).
 */
export async function pressedOther(page: string) {
  const stored = await pageStored(page);
  toast(get().t(stored ? "button.start.page-changed" : "button.start.not-saved"));
  await pageChanged(page);
}
/** «Parar» (docs/conversacion.md 3.5): the turn stops before its next step, or where it waits. */
export function stopTurn() {
  const l = get().live;
  if (l) void agent.stop(l.id).catch(() => undefined);
}
/**
 * An answer to Boni's question (docs/conversacion.md §3.4), with what the card showed (rule 3a): the server checks
 * the question again first, and a question that changed comes back as it is now («Modificada»), nothing answered.
 */
export async function answerAsk(entryId: string, a: AskAnswer) {
  const e = get().chat.find((x) => x.id === entryId);
  const p = e?.result?.pending;
  if (!e?.result || p?.kind !== "ask") return null;
  const run = e.result.run;
  return agentCall(
    entryId,
    (live) => agent.answer(run, p.id, a, live, p.seen),
    undefined,
    "text" in a ? { request: a.text, pointed: [] } : undefined,
  );
}
/**
 * «Nueva…» among a property's options (§3.4, rule 2): the option added to the property by the owner (his change of the
 * collection, as its column's menu makes one), then it is his answer; the server checks it is one of them now.
 */
export async function answerWithNewOption(entryId: string, title: string) {
  const e = get().chat.find((x) => x.id === entryId);
  const p = e?.result?.pending;
  if (get().chatBusy || p?.kind !== "ask" || !p.field) return;
  const name = await addFieldOption(p.field.type, p.field.field, title);
  return name ? answerAsk(entryId, { option: name }) : null;
}
/**
 * An option added to a property from a question (§3.4, «Nueva…»), as its column's menu adds one: the one of that
 * name when it has it already (whatever its case). Its name, or null when it could not be added.
 */
export async function addFieldOption(
  type: string,
  field: string,
  title: string,
): Promise<string | null> {
  const name = title.replace(/\s+/g, " ").trim().slice(0, 200);
  // A mother's column is changed at the mother.
  const home = columnHome(get().dataTypes ?? [], type, field);
  const def = home?.fields.find((f) => f.id === field);
  if (!name || !home || !def) return null;
  const options = def.options ?? [];
  const had = options.find((o) => o.name.toLocaleLowerCase() === name.toLocaleLowerCase());
  if (had) return had.name;
  return (await changeColumn(home.id, field, { options: [...options, { name }], was: options }))
    ? name
    : null;
}
/**
 * A value typed in a list's cell that the list does not have: added to it, and its id to put in the cell; null when
 * it could not be (said in a toast). The list is read first: another tab may have given it values this one lacks.
 */
export async function addFieldValue(
  type: string,
  field: string,
  title: string,
): Promise<string | null> {
  await loadDataTypes();
  const name = await addFieldOption(type, field, title);
  if (!name) return null;
  const def = get()
    .dataTypes?.find((x) => x.id === type)
    ?.fields.find((f) => f.id === field);
  // Another window may have added it meanwhile, written another way: that one it is.
  const is = (o: { name: string }) => o.name.toLocaleLowerCase() === name.toLocaleLowerCase();
  return (def?.options?.find((o) => o.name === name) ?? def?.options?.find(is))?.id ?? null;
}
/** The phone's own picker for a card's file (task 114's): the first file chosen, or null when none was. */
export async function chooseOne(): Promise<Outgoing | null> {
  const choose = hostRef.chooseFiles;
  return choose ? ((await choose())[0] ?? null) : null;
}
/**
 * A file as the answer (§3.4): it goes up as a file dropped on the conversation, or attached on the phone, goes (the
 * same upload), and its row of his files is the answer; or the word of one that could not go up. The same file given
 * again to the same `question` is the same row: it did not arrive, or its answer did not.
 */
export async function uploadToAnswer(
  question: string,
  file: Outgoing,
  progress: (sent: number) => void,
): Promise<{ row: string } | { failed: "too-big" | "failed" }> {
  const first = dropped(`a${nextUploadKey()}`, file);
  if (first.state === "failed" || first.state === "too-big") return { failed: first.state };
  const end = uploadEnd(
    await sendUp(file, progress, "", question).catch(() => ({ error: "offline" as const })),
  );
  if ("state" in end) return { failed: end.state };
  const { ref } = end.chip;
  return ref.kind === "row" ? { row: ref.id } : { failed: "failed" };
}
/**
 * «Otra…» (docs/conversacion.md §3.4, rule 2): the question ends, kept as text, and what the owner wrote is his next
 * turn, where the planner reads it by the question.
 */
export async function answerInWords(entryId: string, words: string) {
  const text = words.trim();
  const e = get().chat.find((x) => x.id === entryId);
  const p = e?.result?.pending;
  if (!text || get().chatBusy || !e?.result || p?.kind !== "ask") return;
  const run = e.result.run;
  const [mine, who, conversation] = [era, account, get().conversationId];
  const said = { request: text, pointed: [] };
  const failed = await agentCall(
    entryId,
    (live) => agent.answer(run, p.id, { words: text }, live, p.seen),
    conversation,
    said,
  );
  // The question ended, and his account left before the words went on their own.
  if (mine !== era) return failed ? undefined : giveBack(who, { conversation, ...said });
  // Answered already, on another device: the words are not sent on their own, they are in the bar for him to say.
  if (get().chat.find((x) => x.id === entryId)?.result?.error === "nothing-pending")
    return putDraft((d) => ({ ...d, text: d.text ? `${d.text}\n${text}` : text }));
  if (failed || get().chat.find((x) => x.id === entryId)?.result?.status === "waiting") return;
  await turnOf(text, []);
}
/**
 * What is half written in a card, or in a message being corrected (by the id of either), with its entry: the parts of
 * the screen that hold it have nowhere to leave it when his account leaves (`leaveAccount`).
 */
const inCards = new Map<string, { entry: string; words: string }>();
export function writingInCard(entry: string, card: string, words: string) {
  if (words.trim()) inCards.set(card, { entry, words: words.trim() });
  else inCards.delete(card);
}
/** Those words, as messages of their conversations; but what is on its way, which its own answer decides (`agentCall`). */
export function wordsInCards(s: State): Said[] {
  const going = entryOf(s.live?.entry ?? "");
  return [...inCards.values()].flatMap(({ entry, words }) => {
    const has = (l: readonly ChatEntry[]) => l.find((e) => e.id === entry);
    const away = Object.entries(s.chatsAway).find(([, l]) => has(l));
    const e = has(s.chat) ?? (away && has(away[1]));
    if (!e || e === going || (!!going?.corrects && going.corrects === e.result?.run)) return [];
    return [{ conversation: away ? away[0] : s.conversationId, request: words, pointed: [] }];
  });
}
/**
 * A question's card is gone with words he had half written in it: when it was answered on another device, they go to the
 * bar (task 324). Answered here with something else, he left them.
 */
export function leftInCard(entryId: string, card: string, words: string) {
  const text = words.trim();
  const e = get().chat.find((x) => x.id === entryId);
  const gone = goneCards.delete(card);
  if (!text || answeredHere.has(card) || (!gone && (!e || e.result?.pending?.id === card))) return;
  putDraft((d) => ({ ...d, text: d.text ? `${d.text}\n${text}` : text }));
}
export async function confirmPending(entryId: string, query?: string) {
  const e = get().chat.find((x) => x.id === entryId);
  const p = e?.result?.pending;
  if (!e?.result || p?.kind !== "confirm") return;
  const run = e.result.run;
  await agentCall(entryId, (live) => agent.confirm(run, p.id, live, query));
}
/**
 * A message written in a page's chat (D-61): a new conversation in that chat's mode, opened in Boni's window over
 * the page, where it goes on; the page's values and numbers change as its turn changes them. The phone has no window:
 * the conversation opens in «Boni», and Back returns to the page. False when it could not be sent, and nothing opens.
 */
export async function sendInPageChat(flow: string, text: string): Promise<boolean> {
  const request = text.trim();
  if (!request || get().chatBusy) return false;
  let made: ConversationSummary;
  try {
    made = await agent.newConversation({ flow });
  } catch (e) {
    toast(errorText(get().t, e));
    return false;
  }
  const title = request.length <= 60 ? request : `${request.slice(0, 57).trimEnd()}…`;
  set((s) => ({
    conversationId: made.id,
    conversations: [{ ...made, title }, ...(s.conversations ?? [])],
    chat: [],
    pointing: false,
  }));
  // From a window of its own (task 170) the turn runs here, and the main window opens its conversation as it ends.
  if (ownWindow) toast(get().t("window.asked"));
  else if (phoneLayout()) inBoni();
  else if (get().view.kind !== "chat") openBoniWindow();
  await turnOf(request, []);
  if (ownWindow) showAnswered();
  return true;
}
