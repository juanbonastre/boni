/** (test) What was typed and not sent, put aside for its account (task 221, problems 119 and 230). */
import { expect, test } from "vitest";
import { ASIDE_FILE, putAside, takeAside } from "./account.ts";
import type { QueuedAction } from "./queue.ts";
import { MemoryStore } from "./storage.ts";

const queued = (client_id: string) => ({ request: { client_id } }) as QueuedAction;

test("problem 119 · what an account left unsent is given back to it alone, once, whoever came in between", async () => {
  const store = new MemoryStore();
  await putAside(store, "elena", { drafts: {}, longNotes: { r1: "Larga" }, queue: [queued("c1")] });
  // Another tab of hers leaves at the same moment, with the same queue.
  await putAside(store, "elena", {
    drafts: {},
    longNotes: { r2: "Otra" },
    queue: [queued("c1"), queued("c2")],
  });
  expect(await takeAside(store, "marta")).toBeNull();
  await putAside(store, "marta", { drafts: {}, longNotes: { r9: "De Marta" }, queue: [] });
  const mine = await takeAside(store, "elena");
  expect(mine?.longNotes).toEqual({ r1: "Larga", r2: "Otra" });
  expect(mine?.queue.map((q) => q.request.client_id)).toEqual(["c1", "c2"]);
  expect(await takeAside(store, "elena")).toBeNull();
  expect((await takeAside(store, "marta"))?.longNotes).toEqual({ r9: "De Marta" });
  expect(await store.read(ASIDE_FILE)).toBeNull();
});

test("A-61 · what two tabs left in one bar is there once each, with what was pointed at, after the message that came back (task 328)", async () => {
  const store = new MemoryStore();
  const row = (id: string) => ({ ref: { kind: "row" as const, id }, title: id });
  const none = { longNotes: {}, queue: [] };
  const bar = (text: string, ...rows: string[]) => ({
    ...none,
    drafts: { c: { text, pointed: rows.map(row) } },
  });
  const left = async (...tabs: ReturnType<typeof bar>[]) => {
    for (const x of tabs) await putAside(store, "elena", x);
    const back = { conversation: "c", request: "primero", pointed: [] };
    await putAside(store, "elena", { ...none, drafts: {} }, [back]);
    const c = (await takeAside(store, "elena"))?.drafts.c;
    return [c?.text, ...(c?.pointed.map((p) => p.title) ?? [])];
  };
  expect(await left(bar("sí"), bar("sí, y leche"))).toEqual(["primero\nsí\nsí, y leche"]);
  expect(await left(bar("sí", "r1"), bar("sí", "r1", "r2"))).toEqual(["primero\nsí", "r1", "r2"]);
  expect(await left(bar("", "r1"), bar("pan"))).toEqual(["primero\npan", "r1"]);
  expect(await left(bar("pan\nleche"), bar("leche"))).toEqual(["primero\npan\nleche"]);
});
