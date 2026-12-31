/** Temporary: how long each letter of the long note takes in CI, with its trace (task 408). */
import { writeFileSync } from "node:fs";
import { clock, under } from "@boni/pace";
import { expect, type Page, test } from "@playwright/test";
import { elsewhere, inFull, openApp } from "./fixtures.ts";

async function openRayuela(
  page: Page,
  body?: string,
  more: Parameters<typeof openApp>[2] = {},
): Promise<number> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", body === undefined ? more : { ...more, rayuelaBody: body });
  await page
    .locator(".sidebar")
    .getByRole("list", { name: "Páginas" })
    .getByRole("button", { name: "Libros", exact: true })
    .click();
  const row = page
    .locator(".db-table")
    .getByRole("button", { name: "Título: Rayuela", exact: true });
  await expect(row).toBeVisible();
  const clicked = clock();
  await row.click();
  return clicked;
}
/**
 * Twenty letters typed at the end of this line, each shown before the next one is pressed. What is timed is what the owner
 * would feel: from each key to the frame that shows it, as the browser measures it (Event Timing): the usual one (the
 * median) and the worst. Under 16 ms the browser does not report it: those count as 16.
 */
let cdp: any;
const ev: any[] = [];
async function traceOn(page: Page) {
  cdp = await page.context().browser()!.newBrowserCDPSession();
  ev.length = 0;
  cdp.on("Tracing.dataCollected", (d: any) => {
    for (const x of d.value) ev.push(x);
  });
  await cdp.send("Tracing.start", {
    transferMode: "ReportEvents",
    traceConfig: {
      includedCategories: [
        "devtools.timeline",
        "disabled-by-default-devtools.timeline",
        "v8",
        "disabled-by-default-v8.gc",
        "blink.user_timing",
        "latencyInfo",
        "benchmark",
        "input",
        "toplevel",
        "cppgc",
        "disabled-by-default-cppgc",
        "cc",
        "viz",
        "blink",
        "loading",
      ],
    },
  } as any);
}
async function typeTimed(page: Page, at: ReturnType<Page["locator"]>) {
  await at.scrollIntoViewIfNeeded();
  await traceOn(page);
  await at.click();
  await page.keyboard.press("End");
  await page.evaluate(() => {
    const w = window as unknown as { __keys: number[] };
    w.__keys = [];
    (w as any).__det = [];
    new PerformanceObserver((list) => {
      for (const e of list.getEntries())
        if (e.name === "keydown") {
          w.__keys.push(e.duration);
          (w as any).__det.push([
            e.startTime,
            e.duration,
            (e as any).processingStart,
            (e as any).processingEnd,
          ]);
        }
    }).observe({ type: "event", durationThreshold: 16 } as PerformanceObserverInit);
  });
  await page.evaluate(() => performance.mark("sync"));
  const word = "ahora escribo aquí x";
  let shown = "";
  for (const ch of word) {
    shown += ch;
    await page.keyboard.type(ch);
    await expect(at).toHaveText(new RegExp(`${shown}$`));
  }
  // The last entries arrive with the frame after them.
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 50))));
  const keys = await page.evaluate(() => (window as unknown as { __keys: number[] }).__keys);
  const done = new Promise((r) => cdp.once("Tracing.tracingComplete", r));
  await cdp.send("Tracing.end");
  await done;
  const det = await page.evaluate(() => (window as any).__det);
  const sync = await page.evaluate(() => performance.getEntriesByName("sync")[0]!.startTime);
  const id = test.info().outputPath("typing-trace");
  console.info(
    `DET ${id} ${det.map((d: number[]) => `${d[1]}(${(d[2]! - d[0]!).toFixed(0)}+${(d[3]! - d[2]!).toFixed(0)})`).join(" ")}`,
  );
  writeFileSync(`${id}.json`, JSON.stringify({ det, sync, traceEvents: ev }));
  const all = [
    ...keys,
    ...Array.from({ length: Math.max(0, word.length - keys.length) }, () => 16),
  ].sort((a, b) => a - b);
  return { usual: all[Math.floor(all.length / 2)] ?? 0, worst: all[all.length - 1] ?? 0 };
}

export function repeated(times: number) {
  for (let r = 0; r < times; r++)
    test(`${r} a note of three thousand paragraphs opens and is typed in without lag (A-15)`, async ({
      page,
    }) => {
      const paragraphs = Array.from({ length: 3000 }, (_, i) =>
        i % 50 === 0
          ? `## Día ${i / 50 + 1}`
          : i % 7 === 0
            ? `- Una cosa que pasó, la número ${i}`
            : `Párrafo ${i}: lo que se **escribió** de [[Ficciones]], con [sus](https://example.com) *detalles*.`,
      );
      const started = await openRayuela(page, `${paragraphs.join("\n\n")}\n`, { changes: true });
      const text = page.locator(".row-doc .blk-input");
      await expect(text).toHaveCount(3000, { timeout: 15000 });
      const opened = clock() - started;
      await inFull(page);
      // What thousands of mentions name is renamed: they show its name of now (task 341).
      await elsewhere(page, "PUT", "api/data/rows/r2", { values: { f_titulo: "Cuentos" } });
      await expect(text.nth(2999).locator(".md-mention")).toHaveText("Cuentos", { timeout: 15000 });
      const { usual, worst } = await typeTimed(page, text.nth(1501));
      console.info(
        `3000 paragraphs: opened in ${opened} ms; a letter shown ${usual} ms after its key (at worst ${worst})`,
      );
      under(opened, 6000, "clock", "opening 3000 paragraphs");
      under(usual, 100, "clock", "the usual letter");
      if (worst > 140) throw new Error(`worst ${worst}`);
    });
}
