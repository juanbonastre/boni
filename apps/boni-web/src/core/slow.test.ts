// «Servidor lento» and «Tiempo de espera agotado» (task 175, I-44): after 5 s, for 2 s at least, one notice for everything; a cut at the limit said as one.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Transport, TransportAnswer } from "./api.ts";
import { BoniApi, offlineError, TimeoutError } from "./api.ts";
import { ChartRepository } from "./charts.ts";
import {
  CUT_SHOWN_FOR,
  dismissCut,
  quick,
  resetSlow,
  SLOW_AFTER,
  SLOW_SHOWN_FOR,
  slowState,
  start,
  wasCut,
  watchTransport,
} from "./slow.ts";
import { MemoryStore } from "./storage.ts";

describe("«Servidor lento» (I-44)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetSlow();
  });
  afterEach(() => vi.useRealTimers());

  it("never shows for a request that ends before 5 s: nothing flashes", () => {
    const end = start();
    vi.advanceTimersByTime(SLOW_AFTER - 1);
    expect(slowState().since).toBeNull();
    end();
    vi.advanceTimersByTime(60_000);
    expect(slowState()).toEqual({ since: null, cut: null });
  });

  it("shows at 5 s, with when the request started, and goes by itself when it ends", () => {
    const began = Date.now();
    const end = start();
    vi.advanceTimersByTime(SLOW_AFTER);
    expect(slowState().since).toBe(began);
    vi.advanceTimersByTime(SLOW_SHOWN_FOR + 3_000);
    end();
    expect(slowState().since).toBeNull();
  });

  it("stays 2 s at least once shown, so it can be read", () => {
    const end = start();
    vi.advanceTimersByTime(SLOW_AFTER + 100);
    end();
    expect(slowState().since).not.toBeNull();
    vi.advanceTimersByTime(SLOW_SHOWN_FOR - 101);
    expect(slowState().since).not.toBeNull();
    vi.advanceTimersByTime(1);
    expect(slowState().since).toBeNull();
  });

  it("one notice for many requests: it counts from the oldest and stays while any is slow", () => {
    const began = Date.now();
    const a = start();
    vi.advanceTimersByTime(1_000);
    const b = start();
    vi.advanceTimersByTime(SLOW_AFTER);
    expect(slowState().since).toBe(began);
    a();
    a(); // a second call does nothing
    vi.advanceTimersByTime(SLOW_SHOWN_FOR);
    expect(slowState().since).toBe(began + 1_000);
    b();
    vi.advanceTimersByTime(SLOW_SHOWN_FOR);
    expect(slowState().since).toBeNull();
  });

  it("a request cut at its limit replaces it with «Tiempo de espera agotado», which goes after 10 s or when closed", () => {
    const end = start();
    vi.advanceTimersByTime(30_000);
    end(30_000);
    expect(slowState()).toEqual({ since: null, cut: 30 });
    vi.advanceTimersByTime(CUT_SHOWN_FOR - 1);
    expect(slowState().cut).toBe(30);
    vi.advanceTimersByTime(1);
    expect(slowState().cut).toBeNull();
    const again = start();
    again(30_000);
    dismissCut();
    expect(slowState().cut).toBeNull();
  });

  it("long work says its own progress: a turn, a flow tried or run, the mailbox's check, a request with `live`", () => {
    for (const p of [
      "api/agent/turn",
      "api/agent/answer",
      "api/agent/confirm",
      "api/agent/decline",
      "api/agent/press",
      "api/agent/flows/f_1/test",
      "api/agent/flows/f_1/run",
      "api/agent/automations/a_1/run",
      "api/agent/automations/a_1/ask",
      "api/agent/automations/a_1/runs/r_1/answer",
      "api/agent/models/list/evaluate",
      "api/mail/check",
      "api/mail/review",
      "api/mail/reread",
      "api/mail/propose",
      "api/data/server/measures",
      "api/data/audit/verify",
    ])
      expect(quick(p), p).toBe(false);
    expect(quick("api/agent/pages/p_1", { live: "l_1" })).toBe(false);
    for (const p of [
      "api/v1/home",
      "api/pages/p_1",
      "api/data/types",
      "api/agent/inbox",
      "api/agent/flows/f_1",
      "api/agent/automations/a_1",
      "api/mail",
      "api/data/server",
    ])
      expect(quick(p), p).toBe(true);
  });

  it("a cut is told from a refusal by the time it took, whatever each host's error says", () => {
    expect(wasCut(30_000, 30_000)).toBe(true);
    expect(wasCut(31_500, 30_000)).toBe(true);
    expect(wasCut(29_200, 30_000)).toBe(true);
    expect(wasCut(200, 30_000)).toBe(false);
    expect(wasCut(15_000, 30_000)).toBe(false);
  });
});

describe("the watched transport (task 175)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetSlow();
  });
  afterEach(() => vi.useRealTimers());

  /** A host that answers after `ms`, or fails as the hosts do when they cut or cannot connect. */
  const host = (ms: number, answer: TransportAnswer): Transport => ({
    request: () => new Promise((resolve) => setTimeout(() => resolve(answer), ms)),
  });
  const failed: TransportAnswer = { ok: false, offline: true, message: "aborted" };
  const limit = () => 30_000;

  it("marks an answer cut at the limit, and the client throws TimeoutError, still an offline error", async () => {
    const t = watchTransport(host(30_000, failed), limit);
    const p = t.request("GET", "api/agent/inbox");
    vi.advanceTimersByTime(SLOW_AFTER);
    expect(slowState().since).not.toBeNull();
    await vi.advanceTimersByTimeAsync(30_000);
    const r = await p;
    expect(r).toEqual({ ...failed, timedOut: 30 });
    expect(slowState()).toEqual({ since: null, cut: 30 });
    if (r.ok || !r.offline) throw new Error("not offline");
    const e = offlineError(r);
    expect(e).toBeInstanceOf(TimeoutError);
    expect((e as TimeoutError).seconds).toBe(30);
  });

  it("a chart cut at its limit says «Tiempo de espera agotado», not «Sin conexión»", async () => {
    const cutHost: Transport = {
      request: async () => ({ ok: false, offline: true, message: "aborted", timedOut: 30 }),
    };
    const s = await new ChartRepository(() => new BoniApi(cutHost), new MemoryStore()).load("c_1");
    expect(s.error).toBe("timeout");
    expect(s.offline).toBe(false);
  });

  it("I-51 · a connection that never came is «Sin conexión», however long it took", async () => {
    const message = "failed to connect to boni.example/192.0.2.1 (port 443) after 15000ms";
    const t = watchTransport(host(30_000, { ...failed, message }), limit);
    const p = t.request("GET", "api/v1/home");
    await vi.advanceTimersByTimeAsync(30_000);
    expect(await p).toEqual({ ...failed, message });
    expect(slowState().cut).toBeNull();
  });

  it("a refusal at once stays «Sin conexión», and shows nothing new", async () => {
    const t = watchTransport(host(50, failed), limit);
    const p = t.request("GET", "api/v1/home");
    await vi.advanceTimersByTimeAsync(50);
    expect(await p).toEqual(failed);
    expect(slowState()).toEqual({ since: null, cut: null });
  });

  it("a turn of the conversation never shows the notice, however long it takes", async () => {
    const t = watchTransport(host(60_000, { ok: true, status: 200, body: "{}" }), () => 180_000);
    const p = t.request("POST", "api/agent/turn", { text: "hola" });
    await vi.advanceTimersByTimeAsync(60_000);
    await p;
    expect(slowState()).toEqual({ since: null, cut: null });
  });

  it("a turn cut at its 180 s is said as a cut where it was asked, still with no notice", async () => {
    const t = watchTransport(host(180_000, failed), () => 180_000);
    const p = t.request("POST", "api/agent/turn", { text: "hola" });
    await vi.advanceTimersByTimeAsync(180_000);
    expect(await p).toEqual({ ...failed, timedOut: 180 });
    expect(slowState()).toEqual({ since: null, cut: null });
  });
});
