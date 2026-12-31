import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dayToIso, type Row, systemTimeZone, todayIn } from "@boni/calendar";
import { label, MAX_TEXT } from "@boni/entities";
import { openUserStore, StoreError, type UserStore } from "@boni/store";
import { PAGE_LIMITS } from "@boni/views";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { AgentHost } from "./agent.ts";
import { addUser } from "./auth.ts";
import { type Changes, calendarDefs, StoreCalendar } from "./calendarStore.ts";
import { type Db, openDb } from "./db.ts";
import { Feeds } from "./feeds.ts";
import { makeServer } from "./http.ts";
import { calendarDef, seed } from "./seed.test-util.ts";

/** Writing through the server (BONI_WRITE): into the account's own collections, with a version check per row. */
const LESSON = "agenda/docencia/2026-10-19 Clase de ejemplo.md";
const lesson = `---\ntitle: "Clase de ejemplo"\ndate: "2026-10-19"\nstartTime: "10:00"\nendTime: "11:00"\nlocation: "Aula 1"\nnotion_id: "x"\ncompleted:\n---\n## Notas\n`;

let dir: string;
let db: Db;
let host: AgentHost;
let store: UserStore;
let lessonId: string;
let base: string;
let close: () => Promise<void>;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-server-write-"));
  db = openDb(":memory:");
  addUser(db, "elena", "una contraseña larga de ejemplo");
  host = new AgentHost({ dataDir: dir, providers: null });
  store = host.store(1);
  const ids = seed(
    store,
    [
      {
        key: "docencia",
        name: "Docencia",
        folder: "agenda/docencia/",
        calendar: calendarDef("docencia", "Docencia", "agenda/docencia"),
      },
    ],
    { [LESSON]: lesson },
  );
  lessonId = ids.get(LESSON) as string;
  const server = makeServer({
    db,
    write: true,
    key: randomBytes(32),
    feeds: new Feeds(async () => ""),
    agent: host,
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = () =>
    new Promise((r) => {
      server.closeAllConnections();
      server.close(() => r());
    });
});

afterAll(async () => {
  await close();
  host.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

async function session(device = "prueba") {
  const r = await fetch(`${base}/api/login`, {
    method: "POST",
    body: JSON.stringify({ user: "elena", password: "una contraseña larga de ejemplo", device }),
  });
  return ((await r.json()) as { token: string }).token;
}
const auth = (token: string) => ({ authorization: `Bearer ${token}` });
async function snapshot(token: string, url = base) {
  return (await (await fetch(`${url}/api/snapshot`, { headers: auth(token) })).json()) as {
    version: number;
    rows: Row[];
    views: { id: string; readOnly?: boolean; reminders?: { timed: unknown[] } }[];
  };
}
async function apply(token: string, baseVersion: number, changes: unknown[]) {
  const r = await fetch(`${base}/api/apply`, {
    method: "POST",
    headers: auth(token),
    body: JSON.stringify({ base: baseVersion, changes }),
  });
  return {
    status: r.status,
    body: (await r.json()) as {
      version?: number;
      aliases?: Record<string, string>;
      conflict?: string[];
    },
  };
}
const values = (id: string) => store.get(id)?.entity.values ?? {};

describe("writing through the server", () => {
  it("changes only the edited properties of an entry, and the calendars are writable", async () => {
    const token = await session();
    const snap = await snapshot(token);
    expect(snap.views.every((v) => !v.readOnly)).toBe(true);
    const row = snap.rows.find((r) => r.id === lessonId) as Row;
    const r = await apply(token, snap.version, [
      { op: "upsert", row: { ...row, values: { ...row.values, location: "Aula 2" } } },
    ]);
    expect(r.status).toBe(200);
    expect(r.body.version).toBeGreaterThan(snap.version);
    expect(values(lessonId)).toMatchObject({
      f_location: "Aula 2",
      f_notion_id: "x",
      f_title: "Clase de ejemplo",
    });
    const labels = store.get(lessonId)?.labels;
    expect(labels?.f_location?.integrity).toBe("user");
    expect(labels?.f_title?.integrity).toBe("imported"); // untouched

    // The same device writes again with the version it had: its own write is not a conflict.
    const again = await apply(token, snap.version, [
      { op: "upsert", row: { ...row, values: { ...row.values, location: "Aula 3" } } },
    ]);
    expect(again.status).toBe(200);
    expect(values(lessonId).f_location).toBe("Aula 3");
  });

  it("D-75 · tells two browsers apart, though both are «navegador»: what waited in one never writes over the other's change", async () => {
    const [one, two] = [await session("navegador"), await session("navegador")];
    const snap = await snapshot(one);
    const row = snap.rows.find((r) => r.id === lessonId) as Row;
    const as = (change: object) => [
      { op: "upsert" as const, row: { ...row, values: { ...row.values, ...change } } },
    ];
    expect((await apply(two, snap.version, as({ location: "Sala nueva" }))).status).toBe(200);
    const late = await apply(one, snap.version, as({ title: "Sin red", location: "Sala vieja" }));
    expect(late.status).toBe(409);
    expect(late.body.conflict).toEqual([lessonId]);
    expect(values(lessonId).f_location).toBe("Sala nueva");
    // Another property alone goes in beside it (DT-15).
    expect((await apply(one, snap.version, as({ title: "Sin red" }))).status).toBe(200);
    expect(values(lessonId)).toMatchObject({ f_location: "Sala nueva", f_title: "Sin red" });
    // Nor over what Boni itself, in a browser, wrote meanwhile.
    const now = await snapshot(one);
    store.update(
      lessonId,
      { f_location: { value: "Aula 3", label: label("user", "personal", []) } },
      { actor: "user", device: "navegador" },
    );
    expect((await apply(one, now.version, as({ location: "Aula 4" }))).status).toBe(409);
    expect(values(lessonId).f_location).toBe("Aula 3");
  });

  it("refuses to write over an entry changed elsewhere after the device's version", async () => {
    const token = await session();
    const other = await session("otro"); // another device of the same account
    const snap = await snapshot(token);
    const row = snap.rows.find((r) => r.id === lessonId) as Row;
    // Changed in Boni (a page, the MCP) after this device took its snapshot.
    store.update(
      lessonId,
      { $body: { value: "## Notas\nEscrito en Boni", label: label("user", "personal", []) } },
      { actor: "user", device: "boni" },
    );
    const r = await apply(token, snap.version, [
      {
        op: "upsert",
        row: { ...row, body: "Otro texto", values: { ...row.values, title: "Pisada" } },
      },
    ]);
    expect(r.status).toBe(409);
    expect(r.body.conflict).toEqual([lessonId]);
    expect(store.get(lessonId)?.entity.body).toContain("Escrito en Boni");
    expect(values(lessonId).f_title).not.toBe("Pisada");
    // With the new version it goes through; a change by another device also counts as a conflict.
    const fresh = await snapshot(other);
    const row2 = fresh.rows.find((x) => x.id === lessonId) as Row;
    expect(
      (
        await apply(other, fresh.version, [
          { op: "upsert", row: { ...row2, values: { ...row2.values, title: "Bien" } } },
        ])
      ).status,
    ).toBe(200);
    expect(
      (
        await apply(token, fresh.version, [
          { op: "upsert", row: { ...row2, values: { ...row2.values, title: "Pisada" } } },
        ])
      ).status,
    ).toBe(409);
  });

  it("makes an entry of a new row and says its id; a removed row goes to Boni's trash", async () => {
    const token = await session();
    const snap = await snapshot(token);
    const model = snap.rows.find((r) => r.id === lessonId) as Row;
    const draft: Row = {
      ...model,
      id: "ev-temporal-1",
      values: { title: "Cena inventada", date: "2026-10-24", startTime: "21:00", endTime: "23:00" },
    };
    const r = await apply(token, snap.version, [{ op: "upsert", row: draft }]);
    expect(r.status).toBe(200);
    // Its id is the record's: no note path is made up for it.
    const id = r.body.aliases?.["ev-temporal-1"] as string;
    expect(id).toMatch(/^e_/);
    const made = (await snapshot(token)).rows.find((x) => x.id === id);
    // Its collection's new rows get the area.
    expect(made?.values).toMatchObject({ title: "Cena inventada", area: "[[docencia]]" });
    expect(store.get(id)?.entity.values.f_vault_path).toBeUndefined();

    const now = await snapshot(token);
    const del = await apply(token, now.version, [{ op: "remove", collectionId: "docencia", id }]);
    expect(del.status).toBe(200);
    expect((await snapshot(token)).rows.some((x) => x.id === id)).toBe(false);
    expect(store.get(id)?.entity.deleted).toBeDefined();
  });
});

describe("a request the server cannot take whole", () => {
  const newRow = (model: Row, id: string, title: string): Row => ({
    ...model,
    id,
    values: { title, date: "2026-10-26", startTime: "09:00", endTime: "10:00" },
  });

  it("a removal of what another device already removed is taken, and the new event sent with it is made", async () => {
    const tab = await session("pestaña");
    const other = await session("otra-pestaña");
    const snap = await snapshot(tab);
    const model = snap.rows.find((r) => r.id === lessonId) as Row;
    const made = await apply(tab, snap.version, [
      { op: "upsert", row: newRow(model, "ev-mdpqz1-a7k2c", "Para borrar") },
    ]);
    const gone = made.body.aliases?.["ev-mdpqz1-a7k2c"] as string;
    const old = await snapshot(tab);
    // The other tab sends the removal first.
    expect(
      (await apply(other, old.version, [{ op: "remove", collectionId: "docencia", id: gone }]))
        .status,
    ).toBe(200);
    // This one, with the version it had, sends the same removal and a new event.
    const r = await apply(tab, old.version, [
      { op: "remove", collectionId: "docencia", id: gone },
      { op: "upsert", row: newRow(model, "ev-mdpqz2-b8m3d", "Recién creado") },
    ]);
    expect(r.status).toBe(200);
    const fresh = r.body.aliases?.["ev-mdpqz2-b8m3d"] as string;
    expect(values(fresh)).toMatchObject({ f_title: "Recién creado" });
    expect(store.get(gone)?.entity.deleted).toBeDefined();
  });

  it("a removal undone before it was heard back, each sent on its own with the version it had: the record comes back whole", async () => {
    const tab = await session("portátil");
    const snap = await snapshot(tab);
    const model = snap.rows.find((r) => r.id === lessonId) as Row;
    const made = await apply(tab, snap.version, [
      { op: "upsert", row: newRow(model, "ev-mdpqz6-f2r7h", "Borrado sin querer") },
    ]);
    const id = made.body.aliases?.["ev-mdpqz6-f2r7h"] as string;
    store.update(
      id,
      { $body: { value: "Escrito en Boni", label: label("user", "personal", []) } },
      { actor: "user" },
    );
    const old = await snapshot(tab);
    const row = old.rows.find((r) => r.id === id) as Row;
    const removed = await apply(tab, old.version, [{ op: "remove", collectionId: "docencia", id }]);
    expect(removed.status).toBe(200);
    expect(store.get(id)?.entity.deleted).toBeDefined();
    const undone = await apply(tab, old.version, [{ op: "upsert", row }]);
    expect(undone.status).toBe(200);
    // The same record, out of the trash; no copy of it.
    expect(undone.body.aliases).toEqual({});
    expect(store.get(id)?.entity.deleted).toBeUndefined();
    expect(store.get(id)?.entity.body).toBe("Escrito en Boni");
    const now = await snapshot(tab);
    expect(
      now.rows.filter((r) => r.values.title === "Borrado sin querer").map((r) => r.id),
    ).toEqual([id]);
    // For another device it is a change of its own: an edit made before it heard is a conflict.
    const other = await session("móvil");
    expect(
      (
        await apply(other, old.version, [
          { op: "upsert", row: { ...row, values: { ...row.values, location: "Aula 4" } } },
        ])
      ).status,
    ).toBe(409);
  });

  it("a value over a limit is a client error with its reason, and nothing of the request is written", async () => {
    const token = await session();
    const snap = await snapshot(token);
    const model = snap.rows.find((r) => r.id === lessonId) as Row;
    const before = snap.rows.length;
    const r = await apply(token, snap.version, [
      { op: "upsert", row: newRow(model, "ev-mdpqz3-c9n4e", "Correcto") },
      { op: "upsert", row: { ...model, values: { ...model.values, location: "Aula 7" } } },
      { op: "upsert", row: newRow(model, "ev-mdpqz4-d0p5f", "x".repeat(MAX_TEXT + 1)) },
    ]);
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({
      error: "invalid",
      message: expect.stringContaining("too long"),
    });
    const after = await snapshot(token);
    expect(after.rows).toHaveLength(before);
    expect(values(lessonId).f_location).not.toBe("Aula 7");
    // The limit itself is taken.
    const ok = await apply(token, after.version, [
      { op: "upsert", row: newRow(model, "ev-mdpqz5-e1q6g", "x".repeat(MAX_TEXT)) },
    ]);
    expect(ok.status).toBe(200);
  });
});

describe("a body too large", () => {
  it("problem 545 · is read to its end and answered 413 with its reason, on any route, and the server goes on", async () => {
    const token = await session();
    const text = "x".repeat(PAGE_LIMITS.size + 1);
    for (const [method, path] of [
      ["PUT", "/api/pages/e_01jfx3k9w2m4n6p8q0r2s4t6v8"],
      ["POST", "/api/apply"],
    ] as const) {
      const r = await fetch(`${base}${path}`, {
        method,
        headers: auth(token),
        body: JSON.stringify({ title: text }),
      });
      expect(r.status).toBe(413);
      expect(await r.json()).toEqual({ error: "too-large", max: PAGE_LIMITS.size });
    }
    expect((await snapshot(token)).rows.length).toBeGreaterThan(0);
  });
});

describe("the server topping up a series", () => {
  it("says a value the store refuses, as its own error, instead of passing over it", async () => {
    const own = openUserStore(":memory:");
    const day = dayToIso(todayIn(systemTimeZone()) - 7);
    seed(
      own,
      [
        {
          key: "docencia",
          name: "Docencia",
          folder: "agenda/docencia/",
          calendar: calendarDef("docencia", "Docencia", "agenda/docencia"),
        },
      ],
      {
        [`agenda/docencia/${day} Tutoría semanal.md`]: `---\ntitle: "Tutoría semanal"\ndate: "${day}"\nstartTime: "09:00"\nendTime: "09:30"\nseries: "s-tutoria"\nseries_rule: "FREQ=WEEKLY"\ncompleted:\n---\n`,
      },
    );
    const cal = new StoreCalendar(own, { write: true, pollMs: 60_000 });
    const create = vi.spyOn(own, "create").mockImplementation(() => {
      throw new StoreError("invalid", "f_title: text too long");
    });
    try {
      await expect(cal.topUpSeries()).rejects.toThrow("text too long");
    } finally {
      create.mockRestore();
      cal.close();
      own.close();
    }
  });
});

describe("a write that changes the schema (a new event that brings a column)", () => {
  /** One calendar with two entries and nothing in a column «tema», which a write adds; what the devices hear. */
  async function withTwo(
    check: (o: {
      own: UserStore;
      cal: StoreCalendar;
      heard: Changes[];
      snap: Awaited<ReturnType<StoreCalendar["snapshot"]>>;
      row: (title: string) => Row;
    }) => Promise<void>,
  ) {
    const own = openUserStore(":memory:");
    const entry = (title: string, start: string) =>
      `---\ntitle: "${title}"\ndate: "2026-10-26"\nstartTime: "${start}"\nendTime: "20:00"\ncompleted:\n---\n`;
    seed(
      own,
      [
        {
          key: "docencia",
          name: "Docencia",
          folder: "agenda/docencia/",
          calendar: calendarDef("docencia", "Docencia", "agenda/docencia"),
        },
      ],
      {
        "agenda/docencia/2026-10-26 Seminario.md": entry("Seminario", "09:00"),
        "agenda/docencia/2026-10-26 Tutoría.md": entry("Tutoría", "11:00"),
      },
    );
    const cal = new StoreCalendar(own, { write: true, pollMs: 60_000 });
    try {
      const snap = await cal.snapshot();
      const heard: Changes[] = [];
      cal.subscribe((c) => heard.push(c));
      const row = (title: string) => snap.rows.find((r) => r.values.title === title) as Row;
      await check({ own, cal, heard, snap, row });
    } finally {
      cal.close();
      own.close();
    }
  }

  it("is told to the other tabs and devices that follow the calendar, not only to who wrote it", () =>
    withTwo(async ({ cal, heard, snap, row }) => {
      const made = { ...row("Seminario"), id: "ev-mdpqz6-f2r7h" };
      const r = await cal.apply(
        snap.version,
        [{ op: "upsert", row: { ...made, values: { ...made.values, tema: "Acentos" } } }],
        "portatil",
      );
      expect(r.ok).toBe(true);
      const now = await cal.snapshot();
      expect(now.version).toBeGreaterThan(snap.version);
      expect(now.rows).toHaveLength(3);
      // Only the new entry is told: the other rows came out the same.
      const mine = now.rows.filter((x) => !snap.rows.some((y) => y.id === x.id));
      expect(mine[0]?.values).toMatchObject({ title: "Seminario", tema: "Acentos" });
      expect(heard).toEqual([{ version: now.version, upserts: mine, removes: [] }]);
      expect(cal.changes(snap.version)).toEqual(heard[0]);
    }));

  it("a schema change that touches no entry of the calendar is told to nobody and read once, not on every look (A-15)", () =>
    withTwo(async ({ own, cal, heard, snap, row }) => {
      const type = own.get(row("Seminario").id)?.entity.type as string;
      const read = vi.spyOn(own, "entities");
      const l = label("user", "personal", []);
      own.applySchema(
        {
          op: "add_field",
          type,
          field: { id: "f_nuevo", key: "nuevo", name: "Nuevo", type: "text", label: l },
        },
        { actor: "user" },
      );
      cal.changed();
      const reads = read.mock.calls.length;
      expect(reads).toBeGreaterThan(0);
      for (let i = 0; i < 5; i++) cal.changed();
      expect(read.mock.calls.length).toBe(reads);
      expect(heard).toEqual([]);
      expect((await cal.snapshot()).version).toBe(snap.version);
      read.mockRestore();
    }));

  it("is a conflict for another device's older edit of that property, and of no other", () =>
    withTwo(async ({ cal, snap, row }) => {
      const edit = (title: string, values: Row["values"], device: string) => {
        const was = row(title);
        const next = { ...was, values: { ...was.values, ...values } };
        return cal.apply(snap.version, [{ op: "upsert", row: next }], device);
      };
      expect((await edit("Seminario", { tema: "Acentos" }, "portatil")).ok).toBe(true);
      expect(await edit("Seminario", { tema: "Tildes" }, "movil")).toEqual({
        ok: false,
        conflict: [row("Seminario").id],
      });
      expect((await edit("Tutoría", { location: "Aula 7" }, "movil")).ok).toBe(true);
      // Nor for the device that wrote it.
      expect((await edit("Seminario", { location: "Aula 2" }, "portatil")).ok).toBe(true);
    }));

  it("an option renamed in Boni is told in the entries that have it, and an older edit of one of them never brings the old name back", () =>
    withTwo(async ({ own, cal, heard, row }) => {
      const l = label("user", "personal", []);
      const type = own.get(row("Seminario").id)?.entity.type as string;
      const options = (name: string) => [{ id: "o_tema", name, label: l }];
      own.applySchema(
        {
          op: "add_field",
          type,
          field: {
            id: "f_tema",
            key: "tema",
            name: "tema",
            type: "select",
            options: options("Tildes"),
            label: l,
          },
        },
        { actor: "user" },
      );
      own.update(row("Seminario").id, { f_tema: { value: "o_tema", label: l } }, { actor: "user" });
      const old = await cal.snapshot();
      const was = (title: string) => old.rows.find((r) => r.values.title === title) as Row;
      expect(was("Seminario").values.tema).toBe("Tildes");
      heard.length = 0;
      own.applySchema(
        { op: "set_options", type, field: "f_tema", options: options("Acentos") },
        { actor: "user" },
      );
      cal.changed();
      expect(heard).toHaveLength(1);
      expect(heard[0]?.upserts.map((r) => [r.values.title, r.values.tema])).toEqual([
        ["Seminario", "Acentos"],
      ]);
      const edit = (title: string) =>
        cal.apply(
          old.version,
          [
            {
              op: "upsert",
              row: { ...was(title), values: { ...was(title).values, location: "Aula 7" } },
            },
          ],
          "movil",
        );
      for (const title of ["Seminario", "Tutoría"]) expect((await edit(title)).ok).toBe(true);
      expect(own.get(was("Seminario").id)?.entity.values.f_tema).toBe("o_tema");
      const field = own.schema().types[type]?.fields.find((f) => f.id === "f_tema");
      expect(field?.options?.map((o) => o.name)).toEqual(["Acentos"]);
    }));
});

describe("a calendar's reminders", () => {
  it("are kept in its definition, and devices see them", async () => {
    const token = await session();
    const put = (body: unknown) =>
      fetch(`${base}/api/collections/reminders`, {
        method: "PUT",
        headers: auth(token),
        body: JSON.stringify(body),
      });
    const raw = () => calendarDefs(store).find((p) => p.def.id === "docencia")?.raw ?? {};
    expect(
      (await put({ collectionId: "docencia", reminders: { timed: "10m, nada", allDay: "" } }))
        .status,
    ).toBe(200);
    expect(raw().reminders).toEqual({ timed: "10m" });
    const snap = await snapshot(token);
    expect(snap.views.find((v) => v.id === "docencia")?.reminders?.timed).toEqual([
      { kind: "before", minutes: 10 },
    ]);
    // The column for an event's own reminders, once.
    expect((await put({ collectionId: "docencia", eventColumn: true })).status).toBe(200);
    expect((raw().mapping as { reminders?: string }).reminders).toBe("avisos");
    expect((await put({ collectionId: "docencia", reminders: null })).status).toBe(200);
    // What an app from before task 380 sends for «Sin avisos»: the list it had is «none», not «as all the calendars»;
    // the one that followed them, and was given so, still does.
    expect(raw().reminders).toEqual({ timed: "none" });
    // One list its own, and the other as in all the calendars; then both.
    await put({ collectionId: "docencia", reminders: { timed: "1h" } });
    expect(raw().reminders).toEqual({ timed: "1h" });
    await put({ collectionId: "docencia", reminders: {} });
    expect(raw().reminders).toBeUndefined();
    expect((await put({ collectionId: "nada", reminders: null })).status).toBe(409);
  });
});

describe("the server's code", () => {
  it("runs with Node's type stripping, like in its container (no TypeScript-only syntax)", () => {
    // Vitest compiles TypeScript itself; Node only strips types, so check the real loader too.
    const out = execFileSync(
      process.execPath,
      [
        "--disable-warning=ExperimentalWarning",
        "--input-type=module",
        "-e",
        `for (const f of ["./http.ts", "./calendarStore.ts", "./auth.ts", "./db.ts", "./fileMoves.ts", "./memory.ts"]) await import(new URL(f, ${JSON.stringify(import.meta.url)}).href); console.log("ok")`,
      ],
      { encoding: "utf8" },
    );
    expect(out.trim()).toBe("ok");
  });
});

describe("a read-only server", () => {
  it("says so and refuses writes", async () => {
    const server = makeServer({
      db,
      key: randomBytes(32),
      feeds: new Feeds(async () => ""),
      agent: host,
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const token = await session();
    const me = (await (await fetch(`${url}/api/me`, { headers: auth(token) })).json()) as {
      write: boolean;
    };
    expect(me.write).toBe(false);
    const r = await fetch(`${url}/api/apply`, {
      method: "POST",
      headers: auth(token),
      body: JSON.stringify({ base: 1, changes: [] }),
    });
    expect(r.status).toBe(403);
    server.closeAllConnections();
    server.close();
  });
});
