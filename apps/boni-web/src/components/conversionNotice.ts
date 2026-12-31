/**
 * The app's one notice of the conversion (AU-225), apart from its screens (AutomationConversion.tsx), which come with
 * the editor of automations and not with the app's first load (problem 410: workshop.ts).
 */
import { useEffect } from "react";
import { automationsClient, type ConversionList } from "../automations/client.ts";
import { agentApi, inOwnWindow, showAutomations, toast, useStore } from "../store.ts";

const client = automationsClient(agentApi);

/** Whether the band has something to say: a flow the conversion made an automation, and «Cerrar» not yet given. */
export const bandShows = (list: ConversionList | null) =>
  !!list && list.closed === null && list.items.some((x) => x.state !== "kept");

/** Where the app keeps that its notice was given, on this device: it is given once. */
const NOTICED = "boni.conversion.noticed";
const readNoticed = () => {
  try {
    return localStorage.getItem(NOTICED) !== null;
  } catch {
    return true;
  }
};

/**
 * The app's one notice (AU-225): when the band has something to say and the list is not open, «Convertidas en
 * automatizaciones» with «Ver», which opens it. Once per device; a server before F16 says nothing.
 */
export function useConversionNotice() {
  const t = useStore((s) => s.t);
  useEffect(() => {
    // The main window gives it: one of its own shows only its page (task 170).
    if (inOwnWindow() || readNoticed()) return;
    let gone = false;
    client.conversion().then(
      (l) => {
        if (gone || !bandShows(l)) return;
        try {
          localStorage.setItem(NOTICED, String(Date.now()));
        } catch {
          // Without storage it may be given again: the band is still the server's.
        }
        if (useStore.getState().view.kind === "flows") return;
        // On the phone the list is under «Páginas»; the desktop has no tabs.
        const open = () => {
          useStore.setState({ tab: "pages" });
          showAutomations();
        };
        toast(t("auto.conv.title"), { label: t("auto.conv.open"), run: open });
      },
      () => undefined,
    );
    return () => {
      gone = true;
    };
  }, [t]);
}
