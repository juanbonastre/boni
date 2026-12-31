/** What the Android app keeps sealed for the page (`Vault.kt`, D-147), in the specs' stand-ins for `window.boniAndroid`. */
import type { Page } from "@playwright/test";

/** Called after the stand-in is set. It lasts over a reload, in a place of its own, apart from the page's storage. */
export const withPhoneVault = (page: Page) =>
  page.addInitScript(() => {
    const keep = (text: string) => sessionStorage.setItem("phone-vault", text);
    Object.assign((window as unknown as { boniAndroid: object }).boniAndroid, {
      session: () => sessionStorage.getItem("phone-vault"),
      keepSession: keep,
      moveSession(text: string) {
        keep(text);
        return true;
      },
    });
  });
