/**
 * The names of a call's arguments as models really write them (D-192): which one a name with something stuck to it is,
 * and whether an answer came garbled, which is of who served the model and not of the model (`openai.ts`).
 *
 * «whereobject», «equals:boolean», «where”»: some of those who serve Kimi, over and over, whatever the model was told. No name
 * of ours is another's with a type or a sign. Any other word stuck to it may mean something («where_not»), and so may a
 * sign of comparing: those are nobody's.
 */
const STUCK =
  /^([a-z]+?(?:_[a-z]+)*?)[^\w!=<>~≠-]*(?:string|object|integer|number|boolean|array|path|extras|comment)?[^\w!=<>~≠-]*$/i;

/** The name of `names` that `key` is, as it came or with its type or a sign taken off; undefined when it is none. */
export function argNamed(key: string, names: readonly string[]): string | undefined {
  if (names.includes(key)) return key;
  const name = STUCK.exec(key.slice(0, 80))?.[1];
  return name !== undefined && names.includes(name) ? name : undefined;
}

/** Whether a call's arguments came garbled: no JSON, a name with signs in it, or one of its names with a type stuck to it. */
export function garbled(args: unknown, names: readonly string[]): boolean {
  if (args === null || typeof args !== "object" || Array.isArray(args)) return true;
  return Object.keys(args).some(
    (k) => !names.includes(k) && (/\W/.test(k) || argNamed(k, names) !== undefined),
  );
}
