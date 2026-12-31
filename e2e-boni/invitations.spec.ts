import { mkdirSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { fault, openApp, recorded } from "./fixtures.ts";

/** Invitations by mail in the Bandeja (task 288, D-101, D-102): one he has that changes, and one of several days. */
const SHOTS = "e2e-boni/screenshots";
mkdirSync(SHOTS, { recursive: true });
const requests = async (page: Page, prefix: string) =>
  (await recorded(page)).requests.filter((r) => r.startsWith(prefix));

const card = (more: object) => ({
  action: "update",
  by: null,
  collection: "Eventos",
  collectionId: "t_eventos",
  kind: "event",
  title: "Visita guiada",
  day: "2026-11-12",
  start: "10:00",
  end: "11:30",
  source: {
    kind: "mail",
    account: "elena@example.com",
    from: "Secretaría Ejemplo",
    subject: "Invitación actualizada: Visita guiada",
    excerpt: "La visita pasa al jueves.",
    open: { type: "t_correos", id: "m1" },
    messageId: null,
    read: true,
  },
  now: { fromToday: null, state: null },
  why: null,
  familiar: 0,
  complete: true,
  canMarkDone: false,
  wouldAccept: false,
  mode: "detailed",
  context: [
    { day: "2026-11-11", items: [{ title: "Visita guiada", start: "17:00", end: "18:00" }] },
    { day: "2026-11-12", items: [] },
    { day: "2026-11-13", items: [] },
  ],
  suggestedTime: null,
  before: null,
  earlier: [],
  calendar: null,
  ...more,
});
const proposal = (id: string, tool: string, c: object) => ({
  id,
  tool,
  created: 1,
  sources: ["mail:secretaria.ejemplo@example.com"],
  run: null,
  madeBy: null,
  view: { tool, title: "Seguir la invitación", rows: [] },
  card: card(c),
});
const was = { day: "2026-11-11", start: "17:00", end: "18:00", endDay: null };
const follow = {
  renamed: null,
  open: { type: "t_eventos", id: "e1" },
  off: false,
  all: null,
  was,
  now: { day: "2026-11-12", start: "10:00", end: "11:30", endDay: null },
};
const FOLLOW = "records.follow_invitation";
const MOVED = proposal("p-cambia", FOLLOW, { follow });
const OFF = proposal("p-cancela", FOLLOW, {
  action: "delete",
  title: "Seminario",
  follow: { ...follow, off: true, all: { move: 0, take: 4, add: 0 }, now: was },
});
const NIGHTS = proposal("p-serie", "entities.create", {
  action: "create",
  title: "Guardia",
  start: "22:00",
  end: null,
  invitation: {
    until: "2026-11-13 01:30",
    endKept: true,
    repeats: {
      rule: { freq: "weekly", interval: 1, byWeekday: [4], until: "2026-12-03" },
      lost: false,
      kept: false,
    },
  },
});
const LINK = "https://example.zoom.us/j/98765432100?pwd=ejemplo-de-un-enlace-largo-de-verdad";
/** Another place alone, and one to accept: a place, the weekday of the month and no hour kept (task 306). */
const PLACE = proposal("p-lugar", FOLLOW, {
  title: "Tutoría",
  day: "2026-11-11",
  start: "17:00",
  end: "18:00",
  follow: {
    ...follow,
    now: was,
    where: { was: "Sala 2.3", now: `Sala 4 · ${LINK}` },
  },
});
const NOWHERE = proposal("p-sin", FOLLOW, {
  title: "Taller",
  follow: { ...follow, now: was, where: { was: "", now: "Sala 4" } },
});
const SECOND = proposal("p-segundo", "entities.create", {
  action: "create",
  title: "Claustro",
  day: "2026-11-10",
  start: null,
  end: null,
  invitation: {
    until: null,
    endKept: true,
    where: `Sala <b>de juntas</b> · ${LINK}`,
    hourLost: "17:00–18:00",
    repeats: {
      rule: { freq: "monthly", interval: 1, byWeekday: [2], nth: 2, until: null },
      lost: false,
      kept: true,
    },
  },
});
/** Two days of each month (task 365). */
const TWICE = proposal("p-dos", "entities.create", {
  action: "create",
  title: "Seminario",
  day: "2026-11-10",
  start: "17:00",
  end: "18:00",
  invitation: {
    until: null,
    endKept: true,
    where: null,
    hourLost: null,
    repeats: {
      rule: {
        freq: "monthly",
        interval: 1,
        byWeekday: null,
        nth: null,
        on: [
          { n: 2, wd: 2 },
          { n: 4, wd: 2 },
        ],
        until: null,
      },
      lost: false,
      kept: true,
    },
  },
});
const places = { "GET api/agent/proposals": [{ proposals: [PLACE, SECOND, TWICE, NOWHERE] }] };
const agent = {
  "GET api/agent/proposals": [{ proposals: [MOVED, OFF, NIGHTS] }],
  "POST api/agent/proposals/:id/accept": [{ run: "run-1", status: "done", replies: [] }],
  "POST api/agent/proposals/:id/reject": [{}],
  "POST api/agent/proposals/:id/restore": [{}],
};

test("D-101 · an event he has that its invitation moves or calls off: as he has it and as it would be, and nothing changes without his «Sí»", async ({
  page,
}) => {
  await openApp(page, "/?still", { agent });
  await page
    .locator(".topbar")
    .getByRole("button", { name: /^Bandeja/ })
    .click();
  const panel = page.locator(".inbox-panel");
  const moved = panel.getByRole("region", { name: /^Invitación cambiada/ });
  await expect(moved).toContainText("que ya tienes en «Eventos»");
  await expect(moved.locator(".clash-field")).toContainText(
    /Como lo tienes.*11 nov, 17:00–18:00.*Como quedaría.*12 nov, 10:00–11:30/s,
  );
  await expect(moved).toContainText("Secretaría Ejemplo");
  const off = panel.getByRole("region", { name: /^Invitación cancelada/ });
  await expect(off).toContainText("Toda la serie desde hoy: 4 días se quitan");
  await expect(off).not.toContainText("Como quedaría");
  await page.screenshot({ path: `${SHOTS}/invitation-changed.png` });
  expect(await requests(page, "POST api/agent/proposals")).toEqual([]);
  await moved.getByRole("button", { name: "Cambiarlo" }).click();
  await expect(moved).toHaveCount(0);
  await page.locator(".toast").getByRole("button", { name: "Deshacer" }).click();
  await expect(moved).toBeVisible();
  await off.getByRole("button", { name: "Dejarlo como está" }).click();
  await expect(off).toHaveCount(0);
  expect(await requests(page, "POST api/agent/proposals")).toEqual([
    "POST api/agent/proposals/p-cambia/accept",
    'POST api/agent/proposals/p-cambia/restore {"run":"run-1"}',
    "POST api/agent/proposals/p-cancela/reject",
  ]);
});

test("D-101 · refused as no longer valid, without a connection or reloaded, the card of a changed invitation stays, and says why", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      ...agent,
      "POST api/agent/proposals/:id/accept": [{ __status: 409, error: "stale" }],
    },
  });
  const bandeja = page.locator(".topbar").getByRole("button", { name: /^Bandeja/ });
  await bandeja.click();
  const moved = page.locator(".inbox-panel").getByRole("region", { name: /^Invitación cambiada/ });
  const take = moved.getByRole("button", { name: "Cambiarlo" });
  await fault(page, { on: "POST api/agent/proposals" });
  await take.click();
  await expect(moved.getByRole("alert")).toContainText("Sin conexión");
  await expect(take).toBeEnabled();
  // From the keyboard: from one button to the other, and Esc only closes the Bandeja.
  await take.focus();
  await page.keyboard.press("Tab");
  await expect(moved.getByRole("button", { name: "Dejarlo como está" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(moved).toHaveCount(0);
  await expect(bandeja).toBeFocused();
  await fault(page, null);
  await bandeja.click();
  await take.click();
  await expect(moved.getByRole("alert")).not.toContainText("Sin conexión");
  await expect(moved.getByRole("alert")).toBeVisible();
  await expect(take).toBeDisabled();
  await page.reload();
  await bandeja.click();
  await expect(take).toBeEnabled();
  expect(await requests(page, "POST api/agent/proposals")).not.toContain(
    "POST api/agent/proposals/p-cambia/reject",
  );
});

test("D-102 · an invitation past midnight that repeats says its end, its days, and what the collection does not keep", async ({
  page,
}) => {
  await openApp(page, "/?still", { agent });
  await page
    .locator(".topbar")
    .getByRole("button", { name: /^Bandeja/ })
    .click();
  const nights = page.locator(".inbox-panel .proposal", { hasText: "Guardia" });
  await expect(nights).toContainText(/12 nov, 22:00 – .*13 nov, 01:30/);
  await expect(nights).toContainText(/Se repite cada semana, jueves, hasta el .*3 dic/);
  await expect(nights).toContainText("solo se guarda el primer día");
  await nights.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${SHOTS}/invitation-series.png` });
});

test("D-101 D-102 · another place of an invitation is shown as he has it and as it would be; one to accept says its place, the weekday of the month and that no hour is kept, all as plain text", async ({
  page,
}) => {
  await openApp(page, "/?still", { agent: { ...agent, ...places } });
  await page
    .locator(".topbar")
    .getByRole("button", { name: /^Bandeja/ })
    .click();
  const panel = page.locator(".inbox-panel");
  const place = panel.getByRole("region", { name: /^Invitación cambiada.*Tutoría/ });
  // When it is does not change: said once.
  await expect(place.locator(".clash-field").first()).toHaveText(
    /^Cuándo es.*11 nov, 17:00–18:00$/,
  );
  await expect(place.locator(".clash-field").nth(1)).toHaveText(
    /^Dónde es\s*Como lo tienes\s*Sala 2\.3\s*Como quedaría\s*Sala 4 · https:/,
  );
  const second = panel.locator(".proposal", { hasText: "Claustro" });
  await expect(second).toContainText("Lugar: Sala <b>de juntas</b> · https://example.zoom.us");
  await expect(second).toContainText("Se repite cada mes, el segundo martes");
  await expect(second).toContainText("no guarda la hora (17:00–18:00)");
  // D-116: two days of a month are both said.
  await expect(panel.locator(".proposal", { hasText: "Seminario" })).toContainText(
    "Se repite cada mes, el segundo y el cuarto martes",
  );
  await expect(panel.locator("a")).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/invitation-place.png`, animations: "disabled" });
  await place.getByRole("button", { name: "Cambiarlo" }).click();
  await expect(place).toHaveCount(0);
  expect(await requests(page, "POST api/agent/proposals")).toEqual([
    "POST api/agent/proposals/p-lugar/accept",
  ]);
});

test.describe("on a phone, in English", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  test("D-101 · the card of a changed invitation fits a phone, its buttons a finger's size, and says it in English", async ({
    page,
  }) => {
    await openApp(page, "/?still", { language: "en", agent });
    await page
      .locator(".m-tabs")
      .getByRole("button", { name: /^Inbox/ })
      .click();
    const moved = page.getByRole("region", { name: /^Invitation changed/ });
    await expect(moved).toContainText(/As you have it.*As it would be/s);
    await page.screenshot({ path: `${SHOTS}/invitation-changed-phone.png` });
    const box = await moved.evaluate((e) => [e.scrollWidth, e.clientWidth]);
    expect(box[0]).toBeLessThanOrEqual(box[1] as number);
    const button = moved.getByRole("button", { name: "Leave it as it is" });
    expect((await button.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  });

  test("D-116 · an invitation on two days of the month says both on a phone, in English, inside its card", async ({
    page,
  }) => {
    await openApp(page, "/?still", { language: "en", agent: { ...agent, ...places } });
    await page
      .locator(".m-tabs")
      .getByRole("button", { name: /^Inbox/ })
      .click();
    const card = page.locator(".proposal", { hasText: "Seminario" });
    await expect(card).toContainText("on the second and on the fourth Tuesday");
    expect(await card.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
    const at = await card.boundingBox();
    expect((at?.x ?? -1) >= 0 && (at?.x ?? 0) + (at?.width ?? 999) <= 390).toBe(true);
  });
  test("D-101 · a long link fits a phone, and another place is said in English", async ({
    page,
  }) => {
    await openApp(page, "/?still", { language: "en", agent: { ...agent, ...places } });
    await page
      .locator(".m-tabs")
      .getByRole("button", { name: /^Inbox/ })
      .click();
    const place = page.getByRole("region", { name: /^Invitation changed.*Tutoría/ });
    const nowhere = page.getByRole("region", { name: /^Invitation changed.*Taller/ });
    await expect(nowhere).toContainText(/Where it is.*As you have it.*No place.*Sala 4/s);
    await expect(place).toContainText(
      /Where it is.*As you have it.*Sala 2\.3.*As it would be.*Sala 4/s,
    );
    const second = page.locator(".proposal", { hasText: "Claustro" });
    await expect(second).toContainText("on the second Tuesday");
    await second.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${SHOTS}/invitation-place-phone.png`, animations: "disabled" });
    for (const c of [place, second]) {
      const box = await c.evaluate((e) => [e.scrollWidth, e.clientWidth]);
      expect(box[0]).toBeLessThanOrEqual(box[1] as number);
    }
  });
});
