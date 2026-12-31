/**
 * «Nuevo» in the collection of the money (D-144): the form that asks whether it is spent or earned, never an empty row
 * whose amount would be kept as income. Real store, real server.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { formOf } from "../core/shortcuts.ts";
import { type Any, type App, type Device, type World, world } from "./devices.test-util.ts";

const MONEY = "t_movimiento";
let w: World;
let d: Device;
let app: App;
const roles = (r: Any) =>
  w.store.applySchema({ op: "set_roles", type: MONEY, roles: r }, { actor: "user" });
beforeEach(async () => {
  w = await world({ money: true });
  roles({ amount: "f_amount", date: "f_date", category: "f_category" });
  d = w.device("portatil");
  app = await d.open();
  await app.loadDataTypes();
});
afterEach(() => w.end());

const amounts = () =>
  w.store.list(MONEY).flatMap((s: Any) => (s.deleted ? [] : [s.entity.values.f_amount]));
const panel = () => d.state.panel as Any;
/** Filled as he does: the form's own values, with what it started with, and these. */
async function save(kind: "gasto" | "ingreso", amount: number) {
  const form = formOf(d.state.screens["capture-expense"]);
  if (!form) throw new Error("no form");
  const values = { kind, amount, account: "efectivo", category: "cafe", ...panel().values };
  return app.submit(form, values);
}

describe("D-144 · «Nuevo» in the money's collection", () => {
  it("an expense of 14.50 lowers the balance, an income of 20 raises it", async () => {
    expect(await app.newByForm(MONEY)).toBe(true);
    expect(panel()).toMatchObject({ kind: "screen", id: "capture-expense" });
    expect(amounts()).toEqual([]);
    expect((await save("gasto", 14.5)).kind).toBe("done");
    expect(amounts()).toEqual([-14.5]);
    app.closePanel();
    await app.newByForm(MONEY);
    await save("ingreso", 20);
    expect(amounts().reduce((a: number, b: number) => a + b, 0)).toBe(5.5);
  });

  it("the form starts on the day pressed, and one with something typed in it stays as it is", async () => {
    await app.newByForm(MONEY, { f_date: "2026-12-24" });
    expect(panel().values).toEqual({ date: "2026-12-24" });
    app.markPanelEdited();
    const typed = panel();
    await app.newByForm(MONEY, { f_date: "2026-12-25" });
    expect(panel()).toBe(typed);
  });

  it("another collection's new row is a row, and so is the money's once it plays no amount", async () => {
    expect(await app.newByForm(w.T)).toBe(false);
    expect(panel()).toBeNull();
    roles({ amount: null });
    await app.loadDataTypes();
    expect(await app.newByForm(MONEY)).toBe(false);
  });

  it("with no form on the device and no network, nothing is made and it is said", async () => {
    app.useStore.setState({ screens: {} });
    d.net = "down";
    expect(await app.newByForm(MONEY)).toBe(true);
    expect(panel()).toBeNull();
    expect(d.state.toast).toBeTruthy();
    expect(amounts()).toEqual([]);
  });
});
