// What stops a proposal from being accepted with its end before its start, whatever wrote it (problem 26).
import type { Json } from "@boni/agent";
import { isPageAsked } from "@boni/automations";
import { endsBeforeStart, WHEN_PARTS, type WhenParts } from "@boni/calendar";
import { rolesOf } from "@boni/entities";
import type { UserStore } from "@boni/store";
import { ACCEPT_RUN, askedRows } from "./automations/proposal.ts";
import { TAKE_OTHER } from "./clashes.ts";
import { lackedBy } from "./intoRecord.ts";
import { FOLLOW } from "./invitationEvents.ts";
import { END_BEFORE_START, whenKeys, whenParts } from "./proposalEdits.ts";

type Values = Readonly<Record<string, unknown>>;
const recordOf = (v: unknown): Values =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Values) : {};

/**
 * Why a proposal cannot be accepted as its arguments would be saved, or null: a record it makes or changes would end
 * before it starts. It is refused, never put right here: the owner corrects it on its card, or discards it. A record
 * that was already so is not its doing: a change of its other fields goes on.
 */
export function acceptProblem(
  store: UserStore,
  tool: string,
  args: Readonly<Record<string, Json>>,
  into: string | null,
  tz: string,
): string | null {
  const creates = (type: unknown, values: Values): boolean => {
    const schema = store.schema();
    const def = Object.values(schema.types).find((t) => t.key === type);
    return !!def && endsBeforeStart(whenParts(whenKeys(schema, def.id), values), tz);
  };
  const updates = (id: unknown, values: Values): boolean => {
    const s = typeof id === "string" ? store.get(id) : null;
    if (!s) return false;
    const schema = store.schema();
    const keys = whenKeys(schema, s.entity.type);
    if (!Object.values(keys).some((k) => values[k] !== undefined)) return false;
    const roles = rolesOf(schema, s.entity.type);
    const now: WhenParts = {};
    for (const part of WHEN_PARTS) {
      const [id, key] = [roles[part], keys[part]];
      if (id && key) now[part] = values[key] !== undefined ? values[key] : s.entity.values[id];
    }
    return endsBeforeStart(now, tz);
  };
  let wrong = false;
  if (into && tool !== ACCEPT_RUN) wrong = updates(into, recordOf(args.values));
  else if (tool === "entities.create") wrong = creates(args.type, recordOf(args.values));
  else if (tool === "entities.update" || tool === TAKE_OTHER || tool === FOLLOW)
    wrong = updates(args.id, recordOf(args.values));
  else if (tool === ACCEPT_RUN && typeof args.run === "string") {
    const all = askedRows(store, args.run);
    const row = args.row === undefined || args.row === null ? null : Number(args.row);
    wrong = (row === null ? all : all.slice(row, row + 1)).some((a) => {
      if (isPageAsked(a)) return false;
      const c = a.change;
      if (c.kind === "trash") return false;
      const fields = { ...c.fields, ...recordOf(args.edits) };
      if (into) return updates(into, lackedBy(store, into, fields) ?? {});
      return c.kind === "create" ? creates(c.collection, fields) : updates(c.row.id, fields);
    });
  }
  return wrong ? END_BEFORE_START : null;
}
