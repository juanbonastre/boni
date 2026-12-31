/**
 * A collection shared between two accounts (docs/datos.md §12.3, D-139) in the installed app over the real server: from
 * each side. The app lets through only the paths of its own list (`paths.cjs`), which the browser does not have, so
 * what works there can be missing here. What it does and shows is in the browser's spec of the same name.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ElectronApplication, expect, test } from "@playwright/test";
import { seed } from "../apps/server/src/seed.test-util.ts";
import { openUserStore } from "../packages/store/src/index.ts";
import { launch, PASSWORD, ROOT } from "./automations-kit.ts";
import { type Server, startServer } from "./server.ts";

let dir = "";
let server: Server | null = null;
let app: ElectronApplication | null = null;

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-desktop-shared-"));
  const env = {
    ...process.env,
    BONI_DB: join(dir, "db.sqlite"),
    BONI_PASSWORD: PASSWORD,
    BONI_WRITE: "1",
    BONI_BONI_WEB: join(ROOT, "apps", "boni-web", "dist"),
  };
  // The second keeps the server too, or it could share with nobody.
  for (const args of [
    ["add-user", "ejemplo"],
    ["add-user", "berta"],
    ["keeps-server", "berta", "on"],
  ])
    execFileSync("node", ["apps/server/src/cli.ts", ...args], { cwd: ROOT, env });
  mkdirSync(join(dir, "users"), { recursive: true });
  for (const [account, key, name] of [
    [1, "libros", "Libros"],
    [2, "compra", "Compra"],
  ] as const) {
    const store = openUserStore(join(dir, "users", `${account}.db`));
    seed(
      store,
      [{ key, name, folder: `${key}/`, fields: { hecho: "checkbox", precio: "number" } }],
      {
        [`${key}/uno.md`]: "---\nhecho: false\nprecio: 3\n---\n# Uno de ejemplo\n",
      },
    );
    store.close();
  }
  server = await startServer(env);
});

test.afterAll(async () => {
  await app?.close();
  server?.process.kill();
  rmSync(dir, { recursive: true, force: true });
});

test("D-139 · the installed app shares a collection, and opens and changes the one shared with it", async () => {
  const { url } = server as Server;
  const login = await fetch(`${url}/api/login`, {
    method: "POST",
    body: JSON.stringify({ user: "berta", password: PASSWORD, device: "movil-ejemplo" }),
  });
  const { token } = (await login.json()) as { token: string };
  /** The server's answer to the other person's device. */
  const berta = async (method: string, path: string, body?: unknown) => {
    const r = await fetch(`${url}/${path}`, {
      method,
      headers: { authorization: `Bearer ${token}` },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    expect(r.status, `${method} ${path}`).toBe(200);
    // biome-ignore lint/suspicious/noExplicitAny: each line knows the shape of what it asks for.
    return (await r.json()) as any;
  };
  const { rows } = await berta("GET", "api/data/types/t_compra/rows");
  const title = Object.keys(rows[0].values).find((f) => rows[0].values[f] === "Uno de ejemplo");
  await berta("PUT", "api/shares/t_compra/1", {
    level: "write",
    fields: [title, "f_hecho", "f_precio"],
  });

  app = await launch(dir, url, PASSWORD);
  const w = await app.firstWindow();
  w.setDefaultTimeout(10_000);
  const mine = w.getByRole("list", { name: "Compartido contigo" });
  await mine.getByRole("button", { name: /Compra/ }).click();
  await expect(w.locator(".shared-by")).toHaveText("De berta. Puedes cambiarla.");
  await w.getByRole("textbox", { name: "Añadir…" }).fill("Leche");
  await w.keyboard.press("Enter");
  await expect(w.locator("[data-shared-row]")).toHaveCount(2);
  const box = w.getByRole("checkbox", { name: "Hecho: Uno de ejemplo" });
  await box.click();
  await expect(box).toBeChecked();
  await w.screenshot({ path: test.info().outputPath("shared.png"), animations: "disabled" });
  // Deleted, which sends how it was, and brought back.
  await w.getByRole("button", { name: "Leche" }).click();
  await w.locator(".modal.shared").getByRole("button", { name: "Borrar" }).click();
  await expect(w.locator("[data-shared-row]")).toHaveCount(1);
  await w.locator(".toast").getByRole("button", { name: "Deshacer" }).click();
  await expect(w.locator("[data-shared-row]")).toHaveCount(2);
  const kept = (await berta("GET", "api/data/types/t_compra/rows")).rows as typeof rows;
  expect(
    kept
      .map((r: (typeof rows)[0]) => [r.values[title as string], r.values.f_hecho ?? false])
      .sort(),
  ).toEqual([
    ["Leche", false],
    ["Uno de ejemplo", true],
  ]);

  // And the other way: hers is shared from the menu, and the other person has it.
  await w.locator(".tree-row", { hasText: "Libros" }).first().click({ button: "right" });
  await w.getByRole("menuitem", { name: "Compartir…" }).click();
  const share = w.getByRole("dialog", { name: "Compartir «Libros»" });
  await share.getByRole("button", { name: "Compartir", exact: true }).click();
  await expect(w.locator(".toast")).toHaveText("Compartida con berta");
  const { collections } = await berta("GET", "api/shared");
  expect(collections).toMatchObject([{ id: "t_libros", owner: { name: "ejemplo" } }]);
  await share.getByRole("button", { name: "Dejar de compartir con berta" }).click();
  await expect(w.locator(".toast")).toContainText("Ya no se comparte con berta");
  expect((await berta("GET", "api/shared")).collections).toEqual([]);
});
