// Boni's own action over what failed (task 355, A-53): what stopped working these days and what the server measured then, for «¿por qué falló a las 16:32?», in his chat and for an assistant.
import {
  codeLabel,
  leaf,
  list,
  plain,
  rec,
  ToolError,
  type ToolRegistry,
  type Val,
} from "@boni/agent";
import type { failureFacts } from "./failures.ts";

/** The action's name: the planner is not offered it while nothing has failed (agent.ts `idle`). */
export const FAILURES = "server.failures";
/** What the server gives it (`ToolDef.service` "failures"): the account's failures of a day or a time. */
export interface FailuresService {
  failures: FailuresOf;
}
export type FailuresOf = (
  day: string | null,
  time: string | null,
) => ReturnType<typeof failureFacts>;
const serviceOf = (s: unknown): FailuresService => {
  if (!s || typeof s !== "object" || !("failures" in s)) throw new ToolError("not-available");
  return s as FailuresService;
};
const textOf = (v: Val | undefined): string | null => {
  const x = v ? plain(v) : null;
  if (x === null || x === "") return null;
  if (typeof x !== "string") throw new ToolError("bad-argument");
  return x;
};
const code = codeLabel("failures");

export function withFailureActions(r: ToolRegistry): ToolRegistry {
  r.register({
    name: FAILURES,
    icon: "TriangleAlert",
    effect: "read",
    area: "boni",
    service: "failures",
    title: "Ver qué falló",
    describe:
      "What stopped working of what Boni does alone (mail, external calendars, models, the daily copy, the phone's notices, automations on a schedule) in the last 14 days, the newest first, for «¿por qué falló…?» or a notice «Ha dejado de funcionar»: failures, each with what, why (sure: false: not known for certain), from, until, state, told (when he was told), slowest_write_ms and server_held_ms (the server itself was slow then: it may be why)",
    args: {
      day: { role: "value", describe: "only those of this day (YYYY-MM-DD)" },
      time: {
        role: "value",
        describe: "only what was failing at this time (HH:MM); without day, the last time it was",
      },
    },
    run(c, a) {
      const out = serviceOf(c.service).failures(textOf(a.day), textOf(a.time));
      return rec(
        {
          kept_since: leaf(out.kept_since, code),
          more: leaf(out.more, code),
          failures: list(
            out.failures.map((f) =>
              rec(
                Object.fromEntries(Object.entries(f).map(([k, v]) => [k, leaf(v as never, code)])),
                code,
              ),
            ),
            code,
          ),
        },
        code,
      );
    },
  });
  return r;
}
