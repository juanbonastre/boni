import { expect, test } from "@playwright/test";
import { withPhoneVault } from "./phone-vault.ts";

/**
 * The page inside the Android app (a stand-in for `window.boniAndroid`, apps/calendar-android/AndroidBridge.kt):
 * without GrapheneOS's "Network" permission, Settings says so and opens the app's permissions.
 */
test("without network permission, the way in says so and opens the app's permissions", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const answers: Record<string, unknown> = { getRoot: null, networkAllowed: false };
    const box = new Map<string, string>();
    const asked: string[] = [];
    // biome-ignore lint/suspicious/noExplicitAny: test hooks
    (window as any).__asked = asked;
    // biome-ignore lint/suspicious/noExplicitAny: stand-in for the Android app's bridge
    (window as any).boniAndroid = {
      call(id: string, method: string) {
        asked.push(method);
        box.set(id, JSON.stringify({ ok: true, value: answers[method] ?? null }));
        // biome-ignore lint/suspicious/noExplicitAny: test hooks
        setTimeout(() => (window as any).__boniReply(id));
      },
      take(id: string) {
        return box.get(id) ?? "";
      },
    };
  });
  await withPhoneVault(page);
  await page.goto("/?now=2025-09-17T14:29&tz=Europe/Madrid");
  // On the way in: without the network nobody could sign in.
  const hint = page.locator(".sign-in .network-hint");
  await expect(hint).toContainText("no tiene permiso de red");
  await hint.getByRole("button", { name: "Abrir permisos" }).click();
  await expect
    // biome-ignore lint/suspicious/noExplicitAny: test hooks
    .poll(() => page.evaluate(() => (window as any).__asked as string[]))
    .toContain("openAppSettings");
  await page.screenshot({ path: "e2e/screenshots/android-network.png" });
});

/** The Android app's stand-in, recording every call and its arguments. */
async function fakeAndroid(
  page: import("@playwright/test").Page,
  answers: Record<string, unknown>,
) {
  await page.addInitScript((answers) => {
    const box = new Map<string, string>();
    const calls: [string, unknown[]][] = [];
    // biome-ignore lint/suspicious/noExplicitAny: test hooks
    (window as any).__calls = calls;
    // biome-ignore lint/suspicious/noExplicitAny: stand-in for the Android app's bridge
    (window as any).boniAndroid = {
      call(id: string, method: string, args: string) {
        calls.push([method, JSON.parse(args)]);
        box.set(id, JSON.stringify({ ok: true, value: answers[method] ?? null }));
        // biome-ignore lint/suspicious/noExplicitAny: test hooks
        setTimeout(() => (window as any).__boniReply(id));
      },
      take: (id: string) => box.get(id) ?? "",
    };
  }, answers);
  await withPhoneVault(page);
}
const calls = (page: import("@playwright/test").Page) =>
  // biome-ignore lint/suspicious/noExplicitAny: test hooks
  page.evaluate(() => (window as any).__calls as [string, unknown[]][]);

test("on Android the page hands its reminders to the app, and asks which notification opened it", async ({
  page,
}) => {
  await fakeAndroid(page, { getRoot: null, networkAllowed: true });
  await page.goto("/?now=2025-09-17T14:29&tz=Europe/Madrid");
  await expect
    .poll(async () => (await calls(page)).find(([m]) => m === "scheduleNotices")?.[1])
    .toEqual(["[]"]);
  expect((await calls(page)).map(([m]) => m)).toContain("takeOpenEvent");
});

test("on Android with a server, the app is told how to fetch its reminders itself", async ({
  page,
}) => {
  await fakeAndroid(page, { getRoot: null, networkAllowed: true });
  await page.addInitScript(() => {
    localStorage.setItem(
      "boni-calendar:settings",
      JSON.stringify({ server: { url: "http://127.0.0.1:9", user: "elena" }, h24: true }),
    );
    localStorage.setItem("boni-calendar:server-token", "token-inventado");
  });
  await page.goto("/?now=2025-09-17T14:29&tz=Europe/Madrid");
  await expect
    .poll(async () => (await calls(page)).find(([m]) => m === "serverSync")?.[1]?.[0])
    .toBe(
      JSON.stringify({
        url: "http://127.0.0.1:9",
        token: "token-inventado",
        tz: "Europe/Madrid",
        locale: "es",
        h24: true,
      }),
    );
  expect((await calls(page)).map(([m]) => m)).not.toContain("scheduleNotices");
});

test("D-147 · on Android an update keeps the session, which leaves the page's storage for the phone's sealed one", async ({
  page,
}) => {
  await fakeAndroid(page, { getRoot: null, networkAllowed: true });
  await page.route("http://127.0.0.1:9/**", (r) => r.abort());
  await page.goto("/?now=2025-09-17T14:29&tz=Europe/Madrid");
  await expect(page.locator(".sign-in")).toBeVisible();
  // What the version from before left on the phone.
  await page.evaluate(() => {
    localStorage.setItem(
      "boni-calendar:settings",
      JSON.stringify({ server: { url: "http://127.0.0.1:9", user: "elena" }, h24: true }),
    );
    localStorage.setItem("boni-calendar:server-token", "token-inventado");
  });
  const session = async () => {
    await expect
      .poll(async () => (await calls(page)).find(([m]) => m === "serverSync")?.[1]?.[0])
      .toContain("token-inventado");
    await expect(page.locator(".sign-in")).toHaveCount(0);
    return page.evaluate(() => ({
      page: JSON.stringify({ ...localStorage }).includes("token-inventado"),
      phone: (sessionStorage.getItem("phone-vault") ?? "").includes("token-inventado"),
    }));
  };
  // The first time the new one opens, and the next.
  for (let i = 0; i < 2; i++) {
    await page.reload();
    expect(await session()).toEqual({ page: false, phone: true });
  }
  // The phone's key is gone, and with it what it sealed: the app opens and asks to sign in again.
  await page.evaluate(() => sessionStorage.removeItem("phone-vault"));
  await page.reload();
  const notice = page.locator(".vault-notice");
  await expect(notice).toContainText("La sesión ha terminado");
  await notice.getByRole("button").click();
  await expect(page.locator(".modal .server-form")).toBeVisible();
});

test("A-61 · on Android, a session closed from elsewhere takes its reminders off the phone (task 319)", async ({
  page,
}) => {
  await fakeAndroid(page, { getRoot: null, networkAllowed: true });
  // The server no longer takes the session.
  let over = false;
  await page.route("http://127.0.0.1:9/**", (r) =>
    over
      ? r.fulfill({
          status: 401,
          headers: { "access-control-allow-origin": "*" },
          json: { error: "unauthorized" },
        })
      : r.abort(),
  );
  await page.addInitScript(() => {
    localStorage.setItem(
      "boni-calendar:settings",
      JSON.stringify({ server: { url: "http://127.0.0.1:9", user: "elena" }, h24: true }),
    );
    localStorage.setItem("boni-calendar:server-token", "token-inventado");
  });
  await page.goto("/?now=2025-09-17T14:29&tz=Europe/Madrid");
  const syncs = async () =>
    (await calls(page)).filter(([m]) => m === "serverSync").map(([, a]) => a[0] === null);
  // Without a connection they stay: the phone goes on asking.
  await expect.poll(syncs).toEqual([false]);
  over = true;
  await expect.poll(async () => (await syncs()).at(-1), { timeout: 40_000 }).toBe(true);
  await expect
    .poll(async () => (await calls(page)).findLast(([m]) => m === "scheduleNotices")?.[1])
    .toEqual(["[]"]);
});
