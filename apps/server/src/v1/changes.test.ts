import { expect, it } from "vitest";
import { openDb } from "../db.ts";
import { V1Service } from "./service.ts";
import { V1Store } from "./store.ts";
import type { MoneySource } from "./storeMoney.ts";

/** What a listening app or widget is told of the money's changes, and what asking costs (A-63, A-15; task 317). */
const START = { print: "a", version: 1, reads: 0, broken: false, money: true };
function service(before: (o: typeof START) => void = () => {}) {
  const o = { ...START };
  before(o);
  const money: MoneySource = {
    movements: () => [],
    debts: () => [],
    categories: () => [],
    people: () => [],
    fingerprint: () => {
      o.reads++;
      if (o.broken) throw new Error("the store is closed");
      return o.print;
    },
    version: () => String(o.version),
  };
  const v1 = new V1Service({
    store: new V1Store(openDb(":memory:")),
    tz: "Europe/Madrid",
    writable: true,
    moneyOf: () => (o.money ? money : null),
    versionOf: () => String(o.version),
  });
  /** Everything it is told; `heard`: of the money. */
  const all: string[] = [];
  const heard: string[] = [];
  const stop = v1.subscribe(1, (what) => {
    all.push(what);
    if (what !== "records") heard.push(what);
  });
  return { v1, o, heard, all, stop };
}

it("the first change after an app starts to listen is told, and each one once", () => {
  const { v1, o, heard } = service();
  o.print = "b";
  o.version = 2;
  v1.checkData();
  v1.checkData();
  expect(heard).toEqual(["data"]);
});

it("with nothing written in the store the money is not read again", () => {
  const { v1, o, heard } = service();
  const { reads } = o;
  for (let i = 0; i < 100; i++) v1.checkData();
  expect(o.reads).toBe(reads);
  // Something else was written: read once, and nothing to tell.
  o.version = 2;
  for (let i = 0; i < 100; i++) v1.checkData();
  expect(o.reads).toBe(reads + 1);
  expect(heard).toEqual([]);
});

it("a change that could not be read is told once it can", () => {
  const { v1, o, heard } = service();
  o.print = "b";
  o.version = 2;
  o.broken = true;
  v1.checkData();
  expect(heard).toEqual([]);
  o.broken = false;
  v1.checkData();
  expect(heard).toEqual(["data"]);
});

it("money that could not be read when an app began to listen is told the first time it can", () => {
  const { v1, o, heard, stop } = service((x) => {
    x.broken = true;
  });
  v1.checkData();
  expect(heard).toEqual([]);
  o.broken = false;
  v1.checkData();
  v1.checkData();
  expect(heard).toEqual(["data"]);
  stop();
});

it("nobody listening, nothing read", () => {
  const { v1, o, stop } = service();
  stop();
  const { reads } = o;
  o.version = 2;
  v1.checkData();
  expect(o.reads).toBe(reads);
});

it("any record that changes is told once, whatever the money says, for «Hoy» in a widget (task 325)", () => {
  const { v1, o, all } = service();
  v1.checkData();
  expect(all).toEqual([]);
  o.version = 2;
  for (let i = 0; i < 10; i++) v1.checkData();
  expect(all).toEqual(["records"]);
  // One that begins to listen later hears of what changes from then on.
  const late: string[] = [];
  v1.subscribe(1, (what) => late.push(what));
  v1.checkData();
  o.version = 3;
  o.print = "b";
  v1.checkData();
  expect(late).toEqual(["records", "data"]);
});

it("an account with no money there hears of its records too (task 325)", () => {
  const { v1, o, all } = service((x) => {
    x.money = false;
  });
  v1.checkData();
  o.version = 2;
  v1.checkData();
  v1.checkData();
  expect(all).toEqual(["records"]);
});
