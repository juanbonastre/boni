// What was made and deleted without network, in its file, as every window and an answer with none change it.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { changeMade, dropSent, madeWaiting, noteSent, MADE_FILE } = require("./made.cjs");
const { createUnsent } = require("./unsent.cjs");

const folder = () => fs.mkdtempSync(path.join(os.tmpdir(), "boni-made-"));
const by = "ejemplo";

test("DT-45 · a write answered with its window gone waits for the page to put it over its copy, its text whole", () => {
  const dir = folder();
  const made = () => JSON.parse(fs.readFileSync(path.join(dir, MADE_FILE), "utf8"));
  const list = createUnsent(dir, () => 50);
  const typed = { path: "api/data/rows/r1", at: 40, id: "r1", kind: "row" };
  list.keep(JSON.stringify([{ ...typed, values: { lugar: "Sala" }, body: "Uno y dos." }]));
  assert.equal(list.textOf("api/data/rows/r1"), "Uno y dos.");
  const put = {
    by: "ejemplo",
    method: "PUT",
    path: "api/data/rows/r1",
    body: { values: { lugar: "Sala" }, bodyPart: { from: 3, to: 3, text: " y dos" } },
    text: list.textOf("api/data/rows/r1"),
  };
  // A server of before does not say the number of the change; another answer is no answer of a write.
  noteSent(dir, { ...put, answer: '{"ok":true}' });
  noteSent(dir, { ...put, answer: "<html>" });
  noteSent(dir, { ...put, path: "api/data/types", method: "POST", answer: '{"seq":8}' });
  assert.equal(fs.existsSync(path.join(dir, MADE_FILE)), false);
  noteSent(dir, { ...put, answer: '{"ok":true,"seq":7}' });
  assert.deepEqual(made(), [
    {
      kind: "sent",
      by: "ejemplo",
      method: "PUT",
      path: "api/data/rows/r1",
      body: { values: { lugar: "Sala" }, body: "Uno y dos." },
      answer: { ok: true, seq: 7 },
    },
  ]);
  for (let i = 0; i < 250; i++)
    noteSent(dir, { ...put, method: "DELETE", body: undefined, answer: `{"seq":${8 + i}}` });
  assert.equal(made().length, 200);
  assert.equal(made().at(-1).answer.seq, 257);
  // Back from the trash too; and what another version keeps in that file is not this one's to take out.
  fs.writeFileSync(path.join(dir, MADE_FILE), '[{"kind":"new-row","id":"n1"}]');
  const back = { ...put, method: "POST", path: "api/data/rows/r1/restore", body: {} };
  noteSent(dir, { ...back, text: undefined, answer: '{"seq":300}' });
  assert.deepEqual(
    made().map((x) => x.kind),
    ["new-row", "sent"],
  );
  dropSent(dir);
  assert.deepEqual(made(), [{ kind: "new-row", id: "n1" }]);
});

test("DT-47 · a row made here is one entry with all of it, changed as he writes, until the server has it so", () => {
  const dir = folder();
  const it = { by, id: "e_1" };
  const made = { do: "new", ...it, type: "libro", values: {}, body: "", at: 10 };
  changeMade(dir, [made]);
  const [one] = changeMade(dir, [
    { do: "edit", ...it, values: { titulo: "Uno" }, at: 20 },
    { do: "edit", ...it, values: { autor: "Ana" }, body: "Texto", at: 20 },
  ]);
  assert.deepEqual(one, {
    kind: "new-row",
    ...it,
    type: "libro",
    values: { titulo: "Uno", autor: "Ana" },
    body: "Texto",
    at: 21,
  });
  // Another account's is not this one's to change, nor one that is not there.
  const other = { ...it, by: "segunda" };
  assert.deepEqual(changeMade(dir, [{ do: "edit", ...other, values: { x: 1 }, at: 30 }]), [one]);
  // Sent, and written again before its answer: it stays, to be sent again; then it leaves.
  changeMade(dir, [{ do: "try", ...it }]);
  changeMade(dir, [{ do: "edit", ...it, values: { titulo: "Dos" }, at: 30 }]);
  const [left] = changeMade(dir, [{ do: "made", ...it, at: 21 }]);
  assert.deepEqual([left.values.titulo, left.tried, left.at], ["Dos", true, 30]);
  assert.deepEqual(changeMade(dir, [{ do: "made", ...it, at: 30 }]), []);
});

test("DT-47 · deleting a row made here leaves nothing to send, or a deletion once it was sent; both are undone", () => {
  const dir = folder();
  const it = { by, id: "e_1" };
  const made = { do: "new", ...it, type: "libro", values: { titulo: "Uno" }, body: "", at: 10 };
  const drop = {
    do: "drop",
    ...it,
    type: "libro",
    title: "Uno",
    seen: 5,
    mark: "m",
    own: [4],
    entry: "d1",
    at: 20,
  };
  assert.deepEqual(changeMade(dir, [made, drop]), []);
  const [row] = changeMade(dir, [made, { do: "try", ...it }]);
  const [gone] = changeMade(dir, [drop, { do: "own", ...it, own: [7, 4] }]);
  assert.deepEqual([gone.kind, gone.own, gone.row], ["drop-row", [4, 7], row]);
  assert.deepEqual(changeMade(dir, [{ do: "undrop", ...it }]), [row]);
  // One the server had: undone, nothing is left of it.
  const known = { ...drop, id: "e_2" };
  assert.equal(changeMade(dir, [known, { do: "undrop", by, id: "e_2" }]).length, 1);
});

test("DT-48 · an answer with its window gone tells a deletion which changes are this device's", () => {
  const dir = folder();
  changeMade(dir, [{ do: "drop", by, id: "r1", seen: 5, mark: "m", own: [], entry: "d1", at: 20 }]);
  const put = { by, method: "PUT", path: "api/data/rows/r1", body: { values: {} } };
  noteSent(dir, { ...put, answer: '{"seq":9,"own":[8,9]}' });
  const list = changeMade(dir, []);
  assert.deepEqual(
    list.map((x) => x.kind),
    ["drop-row", "sent"],
  );
  assert.deepEqual(list[0].own, [8, 9]);
  // The answer to its making too, written in and deleted since.
  const made = { by, method: "POST", path: "api/data/types/libro/rows", body: { id: "r1" } };
  noteSent(dir, { ...made, answer: '{"seq":12,"own":[12]}' });
  assert.deepEqual(changeMade(dir, [])[0].own, [8, 9, 12]);
  changeMade(dir, [{ do: "took", sent: [{ path: made.path, seq: 12 }] }]);
  // Over the copy, only that one leaves; refused, the entry says why and stays.
  const sent = [{ path: put.path, seq: 9 }];
  const [left, none] = changeMade(dir, [
    { do: "took", sent },
    { do: "why", by, id: "r1", why: { code: "x" } },
  ]);
  assert.deepEqual([left.why, none], [{ code: "x" }, undefined]);
});

test("a file cut halfway is begun again, and the account's leaving takes only what was sent", () => {
  const dir = folder();
  fs.writeFileSync(path.join(dir, MADE_FILE), '[{"kind":"sent","body":{"titulo":"Uno"');
  assert.deepEqual(changeMade(dir, []), []);
  assert.equal(fs.readFileSync(path.join(dir, MADE_FILE), "utf8"), "[]");
});

test("DT-50 · what another version keeps in these files stays in them, whatever is made, sent or left here", () => {
  const dir = folder();
  const file = path.join(dir, MADE_FILE);
  const other = { kind: "de-otra-version", by, id: "e1", at: 1 };
  fs.writeFileSync(file, JSON.stringify([other]));
  const row = { by, id: "e1", type: "t", values: {}, body: "", at: 5 };
  changeMade(dir, [{ do: "new", ...row }]);
  changeMade(dir, [
    { do: "try", by, id: "e1" },
    { do: "drop", by, id: "e1", type: "t", title: "Uno", seen: 0, mark: "", own: [], at: 6 },
  ]);
  noteSent(dir, { by, method: "PUT", path: "api/data/rows/e2", body: {}, answer: '{"seq":7}' });
  dropSent(dir);
  changeMade(dir, [{ do: "out", by, id: "e1" }]);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), [other]);
});

test("DT-47 · a row remembers each version sent with no answer, and only the one answered once it comes", () => {
  const dir = folder();
  const does = (what, more = {}) => changeMade(dir, [{ do: what, by, id: "e1", ...more }]);
  does("new", { type: "t", values: { titulo: "Uno" }, body: "", at: 5 });
  does("try");
  does("try"); // The same again: it is that one.
  does("edit", { values: { titulo: "Dos" }, at: 6 });
  does("try");
  const versions = (list) => list[0].sent.map((x) => [x.at, x.values.titulo]);
  assert.deepEqual(versions(does("edit", { values: { titulo: "Tres" }, at: 7 })), [
    [5, "Uno"],
    [6, "Dos"],
  ]);
  // Answered as it was first: what went after that may be there too, and is still this device's.
  assert.deepEqual(versions(does("made", { at: 5 })), [
    [5, "Uno"],
    [6, "Dos"],
  ]);
  assert.deepEqual(versions(does("made", { at: 6 })), [[6, "Dos"]]);
  // Deleted, what goes before the deletion is remembered in the row too.
  does("drop", { type: "t", title: "Tres", seen: 0, mark: "", own: [], entry: "e1@8", at: 8 });
  assert.deepEqual(versions([does("try")[0].row]), [
    [6, "Dos"],
    [7, "Tres"],
  ]);
});

test("a file that cannot be read this time is left as it is", () => {
  const dir = folder();
  // A folder in its place: it is there, and reading it fails.
  fs.mkdirSync(path.join(dir, MADE_FILE));
  assert.throws(() => changeMade(dir, []));
  assert.equal(madeWaiting(dir, by), "");
  assert.equal(fs.statSync(path.join(dir, MADE_FILE)).isDirectory(), true);
});
