/** (test) The browser's side of the page: signing out ends the session on the server too (task 213, problem 41). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { browserHost, contactLink } from "./host.ts";

const asked: { path: string; init: RequestInit }[] = [];
let answer: (path: string) => Promise<Response>;
const headers = (i: number) => asked[i]?.init.headers as Record<string, string>;

describe("signing out in the browser", () => {
  beforeEach(() => {
    asked.length = 0;
    localStorage.setItem("boni:token", "llave-de-ejemplo");
    localStorage.setItem(
      "boni:settings",
      JSON.stringify({ serverUrl: "https://boni.example", user: "elena", device: "navegador" }),
    );
    vi.stubGlobal("fetch", (path: string, init: RequestInit) => {
      asked.push({ path, init });
      return answer(path);
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it("the server ends this browser's session, and only it: its own token, once, even if the tab closes", async () => {
    answer = async () => new Response(null, { status: 204 });
    const s = await browserHost().logout();
    expect([s.hasToken, s.user, s.sessionEnded]).toEqual([false, "", false]);
    expect(asked.map((a) => `${a.init.method} ${a.path}`)).toEqual(["POST /api/v1/logout"]);
    expect(headers(0).Authorization).toBe("Bearer llave-de-ejemplo");
    expect(asked[0]?.init.keepalive).toBe(true);
    // Signed out already: there is no session to end.
    await browserHost().logout();
    expect(asked).toHaveLength(1);
  });

  it("with no network, or a server that never answers, it signs out at once and keeps what was not sent", async () => {
    for (const a of [
      () => Promise.reject(new TypeError("Failed to fetch")),
      () => new Promise<Response>(() => undefined),
    ]) {
      answer = a;
      localStorage.setItem("boni:token", "llave-de-ejemplo");
      localStorage.setItem("boni:store:unsent.json", '[{"path":"api/pages/e_01"}]');
      localStorage.setItem("boni:store:queue.json", '[{"client_id":"c1"}]');
      const h = browserHost();
      expect((await h.logout()).hasToken).toBe(false);
      expect(await h.store.read("unsent.json")).toBe('[{"path":"api/pages/e_01"}]');
      expect(await h.store.read("queue.json")).toBe('[{"client_id":"c1"}]');
    }
    expect(asked).toHaveLength(2);
  });

  it("DT-50 · what waits in every tab is there to be counted, and stays each one's", async () => {
    const [a, b] = [browserHost(), browserHost()];
    a.keepUnsent?.('[{"path":"api/pages/e_01"}]');
    b.keepUnsent?.('[{"path":"api/pages/e_02"}]');
    for (const h of [a, b])
      expect(
        JSON.parse((await h.everyUnsent?.()) ?? "[]")
          .map((w: { path: string }) => w.path)
          .toSorted(),
      ).toEqual(["api/pages/e_01", "api/pages/e_02"]);
    a.keepUnsent?.("[]");
    expect(await b.everyUnsent?.()).toBe('[{"path":"api/pages/e_02"}]');
  });

  it("a write on its way that the ended session refuses did not arrive: it stays kept, and nothing says the session ended by itself", async () => {
    let refuse: (r: Response) => void = () => undefined;
    answer = (path) =>
      path === "/api/v1/logout"
        ? Promise.resolve(new Response(null, { status: 204 }))
        : new Promise((resolve) => {
            refuse = resolve;
          });
    const h = browserHost();
    const write = h.transport.request("PUT", "api/pages/e_01", { title: "Horario" });
    await h.logout();
    refuse(new Response("{}", { status: 401 }));
    expect(await write).toMatchObject({ ok: false, offline: true });
    expect((await h.getSettings()).sessionEnded).toBe(false);
  });

  it("a session the server ended is still said, until a new sign-in", async () => {
    answer = async () => new Response("{}", { status: 401 });
    const h = browserHost();
    expect(await h.transport.request("GET", "api/v1/charts")).toMatchObject({
      ok: true,
      status: 401,
    });
    expect((await h.getSettings()).sessionEnded).toBe(true);
  });
});

it("task 246 · with the device full, what a closed tab left stays where it is until this one's list fits", async () => {
  localStorage.clear();
  const left = '[{"path":"api/pages/e_01","at":1}]';
  localStorage.setItem("boni:unsent:cerrada", left);
  const h = browserHost();
  expect(await h.store.read("unsent.json")).toBe(left);
  const device = localStorage;
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => device.getItem(k),
    removeItem: (k: string) => device.removeItem(k),
    setItem: () => {
      throw new DOMException("full", "QuotaExceededError");
    },
  });
  expect(h.keepUnsent?.(left)).toBe(false);
  expect(localStorage.getItem("boni:unsent:cerrada")).toBe(left);
  vi.unstubAllGlobals();
  expect(h.keepUnsent?.(left)).toBe(true);
  expect(localStorage.getItem("boni:unsent:cerrada")).toBeNull();
  localStorage.clear();
});

describe("the server's address in the browser (problem 231)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });
  it("is the page's own, whatever was typed or kept before, and it is not asked for", async () => {
    localStorage.setItem("boni:settings", '{"serverUrl":"http://127.0.0.1:9"}');
    vi.stubGlobal("fetch", async () =>
      Response.json({ token: "llave-de-ejemplo", user: "elena", device: "navegador" }),
    );
    const h = browserHost();
    expect(h.ownServer).toBe(true);
    const form = { serverUrl: "http://127.0.0.1:9", user: "elena", password: "x", device: "n" };
    expect(await h.login(form)).toMatchObject({
      ok: true,
      settings: { serverUrl: location.origin, hasToken: true, user: "elena" },
    });
  });
});

it("problem 251 · a phone or an address is handed over only when it is one, with nothing else in it", () => {
  expect(contactLink("phone", " +34 600 11 22 33 ")).toBe("tel:+34600112233");
  expect(contactLink("email", "ejemplo.uno@example.com")).toBe("mailto:ejemplo.uno@example.com");
  for (const x of ["*21*600#", "llamar luego", ""]) expect(contactLink("phone", x)).toBeNull();
  for (const x of ["a@b?cc=c@d", "sin arroba", "a@b&body=x"])
    expect(contactLink("email", x)).toBeNull();
});
