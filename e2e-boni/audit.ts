import type { Page } from "@playwright/test";
import { inFull, openInTree } from "./fixtures.ts";

/**
 * The checks the overflow and worst-case tests share: text fits its box and no control breaks its label over
 * two lines (Boni Calendar's rule), on every surface, and every section of Settings with every group open.
 */

const SURFACES =
  ".sidebar, .topbar, .chart-card, .card-controls, .pop-box, .side-panel, .modal, .toast, .empty-state, " +
  ".doc, .slash-menu, .db, .find-box, .protect-menu, .cols-table, " +
  ".m-top, .m-scroll, .m-tabs, .m-sheet, .m-action-sheet, .m-periods, .chat, .agent-page";
/** One line each, but the options of a question, which the phone shows whole in the lines they take (task 273). */
const SINGLE_LINE =
  "button:not(.m-app .ask-options *), .btn, .pill:not(.m-app .ask-options *), .ctl, .choice, .menu-item, .segmented > *, .picked-chip, .card-title, .nav-name, " +
  ".m-title, .m-shortcut-name, .m-shortcut-sub, .m-chart-row-name, .m-chart-row-sub, .m-tab-label, .link-btn, .confirm-row dt";

export async function audit(page: Page, where: string): Promise<string[]> {
  return page.evaluate(
    ({ surfaces, singleLine, where }) => {
      const issues: string[] = [];
      const visible = (el: Element) => {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none";
      };
      const name = (el: Element) => {
        const cls =
          typeof el.className === "string" && el.className
            ? `.${el.className.trim().split(/\s+/).join(".")}`
            : "";
        return `${el.tagName.toLowerCase()}${cls} "${(el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 40)}"`;
      };
      for (const surface of document.querySelectorAll(surfaces)) {
        if (!visible(surface)) continue;
        const anchors = new Set<Element>();
        for (const el of surface.querySelectorAll("*")) {
          const pos = getComputedStyle(el).position;
          if (pos !== "absolute" && pos !== "fixed") continue;
          for (let a = el.parentElement; a && a !== surface.parentElement; a = a.parentElement)
            anchors.add(a);
        }
        for (const el of surface.querySelectorAll("*")) {
          if (!visible(el) || el instanceof SVGElement || anchors.has(el)) continue;
          // Only a screen reader's: a pixel, never painted (a chart's values, task 219).
          if (el.closest(".sr-only")) continue;
          const cs = getComputedStyle(el);
          if (
            cs.overflowX === "visible" &&
            el.scrollWidth > el.clientWidth + 1 &&
            el.clientWidth > 0
          ) {
            issues.push(
              `${where}: wider than its box: ${name(el)} (${el.scrollWidth} > ${el.clientWidth})`,
            );
          }
        }
        const walker = document.createTreeWalker(surface, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          if (!(n.textContent ?? "").trim()) continue;
          const host = n.parentElement?.closest(singleLine);
          if (!host || !surface.contains(host) || !visible(host)) continue;
          // What a number covers takes a second line on a narrow tile, on purpose (styles.css); its name and figure do not.
          if (n.parentElement?.closest(".kpi-note")) continue;
          const range = document.createRange();
          range.selectNodeContents(n);
          const tops = new Set(
            [...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top)),
          );
          if (tops.size > 1) issues.push(`${where}: label on ${tops.size} lines: ${name(host)}`);
        }
      }
      return [...new Set(issues)];
    },
    { surfaces: SURFACES, singleLine: SINGLE_LINE, where },
  );
}

/** Every section of Settings, with every group opened. */
export async function settingsAudit(page: Page, prefix = ""): Promise<string[]> {
  const issues: string[] = [];
  const tabs = page.locator(".modal [role=tab]");
  const n = await tabs.count();
  for (let i = 0; i < n; i++) {
    const tab = tabs.nth(i);
    await tab.click();
    const name = (await tab.textContent()) ?? String(i);
    await page.locator(".modal .settings-pane h3").first().waitFor();
    // Wait for what a section loads (the mailbox, the visibility list) before opening its groups.
    await page.waitForTimeout(150);
    const closed = page.locator('.modal .disclosure-head[aria-expanded="false"]');
    while ((await closed.count()) > 0) await closed.first().click();
    issues.push(...(await audit(page, `${prefix}settings: ${name}`)));
  }
  return issues;
}

/** «Modelos», «Registro», «Auditoría» and the template pages: words to find their controls by. */
export const MODELS_TEXT = {
  es: {
    settings: "Ajustes",
    nav: "Automatizaciones",
    modelsTab: "Modelos",
    conns: /^Claves/,
    budget: "Cambiar el presupuesto",
    change: "Cambiar",
    add: "Añadir modelo",
    cases: "Ver los casos",
    chat: "Conversación",
    activity: "Registro",
    openAudit: "Auditoría",
    runs: /^Ejecuciones/,
    usoIa: "Uso de la IA",
    actividad: "Actividad",
  },
  en: {
    settings: "Settings",
    nav: "Flows",
    modelsTab: "Models",
    conns: /^Keys/,
    budget: "Change the budget",
    change: "Change",
    add: "Add model",
    cases: "See the cases",
    chat: "Conversation",
    activity: "Activity log",
    openAudit: "Audit",
    runs: /^Runs/,
    usoIa: "AI usage",
    actividad: "Activity",
  },
};

/**
 * Ajustes → Modelos (again its place since «Modelos» left «Automatizaciones», docs/sistema.md §4.4; without uses,
 * §5.16) with every part opened: the budget, the keys, a row «De la cuenta» changing, models opened with their cases
 * and the finder.
 */
export async function modelsAudit(page: Page, l: (typeof MODELS_TEXT)["es"], where: string) {
  const issues: string[] = [];
  await page.locator(".sidebar").getByRole("button", { name: l.settings }).click();
  await page.locator(".modal").getByRole("tab", { name: l.modelsTab }).click();
  const rows = page.locator(".models-items .models-item");
  await rows.first().waitFor();
  issues.push(...(await audit(page, `${where} models`)));
  await page.getByRole("button", { name: l.budget }).click();
  issues.push(...(await audit(page, `${where} models spending`)));
  await page.getByRole("button", { name: l.conns }).click();
  issues.push(...(await audit(page, `${where} models opened`)));
  // «Cambiar» a row «De la cuenta»: its choices and how many follow it.
  await page
    .getByRole("button", { name: new RegExp(`^${l.change} · `) })
    .first()
    .click();
  await page.locator(".models-account-edit").waitFor();
  issues.push(...(await audit(page, `${where} models account`)));
  // His first two and the last (the server's), each opened with its cases.
  const n = await rows.count();
  for (const i of [...new Set([0, 1, n - 1])].filter((x) => x >= 0 && x < n)) {
    await rows.nth(i).locator(".models-item-main").click();
    await page.locator(".models-panel").waitFor();
    const cases = page.locator(".models-panel").getByRole("button", { name: l.cases });
    if (await cases.count()) {
      await cases.click();
      await page.locator(".models-panel .models-cases").first().waitFor();
    }
    issues.push(...(await audit(page, `${where} models model ${i}`)));
    // Back to the list.
    await page.keyboard.press("Escape");
    await rows.first().waitFor();
  }
  await page.getByRole("button", { name: l.add, exact: true }).click();
  await page.locator(".models-panel .models-option").first().click();
  await page.locator(".models-compare").waitFor();
  issues.push(...(await audit(page, `${where} models add`)));
  await page.keyboard.press("Escape");
  await rows.first().waitFor();
  await page.keyboard.press("Escape");
  if (await page.locator(".modal").count()) await page.keyboard.press("Escape");
  await page.locator(".modal").waitFor({ state: "detached" });
  return issues;
}

/** The template pages («Uso de la IA», «Actividad») and what one of their numbers counts. */
export async function templatesAudit(page: Page, l: (typeof MODELS_TEXT)["es"], where: string) {
  const issues: string[] = [];
  await openInTree(page, l.usoIa);
  await page.locator(".blk-number .kpi-value").first().waitFor();
  await page.locator(".blk-bars .barlist-row").first().waitFor();
  issues.push(...(await audit(page, `${where} uso-ia`)));
  await page.locator(".blk-number").first().click();
  await page.locator(".rows-panel-list li").first().waitFor();
  issues.push(...(await audit(page, `${where} uso-ia rows`)));
  await page.keyboard.press("Escape");
  await openInTree(page, l.actividad);
  await page.locator(".db-table tbody tr").first().waitFor();
  issues.push(...(await audit(page, `${where} actividad`)));
  return issues;
}

/** «Registro» with its runs open, then «Auditoría» with an action open. */
export async function activityAudit(page: Page, l: (typeof MODELS_TEXT)["es"], where: string) {
  const issues: string[] = [];
  await page.locator(".sidebar").getByRole("button", { name: l.chat }).click();
  await page.locator(".chat-tools").getByRole("button", { name: l.activity }).click();
  await page.locator(".log-list li").first().waitFor();
  issues.push(...(await audit(page, `${where} activity`)));
  await page.locator(".sidebar").getByRole("button", { name: l.chat }).click();
  await page.locator(".chat-tools").getByRole("button", { name: l.openAudit }).click();
  await page.locator(".audit-tr:not(.audit-th)").first().click();
  await page.locator(".audit-panel .audit-seen, .audit-panel .muted").first().waitFor();
  issues.push(...(await audit(page, `${where} audit`)));
  return issues;
}

/**
 * «Mis datos» (a collection of the user's pages and collections, F6b) with the collections' usage below, then a
 * note's history: opened from its collection, opened from «Mis datos».
 */
export async function notesAudit(page: Page, l: { notes: string; history: string }, where: string) {
  const issues: string[] = [];
  await page.locator(".sidebar").getByRole("button", { name: l.notes }).click();
  await page.locator(".my-data .db-table tbody tr").first().waitFor();
  await page.locator(".cols-usage .kpi").first().waitFor();
  issues.push(...(await audit(page, `${where} all pages`)));
  // A note the fake server has as a row (the fixtures' Libros).
  await page
    .locator(".my-data .db-table")
    .getByRole("button", { name: /^(Nombre|Name): Libros$/ })
    .click();
  await page
    .locator(".db-table")
    .getByRole("button", { name: "Título: Rayuela", exact: true })
    .click();
  // Beside its table (task 231), and in full.
  await page.locator(".row-side .doc-blocks").waitFor();
  issues.push(...(await audit(page, `${where} beside`)));
  await inFull(page);
  await page.getByRole("button", { name: l.history }).click();
  await page.locator(".history-panel .history-cols").waitFor();
  issues.push(...(await audit(page, `${where} history`)));
  await page.keyboard.press("Escape");
  return issues;
}
