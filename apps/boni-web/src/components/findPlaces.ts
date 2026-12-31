/** Boni's own screens, as «Buscar» finds and opens them (task 221, 278), each by the name it has everywhere. */
import {
  CalendarCheck,
  Library,
  ListChecks,
  type LucideIcon,
  MessageSquare,
  Settings,
  Shapes,
  ShieldCheck,
  Trash2,
  Workflow,
} from "lucide-react";
import { type ClientSettings, host, phoneLayout } from "../host.ts";
import {
  askYourViews,
  loadTrash,
  openSettings,
  showAllPages,
  showAudit,
  showAutomations,
  showChat,
  showLog,
  showTab,
  showToday,
  type Tab,
} from "../store.ts";
import { type Section, settingsSections } from "./settingsSections.ts";

/** On the phone a screen is in one of its four places; the place's own screen is that place. */
const on = (tab: Tab, open?: () => void, computer?: () => void) => () => {
  if (!phoneLayout()) return (computer ?? open)?.();
  showTab(tab);
  open?.();
};

export interface FindPlace {
  /** Its name in i18n.ts. */
  name: string;
  /** The place it is inside, said beside it. */
  inside?: string;
  /** Another name it is looked for by, said beside it. */
  also?: string;
  icon: LucideIcon;
  run: () => void;
}

export const FIND_PLACES: readonly FindPlace[] = [
  { name: "home.today", icon: CalendarCheck, run: on("home", undefined, showToday) },
  { name: "nav.chat", icon: MessageSquare, run: on("boni", undefined, showChat) },
  {
    name: "nav.notes",
    also: "find.allPages",
    icon: Library,
    run: on("pages", undefined, showAllPages),
  },
  { name: "nav.flows", icon: Workflow, run: on("pages", () => showAutomations()) },
  { name: "settings.title", icon: Settings, run: () => openSettings() },
  { name: "views.yours", icon: Shapes, run: () => askYourViews("") },
  { name: "page.trash", icon: Trash2, run: () => void loadTrash() },
  { name: "log.title", icon: ListChecks, run: on("boni", showLog) },
  { name: "audit.title", icon: ShieldCheck, run: on("boni", () => showAudit({})) },
];

/** What a section of «Ajustes» holds that is looked for by its own name. */
const HOLDS: Partial<Record<Section, () => string | undefined>> = {
  data: () => (host.saveExport ? "export.label" : undefined),
};

/** The sections of «Ajustes», each a place (task 384); the mail's is an action of the list, «Ajustes del correo». */
export const settingsPlaces = (settings: ClientSettings, knows?: readonly string[]): FindPlace[] =>
  settingsSections(settings, knows)
    .filter((s) => s !== "mail")
    .map((s) => ({
      name: `settings.section.${s}`,
      inside: "settings.title",
      also: HOLDS[s]?.(),
      icon: Settings,
      run: () => openSettings(true, s),
    }));
