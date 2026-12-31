/** The name of the screen in the browser's tab, its history and the desktop window (task 225, problem 376). */
import { automationRowTarget, SYS } from "@boni/views";
import { useEffect } from "react";
import { titleShown } from "../core/fileName.ts";
import { placeIn } from "../core/otherLayout.ts";
import { type State, useStore } from "../store.ts";

/** What the open screen is called; "" on the phone's Inicio and before anything is open. */
export function screenName(s: State, phone: boolean): string {
  const { t } = s;
  if (phone && s.tab === "home" && s.view.kind !== "chart") return "";
  const { view } = phone ? placeIn(false, s) : s;
  switch (view.kind) {
    case "home":
      return "";
    case "chat":
      return t("nav.chat");
    case "inbox":
    case "proposal":
      return t("inbox.title");
    case "log":
      return t("activity.title");
    case "audit":
      return t("audit.title");
    case "memory":
      return t("memory.title");
    case "shared":
      return (
        s.shared?.list.find((c) => c.owner.id === view.owner && c.id === view.type)?.name ?? ""
      );
    case "allPages":
      return t("nav.notes");
    case "today":
      return t("home.today");
    case "chart":
      return s.chartSpecs.find((c) => c.id === view.id)?.title ?? "";
    case "collection":
      return s.dataTypes?.find((x) => x.id === view.type)?.name ?? "";
    case "page": {
      const page = s.page?.id === view.id ? s.page : s.pages?.find((p) => p.id === view.id);
      return page ? page.title || t("page.untitled") : "";
    }
    case "row": {
      const type = s.dataTypes?.find((x) => x.id === view.type);
      const title = s.row?.id === view.id && type ? s.row.values[type.titleField] : undefined;
      return typeof title === "string" ? titleShown(type, title) || t("page.untitled") : "";
    }
    case "flows": {
      const { automation } = view;
      const row =
        automation &&
        s.rows[SYS.automations.id]?.rows.find((r) => automationRowTarget(r.id) === automation);
      const name = row && row.values[SYS.automations.title];
      return typeof name === "string" && name ? name : t("nav.flows");
    }
  }
}

export function useWindowTitle(phone: boolean) {
  const name = useStore((s) => screenName(s, phone));
  useEffect(() => {
    document.title = name ? `${name} · Boni` : "Boni";
  }, [name]);
}
