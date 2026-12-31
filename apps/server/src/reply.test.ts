// What a request is answered when its session is closed before its answer (D-148), and when nobody can tell whether it is.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, it } from "vitest";
import { send, watchSession } from "./reply.ts";

/** One request, answered after its session is what `later` says. */
async function answered(o: {
  method?: string;
  path?: string;
  status?: number;
  first?: () => boolean;
  later: () => boolean;
}): Promise<unknown> {
  const server = createServer((req, res) => {
    let stands = o.first ?? (() => true);
    watchSession(req, () => stands());
    stands = o.later;
    send(res, o.status ?? 200, { mail: "de la cuenta" });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}${o.path ?? "/api/x"}`;
  try {
    const r = await fetch(at, { method: o.method ?? "GET" });
    return [r.status, await r.json()];
  } catch {
    return "cut";
  } finally {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
}
const no = () => false;

it("D-148 · nothing of the account is answered to a session closed meanwhile; a change that may be made is cut, never said not to be", async () => {
  const mine = [200, { mail: "de la cuenta" }];
  expect(await answered({ later: () => true })).toEqual(mine);
  expect(await answered({ later: no })).toEqual([401, { error: "unauthorized" }]);
  expect(await answered({ later: no, path: "/api/v1/home" })).toEqual([
    401,
    { error: { code: "unauthorized", message: expect.any(String) } },
  ]);
  expect(await answered({ later: no, method: "POST" })).toBe("cut");
  // Refused, it is not made: that it is signed out can be said.
  expect(await answered({ later: no, method: "POST", status: 409 })).toEqual([
    401,
    { error: "unauthorized" },
  ]);
  // It came with a session already over: the route says what it says to anybody.
  expect(await answered({ first: no, later: no })).toEqual(mine);
});

it("D-148 · a server that is closing, its database first, tells no device that it is signed out: it would delete its copy", async () => {
  const closed = () => {
    throw new Error("database is not open");
  };
  expect(await answered({ later: closed })).toEqual([200, { mail: "de la cuenta" }]);
});
