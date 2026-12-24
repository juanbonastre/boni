/**
 * His answers to what Boni learns of an automation's cell (docs/automatizaciones.md AU-209, AU-210), the same from the
 * Bandeja's card and from Settings › Decisiones: «No» to a suggestion and «Quitar pausa», each with its «Deshacer» when
 * the server says what takes it back (one up to 0.8.133 does not, and none is offered). Never a «Sí».
 */
import type { CellName, CellUndo } from "../core/agent.ts";
import { ApiError } from "../core/api.ts";
import { addStep } from "../core/steps.ts";
import {
  agentApi,
  decidedToast,
  dismissToast,
  dropLearning,
  errorText,
  INBOX,
  loadDecisions,
  loadInbox,
  toast,
  useStore,
} from "../store.ts";
import { automationsClient, isRefused } from "./client.ts";
import { runRefusedWords } from "./runWords.ts";

const client = automationsClient(agentApi);
export type LearnedAt = CellName & { automation: string };
export const cellOf = ({ step, collection, action }: CellName): CellName => ({
  step,
  collection,
  action,
});

/** The answers Ctrl+Z would still take back, by cell: one answered again or undone elsewhere leaves none behind. */
const steps = new Map<string, () => void>();
const keyOf = (c: LearnedAt) => [c.automation, c.step, c.collection, c.action].join("|");
const forget = (c: LearnedAt) => {
  steps.get(keyOf(c))?.();
  steps.delete(keyOf(c));
};
/** The version that runs has the cell no more. */
const isGone = (e: unknown) => e instanceof ApiError && e.status === 404;

/** Settings' list again, when it has been read: the Bandeja may be answered with Settings never opened. */
const cellsAgain = async () => {
  if (useStore.getState().learnedCells) await loadDecisions().catch(() => {});
};

/** «No» or «Quitar pausa». */
export async function answerCell(c: LearnedAt, what: "decline" | "unpause"): Promise<void> {
  const { t } = useStore.getState();
  try {
    const r = await client.learn(c.automation, what, cellOf(c));
    // «nothing»: already lifted or answered elsewhere; the card goes all the same.
    if (isRefused(r) && r.refused !== "nothing") return toast(runRefusedWords(t, r));
    dropLearning(c);
    forget(c);
    const undo = isRefused(r) ? null : r.undo;
    if (undo)
      steps.set(
        keyOf(c),
        decidedToast(t(what === "decline" ? "inbox.learn.declined" : "inbox.learn.unpaused"), () =>
          takeBackCell(c, undo),
        ),
      );
    await cellsAgain();
  } catch (e) {
    if (isGone(e)) await Promise.all([loadInbox(), cellsAgain()]);
    toast(errorText(t, e));
  }
}

/** «Deshacer»: the suggestion or the pause waits in the Bandeja again. */
export async function takeBackCell(c: LearnedAt, undo: CellUndo): Promise<void> {
  const { t } = useStore.getState();
  dismissToast();
  forget(c);
  const gone = () => toast(t("shortcut.undoFailed"));
  try {
    const r = await client.learn(c.automation, undo, cellOf(c));
    await Promise.all([loadInbox(), cellsAgain()]);
    if (isRefused(r)) return r.refused === "nothing" ? gone() : toast(runRefusedWords(t, r));
    // The notice of the decision before it, which this one covered, is back: it stays.
    if (!useStore.getState().toast) toast(t("audit.undone"));
  } catch (e) {
    if (isGone(e)) {
      await Promise.all([loadInbox(), cellsAgain()]);
      return gone();
    }
    toast(errorText(t, e));
    // It did not get there: Ctrl+Z tries again.
    if (!(e instanceof ApiError) || e.status >= 500)
      steps.set(keyOf(c), addStep(INBOX, { undo: () => takeBackCell(c, undo) }));
  }
}
