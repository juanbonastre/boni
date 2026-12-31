/** Who an actor of the operation log or the audit is, when it has a name that is not in how it is written. */
import { kindOf, type UserStore } from "@boni/store";

/** How an automation is named as an actor (packages/store access.ts `actorOf`). */
export const AUTOMATION = "automation:";

/** The automation's id in an actor of `recentActivity`, or null for any other. */
export const automationIn = (by: string): string | null =>
  by.startsWith(AUTOMATION) ? by.slice(AUTOMATION.length) : null;

/** The name of who did something, when it has one that is not in how it is written: an automation, another account's person. */
export function nameOfActor(store: UserStore, by: string): string | null {
  const id = automationIn(by);
  if (id !== null) return store.journal.automationName(id);
  return kindOf(by) === "guest" ? store.access.nameOf(by) : null;
}
