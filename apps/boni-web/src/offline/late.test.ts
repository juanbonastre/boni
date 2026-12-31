/**
 * A request that a slow network brings last, after what this device did later (docs/datos.md §11.6, D-119, task 368):
 * it does nothing, whatever the row or the expense is by then. A whole device over the real server.
 */
import { textMark } from "@boni/views";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Any, type App, type Device, until, type World, world } from "./devices.test-util.ts";

let w: World;
let d: Device;
let app: App;
beforeEach(async () => {
  w = await world({ money: true });
  d = w.device("movil");
  app = await d.open();
  await d.copied();
  await app.loadRows(w.T);
});
afterEach(() => w.end());

const f = (k: string) => w.F[k] as string;
const server = (id: string) => w.store.get(id)?.entity as Any;
const place = (id: string) => server(id).values[f("lugar")];
/** What matches leaves and has no answer; the server has it when the test says (`deliver`). Nothing else gets out. */
const slow = (is: (m: string, p: string) => boolean) => {
  d.net = (m, p) => (is(m, p) ? "late" : "down");
};
const back = () => {
  d.net = "up";
  d.tick();
};
/** Minutes pass until it holds. One that passes with a request still on its way sends nothing more: the next one does. */
const minutes = (holds: () => void) =>
  until(() => {
    d.tick();
    holds();
  });
const allSent = () => until(() => expect(d.waits()).toEqual([]));
const seedRow = async (values: Any = {}) => {
  const r = await app.addRow(w.T, { [f("titulo")]: "Una", ...values });
  const id = r?.id as string;
  await until(() => expect(server(id)).toBeTruthy());
  await d.copied();
  return id;
};
/** Everything late, the oldest the last. */
const lastFirst = async () => {
  while (d.slow) await d.deliver(d.slow - 1);
};
const put = (id: string) => (m: string, p: string) => m === "PUT" && p.includes(id);

const dead = (id: string) => server(id).deleted !== undefined;
const text = (a: App) =>
  (a.useStore.getState().rowDoc?.spec.blocks ?? []).map((b: Any) => b.text as string);
/** What he writes in the open note, and it leaves. */
const type = async (a: App, t: string) => {
  const [b] = a.useStore.getState().rowDoc?.spec.blocks ?? [];
  a.setPageBlocks([{ ...(b ?? { id: "b1", type: "text" }), text: t } as Any]);
  await a.flushRowBody();
};

describe("D-119 · a cell", () => {
  it("sent again, answered, and put back: the first request, coming last, does not bring the old value", async () => {
    const id = await seedRow({ [f("lugar")]: "casa" });
    slow(put(id));
    await app.editCell(w.T, id, f("lugar"), "oficina");
    back();
    await until(() => expect(place(id)).toBe("oficina"));
    await allSent();
    await app.editCell(w.T, id, f("lugar"), "casa");
    expect(place(id)).toBe("casa");
    await d.deliver();
    expect(place(id)).toBe("casa");
  });

  it("put back before the first was answered: neither of the late ones wins, in any order", async () => {
    const id = await seedRow({ [f("lugar")]: "casa" });
    slow(put(id));
    await app.editCell(w.T, id, f("lugar"), "oficina");
    await app.editCell(w.T, id, f("lugar"), "playa");
    await app.editCell(w.T, id, f("lugar"), "casa");
    expect(d.slow).toBeGreaterThan(1);
    back();
    await allSent();
    await lastFirst();
    expect(place(id)).toBe("casa");
  });

  it("the same, with the app closed and opened again in between", async () => {
    const id = await seedRow({ [f("lugar")]: "casa" });
    slow(put(id));
    await app.editCell(w.T, id, f("lugar"), "oficina");
    app = await d.open();
    await app.loadRows(w.T);
    await app.editCell(w.T, id, f("lugar"), "casa");
    back();
    await allSent();
    await lastFirst();
    expect(place(id)).toBe("casa");
  });

  it("another device put it back since: the request that had been done already is not done again", async () => {
    const id = await seedRow({ [f("lugar")]: "casa" });
    slow(put(id));
    await app.editCell(w.T, id, f("lugar"), "oficina");
    back();
    await until(() => expect(place(id)).toBe("oficina"));
    await allSent();
    await w.call("PUT", `data/rows/${id}`, { values: { [f("lugar")]: "casa" } }, "tableta");
    await d.deliver();
    expect(place(id)).toBe("casa");
  });

  it("what is written after is another write, though it says the same as the late one", async () => {
    const id = await seedRow({ [f("lugar")]: "casa" });
    slow(put(id));
    await app.editCell(w.T, id, f("lugar"), "oficina");
    back();
    await allSent();
    await app.editCell(w.T, id, f("lugar"), "casa");
    await app.editCell(w.T, id, f("lugar"), "oficina");
    await allSent();
    expect(place(id)).toBe("oficina");
    await d.deliver();
    expect(place(id)).toBe("oficina");
  });

  it("the late one brings what nobody wrote since, and only that", async () => {
    const id = await seedRow({ [f("lugar")]: "casa" });
    slow(put(id));
    await app.editCell(w.T, id, f("lugar"), "oficina");
    // It gets there first, by itself, and is done: the answer was all that was lost.
    await d.deliver();
    expect(place(id)).toBe("oficina");
    back();
    await allSent();
    expect(place(id)).toBe("oficina");
  });
});

describe("D-119 · a note's text", () => {
  it("written, and taken out while that was on its way: it does not come back", async () => {
    const id = await seedRow();
    const text = (body: string, was: string, ids: string[]) =>
      w.call("PUT", `data/rows/${id}`, {
        values: {},
        body,
        bodyWas: [textMark(was)],
        ids: { body: ids },
      });
    const [one, two] = [`a.${textMark("Uno")}`, `b.${textMark("")}`];
    await text("Uno", "", [one]);
    await text("", "Uno", [two, one]);
    // The mark of the text it was made on is there again.
    expect((await text("Uno", "", [one])).status).toBe(200);
    expect(server(id).body ?? "").toBe("");
  });
});

describe("D-119 · a row", () => {
  it("made here and put back to what it said first: an older version, coming last, changes nothing", async () => {
    d.net = (m) => (m === "POST" ? "late" : "up");
    const r = await app.addRow(w.T, { [f("titulo")]: "Una", [f("lugar")]: "casa" });
    const id = r?.id as string;
    for (const v of ["oficina", "casa"]) {
      await app.editCell(w.T, id, f("lugar"), v);
      await minutes(() => expect(d.slow).toBeGreaterThan(v === "oficina" ? 1 : 2));
    }
    back();
    await minutes(() => expect(d.waits()).toEqual([]));
    await lastFirst();
    expect(place(id)).toBe("casa");
  });

  it("deleted and brought back while the deletion was on its way: it stays when that comes", async () => {
    const id = await seedRow();
    slow((m) => m === "DELETE");
    await app.deleteRows(w.T, [id]);
    d.net = (m) => (m === "DELETE" ? "late" : "up");
    app.undoStep();
    await until(() => expect(d.state.rows[w.T]?.rows.some((r) => r.id === id)).toBe(true));
    back();
    await allSent();
    await d.deliver();
    expect(server(id).deleted).toBeUndefined();
    // And deleted again, it is.
    await app.deleteRows(w.T, [id]);
    expect(server(id).deleted).toBeDefined();
  });
});

describe("D-119 · an expense", () => {
  const FORM = { submit: { action: "expenses.capture" }, sections: [], fields: [] } as Any;
  const VALUES = { amount: 12, concept: "Menú", account: "efectivo", category: "cafe" };
  const isSent = (m: string, p: string) => m === "POST" && p.endsWith("v1/actions");
  const there = () =>
    w.store.list("t_movimiento").filter((e: Any) => e.entity.deleted === undefined);

  it("undone while it was on its way: it says so, and does not count when it comes", async () => {
    app.openScreen("capture-expense");
    slow(isSent);
    const r = (await app.submit(FORM, VALUES)) as Any;
    expect(r.kind).toBe("queued");
    d.net = "up";
    r.undo();
    await until(() => expect(d.state.toast?.text).toContain("Deshecho"));
    await d.deliver();
    expect(there()).toEqual([]);
  });
});

describe("D-119 · what a reviewer found (task 368)", () => {
  it("the same value written again over another's is another write than the first, which has no answer yet", async () => {
    const id = await seedRow({ [f("lugar")]: "casa" });
    d.net = (m) => (m === "PUT" ? "lost" : "up");
    await app.editCell(w.T, id, f("lugar"), "oficina");
    await w.call("PUT", `data/rows/${id}`, { values: { [f("lugar")]: "playa" } }, "tableta");
    await app.loadRows(w.T);
    await app.editCell(w.T, id, f("lugar"), "oficina", "playa");
    back();
    await allSent();
    expect(place(id)).toBe("oficina");
  });

  it("many values written while the first request is on its way: it still knows it is over", async () => {
    const id = await seedRow({ [f("lugar")]: "casa" });
    slow(put(id));
    await app.editCell(w.T, id, f("lugar"), "oficina");
    d.net = "down";
    for (let i = 0; i < 30; i++) await app.editCell(w.T, id, f("lugar"), `sala ${i}`);
    await app.editCell(w.T, id, f("lugar"), "casa");
    back();
    await allSent();
    await d.deliver();
    expect(place(id)).toBe("casa");
  });

  it("a note open here, whose text had arrived and another changed since, shows what the server has", async () => {
    const id = await seedRow();
    await app.openRow(w.T, id);
    d.net = (m) => (m === "PUT" ? "lost" : "up");
    await type(app, "Mío.");
    await w.call("PUT", `data/rows/${id}`, { body: "Mío y suyo." }, "tableta");
    back();
    await allSent();
    await until(() => expect(text(app)).toEqual(["Mío y suyo."]));
    await type(app, "Mío, suyo y más.");
    await allSent();
    expect(server(id).body.trim()).toBe("Mío, suyo y más.");
  });

  it("a text joined with another's, sent twice: the one with no answer, coming last, does not win", async () => {
    const id = await seedRow();
    await app.openRow(w.T, id);
    const own = await d.openOwn(w.T);
    await own.loadRows(w.T);
    await own.openRow(w.T, id);
    d.net = "down";
    await type(own, "Texto.");
    d.own?.close();
    await w.call("PUT", `data/rows/${id}`, { body: "De otro." }, "tableta");
    // The first is refused, as the text is another; the joined one leaves and has no answer.
    let puts = 0;
    d.net = (m) => (m === "PUT" && ++puts % 2 === 0 ? "late" : "up");
    d.tick();
    await until(() => expect(d.slow).toBeGreaterThan(0));
    back();
    await allSent();
    expect(server(id).body).toContain("Texto.");
    await w.call("PUT", `data/rows/${id}`, { body: "De otro." }, "movil");
    await lastFirst();
    expect(server(id).body.trim()).toBe("De otro.");
  });

  it("a deletion the Bandeja asks about: the request, coming last, does not delete it before he answers", async () => {
    const id = await seedRow({ [f("lugar")]: "casa" });
    slow((m) => m === "DELETE");
    await app.deleteRows(w.T, [id]);
    await w.call("PUT", `data/rows/${id}`, { values: { [f("lugar")]: "playa" } }, "tableta");
    back();
    await allSent();
    expect(w.store.journal.proposals("pending")).toHaveLength(1);
    expect(d.slow).toBeGreaterThan(0);
    await lastFirst();
    expect(dead(id)).toBe(false);
  });

  it("deleted in two places and brought back in the other: the request of this one, coming last, does nothing", async () => {
    const id = await seedRow();
    slow((m) => m === "DELETE");
    await app.deleteRows(w.T, [id]);
    await w.call("DELETE", `data/rows/${id}`, undefined, "tableta");
    back();
    await allSent();
    await w.call("POST", `data/rows/${id}/restore`, {}, "tableta");
    expect(d.slow).toBeGreaterThan(0);
    await lastFirst();
    expect(dead(id)).toBe(false);
  });

  it("deleted here, and brought back elsewhere before that came: the table shows it again", async () => {
    const id = await seedRow();
    const shown = () => !!d.state.rows[w.T]?.rows.some((r) => r.id === id);
    d.net = (m) => (m === "DELETE" ? "lost" : "up");
    await app.deleteRows(w.T, [id]);
    expect([dead(id), shown()]).toEqual([true, false]);
    await w.call("POST", `data/rows/${id}/restore`, {}, "tableta");
    back();
    await allSent();
    expect(dead(id)).toBe(false);
    await until(() => expect(shown()).toBe(true));
  });

  it("«Deshacer» that comes last, once it was deleted again, does not bring it back", async () => {
    const id = await seedRow();
    await app.deleteRows(w.T, [id]);
    expect(dead(id)).toBe(true);
    d.net = (_m, p) => (p.includes("restore") ? "late" : "up");
    app.undoStep();
    // With no answer it says so, and he presses it once more.
    await until(() => expect(d.state.toast?.text).toBe(d.state.t("db.saveError")));
    expect(d.slow).toBe(1);
    d.net = "up";
    app.undoStep();
    await until(() => expect(dead(id)).toBe(false));
    await app.loadRows(w.T);
    await app.deleteRows(w.T, [id]);
    expect(dead(id)).toBe(true);
    await d.deliver();
    expect(dead(id)).toBe(true);
  });
});
