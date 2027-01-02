import { expect, it } from "vitest";
import type { TurnView } from "./agent.ts";
import { type Talked, talkOf } from "./talk.ts";

/** What the server keeps of a turn, joined with what the device shows (`talk.ts`). */
const turn = (more: Partial<TurnView> = {}): TurnView => ({
  id: "t1",
  request: "apunta leche y pan",
  run: "r1",
  status: "done",
  replies: [],
  pending: null,
  proposals: [],
  notices: [],
  error: null,
  at: 1,
  pointed: [],
  corrected: false,
  ...more,
});

it("D-195 · a conversation read again still says that there is something to choose, and stops when there is not", () => {
  const read = talkOf<Talked>([], [turn({ changed: true, several: true })]);
  expect(read[0]?.result).toMatchObject({ changed: true, several: true });
  // Another window took one back: this one shows the turn already.
  const after = talkOf(read, [turn({ changed: true })]);
  expect(after[0]?.result?.several).toBeUndefined();
  expect(after[0]?.result?.changed).toBe(true);
});
