// A slow server is said, not hidden behind the line at the top (task 175, I-44): «Servidor lento» after 5 s of a request that answers in seconds, gone when it answers; «Tiempo de espera agotado» when it is cut at its limit. The page's clock is Playwright's, moved by hand: no test here waits 30 real seconds.
import { expect, test } from "@playwright/test";
import { ACCURACY } from "./agent-scenarios.ts";
import { openApp } from "./fixtures.ts";

test("a slow server says so after 5 s, the app stays usable meanwhile, and the notice goes by itself when the answer comes (I-44)", async ({
  page,
}) => {
  await page.clock.install();
  // As the owner saw it on 2026-11-30: the app opens and the server takes its time with the pages.
  await openApp(page, "/", { slow: { path: "api/pages", ms: 12_000 } });
  const notice = page.getByTestId("slow-notice");
  await expect(page.locator(".topbar .wait-line")).toBeVisible();
  await page.clock.fastForward(3_000);
  await expect(notice).toHaveCount(0);
  await page.clock.fastForward(2_500);
  await expect(notice).toContainText("Servidor lento");
  await expect(notice).toContainText("La app sigue disponible");
  await expect(notice).toHaveAttribute("role", "status");
  // The seconds keep counting from when the request started.
  await expect(notice).toContainText(/· [5-9] s/);
  // Meanwhile the app answers: Settings opens and closes.
  await page.locator(".sidebar").getByRole("button", { name: "Ajustes" }).click();
  await expect(page.locator(".modal")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".modal")).toHaveCount(0);
  // The answer comes: the pages, and the notice goes with no click.
  await page.clock.fastForward(7_000);
  await expect(page.locator(".sidebar .page-row")).toHaveCount(1);
  await expect(notice).toHaveCount(0);
});

test("a request cut at its limit says «Tiempo de espera agotado» with its seconds, never «Sin conexión», and closes (I-44)", async ({
  page,
}) => {
  await page.clock.install();
  await openApp(page, "/", {
    agent: { "GET api/agent/decisions": [ACCURACY] },
    slow: { path: "api/agent/decisions", ms: 30_000, cut: true },
  });
  await expect(page.locator(".sidebar .page-row")).toHaveCount(1);
  await page.locator(".sidebar").getByRole("button", { name: "Ajustes" }).click();
  await page.locator(".modal").getByRole("tab", { name: "Decisiones" }).click();
  const notice = page.getByTestId("slow-notice");
  await page.clock.fastForward(6_000);
  await expect(notice).toContainText("Servidor lento");
  await page.clock.fastForward(25_000);
  await expect(notice).toContainText("Tiempo de espera agotado");
  await expect(notice).toContainText("El servidor no respondió en 30 s");
  await expect(notice).toHaveAttribute("role", "alert");
  await expect(page.getByText("Sin conexión")).toHaveCount(0);
  await notice.getByRole("button", { name: "Cerrar" }).click();
  await expect(notice).toHaveCount(0);
});

test.describe("on the phone", () => {
  test.use({ viewport: { width: 412, height: 860 }, hasTouch: true, isMobile: true });
  test("the notice sits under the top bar, inside the screen (I-44)", async ({ page }) => {
    await page.clock.install();
    await openApp(page, "/", { slow: { path: "api/pages", ms: 9_000 } });
    const notice = page.getByTestId("slow-notice");
    await page.clock.fastForward(5_500);
    await expect(notice).toContainText("Servidor lento");
    const box = await notice.boundingBox();
    expect(box).not.toBeNull();
    if (box) {
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(412);
      expect(box.y).toBeGreaterThanOrEqual(50);
    }
    await page.clock.fastForward(5_000);
    await expect(notice).toHaveCount(0);
  });
});
