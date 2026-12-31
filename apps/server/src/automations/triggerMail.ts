/** The mail behind a run, by its id. */
import { BONI_TRIGGERS, parseAutomation } from "@boni/automations";
import type { UserStore } from "@boni/store";

/** The mail a run started with, when its trigger is Boni's «Llega un correo»: its card says where it came from (AU-251). */
export function triggerMail(store: UserStore, run: string): string | null {
  const r = store.journal.automationRun(run);
  const kept = r?.version != null ? store.journal.automationVersion(r.automation, r.version) : null;
  const doc = kept?.doc ?? r?.doc ?? null;
  if (!r || !doc) return null;
  try {
    const trigger = parseAutomation(JSON.parse(doc)).steps.find((s) => s.id === r.trigger);
    if (trigger?.type !== BONI_TRIGGERS.mail) return null;
    const id = (JSON.parse(r.fields ?? "{}") as { id?: unknown }).id;
    return typeof id === "string" && store.get(id) ? id : null;
  } catch {
    return null;
  }
}
