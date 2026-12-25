/**
 * What an assistant sends to a tool of Boni's MCP, held to what the tool says it takes, before anything is done
 * (task 307, D-108): the call is done whole or refused. Until then an argument a tool did not know was left out in
 * silence: `edit` with `text` in place of `new_text` deleted the old text, `query` with `filters` gave everything, a
 * collection made with `fields` had none; and each answered as if it had done what it was asked.
 */

type Args = Record<string, unknown>;
/** The part of a JSON Schema the tools use for an argument. */
interface ArgSchema {
  type?: string | readonly string[];
  items?: { type?: string };
}
interface ToolSchema {
  properties?: Record<string, ArgSchema>;
  required?: readonly string[];
}

const isObj = (x: unknown): x is Args => !!x && typeof x === "object" && !Array.isArray(x);

/** What a value is, as JSON names it. */
const kindOf = (x: unknown): string =>
  x === null ? "null" : Array.isArray(x) ? "array" : typeof x;
const SAID: Record<string, string> = {
  string: "a text",
  number: "a number",
  boolean: "true or false",
  object: "an object",
  array: "a list",
  null: "null",
};
const saidKinds = (kinds: readonly string[]) => kinds.map((k) => SAID[k] ?? k).join(" or ");

/** A number or a yes/no written as a text means only one thing: it is taken as that. Undefined: it is not one. */
function readAs(kinds: readonly string[], x: unknown): unknown {
  if (typeof x !== "string") return undefined;
  if (kinds.includes("number") && /^-?\d+(\.\d+)?$/.test(x.trim())) return Number(x);
  if (kinds.includes("boolean") && (x === "true" || x === "false")) return x === "true";
  return undefined;
}

/** The names an object holds that are not among those it may (`where`: what it is, for the refusal); null: none. */
export function unknownIn(x: Args, known: readonly string[], where: string): string | null {
  const odd = Object.keys(x).filter((k) => !known.includes(k));
  if (!odd.length) return null;
  // The one it may have meant: of those not given, one whose name is part of what was said or has it in its own.
  const meant = odd.flatMap((k) => {
    const like = known.filter((n) => !(n in x) && (n.includes(k) || k.includes(n)));
    return like.length === 1 ? [`"${like[0]}" for "${k.slice(0, 60)}"`] : [];
  });
  return `${where} has no ${odd.map((k) => `"${k.slice(0, 60)}"`).join(", ")}${
    meant.length ? ` (perhaps ${meant.join(", ")})` : ""
  }: it takes ${known.join(", ")}`;
}

/**
 * The call's arguments as its tool reads them, or why they are refused. A null where the tool gives null no meaning is
 * an argument not given. `secret`: a tool that is given one, whose names are not said back (they may hold it).
 */
export function fitArgs(
  tool: string,
  schema: ToolSchema,
  raw: unknown,
  secret = false,
): { args: Args } | { refused: string } {
  const none = "Nothing was done";
  if (raw !== undefined && raw !== null && !isObj(raw))
    return { refused: `arguments: expected an object, not ${SAID[kindOf(raw)]}. ${none}` };
  const known = schema.properties ?? {};
  const names = Object.keys(known);
  const args: Args = {};
  const said = (raw ?? {}) as Args;
  const odd = unknownIn(said, names, tool);
  if (odd)
    return {
      refused: secret
        ? `${tool} takes only ${names.join(", ")}. ${none}`
        : names.length
          ? `${odd}. ${none}`
          : `${tool} takes no arguments. ${none}`,
    };
  for (const [k, x] of Object.entries(said)) {
    const a = known[k] as ArgSchema;
    const kinds = a.type === undefined ? null : [a.type].flat();
    if (x === undefined || (x === null && !kinds?.includes("null"))) continue;
    if (kinds === null || kinds.includes(kindOf(x))) args[k] = x;
    else {
      const read = readAs(kinds, x);
      if (read === undefined)
        return {
          refused: `${k}: expected ${saidKinds(kinds)}, not ${SAID[kindOf(x)]}. ${none}`,
        };
      args[k] = read;
    }
    const each = a.items?.type;
    if (each && Array.isArray(x) && x.some((y) => kindOf(y) !== each))
      return { refused: `${k}: each is ${SAID[each]}. ${none}` };
  }
  const missing = (schema.required ?? []).filter((k) => args[k] === undefined);
  if (missing.length)
    return {
      refused: `${missing.join(", ")}: missing (${tool} needs ${(schema.required ?? []).join(", ")}). ${none}`,
    };
  return { args };
}
