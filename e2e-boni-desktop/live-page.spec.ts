/**
 * An open page shows what changes elsewhere without being touched (task 279), in the real desktop app over the real
 * server: a figure, bars, a chart of the money, a block fed by an automation and the list of what a figure counts move a
 * few seconds after an expense is written from the phone, while what he is writing in the page stays under his hands.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ElectronApplication, expect, type Page, test } from "@playwright/test";
import { seed } from "../apps/server/src/seed.test-util.ts";
import { giveFirstCharts } from "../apps/server/src/v1/firstCharts.test-util.ts";
import { FORMAT } from "../packages/automations/src/format.ts";
import { openUserStore } from "../packages/store/src/index.ts";
import { ask, launch, PASSWORD, ROOT } from "./automations-kit.ts";
import { type Server, startServer } from "./server.ts";

let dir = "";
let server: Server | null = null;
let app: ElectronApplication | null = null;
let phone = "";
/** Today where the server is: the charts count this month. */
const TODAY = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" }).format(new Date());

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-desktop-viva-"));
  const env = { ...process.env, BONI_DB: join(dir, "boni-calendar.db"), BONI_PASSWORD: PASSWORD };
  execFileSync("node", ["apps/server/src/cli.ts", "add-user", "ejemplo"], { cwd: ROOT, env });
  mkdirSync(join(dir, "users"), { recursive: true });
  const store = openUserStore(join(dir, "users", "1.db"));
  seed(
    store,
    [
      { key: "categoria", name: "Categorías", folder: "categorias/" },
      {
        key: "movimiento",
        name: "Movimientos",
        folder: "movimientos/",
        fields: { date: "date", category: { type: "relation", to: "categoria" } },
      },
      { key: "libro", name: "Libros", folder: "libros/" },
    ],
    {
      "categorias/comida.md": "---\nnombre: comida/restaurante\n---\n\n# comida/restaurante\n",
      "categorias/cafe.md": "---\nnombre: bebida/cafe\n---\n\n# bebida/cafe\n",
      "movimientos/a.md": `---\ndate: ${TODAY}\namount: -10\ncurrency: EUR\naccount: ing\ncategory: comida/restaurante\n---\n# Cena\n`,
      "libros/a.md": "# Rayuela\n",
    },
  );
  store.close();
  giveFirstCharts(join(dir, "system.db"));
  server = await startServer({ ...env, BONI_WRITE: "1" });
  const login = await fetch(`${server.url}/api/login`, {
    method: "POST",
    body: JSON.stringify({ user: "ejemplo", password: PASSWORD, device: "movil-ejemplo" }),
  });
  phone = ((await login.json()) as { token: string }).token;
  app = await launch(dir, server.url, PASSWORD);
});

test.afterAll(async () => {
  await app?.close();
  server?.process.kill();
  rmSync(dir, { recursive: true, force: true });
});

/** A request of the phone's: another device of his, of which the app hears nothing. */
async function fromPhone(method: string, path: string, body?: unknown) {
  const r = await fetch(`${server?.url}/api/${path}`, {
    method,
    headers: { authorization: `Bearer ${phone}` },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  expect(r.status, `${method} ${path}`).toBe(200);
  return await r.json();
}

/** An automation that only reads: the movements' amounts added up. */
async function adds(w: Page) {
  const steps = [
    { id: "s_inicio", name: "Inicio", type: "manual", params: { fields: [], startFrom: ["page"] } },
    {
      id: "s_suma",
      name: "Sumar",
      type: "collection",
      params: { collection: "movimiento", action: "aggregate", measure: "sum", field: "amount" },
    },
  ];
  const made = await ask(w, "POST", "api/agent/automations", {
    automation: {
      format: FORMAT,
      id: "",
      version: 0,
      name: "Total gastado",
      steps,
      arrows: [
        { from: { step: "s_inicio", output: "main" }, to: { step: "s_suma", input: "main" } },
      ],
      settings: {},
    },
  });
  const { rev } = await ask(w, "GET", `api/agent/automations/${made.id}/publish`);
  await ask(w, "POST", `api/agent/automations/${made.id}/publish`, { rev });
  return made.id as string;
}

test("A-63 · with the page open, an expense written on the phone moves its figure, its bars, its chart and its fed block in a few seconds, and what he writes meanwhile stays", async () => {
  test.setTimeout(120_000);
  const w = await (app as ElectronApplication).firstWindow();
  const { rows } = await fromPhone("GET", "data/types/t_movimiento/rows");
  const first = rows[0].values as Record<string, unknown>;
  const types = (await fromPhone("GET", "data/types")).types as {
    id: string;
    titleField: string;
    fields: { id: string; key: string }[];
  }[];
  const f = (key: string) =>
    types.find((x) => x.id === "t_movimiento")?.fields.find((x) => x.key === key)?.id as string;
  const flow = await adds(w);
  const made = await ask(w, "POST", "api/pages", { title: "Mis gastos" });
  const data = { collection: "t_movimiento", measure: "count", period: "all" };
  await ask(w, "PUT", `api/pages/${made.page.id}`, {
    spec: {
      version: 1,
      blocks: [
        { id: "b_n", type: "number", title: "Cuántos", ...data },
        { id: "b_b", type: "bars", title: "Por categoría", groupBy: f("category"), ...data },
        { id: "b_c", type: "chart", chart: "spending-by-category" },
        { id: "b_f", type: "number", title: "Total", ...data, feed: { flow } },
        { id: "b_t", type: "text", text: "Apuntes:" },
      ],
    },
  });
  await w.reload();
  // Of «Páginas»: made while the app was still signing in, it is the page the app opens, in «Recientes» too.
  await w
    .getByRole("list", { name: "Páginas" })
    .getByRole("button", { name: "Mis gastos", exact: true })
    .click();
  const at = (id: string) => w.locator(`.blk[data-block="${id}"]`);
  await expect(at("b_n").locator(".kpi-value")).toHaveText("1");
  await expect(at("b_b")).toContainText("comida/restaurante");
  await expect(at("b_f").locator(".kpi-value")).toContainText("10");
  const total = at("b_c").locator(".card-total-value");
  await expect(total).toHaveText(/^10,00/);
  // The list of what the figure counts, beside the page.
  await at("b_n").locator("button.kpi").click();
  await expect(w.locator(".rows-panel-count")).toContainText("1");

  // He is writing at the end of the page as the phone writes.
  const text = at("b_t").locator(".blk-input");
  await text.click();
  await w.keyboard.press("End");
  await w.keyboard.type(" hoy");
  const name = types.find((x) => x.id === "t_categoria")?.titleField as string;
  const { rows: cats } = await fromPhone("GET", "data/types/t_categoria/rows");
  const other = (cats as { id: string }[]).find((c) => c.id !== [first[f("category")]].flat()[0]);
  const top = (await text.boundingBox())?.y;
  const { row: added } = await fromPhone("POST", "data/types/t_movimiento/rows", {
    values: { ...first, [f("amount")]: -5, [f("category")]: other?.id },
  });
  const soon = { timeout: 12_000 };
  await expect(at("b_n").locator(".kpi-value")).toHaveText("2", soon);
  await expect(at("b_b")).toContainText("bebida/cafe", soon);
  await expect(total).toHaveText(/^15,00/, soon);
  await expect(at("b_f").locator(".kpi-value")).toContainText("15", soon);
  await expect(w.locator(".rows-panel-count")).toContainText("2", soon);
  // The bars grew over it: the line he writes in is where it was, with his caret in it.
  expect(Math.abs(((await text.boundingBox())?.y ?? 0) - (top ?? 0))).toBeLessThan(2);
  await w.keyboard.type(" martes");
  await expect(text).toHaveText("Apuntes: hoy martes");
  // Taken back on the phone, and brought back.
  await fromPhone("DELETE", `data/rows/${added.id}`);
  await expect(at("b_n").locator(".kpi-value")).toHaveText("1", soon);
  await expect(total).toHaveText(/^10,00/, soon);
  await fromPhone("POST", `data/rows/${added.id}/restore`);
  await expect(at("b_n").locator(".kpi-value")).toHaveText("2", soon);
  // Another name for the category: the bars, by theirs.
  await fromPhone("PUT", `data/rows/${other?.id}`, { values: { [name]: "bebida/té" } });
  await expect(at("b_b")).toContainText("bebida/té", soon);
  // The property they group by goes: they say so, and come back with it.
  const field = `data/types/t_movimiento/fields/${f("category")}`;
  await fromPhone("DELETE", field);
  await expect(at("b_b")).not.toContainText("bebida/té", soon);
  await fromPhone("POST", `${field}/restore`);
  await expect(at("b_b")).toContainText("bebida/té", { timeout: 20_000 });
});
