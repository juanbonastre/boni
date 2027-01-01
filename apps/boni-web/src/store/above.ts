/**
 * The few calls that go from a low part of the store to one above it: the connection tells the captures that the server
 * is back, and the captures need the connection. An import both ways would tie the whole store into one circle (T-30),
 * so the low part calls through here and the high one puts its function here as it loads. Nothing calls them before the
 * whole store is loaded; above.test.ts checks that each is there.
 */

import type { onChanged } from "./accounts.ts";
import type { cameBack } from "./captures.ts";
import type { sendUnsent } from "./catchUp.ts";
import type { madeHere } from "./kept.ts";
import type { copyReadAgain, rowArrived, rowCame, screenAgain } from "./rows.ts";
import type { dropArrived } from "./sending.ts";
import type { loadDataTypes } from "./views.ts";

export const notYet = (): never => {
  throw new Error("Asked of the store before it was loaded whole.");
};
export const above: {
  cameBack: typeof cameBack;
  onChanged: typeof onChanged;
  loadDataTypes: typeof loadDataTypes;
  madeHere: Pick<typeof madeHere, "wrote" | "own">;
  copyReadAgain: typeof copyReadAgain;
  screenAgain: typeof screenAgain;
  rowArrived: typeof rowArrived;
  dropArrived: typeof dropArrived;
  sendUnsent: typeof sendUnsent;
  rowCame: typeof rowCame;
} = {
  cameBack: notYet,
  onChanged: notYet,
  loadDataTypes: notYet,
  madeHere: { wrote: notYet, own: notYet },
  copyReadAgain: notYet,
  screenAgain: notYet,
  rowArrived: notYet,
  dropArrived: notYet,
  sendUnsent: notYet,
  rowCame: notYet,
};
