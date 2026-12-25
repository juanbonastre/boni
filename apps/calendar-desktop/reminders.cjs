// The reminders the page hands over (`notify:schedule`), each shown at its time by the computer's own clock, and never
// twice: a timer as long as the wait stops while the computer sleeps, and what was only in memory went with the app
// (task 278, D-97). So the clock is looked at every little while, and which ones it had and which it showed are kept in
// a file (a mark of each one and its time, nothing that says which event it is).
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const { writeWhole } = require("./desktop-prefs.cjs");

/** How often the clock is looked at while something waits (ms). */
const LOOK_EVERY = 30_000;
const HOUR = 3_600_000;
/** How long an id is remembered after its time: longer than the 48 hours in which the page hands over a late one. */
const KEEP = 100 * HOUR;
/** How far ahead one is taken: the page hands over those of the next 48 hours. */
const AHEAD = 60 * HOUR;
const MAX = 500;
/** One handed over this late for the first time still shows: the app was busy, or it is asked for at this minute. */
const JUST = 60_000;

/**
 * A reminder's text as a notification's body. On Linux the notification server may read markup in it (bold, links), and
 * it holds an event's place, which may come from a calendar of someone else: &, < and > go as entities and show as
 * they are, as Boni's own notices do (apps/boni-desktop/notices.cjs, `noticeBody`; task 287).
 */
const bodyText = (text, platform = process.platform) =>
  platform === "linux"
    ? String(text ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
    : String(text ?? "");

/** A reminder as the file knows it: not its id, which names an event of the account. */
const markOf = (id) => createHash("sha256").update(id).digest("hex").slice(0, 24);

function load(file) {
  const read = (v) =>
    new Map(
      Object.entries(v && typeof v === "object" ? v : {}).filter(([, at]) => Number.isFinite(at)),
    );
  try {
    const kept = JSON.parse(fs.readFileSync(file, "utf8"));
    return { had: read(kept.had), shown: read(kept.shown) };
  } catch {
    return { had: new Map(), shown: new Map() };
  }
}

/** `show(notice)` puts one on the screen. `now`, `later` and `never` are the clock, for the tests. */
function createReminders({
  file,
  show,
  now = Date.now,
  later = (f, ms) => setTimeout(f, ms),
  never = clearTimeout,
}) {
  const { had, shown } = load(file);
  let waiting = new Map();
  let timer = null;

  function save() {
    for (const ids of [had, shown])
      for (const [id, at] of ids) if (at < now() - KEEP) ids.delete(id);
    try {
      const text = JSON.stringify({
        had: Object.fromEntries(had),
        shown: Object.fromEntries(shown),
      });
      writeWhole(file, text);
    } catch {
      // Remembered until the app closes; the reminders themselves go on.
    }
  }

  /** Shows what is due, and waits for the next. */
  function run() {
    never(timer);
    timer = null;
    const t = now();
    const due = [...waiting.values()].filter((n) => n.at <= t).sort((a, b) => a.at - b.at);
    // Several of one event due at once (the computer slept through them) say the same: only the last shows.
    const last = new Map(due.map((n) => [n.eventId || n.id, n]));
    for (const n of due) {
      waiting.delete(n.id);
      // Its event ended while the computer slept.
      if (t >= n.until) continue;
      shown.set(markOf(n.id), n.at);
    }
    if (due.length) save();
    for (const n of last.values()) if (shown.has(markOf(n.id))) show(n);
    let next = LOOK_EVERY;
    for (const n of waiting.values()) next = Math.min(next, n.at - t);
    if (waiting.size) timer = later(run, Math.max(0, next));
  }

  /** The page's list, which replaces the one before: an event that moved or went is no longer in it. */
  function schedule(list) {
    const t = now();
    waiting = new Map();
    let more = false;
    for (const n of Array.isArray(list) ? list.slice(0, MAX) : []) {
      const at = Number(n?.at);
      const id = String(n?.id ?? "");
      const mark = markOf(id);
      if (!id || shown.has(mark) || !Number.isFinite(at) || at > t + AHEAD) continue;
      // Late only when it was handed over in time: an event written after its reminder's hour asks for none.
      if (at < t - JUST && !had.has(mark)) continue;
      if (!had.has(mark)) {
        had.set(mark, at);
        more = true;
      }
      const until = Number(n.until);
      waiting.set(id, {
        id,
        at,
        until: Number.isFinite(until) ? until : at + 60_000,
        eventId: String(n.eventId ?? ""),
        title: String(n.title ?? ""),
        body: String(n.body ?? ""),
      });
    }
    if (more) save();
    run();
  }

  return { schedule, run };
}

module.exports = { bodyText, createReminders, LOOK_EVERY };
