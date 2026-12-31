import { type ChildProcess, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ElectronApplication, _electron as electron, expect, test } from "@playwright/test";
import { startServer } from "./server.ts";

/**
 * «Actualizar» of the desktop apps when the password's window cannot show (D-174), in the real app: its shell, its row in
 * Ajustes and the system's notice. `pkexec` and `dpkg-query` are stand-ins first on PATH: they end as the real ones do
 * (pkexec 124's code and words, seen with an agent that dismisses at once, as Cinnamon's does). GitHub is one too.
 */
const ROOT = join(import.meta.dirname, "..");
const PASSWORD = "una contraseña larga de ejemplo";
const DEB = "an invented package";
const version = (app: string) =>
  JSON.parse(readFileSync(join(ROOT, `apps/${app}-desktop/package.json`), "utf8")).version;

let dir = "";
let server: ChildProcess | null = null;
let app: ElectronApplication | null = null;
let url = "";
const at = (f: string) => join(dir, f);
/** What the password's window does, ask by ask. */
const asks = (...how: string[]) => writeFileSync(at("asks"), `${how.join("\n")}\n`);
const asksLeft = () => readFileSync(at("asks"), "utf8").trim();

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-desktop-update-"));
  const env = { ...process.env, BONI_DB: at("boni-calendar.db"), BONI_PASSWORD: PASSWORD };
  execFileSync("node", ["apps/server/src/cli.ts", "add-user", "ejemplo"], { cwd: ROOT, env });
  const started = await startServer({ ...env, ANTHROPIC_API_KEY: "clave-inventada-0422" });
  server = started.process;
  url = started.url;
  for (const d of ["tmp", "bin"]) mkdirSync(at(d));
  const program = (name: string, text: string) =>
    writeFileSync(at(`bin/${name}`), `#!/bin/sh\ncd "${dir}"\n${text}\n`, { mode: 0o755 });
  writeFileSync(at("boni"), "0.0.1");
  writeFileSync(at("boni-calendar-desktop"), "0.0.1");
  program("dpkg-query", 'for p in "$@"; do :; done\nprintf "installed %s" "$(cat "$p")"');
  program(
    "pkexec",
    `how=$(head -n 1 asks); sed -i 1d asks
case $how in
  unseen) echo "Error executing command as another user: Request dismissed" >&2; exit 126;;
  agent) echo "Error executing command as another user: No authentication agent found." >&2; exit 127;;
  typed) printf ${version("boni")} > boni; printf ${version("calendar")} > boni-calendar-desktop;;
esac`,
  );
  // What Boni opens as it starts again: whether it could ask for the password then, and with what window.
  program(
    "boni-again",
    '{ grep NoNewPrivs /proc/self/status; echo "$@"; } > again.new\nmv again.new again',
  );
  const bin = process.env.BONI_DESKTOP_BIN;
  app = await electron.launch({
    cwd: join(ROOT, "apps", "boni-desktop"),
    ...(bin ? { executablePath: bin } : {}),
    args: [...(bin ? [] : ["."]), `--user-data-dir=${at("electron")}`],
    env: {
      ...process.env,
      PATH: `${at("bin")}:${process.env.PATH}`,
      XDG_CONFIG_HOME: at("config"),
      XDG_DATA_HOME: at("data"),
      TMPDIR: at("tmp"),
      APPIMAGE: at("bin/boni-again"),
    },
  });
});

test.afterAll(async () => {
  await app?.close();
  server?.kill();
  rmSync(dir, { recursive: true, force: true, maxRetries: 10 });
});

type Kept = {
  shown: string[];
  last: { emit(event: string): boolean } | null;
  downloads: number;
};

test("D-174 · a password's window that cannot show: asked for again, said as it is, and tried again with nothing downloaded twice", async () => {
  const a = app as ElectronApplication;
  const w = await a.firstWindow();
  await w.setViewportSize({ width: 1280, height: 860 });
  await a.evaluate(
    ({ app: e, net, Notification }, { deb, sha }) => {
      const g = globalThis as unknown as Kept;
      Object.assign(g, { shown: [], last: null, downloads: 0 });
      Object.defineProperty(e, "isPackaged", { get: () => true });
      Notification.isSupported = () => true;
      Notification.prototype.show = function (this: { body: string; emit(e: string): boolean }) {
        g.shown.push(this.body);
        g.last = this;
      };
      const real = net.fetch;
      net.fetch = (async (to: string, init?: RequestInit) => {
        const u = String(to);
        const tag = /^https:\/\/api\.github\.com\/.*\/tags\/(boni|calendar)-desktop-v(.+)$/.exec(u);
        if (tag) {
          const name = tag[1] === "boni" ? "boni" : "boni-calendar-desktop";
          const asset = { name: `${name}_${tag[2]}_amd64.deb`, digest: `sha256:${sha}` };
          return Response.json({ assets: [{ ...asset, size: deb.length }] });
        }
        if (!u.startsWith("https://github.com/")) return real.call(net, to, init);
        g.downloads++;
        return new Response(deb);
      }) as typeof net.fetch;
    },
    { deb: DEB, sha: createHash("sha256").update(DEB).digest("hex") },
  );
  const kept = () =>
    a.evaluate(() => {
      const { shown, downloads } = globalThis as unknown as Kept;
      return { shown, downloads };
    });
  await w.getByRole("button", { name: "Configurar servidor" }).click();
  await w.getByPlaceholder("https://boni.example.ts.net").fill(url);
  const form = w.locator(".server-form");
  await form.locator("input").nth(1).fill("ejemplo");
  await form.locator('input[type="password"]').fill(PASSWORD);
  await form.locator("input").nth(3).fill("portatil-ejemplo");
  await w.getByRole("button", { name: "Entrar" }).click();
  await expect(w.locator(".modal")).toHaveCount(0);
  await w.keyboard.press("Control+,");
  const modal = w.locator(".modal");
  await modal.getByRole("tab", { name: "Escritorio" }).click();
  const button = modal.getByRole("button", { name: "Actualizar" });

  // It never can: he is told why, in the row and, with Boni behind another program, by the system.
  await a.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getFocusedWindow = () => null;
  });
  asks(...Array(8).fill("unseen"), "agent", "unseen", "typed");
  await button.click();
  await expect(modal.getByText(/^Boni vuelve a pedir la contraseña/)).toBeVisible();
  const alert = modal.getByRole("alert");
  await expect(alert).toHaveText(/^La ventana de la contraseña no llegó a salir/, {
    timeout: 30_000,
  });
  expect(asksLeft()).toBe("agent\nunseen\ntyped");
  const notice =
    "No se pudo pedir la contraseña para actualizar. Abre Boni para volver a intentarlo.";
  expect(await kept()).toEqual({ shown: [notice], downloads: 2 });

  // Its click brings Boni, on the row that updates.
  await w.keyboard.press("Escape");
  await expect(modal).toHaveCount(0);
  await a.evaluate(() => (globalThis as unknown as Kept).last?.emit("click"));
  await expect(button).toBeVisible();
  await button.click();
  await expect(alert).toHaveText(/^Este ordenador no puede pedir ahora la contraseña/);

  expect((await kept()).downloads).toBe(2);

  // It shows the second time, by itself: installed. Boni ends and opens again, able to ask for the next one: Electron's
  // own way of opening it again left it unable to.
  const flag = () => /NoNewPrivs:\s*\d/.exec(readFileSync("/proc/self/status", "utf8"))?.[0];
  await button.click();
  await expect.poll(() => existsSync(at("again")), { timeout: 20_000 }).toBe(true);
  expect(readFileSync(at("again"), "utf8")).toBe(`${flag()}\n\n`);
  expect(asksLeft()).toBe("");
  app = null;
});
