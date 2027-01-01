/**
 * The Bandeja's proposals: accepted, refused, answered and brought back.
 */

import { DO } from "../automations/words.ts";
import type { DataValue, RequestAnswer } from "../core/agent.ts";
import { ApiError } from "../core/api.ts";
import { newId } from "../core/clock.ts";
import { type Correction, correctionNow, setCorrection } from "../core/corrections.ts";
import type { MemoryPart } from "../core/memories.ts";
import { addStep } from "../core/steps.ts";
import { webmailOf } from "../core/webmail.ts";
import { phoneLayout } from "../host.ts";
import { showAutomation, showToPublish } from "./collections.ts";
import { agent, rowsChanged, toMain } from "./connection.ts";
import { SHARED_REFUSALS } from "./conversations.ts";
import { mailboxHost, openWebmail } from "./mail.ts";
import { openPage } from "./pages.ts";
import { showTab } from "./panels.ts";
import { openRow } from "./rows.ts";
import { type ChatEntry, errorText, get, set } from "./state.ts";
import { agentErrorText } from "./talk.ts";
import {
  dismissToast,
  INBOX,
  loadInbox,
  loadRuns,
  setInboxNotice,
  stepPlaces,
  toast,
  toastSeq,
  toastUndo,
} from "./toasts.ts";
import { loadRows } from "./views.ts";

export const toggleInbox = (open = !get().inboxOpen) => {
  if (open && toMain("inbox")) return;
  // One panel at a time: asked for, it takes the place of a record's History.
  set({
    inboxOpen: open,
    inboxAsked: open,
    cardFocus: null,
    ...(open ? { rowHistory: false } : {}),
  });
  if (open) void loadInbox();
};
export const inboxFocused = () => set({ inboxAsked: false });
/** Accepting one proposal (never all at once: each is looked at, docs/nucleo.md 7.5). */
/**
 * Deciding proposals (decided 2026-10-23: accepting took 10-20 s, gave no sign of it, and blocked the next one):
 * each click marks its card at once (the button turns into a spinner) and joins a queue the server answers in
 * order, so the owner can go on with the next card; a decided card leaves the list as soon as its answer comes, a
 * failed one says why on the card, and the inbox is read again once the queue is empty.
 */
let deciding: Promise<void> = Promise.resolve();
let decided = 0;
function decide(
  id: string,
  kind: "accept" | "done" | "reject",
  run: () => Promise<void>,
): Promise<void> {
  if (get().deciding[id]) return Promise.resolve();
  set((s) => ({
    deciding: { ...s.deciding, [id]: kind },
    decideErrors: Object.fromEntries(Object.entries(s.decideErrors).filter(([k]) => k !== id)),
  }));
  decided++;
  const job = deciding.then(async () => {
    try {
      await run();
    } finally {
      set((s) => ({
        deciding: Object.fromEntries(Object.entries(s.deciding).filter(([k]) => k !== id)),
      }));
      if (--decided === 0) void loadInbox();
    }
  });
  deciding = job.catch(() => {});
  return job;
}
function dropProposal(id: string) {
  setCorrection(id, null);
  set((s) => ({
    inbox: s.inbox.filter((p) => p.id !== id),
    requests: s.requests.filter((r) => r.id !== id),
  }));
}
/** A decision that failed: stale (it changed since) and already decided are not the owner's mistakes. */
function decideFailed(id: string, code: string | { text: string }) {
  const t = get().t;
  const gone =
    code === "stale" ||
    code === "no-such-proposal" ||
    code === "nothing-pending" ||
    code === "run-expired" ||
    code === "run-cancelled";
  const text =
    typeof code !== "string"
      ? code.text
      : code === "stale"
        ? t("inbox.stale")
        : code === "no-such-proposal"
          ? t("inbox.alreadyDecided")
          : code === "run-expired"
            ? t("inbox.requestExpired")
            : code === "run-cancelled"
              ? t("inbox.requestCancelled")
              : code === "nothing-pending"
                ? t("inbox.requestGone")
                : SHARED_REFUSALS.has(code)
                  ? t("mail.error.personal-device-only")
                  : agentErrorText(t, code);
  set((s) => ({
    decideErrors: {
      ...s.decideErrors,
      [id]: { text, gone, ...(typeof code === "string" ? { code } : {}) },
    },
  }));
}
/** What the server answers with a 400 and its code when accepting cannot be: said as `decideFailed` says it. */
const DECIDE_CODES = new Set(["stale", "no-such-proposal", "end-before-start", ...SHARED_REFUSALS]);
/** Takes a card that can no longer be decided out of the list. */
export function dismissProposal(id: string) {
  dropProposal(id);
  set((s) => ({
    decideErrors: Object.fromEntries(Object.entries(s.decideErrors).filter(([k]) => k !== id)),
  }));
}

/**
 * `done` ("Marcar como hecha", decided 2026-10-23): the task is made already marked done, and the reading counts as right.
 */
export function acceptProposal(
  id: string,
  edits?: {
    title?: string;
    collection?: string;
    values?: Record<string, DataValue>;
    link?: string;
    into?: string;
    part?: MemoryPart;
  },
  /** `same`: the title of the entry the proposal went into or got linked to («Es el mismo», task 58). */
  opts: { done?: boolean; same?: string } = {},
) {
  return decide(id, opts.done ? "done" : "accept", async () => {
    const t = get().t;
    try {
      // The word the card showed goes with it: the server checks the card again before acting (task 73).
      const seen = get().inbox.find((p) => p.id === id)?.card?.now.state ?? null;
      const card = get().inbox.find((p) => p.id === id);
      const asked = card?.runAsked ?? card?.runRow ?? null;
      const r = await agent.accept(id, opts.done ? { ...edits, done: true } : edits, seen);
      if (!r.error && !r.pending) rowsChanged();
      if (r.pending?.kind === "confirm") {
        // Accepted, but it still needs a confirmation (deleting...): it goes on in the conversation.
        const entry: ChatEntry = {
          id: newId(),
          request: t("inbox.acceptedRequest"),
          result: r,
          error: null,
        };
        dropProposal(id);
        set((s) => ({
          chat: [...s.chat, entry],
          confirmFlip: !s.confirmFlip,
          view: { kind: "chat" },
        }));
      } else if (r.error) decideFailed(id, r.error);
      else if (card?.reply) {
        // It is in his mailbox: nothing here takes it back, so there is no «Deshacer» (IN-26), only the way to it.
        const { mail } = card.reply;
        dropProposal(id);
        const host = await mailboxHost();
        toast(
          t("mail.reply.left"),
          host && webmailOf(host) === "gmail"
            ? { label: t("mail.inWebmail", { name: "Gmail" }), run: () => void openWebmail(mail) }
            : undefined,
        );
      } else if (asked) {
        // What a run asked (AU-193) has no «Deshacer» of its own: it is undone with its run, which the toast opens.
        dropProposal(id);
        toast(
          opts.same
            ? t("inbox.acceptedSame", { title: opts.same })
            : t("inbox.run.accepted", { name: asked.name }),
          {
            label: t("inbox.run.open"),
            run: () => showAutomation(asked.automation, { run: asked.run }),
          },
        );
      } else {
        const his = memoryWords(id);
        dropProposal(id);
        // A while to take it back (decided 2026-11-02): the toast's «Deshacer» undoes what it made and the card returns.
        decidedToast(
          opts.same
            ? t("inbox.acceptedSame", { title: opts.same })
            : t(
                card?.tool === "memory.save"
                  ? "inbox.memory.kept"
                  : opts.done
                    ? "inbox.acceptedDone"
                    : edits
                      ? "inbox.acceptedCorrected"
                      : "inbox.accepted",
              ),
          () => restoreProposal(id, r.run, his),
        );
      }
    } catch (e) {
      // The card changed since the owner saw it (task 73): it says so, and the inbox read again once the queue is
      // empty shows its word; pressed again, it is accepted.
      if (e instanceof ApiError && e.status === 409 && e.code === "changed")
        decideFailed(id, { text: t("inbox.changed") });
      else if (e instanceof ApiError && DECIDE_CODES.has(e.code)) decideFailed(id, e.code);
      else decideFailed(id, { text: errorText(t, e) });
    }
  });
}
/**
 * «Abrir borrador» of an automation a model proposed (AU-140): the server makes the draft from what it stored, every
 * «Sí» lowered, and the canvas opens it; nothing is published, nothing is turned on, and the notice says so with
 * «Publicar» beside it, which on the phone is in the editor's own line (D-190). A shared device is refused.
 */
export function openProposedAutomation(id: string) {
  return decide(id, "accept", async () => {
    try {
      const made = await agent.acceptAutomation(id);
      dropProposal(id);
      showAutomation(made);
      const publish = {
        label: get().t(DO.publish),
        boniAction: "automations.publish",
        run: () => showToPublish(made),
      } as const;
      toast(get().t("inbox.automation.opened"), phoneLayout() ? undefined : publish);
    } catch (e) {
      if (e instanceof ApiError && e.code === "stale")
        decideFailed(id, { text: get().t("inbox.automation.staleTag") });
      else if (e instanceof ApiError && DECIDE_CODES.has(e.code)) decideFailed(id, e.code);
      else decideFailed(id, { text: errorText(get().t, e) });
    }
  });
}

/**
 * «Guardar como automatización» (AU-143): what a turn did, as a draft the canvas opens, named after his message;
 * every «Sí» lowered. The error's words, or null once it opened.
 */
export async function saveTurnAsAutomation(run: string, name: string): Promise<string | null> {
  try {
    showAutomation(await agent.saveAsAutomation(run, name));
    return null;
  } catch (e) {
    const t = get().t;
    if (e instanceof ApiError && SHARED_REFUSALS.has(e.code))
      return t("mail.error.personal-device-only");
    if (e instanceof ApiError && e.status === 400) return t("chat.saveAsAutomation.cannot");
    return errorText(t, e);
  }
}

/**
 * Answering a question of background work (decided 2026-10-24): the work goes on with the answer, as background work
 * (what it makes arrives as proposals, read again once the queue is empty).
 */
export function answerRequest(id: string, a: RequestAnswer) {
  const run = get().requests.find((x) => x.id === id)?.run;
  return decide(id, "accept", async () => {
    try {
      const r = await agent.answerRequest(id, a);
      if (r.error) decideFailed(id, r.error);
      else {
        dropProposal(id);
        if (run) heard(run);
        // Its work goes on after the answer came: what it proposes shows as it is made, not at the next minute.
        for (const ms of AFTER_ANSWER_MS) setTimeout(() => void loadInbox(), ms);
      }
    } catch (e) {
      decideFailed(id, { text: errorText(get().t, e) });
    }
  });
}
/** Told each run whose question he answers in the Bandeja: what follows one to its end (automations/pagePress.ts). */
let heard: (run: string) => void = () => {};
export const whenAnswered = (f: typeof heard) => {
  heard = f;
};
/** When the inbox is read again after an answer: a model may be asked before anything is proposed. */
const AFTER_ANSWER_MS = [1500, 5000, 15_000] as const;
/** Putting a question away unanswered: its work ends having done nothing more. */
export function dismissRequest(id: string) {
  return decide(id, "reject", async () => {
    try {
      await agent.dismissRequest(id);
      dropProposal(id);
    } catch (e) {
      decideFailed(id, { text: errorText(get().t, e) });
    }
  });
}

/** A proposal's own page (from its card, its ghost row or the calendar); Esc and the crumb go back. */
export async function openProposal(id: string) {
  const v = get().view;
  set({ view: { kind: "proposal", id, back: v.kind === "proposal" ? v.back : v } });
  if (!get().inbox.some((p) => p.id === id)) {
    set({ inboxLoading: true });
    try {
      await loadInbox();
    } finally {
      set({ inboxLoading: false });
    }
  }
}
export function closeProposal() {
  const v = get().view;
  if (v.kind !== "proposal") return;
  if (v.back.kind === "row") void openRow(v.back.type, v.back.id);
  else if (v.back.kind === "page") void openPage(v.back.id);
  else set({ view: v.back });
}
export function rejectProposal(id: string) {
  return decide(id, "reject", async () => {
    try {
      const asked = get().inbox.find((p) => p.id === id);
      const memory = asked?.tool === "memory.save";
      await agent.reject(id);
      const his = memoryWords(id);
      dropProposal(id);
      decidedToast(
        get().t(
          memory
            ? "inbox.memory.refused"
            : asked?.reply
              ? "mail.reply.discarded"
              : "inbox.rejected",
        ),
        () => restoreProposal(id, undefined, his),
      );
    } catch (e) {
      // Accepted meanwhile on another device: what it made stays, and it says so.
      if (e instanceof ApiError && DECIDE_CODES.has(e.code)) decideFailed(id, e.code);
      else decideFailed(id, { text: errorText(get().t, e) });
    }
  });
}

/** A decision's notice: its «Deshacer», or Ctrl+Z with the inbox in sight. */
export function decidedToast(text: string, undo: () => unknown): () => void {
  const forget = toastUndo(text, undo, INBOX);
  setInboxNotice(toastSeq);
  return forget;
}

/** What he wrote in a «¿Lo recuerdo?», or in the answer to a mail, as it is decided: «Deshacer» brings it back with the question (task 157). */
const memoryWords = (id: string): Correction | null => {
  const p = get().inbox.find((x) => x.id === id);
  return p?.tool === "memory.save" || p?.reply ? correctionNow(id) : null;
};

/** A decision taken back: the proposal waits again (its acceptance undone), the inbox reloads and it is said. */
async function restoreProposal(id: string, run?: string, his: Correction | null = null) {
  dismissToast();
  try {
    await agent.restore(id, run);
    rowsChanged();
    await loadInbox();
    if (his && get().inbox.some((p) => p.id === id)) setCorrection(id, his);
    if (stepPlaces().includes(INBOX)) set({ cardFocus: { id, at: 0 } });
    // The notice of the decision before it, which this one covered, is back: it stays.
    if (!get().toast) toast(get().t("audit.undone"));
  } catch (e) {
    toast(errorText(get().t, e));
    // It did not get there: Ctrl+Z tries again. One the server refuses would only be refused again.
    if (!(e instanceof ApiError) || e.status >= 500)
      addStep(INBOX, { undo: () => restoreProposal(id, run, his) });
  }
}

/** Those on their way back to the Bandeja: a second press asks nothing more. */
const comingBack = new Set<string>();
/** «Restaurar» of a refused proposal in the Registro, long after its notice went: it waits in the Bandeja again (task 384). */
export async function restoreRejected(id: string) {
  if (comingBack.has(id)) return;
  comingBack.add(id);
  const t = get().t;
  try {
    await agent.restore(id).catch(async (e) => {
      // Brought back already on another device, it waits there: it is where it was asked to be.
      if (!(e instanceof ApiError && e.status === 404)) throw e;
      await loadInbox();
      if (!get().inbox.some((p) => p.id === id)) throw e;
    });
    set((s) => ({ refusals: s.refusals.filter((r) => r.id !== id) }));
    await loadInbox();
    toast(t("inbox.restored"), {
      label: t("inbox.see"),
      run: () => (phoneLayout() ? showTab("inbox") : toggleInbox(true)),
    });
  } catch (e) {
    // Decided again elsewhere, or gone: the Registro as it is now.
    const closed = e instanceof ApiError && (e.status === 404 || e.status === 409);
    toast(closed ? t("inbox.gone") : errorText(t, e));
    if (closed) void loadRuns();
  } finally {
    comingBack.delete(id);
  }
}

/** A ghost row (a pending proposal) accepted or rejected where it is shown; its collection and the inbox again. */
export async function decideGhost(type: string, proposal: string, accept: boolean) {
  if (accept) await acceptProposal(proposal);
  else await rejectProposal(proposal);
  await loadRows(type);
}
