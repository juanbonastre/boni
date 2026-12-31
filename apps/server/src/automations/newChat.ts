/**
 * A page's new chat («/Chat», D-61, AU-137): an automation of the person's from the start, on and published, with a
 * «Mensaje de chat» for that page, an «Agente» with Boni's instructions over the collections the page shows, and
 * «Responder». It is the document a chat of before became (`planToAutomation`), so both answer the same. The page's
 * «Chat» block names it by its id, asks what it is for and changes it (chatSettings.ts); the rest, in «Automatizaciones».
 */
import { chatPlan, newAutomationId, type Plan, planToAutomation } from "@boni/agent";
import { keptNames, lowerYes } from "@boni/automations";
import type { UserStore } from "@boni/store";
import { pageTypes } from "../pageChat.ts";
import { getPage } from "../pages.ts";
import { type ChatView, chatView } from "./chatTurn.ts";
import { collectionNamed, reachStore } from "./collections.ts";
import { docHash } from "./publish.ts";
import { triggerOf } from "./service.ts";

/** The chat made, or null for a page that is not there (or is a template). */
export function newChat(store: UserStore, page: string, now: number): ChatView | null {
  const p = getPage(store, page);
  if (!p || p.template) return null;
  const types = store.schema().types;
  // One closed to the models is not connected: its «Agente» could read nothing of it, and no version is published with it.
  const reach = reachStore(store, "UTC");
  const id = newAutomationId(`chat ${p.title || page}`);
  const c = planToAutomation({
    id,
    name: `Chat · ${p.title || page}`.slice(0, 80),
    plan: chatPlan() as unknown as Plan,
    trigger: { chat: { page: p.id, welcome: "", buttons: [] } },
    from: "flow",
    chat: {
      collections: pageTypes(store, p.spec.blocks).flatMap((t) =>
        types[t] && !reach.privateTo(types[t].key) ? [types[t].key] : [],
      ),
    },
  });
  if (!c.complete) throw new Error("a new chat does not translate");
  // No «Sí» is born (decision 13).
  const a = lowerYes(c.automation);
  store.journal.adoptFlow({
    id,
    by: "user",
    created: now,
    at: now,
    draft: {
      name: a.name,
      trigger: triggerOf(a),
      doc: JSON.stringify(a),
      device: null,
      updated: now,
    },
    versions: [
      {
        flow: null,
        doc: JSON.stringify({ ...a, version: 1 }),
        hash: docHash(a),
        at: now,
        by: "user",
        names: JSON.stringify(keptNames(a, collectionNamed(store))),
      },
    ],
    enabled: true,
    schedule: null,
    since: now,
    skipped: 0,
    changes: [],
  });
  return chatView(store, id);
}
