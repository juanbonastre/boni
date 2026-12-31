const test = require("node:test");
const assert = require("node:assert/strict");
const {
  calendarEvent,
  linkIn,
  outsideLink,
  peekScreen,
  screenOfUrl,
  windowScreen,
} = require("./links.cjs");

test("an outside address opens in the system's browser only when it is http(s) and short (task 55)", () => {
  assert.equal(
    outsideLink("https://mail.google.com/mail/u/0/#search/rfc822msgid:a%40x.example"),
    true,
  );
  assert.equal(outsideLink("http://example.edu/orden"), true);
  for (const bad of [
    "boni://note?id=x",
    "file:///etc/passwd",
    "javascript:alert(1)",
    "https://example.edu/a b",
    `https://example.edu/${"x".repeat(2000)}`,
    42,
    null,
  ])
    assert.equal(outsideLink(bad), false, String(bad));
});

test("only the id of an event of an external calendar goes to Boni Calendar (task 386)", () => {
  for (const id of ["ext:c1:uid-1@ejemplo.example", "ext:c1:una clase; rm -rf ~~20650"])
    assert.equal(calendarEvent(id), true, id);
  for (const bad of [
    "e_1",
    "--updated",
    "ext:",
    "ext:a\nb",
    "ext:a\0b",
    `ext:${"x".repeat(1001)}`,
    null,
  ])
    assert.equal(calendarEvent(bad), false, String(bad));
});

test("a boni:// link opens a record by its id, nothing else (notes have no paths)", () => {
  const id = "e_01m5m5fkq7w3mhh4ywc6aa22zz";
  assert.deepEqual(screenOfUrl(`boni://note?id=${id}`), { screen: `note:${id}`, peek: false });
  assert.equal(screenOfUrl(`boni://note?id=${id}&peek=1`)?.peek, true);
  for (const bad of [
    "boni://note?path=agenda%2Fdocencia%2Fclase.md",
    "boni://note?id=..%2Fsecreto",
    "boni://note?id=a%2Fb",
    "boni://note",
    "boni://settings?id=x",
    "https://example.com/?id=e_1",
    "no es una url",
    "boni://note?id=a%0Ab",
    `boni://note?id=${"a".repeat(101)}`,
  ])
    assert.equal(screenOfUrl(bad), null, bad);
});

test("boni://peek?hide=1 puts the peek away, nothing more", () => {
  assert.deepEqual(screenOfUrl("boni://peek?hide=1"), { hidePeek: true });
  assert.equal(screenOfUrl("boni://peek"), null);
  assert.equal(screenOfUrl("boni://peek?hide=0"), null);
});

test("boni://proposal opens a proposal of the inbox by its id, nothing else", () => {
  const id = "0b6f1c2e-5d4a-4c8e-9f10-123456789abc";
  assert.deepEqual(screenOfUrl(`boni://proposal?id=${id}&peek=1`), {
    screen: `proposal:${id}`,
    peek: true,
  });
  assert.equal(screenOfUrl(`boni://proposal?id=${id}`)?.peek, false);
  for (const bad of [
    "boni://proposal",
    "boni://proposal?id=",
    "boni://proposal?id=a%2Fb",
    "boni://proposal?id=note%3Aa.md",
    `boni://proposal?id=${"a".repeat(101)}`,
  ])
    assert.equal(screenOfUrl(bad), null, bad);
});

test("finds the link among the arguments of a start", () => {
  assert.equal(linkIn(["/opt/Boni/boni", "--background"]), undefined);
  assert.equal(linkIn(["/opt/Boni/boni", "boni://note?id=e_1"]), "boni://note?id=e_1");
});

test("the page opens in the peek only a note or a proposal by a plain id (task 30)", () => {
  assert.equal(peekScreen("note:t_ejemplo_1"), "note:t_ejemplo_1");
  assert.equal(peekScreen("proposal:p-1"), "proposal:p-1");
  for (const bad of [
    "note:../secreto",
    "settings",
    "note:",
    "chart:x",
    7,
    null,
    `note:${"a".repeat(101)}`,
  ])
    assert.equal(peekScreen(bad), null);
});

test("a window of its own opens only a page or a collection by a plain id (task 170, I-47)", () => {
  assert.equal(windowScreen("page:p_ejemplo-1"), "page:p_ejemplo-1");
  assert.equal(windowScreen("collection:t_libro"), "collection:t_libro");
  for (const bad of [
    "note:e_1",
    "page:",
    "page:a/b",
    "settings",
    "",
    null,
    7,
    `page:${"a".repeat(101)}`,
  ])
    assert.equal(windowScreen(bad), null);
});
