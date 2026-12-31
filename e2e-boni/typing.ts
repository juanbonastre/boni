import { expect, type Page } from "@playwright/test";

/**
 * How long each key takes to be shown, as the owner would feel it: from the key to the frame that shows it, as the
 * browser measures it (Event Timing). `watchKeys` just before the first one, `keysShown` after the last.
 */

/** Two frames and a little more: what was done before has been drawn, and what Event Timing says of it has arrived. */
const drawn = (page: Page) =>
  page.evaluate(
    () =>
      new Promise((r) =>
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 50))),
      ),
  );

/**
 * From here on every key counts, and none before (task 408). The browser hands over a key once its frame is drawn, so
 * the key that only placed the caret, pressed right after the click that scrolled a very long note, came in as one of
 * the letters whenever its frame was late: it waited for all that the click had to draw (up to 256 ms in CI, where a
 * letter took 88), and the first letter waited behind it.
 */
export async function watchKeys(page: Page): Promise<void> {
  await drawn(page);
  await page.evaluate(() => {
    const w = window as unknown as { __keys: number[] };
    const from = performance.now();
    w.__keys = [];
    new PerformanceObserver((list) => {
      for (const e of list.getEntries())
        if (e.name === "keydown" && e.startTime >= from) w.__keys.push(e.duration);
    }).observe({ type: "event", durationThreshold: 16 } as PerformanceObserverInit);
  });
}

export interface KeysShown {
  /** The median, in ms. */
  usual: number;
  worst: number;
  /** Each key's, in the order they were pressed: which one was late says what it waited for. */
  each: number[];
}

/** The keys pressed since `watchKeys`, `typed` in all. Under 16 ms the browser reports none: those count as 16. */
export async function keysShown(page: Page, typed: number): Promise<KeysShown> {
  await drawn(page);
  const each = await page.evaluate(() => (window as unknown as { __keys: number[] }).__keys);
  expect(each.length, "keys timed that were not typed").toBeLessThanOrEqual(typed);
  const all = [...each, ...Array.from({ length: typed - each.length }, () => 16)].sort(
    (a, b) => a - b,
  );
  return { usual: all[Math.floor(all.length / 2)] ?? 0, worst: all.at(-1) ?? 0, each };
}

/**
 * The most elements whose style the browser worked out in one go while `act` ran, as its own trace counts them: how much
 * of the page a change reaches, the same on any machine, where a time is not.
 */
export async function restyled(page: Page, act: () => Promise<void>): Promise<number> {
  const cdp = await page.context().newCDPSession(page);
  let most = 0;
  cdp.on("Tracing.dataCollected", ({ value }) => {
    for (const e of value as { name?: string; args?: { elementCount?: number } }[])
      if (e.name === "UpdateLayoutTree") most = Math.max(most, e.args?.elementCount ?? 0);
  });
  await drawn(page);
  await cdp.send("Tracing.start", {
    transferMode: "ReportEvents",
    traceConfig: { includedCategories: ["devtools.timeline"] },
  });
  await act();
  await drawn(page);
  const ended = new Promise<void>((r) => cdp.once("Tracing.tracingComplete", () => r()));
  await cdp.send("Tracing.end");
  await ended;
  await cdp.detach();
  return most;
}
