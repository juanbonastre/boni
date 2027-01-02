/**
 * Which API routes each entry of the server may serve (docs/nucleo.md, 11; decided 2026-10-19: the whole
 * API on the tailnet, an allow-list on the public entry behind Funnel). The list fails closed: a route
 * missing here is never served on the public entry, and routes.test.ts fails while any route of
 * http.ts is missing, so a new route cannot become public by accident. Today every route is the
 * calendar's, which was already public; the Boni API v1 (v1/http.ts, the first Boni's apps) is
 * "tailnet", as the first Boni's server was, and so is the agent's (agent.ts). A ":name" segment matches any
 * one segment; a fixed route wins over a pattern ("charts/order" before "charts/:id").
 */
export type Listener = "tailnet" | "public";

export const ROUTES: Readonly<Record<string, "public" | "tailnet">> = {
  "POST /api/login": "public",
  "POST /api/logout": "public",
  "GET /api/me": "public",
  "GET /api/snapshot": "public",
  "GET /api/changes": "public",
  "GET /api/stream": "public",
  "POST /api/apply": "public",
  "GET /api/account": "public",
  "PUT /api/account/prefs": "public",
  "PUT /api/account/externals": "public",
  "GET /api/external": "public",
  "PUT /api/collections/reminders": "public",
  "GET /api/collections/candidates": "public",
  "POST /api/collections/add": "public",
  "POST /api/collections/remove": "public",
  "POST /api/collections/split": "public",
  "POST /api/collections/done": "public",
  "POST /api/collections/color": "public",
  "POST /api/collections/definition": "public",
  "POST /api/collections/link-column": "public",
  "POST /api/collections/zone-column": "public",
  "GET /api/reminders": "public",
  // It gives a key that reads the notices server: Boni's own app alone asks for it, by the tailnet.
  "GET /api/push": "tailnet",
  "PUT /api/push": "public",
  "DELETE /api/push": "public",
  // What Boni records by itself (observations/service.ts, docs/datos.md §6.5): never on the public entry.
  "GET /api/observations": "tailnet",
  "POST /api/observations": "tailnet",
  "GET /api/observations/segments": "tailnet",
  "PUT /api/observations/:series": "tailnet",
  "PUT /api/observations/:series/place": "tailnet",
  "POST /api/observations/:series/rows": "tailnet",
  "GET /api/observations/:series/count": "tailnet",
  "POST /api/observations/:series/promote": "tailnet",
  "POST /api/observations/:series/cuts": "tailnet",
  "POST /api/observations/cuts/:cut/restore": "tailnet",
  "DELETE /api/observations/cuts/:cut": "tailnet",
  // The account's sealed copies, for its desktop app to keep elsewhere (copiesOut.ts, D-115): never on the public entry.
  "GET /api/backups": "tailnet",
  "GET /api/backups/part": "tailnet",
  "GET /healthz": "tailnet",
  "POST /api/v1/login": "tailnet",
  "POST /api/v1/logout": "tailnet",
  "GET /api/v1/me": "tailnet",
  "GET /api/v1/events": "tailnet",
  "GET /api/v1/home": "tailnet",
  "GET /api/v1/screens/:id": "tailnet",
  "GET /api/v1/options/:source": "tailnet",
  "POST /api/v1/actions": "tailnet",
  "GET /api/v1/actions/refused": "tailnet",
  "DELETE /api/v1/actions/:id": "tailnet",
  "GET /api/v1/charts": "tailnet",
  "POST /api/v1/charts": "tailnet",
  "GET /api/v1/charts/catalog": "tailnet",
  "POST /api/v1/charts/preview": "tailnet",
  "POST /api/v1/charts/restore": "tailnet",
  "PUT /api/v1/charts/order": "tailnet",
  "GET /api/v1/charts/:id": "tailnet",
  "PUT /api/v1/charts/:id": "tailnet",
  "DELETE /api/v1/charts/:id": "tailnet",
  "GET /api/v1/charts/:id/data": "tailnet",
  "GET /api/v1/charts/:id/rows": "tailnet",
  "GET /api/v1/shortcuts": "tailnet",
  "POST /api/v1/shortcuts": "tailnet",
  "PUT /api/v1/shortcuts/order": "tailnet",
  "PUT /api/v1/shortcuts/:id": "tailnet",
  "DELETE /api/v1/shortcuts/:id": "tailnet",
  "GET /api/v1/widgets": "tailnet",
  "POST /api/v1/widgets": "tailnet",
  "PUT /api/v1/widgets/:id": "tailnet",
  "DELETE /api/v1/widgets/:id": "tailnet",
  "POST /api/agent/turn": "tailnet",
  "POST /api/agent/answer": "tailnet",
  "POST /api/agent/confirm": "tailnet",
  "POST /api/agent/decline": "tailnet",
  "GET /api/agent/conversations": "tailnet",
  "POST /api/agent/conversations": "tailnet",
  "GET /api/agent/conversations/:id": "tailnet",
  "PUT /api/agent/conversations/:id": "tailnet",
  "DELETE /api/agent/conversations/:id": "tailnet",
  "POST /api/agent/conversations/:id/restore": "tailnet",
  "POST /api/agent/chats": "tailnet",
  "GET /api/agent/chats/:id": "tailnet",
  "PUT /api/agent/chats/:id": "tailnet",
  "GET /api/agent/planners": "tailnet",
  "GET /api/agent/live/:id": "tailnet",
  "POST /api/agent/live/:id/stop": "tailnet",
  "GET /api/agent/proposals": "tailnet",
  "GET /api/agent/requests": "tailnet",
  "GET /api/agent/map": "tailnet",
  "GET /api/agent/actions": "tailnet",
  "POST /api/agent/press": "tailnet",
  // «Automatizaciones» (served in http.ts, each as its action, AU-168): C1's six, C2's layout and E's «Probar» with
  // the rows and the sample of its last test, and F14c's line under an expression (AU-23).
  "POST /api/agent/automations": "tailnet",
  "GET /api/agent/automations/:id": "tailnet",
  "PUT /api/agent/automations/:id/draft": "tailnet",
  "PUT /api/agent/automations/:id/layout": "tailnet",
  "POST /api/agent/automations/:id/duplicate": "tailnet",
  "DELETE /api/agent/automations/:id": "tailnet",
  "POST /api/agent/automations/:id/restore": "tailnet",
  "POST /api/agent/automations/:id/test": "tailnet",
  "GET /api/agent/automations/:id/test": "tailnet",
  "GET /api/agent/automations/:id/test/rows": "tailnet",
  "GET /api/agent/automations/:id/test/sample": "tailnet",
  "GET /api/agent/automations/:id/test/preview": "tailnet",
  // F14d S1: what «Publicar» shows and «Versiones» (automations.read's parts; publish.ts).
  "GET /api/agent/automations/:id/publish": "tailnet",
  "GET /api/agent/automations/:id/versions": "tailnet",
  "GET /api/agent/automations/:id/versions/:n": "tailnet",
  // F14d P1: «Publicar» and the switch «Encendida» (automations.publish, automations.enable).
  "POST /api/agent/automations/:id/publish": "tailnet",
  "PUT /api/agent/automations/:id/enabled": "tailnet",
  // F14d S2: «Ejecuciones», one run and a page of its rows (automations.read's parts; automations/runs.ts).
  "GET /api/agent/automations/:id/runs": "tailnet",
  "GET /api/agent/automations/:id/runs/:run": "tailnet",
  "GET /api/agent/automations/:id/runs/:run/rows": "tailnet",
  "GET /api/agent/automations/:id/runs/:run/asked": "tailnet",
  // F14d P2: «Ejecutar», «Reintentar», «Deshacer lo que hizo» and «Fijar» (automations.run, undo_run, pin; runs.ts).
  "POST /api/agent/automations/:id/run": "tailnet",
  "POST /api/agent/automations/:id/runs/:run/retry": "tailnet",
  "POST /api/agent/automations/:id/runs/:run/undo": "tailnet",
  // F15 P2: the cells' counts, «Quitar pausa» and «No» to a suggestion (automations.read, automations.learn).
  "GET /api/agent/automations/:id/learning": "tailnet",
  "POST /api/agent/automations/:id/learning": "tailnet",
  // «Pedir a Boni» and «Escribir con IA» (automations.ask; automations/asking.ts, F19).
  "POST /api/agent/automations/:id/ask": "tailnet",
  // F15 P2 (C): a waiting run's question answered from the run (automations.answer; AU-247).
  "POST /api/agent/automations/:id/runs/:run/answer": "tailnet",
  "PUT /api/agent/automations/:id/pins/:step": "tailnet",
  "DELETE /api/agent/automations/:id/pins/:step": "tailnet",
  "POST /api/agent/automations/:id/runs/:run/pin": "tailnet",
  // F16 P1: the conversion's band and «⋯ → Conversión» (automations.read), and «Cerrar» on the band
  // (automations.convert; automations/conversion.ts).
  "GET /api/agent/automations/conversion": "tailnet",
  // The automations a page's button may start, and the buttons that start each (F17).
  "GET /api/agent/automations/pages": "tailnet",
  "POST /api/agent/automations/conversion": "tailnet",
  // «Funciones» (automations.read's part, automations.function, automations.test; automations/functions.ts, F19).
  "GET /api/agent/automations/functions": "tailnet",
  "POST /api/agent/automations/functions": "tailnet",
  "POST /api/agent/automations/functions/test": "tailnet",
  "PUT /api/agent/automations/functions/:fn": "tailnet",
  "DELETE /api/agent/automations/functions/:fn": "tailnet",
  "POST /api/agent/automations/functions/:fn/restore": "tailnet",
  // «Paquetes» (automations.read's part, automations.package; automations/packages.ts, F19).
  "GET /api/agent/automations/packages": "tailnet",
  "POST /api/agent/automations/packages": "tailnet",
  "POST /api/agent/automations/packages/file": "tailnet",
  "POST /api/agent/automations/packages/preview": "tailnet",
  "DELETE /api/agent/automations/packages/:pack": "tailnet",
  "POST /api/agent/automations/packages/:pack/restore": "tailnet",
  "GET /api/agent/models": "tailnet",
  "GET /api/agent/models/catalogue": "tailnet",
  "PUT /api/agent/models/roles/:role": "tailnet",
  "PUT /api/agent/models/keys/:connection": "tailnet",
  "PUT /api/agent/models/budget": "tailnet",
  "PUT /api/agent/models/chat": "tailnet",
  // The owner's own Claude plan for the chat (subscription.ts, D-126).
  "GET /api/agent/models/plan": "tailnet",
  "PUT /api/agent/models/plan": "tailnet",
  // His ChatGPT plan, the same, and its sign-in (chatgpt.ts, D-185).
  "GET /api/agent/models/chatgpt": "tailnet",
  "PUT /api/agent/models/chatgpt": "tailnet",
  "POST /api/agent/models/chatgpt/begin": "tailnet",
  "POST /api/agent/models/chatgpt/finish": "tailnet",
  "POST /api/agent/models/chatgpt/leave": "tailnet",
  "POST /api/agent/models/evaluate": "tailnet",
  "GET /api/agent/models/list": "tailnet",
  "GET /api/agent/models/choices": "tailnet",
  "GET /api/agent/models/evaluation": "tailnet",
  "POST /api/agent/models/list": "tailnet",
  "POST /api/agent/models/list/remove": "tailnet",
  "PUT /api/agent/models/order": "tailnet",
  "POST /api/agent/models/tags": "tailnet",
  "PUT /api/agent/models/tags/:tag": "tailnet",
  "PUT /api/agent/models/tagged": "tailnet",
  "PUT /api/agent/models/account/:kind": "tailnet",
  "POST /api/agent/models/list/evaluate": "tailnet",
  "POST /api/agent/requests/:id/answer": "tailnet",
  "POST /api/agent/requests/:id/dismiss": "tailnet",
  "POST /api/agent/proposals/:id/accept": "tailnet",
  "POST /api/agent/proposals/:id/reject": "tailnet",
  "POST /api/agent/proposals/:id/restore": "tailnet",
  "GET /api/agent/runs": "tailnet",
  "GET /api/agent/decisions": "tailnet",
  "PUT /api/agent/learning": "tailnet",
  "GET /api/agent/runs/:id": "tailnet",
  "GET /api/agent/origin/:id": "tailnet",
  "POST /api/agent/runs/:id/undo": "tailnet",
  "GET /api/agent/runs/:id/did": "tailnet",
  "POST /api/agent/runs/:id/undo-some": "tailnet",
  "POST /api/agent/runs/:id/automation": "tailnet",
  "GET /api/agent/events": "tailnet",
  // A collection shared with another account of the server (shared.ts, D-139).
  "GET /api/shares": "tailnet",
  "PUT /api/shares/:type/:account": "tailnet",
  "DELETE /api/shares/:type/:account": "tailnet",
  "GET /api/shared": "tailnet",
  "GET /api/shared/:owner/:type/rows": "tailnet",
  "POST /api/shared/:owner/:type/rows": "tailnet",
  "GET /api/shared/:owner/:type/rows/:id": "tailnet",
  "PUT /api/shared/:owner/:type/rows/:id": "tailnet",
  "DELETE /api/shared/:owner/:type/rows/:id": "tailnet",
  "POST /api/shared/:owner/:type/rows/:id/restore": "tailnet",
  "GET /api/agent/access": "tailnet",
  "PUT /api/agent/access/:type": "tailnet",
  "GET /api/agent/visibility": "tailnet",
  "PUT /api/agent/visibility": "tailnet",
  "PUT /api/agent/visibility/:type": "tailnet",
  "POST /api/agent/replies": "tailnet",
  "GET /api/agent/webs": "tailnet",
  "PUT /api/agent/webs": "tailnet",
  "PUT /api/agent/webs/keys/:key": "tailnet",
  "DELETE /api/agent/webs/keys/:key": "tailnet",
  "GET /api/agent/search": "tailnet",
  "PUT /api/agent/search": "tailnet",
  "GET /api/agent/extensions": "tailnet",
  "PUT /api/agent/extensions/:id": "tailnet",
  "GET /api/agent/extensions/proposals": "tailnet",
  "POST /api/agent/extensions/:id/activate": "tailnet",
  "POST /api/agent/extensions/:id/reject": "tailnet",
  "POST /api/agent/extensions/:id/revert": "tailnet",
  "GET /api/export": "tailnet",
  // The banks (bankRoutes.ts): never on the public entry, the page the bank comes back to included.
  "GET /api/agent/banks": "tailnet",
  "PUT /api/agent/banks/app": "tailnet",
  "DELETE /api/agent/banks/app": "tailnet",
  "GET /api/agent/banks/list": "tailnet",
  "POST /api/agent/banks/link": "tailnet",
  "GET /api/agent/banks/callback": "tailnet",
  "POST /api/agent/banks/sync": "tailnet",
  "PUT /api/agent/banks/alone": "tailnet",
  "PUT /api/agent/banks/money": "tailnet",
  "POST /api/agent/banks/enter": "tailnet",
  "POST /api/agent/banks/lines/:id": "tailnet",
  "POST /api/agent/banks/undo": "tailnet",
  "PUT /api/agent/banks/accounts/:key": "tailnet",
  "DELETE /api/agent/banks/:id": "tailnet",
  "GET /api/mail": "tailnet",
  "PUT /api/mail": "tailnet",
  "POST /api/mail/check": "tailnet",
  "POST /api/mail/reread": "tailnet",
  "GET /api/mail/guide": "tailnet",
  "GET /api/mail/authserv": "tailnet",
  "GET /api/pages": "tailnet",
  "GET /api/pages/:id": "tailnet",
  // What automations showed in its blocks (F17), and putting one away.
  "GET /api/pages/:id/shown": "tailnet",
  "DELETE /api/pages/:id/shown/:block": "tailnet",
  "POST /api/pages/:id/feed": "tailnet",
  "GET /api/views": "tailnet",
  "POST /api/views": "tailnet",
  "POST /api/views/:id/tab": "tailnet",
  "POST /api/views/calc": "tailnet",
  "PUT /api/views/:id": "tailnet",
  "GET /api/views/:id": "tailnet",
  "DELETE /api/views/:id": "tailnet",
  "POST /api/views/:id/restore": "tailnet",
  "GET /api/pages-trash": "tailnet",
  "GET /api/pages-trash/all": "tailnet",
  "DELETE /api/pages-trash": "tailnet",
  "DELETE /api/pages-trash/:id": "tailnet",
  "GET /api/data/memories": "tailnet",
  "PUT /api/data/memories/:id": "tailnet",
  "DELETE /api/data/memories/:id": "tailnet",
  "GET /api/data/types": "tailnet",
  "GET /api/data/usage": "tailnet",
  "GET /api/data/samples": "tailnet",
  "POST /api/data/types": "tailnet",
  "DELETE /api/data/types/:type": "tailnet",
  "PUT /api/data/types/:type/parent": "tailnet",
  "PUT /api/data/types/:type/name": "tailnet",
  "POST /api/data/types/:type/fields": "tailnet",
  "PUT /api/data/types/:type/fields/:field": "tailnet",
  "DELETE /api/data/types/:type/fields/:field": "tailnet",
  "POST /api/data/types/:type/fields/:field/restore": "tailnet",
  "GET /api/data/fields-trash": "tailnet",
  "PUT /api/data/rows/:id/type": "tailnet",
  "GET /api/data/tree": "tailnet",
  "GET /api/data/today": "tailnet",
  "GET /api/data/free": "tailnet",
  "PUT /api/data/free": "tailnet",
  "POST /api/data/today": "tailnet",
  "POST /api/data/series": "tailnet",
  "GET /api/data/types/:type/rows": "tailnet",
  "GET /api/data/types/:type/views/:view": "tailnet",
  "GET /api/data/changes": "tailnet",
  "GET /api/data/copy": "tailnet",
  "POST /api/data/types/:type/rows": "tailnet",
  "POST /api/data/blocks": "tailnet",
  "POST /api/data/blocks/rows": "tailnet",
  "GET /api/data/rows/:id": "tailnet",
  "GET /api/data/rows/:id/related": "tailnet",
  "GET /api/data/titled": "tailnet",
  "POST /api/data/named": "tailnet",
  "GET /api/data/search": "tailnet",
  "PUT /api/data/rows/:id": "tailnet",
  "DELETE /api/data/rows/:id": "tailnet",
  "POST /api/data/rows/:id/restore": "tailnet",
  "POST /api/data/files": "tailnet",
  "POST /api/data/files/upload": "tailnet",
  "POST /api/data/files/uses": "tailnet",
  "GET /api/data/files/:sha": "tailnet",
  "GET /api/data/files/:sha/inline": "tailnet",
  "POST /api/mcp": "tailnet",
  "GET /api/mcp": "tailnet",
  "GET /api/data/audit/summary": "tailnet",
  "GET /api/data/audit/actions": "tailnet",
  "GET /api/data/audit/actions/:seq": "tailnet",
  "POST /api/data/audit/undo": "tailnet",
  "GET /api/data/audit/undo-by": "tailnet",
  "POST /api/data/audit/undo-by": "tailnet",
  "GET /api/data/audit/rows/:id": "tailnet",
  "GET /api/data/audit/verify": "tailnet",
  "GET /api/data/audit/storage": "tailnet",
  // The devices with a session on the account, and closing another's (D-137).
  "GET /api/data/devices": "tailnet",
  "DELETE /api/data/devices/:id": "tailnet",
  // The server's own update (update.ts, A-51): what is published, and what the owner asks with his code.
  "GET /api/data/server/measures": "tailnet",
  "GET /api/data/server": "tailnet",
  "POST /api/data/server/look": "tailnet",
  "POST /api/data/server/install": "tailnet",
  "GET /api/data/audit/settings": "tailnet",
  "PUT /api/data/audit/settings": "tailnet",
  "PUT /api/data/language": "tailnet",
  // How many times each part of the app was used (partsUsed.ts, D-199).
  "POST /api/data/uses": "tailnet",
  "GET /api/data/left-notice": "tailnet",
  "PUT /api/data/left-notice": "tailnet",
  // His phone ringing to ask him something (calls.ts, D-127).
  "GET /api/data/places": "tailnet",
  "POST /api/data/places": "tailnet",
  "PUT /api/data/places/:id": "tailnet",
  "DELETE /api/data/places/:id": "tailnet",
  "GET /api/data/situations": "tailnet",
  "POST /api/data/situations": "tailnet",
  "POST /api/data/situations/signs": "tailnet",
  "PUT /api/data/situations/:id": "tailnet",
  "DELETE /api/data/situations/:id": "tailnet",
  // Whether Boni may interrupt him, and what did not sound (intention.ts, D-171).
  "GET /api/data/intention": "tailnet",
  "PUT /api/data/intention": "tailnet",
  "GET /api/data/calls": "tailnet",
  "PUT /api/data/calls": "tailnet",
  // The logs of the test calls that a phone keeps, and the sound of one he sends (callTrials.ts, D-186).
  "PUT /api/data/calls/trials": "tailnet",
  "PUT /api/data/calls/trials/:id/sound": "tailnet",
  "GET /api/data/calls/:id": "tailnet",
  "POST /api/data/calls/:id": "tailnet",
  "POST /api/data/calls/:id/answer": "tailnet",
  "PUT /api/data/types/:type/protection": "tailnet",
  "PUT /api/data/types/:type/row-ui": "tailnet",
  "PUT /api/data/types/:type/tree": "tailnet",
  "PUT /api/data/types/:type/quick": "tailnet",
  "PUT /api/data/types/:type/roles": "tailnet",
  "POST /api/data/types/:type/rules": "tailnet",
  "PUT /api/data/rules/:id": "tailnet",
  "DELETE /api/data/rules/:id": "tailnet",
  "POST /api/pages": "tailnet",
  "PUT /api/pages/:id": "tailnet",
  "DELETE /api/pages/:id": "tailnet",
  "POST /api/pages/:id/restore": "tailnet",
  "POST /api/pages/:id/copy": "tailnet",
  "PUT /api/mail/guide": "tailnet",
  "PUT /api/mail/authserv": "tailnet",
  "POST /api/mail/review": "tailnet",
  "POST /api/mail/suggestion": "tailnet",
  "POST /api/mail/propose": "tailnet",
  "POST /api/mail/forget": "tailnet",
  "GET /api/mail/webmail/:id": "tailnet",
};

/**
 * The route of a request ("GET /api/v1/charts/:id") and its parameters, or the request itself
 * ("METHOD /path", no parameters) when no route has that shape.
 */
export function routeOf(
  method: string | undefined,
  pathname: string,
  routes: Readonly<Record<string, "public" | "tailnet">> = ROUTES,
): { route: string; params: Record<string, string> } {
  const own = `${method} ${pathname}`;
  if (Object.hasOwn(routes, own)) return { route: own, params: {} };
  const parts = pathname.split("/");
  for (const route of Object.keys(routes)) {
    const [m, path = ""] = route.split(" ");
    if (m !== method || !path.includes("/:")) continue;
    const want = path.split("/");
    if (want.length !== parts.length) continue;
    const params: Record<string, string> = {};
    let ok = true;
    for (let i = 0; i < want.length && ok; i++) {
      const w = want[i] as string;
      const p = parts[i] as string;
      if (w.startsWith(":")) {
        let v: string;
        try {
          v = decodeURIComponent(p);
        } catch {
          v = "";
        }
        if (v) params[w.slice(1)] = v;
        else ok = false;
      } else ok = w === p;
    }
    if (ok) return { route, params };
  }
  return { route: own, params: {} };
}

/** The route a request goes to, as the list writes it; null for a path that is none of them. */
export function knownRoute(
  method: string | undefined,
  pathname: string,
  routes: Readonly<Record<string, "public" | "tailnet">> = ROUTES,
): string | null {
  const { route } = routeOf(method, pathname, routes);
  return Object.hasOwn(routes, route) ? route : null;
}

/** Whether `route` ("METHOD /path") may be served on `listener`. */
export function allowed(
  route: string,
  listener: Listener,
  routes: Readonly<Record<string, "public" | "tailnet">> = ROUTES,
): boolean {
  return listener === "tailnet" || (Object.hasOwn(routes, route) && routes[route] === "public");
}
