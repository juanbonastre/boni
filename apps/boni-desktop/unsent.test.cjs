const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createUnsent, createUnsentWindows, taken, FILE, QUIT_WAIT_MS } = require("./unsent.cjs");

const folder = () => fs.mkdtempSync(path.join(os.tmpdir(), "boni-unsent-"));
const listIn = (dir) => {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, FILE), "utf8"));
  } catch {
    return null;
  }
};
const page = (id, at, title) => ({
  path: `api/pages/${id}`,
  at,
  id,
  kind: "page",
  patch: { title },
});
const row = (id, at, values, body) => ({
  path: `api/data/rows/${id}`,
  at,
  id,
  kind: "row",
  values,
  ...(body !== undefined ? { body } : {}),
});

test("only a page's or a row's write is kept until answered", () => {
  const u = createUnsent(folder(), () => 10);
  assert.deepEqual(u.sending("PUT", "api/pages/p1", { title: "Uno" }), {
    path: "api/pages/p1",
    at: 10,
    fields: ["patch.title"],
  });
  assert.ok(u.sending("PUT", "api/data/rows/r1"));
  assert.equal(u.sending("GET", "api/pages/p1"), null);
  assert.equal(u.sending("PUT", "api/data/rows/r1/type"), null);
  assert.equal(u.sending("POST", "api/pages"), null);
});

const ID = "e_01kaaaaaaaaaaaaaaaaaaaaaaa";
const REAL = "e_01kbbbbbbbbbbbbbbbbbbbbbbb";
const newPage = (id, at) => ({ path: `api/pages#${id}`, at, id, kind: "new-page", parent: null });
const pageAnswer = (id) => JSON.stringify({ page: { id, title: "" } });

test("a page made here is kept until its create is answered, even with the window gone (task 109)", () => {
  const dir = folder();
  const u = createUnsent(dir, () => 50);
  const ticket = u.sending("POST", "api/pages", { id: ID, title: "", parent: null });
  assert.ok(ticket);
  // The window went with the create in flight: it kept the page and what was typed in it.
  u.keep(JSON.stringify([newPage(ID, 40), page(ID, 45, "Plan")]));
  u.answered(ticket, true, pageAnswer(ID));
  // The page is on the server: what was typed in it goes on the next start, to it.
  assert.deepEqual(listIn(dir), [page(ID, 45, "Plan")]);
  // A window that kept its list before it saw the answer does not bring the create back.
  u.keep(JSON.stringify([newPage(ID, 40), page(ID, 60, "Plan de ejemplo")]));
  assert.deepEqual(listIn(dir), [page(ID, 60, "Plan de ejemplo")]);
});

test("a create with no answer leaves the page kept; one a server before task 109 answered moves its writes", () => {
  const dir = folder();
  const u = createUnsent(dir, () => 50);
  const lost = u.sending("POST", "api/pages", { id: ID, title: "" });
  u.keep(JSON.stringify([newPage(ID, 40), page(ID, 45, "Plan")]));
  u.answered(lost, false, "");
  assert.deepEqual(listIn(dir), [newPage(ID, 40), page(ID, 45, "Plan")]);
  // An answer without the page (the session gone, too many requests) does not make it either.
  u.answered(
    u.sending("POST", "api/pages", { id: ID, title: "" }),
    true,
    '{"error":"unauthorized"}',
  );
  assert.deepEqual(listIn(dir), [newPage(ID, 40), page(ID, 45, "Plan")]);
  // An older server made it with an id of its own.
  u.answered(u.sending("POST", "api/pages", { id: ID, title: "" }), true, pageAnswer(REAL));
  assert.deepEqual(listIn(dir), [page(REAL, 45, "Plan")]);
  // A create without an id (an older page) is not kept, as before.
  assert.equal(u.sending("POST", "api/pages", { title: "" }), null);
});

test("a write answered after the window went is taken out of the list; a newer one of the same page stays", () => {
  const dir = folder();
  let clock = 100;
  const u = createUnsent(dir, () => clock);
  // The page sent «Hola» (kept at 90), then went with «Hola mundo» typed at 120, not yet sent.
  const ticket = u.sending("PUT", "api/pages/p1", { title: "Hola" });
  u.keep(JSON.stringify([page("p1", 90, "Hola"), page("p2", 95, "Otra")]));
  clock = 130;
  u.answered(ticket, true);
  assert.deepEqual(listIn(dir), [page("p2", 95, "Otra")]);
  // A newer write of p1, made after the answered one left, is not taken out by that answer.
  const second = u.sending("PUT", "api/pages/p2", { title: "Otra" });
  u.keep(JSON.stringify([page("p2", 95, "Otra"), page("p1", 120, "Hola mundo")]));
  u.answered(second, true);
  assert.deepEqual(listIn(dir), [page("p1", 120, "Hola mundo")]);
});

test("a list the page keeps after an answer it had not seen yet leaves that write out", () => {
  const dir = folder();
  const u = createUnsent(dir, () => 200);
  u.answered(u.sending("PUT", "api/data/rows/r1", { values: {}, body: "Texto" }), true);
  u.keep(JSON.stringify([row("r1", 150, {}, "Texto")]));
  assert.equal(listIn(dir), null);
});

test("the answer to a long note's change takes its text out, as the whole one's does (problem 411)", () => {
  const dir = folder();
  const u = createUnsent(dir, () => 200);
  u.keep(JSON.stringify([row("r1", 150, { a: "1" }, "Texto largo")]));
  const bodyPart = { of: "marca", at: 5, cut: 0, put: " largo" };
  u.answered(u.sending("PUT", "api/data/rows/r1", { values: {}, bodyPart }), true);
  assert.deepEqual(listIn(dir), [row("r1", 150, { a: "1" })]);
});

test("a server that could not be reached leaves the write kept", () => {
  const dir = folder();
  const u = createUnsent(dir, () => 300);
  const t = u.sending("PUT", "api/pages/p1", { title: "Sin red" });
  u.keep(JSON.stringify([page("p1", 290, "Sin red")]));
  u.answered(t, false);
  assert.deepEqual(listIn(dir), [page("p1", 290, "Sin red")]);
});

test("the main window's list and the peek's are kept together, a write's later fields over its earlier ones", () => {
  const dir = folder();
  const u = createUnsent(dir, () => 500);
  u.keep(JSON.stringify([page("p1", 10, "Uno"), row("r1", 20, { a: "1" })]));
  u.keep(JSON.stringify([row("r1", 30, { b: "2" }, "Texto")]));
  // An older list of the main window does not take back the peek's later text.
  u.keep(JSON.stringify([page("p1", 10, "Uno"), row("r1", 20, { a: "1" })]));
  assert.deepEqual(listIn(dir), [
    page("p1", 10, "Uno"),
    row("r1", 30, { a: "1", b: "2" }, "Texto"),
  ]);
});

test("a request from another part of the app to the same note takes out only the fields it carried (task 106)", () => {
  const dir = folder();
  let clock = 400;
  const u = createUnsent(dir, () => clock);
  // The main window kept the note's text and a property, typed without the server.
  u.keep(JSON.stringify([row("r1", 390, { lugar: "Sala 2" }, "Escrito sin red")]));
  // The peek (or a task ticked) writes the same note: one property only.
  const peek = u.sending("PUT", "api/data/rows/r1", { values: { lugar: "Sala 3" } });
  clock = 410;
  u.answered(peek, true);
  assert.deepEqual(listIn(dir), [row("r1", 390, {}, "Escrito sin red")]);
  // The window going keeps its older list again: the answered property does not come back.
  u.keep(JSON.stringify([row("r1", 390, { lugar: "Sala 2" }, "Escrito sin red")]));
  assert.deepEqual(listIn(dir), [row("r1", 390, {}, "Escrito sin red")]);
  // A page moved in the sidebar (its parent, its place) takes nothing typed with it.
  u.keep(JSON.stringify([page("p1", 395, "Nombre sin red")]));
  u.answered(u.sending("PUT", "api/pages/p1", { parent: null, position: 2 }), true);
  assert.equal(listIn(dir).length, 2);
  // A request whose body cannot be read takes out nothing.
  u.answered(u.sending("PUT", "api/data/rows/r1"), true);
  assert.equal(listIn(dir).length, 2);
  // The note's whole write, sent again, answers for the rest.
  u.answered(u.sending("PUT", "api/data/rows/r1", { values: {}, body: "Escrito sin red" }), true);
  u.answered(u.sending("PUT", "api/pages/p1", { title: "Nombre sin red" }), true);
  assert.equal(listIn(dir), null);
});

test("a page's save refused as stale with the window gone stays kept, with its base and marks, for the next start (task 209)", () => {
  const dir = folder();
  let clock = 100;
  const u = createUnsent(dir, () => clock);
  const base = { version: 3, title: "", icon: "", spec: { version: 1, blocks: [] } };
  const kept = { ...page("p1", 90, "Hola"), base, sent: ["title:1a2b3c"] };
  const stale = u.sending("PUT", "api/pages/p1", { title: "Hola", base: 3 });
  u.keep(JSON.stringify([kept]));
  clock = 130;
  u.answered(stale, taken(409), '{"error":"stale"}');
  assert.deepEqual(listIn(dir), [kept]);
  // Sent again and written: nothing of it is left (its base is no field of its own).
  const again = u.sending("PUT", "api/pages/p1", { title: "Hola", base: 4 });
  u.answered(again, taken(200), "{}");
  assert.equal(listIn(dir), null);
});

test(`quitting waits for the answers in flight, ${QUIT_WAIT_MS} ms at most`, async (t) => {
  // On a fake clock (task 116): the waits are exact and a loaded machine cannot stretch them. Only setTimeout is
  // faked; setImmediate lets the promises settle between ticks.
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const flush = () => new Promise((r) => setImmediate(r));
  const settled = (p) => {
    const s = { done: false };
    p.then(() => {
      s.done = true;
    });
    return s;
  };
  const u = createUnsent(folder());
  const none = settled(u.settle());
  await flush();
  assert.ok(none.done, "nothing in flight: no wait");
  const w = u.sending("PUT", "api/pages/p1");
  setTimeout(() => u.answered(w, true), 50);
  const answer = settled(u.settle());
  t.mock.timers.tick(49);
  await flush();
  assert.equal(answer.done, false, "settled before the answer came");
  t.mock.timers.tick(1);
  await flush();
  assert.ok(answer.done, "the answer at 50 ms was not what ended the wait");
  u.sending("PUT", "api/pages/p2");
  const never = settled(u.settle(200));
  t.mock.timers.tick(199);
  await flush();
  assert.equal(never.done, false, "an answer that never comes is waited less than 200 ms");
  t.mock.timers.tick(1);
  await flush();
  assert.ok(never.done, "an answer that never comes is waited more than 200 ms");
});

test("problem 10: what was typed in something in the trash stays kept until it goes or is let go (task 211)", () => {
  const dir = folder();
  let now = 20;
  const u = createUnsent(dir, () => now);
  u.keep(JSON.stringify([page("p1", 10, "Uno"), row("r1", 10, { nota: "A" })]));
  const ticket = u.sending("PUT", "api/pages/p1", { title: "Uno" });
  // Refused (410): the page keeps it again, marked, later than the request.
  u.answered(ticket, true, '{"error":"deleted"}');
  now = 30;
  u.keep(JSON.stringify([{ ...page("p1", 25, "Uno"), gone: true }]));
  assert.deepEqual(
    listIn(dir).map((w) => [w.path, w.gone]),
    [
      ["api/data/rows/r1", undefined],
      ["api/pages/p1", true],
    ],
  );
  u.keep(JSON.stringify([{ path: "api/pages/p1", id: "p1", kind: "page", at: 30, dropped: true }]));
  assert.deepEqual(listIn(dir), [row("r1", 10, { nota: "A" })]);
});

test("only an answer that took a write takes it out: not a session over nor a refusal (task 211)", () => {
  assert.ok([200, 201, 204].every(taken));
  assert.ok(![400, 401, 403, 404, 408, 409, 410, 429, 500, 503].some(taken));
});

test("what the page settles itself leaves the list, field by field, and an older list does not bring it back (task 211)", () => {
  const dir = folder();
  const u = createUnsent(dir, () => 20);
  const before = JSON.stringify([row("r1", 10, { a: "1", b: "2" }, "Texto")]);
  u.keep(before);
  // Refused, or held in the page's notice: that field alone.
  u.keep(JSON.stringify([{ ...row("r1", 20, { a: null }), dropped: true }]));
  assert.deepEqual(listIn(dir), [row("r1", 10, { b: "2" }, "Texto")]);
  u.keep(before);
  assert.deepEqual(listIn(dir), [row("r1", 10, { b: "2" }, "Texto")]);
  // Typed again since: kept.
  u.keep(JSON.stringify([row("r1", 30, { a: "3" })]));
  assert.deepEqual(listIn(dir), [row("r1", 30, { b: "2", a: "3" }, "Texto")]);
});

test("problem 22: two windows' writes of a row keep what each field had first (task 211)", () => {
  const dir = folder();
  const u = createUnsent(dir, () => 50);
  const cell = (at, values, was) => ({ ...row("r1", at, values), was });
  u.keep(JSON.stringify([cell(10, { a: "B", b: "1" }, { a: ["A"], b: ["0"] })]));
  u.keep(JSON.stringify([cell(20, { a: "C" }, { a: ["B"] })]));
  assert.deepEqual(listIn(dir), [cell(20, { a: "C", b: "1" }, { a: ["A", "B"], b: ["0"] })]);
  // An older list, kept later, is still the earlier one.
  u.keep(JSON.stringify([cell(5, { c: "2" }, { c: ["1"] })]));
  assert.deepEqual(listIn(dir), [
    cell(20, { a: "C", b: "1", c: "2" }, { a: ["A", "B"], b: ["0"], c: ["1"] }),
  ]);
  // One written over anything stays so.
  u.keep(JSON.stringify([row("r1", 30, { a: "D" })]));
  assert.deepEqual(listIn(dir)[0].was, { b: ["0"], c: ["1"] });
});

test("D-119 · two writes of a row keep the names of each field's, the later's first, and only of what each writes", () => {
  const dir = folder();
  const list = createUnsent(dir, () => 50);
  const cell = (at, values, ids) => ({ ...row("r1", at, values), ids });
  list.keep(JSON.stringify([cell(10, { a: "B", b: "1" }, { a: ["x"], b: ["x"] })]));
  list.keep(JSON.stringify([cell(20, { a: "C" }, { a: ["y", "x"], c: ["w"] })]));
  assert.deepEqual(listIn(dir)[0].ids, { a: ["y", "x"], b: ["x"] });
});

test("two windows' texts of a note keep what the first was made on (task 245)", () => {
  const dir = folder();
  const u = createUnsent(dir, () => 50);
  const text = (at, body, base, was) => ({ ...row("r1", at, {}, body), bodyMade: { base, was } });
  u.keep(JSON.stringify([text(10, "Uno", "Cero", ["m0"])]));
  u.keep(JSON.stringify([text(20, "Dos", "Uno", ["m0", "m1"])]));
  assert.deepEqual(listIn(dir), [text(20, "Dos", "Cero", ["m0", "m1"])]);
  // The paragraphs each knows it sent go on too (task 248).
  const own = (w, marks) => ({ ...w, bodyMade: { ...w.bodyMade, own: marks } });
  u.keep(JSON.stringify([own(text(21, "Dos", "Cero", ["m0", "m1"]), ["b1"])]));
  u.keep(JSON.stringify([own(text(22, "Dos", "Cero", ["m0"]), ["b1", "b2"])]));
  assert.deepEqual(listIn(dir), [own(text(22, "Dos", "Cero", ["m0", "m1"]), ["b1", "b2"])]);
  // One written over anything stays so, and it goes with its text.
  u.keep(JSON.stringify([row("r1", 30, { a: "1" }, "Tres")]));
  assert.deepEqual(listIn(dir), [row("r1", 30, { a: "1" }, "Tres")]);
  u.keep(JSON.stringify([text(40, "Cuatro", "Tres", ["m3"])]));
  u.answered(u.sending("PUT", "api/data/rows/r1", { body: "Cuatro" }), true, {});
  assert.deepEqual(
    listIn(dir),
    [{ ...row("r1", 40, { a: "1" }), body: undefined }].map((w) => JSON.parse(JSON.stringify(w))),
  );
});

test("problem 10: restored since, a write in the list is no longer in the trash (task 211)", () => {
  const dir = folder();
  const u = createUnsent(dir, () => 50);
  u.keep(JSON.stringify([{ ...page("p1", 10, "Uno"), gone: true }]));
  // An older list does not take the mark out; the page's later one does.
  u.keep(JSON.stringify([page("p1", 5, "Un")]));
  assert.equal(listIn(dir)[0].gone, true);
  u.keep(JSON.stringify([page("p1", 10, "Uno")]));
  assert.deepEqual(listIn(dir), [page("p1", 10, "Uno")]);
});

// ---------- a list for each window of its own (task 170, D-83) ----------
const ownFiles = (dir) => fs.readdirSync(dir).filter((n) => /^unsent-/.test(n));
const given = (w) => JSON.parse(w.give() ?? "[]");

test("two windows with the same note keep it apart, each its own, and an answer takes out only its window's (D-83)", () => {
  const dir = folder();
  const w = createUnsentWindows(dir, () => 50);
  const a = w.open();
  const b = w.open();
  w.shared.keep(JSON.stringify([row("r1", 40, {}, "principal")]));
  a.keep(JSON.stringify([row("r1", 41, {}, "una")]));
  b.keep(JSON.stringify([row("r1", 42, {}, "otra")]));
  assert.equal(listIn(dir)[0].body, "principal");
  assert.equal(JSON.parse(a.text())[0].body, "una");
  assert.equal(JSON.parse(b.text())[0].body, "otra");
  // Open, they send their own: the main window is not given them.
  assert.deepEqual(
    given(w).map((x) => x.body),
    ["principal"],
  );
  a.answered(a.sending("PUT", "api/data/rows/r1", { body: "una" }), true, "{}");
  assert.equal(a.text(), null);
  assert.equal(JSON.parse(b.text())[0].body, "otra");
  assert.equal(listIn(dir)[0].body, "principal");
});

test("what a window that has gone left is the main one's, and stays on the disk until it says that it has it", () => {
  const dir = folder();
  const w = createUnsentWindows(dir, () => 50);
  const a = w.open();
  const sent = a.sending("PUT", "api/data/rows/r1", { body: "suya" });
  a.keep(JSON.stringify([row("r1", 41, { lugar: "Sala" }, "suya"), page("p1", 42, "Plan")]));
  a.close();
  // Its answer is on its way: nobody else sends it meanwhile.
  assert.deepEqual(given(w), []);
  a.answered(sent, false, "");
  const [file] = ownFiles(dir);
  assert.deepEqual(given(w), [
    { ...row("r1", 41, { lugar: "Sala" }, "suya"), left: file },
    { ...page("p1", 42, "Plan"), left: file },
  ]);
  w.took({ file, path: "api/pages/p1" });
  // The note's values are the main window's; its text goes apart, and is said later.
  w.took({ file, path: "api/data/rows/r1", but: "body" });
  assert.deepEqual(given(w), [{ ...row("r1", 41, {}, "suya"), left: file }]);
  // Boni starts again meanwhile: still there.
  const next = createUnsentWindows(dir, () => 60);
  assert.equal(given(next).length, 1);
  next.took({ file, path: "api/data/rows/r1" });
  assert.deepEqual(ownFiles(dir), []);
  assert.equal(next.give(), null);
  next.took("nothing of a list");
  next.took(null);
});

test("two windows that have gone left the same note at the same moment: taken from one, the other's stays", () => {
  const dir = folder();
  const w = createUnsentWindows(dir, () => 50);
  for (const text of ["una", "otra"]) {
    const a = w.open();
    a.keep(JSON.stringify([row("r1", 41, {}, text)]));
    a.close();
  }
  const [one, other] = given(w);
  w.took({ file: one.left, path: one.path });
  assert.deepEqual(given(w), [other]);
});

test("a text on its way leaves its file as the server answers it, with nobody left to say so; another text's answer does not", () => {
  const dir = folder();
  const w = createUnsentWindows(dir, () => 50);
  const a = w.open();
  a.keep(JSON.stringify([row("r1", 41, {}, "suya")]));
  a.close();
  const [{ left: file, path }] = given(w);
  w.took({ file, path, sent: "suya, junta" });
  const other = w.shared.sending("PUT", path, { body: "de la principal" });
  const its = w.shared.sending("PUT", path, { body: "suya, junta" });
  w.shared.answered(other, true, "{}");
  assert.deepEqual(ownFiles(dir), [file]);
  w.shared.answered(w.shared.sending("PUT", path, { body: "suya, junta" }), false, "");
  assert.deepEqual(ownFiles(dir), [file]);
  w.shared.answered(its, true, "{}");
  assert.deepEqual(ownFiles(dir), []);
});

test("what a window left before the main one's last answer about the same note is not taken for answered", () => {
  const dir = folder();
  const w = createUnsentWindows(dir, () => 50);
  const a = w.open();
  a.keep(JSON.stringify([row("r1", 41, { lugar: "Sala" })]));
  a.close();
  const ticket = w.shared.sending("PUT", "api/data/rows/r1", { values: { lugar: "x" } });
  w.shared.answered(ticket, true, "{}");
  const [{ left: file, ...left }] = given(w);
  assert.equal(left.at, 51);
  // The main window keeps it as its own: it stays.
  w.shared.keep(JSON.stringify([left]));
  w.took({ file, path: left.path });
  assert.deepEqual(listIn(dir), [row("r1", 51, { lugar: "Sala" })]);
  assert.deepEqual(ownFiles(dir), []);
});

test("quitting waits for the answers of every window, one that has just closed too", async () => {
  const w = createUnsentWindows(folder(), () => 50);
  const a = w.open();
  const b = w.open();
  const one = a.sending("PUT", "api/pages/p1", { title: "Uno" });
  const two = b.sending("PUT", "api/pages/p2", { title: "Dos" });
  a.close();
  let done = false;
  const all = w.settle(5000).then(() => {
    done = true;
  });
  b.answered(two, true, "{}");
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(done, false);
  a.answered(one, true, "{}");
  await all;
});

test("what waits with no window to send it: this account's, of the shared list and of windows that have gone (task 280)", () => {
  const dir = folder();
  const w = createUnsentWindows(dir, () => 50);
  assert.equal(w.waiting("ejemplo"), "");
  // Another account's waits for it, and one in the trash for «Restaurar».
  w.shared.keep(
    JSON.stringify([
      { ...page("p1", 41, "De otra"), by: "segunda" },
      { ...row("r1", 41, { lugar: "Sala" }), by: "ejemplo", gone: true },
    ]),
  );
  assert.equal(w.waiting("ejemplo"), "");
  const a = w.open();
  a.keep(JSON.stringify([{ ...row("r2", 42, { lugar: "Patio" }), by: "ejemplo" }]));
  assert.equal(w.waiting("ejemplo"), "", "its window is open and sends it");
  // Signing out counts it all the same (DT-50, task 320).
  assert.deepEqual(
    JSON.parse(w.every()).map((x) => x.id),
    ["p1", "r1", "r2"],
  );
  a.close();
  assert.match(w.waiting("ejemplo"), /Patio/);
  assert.doesNotMatch(w.waiting("ejemplo"), /De otra|Sala/);
  assert.match(w.waiting("segunda"), /De otra/);
});

test("DT-48 · of what was written without network, what the answer says did not go in stays kept", () => {
  const dir = folder();
  let at = 40;
  const list = createUnsent(dir, () => at);
  const late = { ...row("r1", 40, { a: "1", b: "2", c: "3" }, "Texto"), late: true, entry: "w1" };
  list.keep(JSON.stringify([late]));
  at = 50;
  const body = { offer: true, entry: "w1", values: { a: "1", b: "2", c: "3" }, body: "Texto" };
  const answer = { row: {}, own: [9], clashed: ["a"], not: { fields: ["b"], name: "Evento" } };
  const t = list.sending("PUT", "api/data/rows/r1", body);
  list.answered(t, true, JSON.stringify({ ...answer, text: { now: "Otro" }, seq: 9 }));
  assert.deepEqual(listIn(dir), [{ ...late, values: { b: "2" } }]);
  // Written again meanwhile, it is the same write to the server.
  list.keep(JSON.stringify([{ ...row("r1", 60, { d: "4" }), late: true, entry: "w2" }]));
  assert.equal(listIn(dir)[0].entry, "w1");
  // Each column goes as it was seen the last time it was written in.
  list.keep(JSON.stringify([{ ...row("r1", 61, { b: "2" }), seen: { b: "t~4" } }]));
  list.keep(JSON.stringify([{ ...row("r1", 62, { d: "4" }), seen: { d: "t~7" } }]));
  assert.deepEqual(listIn(dir)[0].seen, { b: "t~4", d: "t~7" });
  list.keep(JSON.stringify([row("r1", 63, { d: "4" })]));
  assert.deepEqual(listIn(dir)[0].seen, { b: "t~4" });
  // Another request's answer says it all went.
  at = 70;
  const all = { ...body, values: { b: "2", d: "4" } };
  list.answered(list.sending("PUT", "api/data/rows/r1", all), true, '{"row":{},"own":[],"seq":10}');
  assert.equal(fs.existsSync(path.join(dir, FILE)), false);
});
