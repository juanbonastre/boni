/**
 * «Ajustes → Bancos» over HTTP (docs/bancos.md §6), on the tailnet only and from a personal device:
 *   GET    /api/agent/banks                       what there is, with what waits for him (never a key nor a consent)
 *   PUT    /api/agent/banks/app { id, key, redirect } · DELETE /api/agent/banks/app (everything but what they gave)
 *   GET    /api/agent/banks/list?country=ES       the banks there are
 *   POST   /api/agent/banks/link { bank, country, language } → { url } his bank's own site, which comes back to
 *   GET    /api/agent/banks/callback              a page; no session: `state` says whose it is, once
 *   POST   /api/agent/banks/sync                  reads now
 *   PUT    /api/agent/banks/alone { on }          whether what waits is entered by itself
 *   PUT    /api/agent/banks/money { type }        which of his collections keeps his movements
 *   POST   /api/agent/banks/enter                 what waits, into it
 *   POST   /api/agent/banks/lines/:id { movement } | { new } | { skip }
 *   POST   /api/agent/banks/undo { run }          what either of the two did, taken back
 *   PUT    /api/agent/banks/accounts/:key { label?, on?, from? }
 *   DELETE /api/agent/banks/:id                   a bank disconnected
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import { BankError } from "@boni/banks";
import type { sessionUser } from "./auth.ts";
import { type Banks, BanksError } from "./banks.ts";
import { backPage } from "./bankWords.ts";
import { bodyOf, SAFE, send, stillIn } from "./reply.ts";

export const BANK_ROUTES = "/api/agent/banks";
type Session = NonNullable<ReturnType<typeof sessionUser>>;
const NOT_THERE = new Set(["not-found", "not-configured"]);
const CHANGED = new Set(["settled", "no-money", "busy"]);

/** The page his bank's site leaves him at: whoever opens it needs no session, and learns nothing. */
async function bankBack(banks: Banks | undefined, url: URL, res: ServerResponse) {
  const q = url.searchParams;
  const r = banks
    ? await banks.back({ state: q.get("state"), code: q.get("code"), error: q.get("error") })
    : { code: "failed" as const, language: "es" as const };
  res.writeHead(r.code === null ? 200 : 400, {
    ...SAFE,
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store",
    "content-security-policy":
      "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  });
  res.end(backPage(r.code, r.language));
}

export async function bankRoutes(
  o: { banks: Banks | undefined; session: Session | null },
  route: string,
  params: Record<string, string>,
  url: URL,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  switch (route) {
    // Of no session: the browser his bank's site leaves him in may have none.
    case "GET /api/agent/banks/callback":
      return bankBack(o.banks, url, res);
  }
  if (!o.session) return send(res, 401, { error: "unauthorized" });
  if (o.session.trust !== "personal") return send(res, 403, { error: "personal-device-only" });
  const { banks } = o;
  if (!banks) return send(res, 503, { error: "no-store" });
  const { device } = o.session;
  const account = o.session.user.id;
  const seen = (more: object = {}) => send(res, 200, { banks: banks.look(account), ...more });
  try {
    switch (route) {
      case "GET /api/agent/banks":
        return seen();
      case "PUT /api/agent/banks/app":
        await banks.saveApp(account, await bodyOf(req), () => stillIn(req));
        return seen();
      case "DELETE /api/agent/banks/app":
        return seen(await banks.forget(account));
      case "GET /api/agent/banks/list":
        return send(res, 200, {
          list: await banks.list(account, url.searchParams.get("country") ?? ""),
        });
      case "POST /api/agent/banks/link":
        return send(res, 200, { url: await banks.link(account, await bodyOf(req)) });
      case "POST /api/agent/banks/sync":
        await banks.read(account, true);
        return seen();
      case "PUT /api/agent/banks/alone":
        banks.setAlone(account, (await bodyOf(req)).on === true);
        return seen();
      case "PUT /api/agent/banks/money":
        banks.setMoney(account, (await bodyOf(req)).type);
        return seen();
      case "POST /api/agent/banks/enter": {
        const done = banks.enter(account);
        return seen({ done });
      }
      case "POST /api/agent/banks/lines/:id": {
        const done = banks.settle(account, params.id ?? "", await bodyOf(req));
        return seen({ done });
      }
      case "POST /api/agent/banks/undo":
        banks.undo(account, (await bodyOf(req)).run, device);
        return seen();
      case "PUT /api/agent/banks/accounts/:key":
        banks.setAccount(account, params.key ?? "", await bodyOf(req));
        return seen();
      case "DELETE /api/agent/banks/:id":
        return seen(await banks.disconnect(account, params.id ?? ""));
      default:
        return send(res, 404, { error: "not-found" });
    }
  } catch (e) {
    // What the bank or its provider did is no refusal of what he sent.
    if (e instanceof BankError) return send(res, 502, { error: e.code });
    if (e instanceof BanksError)
      return send(res, NOT_THERE.has(e.code) ? 404 : CHANGED.has(e.code) ? 409 : 400, {
        error: e.code,
      });
    throw e;
  }
}
