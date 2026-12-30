// What was typed and has not reached the server yet (task 100), kept in the store's `unsent.json`: the page writes
// it synchronously as its window goes, and this process, which sees every answer even after the window is gone,
// takes each write out once the server has answered it, so a later start never sends it again over a newer change.
// An answer takes out only the fields its request carried (task 106): a request from another part of the app to the
// same note (the peek, ticking a task) leaves what was typed and not sent with it. A page made here (task 109) is kept
// as a `new-page` entry until the answer to its create (POST `api/pages` with its id) comes: then it leaves, and if
// the server gave the page another id (one before task 109), what was typed in it goes to that one.
const fs = require("node:fs");
const path = require("node:path");

const FILE = "unsent.json";
/** How long quitting waits at most for the answers of writes already sent (ms). */
const QUIT_WAIT_MS = 1000;

/** The paths whose writes the page keeps until they are answered: a page and a row. */
const KEPT = /^api\/(pages|data\/rows)\/[^/?]+$/;
const kept = (method, apiPath) => method === "PUT" && KEPT.test(apiPath);
/** The id a create of a page made here carries (task 109), or null. */
const madeHere = (method, apiPath, body) =>
  method === "POST" && apiPath === "api/pages" && body && typeof body.id === "string"
    ? body.id
    : null;
/** The page's id in a create's answer, or null. */
const pageIdOf = (text) => {
  try {
    const id = JSON.parse(text)?.page?.id;
    return typeof id === "string" ? id : null;
  } catch {
    return null;
  }
};

/**
 * Whether the server took a write, by its answer. Any other leaves it kept: the session over (401), a timeout, too
 * many requests or a failing server, to go later; a refusal (changed elsewhere, in the trash, a bad value), for the
 * page to say it and take it out itself (`dropped`), or to merge a page's save made on an older version and send it
 * again (task 209), now or at the next start if its window has gone (task 211).
 */
const taken = (status) => status >= 200 && status < 300;

const parse = (text) => {
  try {
    const list = JSON.parse(text);
    return Array.isArray(list) ? list.filter((w) => w && typeof w.path === "string") : [];
  } catch {
    return [];
  }
};

/** The fields a kept write holds, by name: a page's `patch.<key>`, a row's `values.<key>` and its `body`. */
const fieldsOf = (w) => [
  ...Object.keys(w.patch && typeof w.patch === "object" ? w.patch : {}).map((k) => `patch.${k}`),
  ...Object.keys(w.values && typeof w.values === "object" ? w.values : {}).map(
    (k) => `values.${k}`,
  ),
  ...(w.body !== undefined ? ["body"] : []),
];

/** The fields a PUT to `apiPath` with `body` carries, named as `fieldsOf` names them (none for a body it cannot read). */
const carriedBy = (apiPath, body) => {
  if (!body || typeof body !== "object") return [];
  if (apiPath.startsWith("api/pages/")) return Object.keys(body).map((k) => `patch.${k}`);
  // A long note's text goes as what changed in it (`bodyPart`, core/bodyPart.ts): its answer takes the text out too.
  return fieldsOf({ values: body.values, body: body.body ?? body.bodyPart });
};

/**
 * Of what a request written without network carried (`offer`, docs/datos.md DT-48), what its answer says did not go in:
 * the columns the row has no place for (`not`) and a text to be joined (`text`). It stays kept, for the page.
 */
const leftOut = (text) => {
  try {
    const said = JSON.parse(text);
    const not = Array.isArray(said?.not?.fields) ? said.not.fields.map((f) => `values.${f}`) : [];
    return said?.text ? [...not, "body"] : not;
  } catch {
    return [];
  }
};

/** `w` without the fields `gone`; null when nothing of it is left. */
const without = (w, gone) => {
  if (!gone.length) return w;
  const out = { ...w };
  for (const f of gone) {
    if (f === "body") {
      delete out.body;
      delete out.bodyMade;
      continue;
    }
    const dot = f.indexOf(".");
    const part = f.slice(0, dot);
    out[part] = { ...out[part] };
    delete out[part][f.slice(dot + 1)];
  }
  return fieldsOf(out).length ? out : null;
};

/**
 * What each field of `a` then `b` is known to have had (`wasOf` in core/unsent.ts, the same rule): what `a` knew, what
 * `a` wrote and what `b` knew. A field either writes over anything stays so.
 */
const wasOf = (a, b) => {
  const out = {};
  for (const f of Object.keys({ ...a.values, ...b.values })) {
    const inA = f in (a.values ?? {});
    const inB = f in (b.values ?? {});
    const x = inA ? a.was?.[f] : [];
    const y = inB ? b.was?.[f] : [];
    if (!Array.isArray(x) || !Array.isArray(y)) continue;
    const all = [...x, ...(inA && inB ? [a.values[f]] : []), ...y];
    const said = all.map((v) => JSON.stringify(v));
    out[f] = all.filter((_, i) => said.indexOf(said[i]) === i).slice(-20);
  }
  return out;
};

/**
 * What the text of `a` then `b` was made on (task 245, `madeOf` in core/unsent.ts): what `a`'s was, and the marks both
 * know. The page adds the mark of `a`'s own text as it sends it. One either writes over anything stays so.
 */
const madeOf = (a, b) => {
  if (b.body === undefined) return a.bodyMade;
  if (a.body === undefined) return b.bodyMade;
  if (!Array.isArray(a.bodyMade?.was) || !Array.isArray(b.bodyMade?.was)) return undefined;
  const both = (k, most) =>
    [...new Set([a, b].flatMap((w) => (Array.isArray(w.bodyMade[k]) ? w.bodyMade[k] : [])))].slice(
      -most,
    );
  const own = both("own", 200);
  return { base: a.bodyMade.base, was: both("was", 20), ...(own.length ? { own } : {}) };
};

/**
 * `later` over `earlier`, one level down: a page's patch, a row's values with what they had (its body is the later
 * one's if it has one). In the trash (`gone`) only if the later one says so: restored since, it goes.
 */
const joined = (earlier, later) => {
  const out = { ...earlier, ...later };
  for (const k of ["patch", "values"])
    if (earlier[k] && later[k] && typeof earlier[k] === "object" && typeof later[k] === "object")
      out[k] = { ...earlier[k], ...later[k] };
  if (earlier.was || later.was) {
    const was = wasOf(earlier, later);
    if (Object.keys(was).length) out.was = was;
    else delete out.was;
  }
  // How each column was seen as it was written (`lateOf` in core/unsent.ts): a field written again, as the last time.
  const seen = { ...earlier.seen };
  for (const f of Object.keys(later.values ?? {})) delete seen[f];
  Object.assign(seen, later.seen);
  if (Object.keys(seen).length) out.seen = seen;
  else delete out.seen;
  // The names of each field's writes (`lateOf` in core/unsent.ts): the later's first, and only of what each writes.
  const ids = {};
  for (const w of [earlier, later])
    for (const [f, l] of Object.entries(w.ids ?? {}))
      if (Array.isArray(l) && (f === "body" ? w.body !== undefined : f in (w.values ?? {})))
        ids[f] = [...new Set([...l, ...(ids[f] ?? [])])].slice(0, 100);
  if (Object.keys(ids).length) out.ids = ids;
  else delete out.ids;
  const made = madeOf(earlier, later);
  if (made) out.bodyMade = made;
  else delete out.bodyMade;
  if (!later.gone) delete out.gone;
  // Which write it is to the server, sent more than once: the same while anything of it waits (`late`, DT-48).
  if (earlier.entry) out.entry = earlier.entry;
  return out;
};

/**
 * `dir`: the store's folder. `now`: the clock (tests). Every kept write the page asks for goes through `sending`;
 * its answer through `answered`. A list the page keeps (`keep`) leaves out what was answered meanwhile.
 */
function createUnsent(dir, now = Date.now, name = FILE) {
  const file = path.join(dir, name);
  /**
   * Each path's answers, field by field: the moment the last request carrying that field arrived here (what was
   * written of it before then is on the server).
   */
  const answers = new Map();
  /** The pages made here whose create the server answered: each one's id there (itself, or a server's own). */
  const made = new Map();
  let inFlight = 0;
  const idle = new Set();
  const read = () => {
    try {
      return parse(fs.readFileSync(file, "utf8"));
    } catch {
      return [];
    }
  };
  const write = (list) => {
    if (!list.length) return fs.rmSync(file, { force: true });
    fs.mkdirSync(dir, { recursive: true });
    const tmp = path.join(dir, `.${name}.${process.pid}.tmp`);
    fs.writeFileSync(tmp, JSON.stringify(list));
    fs.renameSync(tmp, file);
  };
  /** What of `w` the server has not answered yet: null when all of it has. */
  const rest = (w) => {
    const got = answers.get(w.path);
    return got
      ? without(
          w,
          fieldsOf(w).filter((f) => got.get(f) >= w.at),
        )
      : w;
  };
  /** `list` with each answered create out and what was typed in its page under the id the server gave it. */
  const madeOut = (list) => {
    if (!made.size) return list;
    const out = [];
    for (const w of list) {
      if (w.kind === "new-page" && made.has(w.id)) continue;
      const to = w.kind === "page" ? made.get(w.id) : undefined;
      const moved = to && to !== w.id ? { ...w, id: to, path: `api/pages/${to}` } : w;
      const i = out.findIndex((x) => x.path === moved.path);
      if (i < 0) out.push(moved);
      else out[i] = moved.at >= out[i].at ? joined(out[i], moved) : joined(moved, out[i]);
    }
    return out;
  };
  const left = (list) => madeOut(list).map(rest).filter(Boolean);
  /** What was written of these fields before `at` is settled: the server has it, or the page let go of it. */
  const settled = (apiPath, fields, at) => {
    const got = answers.get(apiPath) ?? new Map();
    answers.set(apiPath, got);
    for (const f of fields) got.set(f, Math.max(got.get(f) ?? 0, at));
  };
  return {
    /**
     * A request is leaving: a ticket to give back with its answer, or null if it is not a kept write. `body`: what
     * it carries, so its answer takes out of the list those fields alone.
     */
    sending(method, apiPath, body) {
      const id = madeHere(method, apiPath, body);
      if (id) {
        inFlight++;
        return { made: id, at: now(), fields: [] };
      }
      if (!kept(method, apiPath)) return null;
      inFlight++;
      const ticket = { path: apiPath, at: now(), fields: carriedBy(apiPath, body) };
      return body?.offer === true ? { ...ticket, offer: true } : ticket;
    },
    /**
     * Its answer: `reached` when the server took it (`taken`), false when it could not be reached, failed or
     * refused it. `text`: what it answered (a create's says the page's id).
     */
    answered(ticket, reached, text) {
      if (!ticket) return;
      inFlight--;
      if (reached && ticket.made) {
        // Only an answer with the page makes it: one without (the session gone, too many requests, a refusal)
        // leaves it kept, and the page, which sees why, sends it again or takes it out itself.
        const id = pageIdOf(text);
        if (!id) return;
        made.set(ticket.made, id);
        const list = read();
        const next = left(list);
        if (JSON.stringify(next) !== JSON.stringify(list)) write(next);
      } else if (reached && ticket.fields.length) {
        const not = ticket.offer ? leftOut(text) : [];
        settled(
          ticket.path,
          ticket.fields.filter((f) => !not.includes(f)),
          ticket.at,
        );
        const list = read();
        const next = left(list);
        if (JSON.stringify(next) !== JSON.stringify(list)) write(next);
      }
      if (inFlight === 0) for (const f of idle) f();
    },
    /**
     * A window's list, kept with the other window's (the main one and the note's peek keep theirs apart): each page's
     * or row's write, the later one's fields over the earlier's, but for what was answered since it was written. One
     * marked `dropped` (refused by the server, held in the page's notice or let go of by the person, task 211) takes
     * out what was written of its fields until then, or with none (a page made here) its whole write.
     */
    keep(text) {
      const list = read();
      for (const w of parse(text)) {
        const i = list.findIndex((x) => x.path === w.path);
        if (w.dropped && fieldsOf(w).length) settled(w.path, fieldsOf(w), w.at);
        else if (w.dropped) {
          if (i >= 0 && list[i].at <= w.at) list.splice(i, 1);
        } else if (i < 0) list.push(w);
        else list[i] = w.at >= list[i].at ? joined(list[i], w) : joined(w, list[i]);
      }
      write(left(list));
    },
    /** The text typed in the note of `apiPath`, while it waits: gone once `answered`. */
    textOf: (apiPath) => read().find((w) => w.path === apiPath)?.body,
    /** Whether a write of its is still waiting for its answer. */
    busy: () => inFlight > 0,
    /** The last moment something of `apiPath` was settled here: what was written until then is not kept. */
    settledAt: (apiPath) => Math.max(0, ...(answers.get(apiPath)?.values() ?? [])),
    /** Before quitting: the answers of writes in flight, `ms` at most. */
    settle(ms = QUIT_WAIT_MS) {
      if (inFlight === 0) return Promise.resolve();
      return new Promise((resolve) => {
        const done = () => {
          clearTimeout(t);
          idle.delete(done);
          resolve();
        };
        const t = setTimeout(done, ms);
        idle.add(done);
      });
    },
  };
}

/** The list of a window of its own (task 170), one file each. */
const OWN = /^unsent-[a-z0-9-]+\.json$/;

/**
 * The lists of every window (task 170, D-83). The main window, the peek and the widgets share one (`shared`), as they
 * did. Each window of its own (`open`) has another: two windows with the same note typed in them without a connection
 * would write one text over the other in a shared list. A window that has gone (closed, or of a start before) leaves
 * its list; the main window is given it with its own (`give`), sends it, and says what it has taken charge of
 * (`took`): until then it stays on the disk. A window that is open is never read by another: it sends its own.
 */
function createUnsentWindows(dir, now = Date.now) {
  const own = createUnsent(dir, now);
  /** The left text the main window is sending, by its note: gone from its file as the server answers that very text. */
  const going = new Map();
  /** The lists in use, by their file: a window's that closed stays while an answer of its is on its way. */
  const open = new Map();
  const closing = new Map();
  let made = 0;
  const files = () => {
    try {
      return fs.readdirSync(dir).filter((n) => OWN.test(n));
    } catch {
      return [];
    }
  };
  const read = (name) => {
    try {
      return parse(fs.readFileSync(path.join(dir, name), "utf8"));
    } catch {
      return [];
    }
  };
  const write = (name, list) => {
    const file = path.join(dir, name);
    if (!list.length) return fs.rmSync(file, { force: true });
    fs.writeFileSync(path.join(dir, `.${name}.tmp`), JSON.stringify(list));
    fs.renameSync(path.join(dir, `.${name}.tmp`), file);
  };
  /** The files of windows that have gone and expect no answer. */
  const left = () => {
    for (const [name, list] of closing) if (!list.busy()) closing.delete(name);
    return files().filter((name) => !open.has(name) && !closing.has(name));
  };
  /** `path` of the gone window's `file` leaves it; `but` "body", all but its text. */
  const out = ({ file, path: of, but }) => {
    if (!left().includes(file)) return;
    const list = read(file);
    const rest = list.flatMap((w) => {
      if (w.path !== of) return [w];
      if (but !== "body") return [];
      const { was: _, ...text } = w;
      return [{ ...text, values: {} }];
    });
    if (JSON.stringify(rest) !== JSON.stringify(list)) write(file, rest);
  };
  const shared = {
    ...own,
    sending(method, apiPath, body) {
      const ticket = own.sending(method, apiPath, body);
      const it = going.get(apiPath);
      if (ticket && it && body?.body === it.sent) ticket.left = it;
      return ticket;
    },
    answered(ticket, reached, text) {
      own.answered(ticket, reached, text);
      if (reached && ticket?.left) out(ticket.left);
    },
  };
  return {
    shared,
    /** A new window's own list; `close` as it goes. */
    open() {
      const name = `unsent-${now().toString(36)}-${process.pid}-${++made}.json`;
      const list = createUnsent(dir, now, name);
      open.set(name, list);
      return {
        ...list,
        text: () => (read(name).length ? JSON.stringify(read(name)) : null),
        close() {
          open.delete(name);
          closing.set(name, list);
        },
      };
    },
    /**
     * What the main window reads: the shared list, then what windows that have gone left, each with its file (`left`). One
     * written before the last answer the main window had for the same note counts as written just after it: that
     * answer was not about it.
     */
    give() {
      const list = read(FILE);
      for (const name of left()) {
        const was = read(name);
        const theirs = was.map((w) => ({ ...w, at: Math.max(w.at, shared.settledAt(w.path) + 1) }));
        if (theirs.some((w, i) => w.at !== was[i].at)) write(name, theirs);
        list.push(...theirs.map((w) => ({ ...w, left: name })));
      }
      return list.length ? JSON.stringify(list) : null;
    },
    /**
     * The main window has this write (`file`, `path`) in its own list: it leaves its file. `but` "body": all but the
     * note's text, which it sends apart. `sent`: that text (joined, maybe), about to go to the server; it leaves its
     * file when the server has it, though the window that sent it has gone.
     */
    took(done) {
      if (typeof done?.file !== "string" || typeof done.path !== "string") return;
      if (typeof done.sent === "string") going.set(done.path, done);
      else out(done);
    },
    /**
     * What `user` wrote that no window is sending: the shared list and what windows that have gone left, as text; "" for
     * nothing. What is in the trash waits for «Restaurar», not for the server.
     */
    waiting(user) {
      const all = [FILE, ...left()].flatMap((name) => read(name));
      const its = all.filter((w) => !w.gone && (w.by === undefined || w.by === user));
      return its.length ? JSON.stringify(its) : "";
    },
    /** What every window keeps, open or gone, of any account, as text; null for nothing (signing out counts it). */
    every() {
      const all = [FILE, ...files()].flatMap((name) => read(name));
      return all.length ? JSON.stringify(all) : null;
    },
    /** Before quitting, every window's answers, `ms` at most. */
    settle: (ms = QUIT_WAIT_MS) =>
      Promise.all([shared, ...open.values(), ...closing.values()].map((l) => l.settle(ms))),
  };
}

module.exports = {
  createUnsent,
  createUnsentWindows,
  taken,
  FILE,
  OWN,
  QUIT_WAIT_MS,
};
