import { expect, test } from "@playwright/test";
import { CARD_EVENT } from "./agent-scenarios.ts";
import { inBrowser, openApp, recorded } from "./fixtures.ts";

/** «Abrir en la Bandeja de Boni» of a proposal in Boni Calendar, in a browser: Boni's address says which one (task 218). */
const inbox = {
  agenda: true,
  agent: { "GET api/agent/proposals": [{ proposals: [CARD_EVENT] }] },
} as Parameters<typeof openApp>[2];

test("the address opens Boni on that proposal, once, and decides nothing", async ({ page }) => {
  await inBrowser(page);
  await openApp(page, `/?still&open=proposal:${CARD_EVENT.id}`, inbox);
  const proposal = page.locator(".proposal-page");
  await expect(proposal.getByRole("button", { name: "Aceptar", exact: true })).toBeVisible();
  expect(new URL(page.url()).search).toBe("");
  const sent = (await recorded(page)).requests.filter((r) => /accept|reject/.test(r));
  expect(sent).toEqual([]);
});

test("an address that asks for anything else opens Boni as always", async ({ page }) => {
  await inBrowser(page);
  await openApp(page, "/?still&open=note:privada.md", inbox);
  await expect(page.locator(".topbar")).toBeVisible();
  await expect(page.locator(".inbox-panel")).toHaveCount(0);
  expect(new URL(page.url()).search).toBe("");
});
