// The table of what the server takes and refuses that the stand-in server of Boni's browser tests is held to (T-28,
// task 237), asked of the real one: a limit that changes here and not there fails, here or in
// `e2e-boni/server-limits.spec.ts`.
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fakePlanner } from "@boni/agent";
import { type FieldDef, label, type SelectOption } from "@boni/entities";
import { addShare } from "@boni/identity";
import { guestActor, type UserStore } from "@boni/store";
import { afterAll, beforeAll, expect, it } from "vitest";
import {
  AUTOMATION_NAME,
  automationDoc,
  BANK_ACCOUNT,
  CHILD,
  differs,
  FUTURE,
  FUTURE_SPEC,
  limitCases,
  MEMORY,
  MODEL_ADDED,
  PAGE,
  SAME_LABEL,
  SHARED,
} from "../../../e2e-boni/limit-cases.ts";
import { AgentHost } from "./agent.ts";
import { addUser } from "./auth.ts";
import { Banks } from "./banks.ts";
import { type Db, openDb } from "./db.ts";
import { Feeds } from "./feeds.ts";
import { type App, makeApp, serve } from "./http.ts";
import { LoginGuard } from "./limits.ts";
import { Mails } from "./mail.ts";
import { AccountModels } from "./models.ts";
import { bankState, saveBankState } from "./money/bankState.ts";
import { Push } from "./reminders.ts";
import { SITUATIONS } from "./situations.ts";

const PASSWORD = "una contraseña larga de ejemplo";
const L = label("user", "personal", [{ kind: "user-edit", id: "test" }]);
let dir: string;
let db: Db;
let host: AgentHost;
let app: App;
let push: Push;
let http: Server;
let base = "";
let bearer = "";

async function ask(method: string, path: string, body?: unknown) {
  const r = await fetch(`${base}/api/${path}`, {
    method,
    headers: { authorization: `Bearer ${bearer}` },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await r.text();
  return { status: r.status, body: (text ? JSON.parse(text) : null) as Record<string, unknown> };
}

const field = (id: string, name: string, type: FieldDef["type"], more: Partial<FieldDef> = {}) =>
  ({ id, key: id.slice(2), name, type, label: L, ...more }) as FieldDef;
const option = (id: string, name: string): SelectOption => ({ id, name, label: L });
const make = (store: UserStore, id: string, name: string, fields: FieldDef[]) =>
  store.applySchema(
    {
      op: "create_type",
      type: {
        id,
        key: id.slice(2).replaceAll("_", "-"),
        name,
        titleField: (fields[0] as FieldDef).id,
        sensitivity: "personal",
        schemaVersion: 1,
        label: L,
        fields,
      },
    },
    { actor: "user" },
  );
/** What the second account shares with the first (D-139), as the stand-in has it. */
function seedShared() {
  const store = host.store(2);
  make(store, SHARED, "Compras", [
    field("f_que", "Qué", "text"),
    field("f_cuantos", "Cuántos", "number"),
    field("f_precio", "Precio", "number"),
  ]);
  const values = { f_que: { value: "Pan", label: L }, f_cuantos: { value: 7, label: L } };
  store.create(SHARED, values, { actor: "user" }, "s1");
  // By hand: an account that does not keep the server shares with nobody new.
  const fields = ["f_que", "f_cuantos"];
  const how = { level: "write", fields } as const;
  addShare(db, 2, SHARED, 1, store.access.share(guestActor(1), SHARED, how, "user:portatil") ?? "");
}
/** «Libros» and «Documentos» as the stand-in has them. */
function seed() {
  const store = host.store(1);
  make(store, "t_libro", "Libros", [
    field("f_titulo", "Título", "text"),
    field("f_estado", "Estado", "select", {
      options: [
        option("o_pendiente", "Pendiente"),
        option("o_leyendo", "Leyendo"),
        option("o_leido", "Leído"),
      ],
    }),
    field("f_paginas", "Páginas", "number"),
    field("f_fin", "Terminado", "date"),
    field("f_fav", "Favorito", "checkbox"),
    field("f_relacionado", "Relacionado", "relation", {
      relation: { target: "t_libro", many: true },
    }),
  ]);
  make(store, "t_private_documentos", "Documentos", [field("f_title", "Título", "text")]);
  store.setAiAccess("t_private_documentos", "private", "portatil");
  const book = (id: string, values: Record<string, unknown>) =>
    store.create(
      "t_libro",
      Object.fromEntries(Object.entries(values).map(([k, value]) => [k, { value, label: L }])),
      { actor: "user" },
      id,
    );
  store.create(
    "t_private_documentos",
    { f_title: { value: "Contrato de ejemplo", label: L } },
    { actor: "user" },
    "d1",
  );
  store.create(
    "memory",
    { f_text: { value: "Los martes no puede", label: L } },
    { actor: "system" },
    MEMORY,
  );
  book("r2", { f_titulo: "Ficciones", f_estado: "o_leido" });
  book("r1", {
    f_titulo: "Rayuela",
    f_estado: "o_leyendo",
    f_paginas: 600,
    f_relacionado: ["r2"],
  });
}

beforeAll(async () => {
  // Their routes are held to the stand-in also while they are turned off.
  SITUATIONS.on = true;
  dir = mkdtempSync(join(tmpdir(), "boni-stand-in-"));
  db = openDb(join(dir, "system.db"));
  addUser(db, "ana", PASSWORD);
  addUser(db, "berta", PASSWORD);
  const planner = fakePlanner([]);
  planner.complete = async () => ({
    json: { version: 1, steps: [] },
    usage: { input: 1, output: 1 },
    model: "fake",
  });
  const key = randomBytes(32);
  host = new AgentHost({ dataDir: dir, providers: { planner, reader: planner } });
  host.models = new AccountModels({ db, key, host, defaults: {}, serverKeys: {} });
  push = new Push(db, { hosts: [], log: () => {} });
  app = makeApp({
    // Without it there is nobody to ring (calls.ts).
    push,
    db,
    key,
    feeds: new Feeds(async () => ""),
    guard: new LoginGuard({ perUser: 50, perAddress: 100, windowMs: 60_000, perMinute: 100 }),
    agent: host,
    mails: new Mails({ db, key, host }),
    banks: new Banks({ db, key, host, tz: "Europe/Madrid" }),
  });
  http = serve(app, "tailnet");
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", () => r()));
  base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  seed();
  seedShared();
  saveBankState(host.store(1), {
    ...bankState(host.store(1)),
    accounts: [
      {
        key: BANK_ACCOUNT,
        connection: "c1",
        name: "Cuenta",
        iban4: null,
        currency: "EUR",
        label: "banco",
        on: false,
        from: "2026-10-01",
        upTo: null,
        lastCheck: 0,
        error: null,
        whole: true,
        lost: 0,
        slot: 0,
        tries: 0,
        retryAt: 0,
      },
    ],
  });
  const r = await ask("POST", "login", { user: "ana", password: PASSWORD, device: "portatil" });
  bearer = String(r.body.token);
  await ask("POST", "pages", { id: PAGE, title: "Casa" });
  await ask("POST", "pages", { id: CHILD, title: "Dentro", parent: PAGE });
  await ask("POST", "pages", { id: FUTURE, title: "De mañana" });
  host
    .store(1)
    .update(
      FUTURE,
      { f_spec: { value: JSON.stringify(FUTURE_SPEC), label: L } },
      { actor: "system" },
    );
}, 120_000);

afterAll(async () => {
  http.closeAllConnections();
  await new Promise((r) => http.close(r));
  app.close();
  push.close();
  host.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

it("T-28 · the real server takes and refuses what the browser tests' stand-in is held to", async () => {
  const made = await ask("POST", "agent/automations", {
    automation: automationDoc("", AUTOMATION_NAME),
  });
  const wrong: string[] = [];
  for (const c of limitCases(String(made.body.id))) {
    const said = differs(c, await ask(c.method, c.path, c.body));
    if (said) wrong.push(said);
  }
  expect(wrong).toEqual([]);
  // A label's id is each server's own, so a rename is asked apart: two labels on a model, one given the other's name.
  const tags: string[] = [];
  for (const name of ["Otra", "Otra más"])
    tags.push(String((await ask("POST", "agent/models/tags", { name })).body.id));
  expect((await ask("PUT", "agent/models/tagged", { id: MODEL_ADDED, tags })).status).toBe(200);
  const renamed = await ask("PUT", `agent/models/tags/${tags[1]?.slice(4)}`, SAME_LABEL);
  expect(renamed).toEqual({ status: 400, body: { error: "bad-request" } });
});
