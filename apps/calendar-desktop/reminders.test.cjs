const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { bodyText, createReminders, LOOK_EVERY } = require("./reminders.cjs");

const MIN = 60_000;
const START = Date.UTC(2026, 9, 14, 7, 0);
/** A reminder ten minutes before an event of an hour. */
const notice = (id, eventAt) => ({
  id: `${id}@${eventAt - 10 * MIN}`,
  eventId: id,
  at: eventAt - 10 * MIN,
  until: eventAt + 60 * MIN,
  title: id,
  body: "",
});

/** A computer: its clock, its timers (which stop while it sleeps) and what the app showed on it. */
function computer() {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "boni-reminders-")), "r.json");
  let clock = START;
  let awake = 0;
  let timers = [];
  const shown = [];
  const run = (ms) => {
    const end = awake + ms;
    for (;;) {
      const next = timers.filter((x) => x.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      timers = timers.filter((x) => x !== next);
      clock += next.at - awake;
      awake = next.at;
      next.f();
    }
    clock += end - awake;
    awake = end;
  };
  return {
    file,
    shown,
    run,
    now: () => clock,
    sleep: (ms) => {
      clock += ms;
    },
    /** The app opened (again): what it had in memory is gone. */
    open() {
      timers = [];
      return createReminders({
        file,
        show: (n) => shown.push(`${n.title} ${(clock - START) / MIN}`),
        now: () => clock,
        later: (f, ms) => {
          const x = { f, at: awake + ms };
          timers.push(x);
          return x;
        },
        never: (x) => {
          timers = timers.filter((y) => y !== x);
        },
      });
    },
  };
}

test("each at its time, once, however often the list comes again", () => {
  const c = computer();
  const list = [notice("Clase", START + 30 * MIN), notice("Tutoría", START + 60 * MIN)];
  const r = c.open();
  r.schedule(list);
  c.run(20 * MIN);
  assert.deepEqual(c.shown, ["Clase 20"]);
  r.schedule(list);
  c.run(60 * MIN);
  assert.deepEqual(c.shown, ["Clase 20", "Tutoría 50"]);
});

test("due while the computer slept: shown on waking, unless its event ended", () => {
  const c = computer();
  c.open().schedule([
    notice("Clase", START + 30 * MIN),
    notice("Tutoría", START + 100 * MIN),
    notice("Tarde", START + 300 * MIN),
  ]);
  c.run(5 * MIN);
  c.sleep(95 * MIN);
  c.run(LOOK_EVERY);
  // The class ended at 90 minutes; the tutorial begins now.
  assert.equal(c.shown.length, 1);
  assert.match(c.shown[0], /^Tutoría 100/);
  // And the one after the sleep comes at its hour, not as much later as the sleep lasted.
  c.run(200 * MIN);
  assert.equal(c.shown[1], "Tarde 290");
});

test("due just as a new list comes, or with the app closed: neither lost nor twice", () => {
  const c = computer();
  const list = [notice("Clase", START + 30 * MIN)];
  c.open().schedule(list);
  c.run(5 * MIN);
  c.sleep(20 * MIN);
  const again = c.open();
  again.schedule(list);
  assert.deepEqual(c.shown, ["Clase 25"]);
  again.schedule(list);
  c.open().schedule(list);
  c.run(MIN);
  assert.deepEqual(c.shown, ["Clase 25"]);
});

test("a moved or deleted event does not remind at its old hour; one made after its reminder's hour asks for none", () => {
  const c = computer();
  const r = c.open();
  r.schedule([notice("Clase", START + 30 * MIN), notice("Cita", START + 30 * MIN)]);
  c.run(10 * MIN);
  r.schedule([notice("Clase", START + 60 * MIN)]);
  c.run(20 * MIN);
  assert.deepEqual(c.shown, []);
  r.schedule([notice("Clase", START + 60 * MIN), notice("Tarde", START + 35 * MIN)]);
  c.run(30 * MIN);
  assert.deepEqual(c.shown, ["Clase 50"]);
});

test("an event asking for its reminder at this very minute gets it, though the list takes some seconds to come", () => {
  const c = computer();
  const r = c.open();
  r.schedule([notice("Ahora", START + 10 * MIN - 20_000)]);
  c.run(MIN);
  assert.equal(c.shown.length, 1);
});

test("several of one event due while the computer slept: the last alone", () => {
  const c = computer();
  const at = START + 120 * MIN;
  const early = (min) => ({
    ...notice("Junta", at),
    id: `Junta@${at - min * MIN}`,
    at: at - min * MIN,
  });
  const list = [early(60), notice("Junta", at), early(30), notice("Clase", at)];
  const r = c.open();
  r.schedule(list);
  c.run(MIN);
  c.sleep(120 * MIN);
  c.run(LOOK_EVERY);
  assert.deepEqual(c.shown, ["Junta 121.5", "Clase 121.5"]);
  r.schedule(list);
  c.open().schedule(list);
  assert.equal(c.shown.length, 2);
});

test("a file that cannot be read or written does not stop the reminders", () => {
  const c = computer();
  fs.writeFileSync(c.file, "{broken");
  fs.mkdirSync(`${c.file}.tmp`);
  c.open().schedule([notice("Clase", START + 30 * MIN)]);
  c.run(20 * MIN);
  assert.deepEqual(c.shown, ["Clase 20"]);
});

test("an event's place from an outside calendar is painted as it is written, never as markup, where the system reads it", () => {
  assert.equal(
    bodyText("10:00 · <b>Sala</b> & <a href='x'>bar</a>", "linux"),
    "10:00 · &lt;b&gt;Sala&lt;/b&gt; &amp; &lt;a href='x'&gt;bar&lt;/a&gt;",
  );
  assert.equal(bodyText("Sala <2> & bar", "win32"), "Sala <2> & bar");
});
