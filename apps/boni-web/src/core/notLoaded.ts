/** Why something a screen shows could not be read from the server (task 220), for the words that stand in its place. */
import { OfflineError, TimeoutError } from "./api.ts";

export type NotLoaded =
  /** The server cannot be reached; `slow`, it did not answer in `n` seconds (I-44: that is not «Sin conexión»). */
  { why: "offline" } | { why: "slow"; n: number } | { why: "error" };

export const failedOf = (e: unknown): NotLoaded =>
  e instanceof TimeoutError
    ? { why: "slow", n: e.seconds }
    : e instanceof OfflineError
      ? { why: "offline" }
      : { why: "error" };
