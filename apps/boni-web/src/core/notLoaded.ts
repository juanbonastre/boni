/** Why something a screen shows could not be read from the server (task 220), for the words that stand in its place. */
import { NotHereError, OfflineError, TimeoutError } from "./api.ts";

export type NotLoaded =
  /** The server cannot be reached; `slow`, it did not answer in `n` seconds (I-44: that is not «Sin conexión»). */
  | { why: "offline" }
  /** Nor is it in this device's copy (DT-46). */
  | { why: "not-here" }
  | { why: "slow"; n: number }
  | { why: "error" };

export const failedOf = (e: unknown): NotLoaded =>
  e instanceof TimeoutError
    ? { why: "slow", n: e.seconds }
    : e instanceof NotHereError
      ? { why: "not-here" }
      : e instanceof OfflineError
        ? { why: "offline" }
        : { why: "error" };

/** The same, for a screen that has its own words for what the server refused: null then. */
export function outOfReach(e: unknown): NotLoaded | null {
  const f = failedOf(e);
  return f.why === "error" ? null : f;
}
