import { expect, it } from "vitest";
import { openDb } from "../db.ts";
import { V1Service } from "./service.ts";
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
const money: MoneySource = {
  movements: () => [],
  debts: () => [],
  categories: () => ["comida"],
  people: () => [],
  fingerprint: () => "",
};

function service() {
  const written = new Set<string>();
  const o = { broken: false, unread: false, now: Date.UTC(2026, 9, 19, 10) };
  const v1 = new V1Service({
    store: new V1Store(openDb(":memory:")),
    tz: "Europe/Madrid",
    writable: true,
    now: () => o.now,
    moneyOf: () => {
      if (o.unread) throw new Error("the store is closed");
      return money;
    },
    intoBoni: () => {
      if (o.broken) throw new Error("the disk is full");
      written.add("e_1");
      return "e_1";
    },
    outOfBoni: (_account, record) => written.delete(record),
  });
  return { v1, written, o };
}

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
