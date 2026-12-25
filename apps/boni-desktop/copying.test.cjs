/** When the tray brings the copy up to date (DT-51), with a clock of the test's. */
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createCopying, EVERY_MS, LATER_MS, LIMIT_MS } = require("./copying.cjs");

function tray() {
  const t = { at: 1_000_000, started: 0, stopped: 0 };
  t.c = createCopying({
    start: () => t.started++,
    stop: () => t.stopped++,
    now: () => t.at,
  });
  return t;
}

test("DT-51 · once at the start, and then only when something changed and not at once again", () => {
  const t = tray();
  t.c.look(false);
  assert.equal(t.started, 0);
  t.c.look(true);
  t.c.look(true);
  assert.equal(t.started, 1);
  t.c.ended("done");
  assert.equal(t.stopped, 1);
  t.at += 10 * EVERY_MS;
  t.c.look(true);
  assert.equal(t.started, 1, "nothing changed");
  t.c.changed();
  t.c.look(true);
  assert.equal(t.started, 2);
  // Changed while it is brought: the next one has it, not before its time.
  t.c.changed();
  t.c.ended("done");
  t.c.look(true);
  assert.equal(t.started, 2);
  t.at += EVERY_MS;
  t.c.look(true);
  assert.equal(t.started, 3);
});

test("DT-51 · one that did not end well is tried again, a server of before much later, and one that never ends is cut", () => {
  const t = tray();
  for (const [how, wait] of [
    ["offline", EVERY_MS],
    ["old", LATER_MS],
    ["full", LATER_MS],
    ["out", LATER_MS],
  ]) {
    const { started } = t;
    t.c.look(true);
    assert.equal(t.started, started + 1, how);
    t.c.ended(how);
    t.at += wait - 1;
    t.c.look(true);
    assert.equal(t.started, started + 1, how);
    t.at += 1;
  }
  const { started, stopped } = t;
  t.c.look(true);
  t.at += LIMIT_MS;
  t.c.look(true);
  assert.deepEqual([t.started, t.stopped], [started + 1, stopped + 1]);
  // Said after it was cut: of a page that is no more.
  t.c.ended("done");
  assert.equal(t.stopped, stopped + 1);
  t.at += EVERY_MS;
  t.c.look(true);
  assert.equal(t.started, started + 2);
});

test("DT-51 · the account leaves: what runs stops, and the next one's is brought without waiting; a clock put back holds nothing", () => {
  const t = tray();
  t.c.look(true);
  t.c.drop();
  assert.equal(t.stopped, 1);
  t.c.look(true);
  assert.equal(t.started, 2);
  t.c.ended("done");
  t.c.changed();
  t.at -= 24 * 3_600_000;
  t.c.look(true);
  assert.equal(t.started, 3);
});
