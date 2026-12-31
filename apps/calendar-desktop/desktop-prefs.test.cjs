const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  boniOrigin,
  eventIn,
  loadPrefs,
  savePrefs,
  serverOrigin,
  autostartDir,
  setAutostart,
  ENTRY,
  writeWhole,
} = require("./desktop-prefs.cjs");

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "boni-desktop-"));

test("prefs default to running in the background, not starting with the session", () => {
  const dir = tmp();
  const file = path.join(dir, "desktop.json");
  assert.deepEqual(loadPrefs(file), { background: true, autostart: false, boniUrl: "" });
  savePrefs(file, { background: false, autostart: true, boniUrl: "https://boni.example.ts.net/" });
  assert.deepEqual(loadPrefs(file), {
    background: false,
    autostart: true,
    boniUrl: "https://boni.example.ts.net",
  });
  fs.writeFileSync(file, "{broken");
  assert.deepEqual(loadPrefs(file), { background: true, autostart: false, boniUrl: "" });
});

test("a file is written whole or stays as it was: never cut, for whoever reads it meanwhile (task 278)", () => {
  const file = path.join(tmp(), "kept.json");
  writeWhole(file, "uno");
  // A reader that opened it before goes on with the one it opened: the new one is another file in its place.
  const open = fs.openSync(file, "r");
  writeWhole(file, "dos");
  assert.equal(fs.readFileSync(open, "utf8"), "uno");
  assert.equal(fs.readFileSync(file, "utf8"), "dos");
  fs.closeSync(open);
  // What cannot be written leaves the one there was.
  fs.mkdirSync(`${file}.tmp`);
  assert.throws(() => writeWhole(file, "tres"));
  assert.equal(fs.readFileSync(file, "utf8"), "dos");
});

test("Boni's address for the peek: an https origin, or http only on this computer", () => {
  assert.equal(boniOrigin(" https://boni.example.ts.net/boni/ "), "https://boni.example.ts.net");
  assert.equal(boniOrigin("http://127.0.0.1:8787"), "http://127.0.0.1:8787");
  assert.equal(boniOrigin(""), "");
  for (const bad of [
    "http://boni.example.ts.net",
    "javascript:alert(1)",
    "file:///etc",
    "https://a:b@x.example",
    "no",
  ])
    assert.equal(boniOrigin(bad), null, bad);
});

test("the peek's address with none set: the origin of the server the calendar uses (task 170)", () => {
  assert.equal(serverOrigin("https://boni.example.ts.net/"), "https://boni.example.ts.net");
  assert.equal(serverOrigin("http://192.0.2.7:8787/api"), "http://192.0.2.7:8787");
  for (const none of [undefined, null, "", "no", "file:///etc", "javascript:alert(1)"])
    assert.equal(serverOrigin(none), "", String(none));
});

test("Boni starts the calendar on an event of an external calendar, and on nothing else (task 386)", () => {
  const id = "ext:c1:uid-1@ejemplo.example~20650";
  assert.equal(eventIn(["/usr/bin/boni-calendar", "--hidden", `--event=${id}`]), id);
  for (const none of [
    [],
    ["--updated"],
    ["--event="],
    ["--event=e_1"],
    [`--event=ext:${"x".repeat(1001)}`],
  ])
    assert.equal(eventIn(none), null, String(none));
});

test("starting with the session writes an autostart entry that starts hidden, and removes it", () => {
  const dir = path.join(tmp(), "autostart");
  setAutostart(dir, true, "/opt/Boni Calendar/boni-calendar");
  const text = fs.readFileSync(path.join(dir, ENTRY), "utf8");
  assert.match(text, /^Exec="\/opt\/Boni Calendar\/boni-calendar" --hidden$/m);
  assert.match(text, /^Type=Application$/m);
  setAutostart(dir, false, "x");
  assert.equal(fs.existsSync(path.join(dir, ENTRY)), false);
  setAutostart(dir, false, "x"); // removing twice is fine
});

test("the autostart folder follows XDG_CONFIG_HOME", () => {
  assert.equal(autostartDir({ XDG_CONFIG_HOME: "/tmp/cfg" }), "/tmp/cfg/autostart");
  assert.equal(autostartDir({}), path.join(os.homedir(), ".config", "autostart"));
});
