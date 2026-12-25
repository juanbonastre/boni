/**
 * (test) The key an assistant would have on the device of a session: one that calls the MCP is closed to every other
 * route of the server from then on (A-10), so a test that asks both ways needs two.
 */
import { issueSession, type SystemDb, sessionOf } from "@boni/identity";

/** Another session of the same account and device, for the MCP; one with a scope, or that is none, as it is. */
export function forMcp(db: SystemDb, token: string): string {
  const s = sessionOf(db, token);
  if (!s || s.scope) return token;
  return issueSession(db, s.account.name, s.device.name, { listener: "tailnet" })?.token ?? token;
}
