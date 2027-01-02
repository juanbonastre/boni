/**
 * Talking to Boni: a message sent, its answer as it comes, the ones that wait and trying again.
 */

import { refusalFailure } from "../automations/failure.ts";
import { said } from "../automations/words.ts";
import type { LiveEvent, ScreenRefs, TurnResult, TurnView } from "../core/agent.ts";
import { ApiError } from "../core/api.ts";
import { newId } from "../core/clock.ts";
import {
  both,
  draftIn,
  madeDraft,
  type Unheard,
  withoutHeard,
  withQueued,
} from "../core/drafts.ts";
import { MAX_POINTED, type Pointed } from "../core/pointing.ts";
import { whyText } from "../core/runText.ts";
import type { T } from "../i18n.ts";
import { madeVoice } from "../voice.ts";
import { askAfterTurn } from "./changes.ts";
import { agent, giveBack, rowsChanged } from "./connection.ts";
import {
  goneElsewhere,
  loadConversations,
  loadTurns,
  openConversation,
  putTurns,
  readTalkWhole,
  setTalkMoved,
  talkMoved,
  unqueueOf,
  waited,
} from "./conversations.ts";
import { draftOf, putDraft } from "./drafts.ts";
import { pagesAfterRun } from "./pages.ts";
import { SCREEN_REPLIES, screenActs, screenNow } from "./screen.ts";
import {
  account,
  type ChatEntry,
  CONVERSATION,
  era,
  errorText,
  get,
  type LiveTurn,
  type Queued,
  type Said,
  set,
} from "./state.ts";
import { loadInbox, loadRuns, toast } from "./toasts.ts";
import { uploadsOf } from "./uploads.ts";

// ---------- the agent ----------
/** Whether a turn stopped because the model did not answer, so asking again may work (a key with no credit does not). */
export const modelSilent = (code: string): boolean =>
  code.startsWith("model-") &&
  !/^model-(?:no-credit|spend-limit|too-long|bad-option|no-model|none-left|bad-key|forbidden)$/.test(
    code,
  );

/** Why a run stopped, in words: a fixed code from the server, never its data. */
const REPLY_ERROR =
  /^tool-reply-(not-a-mail|closed|no-sender|no-reply|gone|changed|left-day|other-box|other-text|unsure|auth|no-drafts|refused|mailbox|off|say|turn|day|text|gap)$/;
const PAGE_ERROR =
  /^(?:tool-page-|P35-)(off|turn|day|moved|loop|private|certificate|silent|large|pdf|type|empty|not-his-address|external-page|kept-from-models|page-device)$/;
export function agentErrorText(t: T, code: string): string {
  if (code === "agent-off") return t("agent.error.off");
  if (code === "page-changed") return t("button.start.page-changed");
  if (code === "declined") return t("agent.error.declined");
  if (code === "asked-again") return t("agent.error.askedAgain");
  // A card that waited too long, or that a server started since no longer has: what it asked is asked again.
  if (
    code === "nothing-pending" ||
    code === "run-expired" ||
    code === "confirmation-invalid" ||
    code === "turn-answer-refused"
  )
    return t("agent.error.cardGone");
  // His «Sí» was to rows that changed, went or were closed to the models while the card waited (task 276).
  if (code === "card-stale" || code === "engine-row.changed") return t("agent.error.cardStale");
  // A condition or a sum is worked out in the box, a part of the server of its own, and it does not answer (task 397).
  if (code === "engine-code.unavailable") return t("agent.error.box");
  // The owner's own Claude plan did not answer, and no other model did in its place (D-126): why, as it can be mended.
  // «Reintentar» asks again with the model the conversation has by then.
  if (/^model-plan-[a-z-]{1,24}$/.test(code))
    return t("agent.error.plan", { why: t(`run.why.${code.replace("-", ".")}`) });
  if (code === "plan-invalid") return t("agent.error.planInvalid");
  // A card accepted from the conversation whose state changed since it was seen (task 73).
  if (code === "changed") return t("inbox.changed");
  // A proposal that would end before it starts is not accepted (problem 26).
  if (code === "end-before-start") return t("inbox.endBeforeStart");
  // Its collection has no box to tick any more (task 375).
  if (code === "cannot-mark-done") return t("inbox.noDoneBox");
  // A rehearsal's «Descartar» (§3.4): nothing of it was done.
  if (code === "not-saved") return t("agent.error.notSaved");
  // What it was to change or read went before it got to it (D-163).
  if (code === "tool-not-found") return t("agent.error.notFound");
  // An earlier turn the planner asked to take back (C1) that could not be, as the edited message's say it.
  if (code === "tool-cannot-undo") return t("agent.error.turnCannotUndo");
  if (code === "tool-busy") return t("agent.error.turnBusy");
  if (code === "tool-corrected") return t("agent.error.turnCorrected");
  // A new collection that could not be made (D-128): one is there with that name, or two of its columns share one.
  if (code === "tool-type-exists") return t("agent.error.collectionExists");
  if (code === "tool-column-taken") return t("agent.error.columnTaken");
  // A block of a page that could not be put, changed, moved or taken off (D-170).
  const block = /^tool-(no-such-block|ambiguous-block|no-room|in-use|bad-block)$/.exec(code)?.[1];
  if (block) return t(`agent.error.block.${block}`);
  // A view of his own that could not be drawn (docs/vistas.md).
  const view = /^tool-(no-such-view|ambiguous-view|bad-view)$/.exec(code)?.[1];
  if (view) return t(`agent.error.view.${view}`);
  // A proposal he told Boni to accept or reject that could not be (task 256): why, or how many of several.
  const undecided = /^tool-proposal-(stale|gone|by-hand|changed|failed)$/.exec(code)?.[1];
  if (undecided) return t(`agent.error.proposal.${undecided}`);
  const some = /^tool-proposal-some-(\d+)$/.exec(code)?.[1];
  if (some)
    return t(some === "1" ? "agent.error.proposal.some.one" : "agent.error.proposal.some", {
      n: some,
    });
  // A column's change of kind that would empty values (task 209): how many, as the column's menu says it.
  const empties = /^tool-would-empty-(\d+)$/.exec(code)?.[1];
  if (empties)
    return t(empties === "1" ? "agent.error.wouldEmpty.one" : "agent.error.wouldEmpty", {
      n: empties,
    });
  // A page chat's run that failed (AU-137): its runs, in «Automatizaciones», say why.
  if (code === "run-failed") return t("agent.error.runFailed");
  // One that stopped on a model call its provider refused (task 189): why, and whose key, as «Ejecuciones» says it.
  // Its words carry no number, so the locale does not matter.
  if (code.startsWith("run-failed:"))
    return t("agent.error.runFailedWhy", {
      why: said(t, "failure", refusalFailure(code.slice("run-failed:".length)), "es-ES"),
    });
  // One of his automations he asked Boni to run (AU-142): why it did not start, or did not end well.
  const kept = /^tool-automation-(gone|unpublished|off|closed|running|changed|fields)$/.exec(
    code,
  )?.[1];
  if (kept) return t(`agent.error.automation.${kept}`);
  // A flow of before that is an automation now, asked for by its flow: a server before AU-152, or a turn kept from it.
  if (code === "tool-flow-converted") return t("agent.error.automation.closed");
  // A search on the internet that did not go out, or found no page (D-121).
  const search = /^tool-search-(off|turn|day|nothing|phrase)$/.exec(code)?.[1];
  if (search) return t(`agent.error.search.${search}`);
  const notSearched = /^P33-(external-search|kept-from-models)$/.exec(code)?.[1];
  if (notSearched) return t(`agent.error.search.${notSearched}`);
  // A web page that was not read (D-154): what the site answered, what is wrong with the address, or why Boni does not.
  const page = PAGE_ERROR.exec(code)?.[1];
  if (page) return t(`agent.error.page.${page}`);
  const answered = /^tool-page-status-(\d{3})$/.exec(code)?.[1];
  if (answered) return t("agent.error.page.status", { status: answered });
  const address = /^tool-page-address-(shape|long|scheme|port|user|number|private|key)$/.exec(
    code,
  )?.[1];
  if (address === "shape") return t("agent.error.page.shape");
  if (address)
    return t("agent.error.page.address", { why: t(`auto.problem.web.address.${address}`) });
  // The answer to a mail that could not be prepared or left in his drafts (D-146).
  const reply = REPLY_ERROR.exec(code)?.[1];
  if (reply) return t(`agent.error.reply.${reply}`);
  // A month closed by talking (D-152): what he answered is of something that moved on, or that file is no statement.
  const month =
    /^tool-(money-(?:not-found|settled|bad-answer|changed|foreign)|not-a-statement|bad-month)$/.exec(
      code,
    )?.[1];
  if (month) return t(`agent.error.month.${month.replace("money-", "")}`);
  // The mail's collections or guide asked for in the chat, once «Leer correo» holds them in its panels (task 287).
  if (code === "tool-mail-automation") return t("agent.error.mailAutomation");
  if (code === "automation-failed") return t("agent.error.automation.failed");
  if (code.startsWith("automation-failed:"))
    return t("agent.error.automation.failedWhy", {
      why: said(t, "failure", refusalFailure(code.slice("automation-failed:".length)), "es-ES"),
    });
  if (code === "automation-cancelled") return t("agent.error.automation.cancelled");
  // A question of a page's chat answered once it had been switched off or taken off its page (task 276).
  if (code === "no-chat" || code === "chat-off") return t("agent.error.chatOff");
  if (code === "chat-is-automation") return t("agent.error.chatIsAutomation");
  if (
    code === "undo-after-writes" ||
    code === "tool-turn-not-from-history" ||
    code === "tool-not-found"
  )
    return t("agent.error.undoTurn");
  // A known reason the provider gave (task 124) is said; the rest is the generic «didn't answer, try again».
  if (code.startsWith("model-"))
    return modelSilent(code)
      ? t("agent.error.model")
      : t("agent.error.reader", { why: whyText(t, code) });
  // A reader refused twice (AU-59): which one and why, as the Registro says it.
  if (code.startsWith("reader-failed:")) return t("agent.error.reader", { why: whyText(t, code) });
  // The limits of one request (P12) are not a security rule: say which one was hit.
  if (code.startsWith("P12-")) return t(`agent.error.limit.${code.slice(4)}`);
  const rule = /^(P\d{1,2}|R\d)/.exec(code)?.[1];
  if (rule) return t("agent.error.rule", { rule });
  // The server stopped while it did it (task 324).
  if (code === "cut-short") return t("agent.error.cutShort");
  return t("agent.error.generic", { code });
}

function patchEntry(id: string, patch: Partial<ChatEntry>) {
  const patched = (l: ChatEntry[]) => l.map((e) => (e.id === id ? { ...e, ...patch } : e));
  set((s) => ({
    chat: patched(s.chat),
    chatsAway: Object.fromEntries(Object.entries(s.chatsAway).map(([c, l]) => [c, patched(l)])),
  }));
}
/** A turn by its id, in the open conversation or in one left while Boni answers in it. */
export const entryOf = (id: string) =>
  [get().chat, ...Object.values(get().chatsAway)].flat().find((e) => e.id === id);
/** A later answer of the same run: its replies follow the earlier ones; its question or confirmation replaces the last. */
/**
 * A run reports everything it has made so far each time it answers (after a question, a confirmation): the later
 * report replaces the earlier one, and one that brings nothing (a refusal) keeps what was shown (decided 2026-11-02:
 * «No, gracias» showed the whole answer again).
 */
function mergeResult(prev: TurnResult | null, next: TurnResult): TurnResult {
  if (!prev) return next;
  return {
    ...next,
    replies: next.replies.length ? next.replies : prev.replies,
    proposals: next.proposals.length ? next.proposals : prev.proposals,
    notices: next.notices.length ? next.notices : prev.notices,
    ...(next.instead || prev.instead ? { instead: next.instead ?? prev.instead } : {}),
  };
}
/** What a live event changes in the turn as it runs. */
function applyLive(l: LiveTurn, e: LiveEvent): LiveTurn {
  switch (e.type) {
    case "planning":
      return { ...l, thinking: true };
    case "planned":
      return { ...l, thinking: false };
    case "step":
      return e.state === "start"
        ? {
            ...l,
            thinking: false,
            steps: [
              ...l.steps,
              {
                id: e.id,
                op: e.op,
                what: e.what,
                done: false,
                ...(e.words ? { words: e.words } : {}),
              },
            ],
          }
        : {
            ...l,
            steps: l.steps.map((x) =>
              x.id === e.id
                ? {
                    ...x,
                    done: true,
                    ...(e.n !== undefined ? { n: e.n } : {}),
                    ...(e.value !== undefined ? { value: e.value } : {}),
                  }
                : x,
            ),
          };
    case "reply":
      return { ...l, replies: [...l.replies, e.reply] };
    default:
      return l;
  }
}

/**
 * A call that runs a turn (or goes on with one), watched live while the request waits (docs/conversacion.md 3.5):
 * the device makes an id for it, and asks the server what it did every moment until it answers. Any device can,
 * the phone and the desktop app too, since it is only requests.
 */
export async function agentCall(
  id: string,
  call: (live: string) => Promise<TurnResult>,
  conversation = get().conversationId,
  /** What he wrote that goes with it: back to him when it did not arrive and his session ended meanwhile. */
  words?: Omit<Said, "conversation">,
): Promise<string | null> {
  let failed: string | null = null;
  const [mine, who] = [era, account];
  const liveId = newId();
  // What was asked of the conversation before this says nothing of it.
  setTalkMoved(talkMoved + 1);
  const card = entryOf(id)?.result?.pending?.id;
  if (card) answeredHere.add(card);
  set({
    chatBusy: true,
    live: { entry: id, id: liveId, conversation, thinking: true, steps: [], replies: [], text: "" },
  });
  let after = 0;
  /** What the turn did since the last look; true once it ended or waits on the owner. */
  const look = async () => {
    const r = await agent.live(liveId, after).catch(() => null);
    if (!r) return false;
    after += r.events.length;
    const l = get().live;
    if (l?.id === liveId && (r.events.length || r.text !== l.text)) {
      const now = r.events.reduce(applyLive, l);
      set({ live: { ...now, text: r.text, ...(r.text ? { thinking: false } : {}) } });
    }
    return r.done;
  };
  // One look at a time, each from where the last ended: the last look, made once it answers, could otherwise ask
  // from the same place as the one still on its way, and every step would show twice (seen on a phone).
  let looking: Promise<unknown> = Promise.resolve();
  const pull = () => {
    const next = looking.then(look);
    looking = next.catch(() => undefined);
    return next;
  };
  let running = true;
  void (async () => {
    while (running) {
      await new Promise((r) => setTimeout(r, LIVE_POLL_MS));
      if (!running || (await pull())) break;
    }
  })();
  /** A card waits on his yes to accept or reject proposals: this call may be his answer, by its buttons or in words. */
  const onInbox = get().chat.some(
    ({ result }) =>
      result?.pending?.kind === "confirm" && result.pending.view.tool.startsWith("inbox."),
  );
  try {
    const r = await call(liveId);
    running = false;
    // His account left while Boni answered: it is in the server, for when it is back.
    if (mine !== era) return null;
    // What it did after the last look (a quick turn answers between two); the watch ends on its next tick,
    // never waited on (a page whose clock is stopped would wait forever).
    await pull();
    const entry = entryOf(id);
    const steps = get().live?.id === liveId ? (get().live?.steps ?? []) : [];
    patchEntry(id, {
      result: mergeResult(entry?.result ?? null, r),
      error: null,
      ...(steps.length
        ? { steps: [...(entry?.steps ?? []), ...steps.map((x) => ({ ...x, done: true }))] }
        : {}),
    });
    if (r.pending?.kind === "confirm") set((s) => ({ confirmFlip: !s.confirmFlip }));
    // Answered on another device: what came of it is there (task 324).
    if (r.error === "nothing-pending") readTalkWhole();
    // The planner took an earlier turn back (C1, «antes te he dicho X, pero es Y»): it shows «Corregido», as an
    // edited message's does, and what its Undo took back leaves the pages, the log and the Bandeja.
    if (r.corrects && r.corrects !== entry?.result?.corrects) correctedRun(r.corrects);
    if (r.asksAgain) askedAgain(r.asksAgain);
    // A turn that changed something may have made or changed a page, or decided cards of the Bandeja (F10).
    // Accepting is a run of its own, not a change of this turn: also when a card about the Bandeja was answered.
    if (r.proposals.length || r.changed || onInbox) void loadInbox();
    if (r.changed || onInbox) {
      void pagesAfterRun();
      rowsChanged();
      // The open tables too, without waiting for their next look: what it wrote is there to be lit (task 104).
      askAfterTurn();
    }
    // Once per turn: an answer or a confirmation repeats the run's replies, what they did on the screen already done.
    const acted = entry?.result?.replies.some((x) => SCREEN_REPLIES.has(x.component));
    // What this answer wrote lights by itself, the plan asking or not (task 104).
    screenActs(acted ? [] : r.replies, r.touched);
  } catch (e) {
    const code = e instanceof ApiError ? e.code : null;
    failed = code ?? "error";
    if (mine !== era) {
      if (words) giveBack(who, { conversation, ...words });
      return failed;
    }
    // It may have arrived, its answer alone lost: read whole at the next look.
    readTalkWhole();
    if (card) answeredHere.delete(card);
    patchEntry(id, {
      error:
        code === "agent-off" || code === "chat-is-automation"
          ? agentErrorText(get().t, code)
          : // A fault of the server's, whose code says nothing to him (I-08).
            code === "internal" || code?.startsWith("http_5")
            ? get().t("error.generic")
            : errorText(get().t, e),
    });
  } finally {
    running = false;
    // The next account's conversation, or nobody's, is not touched.
    if (mine === era) {
      setTalkMoved(talkMoved + 1);
      if (get().live?.id === liveId) set({ live: null });
      set({ chatBusy: false });
      void loadConversations();
      sayAnswered(conversation, !!entryOf(id)?.error);
      goOnWithQueue(id, conversation);
      if (failed === "conversation-gone" && conversation) goneElsewhere(conversation);
    }
  }
  return failed;
}
/** An answer that came where the owner is not looking: said, with the way to it. */
function sayAnswered(conversation: string | null, failed: boolean) {
  const s = get();
  if (!conversation || conversation === s.conversationId || !s.chatsAway[conversation]) return;
  const name = s.conversations?.find((c) => c.id === conversation)?.title;
  const words = failed ? "chats.notAnswered" : "chats.answered";
  toast(s.t(words, { name: name || s.t("chats.untitled") }), {
    label: s.t("chats.openIt"),
    run: () => void openConversation(conversation),
  });
}
/**
 * Turn `last` of a conversation ended: the next message that waited goes. When it failed, was stopped or waits on the
 * owner, that conversation's go back to its bar instead, each on its own line, since they were written without knowing
 * it; those of other conversations go on.
 */
function goOnWithQueue(last: string, conversation: string | null) {
  const e = entryOf(last);
  if (!e || e.error || (e.result && (e.result.status !== "done" || e.result.pending)))
    unqueueOf(conversation);
  runNext();
}
/** The first message that waits, sent, unless Boni answers or its conversation is still being made. */
function runNext() {
  const { chatBusy, chatQueue } = get();
  const next = chatQueue.find((q) => q.conversation !== null || !makingChat);
  if (chatBusy || !next) return;
  const from = next.unheard?.find((u) => u.conversation)?.conversation;
  if (from) return void sendUnheard(next, from);
  set({ chatQueue: chatQueue.filter((q) => q !== next) });
  void turnOf(next.request, next.pointed, undefined, next.conversation, next.screen, next.id);
}
/** A message that waits, taken back to the bar before its turn comes. */
export function unqueue(id: string) {
  set((s) => {
    const q = s.chatQueue.find((x) => x.id === id);
    return q
      ? {
          chatQueue: s.chatQueue.filter((x) => x !== q),
          chatDrafts: withQueued(s.chatDrafts, [waited(q)]),
        }
      : {};
  });
}
const LIVE_POLL_MS = 350;

export async function sendTurn(text: string) {
  const request = text.trim();
  if (!request) return;
  // A file still going up is not on the bar yet: the message waits for it (the send button says so).
  if (uploadsOf(get()).some((u) => u.state === "uploading")) return;
  const bar = draftOf(get());
  // What the bar has that left before and was not heard of; an example touched is no part of it.
  const unheard = bar.text.trim() === request ? bar.unheard : undefined;
  const { conversationId: open, chat, chatBusy } = get();
  const left = unheard?.find((u) => u.conversation)?.conversation;
  // Moved to the new one's bar as Boni opened with no network: it goes where it was written (task 346).
  const back = !open && !chat.length && !!left;
  // The conversation asked for the message that was here, if the server made it: never left empty.
  if (!open && !back) madeWith ??= unheard?.find((u) => !u.conversation)?.sent ?? null;
  // What was pointed at goes with this message, once, and stays shown with it.
  const chips = bar.pointed.slice(-MAX_POINTED);
  const sent = sentAs(request, unheard);
  if (chips.length) putDraft((d) => ({ ...d, pointed: [] }));
  set({ pointing: false });
  if (back) {
    putDraft(() => ({ text: "", pointed: [] }));
    set({ conversationId: left });
    if (chatBusy) void loadTurns(left);
  }
  // While Boni answers it waits its turn, a message of its own (task 222, problem 120); and while the server says what
  // it has of it.
  if (chatBusy || back || (left && left === open)) {
    const conversation = get().conversationId;
    const screen = screenNow(chips.map((p) => p.ref));
    const more = unheard ? { unheard } : {};
    const waits = { id: sent, conversation, request, pointed: chips, screen, ...more };
    set((s) => ({ chatQueue: [...s.chatQueue, waits] }));
    if (!chatBusy && left) return sendUnheard(waits, left);
    // Written in a new conversation while he answers in another: made now, for the message to have where to wait.
    if (!conversation && get().live?.conversation && !makingChat) {
      const mine = era;
      try {
        await madeFor(request, sent);
      } catch (e) {
        // What waited was put aside as his account left.
        if (mine !== era) return;
        unqueueOf(null);
        toast(errorText(get().t, e));
      }
      runNext();
    }
    return;
  }
  await turnOf(request, chips, undefined, undefined, undefined, sent);
}
/** The id a message goes with: the one it left with before, not heard of and sent as it was, or a new one (task 346). */
const sentAs = (request: string, unheard: readonly Unheard[] = []): string =>
  unheard.find((u) => u.request === request)?.sent ?? newId();
/**
 * A message that waits with others in it that left before and were not heard of: the server says first which it has, and
 * only the rest goes (task 346). It waits meanwhile, so closed now or his session over, it is in the bar.
 */
async function sendUnheard(q: Queued, from: string): Promise<void> {
  const mine = era;
  set({ chatBusy: true });
  let turns: readonly TurnView[] = [];
  let failed: unknown = null;
  try {
    turns = (await agent.conversation(from)).turns;
  } catch (e) {
    // Deleted: sent there, it says so.
    if (!(e instanceof ApiError && e.status === 404)) failed = e;
  }
  if (mine !== era) return;
  set({ chatBusy: false });
  // Taken back to the bar meanwhile.
  if (!get().chatQueue.includes(q)) return runNext();
  if (failed) {
    unqueueOf(q.conversation);
    toast(errorText(get().t, failed));
    return runNext();
  }
  const has = new Set(turns.flatMap((x) => x.sent ?? []));
  const draft = { text: q.request, pointed: q.pointed, ...both(q.unheard) };
  const { text, pointed, unheard } = draftIn(
    withoutHeard({ [from]: draft }, (x) => has.has(x)),
    from,
  );
  set((s) => ({
    chatQueue: s.chatQueue.filter((x) => x !== q),
    // What he pointed at since is of what he writes next.
    ...(text
      ? {}
      : { chatDrafts: withQueued(s.chatDrafts, [{ ...q, request: "", pointed, unheard: [] }]) }),
  }));
  putTurns(from, turns, true);
  if (!text) return runNext();
  await turnOf(text, pointed, undefined, q.conversation, q.screen, sentAs(text, unheard));
}

/** A conversation is being made for its first message. */
let makingChat = false;
/** The message a conversation was asked for and not heard of: the next one is that one, never left empty behind it. */
let madeWith: string | null = null;
/**
 * A new conversation, made with its first message (its title comes from it): its id. `sent`: the id that message goes
 * with, so that asked for again it is the one the server made, its answer lost on the way.
 */
async function madeFor(request: string, sent: string): Promise<string> {
  makingChat = true;
  const mine = era;
  try {
    madeWith ??= sent;
    const made = await agent.newConversation({ first: madeWith });
    madeWith = null;
    // His account left meanwhile: it is not the next one's, and the message goes back to him (`turnOf`).
    if (mine !== era) throw new Error("signed out");
    setTalkMoved(talkMoved + 1);
    // Its title, as the server will give it from this first message (its first words).
    const title = request.length <= 60 ? request : `${request.slice(0, 57).trimEnd()}…`;
    // What the owner wrote on while the server made it is this conversation's draft now; and what he is dictating.
    madeVoice(made.id);
    set((s) => ({
      // Another opened meanwhile stays open.
      conversationId: s.conversationId ?? made.id,
      conversations: [{ ...made, title }, ...(s.conversations ?? [])],
      chatDrafts: madeDraft(s.chatDrafts, made.id),
      chatQueue: s.chatQueue.map((q) => (q.conversation ? q : { ...q, conversation: made.id })),
    }));
    return made.id;
  } finally {
    makingChat = false;
  }
}

/**
 * A turn of the owner's: a message from the bar, his words for «Otra…», or an edited message (`corrects`, the run of
 * the turn it corrects, §3.1). The error code when it failed.
 */
export async function turnOf(
  request: string,
  chips: Pointed[],
  corrects?: string,
  /** The conversation it was written in, which may not be the open one (a message that waited). */
  into: string | null = get().conversationId,
  /** What was on the screen as he wrote it. */
  screen: ScreenRefs = screenNow(chips.map((p) => p.ref)),
  /** Sent again: the id it went with the first time. */
  sent: string = newId(),
): Promise<string | null> {
  const id = newId();
  const entry: ChatEntry = {
    id,
    request,
    sent,
    result: null,
    error: null,
    ...(chips.length ? { pointed: chips } : {}),
    ...(corrects ? { corrects } : {}),
  };
  set((s) => ({
    chatBusy: true,
    ...(into === s.conversationId || !into
      ? { chat: [...s.chat, entry] }
      : { chatsAway: { ...s.chatsAway, [into]: [...(s.chatsAway[into] ?? []), entry] } }),
  }));
  // A new conversation is made with its first message (its title comes from it).
  let conversation = into;
  const [mine, who] = [era, account];
  let unmade: unknown = null;
  if (!conversation)
    try {
      conversation = await madeFor(request, sent);
    } catch (e) {
      // A server without the list: the device keeps a conversation of its own there, as before. With any other, the
      // message did not arrive, and says so where it was written (task 346).
      if (!(e instanceof ApiError && e.status === 404)) unmade = e;
    }
  if (mine !== era) {
    giveBack(who, { conversation, request, pointed: chips, sent });
    return "signed-out";
  }
  return agentCall(
    id,
    async (live) => {
      if (unmade) throw unmade;
      return agent.turn(request, conversation ?? CONVERSATION, live, screen, chips, corrects, sent);
    },
    conversation,
    { request, pointed: chips, sent },
  );
}

/**
 * «Reintentar» beside what failed (task 222, problem 237): the same message again. A turn the server kept is taken back
 * first, as an edited one is, so what it did before failing is not done twice; one that never arrived is replaced, and
 * when it was a correction it corrects the same turn. One whose answer alone was lost is shown, never sent again.
 */
export async function retryTurn(entryId: string): Promise<void> {
  const e = get().chat.find((x) => x.id === entryId);
  if (!e || get().chatBusy) return;
  if (e.result?.run) return corrected(entryId, e);
  const conversation = get().conversationId;
  const mine = era;
  set({ chatBusy: true });
  const kept = conversation ? await agent.conversation(conversation).catch(() => null) : null;
  // His session ended meanwhile: the message was put aside as his account left.
  if (mine !== era) return;
  set({ chatBusy: false });
  // It arrived, and only its answer was lost: found by the id it was sent with, whatever another device wrote after it.
  // A server from before says no ids: the last one, by its words.
  const last = kept?.turns.at(-1);
  const there =
    kept?.version !== undefined
      ? kept.turns.find((x) => !!e.sent && x.sent === e.sent)
      : last?.request === e.request && !get().chat.some((x) => x.result?.run === last.run)
        ? last
        : undefined;
  if (there && conversation) {
    if (!there.sent) set((s) => ({ chat: s.chat.filter((x) => x.id !== entryId) }));
    await loadTurns(conversation);
    // It arrived and failed there: tried again as one the server kept.
    const now = get().chat.find((x) => x.result?.run === there.run);
    if (there.status === "stopped" && now) return corrected(now.id, e);
    return runNext();
  }
  const old = e.corrects ? get().chat.find((x) => x.result?.run === e.corrects) : undefined;
  set((s) => ({ chat: s.chat.filter((x) => x.id !== entryId) }));
  if (old && !old.corrected) return corrected(old.id, e, e.sent);
  await turnOf(e.request, e.pointed ?? [], undefined, undefined, undefined, e.sent);
}
/** Turn `entryId` taken back for the words of `e` (`sent`: the id they went with, when they may have arrived); where it cannot be, it is said and new words are not lost. */
async function corrected(entryId: string, e: ChatEntry, sent?: string): Promise<void> {
  const failed = await correctTurn(entryId, e.request, sent);
  if (failed === "corrected")
    return void (await turnOf(e.request, e.pointed ?? [], undefined, undefined, undefined, sent));
  if (failed !== "cannot-undo" && failed !== "busy") return;
  toast(get().t(failed === "busy" ? "chat.busyNow" : "chat.cannotUndo"));
  if (!get().chat.some((x) => x.request === e.request))
    set((s) => ({
      chatDrafts: withQueued(s.chatDrafts, [
        { conversation: s.conversationId, request: e.request, pointed: [] },
      ]),
    }));
}

/** Turns whose card was made again in a later one: theirs goes, and says where it is asked now (D-195). */
function askedAgain(runs: readonly string[]) {
  set((x) => ({
    chat: x.chat.map((e) =>
      e.result && runs.includes(e.result.run)
        ? { ...e, result: { ...e.result, status: "stopped", pending: null, error: "asked-again" } }
        : e,
    ),
  }));
}
/** A turn of the open conversation taken back, by its run: «Corregido», and what it did reloaded. */
function correctedRun(run: string) {
  set((x) => ({
    chat: x.chat.map((e) =>
      e.result?.run === run
        ? { ...e, corrected: true, result: { ...e.result, changed: false, pending: null } }
        : e,
    ),
  }));
  void loadInbox();
  void loadRuns();
  void pagesAfterRun();
}
/**
 * The owner corrects a message he sent (docs/conversacion.md §3.1, C1): the server takes its turn back (its Undo, through
 * the store's log) and runs the new words, with the chips it had, as a turn after it; both stay in the conversation.
 * A later change in the way ("cannot-undo") or a turn still going ("busy") stops it with nothing done: the new turn
 * goes, and the edit stays open with its state word.
 */
export async function correctTurn(
  entryId: string,
  text: string,
  sent?: string,
): Promise<string | null> {
  const request = text.trim();
  const s = get();
  const old = s.chat.find((e) => e.id === entryId);
  const run = old?.result?.run;
  // A device without the list corrects in its own conversation, as its turns go there (the server finds the run).
  if (!request || s.chatBusy || !old || !run) return "error";
  const n = s.chat.length;
  const failed = await turnOf(request, old.pointed ?? [], run, undefined, undefined, sent);
  const markOld = () =>
    set((x) => ({
      chat: x.chat.map((e) =>
        e.id === entryId && e.result
          ? { ...e, corrected: true, result: { ...e.result, changed: false, pending: null } }
          : e,
      ),
    }));
  if (failed === "cannot-undo" || failed === "busy" || failed === "corrected") {
    // Nothing was done: the turn it would have been goes away. Corrected already, on another device: so it shows.
    const made = get().conversationId === s.conversationId ? get().chat[n] : undefined;
    if (made) set((x) => ({ chat: x.chat.filter((e) => e.id !== made.id) }));
    if (failed === "corrected") markOld();
    return failed;
  }
  // Any other failure (the new words failed, or the network): the old turn as the server has it, which may have
  // taken it back before the new words failed.
  if (failed) {
    const c = get().conversationId;
    const kept = c ? await agent.conversation(c).catch(() => null) : null;
    if (kept?.turns.some((x) => x.run === run && x.corrected)) {
      markOld();
      void loadInbox();
      await Promise.all([loadRuns(), pagesAfterRun()]);
    }
    return failed;
  }
  markOld();
  // What its Undo took back: the pages, the log and the Bandeja (its proposals left it).
  void loadInbox();
  await Promise.all([loadRuns(), pagesAfterRun()]);
  return failed;
}
/** The cards answered from this window, by their id. */
export const answeredHere = new Set<string>();
