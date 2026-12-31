import { expect, type Page, test } from "@playwright/test";
import { CARD_COMPACT, CARD_DETAILED } from "./agent-scenarios.ts";
import { openApp } from "./fixtures.ts";

/**
 * The button of a mail's card that opens the website of his where he does what it asks (docs/correo.md §9, D-142): on
 * the card, small or whole, on the proposal's own page, on the phone and in English. That the address is the one he
 * told Boni and never the mail's is the server's (`apps/server/src/automations/mail.test.ts`).
 */

const SITE = "https://asistencia.example.org/hoy?grupo=1";
const withSite = (card: typeof CARD_DETAILED, site: unknown) => ({
  ...card,
  card: { ...card.card, site },
});

/** What the app opens outside, recorded instead of opened. */
const opened = (page: Page) =>
  page.evaluate(() => (window as unknown as { __opened: string[] }).__opened);
async function open(page: Page, proposals: unknown[], more: Record<string, unknown> = {}) {
  await page.addInitScript(() => {
    (window as unknown as { __opened: string[] }).__opened = [];
    window.open = ((u: string | URL | undefined) => {
      (window as unknown as { __opened: string[] }).__opened.push(String(u));
      return null;
    }) as typeof window.open;
  });
  await openApp(page, "/?still", {
    agent: { "GET api/agent/proposals": [{ proposals }] },
    ...more,
  } as Parameters<typeof openApp>[2]);
}
const panel = async (page: Page) => {
  await page
    .locator(".topbar")
    .getByRole("button", { name: /^Bandeja/ })
    .click();
  return page.locator(".inbox-panel");
};

test("D-142 · a mail's card opens the website of his it is done in, small or whole and on its own page, by the keyboard too, and stays waiting", async ({
  page,
}) => {
  await open(page, [withSite(CARD_DETAILED, SITE), withSite(CARD_COMPACT, SITE)]);
  const inbox = await panel(page);
  const button = inbox.getByRole("button", { name: "Abrir asistencia.example.org" });
  await expect(button).toHaveCount(2);
  await inbox
    .locator(".inbox-card.compact")
    .getByRole("button", { name: "Abrir asistencia.example.org" })
    .click();
  expect(await opened(page)).toEqual([SITE]);
  // Its whole address, over it.
  await expect(button.first()).toHaveAttribute("title", SITE);
  await button.first().focus();
  await page.keyboard.press("Enter");
  expect(await opened(page)).toEqual([SITE, SITE]);
  await expect(inbox.locator(".inbox-card")).toHaveCount(2);

  await inbox.locator(".inbox-card.detailed .inbox-open").first().click();
  const own = page.locator(".proposal-page");
  await own.getByRole("button", { name: "Abrir asistencia.example.org" }).click();
  expect(await opened(page)).toEqual([SITE, SITE, SITE]);
  // Its page by the keyboard too: Tab leaves it and comes back.
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Enter");
  expect(await opened(page)).toHaveLength(4);
});

test("D-142 · with none, with a server of before, or with something that is no web address, the card has no such button", async ({
  page,
}) => {
  const odd = [null, undefined, "", "javascript:alert(1)", "file:///etc/hosts", "asistencia", 7];
  await open(
    page,
    odd.map((site, i) => ({ ...withSite(CARD_DETAILED, site), id: `odd${i}`, created: 10 + i })),
  );
  const inbox = await panel(page);
  await expect(inbox.locator(".inbox-card")).toHaveCount(odd.length);
  await expect(inbox.locator(".inbox-site")).toHaveCount(0);
});

test.describe("on the phone", () => {
  test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });

  test("D-142 · in English, a long name keeps to one line inside the card and one tap opens it", async ({
    page,
  }) => {
    const long = "https://asistencia-de-todos-los-grupos.departamento-de-ejemplo.example.org/hoy";
    await open(page, [withSite(CARD_DETAILED, long)], { language: "en" });
    await page
      .locator(".m-tabs")
      .getByRole("button", { name: /^Inbox/ })
      .tap();
    const card = page.locator(".inbox-card").first();
    const button = card.getByRole("button", { name: /^Open asistencia-de-todos/ });
    await expect(button).toBeVisible();
    const [b, c] = [await button.boundingBox(), await card.boundingBox()];
    if (!b || !c) throw new Error("nothing drawn");
    expect(b.x).toBeGreaterThanOrEqual(c.x);
    expect(b.x + b.width).toBeLessThanOrEqual(c.x + c.width);
    expect(b.height).toBeLessThanOrEqual(48);
    await button.tap();
    expect(await opened(page)).toEqual([long]);

    // The same on the proposal's own page.
    await card.locator(".inbox-open").first().tap();
    const own = page.locator(".proposal-page");
    const there = own.getByRole("button", { name: /^Open asistencia-de-todos/ });
    await expect(there).toBeVisible();
    const box = await there.boundingBox();
    if (!box) throw new Error("nothing drawn");
    expect(box.x + box.width).toBeLessThanOrEqual(360);
    expect(box.height).toBeLessThanOrEqual(48);
    await there.tap();
    expect(await opened(page)).toEqual([long, long]);
  });
});
