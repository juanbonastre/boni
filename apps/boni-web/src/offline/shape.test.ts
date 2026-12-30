/**
 * What is written on a device without network in a column that changes its shape meanwhile (docs/datos.md §11.2): its
 * kind, its list, or the collection of its row. The app's real store against the real server.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Any, type Device, until, type World, world } from "./devices.test-util.ts";

let w: World;
/** «Estado» of «Tareas»: its id. */
let estado = "";
beforeEach(async () => {
  w = await world();
  estado = await column(w.T, "Estado", ["Pendiente", "Hecho"]);
});
afterEach(() => w.end());

const ok = async (method: string, path: string, body?: unknown) => {
  const r = await w.call(method, path, body);
  expect(r.status, `${method} ${path} ${JSON.stringify(r.body)}`).toBe(200);
  return r.body;
};
const column = async (type: string, name: string, options: string[]) =>
  (
    await ok("POST", `data/types/${type}/fields`, {
      name,
      type: "select",
      options: options.map((o) => ({ name: o })),
    })
  ).id as string;
const f = (key: string) => w.F[key] as string;
const row = async (values: Record<string, unknown>) =>
  (await ok("POST", `data/types/${w.T}/rows`, { values: { [f("titulo")]: "Una", ...values } })).row
    .id as string;
/** What a row says in a column, as its table shows it. */
const says = (id: string, field = estado) => {
  const e = w.store.get(id)?.entity;
  const def = w.store.schema().types[e.type].fields.find((x: Any) => x.id === field);
  const v = e.values[field] ?? null;
  const named = (x: string) => def.options.find((o: Any) => o.id === x)?.name ?? `?${x}`;
  return v === null || !def.options ? v : [v].flat().map(named).join(", ");
};
/**
 * The app with the table in sight, columns and all: what is written in one says how they were, and that is what the
 * server goes by. The rows alone may come first, and no screen lets anybody write in them yet (task 378).
 */
async function inSight(d: Device) {
  const app = await d.open();
  await app.loadRows(w.T);
  await until(() => expect(d.state.dataTypes?.map((x) => x.id)).toContain(w.T));
  return app;
}
async function away(d: Device) {
  const app = await inSight(d);
  await d.copied();
  d.net = "down";
  await app.loadRows(w.T);
  await until(() => expect(d.state.lost).toBe(true));
  return app;
}
const back = async (d: Device) => {
  d.net = "up";
  await until(() => {
    d.tick();
    expect(d.waits()).toEqual([]);
  });
};
const change = (body: unknown) => ok("PUT", `data/types/${w.T}/fields/${estado}`, body);

describe("D-106 · a column that changed while one was without network", () => {
  const known = [
    { id: "o_pendiente", name: "Pendiente" },
    { id: "o_hecho", name: "Terminado" },
  ];
  for (const [name, go, now] of [
    ["its list is a text now", () => change({ type: "text" }), "Hecho"],
    ["its list takes several now", () => change({ type: "multiselect" }), "Hecho"],
    ["its value has another name now", () => change({ options: known }), "Terminado"],
  ] as const)
    for (const kind of ["changed", "made"] as const)
      it(`DT-48 · ${name}: a row ${kind} here says what was chosen`, async () => {
        const id = await row({});
        const d = w.device("portatil");
        const app = await away(d);
        const at = kind === "changed" ? id : (await app.addRow(w.T, {}))?.id;
        await app.editRowValue(w.T, at as string, estado, "o_hecho");
        await go();
        await back(d);
        expect(says(at as string)).toBe(now);
        expect(d.state.held).toEqual([]);
      });

  for (const kind of ["changed", "made"] as const)
    it(`DT-49 · its value was taken out: what a row ${kind} here chose waits in the notice, by its name`, async () => {
      const id = await row({});
      const d = w.device("portatil");
      const app = await away(d);
      const at = kind === "changed" ? id : (await app.addRow(w.T, {}))?.id;
      await app.editRowValue(w.T, at as string, estado, "o_hecho");
      await change({ options: known.slice(0, 1) });
      await back(d);
      expect(says(at as string)).toBeNull();
      expect(d.state.held).toMatchObject([{ kind: "cell", typed: "Hecho", name: "Estado" }]);
    });

  /** «Evento» with a list whose values have the ids of the other's and other names. */
  const listOf = async (options: { id?: string; name: string }[]) => {
    const other = await column("t_evento", "Estado", ["Hecho"]);
    expect(other).toBe(estado);
    await ok("PUT", `data/types/t_evento/fields/${other}`, { options });
  };

  it("DT-48 · its row went to a collection whose list calls that id otherwise: it is the value of its name", async () => {
    await listOf([{ id: "o_hecho", name: "Descartado" }, { name: "Hecho" }]);
    const id = await row({});
    const d = w.device("portatil");
    const app = await away(d);
    await app.editRowValue(w.T, id, estado, "o_hecho");
    await ok("PUT", `data/rows/${id}/type`, { type: "t_evento" });
    await back(d);
    expect(says(id)).toBe("Hecho");
  });

  it("DT-49 · its collection went inside one whose list has not that value: it waits in the notice, never as another", async () => {
    await listOf([{ id: "o_hecho", name: "Descartado" }, { name: "Pendiente" }]);
    const id = await row({ [estado]: "o_pendiente" });
    const d = w.device("portatil");
    const app = await away(d);
    await app.editRowValue(w.T, id, estado, "o_hecho");
    await ok("PUT", `data/types/${w.T}/parent`, { parent: "t_evento" });
    await back(d);
    expect(says(id)).toBe("Pendiente");
    expect(d.state.held).toMatchObject([{ kind: "cell", typed: "Hecho", name: "Estado" }]);
  });

  it("DT-49 · its row went where that column is another thing: nothing is written in it", async () => {
    // Made with one name, called by another since: the same id for two things.
    const one = await column(w.T, "Columna", ["Alta"]);
    const two = (await ok("POST", "data/types/t_evento/fields", { name: "Columna", type: "text" }))
      .id as string;
    expect(two).toBe(one);
    await ok("PUT", `data/types/${w.T}/fields/${one}`, { name: "Prioridad", type: "text" });
    await ok("PUT", `data/types/t_evento/fields/${two}`, { name: "Sitio" });
    const id = await row({});
    const d = w.device("portatil");
    const app = await away(d);
    await app.editRowValue(w.T, id, one, "Mucha");
    await ok("PUT", `data/rows/${id}/type`, { type: "t_evento" });
    await back(d);
    expect(says(id, one)).toBeNull();
    expect(d.state.held).toMatchObject([
      { kind: "cell", typed: "Mucha", name: "Prioridad", moved: "Evento" },
    ]);
  });

  it("DT-48 · what is chosen with the new list in sight is what it says there, also with the device's copy behind", async () => {
    await listOf([{ id: "o_hecho", name: "Descartado" }, { name: "Hecho" }]);
    const id = await row({});
    const d = w.device("portatil");
    const app = await inSight(d);
    await d.copied();
    await ok("PUT", `data/types/${w.T}/parent`, { parent: "t_evento" });
    await app.loadDataTypes();
    d.net = "down";
    await app.editRowValue(w.T, id, estado, "o_hecho");
    await back(d);
    expect(says(id)).toBe("Descartado");
    expect(d.state.held).toEqual([]);
  });

  it("D-12 · with the server there, a window that has not seen the change yet writes what it said", async () => {
    await listOf([{ id: "o_hecho", name: "Descartado" }, { name: "Hecho" }, { name: "Pendiente" }]);
    const ids = [await row({}), await row({})] as const;
    const d = w.device("portatil");
    const app = await inSight(d);
    await ok("PUT", `data/types/${w.T}/parent`, { parent: "t_evento" });
    await app.editRowValue(w.T, ids[0], estado, "o_hecho");
    expect(says(ids[0])).toBe("Hecho");
    // And the next one with what it is now in sight.
    await until(() =>
      expect(
        d.state.dataTypes?.find((t: Any) => t.id === w.T)?.fields.find((x: Any) => x.id === estado)
          ?.options,
      ).toHaveLength(3),
    );
    await app.editRowValue(w.T, ids[1], estado, "o_hecho");
    expect(says(ids[1])).toBe("Descartado");
    expect([d.waits(), d.state.held]).toEqual([[], []]);
  });

  it("D-12 · with the server there, what is typed in a row moved elsewhere never goes to another column", async () => {
    const one = await column(w.T, "Columna", ["Alta"]);
    await ok("POST", "data/types/t_evento/fields", { name: "Columna", type: "text" });
    await ok("PUT", `data/types/${w.T}/fields/${one}`, { name: "Prioridad", type: "text" });
    await ok("PUT", `data/types/t_evento/fields/${one}`, { name: "Sitio" });
    const id = await row({});
    const d = w.device("portatil");
    const app = await inSight(d);
    await ok("PUT", `data/rows/${id}/type`, { type: "t_evento" });
    await app.editRowValue(w.T, id, one, "Mucha");
    expect(says(id, one)).toBeNull();
    expect(d.state.held).toMatchObject([{ typed: "Mucha", name: "Prioridad", moved: "Evento" }]);
  });
});
