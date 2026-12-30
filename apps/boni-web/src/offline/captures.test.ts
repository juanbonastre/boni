/**
 * An expense noted down while the server fails (task 346): told that it could not be saved, what is corrected and saved
 * again is there once, with what it says now, had the server the first one or not. Real store, real server.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Any, type App, type Device, until, type World, world } from "./devices.test-util.ts";

let w: World;
let d: Device;
let app: App;
beforeEach(async () => {
  w = await world({ money: true });
  d = w.device("movil");
  app = await d.open();
  app.openScreen("capture-expense");
});
afterEach(() => w.end());

const FORM = {
  submit: { action: "expenses.capture" },
  sections: [],
  fields: [],
} as unknown as Parameters<App["submit"]>[0];
const spent = (amount: number, concept = "Menu") => ({
  amount,
  concept,
  account: "efectivo",
  category: "cafe",
});
/** The amounts there are, as he counts them. */
const there = () =>
  w.store
    .list("t_movimiento")
    .filter((s: Any) => !s.deleted)
    .map((s: Any) => -s.entity.values.f_amount)
    .sort((a: number, b: number) => a - b);
const POSTS = (m: string, p: string) => m === "POST" && p.endsWith("v1/actions");
const failing = (how: boolean | "before") => {
  d.fails = (m, p) => POSTS(m, p) && how;
};
const save = (amount: number, again?: Any) => app.submit(FORM, spent(amount), again);
/** With a category that is not one: the server says no. */
const wrong = (amount: number, again?: Any) =>
  app.submit(FORM, { ...spent(amount), category: "ninguna" }, again);
/** Left among the refused after the server failed on it, and «Corregir». */
async function leftRefused(amount: number) {
  const going = save(amount);
  app.closePanel();
  await going;
  const [refused] = d.state.rejected as Any[];
  await app.correctRejected(refused);
  return refused;
}
const waits = () => JSON.parse(d.files.get("queue.json") ?? "[]") as Any[];

describe.each([
  ["had it", true],
  ["did not have it", "before"],
] as const)("the server failed on it and %s", (_, how) => {
  it("corrected in the same form, it is there once, as it says now", async () => {
    failing(how);
    expect((await save(12)).kind).toBe("failed");
    expect((await save(13)).kind).toBe("failed");
    d.fails = null;
    expect((await save(14)).kind).toBe("done");
    expect(there()).toEqual([14]);
    expect(waits()).toEqual([]);
  });

  it("corrected with the network gone, it goes later and is there once", async () => {
    failing(how);
    await save(12);
    d.fails = null;
    d.net = "down";
    expect((await save(14)).kind).toBe("queued");
    d.net = "up";
    await app.sync();
    expect(there()).toEqual([14]);
  });

  it("corrected and undone before it went, neither is there", async () => {
    failing(how);
    await save(12);
    d.fails = null;
    d.net = "down";
    const r = await save(14);
    d.net = "up";
    if (r.kind === "queued") r.undo?.();
    await new Promise((ok) => setTimeout(ok, 200));
    await app.sync();
    expect(there()).toEqual([]);
    expect(waits()).toEqual([]);
  });

  it("left among the refused and corrected after a restart, it is there once, as it says now", async () => {
    failing(how);
    const going = save(12);
    app.closePanel();
    await going;
    d.fails = null;
    app = await d.open();
    await until(() => expect(d.state.rejected).toHaveLength(1));
    const refused = d.state.rejected[0] as Any;
    expect(refused.request.values.amount).toBe(12);
    await app.correctRejected(refused);
    expect((await save(14, refused)).kind).toBe("done");
    expect(there()).toEqual([14]);
    expect(waits()).toEqual([]);
  });

  it("corrected, and put back as it was, it is there once, as it says now", async () => {
    failing(how);
    const refused = await leftRefused(12);
    await save(14, refused);
    d.fails = null;
    expect((await save(12, refused)).kind).toBe("done");
    expect(there()).toEqual([12]);
    expect(waits()).toEqual([]);
  });

  it("corrected wrong first, it is there once, as it says last, in the form and from the refused", async () => {
    for (const last of [12, 15]) {
      failing(how);
      await save(12);
      d.fails = null;
      expect((await wrong(14)).kind).toBe("invalid");
      expect((await save(last)).kind).toBe("done");
      expect(there()).toEqual([last]);
      app.closePanel();
      app.openScreen("capture-expense");
      failing(how);
      const refused = await leftRefused(20);
      d.fails = null;
      expect((await wrong(14, refused)).kind).toBe("invalid");
      expect((await save(last + 1, refused)).kind).toBe("done");
      expect(there()).toEqual([last, last + 1]);
      expect(waits()).toEqual([]);
      app.closePanel();
      for (const s of w.store.list("t_movimiento"))
        if (!s.deleted) w.store.remove(s.entity.id, { actor: "user" });
      app.openScreen("capture-expense");
    }
  });

  it("corrected, or undone after it, another with the first one's values is another", async () => {
    failing(how);
    await save(12);
    d.fails = null;
    const r = await save(14);
    app.closePanel();
    app.openScreen("capture-expense");
    expect((await save(12)).kind).toBe("done");
    expect(there()).toEqual([12, 14]);
    if (r.kind === "done") r.undo?.();
    await until(() => expect(there()).toEqual([12]));
  });

  it("corrected to what another refused one says, both are kept", async () => {
    failing(how);
    const first = await leftRefused(20);
    app.closePanel();
    app.openScreen("capture-expense");
    await leftRefused(12);
    d.fails = null;
    await app.correctRejected(first);
    await save(12, first);
    expect(waits()).toHaveLength(1);
    const [other] = d.state.rejected as Any[];
    await app.retryRejected(other);
    expect(there()).toEqual([12, 12]);
  });

  it("undone while the server fails still, it is not said undone and waits", async () => {
    failing(how);
    await save(12);
    d.net = "down";
    const r = await save(14);
    d.net = "up";
    // The one corrected cannot be taken out; the correction never arrived.
    const [corrected] = waits()[0].request.replaces;
    expect(corrected).toBeTruthy();
    d.fails = (m, p) => m === "DELETE" && p.includes(corrected) && "before";
    if (r.kind === "queued") r.undo?.();
    await until(() => expect(d.state.toast).not.toBeNull());
    expect(d.state.toast?.text).not.toBe(d.state.t("shortcut.undone"));
    expect(waits()).toHaveLength(1);
  });

  it("with a server from before, which does not know what it replaces, it is there once too", async () => {
    d.old = true;
    failing(how);
    const refused = await leftRefused(12);
    d.fails = null;
    await save(14, refused);
    expect(there()).toEqual([14]);
  });

  it("saved again as it is, it is the same one", async () => {
    failing(how);
    await save(12);
    d.fails = null;
    await save(12);
    expect(there()).toEqual([12]);
  });
});

it("another expense, from another form, takes the place of none", async () => {
  failing(true);
  await save(12);
  d.fails = null;
  app.closePanel();
  app.openScreen("capture-expense");
  await save(3);
  expect(there()).toEqual([3, 12]);
});
