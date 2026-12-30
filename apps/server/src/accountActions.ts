/**
 * What the owner asks of his whole account in the conversation, without naming a collection (docs/sistema.md §4.7, D-111):
 * what falls on some days, what changed lately and what a page says that is not open. An assistant had them by the MCP
 * (`timeline`, `recent_changes`) and Boni's own chat did not. They only read, and only what a model reads whole; and only
 * in his own turn (`wide`, P30): what runs by itself names the collections it reads.
 */
import {
  codeLabel,
  entityVal,
  leaf,
  list,
  plain,
  type ReadStore,
  readStore,
  readWhole,
  rec,
  ToolError,
  type ToolRegistry,
  typeByKey,
  type Val,
} from "@boni/agent";
import { isoToDay, MS_DAY, todayIn } from "@boni/calendar";
import { branch, join, type Label, rolesOf, type TypeDef } from "@boni/entities";
import type { RecentOp, StoredEntity, UserStore } from "@boni/store";
import { type Dated, datedRecords, MAX_DATED_DAYS } from "./observations/timeline.ts";
import { changeFacts } from "./origin.ts";

/** What the server gives these actions for a run (`ToolDef.service` "account"). */
export interface AccountService {
  store: UserStore;
  tz: string;
  now: () => number;
  mailAccount: string | null;
  /** What his calendars hold between two days, the repeated ones on each of theirs; none when there are no calendars. */
  calendars?: ((from: number, to: number) => Promise<Dated[]>) | undefined;
  /** A page as the screen says it, from one of its blocks on (screen.ts `pageRead`); null: none the models may read. */
  page: (page: string, from: number) => Val | null;
}
const serviceOf = (s: unknown): AccountService => {
  if (!s || typeof s !== "object" || !("calendars" in s) || !("page" in s))
    throw new ToolError("not-available");
  return s as AccountService;
};

const code = codeLabel("account");
/** The operations looked at for the latest changes, and how many records are read at once among them. */
const MOST_OPS = 2000;
const AT_ONCE = 200;

const count = (v: Val | undefined, def: number, max: number): number => {
  if (!v) return def;
  const x = plain(v);
  if (typeof x !== "number" || !Number.isInteger(x) || x < 1) throw new ToolError("bad-limit");
  return Math.min(x, max);
};
const dayOf = (v: Val | undefined, today: number): number | null => {
  const x = v ? plain(v) : null;
  if (x === "today") return today;
  return typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x) ? isoToDay(x) : null;
};

/** Which record it is: its id and its collection's key, so a list of them opens each, its title and its collection's name. */
function named(s: StoredEntity, def: TypeDef): Record<string, Val> {
  const v = entityVal(s, def);
  if (v.t !== "rec") return {};
  const key = def.fields.find((f) => f.id === def.titleField)?.key;
  const title = key ? v.fields[key] : undefined;
  return {
    id: v.fields.id as Val,
    type: v.fields.type as Val,
    ...(title ? { title } : {}),
    collection: leaf(def.name, def.label),
  };
}

/** The label of the days a record is on: of every field that says when it is. */
const whenLabel = (s: StoredEntity, def: TypeDef, roles: Readonly<Record<string, string>>): Label =>
  join(
    code,
    ...Object.values(roles).flatMap((f) =>
      f !== def.titleField && s.labels[f] ? [s.labels[f] as Label] : [],
    ),
  );

/** The collections of the owner's: not Boni's own records, but his pages, which he writes too. */
const his = (def: TypeDef | undefined): def is TypeDef =>
  !!def && (!def.system || def.id === "page");

const WHAT: Readonly<Record<RecentOp["kind"], string | null>> = {
  create: "made",
  update: "changed",
  delete: "deleted",
  restore: "restored",
  schema: null,
  purge: null,
};

/** The latest changes of the log, one for each record each run or person touched, newest first. */
function changes(
  s: AccountService,
  ro: ReadStore,
  o: { type: string | null; since: number; limit: number },
): Val[] {
  const types = s.store.schema().types;
  const inside = o.type ? new Set(branch(s.store.schema(), o.type)) : null;
  const seen = new Map<string, { op: RecentOp; made: boolean }>();
  for (const op of s.store.recentOps(MOST_OPS)) {
    if (op.at < o.since) break;
    if (!WHAT[op.kind]) continue;
    const key = `${op.target} ${op.run ?? op.by}`;
    const had = seen.get(key);
    // What made it and then wrote it is one change: it was made.
    if (had) had.made ||= op.kind === "create";
    else seen.set(key, { op, made: op.kind === "create" });
  }
  const found = [...seen.values()];
  const out: Val[] = [];
  for (let i = 0; i < found.length && out.length < o.limit; i += AT_ONCE) {
    const part = found.slice(i, i + AT_ONCE);
    const rows = ro.getMany(part.map((x) => x.op.target));
    for (const [n, { op, made }] of part.entries()) {
      const row = rows[n];
      const def = row ? types[row.entity.type] : undefined;
      if (!row || !his(def) || (inside && !inside.has(def.id))) continue;
      // Only known to exist: what happened to it is not said either.
      if (Object.values(row.labels).some((l) => l.noModel)) continue;
      if (out.length >= o.limit) break;
      const by = changeFacts(s.store, op, { mailAccount: s.mailAccount });
      out.push(
        rec(
          {
            ...named(row, def),
            at: leaf(new Date(op.at).toISOString(), code),
            change: leaf(made && op.kind === "update" ? "made" : (WHAT[op.kind] as string), code),
            by: leaf(by.by, code),
            // A package's automation has its name from who made it; an assistant gives its own.
            who: by.flow
              ? leaf(by.flow.name, by.flow.outside ? outside : code)
              : leaf(by.device, by.by === "assistant" ? outside : code),
            undone: leaf(op.undoes !== null, code),
          },
          code,
        ),
      );
    }
  }
  return out;
}
const outside: Label = { ...code, integrity: "external" };

export function withAccountActions(r: ToolRegistry): ToolRegistry {
  r.register({
    name: "entities.dated",
    icon: "CalendarDays",
    effect: "read",
    area: "data",
    service: "account",
    wide: true,
    title: "Ver unos días",
    describe: `What is dated between two days (at most ${MAX_DATED_DAYS}), of every collection at once and in order: events, a repeated one on each of its days, tasks, movements… Each with id, type, title, collection (its name), start and end (a day, or a day and time in his zone). Not his calendars from outside Boni (a subscribed one): say so if he asks for one`,
    args: {
      from: { role: "value", required: true, describe: '"YYYY-MM-DD" or "today"' },
      to: { role: "value", describe: "the last day, included (default: that one day)" },
      type: { role: "type", describe: "only of this type" },
      limit: { role: "limit", describe: "at most this many (default 100, max 300)" },
    },
    async run(c, a) {
      const s = serviceOf(c.service);
      const today = todayIn(s.tz, s.now());
      const from = dayOf(a.from, today);
      const to = a.to ? dayOf(a.to, today) : from;
      if (from === null || to === null || to < from) throw new ToolError("bad-days");
      if (to - from >= MAX_DATED_DAYS) throw new ToolError("too-many-days");
      const ro = readStore(s.store, s.now, s.tz);
      const only = a.type ? typeByKey(ro, String(plain(a.type))) : null;
      const schema = s.store.schema();
      const inside = only ? new Set(branch(schema, only.id)) : null;
      const found = await datedRecords(
        {
          base: s.store,
          store: s.store,
          whole: readWhole(s.store, s.now, s.tz),
          types: Object.values(ro.schema().types).filter((t) => !t.system && !t.archived),
          calendars: s.calendars,
          tz: s.tz,
        },
        from,
        to,
      );
      const out: Val[] = [];
      const read: Label[] = [];
      const most = count(a.limit, 100, 300);
      for (const { d, s: row } of found) {
        const def = schema.types[row.entity.type];
        if (!def || (inside && !inside.has(def.id))) continue;
        const when = whenLabel(row, def, rolesOf(schema, def.id) as Record<string, string>);
        // Which ones are there says when each is.
        read.push(when);
        if (out.length < most)
          out.push(
            rec({ ...named(row, def), start: leaf(d.start, when), end: leaf(d.end, when) }, code),
          );
      }
      return list(out, read.length ? join(code, ...read) : code);
    },
  });
  r.register({
    name: "entities.changes",
    icon: "History",
    effect: "read",
    area: "data",
    service: "account",
    wide: true,
    title: "Ver qué ha cambiado",
    describe:
      "What was made, changed or deleted lately, newest first, of every collection and the pages: each with id, type, title, collection (its name), at, change (made, changed, deleted, restored), undone, and who did it (who: the automation's, the assistant's or the device's name; when null say by in words: user is the owner, chat this conversation, boni Boni on its own; never show by's code)",
    args: {
      days: { role: "limit", describe: "only of the last this many days (1 to 30)" },
      type: { role: "type", describe: "only of this type" },
      limit: { role: "limit", describe: "at most this many (default 30, max 100)" },
    },
    run(c, a) {
      const s = serviceOf(c.service);
      const ro = readStore(s.store, s.now, s.tz);
      const type = a.type ? typeByKey(ro, String(plain(a.type))).id : null;
      const since = a.days ? s.now() - count(a.days, 1, 30) * MS_DAY : 0;
      return list(changes(s, ro, { type, since, limit: count(a.limit, 30, 100) }), code);
    },
  });
  r.register({
    name: "pages.read",
    icon: "FileText",
    effect: "read",
    area: "pages",
    service: "account",
    wide: true,
    title: "Leer página",
    describe:
      'What one of his pages says and shows, open or not: title, and blocks, each as "screen" gives a block (its text; or what it counts and its numbers now; or the view of its table). 30 blocks at a time: with next, ask again with from: next',
    args: {
      page: {
        role: "page",
        required: true,
        describe: "the page's id, as the screen or entities.search gives it",
      },
      from: { role: "limit", describe: "the first block to read (default 1)" },
    },
    run(c, a) {
      const s = serviceOf(c.service);
      const id = plain(a.page as Val);
      const v = typeof id === "string" ? s.page(id, count(a.from, 1, 10_000) - 1) : null;
      if (!v) throw new ToolError("no-such-page");
      return v;
    },
  });
  return r;
}
