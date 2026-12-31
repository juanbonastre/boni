/**
 * What is written on a device without network and meets what another did meanwhile (docs/datos.md §11.2 and §11.6): the
 * app's real store and the desktop's lists, against the real server.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stuckIn, waitingIn } from "../core/waits.ts";
import { type Any, type App, type Device, until, type World, world } from "./devices.test-util.ts";

let w: World;
beforeEach(async () => {
  w = await world();
});
afterEach(() => w.end());

const row = async (values: Record<string, unknown>, device = "otro") =>
  (await w.call("POST", `data/types/${w.T}/rows`, { values }, device)).body.row.id as string;
const now = (id: string) => w.store.get(id);
const shown = (d: Device) => d.state.rows[w.T]?.rows ?? [];
/** The device with «Tareas» open, its copy made, and then no network. */
async function away(d: Device) {
  const app = await d.open();
  await d.copied();
  await app.loadRows(w.T);
  d.net = "down";
  await app.loadRows(w.T);
  await until(() => expect(d.state.lost).toBe(true));
  return app;
}
/** The network is there again and all that waited has gone, but for `left`. */
const back = async (d: Device, left = 0) => {
  d.net = "up";
  d.tick();
  await until(() => expect(d.waits()).toHaveLength(left));
};

/** All that waits is sent as it is now, and no answer comes: the server took it (`lost`) or did not (`down`). */
const unheard = async (d: Device, how: "lost" | "down" | "late", has = () => true) => {
  d.net = (m) => (m === "POST" ? how : "up");
  const sent = (x: Any) => x.sent?.at(-1)?.at === x.at;
  await until(() => {
    d.tick();
    expect(d.waits().every(sent) && has()).toBe(true);
  });
  d.net = "down";
};
/** Back after that: a sending may still be ending without network, so it is asked for more than once, as each minute. */
const heard = async (d: Device) => {
  d.net = "up";
  await until(() => {
    d.tick();
    expect(d.waits()).toEqual([]);
  });
};

/** What a row's note says, and what is written in it as a person does: what the editor has, and its pause. */
const lines = (id: string) => (now(id)?.entity.body ?? "").trim().split(/\n{2,}/);
const type = (app: App, ...texts: string[]) => {
  const was = app.useStore.getState().rowDoc?.spec.blocks ?? [];
  app.setPageBlocks(
    texts.map((text, i) => ({ id: was[i]?.id ?? `nuevo${i}`, type: "text" as const, text })),
  );
  return app.flushRowBody();
};
const pending = () => w.store.journal.proposals("pending") as Any[];
const f = (key: string) => w.F[key] as string;
const titled = (title: string, more: Record<string, unknown> = {}) =>
  row({ [f("titulo")]: title, ...more });
const edit = (id: string, values: Record<string, unknown>, device = "otro") =>
  w.call("PUT", `data/rows/${id}`, { values }, device);

describe("D-106 · without network (docs/datos.md §11.2)", () => {
  it("DT-47 · a new row is in the table, can be written in, and is made once with its text when the network is back", async () => {
    const d = w.device("portatil");
    const app = await away(d);
    const made = await app.addRow(w.T, { [f("titulo")]: "Comprar pan" });
    const id = made?.id as string;
    expect(shown(d).map((r) => r.id)).toEqual([id]);
    await app.editRowValue(w.T, id, f("lugar"), "Horno");
    await app.openRow(w.T, id);
    expect(d.state.row?.values[f("titulo")]).toBe("Comprar pan");
    await type(app, "Del bueno.");
    expect(shown(d)[0]?.values[f("lugar")]).toBe("Horno");
    // One thing waits, with all of it, and not in the list an earlier app would send.
    expect(d.waits()).toMatchObject([{ kind: "new-row", id, body: "Del bueno.\n" }]);
    expect(waitingIn(d.state.waits)).toHaveLength(1);
    await back(d);
    expect(now(id)?.entity).toMatchObject({
      values: { [f("titulo")]: "Comprar pan", [f("lugar")]: "Horno" },
      body: "Del bueno.\n",
    });
    expect(shown(d).map((r) => r.id)).toEqual([id]);
    await until(() => expect(d.state.toast?.text).toBe("Enviado 1 cambio"));
    expect(waitingIn(d.state.waits)).toEqual([]);
  });

  it("DT-47 · made here and the app closed at once: the next start sends it, and an answer that was lost makes no second one", async () => {
    const d = w.device("portatil");
    let app = await away(d);
    const made = await app.addRow(w.T, { [f("titulo")]: "Comprar pan" });
    const id = made?.id as string;
    d.close();
    d.net = (m) => (m === "POST" ? "lost" : "up");
    app = await d.open();
    await until(() => expect(now(id)).toBeTruthy());
    await until(() => expect(d.state.lost).toBe(false));
    await app.loadRows(w.T);
    expect(shown(d).map((r) => r.id)).toEqual([id]);
    // Written in since, with the server having the first of it.
    await app.editRowValue(w.T, id, f("lugar"), "Horno");
    await back(d);
    expect(now(id)?.entity.values).toEqual({
      [f("titulo")]: "Comprar pan",
      [f("lugar")]: "Horno",
    });
    const { rows } = (await w.call("GET", `data/types/${w.T}/rows`)).body;
    expect(rows).toHaveLength(1);
  });

  it("DT-47 · two rows made here, one naming the other, arrive with their relation whichever goes first", async () => {
    const d = w.device("portatil");
    const app = await away(d);
    const one = (await app.addRow(w.T, { [f("titulo")]: "Una" }))?.id as string;
    const two = (await app.addRow(w.T, { [f("titulo")]: "Dos", [f("con")]: one }))?.id as string;
    await app.editRowValue(w.T, one, f("con"), two);
    const old = await titled("De antes");
    await back(d);
    expect(now(one)?.entity.values[f("con")]).toEqual(two);
    expect(now(two)?.entity.values[f("con")]).toEqual(one);
    expect(d.state.held).toEqual([]);
    expect(now(old)).toBeTruthy();
  });

  it("DT-47 · deleted before it was ever sent, it leaves nothing to send, and «Deshacer» brings it back", async () => {
    const d = w.device("portatil");
    const app = await away(d);
    const id = (await app.addRow(w.T, { [f("titulo")]: "Una" }))?.id as string;
    await app.deleteRows(w.T, [id]);
    expect([shown(d), d.waits()]).toEqual([[], []]);
    d.state.toast?.action?.run();
    await until(() => expect(shown(d).map((r) => r.id)).toEqual([id]));
    expect(d.waits()).toMatchObject([{ kind: "new-row", id }]);
    await back(d);
    expect(now(id)?.entity.deleted).toBeUndefined();
  });

  it("DT-47 · its answers lost and written in each time, no word of this device's is taken for another's, nor the first value", async () => {
    for (const [name, last] of [
      ["portatil", "Tres"],
      ["movil", "Uno"],
    ] as const) {
      const d = w.device(name);
      const app = await away(d);
      const id = (await app.addRow(w.T, { [f("titulo")]: "Uno" }))?.id as string;
      for (const [was, title, text] of [
        ["Uno", "Dos", "Primera"],
        ["Dos", last, "Segunda"],
      ] as const) {
        await unheard(d, "lost", () => now(id)?.entity.values[f("titulo")] === was);
        await app.editRowValue(w.T, id, f("titulo"), title);
        await app.openRow(w.T, id);
        await type(app, text);
      }
      await heard(d);
      expect(now(id)?.entity.values[f("titulo")]).toBe(last);
      expect(lines(id)).toEqual(["Segunda"]);
    }
    expect(pending()).toEqual([]);
  });

  it("DT-48 · task 340 · made here, its answer lost and written in elsewhere: coming back to the window as the network does, his text stays", async () => {
    const d = w.device("portatil");
    const app = await away(d);
    const id = (await app.addRow(w.T, { [f("titulo")]: "Una" }))?.id as string;
    await unheard(d, "lost", () => !!now(id));
    await w.call("PUT", `data/rows/${id}`, { body: "De otro." });
    await app.openRow(w.T, id);
    await type(app, "De aquí.");
    // The network is back, and what is on the screen is read again before what waits is sent.
    const text = () => (d.state.rowDoc?.spec.blocks ?? []).map((b: Any) => b.text);
    const from = d.asked.length;
    d.net = (m) => (m === "GET" ? "up" : "down");
    window.dispatchEvent(new Event("focus"));
    await until(() => expect(d.asked.slice(from)).toContain(`GET api/data/rows/${id}`));
    await new Promise((r) => setTimeout(r, 50));
    expect(text()).toEqual(["De aquí."]);
    await heard(d);
    await until(() => expect(lines(id).sort()).toEqual(["De aquí.", "De otro."]));
    expect(text().sort()).toEqual(["De aquí.", "De otro."]);
  });

  it("DT-48 · task 340 · made here with nothing written in it, its answer lost and written in elsewhere: once back the note says it", async () => {
    const d = w.device("portatil");
    const app = await away(d);
    const id = (await app.addRow(w.T, { [f("titulo")]: "Una" }))?.id as string;
    await unheard(d, "lost", () => !!now(id));
    await w.call("PUT", `data/rows/${id}`, { body: "De otro." });
    await app.openRow(w.T, id);
    await heard(d);
    const text = () => (d.state.rowDoc?.spec.blocks ?? []).map((b: Any) => b.text);
    await until(() => expect(text()).toEqual(["De otro."]));
    expect(lines(id)).toEqual(["De otro."]);
  });

  it("DT-47 · task 340 · made here, open in two windows and written in both: nothing of either is lost as it goes", async () => {
    const d = w.device("portatil");
    const app = await away(d);
    const id = (await app.addRow(w.T, { [f("titulo")]: "Una" }))?.id as string;
    await app.openRow(w.T, id);
    await type(app, "De la principal.");
    const own = await d.openOwn(w.T);
    await own.openRow(w.T, id);
    const blocks = own.useStore.getState().rowDoc?.spec.blocks ?? [];
    expect(blocks.map((b: Any) => b.text)).toEqual(["De la principal."]);
    own.setPageBlocks([...blocks, { id: "otro", type: "text", text: "De la otra." }]);
    await own.flushRowBody();
    // It gets there with its answer lost, and another device writes in it.
    await unheard(d, "lost", () => !!now(id));
    const there = now(id)?.entity.body ?? "";
    await w.call("PUT", `data/rows/${id}`, { body: `${there}\n\nDe otro.` });
    await heard(d);
    await until(() =>
      expect(lines(id).sort()).toEqual(["De la otra.", "De la principal.", "De otro."]),
    );
  });

  it("DT-47 · its id was somebody else's: a row of the server's changed here to name it names the new one", async () => {
    const old = await titled("Vieja");
    const d = w.device("portatil");
    const app = await away(d);
    const one = (await app.addRow(w.T, { [f("titulo")]: "Una" }))?.id as string;
    await app.editRowValue(w.T, old, f("con"), one);
    await w.call("POST", "pages", { id: one, title: "Otra cosa" });
    await heard(d);
    const { rows } = (await w.call("GET", `data/types/${w.T}/rows`)).body;
    const made = rows.find((r: Any) => r.values[f("titulo")] === "Una");
    expect(made.id).not.toBe(one);
    expect(now(old)?.entity.values[f("con")]).toBe(made.id);
    expect(d.state.held).toEqual([]);
  });

  it("DT-47 · DT-50 · a server gone back to one of before, before the copy asks again: a row is made once, by it", async () => {
    const d = w.device("portatil");
    const app = await d.open();
    await d.copied();
    await app.loadRows(w.T);
    d.old = true;
    const made = await app.addRow(w.T, { [f("titulo")]: "Una" });
    const { rows } = (await w.call("GET", `data/types/${w.T}/rows`)).body;
    expect(rows.map((r: Any) => r.id)).toEqual([made?.id]);
    expect(shown(d).map((r) => r.id)).toEqual([made?.id]);
    expect(d.waits()).toEqual([]);
    d.old = false;
    // Nor does it make one of its own whose answer is lost, to be made again by the newer server.
    const e = await d.open();
    await d.copied();
    await e.loadRows(w.T);
    d.old = true;
    d.net = (m) => (m === "POST" ? "lost" : "up");
    await e.addRow(w.T, { [f("titulo")]: "Dos" });
    d.old = false;
    await heard(d);
    const all = (await w.call("GET", `data/types/${w.T}/rows`)).body.rows;
    expect(all.map((r: Any) => r.values[f("titulo")]).toSorted()).toEqual(["Dos", "Una"]);
  });

  it("DT-47 · a request given up that gets there after a newer one takes nothing back", async () => {
    const d = w.device("portatil");
    const app = await away(d);
    const id = (await app.addRow(w.T, { [f("titulo")]: "Uno" }))?.id as string;
    await unheard(d, "late");
    await app.editRowValue(w.T, id, f("titulo"), "Dos");
    await heard(d);
    expect(d.slow).toBeGreaterThan(0);
    await d.deliver();
    expect(now(id)?.entity.values).toEqual({ [f("titulo")]: "Dos" });
  });

  it("DT-47 · deleted with neither its making nor its deletion answered, «Deshacer» once back has the row and its last words", async () => {
    for (const net of ["down", "lost"] as const) {
      const d = w.device(net === "down" ? "portatil" : "movil");
      const app = await away(d);
      const id = (await app.addRow(w.T, { [f("titulo")]: "Una" }))?.id as string;
      await unheard(d, net);
      await app.editRowValue(w.T, id, f("lugar"), "Casa");
      await app.deleteRows(w.T, [id]);
      const undo = d.state.toast?.action;
      d.net = (m) => (m === "POST" ? "down" : "up");
      await until(() => {
        d.tick();
        expect(d.waits()).toMatchObject([{ kind: "drop-row", tried: true }]);
      });
      d.net = "up";
      undo?.run();
      await until(() => expect(now(id)?.entity.values[f("lugar")]).toBe("Casa"));
      await heard(d);
      expect(now(id)?.entity.deleted).toBeUndefined();
    }
  });

  it("DT-48 · a text of a row made and deleted here that clashed is not lost when the row stays", async () => {
    const d = w.device("portatil");
    const app = await away(d);
    const id = (await app.addRow(w.T, { [f("titulo")]: "Una" }))?.id as string;
    await unheard(d, "lost", () => !!now(id));
    await w.call("PUT", `data/rows/${id}`, { values: {}, body: "Del ordenador" }, "otro");
    await app.openRow(w.T, id);
    await type(app, "De aquí");
    await app.deleteRows(w.T, [id]);
    await heard(d);
    await until(() => expect(lines(id).toSorted()).toEqual(["De aquí", "Del ordenador"]));
    expect(pending().map((p) => p.tool)).toEqual(["records.drop_anyway"]);
  });

  it("DT-47 · an id that is something else's there: the row goes with another, as it is by then, and what named it names it", async () => {
    const d = w.device("portatil");
    const app = await away(d);
    const one = (await app.addRow(w.T, { [f("titulo")]: "Una" }))?.id as string;
    await app.addRow(w.T, { [f("titulo")]: "Dos", [f("con")]: one });
    const page = await w.call("POST", "pages", { id: one, title: "Otra cosa" });
    expect(page.status).toBe(200);
    await back(d);
    const { rows } = (await w.call("GET", `data/types/${w.T}/rows`)).body;
    const by = (title: string) => rows.find((r: Any) => r.values[f("titulo")] === title);
    expect(rows).toHaveLength(2);
    expect(by("Una").id).not.toBe(one);
    expect(by("Dos").values[f("con")]).toBe(by("Una").id);
  });

  it("DT-48 · deleted and brought back with network and deleted again without it, it goes to the trash", async () => {
    const d = w.device("portatil");
    const id = await titled("Una");
    const app = await d.open();
    await d.copied();
    await app.loadRows(w.T);
    await app.deleteRows(w.T, [id]);
    d.state.toast?.action?.run();
    await until(() => expect(now(id)?.entity.deleted).toBeUndefined());
    await until(() => expect(shown(d)).toHaveLength(1));
    d.net = "down";
    await app.deleteRows(w.T, [id]);
    await back(d);
    expect(now(id)?.entity.deleted).toBeTruthy();
    expect(pending()).toEqual([]);
  });

  it("DT-48 · DT-16 · what an automation wrote there gives way, and waits in the Bandeja itself", async () => {
    const d = w.device("movil");
    const id = await titled("Una");
    const app = await away(d);
    await app.editRowValue(w.T, id, f("titulo"), "Del móvil");
    w.store.update(
      id,
      { [f("titulo")]: { value: "De la automatización", label: w.byAutomation } },
      { actor: "system", run: "r1", by: "automation:a_ejemplo" },
    );
    await back(d);
    expect(now(id)?.entity.values[f("titulo")]).toBe("Del móvil");
    expect(JSON.stringify(pending())).toContain("De la automatización");
  });

  it("DT-48 · another field changed there: both stay", async () => {
    const id = await titled("Una", { [f("lugar")]: "Aquí" });
    const d = w.device("movil");
    const app = await away(d);
    await app.editRowValue(w.T, id, f("dia"), "2027-01-10");
    await edit(id, { [f("titulo")]: "Otra" });
    await back(d);
    expect(now(id)?.entity.values).toEqual({
      [f("titulo")]: "Otra",
      [f("lugar")]: "Aquí",
      [f("dia")]: "2027-01-10",
    });
    expect(pending()).toEqual([]);
    await until(() => expect(shown(d)[0]?.values[f("titulo")]).toBe("Otra"));
  });

  it("DT-48 · the same field: what is there stays, and the device's waits in the Bandeja, said as it was sent", async () => {
    const id = await titled("Una");
    const d = w.device("movil");
    const app = await away(d);
    await app.editRowValue(w.T, id, f("titulo"), "Del móvil");
    await edit(id, { [f("titulo")]: "Del ordenador" });
    await back(d);
    expect(now(id)?.entity.values[f("titulo")]).toBe("Del ordenador");
    expect(pending()).toHaveLength(1);
    expect(d.state.held).toEqual([]);
    await until(() => expect(shown(d)[0]?.values[f("titulo")]).toBe("Del ordenador"));
    await until(() => expect(d.state.toast?.text).toBe("Enviado 1 cambio · 1 en la Bandeja"));
    const [p] = (await d.agent().proposals()) as Any[];
    expect(p.clash).toMatchObject({ who: "user:movil", late: true });
  });

  it("DT-48 · the note's text: two paragraphs both stay, and the same one is kept twice (D-76)", async () => {
    const id = await titled("Una");
    await w.call("PUT", `data/rows/${id}`, { values: {}, body: "Uno.\n\nDos." });
    const d = w.device("movil");
    const app = await d.open();
    await d.copied();
    await app.openRow(w.T, id);
    d.net = "down";
    await type(app, "Uno, aquí.", "Dos.");
    await app.editRowValue(w.T, id, f("lugar"), "Casa");
    await w.call("PUT", `data/rows/${id}`, { values: {}, body: "Uno, allí.\n\nDos.\n\nTres." });
    await back(d);
    expect(now(id)?.entity.values[f("lugar")]).toBe("Casa");
    expect(lines(id).toSorted()).toEqual(["Dos.", "Tres.", "Uno, allí.", "Uno, aquí."]);
  });

  it("DT-48 · a row deleted here goes to the trash when nobody touched it, and is asked about when somebody did", async () => {
    const [a, b] = [await titled("Una"), await titled("Otra")];
    const d = w.device("portatil");
    const app = await away(d);
    expect(await app.deleteRows(w.T, [a, b])).toBe(true);
    expect(shown(d)).toEqual([]);
    await edit(b, { [f("lugar")]: "Casa" });
    await back(d);
    expect(now(a)?.entity.deleted).toBeDefined();
    expect(now(b)?.entity.deleted).toBeUndefined();
    expect(pending().map((p) => p.tool)).toEqual(["records.drop_anyway"]);
    await until(() => expect(shown(d).map((r) => r.id)).toEqual([b]));
    const [p] = (await d.agent().proposals()) as Any[];
    expect(p.drop).toEqual({ who: "user:portatil" });
  });

  it("DT-48 · changed here without network and then deleted: its own change does not make it ask", async () => {
    const id = await titled("Una");
    const d = w.device("portatil");
    const app = await away(d);
    await app.editRowValue(w.T, id, f("lugar"), "Casa");
    await app.deleteRows(w.T, [id]);
    await back(d);
    expect(now(id)?.entity.deleted).toBeDefined();
    expect(pending()).toEqual([]);
  });

  it("DT-49 · deleted there and written here: «Fila borrada», and «Restaurar» puts what was written", async () => {
    const id = await titled("Una");
    const d = w.device("movil");
    const app = await away(d);
    await app.editRowValue(w.T, id, f("lugar"), "Casa");
    await w.call("DELETE", `data/rows/${id}`);
    await back(d, 1);
    await until(() => expect(d.state.held).toMatchObject([{ kind: "row", id }]));
    await app.restoreHeld(d.state.held[0] as Any);
    expect(now(id)?.entity).toMatchObject({ values: { [f("lugar")]: "Casa" } });
    expect(now(id)?.entity.deleted).toBeUndefined();
    await until(() => expect(d.waits()).toEqual([]));
  });

  it("DT-49 · the column deleted there: it waits in the notice, which brings the column back", async () => {
    const id = await titled("Una");
    const d = w.device("movil");
    const app = await away(d);
    await app.editRowValue(w.T, id, f("lugar"), "Casa");
    await app.editRowValue(w.T, id, f("nota"), "Algo");
    const out = await w.call("DELETE", `data/types/${w.T}/fields/${f("lugar")}`);
    expect(out.status).toBe(200);
    await back(d);
    expect(now(id)?.entity.values[f("nota")]).toBe("Algo");
    expect(d.state.held).toMatchObject([{ kind: "cell", field: f("lugar"), typed: "Casa" }]);
    expect((d.state.held[0] as Any).column).toMatchObject({ type: w.T });
    await app.replaceHeld(d.state.held[0] as Any);
    expect(now(id)?.entity.values[f("lugar")]).toBe("Casa");
    expect(d.state.held).toEqual([]);
  });

  for (const how of ["the network cut just then", "the app told of it before"])
    it(`DT-49 · typed online in a column deleted there, ${how}: it waits in the notice all the same (task 343)`, async () => {
      const id = await titled("Una");
      const d = w.device("movil");
      const app = await d.open();
      await d.copied();
      await app.loadRows(w.T);
      await w.call("DELETE", `data/types/${w.T}/fields/${f("lugar")}`);
      const told = how.startsWith("the app");
      if (told) d.holds = (m) => m === "PUT";
      else d.net = (m) => (m === "GET" ? "down" : "up");
      const saving = app.editRowValue(w.T, id, f("lugar"), "Casa");
      if (told) {
        await until(() => expect(d.coming).toHaveLength(1));
        await app.loadDataTypes();
        d.arrive();
      }
      await saving;
      expect(d.state.held).toMatchObject([
        { kind: "cell", field: f("lugar"), typed: "Casa", column: { type: w.T } },
      ]);
    });

  it("DT-49 · moved there to a collection with only some of its columns: what fits goes in, and the rest says where it is", async () => {
    const id = await titled("Una");
    const d = w.device("movil");
    const app = await away(d);
    await app.editRowValue(w.T, id, f("titulo"), "Una y media");
    await app.editRowValue(w.T, id, f("lugar"), "Casa");
    await w.call("PUT", `data/rows/${id}/type`, { type: "t_evento" });
    await back(d);
    const def = w.store.schema().types.t_evento;
    const kept = now(id)?.entity;
    expect(kept.type).toBe("t_evento");
    expect(d.state.held).toMatchObject([
      { kind: "cell", field: f("lugar"), typed: "Casa", moved: "Evento" },
    ]);
    if (def.titleField === f("titulo")) expect(kept.values[def.titleField]).toBe("Una y media");
    // The app closed and open again, it is still said.
    await d.open();
    await until(() => expect(d.state.held).toHaveLength(1));
  });

  it("DT-49 · task 340 · moved there and written here, sent twice at once: it waits in its notice, and is not sent without end", async () => {
    const id = await titled("Una");
    const d = w.device("portatil");
    const app = await d.open();
    await app.loadRows(w.T);
    await w.call("PUT", `data/rows/${id}/type`, { type: "t_evento" });
    const puts = () => d.asked.filter((a) => a === `PUT api/data/rows/${id}`).length;
    // The second one's answer comes once the first has been refused, sent to be joined and said.
    let n = 0;
    d.holds = (method) => method === "PUT" && ++n === 1;
    const written = app.editRowValue(w.T, id, f("nota"), "De aquí");
    d.tick();
    await until(() => expect(d.state.held).toMatchObject([{ id, typed: "De aquí" }]));
    await until(() => expect(d.waiting).toBe(1));
    const before = puts();
    d.arrive();
    await written;
    await new Promise((r) => setTimeout(r, 150));
    expect(puts()).toBe(before);
    expect(d.state.held).toHaveLength(1);
    expect(d.waits()).toEqual([]);
  });

  it("DT-49 · its collection deleted there: a new row waits with its reason, and «Restaurar» of the list sends it", async () => {
    const d = w.device("movil");
    const app = await away(d);
    const id = (await app.addRow(w.T, { [f("titulo")]: "Una" }))?.id as string;
    expect((await w.call("DELETE", `data/types/${w.T}`)).status).toBe(200);
    await back(d, 1);
    await until(() => expect(waitingIn(stuckIn(d.state.waits, false))).toHaveLength(1));
    const [item] = waitingIn(d.state.waits) as [Any];
    expect(item.why).toMatchObject({ code: "collection-deleted", collection: "Tareas" });
    expect(app.waitingTitle(item)).toBe("Una");
    d.tick();
    await app.restoreWaiting(item);
    await until(() => expect(now(id)?.entity.values[f("titulo")]).toBe("Una"));
    expect(d.waits()).toEqual([]);
  });

  it("DT-49 · a row changed here whose collection was deleted there: said with its collection, and «Restaurar» writes it", async () => {
    const d = w.device("movil");
    const id = await titled("Una");
    const app = await away(d);
    await app.editRowValue(w.T, id, f("lugar"), "Casa");
    await w.call("DELETE", `data/rows/${id}`);
    expect((await w.call("DELETE", `data/types/${w.T}`)).status).toBe(200);
    d.net = "up";
    d.tick();
    await until(() =>
      expect(d.state.held).toMatchObject([{ kind: "row", id, collection: "Tareas" }]),
    );
    expect(d.waits()).toMatchObject([{ values: { [f("lugar")]: "Casa" }, gone: true }]);
    await app.restoreHeld(d.state.held[0] as Any);
    await until(() => expect(now(id)?.entity.values[f("lugar")]).toBe("Casa"));
    expect(d.state.held).toEqual([]);
  });

  it("DT-49 · «Descartar» of the list: what was changed goes back, a new row goes, and a deleted one stays", async () => {
    const [a, b] = [await titled("Una"), await titled("Otra")];
    const d = w.device("movil");
    const app = await away(d);
    await app.editRowValue(w.T, a, f("titulo"), "Cambiada");
    await app.deleteRows(w.T, [b]);
    await app.addRow(w.T, { [f("titulo")]: "Nueva" });
    const list = waitingIn(d.state.waits);
    expect(list).toHaveLength(3);
    for (const x of list) await app.discardWaiting(x);
    expect(d.waits()).toEqual([]);
    await until(() =>
      expect(
        shown(d)
          .map((r) => r.values[f("titulo")])
          .toSorted(),
      ).toEqual(["Otra", "Una"]),
    );
    await back(d);
    expect([a, b].map((id) => now(id)?.entity.values[f("titulo")])).toEqual(["Una", "Otra"]);
  });

  it("DT-49 · a value and a text of a window that closed, with that note open in the other: its column deleted since, the value stays in sight", async () => {
    const id = await titled("Una");
    const d = w.device("portatil");
    const app = await away(d);
    await app.openRow(w.T, id);
    const own = await d.openOwn(w.T);
    await own.loadRows(w.T);
    await until(() => expect(own.useStore.getState().rows[w.T]?.rows).toHaveLength(1));
    await own.editRowValue(w.T, id, f("lugar"), "Horno");
    await own.openRow(w.T, id);
    await type(own, "Texto.");
    await w.call("DELETE", `data/types/${w.T}/fields/${f("lugar")}`);
    // The main window knows of it, and nothing of the other's has gone when that one closes.
    d.net = (m) => (m === "GET" ? "up" : "down");
    await app.loadDataTypes();
    expect(waitingIn(d.state.waits)).toEqual([]);
    d.net = "up";
    d.own?.close();
    await heard(d);
    await until(() => expect(JSON.stringify(d.state.held)).toContain("Horno"));
    expect(lines(id)).toEqual(["Texto."]);
  });

  for (const [where, when] of [
    ["the main window", "refused"],
    ["the main window", "said"],
    ["a window of its own", "refused"],
    ["a window of its own", "said"],
    ["the phone", "refused"],
    ["the phone", "said"],
  ] as const)
    it(`D-131 · refused as its column is gone, and the app closed as soon as it is ${when}: what ${where} had written stays`, async () => {
      const id = await titled("Una");
      const d = w.device("portatil");
      d.phone = where === "the phone";
      const app = await d.open();
      await app.loadRows(w.T);
      await d.copied();
      const its = where === "a window of its own" ? await d.openOwn(w.T) : app;
      await its.loadRows(w.T);
      await until(() => expect(its.useStore.getState().rows[w.T]?.rows).toHaveLength(1));
      await w.call("DELETE", `data/types/${w.T}/fields/${f("lugar")}`);
      let answered = false;
      if (when === "refused") {
        // Closed as it asks for the collections again, to say which column it was.
        d.holds = (m) => {
          answered ||= m === "PUT";
          return false;
        };
        d.net = (m) => {
          if (m === "GET" && answered) d.close();
          return "up";
        };
      }
      const wrote = its.editRowValue(w.T, id, f("lugar"), "Horno");
      if (when === "said") await wrote;
      else await until(() => expect(d.app).toBeNull());
      d.close();
      d.net = "up";
      await d.open();
      await until(() => expect(JSON.stringify(d.state.held)).toContain("Horno"));
      await heard(d);
      expect(d.waits()).toEqual([]);
      expect(d.state.held).toHaveLength(1);
      // «Restaurar» brings the column back with it.
      const [h] = d.state.held;
      await d.app?.replaceHeld(h as Any);
      await until(() => expect(now(id)?.entity.values[f("lugar")]).toBe("Horno"));
      expect(d.state.held).toEqual([]);
    });

  describe("D-131 · what was refused as its column is gone, on its way to the notice", () => {
    /** A device with a row in sight, whose «lugar» goes; the collections asked for again are held back. */
    const columnGone = async (phone: boolean) => {
      const id = await titled("Una");
      const d = w.device("portatil");
      d.phone = phone;
      const app = await d.open();
      await app.loadRows(w.T);
      await d.copied();
      await until(() => expect(d.state.dataTypes?.map((x) => x.id)).toContain(w.T));
      await w.call("DELETE", `data/types/${w.T}/fields/${f("lugar")}`);
      let refused = false;
      d.holds = (m, p) => {
        refused ||= m === "PUT";
        return refused && m === "GET" && p === "api/data/types";
      };
      return { id, d, app };
    };
    const inHeld = (d: Device) => d.state.held.filter((h: Any) => h.typed === "Horno").length;
    const again = async (d: Device) => {
      d.holds = null;
      d.net = "up";
      await d.open();
      await until(() => expect(inHeld(d)).toBe(1));
      await heard(d);
      expect(d.waits()).toEqual([]);
      expect(inHeld(d)).toBe(1);
    };

    for (const phone of [false, true])
      it(`the rest of the same write still being sent, ${phone ? "on the phone" : "on the computer"}`, async () => {
        const { id, d, app } = await columnGone(phone);
        // Refused whole, its first part refused alone, and the other on its way as the app is closed.
        let puts = 0;
        d.holds = (m) => m === "PUT" && ++puts === 3;
        const both = { [f("lugar")]: "Horno", [f("nota")]: "Vale" };
        void app.editRowValue(w.T, id, f("lugar"), "Horno", null, both);
        await until(() => expect(puts).toBe(3));
        await new Promise((r) => setTimeout(r, 30));
        d.close();
        await again(d);
        await until(() => expect(now(id)?.entity.values[f("nota")]).toBe("Vale"));
      });

    for (const phone of [false, true])
      it(`another cell of the row typed meanwhile, ${phone ? "on the phone" : "on the computer"}`, async () => {
        const { id, d, app } = await columnGone(phone);
        void app.editRowValue(w.T, id, f("lugar"), "Horno");
        await until(() => expect(d.waiting).toBeGreaterThan(0));
        d.net = "down";
        await app.editRowValue(w.T, id, f("nota"), "Vale");
        d.close();
        await again(d);
        await until(() => expect(now(id)?.entity.values[f("nota")]).toBe("Vale"));
      });

    for (const [how, user] of [
      ["another account comes in", "otra"],
      ["nobody is in", ""],
    ] as const)
      it(`${how} meanwhile: nothing of it is shown there, and its own account has it on coming back`, async () => {
        const { id, d, app } = await columnGone(false);
        void app.editRowValue(w.T, id, f("lugar"), "Horno");
        await until(() => expect(d.waiting).toBeGreaterThan(0));
        d.signedIn(user);
        d.arrive();
        await new Promise((r) => setTimeout(r, 50));
        expect(JSON.stringify([d.state.held, d.files.get("held-cells.json")])).not.toContain(
          "Horno",
        );
        expect(JSON.stringify(d.waits())).toContain("Horno");
        d.back();
        await until(() => {
          d.tick();
          expect(inHeld(d)).toBe(1);
        });
        await d.open();
        await until(() => expect(inHeld(d)).toBe(1));
      });

    it("its column brought back before the app opens again: it is written", async () => {
      const { id, d, app } = await columnGone(false);
      void app.editRowValue(w.T, id, f("lugar"), "Horno");
      await until(() => expect(d.waiting).toBeGreaterThan(0));
      d.close();
      await w.call("POST", `data/types/${w.T}/fields/${f("lugar")}/restore`, {});
      d.holds = null;
      await d.open();
      await until(() => expect(now(id)?.entity.values[f("lugar")]).toBe("Horno"));
      expect(d.state.held).toEqual([]);
    });
  });

  it("DT-49 · «Descartar» lets go of what was written with the device's clock ahead", async () => {
    const id = await titled("Una");
    const d = w.device("movil");
    const app = await away(d);
    const real = Date.now;
    const ahead = vi.spyOn(Date, "now").mockImplementation(() => real() + 3_600_000);
    await app.editRowValue(w.T, id, f("titulo"), "Cambiada");
    ahead.mockRestore();
    for (const x of waitingIn(d.state.waits)) await app.discardWaiting(x);
    expect(d.waits()).toEqual([]);
    await d.open();
    await back(d);
    expect(now(id)?.entity.values[f("titulo")]).toBe("Una");
  });

  it("DT-50 · answered with another account in, nothing of what was sent is put in that one", async () => {
    const [id, gone] = [await titled("Una"), await titled("Otra")];
    const d = w.device("movil");
    const app = await away(d);
    await app.editRowValue(w.T, id, f("titulo"), "Cambiada");
    await app.addRow(w.T, { [f("titulo")]: "Nueva" });
    await app.deleteRows(w.T, [gone]);
    // Whatever goes first, all that is on its way is answered with the other in.
    let sent = 0;
    d.net = (m) => {
      if (m !== "GET" && sent++ === 0) setTimeout(() => d.signedIn("otra"), 0);
      return sent && m === "GET" ? "down" : "up";
    };
    await until(() => {
      d.tick();
      expect(d.state.settings.user).toBe("otra");
    });
    await new Promise((r) => setTimeout(r, 50));
    expect(JSON.stringify(d.state.rows)).not.toMatch(/Cambiada|Nueva/);
    expect(d.state.toast?.text ?? "").not.toMatch(/Enviado/);
    expect(d.disk("made-offline.json")).not.toContain('"by":"otra"');
    d.signedIn("ejemplo");
    await heard(d);
    const { rows } = (await w.call("GET", `data/types/${w.T}/rows`)).body;
    expect(rows.map((r: Any) => r.values[f("titulo")]).toSorted()).toEqual(["Cambiada", "Nueva"]);
  });

  it("DT-50 · a server that does not know how: what is made and deleted here waits in sight, and nothing of it is sent", async () => {
    const id = await titled("Una");
    const d = w.device("movil");
    const app = await away(d);
    await app.addRow(w.T, { [f("titulo")]: "Nueva" });
    await app.deleteRows(w.T, [id]);
    d.net = "up";
    d.old = true;
    d.tick();
    await until(() => expect(d.state.waitsOld).toBe(true));
    expect(waitingIn(stuckIn(d.state.waits, d.state.waitsOld))).toHaveLength(2);
    expect(d.asked.filter((a) => /^(POST api.data.types|DELETE)/.test(a))).toEqual([]);
    d.old = false;
    await back(d);
    expect(now(id)?.entity.deleted).toBeDefined();
  });

  it("D-65 · task 320 · killed right after the server refused what another had changed, nothing typed is lost", async () => {
    const id = await titled("Una", { [f("lugar")]: "Aquí" });
    const d = w.device("portatil");
    const app = await d.open();
    await d.copied();
    await app.loadRows(w.T);
    await app.openRow(w.T, id);
    await w.call("PUT", `data/rows/${id}`, { body: "De otro." }, "otro");
    // The first is refused; the app goes as it sends it again, joined.
    let puts = 0;
    d.net = (m) => {
      if (m !== "PUT" || ++puts === 1) return "up";
      d.close();
      return "down";
    };
    void type(app, "Mío.");
    await until(() => expect(puts).toBe(2));
    expect(d.waits()).toMatchObject([{ kind: "row", id }]);
    d.net = "up";
    await d.open();
    await heard(d);
    expect(lines(id).toSorted()).toEqual(["De otro.", "Mío."]);

    // The same of a cell: it waits in the notice, where the app keeps it.
    const again = d.app as App;
    await again.loadRows(w.T);
    await edit(id, { [f("lugar")]: "Allí" });
    d.diesAt = "PUT";
    void again.editRowValue(w.T, id, f("lugar"), "Lejos");
    await until(() => expect(d.app).toBeNull());
    await d.open();
    await until(() => expect(JSON.stringify([d.waits(), d.state.held])).toContain("Lejos"));
    expect(now(id)?.entity.values[f("lugar")]).toBe("Allí");
  });

  it("DT-50 · signing out counts what waits in every window, each page or row once", async () => {
    const [a, b] = [await titled("Una"), await titled("Otra")];
    const d = w.device("portatil");
    const app = await away(d);
    const own = await d.openOwn(w.T);
    await own.loadRows(w.T);
    await until(() => expect(own.useStore.getState().rows[w.T]?.rows).toHaveLength(2));
    await app.editRowValue(w.T, a, f("titulo"), "Una mía");
    await own.editRowValue(w.T, a, f("lugar"), "Horno");
    await own.editRowValue(w.T, b, f("titulo"), "Otra mía");
    await own.addRow(w.T, { [f("titulo")]: "Nueva" });
    for (const x of [app, own]) {
      const out = x.logout();
      await until(() => expect(x.useStore.getState().leaving?.n).toBe(3));
      x.useStore.getState().leaving?.answer(false);
      await out;
    }
    expect(d.loggedOut).toBe(0);
  });

  it("DT-50 · signing out with something to send asks first, and it waits for the same account", async () => {
    const d = w.device("movil");
    const app = await away(d);
    await app.addRow(w.T, { [f("titulo")]: "Nueva" });
    const out = app.logout();
    await until(() => expect(d.state.leaving?.n).toBe(1));
    d.state.leaving?.answer(false);
    await out;
    expect([d.state.leaving, d.loggedOut]).toEqual([null, 0]);
    const sure = app.logout();
    await until(() => expect(d.state.leaving?.n).toBe(1));
    d.state.leaving?.answer(true);
    await sure;
    expect([d.loggedOut, d.waits().length]).toEqual([1, 1]);
  });
});
