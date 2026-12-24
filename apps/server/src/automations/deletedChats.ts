/**
 * A conversation deleted, or brought back, while an automation waits in it (docs/automatizaciones.md AU-222, AU-142): a
 * page's chat, or one the assistant ran. The run goes on waiting, since deleting what was said takes nothing back; its
 * question goes to the Bandeja, where what waits for him is. Brought back, its turns say how their runs stand by then:
 * nothing was written to them in the trash.
 */
import {
  deleteConversation,
  type Pending,
  restoreConversation,
  trashedTurns,
  turnViews,
} from "@boni/agent";
import type { AutomationRunRow, UserStore } from "@boni/store";
import { ranBy, turnRunEnded } from "./assistantRuns.ts";
import { askCard, chatRunEnded, type Stood, waitingOf } from "./chatTurn.ts";
import { askInInbox, startedInChat } from "./runs.ts";

/** To the trash with its turns (`deleteConversation`): how many questions went to the Bandeja; null when not found. */
export function deleteChat(store: UserStore, id: string, device: string, now: number) {
  if (!deleteConversation(store, id, device)) return null;
  let asks = 0;
  for (const turn of trashedTurns(store, id)) {
    const run = store.get(turn)?.entity.values.f_run;
    if (typeof run !== "string" || !run) continue;
    for (const r of [run, ...ranBy(store, run)]) asks += askInInbox(store, r, now);
  }
  return { asks };
}

/** How a run stands, as its turn says it. What it answered with nobody there is in «Ejecuciones», not kept here. */
function stood(store: UserStore, r: AutomationRunRow): Stood | null {
  if (r.state === "waiting") return waitingOf(store, r.id);
  if (r.state === "done") return { state: "done" };
  return r.state === "failed" && r.error
    ? { state: "failed", error: JSON.parse(r.error) as NonNullable<Stood["error"]> }
    : null;
}

/** Whether a turn's card is still what its run asks: a run the assistant started has its own id before the question's. */
function sameCard(store: UserStore, run: string, pending: Pending | null): boolean {
  const now = askCard(store, run, "personal")?.view.id;
  return now ? pending?.id === now || pending?.id === `${run}/${now}` : !pending;
}

/** Back from the trash (`restoreConversation`), each turn that waited as its run stands now. False when not found. */
export function restoreChat(store: UserStore, id: string, device: string, now: number): boolean {
  if (!restoreConversation(store, id, device)) return false;
  for (const t of turnViews(store, id)) {
    if (t.status !== "waiting" || !t.run) continue;
    for (const run of [t.run, ...ranBy(store, t.run)]) {
      const r = store.journal.automationRun(run);
      // One that is running says it itself as it ends.
      if (!r || r.state === "running" || r.state === "queued") continue;
      // Nothing happened meanwhile: the turn is as it was, and so is the conversation's place in the list.
      if (r.state === "waiting" && sameCard(store, run, t.pending)) continue;
      if (startedInChat(store, run, r)) chatRunEnded(store, run, stood(store, r), now, true);
      else turnRunEnded(store, r, stood(store, r));
    }
  }
  return true;
}
