/**
 * A part of an app that fails as it is drawn says so in its place and the rest goes on (I-50), so a test that looks
 * elsewhere would pass over it. Every Playwright configuration loads this file: whatever a test opens, in Chrome or in a
 * desktop app, is listened to, and a fault that it did not say it expected fails it.
 */
import "./realModels.ts";
import { _electron, type BrowserContext, chromium, expect, type Page } from "@playwright/test";

/** What both apps start it with (`tellFault`, components/Part.tsx). */
const FAULT = "Fault while drawing:";
const expected = new WeakSet<BrowserContext>();

function watch(context: BrowserContext) {
  context.on("weberror", (e) => {
    const said = String(e.error()?.message ?? e.error());
    if (said.includes(FAULT) && !expected.has(context))
      expect.soft(said, "no part of the app fails as it is drawn").toBe("");
  });
  return context;
}

const launch = chromium.launch.bind(chromium);
chromium.launch = async (options) => {
  const browser = await launch(options);
  const make = browser.newContext.bind(browser);
  browser.newContext = async (o) => watch(await make(o));
  return browser;
};
const start = _electron.launch.bind(_electron);
_electron.launch = async (options) => {
  const app = await start(options);
  watch(app.context());
  return app;
};

/** This test puts the faults itself. */
export const expectFaults = (page: Page) => expected.add(page.context());

/**
 * From now on whatever is drawn with all of these classes fails, as a fault in the code that draws it would: React sets
 * a new element's class as it draws it, and a changed one as it updates it. `null`: the cause is gone.
 */
export const breakDrawing = (page: Page, classes: string | null) =>
  page.evaluate((classes) => {
    const w = window as unknown as { __broken?: string[] | null };
    const first = w.__broken === undefined;
    w.__broken = classes?.split(" ") ?? null;
    if (!first) return;
    const set = Element.prototype.setAttribute;
    Element.prototype.setAttribute = function (name, value) {
      if (name === "class" && w.__broken?.every((c) => String(value).split(" ").includes(c)))
        throw new Error("put by the test");
      set.call(this, name, value);
    };
  }, classes);
