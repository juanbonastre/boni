/**
 * A file sent again because its answer was lost is kept once (task 315, A-24), in each way one comes in: the app's real
 * store against the real server.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Any, type App, type Device, type World, world } from "./devices.test-util.ts";

const FILES = "t_01archivos";
const own = { integrity: "user", sensitivity: "personal", origins: [] };
let w: World;
let d: Device;
let app: App;
beforeEach(async () => {
  w = await world();
  const field = (id: string, name: string, type: string) => ({
    id,
    key: name.toLowerCase(),
    name,
    type,
    label: own,
  });
  w.store.applySchema(
    {
      op: "create_type",
      type: {
        id: FILES,
        key: "archivos",
        name: "Archivos",
        fields: [
          field("f_nombre", "Nombre", "text"),
          field("f_boni_file", "Archivo", "file"),
          field("f_folder", "Carpeta", "text"),
        ],
        titleField: "f_nombre",
        sensitivity: "personal",
        schemaVersion: 1,
        label: own,
      },
    },
    { actor: "user" },
  );
  d = w.device("portatil");
  app = await d.open();
  await app.loadDataTypes();
});
afterEach(() => w.end());

const photo = (name = "foto.jpg", text = "la foto") => new File([text], name);
const kept = () =>
  (w.store.entities(FILES) as Any[]).map((e) => e.values.f_nombre as string).sort();
const lines = () => Object.values(d.state.tableUploads).flat();
const chips = () => Object.values(d.state.chatDrafts).flatMap((x: Any) => x.pointed);
const settled = () => expect.poll(() => app.filesGoing(d.state)).toBe(false);

describe("a file whose answer was lost, sent again", () => {
  for (const net of ["lost", "late"] as const)
    it(`A-24 · pasted, by «Reintentar» (${net}): one file, and the page has it once`, async () => {
      const page = (await w.call("POST", "pages", { title: "Notas" }, "portatil")).body.page.id;
      await app.openPage(page);
      d.net = (m, p) => (m === "POST" && p === "api/data/files" ? net : "up");
      await app.addFilesToPage([photo()], null);
      const { toast } = d.state;
      expect(toast?.text).toContain("foto.jpg");
      d.net = "up";
      app.pressToast();
      await settled();
      await d.deliver();
      expect(kept()).toEqual(["foto.jpg"]);
      const blocks = d.state.page?.spec.blocks.filter((b) => b.type === "file") ?? [];
      expect(blocks.map((b) => (b as Any).file)).toEqual([w.store.entities(FILES)[0].id]);
      // Pasted again on purpose, it is another.
      await app.addFilesToPage([photo()], null);
      expect(kept()).toEqual(["foto (2).jpg", "foto.jpg"]);
    });

  it("A-24 · added to a table, by adding it again: one row; another of its name and size, or the same once more, is another", async () => {
    await app.loadRows(FILES);
    const add = (f: File) => app.addFilesTo(FILES, [app.outgoing(f) as Any]);
    d.net = "lost";
    await add(photo());
    expect(lines().map((u) => u.why)).toEqual(["offline"]);
    d.net = "up";
    await add(photo());
    expect(lines()).toEqual([]);
    expect(kept()).toEqual(["foto.jpg"]);
    expect(d.state.rows[FILES]?.rows).toHaveLength(1);
    await add(photo());
    expect(kept()).toEqual(["foto (2).jpg", "foto.jpg"]);
    // As long as the one that was lost, and not it.
    d.net = "lost";
    await add(photo("acta.pdf", "uno"));
    d.net = "up";
    await add(photo("acta.pdf", "dos"));
    expect(kept()).toEqual(["acta (2).pdf", "acta.pdf", "foto (2).jpg", "foto.jpg"]);
  });

  it("A-24 · pasted, its row deleted since: «Reintentar» puts it in the page, as a new row", async () => {
    const page = (await w.call("POST", "pages", { title: "Notas" }, "portatil")).body.page.id;
    await app.openPage(page);
    d.net = (m, p) => (m === "POST" && p === "api/data/files" ? "lost" : "up");
    await app.addFilesToPage([photo()], null);
    w.store.remove(w.store.entities(FILES)[0].id, { actor: "user" });
    d.net = "up";
    app.pressToast();
    await settled();
    expect(kept()).toEqual(["foto.jpg"]);
    const blocks = d.state.page?.spec.blocks.filter((b) => b.type === "file") ?? [];
    expect(blocks.map((b) => (b as Any).file)).toEqual([w.store.entities(FILES)[0].id]);
  });

  it("A-24 · deleted since, added again: it is there again, as a new row", async () => {
    const add = () => app.addFilesTo(FILES, [app.outgoing(photo()) as Any]);
    d.net = "lost";
    await add();
    w.store.remove(w.store.entities(FILES)[0].id, { actor: "user" });
    d.net = "up";
    await add();
    expect(lines()).toEqual([]);
    expect(kept()).toEqual(["foto.jpg"]);
  });

  it("A-24 · dropped on the conversation twice at once, both lost: two files, never three or four", async () => {
    d.net = "lost";
    app.dropFiles([photo(), photo()]);
    await settled();
    expect(kept()).toHaveLength(2);
    d.net = "up";
    app.dropFiles([photo(), photo()]);
    await settled();
    expect(kept()).toEqual(["foto (2).jpg", "foto.jpg"]);
    expect(new Set(chips().map((c: Any) => c.ref.id)).size).toBe(2);
  });

  it("A-24 · given as an answer: the same row, when its upload or the answer itself was lost; to another question, another", async () => {
    const give = (question: string) =>
      app.uploadToAnswer(question, app.outgoing(photo()) as Any, () => undefined);
    d.net = "lost";
    expect(await give("p1")).toEqual({ failed: "failed" });
    d.net = "up";
    const first = await give("p1");
    expect(await give("p1")).toEqual(first);
    expect(kept()).toEqual(["foto.jpg"]);
    expect(await give("p2")).not.toEqual(first);
    expect(kept()).toEqual(["foto (2).jpg", "foto.jpg"]);
  });

  it("A-24 · chosen again with the phone's picker: one row in the table, one in the conversation", async () => {
    const phone = w.device("telefono");
    phone.picks = [photo("IMG_0042.jpg")];
    const on = await phone.open();
    await on.loadDataTypes();
    const going = () => expect.poll(() => on.filesGoing(phone.state)).toBe(false);
    for (const add of [() => on.attachFiles(), () => on.newFiles(FILES)]) {
      const before = kept().length;
      phone.net = (m) => (m === "POST" ? "lost" : "up");
      await add();
      await going();
      phone.net = "up";
      await add();
      await going();
      expect(kept()).toHaveLength(before + 1);
    }
  });
});
