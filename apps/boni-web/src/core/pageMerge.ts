/**
 * A page changed in two places merged by its blocks' ids (task 209): what this window wrote and what the server has
 * now, each against the version both started from. Optimistic concurrency as an HTTP `If-Match` gives it (the save
 * names its base, the server refuses a stale one), then a three-way merge keyed by id as version control merges
 * lines, with what a block editor adds:
 * - a block changed on one side takes that side; added or removed on one side follows that side;
 * - changed on one side and removed on the other stays, changed (an edit is never lost to a deletion);
 * - its text changed on both: joined when they changed other lines of it (`joinedLines`); on the same ones both texts
 *   stay, this window's in place and the server's as a new block right after (nothing is chosen for the owner); its
 *   settings (a to-do's box, a level, an indent, a place in a row) merge key by key, and on a key changed on both this
 *   window's wins;
 * - the order is this window's, unless only the server moved blocks; a block only one side has goes after the block
 *   it follows there. Blocks are a flat list (an indent is a setting), so there is no tree to reconcile;
 * - two pages the server takes make one it takes (it would refuse the merge for ever, and no block could say why): a
 *   block whose settings do not fit together (a to-do ticked there, made a bullet here) is this window's whole, the
 *   server's text after it; a control removed on one side and named on the other comes back; a row of the grid that
 *   does not add up is laid out as this window has it.
 * The page's name, icon and settings merge as a block's settings do.
 */
import {
  controlsOfBlock,
  PAGE_LIMITS,
  type PageBlock,
  type PageSpec,
  pageErrors,
  refOf,
  refTo,
  textLimit,
} from "@boni/views";

export interface PageSide {
  title: string;
  icon: string;
  spec: PageSpec;
}

/** A block as the merge reads it: its id and its keys, whichever its kind. */
type Block = Record<string, unknown> & { id: string };

/** JSON with its keys in order: the same block written by two windows compares equal. */
function canon(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canon).join(",")}]`;
  if (v && typeof v === "object")
    return `{${Object.keys(v)
      .sort()
      .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${canon((v as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  return JSON.stringify(v);
}
export const same = (a: unknown, b: unknown) => canon(a) === canon(b);

/** Key by key: what changed on one side; on both, this window's. */
function mergeKeys<T extends Record<string, unknown>>(base: T, local: T, server: T): T {
  const out: Record<string, unknown> = {};
  for (const k of new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(server)])) {
    const v = same(local[k], base[k]) ? server[k] : local[k];
    if (v !== undefined) out[k] = v;
  }
  return out as T;
}

/**
 * A text changed on both sides, joined by its lines: null when they changed the same ones. What the assistant adds at
 * the end of a note is one more line of its last paragraph, and with that paragraph being written here it stayed twice
 * (task 267). Lines both added at the same place are this window's and then the server's, those they share once.
 */
export function joinedLines(base: string, local: string, server: string): string | null {
  const from = base.split("\n");
  /** The lines of the base a side changed, `[start, end)`, and what it has there. */
  const change = (text: string) => {
    const now = text.split("\n");
    const most = Math.min(from.length, now.length);
    let s = 0;
    while (s < most && from[s] === now[s]) s++;
    let e = 0;
    while (e < most - s && from[from.length - 1 - e] === now[now.length - 1 - e]) e++;
    return { start: s, end: from.length - e, lines: now.slice(s, now.length - e) };
  };
  const [l, s] = [change(local), change(server)];
  if (l.start < s.end && s.start < l.end) return null;
  const inside = (x: typeof l, y: typeof l) => y.start < x.start && x.start < y.end;
  if (inside(l, s) || inside(s, l)) return null;
  if (l.start === s.start && l.end === s.end) {
    // Added by both in the same place: the lines they start and end with alike are there once.
    const [a, b] = [l.lines, s.lines];
    const most = Math.min(a.length, b.length);
    let p = 0;
    while (p < most && a[p] === b[p]) p++;
    let q = 0;
    while (q < most - p && a[a.length - 1 - q] === b[b.length - 1 - q]) q++;
    l.lines = a.slice(0, a.length - q);
    s.lines = b.slice(p);
  }
  const last = l.start > s.start || (l.start === s.start && l.end > s.end) ? l : s;
  const first = last === l ? s : l;
  return [
    ...from.slice(0, first.start),
    ...first.lines,
    ...from.slice(first.end, last.start),
    ...last.lines,
    ...from.slice(last.end),
  ].join("\n");
}

/** Whether the blocks both sides kept are in another order than the base's. */
function moved(base: string[], side: string[]): boolean {
  const kept = new Set(side);
  const a = base.filter((id) => kept.has(id));
  const has = new Set(base);
  const b = side.filter((id) => has.has(id));
  return a.join("\n") !== b.join("\n");
}

const asPage = (b: Block) => b as unknown as PageBlock;

/** A block out of its row: the whole width. */
function noPlace({ at: _at, ...b }: Block): Block {
  return b as Block;
}

/**
 * Whether the server takes these blocks, their limits apart: a page past one is held and says where it is
 * (core/pageSend.ts), never a reason to leave a text out.
 */
const wellFormed = (blocks: readonly Block[]) =>
  pageErrors({
    version: 1,
    blocks: blocks.slice(0, PAGE_LIMITS.blocks).map((b) => ({
      ...b,
      ...(typeof b.text === "string" ? { text: "" } : {}),
      ...(typeof b.label === "string" ? { label: b.label.slice(0, PAGE_LIMITS.label) } : {}),
    })),
  }).length === 0;

/** Whether a block stands by itself, with the controls it may name. */
const fits = (b: Block, controls: ReadonlyMap<string, Block>) =>
  wellFormed([noPlace(b), ...[...controls.values()].filter((c) => c.id !== b.id).map(noPlace)]);

/**
 * Joined blocks the server would refuse, mended: `L` and `S`, each side's blocks (each side alone it takes), and
 * `named`, the controls of either.
 */
function repaired(
  blocks: readonly Block[],
  L: ReadonlyMap<string, Block>,
  S: ReadonlyMap<string, Block>,
  named: ReadonlyMap<string, Block>,
  newId: () => string,
): Block[] {
  // A control that is of another kind on each side: as this window has it, for the blocks here that name it.
  const mine = (b: Block) => {
    const l = L.get(b.id);
    return b.type === "control" && l?.type === "control" ? l : b;
  };
  const controls = new Map(blocks.filter((b) => b.type === "control").map((b) => [b.id, mine(b)]));
  /** The controls here no longer as a block that names them needs: beside what is there, by the id they had. */
  const again = new Map<string, Block>();
  const whole = blocks.flatMap((b) => {
    const ok = [mine(b), L.get(b.id)].find((x) => x && fits(x, controls));
    if (ok) return [{ ...noPlace(ok), ...(b.at ? { at: b.at } : {}) }];
    const added: Block[] = [];
    for (const id of controlsOfBlock(asPage(b), [...named.values()].map(asPage))) {
      // Of another kind here (the server's block needs the server's), or a control on one side only.
      const c = controls.has(id) ? S.get(id) : named.get(id);
      if (again.has(id) || c?.type !== "control" || same(c, controls.get(id))) continue;
      again.set(id, { ...noPlace(c), id: newId() });
      added.push(again.get(id) as Block);
    }
    // Named as `$<id>`, and in a table's rule as `from`.
    const renamed = JSON.parse(JSON.stringify(b), (key, v) => {
      const c = typeof v === "string" && again.get(key === "from" ? v : (refOf(v) ?? ""));
      return c ? (key === "from" ? c.id : refTo(c.id)) : v;
    });
    return [...added, renamed as Block];
  });
  // A row's columns that do not add up: its blocks where this window has them, the rest the whole width.
  const row = (b: Block) => (b.at as { row?: string } | undefined)?.row;
  const placed = (list: readonly Block[]) =>
    wellFormed(list.filter(row).map((b) => ({ id: b.id, type: "divider", at: b.at })));
  const here = (b: Block): Block => {
    const at = L.get(b.id)?.at;
    return at ? { ...b, at } : noPlace(b);
  };
  const bad = new Set(whole.map(row).filter((r) => !placed(whole.filter((b) => row(b) === r))));
  const laid = whole.map((b) => (bad.has(row(b)) ? here(b) : b));
  // Moved into a row that the server filled: every row as this window has it.
  return placed(laid) ? laid : whole.map(here);
}

/**
 * The merged page, and whether it holds anything of the server's that this window did not have (a notice says so).
 * `newId` names the block that keeps the server's text when both changed one.
 */
export function mergePages(
  base: PageSide,
  local: PageSide,
  server: PageSide,
  newId: () => string,
): { page: PageSide; merged: boolean } {
  const byId = (s: PageSpec) => new Map(s.blocks.map((b) => [b.id, b as unknown as Block]));
  const B = byId(base.spec);
  const L = byId(local.spec);
  const S = byId(server.spec);
  const kept = new Map<string, Block>();
  /** The server's text of a block whose text both changed: shown right after this window's. */
  const copies = new Map<string, Block>();
  /** The controls of either side: what a block's settings may name. */
  const named = new Map([...S, ...L].filter(([, x]) => x.type === "control"));
  for (const id of new Set([...L.keys(), ...S.keys(), ...B.keys()])) {
    const b = B.get(id);
    const l = L.get(id);
    const s = S.get(id);
    if (l && s) {
      const ref = b ?? ({} as Block);
      if (same(l, s) || same(s, ref)) kept.set(id, l);
      else if (same(l, ref)) kept.set(id, s);
      else {
        const joined = mergeKeys(ref, l, s);
        const lines =
          typeof ref.text === "string" && typeof l.text === "string" && typeof s.text === "string"
            ? joinedLines(ref.text, l.text, s.text)
            : null;
        // Too long for one block, the page would not be saved: both texts stay, each in its own.
        const text = lines && lines.length > (textLimit(joined.type) ?? Infinity) ? null : lines;
        const mine = fits(joined, named) ? { ...joined, ...(text === null ? {} : { text }) } : l;
        kept.set(id, mine);
        // Written there too, and not in the block as it stays.
        const written = typeof s.text === "string" && s.text !== ref.text && s.text !== mine.text;
        if (written && (mine === l || text === null))
          copies.set(id, { ...noPlace(s), id: newId() });
      }
    } else if (l) {
      // Removed on the server: it goes unless it was changed here (or is new here).
      if (!b || !same(l, b)) kept.set(id, l);
    } else if (s) {
      if (!b || !same(s, b)) kept.set(id, s);
    }
  }
  // A control one side removed and a block that stays names comes back.
  for (const x of [...kept.values()])
    for (const id of controlsOfBlock(asPage(x), [...named.values()].map(asPage)))
      if (!kept.has(id)) kept.set(id, named.get(id) as Block);
  // The order: this window's, unless only the server moved blocks.
  const baseOrder = base.spec.blocks.map((b) => b.id);
  const localOrder = local.spec.blocks.map((b) => b.id);
  const serverOrder = server.spec.blocks.map((b) => b.id);
  const [first, second] =
    moved(baseOrder, serverOrder) && !moved(baseOrder, localOrder)
      ? [serverOrder, localOrder]
      : [localOrder, serverOrder];
  const order = first.filter((id) => kept.has(id));
  // What only the other side has goes after the block it follows there (first when it follows none).
  second.forEach((id, i) => {
    if (!kept.has(id) || order.includes(id)) return;
    let at = 0;
    for (let j = i - 1; j >= 0; j--) {
      const k = order.indexOf(second[j] as string);
      if (k >= 0) {
        at = k + 1;
        break;
      }
    }
    order.splice(at, 0, id);
  });
  const joined = order.flatMap((id) => {
    const copy = copies.get(id);
    return [kept.get(id) as Block, ...(copy ? [copy] : [])];
  });
  const blocks = (wellFormed(joined) ? joined : repaired(joined, L, S, named, newId)).map(asPage);
  const { blocks: _lb, ...localRest } = local.spec;
  const { blocks: _bb, ...baseRest } = base.spec;
  const { blocks: _sb, ...serverRest } = server.spec;
  const head = mergeKeys(
    { title: base.title.trim(), icon: base.icon, ...baseRest } as Record<string, unknown>,
    { title: local.title.trim(), icon: local.icon, ...localRest } as Record<string, unknown>,
    { title: server.title.trim(), icon: server.icon, ...serverRest } as Record<string, unknown>,
  );
  const { title, icon, ...specRest } = head as { title: string; icon: string };
  // The name as it is being typed here (a space at its end) when it is this window's: the server keeps it trimmed.
  const page = {
    title: title === local.title.trim() ? local.title : title,
    icon,
    spec: { ...specRest, version: 1, blocks } as PageSpec,
  };
  // Against what this window has of it alone: a page as the app holds it has more (its id, place, version).
  return { page, merged: !same(page, side(local)) };
}

/** A page's name, icon and settings alone: what two windows write and the merge reads. */
export const side = (p: PageSide): PageSide => ({ title: p.title, icon: p.icon, spec: p.spec });

/** What of a page a save carried. */
type Carried = { title?: string; icon?: string; spec?: PageSpec };
const CARRIED = ["title", "icon", "spec"] as const;

/** A short hash of a text (FNV-1a in two lanes): a save is known again by it, not kept whole. */
function hash(s: string): string {
  let a = 0x811c9dc5;
  let b = 0x9747b28c;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x5bd1e995);
  }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}

/** A field's mark: its name and a hash of its value as the server keeps it (the name trimmed). */
const fieldMark = (k: (typeof CARRIED)[number], v: unknown) =>
  `${k}:${hash(canon(typeof v === "string" ? v.trim() : v))}`;

/** A block's mark in a save: what it held there. One the save no longer had: its id after a «-». */
const blockMark = (b: PageBlock) => `b:${b.id}:${hash(canon(b))}`;
const cutMark = (id: string) => `-:${id}`;
/** The most blocks a save's mark names: a page changed whole is known by its field's mark alone. */
const BLOCKS_MARKED = 200;

/**
 * The mark of a save that left (task 209): each field it carried with a hash of its value and, made on `from`, each
 * block it changed there (task 267). Kept with the page's write until an answer says what became of it, so a refusal
 * for being stale can tell what this window wrote and the server took (its answer lost) from a change made elsewhere
 * (`landed`).
 */
export function pageMark(patch: Carried, from?: PageSpec): string {
  const marks: string[] = CARRIED.filter((k) => patch[k] !== undefined).map((k) =>
    fieldMark(k, patch[k]),
  );
  if (patch.spec && from) {
    const had = new Map(from.blocks.map((b) => [b.id, b]));
    const has = new Set(patch.spec.blocks.map((b) => b.id));
    const blocks = [
      ...patch.spec.blocks.filter((b) => !same(b, had.get(b.id))).map(blockMark),
      ...from.blocks.filter((b) => !has.has(b.id)).map((b) => cutMark(b.id)),
    ];
    if (blocks.length <= BLOCKS_MARKED) marks.push(...blocks);
  }
  return marks.join(" ");
}

/**
 * What both sides started from, when the server's page `now` holds saves of this window whose answer was lost to a
 * timeout or a window closed (`sent`: their marks): the fields those saves carried and `now` still holds are as the
 * server has them, the rest as in `base`. Merged against `base` alone, that text would be there twice, as this
 * window's and as «the server's»; taken as a whole page of its own, what another device changed in the other fields
 * would be written over. The same as an HTTP client resending after a lost answer under `If-Match`: it asks whether
 * the current state is its own write before treating it as someone else's. Of a page that another device changed
 * since too, the same block by block (task 267): one that `now` has as it was sent is this window's, and one the save
 * no longer had and is not there is no longer what both started from, so bringing it back here (Undo) keeps it.
 */
export function landed(base: PageSide, now: PageSide, sent: readonly string[]): PageSide {
  const marks = new Set(sent.flatMap((m) => m.split(" ")));
  const took = CARRIED.filter((k) => marks.has(fieldMark(k, now[k])));
  const out = { ...side(base), ...Object.fromEntries(took.map((k) => [k, now[k]])) };
  if (took.includes("spec") || !marks.size) return out;
  const there = new Map(now.spec.blocks.map((b) => [b.id, b]));
  const had = new Set(base.spec.blocks.map((b) => b.id));
  const mine = (b: PageBlock | undefined): b is PageBlock => !!b && marks.has(blockMark(b));
  const blocks = base.spec.blocks.flatMap((b) => {
    const s = there.get(b.id);
    if (!s) return marks.has(cutMark(b.id)) ? [] : [b];
    return [mine(s) ? s : b];
  });
  now.spec.blocks.forEach((b, i) => {
    if (had.has(b.id) || !mine(b)) return;
    const before = now.spec.blocks.slice(0, i).findLast((x) => blocks.some((y) => y.id === x.id));
    blocks.splice(before ? blocks.findIndex((x) => x.id === before.id) + 1 : 0, 0, b);
  });
  return { ...out, spec: { ...out.spec, blocks } };
}
