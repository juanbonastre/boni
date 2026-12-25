// What was made and deleted without network, and what the server took with no page to note it (docs/datos.md §11.6),
// in the store's `made-offline.json`: apart from `unsent.json`, which an earlier version would send, or empty of what it
// does not know. This process owns the file: a page asks for each change of it (`changeMade`) and is given the list as
// it stays, so two windows, and an answer that comes with no window, never write over each other. The same rules in
// Android's MadeLogic.kt; what each entry is for the page, in apps/boni-web/src/core/made.ts.
const fs = require("node:fs");
const path = require("node:path");

const MADE_FILE = "made-offline.json";
/** More of what was sent than this is not kept: the oldest go, and the copy has them as soon as it talks to the server. */
const MOST_SENT = 200;
/** How many of the versions of a row that were sent are remembered: the first one the server knows by itself. */
const VERSIONS = 8;

/** The paths whose writes the page puts over its copy (`sentBy`, offline/sent.ts). */
const WRITTEN =
  /^api\/(pages(\/[^/?]+)?|data\/rows\/[^/?]+|data\/types\/[^/?]+\/rows|(pages|data\/rows)\/[^/?]+\/restore)(\?.*)?$/;
const ROW = /^api\/data\/rows\/([^/?]+)(\/restore)?$/;

/**
 * Row `x` about to be sent as it is now. The server may keep any of the versions sent whose answer did not come: they
 * go with the next one (`sent`), or it would take this device's own words for somebody else's.
 */
const sentNow = (x) => {
  const { at, values, body, sent = [] } = x;
  if (x.tried && sent.at(-1)?.at === at) return x;
  return { ...x, tried: true, sent: [...sent, { at, values, body }].slice(-VERSIONS) };
};

const object = (x) => (x && typeof x === "object" && !Array.isArray(x) ? x : {});

/**
 * One change of the list, of the account `by`. A row made here is one entry with all of it inside, changed as he goes
 * on writing; one deleted is another; what was changed in what the server has is not here (`unsent.json`).
 *
 * - `new`: a row made here. `edit`: what was written in it since. `undrop`: its deletion taken back.
 * - `drop`: a row deleted here. One made here and never sent leaves with nothing to send; sent, it may be there.
 * - `try`: about to be sent as it is, so from now on the server may have it (`sentNow`). `why`: the server refused it, and what it said.
 * - `made`: the server has it as it was at `at`; changed since, it stays to be sent again, with what of it went after
 *   that (another window, or the app, may have sent it too). `out`: it leaves.
 * - `own`: changes of the server's log that are this device's, for a deletion to know them.
 * - `took`: what was sent is over the copy (`sent`: each one's path and number). `forget`: the account left with it.
 */
function madeWith(list, op) {
  const is = (x, kind) => x?.kind === kind && x.id === op.id && x.by === op.by;
  const row = list.find((x) => is(x, "new-row"));
  const drop = list.find((x) => is(x, "drop-row"));
  const put = (x, now) => list.map((y) => (y === x ? now : y));
  const without = (...gone) => list.filter((x) => !gone.includes(x));
  switch (op.do) {
    case "new": {
      if (row) return list;
      const { type, values, body, at, tried, sent } = op;
      const made = { kind: "new-row", by: op.by, id: op.id, type, values, body, at };
      return [...list, tried ? { ...made, tried, ...(sent ? { sent } : {}) } : made];
    }
    case "edit": {
      if (!row) return list;
      const { why: _, ...rest } = row;
      return put(row, {
        ...rest,
        values: { ...row.values, ...op.values },
        ...(op.body === undefined ? {} : { body: op.body }),
        at: Math.max(op.at, row.at + 1),
      });
    }
    case "try": {
      if (!drop) return row ? put(row, sentNow(row)) : list;
      return put(drop, { ...drop, tried: true, ...(drop.row ? { row: sentNow(drop.row) } : {}) });
    }
    case "why": {
      const x = drop ?? row;
      return x ? put(x, { ...x, why: op.why }) : list;
    }
    case "made":
      if (!row) return list;
      if (row.at <= op.at) return without(row);
      return put(row, { ...row, sent: (row.sent ?? []).filter((x) => x.at >= op.at) });
    case "out":
      return without(row, drop);
    case "drop": {
      if (drop) return list;
      if (row && !row.tried) return without(row);
      const { type, seen, mark, own, entry, title, at } = op;
      const made = {
        kind: "drop-row",
        by: op.by,
        id: op.id,
        type,
        title,
        seen,
        mark,
        own,
        entry,
        at,
      };
      return [...without(row), row ? { ...made, row } : made];
    }
    case "undrop":
      return drop ? [...without(drop), ...(drop.row ? [drop.row] : [])] : list;
    case "own":
      return drop
        ? put(drop, { ...drop, own: [...new Set([...drop.own, ...op.own])].slice(-MOST_SENT) })
        : list;
    case "took": {
      const taken = new Set(op.sent.map((s) => `${s.path} ${s.seq}`));
      return list.filter((x) => x?.kind !== "sent" || !taken.has(`${x.path} ${x.answer?.seq}`));
    }
    case "forget":
      return list.filter((x) => x?.kind !== "sent");
    default:
      return list;
  }
}

/** `MADE_FILE` with these changes, whose other kinds are not this version's to take out; the list as it stays. */
function changeMade(dir, change) {
  const file = path.join(dir, MADE_FILE);
  let list = [];
  let broken = false;
  try {
    const kept = JSON.parse(fs.readFileSync(file, "utf8"));
    if (Array.isArray(kept)) list = kept;
  } catch (e) {
    // None yet; or cut halfway by whoever wrote it: nothing in it can be read, and it may have texts of an account.
    // One that could not be read this time is left as it is: what it has may be nowhere else.
    broken = e instanceof SyntaxError;
    if (!broken && e.code !== "ENOENT") throw e;
  }
  const now = typeof change === "function" ? change(list) : change.reduce(madeWith, list);
  if (!broken && now.length === list.length && now.every((x, i) => x === list[i])) return now;
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `.${MADE_FILE}.${process.pid}.tmp`);
  fs.writeFileSync(tmp, JSON.stringify(now));
  fs.renameSync(tmp, file);
  return now;
}

/**
 * `apiPath` was written (`body`) for the account `by` and the server took it (`answer`), its window gone: one more of
 * `MADE_FILE`. `text`: the note's whole text, when only what changed in it went. An answer that does not say the number
 * of its change (a server of before) is of no use there.
 */
function noteSent(dir, { by, method, path: apiPath, body, answer, text }) {
  let said = null;
  try {
    said = JSON.parse(answer);
  } catch {
    return;
  }
  if (!WRITTEN.test(apiPath) || typeof said?.seq !== "number") return;
  const { bodyPart: _, ...rest } = object(body);
  const whole = text === undefined ? rest : { ...rest, body: text };
  const one = { kind: "sent", by, method, path: apiPath, body: whole, answer: said };
  const id = decodeURIComponent(ROW.exec(apiPath)?.[1] ?? "") || object(body).id;
  changeMade(dir, (list) => {
    const sent = list.filter((x) => x?.kind === "sent");
    const old = new Set(sent.slice(0, Math.max(0, sent.length + 1 - MOST_SENT)));
    const left = [...list.filter((x) => !old.has(x)), one];
    // Deleted here meanwhile: this change is its own, not another's that the deletion must ask about.
    return Array.isArray(said.own) ? madeWith(left, { do: "own", by, id, own: said.own }) : left;
  });
}

/** What `user` made or deleted here that the server has not and may take, as text; "" for nothing. */
function madeWaiting(dir, user) {
  try {
    const its = changeMade(dir, []).filter((x) => x?.kind !== "sent" && !x?.why && x?.by === user);
    return its.length ? JSON.stringify(its) : "";
  } catch {
    return ""; // Not read this time: asked again with the next change of the server's.
  }
}

/** What `noteSent` left, off this computer: the session is over (DT-44). */
const dropSent = (dir) => void changeMade(dir, [{ do: "forget" }]);

module.exports = { changeMade, dropSent, madeWaiting, noteSent, MADE_FILE };
