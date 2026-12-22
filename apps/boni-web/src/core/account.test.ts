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
