import { expect, type Page, test } from "@playwright/test";
import {
  ACCESS,
  ASK_TURN,
  AUDIT_ACTIONS,
  AUDIT_DETAIL,
  AUDIT_SUMMARY,
  CARD_COMPACT,
  CARD_DETAILED,
  CHOICES_AGENT,
  CHOICES_READING,
  confirmTurn,
  EXTENSIONS,
  GUIDE,
  MAIL_SUGGESTED,
  MAP,
  MODELS_CATALOGUE,
  MODELS_EVALUATED,
  MODELS_LIST,
  MODELS_PARTS,
  PROPOSALS,
  REQUESTS,
  ROW_HISTORY,
  RUN_2,
  RUNS_EXPLAINED,
  STORAGE,
  TEXT_REPLY,
  VISIBILITY,
} from "./agent-scenarios.ts";
import {
  activityAudit,
  audit,
  MODELS_TEXT,
  modelsAudit,
  notesAudit,
  settingsAudit,
  templatesAudit,
} from "./audit.ts";
import { LEER_CORREO } from "./automation-data.ts";
import { mapSettled, openApp, openInboxPage, PAGE_FROM_HOME, TEMPLATE } from "./fixtures.ts";

/**
 * Text fits its box, everywhere (Boni Calendar's rule): no control breaks its label over two lines and nothing
 * sticks out of a box that does not clip or scroll. Every surface (sidebar, top bar, cards and their controls,
 * floating boxes, side panel, settings, toast, a widget), in Spanish and English, at a normal and a narrow window.
 * A new surface must be added here.
 */

const L = {
  es: {
    period: "Periodo",
    filters: "Filtros",
    addFilter: "Añadir filtro",
    filter: "Filtro",
    viewSettings: "Ajustes de la vista",
    addView: "Añadir vista",
    more: "Más",
    edit: /^Editar…/,
    settings: "Ajustes",
    pageMenu: "Más opciones",
    collections: "Mis datos",
    number: "Cifra",
    collection: "Colección",
    filterRows: "Solo algunas filas",
    add: "Añadir un bloque",
    blockMenu: /^Mover o modificar/,
    modify: "Modificar…",
  },
  en: {
    period: "Period",
    filters: "Filters",
    addFilter: "Add filter",
    filter: "Filter",
    viewSettings: "View settings",
    addView: "Add a view",
    more: "More",
    edit: /^Edit…/,
    settings: "Settings",
    pageMenu: "More options",
    collections: "My data",
    number: "Number",
    collection: "Collection",
    filterRows: "Only some rows",
    add: "Add a block",
    blockMenu: /^Move or modify/,
    modify: "Modify…",
  },
};

for (const language of ["es", "en"] as const) {
  for (const width of [1440, 900]) {
    test(`every surface fits (${language}, ${width} px)`, async ({ page }) => {
      const l = L[language];
      await page.setViewportSize({ width, height: 860 });
      const issues: string[] = [];
      await openApp(page, "/?still", {
        language,
        agent: {
          "GET api/agent/visibility": [VISIBILITY],
          "GET api/agent/access": [ACCESS],
          "GET api/mail": [MAIL_SUGGESTED],
          "GET api/mail/guide": [GUIDE],
          "GET api/agent/extensions": [EXTENSIONS],
        },
      });
      await expect(page.locator(".doc-charts .chart-card")).toHaveCount(3);
      await page.locator(".chart-card .chart svg").first().waitFor();
      issues.push(...(await audit(page, "home")));

      const card = page.locator(".doc-charts .chart-card").first();
      await card.hover();
      issues.push(...(await audit(page, "card controls")));
      await card.getByRole("button", { name: l.period }).click();
      issues.push(...(await audit(page, "period menu")));
      await page.keyboard.press("Escape");
      await card.hover();
      await card.getByRole("button", { name: l.filters }).click();
      await page.locator(".pop-box").getByRole("button", { name: l.addFilter }).click();
      await page.getByRole("menuitem").nth(2).click();
      issues.push(...(await audit(page, "filters box")));
      await page.keyboard.press("Escape");
      await card.hover();
      await card.getByRole("button", { name: l.more }).click();
      issues.push(...(await audit(page, "chart menu")));
      await page.keyboard.press("Escape");

      await page.locator(".doc-actions .btn.primary").click();
      await page.locator(".side-panel .form").waitFor();
      issues.push(...(await audit(page, "capture panel")));
      await page.keyboard.press("Escape");

      await card.hover();
      await card.getByRole("button", { name: l.more }).click();
      await page.getByRole("menuitem", { name: l.edit }).click();
      await page.locator(".side-panel .chart-options .opt-row").first().waitFor();
      issues.push(...(await audit(page, "editor panel")));
      await page.locator(".side-panel .opt-disclosure").click();
      await page.locator(".side-panel .opt-more .opt-value").first().click();
      issues.push(...(await audit(page, "editor style options")));
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");

      await page.locator(".doc-tail").click();
      await page.keyboard.type("/", { delay: 20 });
      await page.locator(".slash-menu").waitFor();
      issues.push(...(await audit(page, "block menu (/)")));
      await page.keyboard.press("Escape");
      const blk = page.locator(".blk-chart").first();
      await blk.hover();
      await blk.locator(".blk-handle button").click();
      issues.push(...(await audit(page, "block handle menu")));
      await page.keyboard.press("Escape");
      // A number from a collection, its panel (drawn from the block catalogue), the "+" menu, its click menu.
      await page.locator(".doc-tail").click();
      await page.keyboard.type(`/${l.number}`, { delay: 20 });
      await page
        .locator(".slash-menu")
        .getByRole("menuitem", { name: l.number, exact: true })
        .click();
      await page.locator(".side-panel .block-panel").waitFor();
      issues.push(...(await audit(page, "block with no data chosen")));
      await page
        .locator(".side-panel")
        .getByRole("combobox", { name: l.collection, exact: true })
        .selectOption("t_libro");
      await page.locator(".blk-number .kpi-value").filter({ hasText: "3" }).waitFor();
      issues.push(...(await audit(page, "block panel")));
      await page.locator(".side-panel").getByRole("button", { name: l.filterRows }).click();
      issues.push(...(await audit(page, "block panel, some rows")));
      await page.keyboard.press("Escape");
      const num = page.locator(".blk-number").first();
      await num.hover();
      await num.getByRole("button", { name: l.add }).click();
      await page.locator(".add-menu").waitFor();
      issues.push(...(await audit(page, "add menu (+)")));
      await page.keyboard.press("Escape");
      // A click lists what it counts; the right click opens its menu.
      await num.locator(".kpi-value").click();
      await page.locator(".side-panel .rows-panel").waitFor();
      issues.push(...(await audit(page, "block rows")));
      await page.keyboard.press("Escape");
      await num.locator(".kpi-value").click({ button: "right" });
      issues.push(...(await audit(page, "block menu (right click)")));
      await page.keyboard.press("Escape");
      // A button's panel: its data with the capture's own form.
      const button = page.locator(".doc-actions .blk").nth(1);
      await button.hover();
      await button.getByRole("button", { name: l.blockMenu }).click();
      await page.getByRole("menuitem", { name: l.modify }).click();
      await page.locator(".side-panel .block-panel-values .form").waitFor();
      issues.push(...(await audit(page, "button panel")));
      await page.keyboard.press("Escape");
      await page.locator(".topbar").getByRole("button", { name: l.pageMenu }).click();
      issues.push(...(await audit(page, "page menu")));
      await page.keyboard.press("Escape");
      await page.locator(".doc-tail").click();
      await page.keyboard.type("/libros", { delay: 15 });
      await page.keyboard.press("Enter");
      await page.locator(".db-table tbody tr").first().waitFor();
      issues.push(...(await audit(page, "database table")));
      // The head (task 69): the bar of order and filters, the view's settings.
      await page.locator(".db-head").getByRole("button", { name: l.filter, exact: true }).click();
      await page.locator(".db-bar").waitFor();
      issues.push(...(await audit(page, "view bar")));
      await page.keyboard.press("Escape");
      await page.locator(".db-head").getByRole("button", { name: l.viewSettings }).click();
      issues.push(...(await audit(page, "view settings")));
      await page.keyboard.press("Escape");
      // A page's block keeps one view: its tab changes its layout.
      await page.locator(".db-views .db-view-tab").click();
      issues.push(...(await audit(page, "view layouts")));
      await page.locator(".db-layout-tile").nth(1).click();
      await page.locator(".db-column").first().waitFor();
      issues.push(...(await audit(page, "database board")));
      await page.locator(".db-views .db-view-tab").click();
      await page.locator(".db-layout-tile").nth(4).click();
      await page.locator(".db-cal-grid").waitFor();
      issues.push(...(await audit(page, "database calendar")));
      await page.locator(".db .protect-pill").click();
      await page.locator(".protect-menu").waitFor();
      issues.push(...(await audit(page, "protection menu")));
      await page.keyboard.press("Escape");
      await page.locator(".sidebar").getByRole("button", { name: l.collections }).click();
      await page.locator(".my-data .db-table").waitFor();
      issues.push(...(await audit(page, "collections")));
      await page.locator(".my-data .db-head").getByRole("button", { name: l.addView }).click();
      issues.push(...(await audit(page, "new view")));
      await page.keyboard.press("Escape");
      // «Mis datos» is a collection (F6b): a row's level and its mother are picked in its cells.
      const documentos = page.locator(".my-data .db-table tbody tr", { hasText: "Documentos" });
      await documentos.locator("td").nth(4).locator(".db-cell").click();
      await page.getByRole("menu").waitFor();
      issues.push(...(await audit(page, "level menu")));
      await page.keyboard.press("Escape");
      await documentos.locator("td").nth(3).locator(".db-cell").click();
      await page.getByRole("menu").waitFor();
      issues.push(...(await audit(page, "mother picker")));
      await page.keyboard.press("Escape");
      await page
        .locator(".my-data .db-table")
        .getByRole("button", { name: /^(Nombre|Name): Libros$/ })
        .click();
      await page.locator(".col-protect").waitFor();
      issues.push(...(await audit(page, "collection page")));

      await page.locator(".sidebar").getByRole("button", { name: l.settings }).click();
      await page.locator(".modal").waitFor();
      issues.push(...(await settingsAudit(page)));
      expect(issues).toEqual([]);
    });
  }

  test(`the login form and a widget fit (${language})`, async ({ page }) => {
    const issues: string[] = [];
    await openApp(page, "/?still", { language, legacy: true });
    await page.locator(".topbar .pill.warn").click();
    await page.locator(".modal .server-form").waitFor();
    issues.push(...(await audit(page, "login form")));
    await page.setViewportSize({ width: 300, height: 200 });
    await openApp(page, "/?widget=w-monthly-spending&chart=monthly-spending&still", { language });
    await page.locator(".widget .card-title").waitFor();
    await page.locator(".widget").hover();
    issues.push(...(await audit(page, "widget")));
    expect(issues).toEqual([]);
  });
}

/** The phone (MobileApp): every surface at a small phone's width, with real taps. */
const P = {
  es: {
    more: /^Más detalles/,
    menu: "Opciones de Café",
    edit: "Editar",
    chartMenu: "Opciones de la gráfica",
    settings: "Ajustes",
    discard: "Descartar",
    props: "Propiedades",
    moreMenu: "Más",
    chats: "Conversaciones",
  },
  en: {
    more: /^More details/,
    menu: "Options of Café",
    edit: "Edit",
    chartMenu: "Chart options",
    settings: "Settings",
    discard: "Discard",
    props: "Properties",
    moreMenu: "More",
    chats: "Conversations",
  },
};
/** Today in the calendars with titles as long as a person writes them, to see they wrap and never spill. */
const LONG_TODAY = [
  {
    id: "r1",
    type: "t_libro",
    collection: "Libros",
    title: "Llamar al fontanero para que mire la caldera y el radiador del cuarto de invitados",
    start: "10:00",
    task: true,
    done: false,
    doneField: "f_fav",
  },
];
test.describe("on a phone", () => {
  test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });
  for (const language of ["es", "en"] as const) {
    test(`every phone surface fits (${language})`, async ({ page }) => {
      const l = P[language];
      const issues: string[] = [];
      await openApp(page, "/?still", {
        language,
        today: LONG_TODAY,
        agent: {
          "GET api/agent/visibility": [VISIBILITY],
          "GET api/agent/access": [ACCESS],
          "GET api/mail": [MAIL_SUGGESTED],
          "GET api/mail/guide": [GUIDE],
          "GET api/agent/extensions": [EXTENSIONS],
          "GET api/agent/proposals": [PROPOSALS],
        },
      });
      // Inicio: the day, what waits, today and the charts.
      await expect(page.locator(".m-chart-row")).toHaveCount(3);
      issues.push(...(await audit(page, "phone home")));
      // «Crear»: capturing and the shortcuts, then something new.
      await page.locator(".m-fab").tap();
      await expect(page.locator(".m-shortcut")).toHaveCount(2);
      issues.push(...(await audit(page, "phone create")));
      await page.locator(".m-capture").tap();
      await page.getByRole("button", { name: l.more }).tap();
      issues.push(...(await audit(page, "phone form")));
      await page.locator(".m-sheet .form input").first().fill("12");
      await page.keyboard.press("Escape");
      await page.locator(".m-action-sheet").waitFor();
      issues.push(...(await audit(page, "phone discard question")));
      await page.getByRole("menuitem", { name: l.discard }).tap();
      await page.locator(".m-fab").tap();
      await page.getByRole("button", { name: l.menu }).tap();
      issues.push(...(await audit(page, "phone shortcut menu")));
      await page.getByRole("menuitem", { name: l.edit }).tap();
      await page.locator(".m-sheet .form").waitFor();
      issues.push(...(await audit(page, "phone shortcut editor")));
      await page.keyboard.press("Escape");
      // «Páginas»: the search, the pages and the collections; a collection; a note with its chips and its sheet.
      await page.locator(".m-tab").nth(1).tap();
      await page.locator(".m-searchbar").waitFor();
      issues.push(...(await audit(page, "phone pages")));
      await page.locator(".m-item-main", { hasText: "Libros" }).tap();
      await expect(page.locator(".m-swipe-row")).toHaveCount(3);
      issues.push(...(await audit(page, "phone collection")));
      await page.locator(".m-swipe-row").first().locator(".m-item-main").tap();
      await page.locator(".m-row-chips").waitFor();
      issues.push(...(await audit(page, "phone note")));
      await page.getByRole("button", { name: l.props }).tap();
      await page.locator(".m-bottom-sheet .row-prop").first().waitFor();
      issues.push(...(await audit(page, "phone note properties")));
      await page.keyboard.press("Escape");
      await page.locator(".m-top").getByRole("button", { name: l.moreMenu }).tap();
      await page.locator(".m-action-sheet").waitFor();
      issues.push(...(await audit(page, "phone note menu")));
      await page.keyboard.press("Escape");
      // Boni: its greeting, and its conversations in a drawer; the Bandeja.
      await page.locator(".m-tab").nth(2).tap();
      await page.locator(".chat-hello").waitFor();
      issues.push(...(await audit(page, "phone boni")));
      await page.locator(".m-top").getByRole("button", { name: l.chats }).tap();
      await page.locator(".chat-drawer").waitFor();
      issues.push(...(await audit(page, "phone conversations")));
      await page.keyboard.press("Escape");
      await page.locator(".m-tab").nth(3).tap();
      await page.locator(".m-large h1").waitFor();
      issues.push(...(await audit(page, "phone inbox")));
      // A chart from Inicio, and its editor.
      await page.locator(".m-tab").nth(0).tap();
      await page.locator(".m-chart-row").nth(1).tap();
      await page.locator(".m-chart-body .chart svg").waitFor();
      issues.push(...(await audit(page, "phone chart")));
      await page.getByRole("button", { name: l.chartMenu }).tap();
      await page.getByRole("menuitem", { name: l.edit }).tap();
      await page.locator(".m-sheet .chart-options .opt-row").first().waitFor();
      issues.push(...(await audit(page, "phone chart editor")));
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: l.settings }).tap();
      await page.locator(".modal").waitFor();
      issues.push(...(await settingsAudit(page, "phone ")));
      expect(issues).toEqual([]);
    });
  }
});

/** The conversation with the agent: a reply, a question, a confirmation, the inbox and the log. */
const AGENT = {
  "POST api/agent/turn": [TEXT_REPLY, ASK_TURN, confirmTurn("c1")],
  "GET api/agent/proposals": [
    {
      proposals: [
        ...PROPOSALS.proposals,
        {
          ...CARD_DETAILED,
          card: {
            ...CARD_DETAILED.card,
            canMarkDone: true,
            wouldAccept: true,
            site: "https://asistencia-de-todos-los-grupos.departamento-de-ejemplo.example.org/hoy",
          },
        },
        CARD_COMPACT,
      ],
    },
  ],
  "GET api/agent/requests": [REQUESTS],
  "GET api/agent/runs": [RUNS_EXPLAINED],
  "GET api/agent/runs/:id": [RUN_2],
};
const C = {
  es: {
    chat: "Conversación",
    box: "Escribe a Boni…",
    inbox: /^Bandeja/,
    log: "Registro",
    tab: "Boni",
    chats: "Conversaciones",
  },
  en: {
    chat: "Conversation",
    box: "Write to Boni…",
    inbox: /^Inbox/,
    log: "Activity log",
    tab: "Boni",
    chats: "Conversations",
  },
};
async function converse(page: Page, l: (typeof C)["es"], issues: string[], where: string) {
  for (const text of ["uno", "dos", "tres"]) {
    const box = page.getByRole("textbox", { name: l.box });
    await box.fill(text);
    await box.press("Enter");
    await expect(page.locator(".turn")).toHaveCount(["uno", "dos", "tres"].indexOf(text) + 1);
    await expect(page.locator(".turn-answer").last()).not.toBeEmpty();
  }
  await page.locator(".confirm-card").waitFor();
  issues.push(...(await audit(page, `${where} conversation`)));
  if (where === "phone") {
    // On the phone the Bandeja is a place of its own, and «Registro» is at the foot of the conversations; the
    // keyboard goes down first (it stays up after sending, and the tab bar steps aside while it is).
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.locator(".m-tabs").getByRole("button", { name: l.inbox }).click();
    await page.locator(".proposal").first().waitFor();
    issues.push(...(await audit(page, `${where} inbox`)));
    await page.locator(".m-tabs").getByRole("button", { name: l.tab, exact: true }).click();
    await page.locator(".m-top").getByRole("button", { name: l.chats }).click();
  } else {
    await openInboxPage(page);
    await page.locator(".proposal").first().waitFor();
    issues.push(...(await audit(page, `${where} inbox`)));
    await page.keyboard.press("Escape");
  }
  await page.getByRole("button", { name: l.log, exact: true }).last().click();
  await page.locator(".log-list li").first().waitFor();
  await page.locator(".log-list li").nth(1).locator(".log-head").click();
  await page.locator(".log-step").first().waitFor();
  issues.push(...(await audit(page, `${where} log`)));
  if (where !== "phone") {
    // The inbox as a panel on the right, its cards opened and closed.
    await page.locator(".topbar").getByRole("button", { name: l.inbox }).click();
    await page.locator(".inbox-panel .inbox-card").first().waitFor();
    issues.push(...(await audit(page, `${where} inbox panel`)));
    await page.locator(".inbox-panel .inbox-card.compact .inbox-more").first().click();
    issues.push(...(await audit(page, `${where} inbox panel opened`)));
    // Correcting a card: its title and collection.
    await page.locator(".inbox-panel .inbox-card.detailed .inbox-fix").first().click();
    await page.locator(".inbox-panel .inbox-correct").first().waitFor();
    issues.push(...(await audit(page, `${where} inbox panel correcting`)));
    // A proposal on its own page.
    await page.locator(".inbox-panel .inbox-card.detailed .inbox-open").first().click();
    await page.locator(".proposal-page .pp-title").waitFor();
    issues.push(...(await audit(page, `${where} proposal page`)));
  }
}
for (const language of ["es", "en"] as const) {
  for (const width of [1440, 900]) {
    test(`the conversation fits (${language}, ${width} px)`, async ({ page }) => {
      const l = C[language];
      const issues: string[] = [];
      await page.setViewportSize({ width, height: 860 });
      await openApp(page, "/?still", { language, agent: AGENT });
      await page.getByRole("button", { name: l.chat }).click();
      await converse(page, l, issues, `${width}`);
      expect(issues).toEqual([]);
    });
  }
  test(`the conversation fits beside the Bandeja in a narrow window (${language}): its send button and every label whole`, async ({
    page,
  }) => {
    const l = C[language];
    await page.setViewportSize({ width: 1440, height: 800 });
    await openApp(page, "/?still", {
      language,
      agent: { ...AGENT, "GET api/agent/models/choices": [CHOICES_AGENT] },
    });
    await page.getByRole("button", { name: l.chat }).click();
    await page.locator(".topbar").getByRole("button", { name: l.inbox }).click();
    await expect(page.locator(".inbox-panel .inbox-card").first()).toBeVisible();
    await page.getByRole("textbox", { name: l.box }).fill("uno");
    const send = page.locator(".chat-send");
    const issues: string[] = [];
    // The app's sidebar open, then folded (`[`): the Bandeja takes its room in a narrow window.
    for (const sidebar of ["open", "folded"]) {
      if (sidebar === "folded") {
        // Folded with room for it: in a narrow window beside the Bandeja `[` brings it over the page.
        await page.setViewportSize({ width: 1440, height: 800 });
        await page.locator(".topbar").click({ position: { x: 12, y: 2 } });
        await page.keyboard.press("[");
      }
      for (const width of [1024, 900, 800, 768]) {
        await page.setViewportSize({ width, height: 800 });
        // The list of conversations beside the chat goes a moment after the window narrows.
        await expect(page.locator(".chat-list")).toHaveCount(width > 900 ? 1 : 0);
        // Where it is, a click reaches it: nothing over it, side to side. Not Playwright's click, even a trial one: it
        // first scrolls the button out from under the panel, which a person cannot do.
        await expect
          .poll(
            () =>
              send.evaluate((e) => {
                const b = e.getBoundingClientRect();
                return [b.left + 6, b.right - 6].every((x) =>
                  e.contains(document.elementFromPoint(x, b.top + b.height / 2)),
                );
              }),
            { message: `the send button at ${width} px, sidebar ${sidebar}` },
          )
          .toBe(true);
        const where = `${width} px, sidebar ${sidebar}`;
        issues.push(...(await audit(page, where)));
        issues.push(
          ...(await page.evaluate((where) => {
            const panel = document.querySelector(".inbox-panel")?.getBoundingClientRect().left ?? 0;
            return [
              ...document.querySelectorAll(".chat-tools .pill, .chat-tools .pill span, .chat"),
            ]
              .filter(
                (e) =>
                  e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > panel + 1,
              )
              .map((e) => `${where}: cut: ${e.className} ${e.textContent?.slice(0, 20)}`);
          }, where)),
        );
      }
    }
    expect(issues).toEqual([]);
  });
  test(`the conversation fits on a phone (${language})`, async ({ page }) => {
    const l = C[language];
    const issues: string[] = [];
    await page.setViewportSize({ width: 360, height: 740 });
    await openApp(page, "/?still", { language, agent: AGENT });
    await page.getByRole("button", { name: l.tab, exact: true }).click();
    await converse(page, l, issues, "phone");
    expect(issues).toEqual([]);
  });
}

/** «Automatizaciones» (F8): its table, its map with a node's panel, its filters open and one unfolded, and its canvas. */
const FLOWS_TEXT = {
  es: {
    nav: "Automatizaciones",
    table: "Tabla",
    map: "Mapa",
    filters: "Filtros",
    steps: "Ver los pasos",
  },
  en: {
    nav: "Automations",
    table: "Table",
    map: "Map",
    filters: "Filters",
    steps: "Show the steps",
  },
};
for (const language of ["es", "en"] as const) {
  for (const width of [1440, 900]) {
    test(`«Automatizaciones», its map and an automation's canvas fit (${language}, ${width} px)`, async ({
      page,
    }) => {
      const l = FLOWS_TEXT[language];
      await page.setViewportSize({ width, height: 860 });
      await openApp(page, "/?still", {
        language,
        agent: {
          "GET api/agent/map": [MAP],
          "GET api/agent/models": [MODELS_EVALUATED],
        },
        automations: [LEER_CORREO],
      });
      const issues: string[] = [];
      await page.locator(".sidebar").getByRole("button", { name: l.nav, exact: true }).click();
      await page.locator(".db-table tbody tr").first().waitFor();
      issues.push(...(await audit(page, `${width} flows table`)));
      await page.getByRole("tab", { name: l.map }).click();
      await page.locator(".mp-card").first().waitFor();
      issues.push(...(await audit(page, `${width} flows map`)));
      await mapSettled(page);
      await page.locator(".mp-card.automation .mp-name").first().click();
      await page.locator(".mp-panel").waitFor();
      await page.locator(".mp-panel").getByRole("button", { name: l.steps }).click();
      await page.locator(".mp-step").first().waitFor();
      issues.push(...(await audit(page, `${width} flows map panel`)));
      await page.getByRole("button", { name: l.filters }).click();
      issues.push(...(await audit(page, `${width} flows map filters`)));
      await page.keyboard.press("Escape");
      await page.getByRole("tab", { name: l.table }).click();
      await page
        .locator(".db-table tbody tr")
        .first()
        .getByText(/Leer correo|Read mail/)
        .click();
      await page.locator(".auto-card").first().waitFor();
      issues.push(...(await audit(page, `${width} automation page`)));
      expect(issues).toEqual([]);
    });
  }
}

/** «Modelos»: every section opened, a role's cases and the panel to change it; the template pages. */
for (const language of ["es", "en"] as const) {
  for (const width of [1440, 900]) {
    test(`«Modelos», the template pages, «Registro» and «Auditoría» fit (${language}, ${width} px)`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 860 });
      await openApp(page, "/?still", {
        language,
        agent: {
          "GET api/agent/models": [MODELS_EVALUATED],
          "GET api/agent/models/catalogue": [MODELS_CATALOGUE],
          "GET api/agent/models/list": [MODELS_LIST],
          "GET api/agent/models/choices": [CHOICES_READING],
          "GET api/agent/models/evaluation": [MODELS_PARTS],
          "GET api/agent/map": [MAP],
          "GET api/data/audit/summary": [AUDIT_SUMMARY],
          "GET api/data/audit/actions": [AUDIT_ACTIONS],
          "GET api/data/audit/actions/:seq": [AUDIT_DETAIL],
          "GET api/agent/runs": [RUNS_EXPLAINED],
        },
        pages: [PAGE_FROM_HOME, TEMPLATE("uso-ia"), TEMPLATE("actividad"), TEMPLATE("registro")],
      });
      expect([
        ...(await modelsAudit(page, MODELS_TEXT[language], `${width}`)),
        ...(await templatesAudit(page, MODELS_TEXT[language], `${width}`)),
        ...(await activityAudit(page, MODELS_TEXT[language], `${width}`)),
      ]).toEqual([]);
    });
  }
}

/** «Memoria» with one of each kind, one being written and a menu open. */
for (const language of ["es", "en"] as const) {
  for (const width of [1440, 900]) {
    test(`«Memoria» fits (${language}, ${width} px)`, async ({ page }) => {
      const issues: string[] = [];
      await page.setViewportSize({ width, height: 860 });
      const from = { how: "asked", conversation: "c1", said: "palabra ".repeat(20) };
      const one = { version: 1, part: "fact", state: "used", at: 1, changed: 2, from };
      await openApp(page, "/?still", {
        language,
        memories: [
          { ...one, id: "e_1", text: "Prefiere respuestas cortas" },
          { ...one, id: "e_2", text: "Trabaja ".repeat(60), part: "you", state: "closed" },
          { ...one, id: "e_3", text: "Le gusta madrugar", state: "asks" },
        ],
      });
      await page
        .locator(".sidebar")
        .getByRole("button", { name: MODELS_TEXT[language].chat })
        .click();
      await page
        .locator(".chat-tools")
        .getByRole("button", { name: /^(Memoria|Memory)$/ })
        .click();
      await page.locator(".memory-item").first().waitFor();
      issues.push(...(await audit(page, `${width} memory`)));
      await page
        .locator(".memory-item")
        .getByRole("button", { name: /^(Cambiarlo|Change it)/ })
        .click();
      await page.locator(".memory-item textarea").waitFor();
      await page.locator(".memory-more").last().click();
      await page.getByRole("menu").waitFor();
      issues.push(...(await audit(page, `${width} memory open`)));
      expect(issues).toEqual([]);
    });
  }
}

/** «Mis datos» with a collection open, a note's history and the collections' usage. */
const N = {
  es: { notes: "Mis datos", history: "Historial" },
  en: { notes: "My data", history: "History" },
};
for (const language of ["es", "en"] as const) {
  for (const width of [1440, 900]) {
    test(`the notes, a note's history and the collections' usage fit (${language}, ${width} px)`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 860 });
      await openApp(page, "/?still", {
        language,
        agent: {
          "GET api/data/audit/rows/:id": [ROW_HISTORY],
          "GET api/data/audit/storage": [STORAGE],
          "GET api/data/audit/summary": [AUDIT_SUMMARY],
        },
      });
      expect(await notesAudit(page, N[language], `${width}`)).toEqual([]);
    });
  }
}
