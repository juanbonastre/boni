import { StoreError } from "@boni/store";
import { expect, it } from "vitest";
import { openDb } from "../db.ts";
import { ANY_DEVICE_MS, V1Service } from "./service.ts";
import { V1Store } from "./store.ts";
import type { MoneySource } from "./storeMoney.ts";

/** A capture taken back (its notice's «Deshacer», problem 409), written already or still waiting to be. */
const ACCOUNT = { account: 1, device: "móvil de ejemplo" };
const CAPTURE = {
  action: "expenses.capture",
  client_id: "3f8a4c9e-3b5d-4e1a-9c2f-7d6b5a4e3c21",
  values: { amount: 12.5, account: "efectivo", category: "comida", concept: "Menú" },
  created_at: null,
};
const base: MoneySource = {
  movements: () => [],
  debts: () => [],
  categories: () => ["comida"],
  people: () => [],
  fingerprint: () => "",
};

function service() {
  const written = new Set<string>();
  const o = {
    broken: false,
    unread: false,
    refuses: null as StoreError | null,
    stops: false,
    money: base,
    now: Date.UTC(2026, 9, 19, 10),
  };
  const made: { category: unknown }[] = [];
  const heard: string[] = [];
  const v1 = new V1Service({
    store: new V1Store(openDb(":memory:")),
    tz: "Europe/Madrid",
    writable: true,
    now: () => o.now,
    moneyOf: () => {
      if (o.unread) throw new Error("the store is closed");
      return o.money;
    },
    intoBoni: (_account, movement, _device, id = "e_1") => {
      if (o.broken) throw new Error("the disk is full");
      if (o.refuses) throw o.refuses;
      if (written.has(id)) return id;
      written.add(id);
      made.push({ category: movement.values.category });
      // The record is there and the server goes before it says so.
      if (o.stops) throw new Error("the server stopped");
      return id;
    },
    outOfBoni: (_account, record) => written.delete(record),
  });
  v1.subscribe(ACCOUNT.account, (what) => heard.push(what));
  return { v1, written, made, heard, o };
}
/** The same money with other categories; `renamed`: the names some had. */
const withCategories = (names: string[], renamed: [string, string][] = []): MoneySource => ({
  ...base,
  categories: () => names,
  renamedCategories: (asked) => new Map(renamed.filter(([was]) => asked.includes(was))),
});

it("problem 409 · a capture taken back while it waited to be written is never written", () => {
  const { v1, written, o } = service();
  o.broken = true;
  expect(v1.action(ACCOUNT, CAPTURE).status).toBe("queued");
  expect(v1.undoAction(ACCOUNT, CAPTURE.client_id).status).toBe("ok");
  o.broken = false;
  expect(v1.flushOutbox()).toBe(0);
  expect(written.size).toBe(0);
});

it("a capture told as kept goes on waiting while the money cannot be read, and is written once it can (task 287)", () => {
  const { v1, written, o } = service();
  o.broken = true;
  expect(v1.action(ACCOUNT, CAPTURE).status).toBe("queued");
  o.broken = false;
  o.unread = true;
  expect(v1.flushOutbox()).toBe(0);
  expect(written.size).toBe(0);
  o.unread = false;
  expect(v1.flushOutbox()).toBe(1);
  expect(written.size).toBe(1);
});

it("problem 409 · the time to take it back runs from when it arrived, however late it was sent", () => {
  const { v1, written, o } = service();
  const hoursAgo = new Date(o.now - 5 * 3_600_000).toISOString();
  expect(v1.action(ACCOUNT, { ...CAPTURE, created_at: hoursAgo }).status).toBe("ok");
  expect(written.size).toBe(1);
  o.now += 60_000;
  expect(v1.undoAction(ACCOUNT, CAPTURE.client_id).status).toBe("ok");
  expect(written.size).toBe(0);
  expect(() => v1.undoAction(ACCOUNT, CAPTURE.client_id)).toThrow();
});

it("task 332 · an expense told as kept, its category renamed before it was written, is written under its name now", () => {
  const { v1, made, o } = service();
  o.broken = true;
  expect(v1.action(ACCOUNT, CAPTURE).status).toBe("queued");
  o.broken = false;
  o.money = withCategories(["comer"], [["comida", "comer"]]);
  expect(v1.flushOutbox()).toBe(1);
  expect(made).toEqual([{ category: "comer" }]);
  // The same of one that waited on the device.
  const late = { ...CAPTURE, client_id: "3f8a4c9e-3b5d-4e1a-9c2f-7d6b5a4e3c22" };
  expect(v1.action(ACCOUNT, late).status).toBe("ok");
  expect(made).toHaveLength(2);
});

it("task 332 · an expense told as kept and refused since is given back to its device with why, and corrected it is saved once", () => {
  const { v1, made, written, heard, o } = service();
  o.broken = true;
  v1.action(ACCOUNT, CAPTURE);
  o.broken = false;
  o.money = withCategories(["ocio"]);
  expect(v1.flushOutbox()).toBe(0);
  expect(heard).toContain("captures");
  expect(v1.refused(ACCOUNT)).toEqual([
    {
      request: CAPTURE,
      error: "Revisa los campos marcados",
      field_errors: { category: "Esa categoria no esta en la lista" },
    },
  ]);
  const other = { ...ACCOUNT, device: "portátil de ejemplo" };
  expect(v1.refused(other)).toEqual([]);
  expect(() => v1.undoAction(other, CAPTURE.client_id)).toThrow();
  // Corrected and sent before the device let go of it here: judged by what it says now.
  const corrected = { ...CAPTURE, values: { ...CAPTURE.values, category: "ocio" } };
  expect(v1.action(ACCOUNT, corrected).status).toBe("ok");
  expect(v1.action(ACCOUNT, corrected).status).toBe("ok");
  // The device letting go of the refused one, late: what was saved since is not taken out.
  v1.letGo(ACCOUNT, CAPTURE.client_id);
  expect(v1.action(ACCOUNT, corrected).status).toBe("ok");
  expect(made).toEqual([{ category: "ocio" }]);
  expect(written.size).toBe(1);
  expect(v1.refused(ACCOUNT)).toEqual([]);
});

it("task 332 · a device that takes a refused expense is not given it again; unseen for a day, any device is", () => {
  const { v1, o } = service();
  o.broken = true;
  v1.action(ACCOUNT, CAPTURE);
  o.broken = false;
  o.money = withCategories([]);
  v1.flushOutbox();
  const other = { ...ACCOUNT, device: "portátil de ejemplo" };
  o.now = Date.now() + ANY_DEVICE_MS + 60_000;
  expect(v1.refused(other)).toHaveLength(1);
  v1.letGo(other, CAPTURE.client_id);
  expect(v1.refused(ACCOUNT)).toEqual([]);
});

it("task 332 · what the store refuses for good is said, never tried again every minute; sent again, it is judged again", () => {
  const { v1, made, o } = service();
  o.broken = true;
  v1.action(ACCOUNT, CAPTURE);
  o.broken = false;
  o.refuses = new StoreError("forbidden", "not in this collection");
  expect(v1.flushOutbox()).toBe(0);
  expect(v1.refused(ACCOUNT)[0]?.error).toContain("not in this collection");
  // Answering the app, it is the app's to keep.
  const next = { ...CAPTURE, client_id: "3f8a4c9e-3b5d-4e1a-9c2f-7d6b5a4e3c23" };
  expect(v1.action(ACCOUNT, next).status).toBe("error");
  expect(v1.refused(ACCOUNT)).toHaveLength(1);
  o.refuses = null;
  expect(v1.action(ACCOUNT, next).status).toBe("ok");
  expect(made).toHaveLength(1);
});

it("task 332 · an expense written as the server stopped is not written again when it starts", () => {
  const { v1, made, written, o } = service();
  o.stops = true;
  expect(v1.action(ACCOUNT, CAPTURE).status).toBe("queued");
  o.stops = false;
  expect(v1.flushOutbox()).toBe(1);
  expect(made).toHaveLength(1);
  expect(written.size).toBe(1);
  // Taken back while it still looked as waiting, what was written goes too.
  o.stops = true;
  const next = { ...CAPTURE, client_id: "3f8a4c9e-3b5d-4e1a-9c2f-7d6b5a4e3c24" };
  v1.action(ACCOUNT, next);
  expect(written.size).toBe(2);
  expect(v1.undoAction(ACCOUNT, next.client_id).status).toBe("ok");
  expect(written.size).toBe(1);
});

it("D-119 · an expense undone, or corrected, before it came does not count when it does", () => {
  const { v1, written } = service();
  const id = (n: number) => `3f8a4c9e-3b5d-4e1a-9c2f-7d6b5a4e3c4${n}`;
  const send = (n: number, replaces: string[] = []) =>
    v1.action(ACCOUNT, { ...CAPTURE, client_id: id(n), replaces });
  // «Never had it» is what the app is told, as many times as it asks: its answer may have been lost.
  for (let i = 0; i < 2; i++)
    expect(() => v1.undoAction(ACCOUNT, id(1))).toThrow(
      expect.objectContaining({ message: id(1) }),
    );
  expect(send(1)).toMatchObject({ status: "ok", message: "Deshecho" });
  expect(written.size).toBe(0);
  // The one it corrects comes after it.
  expect(send(3, [id(2)]).status).toBe("ok");
  send(2);
  expect(written.size).toBe(1);
  expect(v1.flushOutbox()).toBe(0);
  expect(v1.refused(ACCOUNT)).toEqual([]);
});

it("task 346 · an expense that corrects one the server may have goes in its place, once, whatever became of that one", () => {
  const { v1, written, o } = service();
  const id = (n: number) => `3f8a4c9e-3b5d-4e1a-9c2f-7d6b5a4e3c3${n}`;
  const send = (n: number, replaces: string[] = []) =>
    v1.action(ACCOUNT, { ...CAPTURE, client_id: id(n), replaces }).status;
  send(1);
  // Written long ago: told that it was not saved, he may correct it any day.
  o.now += 30 * 24 * 3_600_000;
  expect([send(2, [id(1), id(9)]), written.size]).toEqual(["ok", 1]);
  // Sent again, its answer lost: the same one, and it takes out nothing else.
  expect([send(2, [id(1), id(9)]), written.size]).toEqual(["ok", 1]);
  expect(() => v1.undoAction(ACCOUNT, id(1))).toThrow();
  // The first one was still waiting to be written.
  o.broken = true;
  expect(send(3)).toBe("queued");
  o.broken = false;
  expect(send(4, [id(3)])).toBe("ok");
  expect(v1.flushOutbox()).toBe(0);
  expect(written.size).toBe(2);
});
