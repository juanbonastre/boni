const test = require("node:test");
const assert = require("node:assert/strict");
const W = require("./widgets.cjs");

const AREA = { x: 0, y: 30, width: 1920, height: 1050 };

test("new widgets stack at the top right and wrap to a new column", () => {
  const a = W.defaultPlacement(0, "medium", AREA);
  assert.deepEqual(a, { x: 1920 - 404, y: 54, width: 380, height: 260, size: "medium" });
  assert.equal(W.defaultPlacement(1, "medium", AREA).y, 54 + 276);
  const perColumn = Math.floor((1050 - 24) / 276);
  const wrapped = W.defaultPlacement(perColumn, "medium", AREA);
  assert.equal(wrapped.x, 1920 - 404 * 2);
  assert.equal(wrapped.y, 54);
});

test("a saved place is kept; a new size from Boni resets the dragged size but not the position", () => {
  const w = { id: "w", chart_id: "c", size: "large" };
  const kept = W.placementFor(w, { x: 100, y: 200, width: 600, height: 400, size: "large" }, AREA);
  assert.deepEqual(kept, { x: 100, y: 200, width: 600, height: 400, size: "large" });
  const resized = W.placementFor(
    w,
    { x: 100, y: 200, width: 300, height: 200, size: "small" },
    AREA,
  );
  assert.deepEqual(resized, { x: 100, y: 200, width: 520, height: 340, size: "large" });
  // a desklet's place (no size known): the size of the widget
  const fromDesklet = W.placementFor(
    { ...w, size: "medium" },
    { x: 1325, y: 25, width: null, height: null, size: null },
    AREA,
  );
  assert.deepEqual(fromDesklet, { x: 1325, y: 25, width: 380, height: 260, size: "medium" });
  const lost = W.placementFor(
    w,
    { x: 9000, y: 9000, width: 520, height: 340, size: "large" },
    AREA,
    [],
    () => false,
  );
  assert.equal(lost.x, W.defaultPlacement(0, "large", AREA).x);
  const huge = W.placementFor(w, { x: 0, y: 0, width: 5000, height: 10, size: "large" }, AREA);
  assert.equal(huge.width, W.MAX.width);
  assert.equal(huge.height, W.MIN.height);
});

test("the day and a view are lists: a widget of their own size, and then the one it is given (tasks 325 and 336)", () => {
  for (const chart_id of ["@today", "@view:t_pagos:v_inicio"]) {
    const w = { id: "w", chart_id, size: "medium" };
    const first = W.placementFor(w, null, AREA);
    assert.deepEqual([first.width, first.height], [340, 380]);
    const kept = W.placementFor(w, { ...first, width: 300, height: 600 }, AREA);
    assert.deepEqual([kept.width, kept.height], [300, 600]);
  }
});

test("each widget has a place of its own, remembered: none over another, whatever is hidden or their sizes", () => {
  const w = (id, size = "medium") => ({ id, chart_id: id, size });
  const start = W.placements([w("a", "large"), w("b", "small"), w("c")], {}, AREA);
  const at = (p, id) => p.places.get(id);
  assert.equal(at(start, "a").y, 54);
  assert.equal(at(start, "b").y, 54 + 340 + 16);
  assert.equal(at(start, "c").y, 54 + 340 + 16 + 200 + 16);
  assert.deepEqual(Object.keys(start.fresh), ["a", "b", "c"]);
  // With «a» hidden the others stay, and nothing else is to be remembered.
  const without = W.placements([w("b", "small"), w("c")], start.fresh, AREA);
  assert.deepEqual(at(without, "c"), at(start, "c"));
  assert.deepEqual(without.fresh, {});
  // A new one takes a free place; one whose place it took meanwhile takes another.
  const more = W.placements([w("b", "small"), w("c"), w("d", "large")], start.fresh, AREA);
  assert.deepEqual(at(more, "d"), at(start, "a"));
  const back = W.placements(
    [w("b", "small"), w("c"), w("d", "large"), w("a", "large")],
    { ...start.fresh, ...more.fresh },
    AREA,
  );
  assert.notDeepEqual([at(back, "a").x, at(back, "a").y], [at(back, "d").x, at(back, "d").y]);
  assert.deepEqual(back.fresh.a, at(back, "a"));
});

test("a widget whose screen is gone is lent a free place, and its own waits for that screen", () => {
  const saved = {
    a: { x: 2200, y: 300, width: 600, height: 400, size: "medium" },
    b: { x: 1920 - 404, y: 54, width: 380, height: 260, size: "medium" },
  };
  const widgets = [
    { id: "a", chart_id: "x", size: "medium" },
    { id: "b", chart_id: "y", size: "medium" },
  ];
  const one = (p) => p.x < 1920;
  const lent = W.placements(widgets, saved, AREA, one);
  assert.deepEqual(lent.places.get("b"), saved.b);
  assert.deepEqual(lent.places.get("a"), { ...saved.a, x: 1920 - 624, y: 54 + 260 + 16 });
  assert.deepEqual(lent.fresh, {});
  assert.deepEqual(W.placements(widgets, saved, AREA).places.get("a"), saved.a);
  // Its window open in the place it was lent, one more goes to another, also once the one above has been hidden.
  const more = [widgets.find((w) => w.id === "a"), { id: "c", chart_id: "z", size: "medium" }];
  const here = new Map([["a", lent.places.get("a")]]);
  const { places } = W.placements(more, saved, AREA, one, here);
  assert.deepEqual(places.get("a"), lent.places.get("a"));
  const [a, c] = [places.get("a"), places.get("c")];
  assert.ok(c.y + c.height <= a.y || c.y >= a.y + a.height || c.x + c.width <= a.x);
});

test("hidden widgets and the global switch", () => {
  const list = [
    { id: "a", chart_id: "x", size: "medium" },
    { id: "b", chart_id: "y", size: "small" },
    { id: 3 },
  ];
  assert.deepEqual(
    W.visibleWidgets(list, { showWidgets: true, hiddenWidgets: ["b"] }).map((w) => w.id),
    ["a"],
  );
  assert.deepEqual(W.visibleWidgets(list, { showWidgets: false, hiddenWidgets: [] }), []);
});

test("widgets are kept below only on X11 with wmctrl", () => {
  const yes = () => true;
  assert.equal(W.layerTool({ DISPLAY: ":0" }, "linux", yes), "/usr/bin/wmctrl");
  assert.equal(W.layerTool({ DISPLAY: ":0", XDG_SESSION_TYPE: "wayland" }, "linux", yes), null);
  assert.equal(W.layerTool({}, "linux", yes), null);
  assert.equal(
    W.layerTool({ DISPLAY: ":0" }, "linux", () => false),
    null,
  );
  assert.equal(W.layerTool({ DISPLAY: ":0" }, "darwin", yes), null);
});

test("the old desklets' places, by slot", () => {
  const enabled = [
    "boni@juanbonastre:1:1325:25",
    "clock@cinnamon.org:7:10:10",
    "boni@juanbonastre:2:1325:425",
  ];
  const slots = { 1: 2, 2: 1 };
  const places = W.deskletPlaces(enabled, (instance) => slots[instance]);
  assert.deepEqual(places.get(1), { x: 1325, y: 25 });
  assert.deepEqual(places.get(0), { x: 1325, y: 425 });
  assert.equal(places.size, 2);
});
