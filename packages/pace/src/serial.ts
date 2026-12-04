// The serial pass's setup (T-23, task 199): a test marked `TIMED` must check a bound with `under`, or it holds the
// serial pass, the slowest part of `make check`, for nothing. `suite()` loads it only when `BONI_TESTS=timed`.
import { afterEach, beforeEach } from "vitest";
import { boundsChecked, idleTimed } from "./index.ts";

let before = 0;
beforeEach(() => {
  before = boundsChecked();
});
afterEach((ctx) => {
  const idle = idleTimed(ctx.task.tags ?? [], ctx.task.result?.state === "fail", [
    before,
    boundsChecked(),
  ]);
  if (idle) throw new Error(idle);
});
