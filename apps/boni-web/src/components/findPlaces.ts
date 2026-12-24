/** Boni's own screens, as «Buscar» finds and opens them (task 221, 278), each by the name it has everywhere. */
import {
  CalendarCheck,
  Library,
  ListChecks,
  type LucideIcon,
  MessageSquare,
  Settings,
  ShieldCheck,
  Trash2,
  Workflow,
} from "lucide-react";
import { phoneLayout } from "../host.ts";
import {
  loadTrash,
  openSettings,
  showAllPages,
  showAudit,
  showChat,
  showFlows,
  showLog,
  showTab,
  showToday,
  type Tab,
} from "../store.ts";

/** On the phone a screen is in one of its four places; the place's own screen is that place. */
const on = (tab: Tab, open?: () => void, computer?: () => void) => () => {
  if (!phoneLayout()) return (computer ?? open)?.();
  showTab(tab);
  open?.();
};

export const FIND_PLACES: readonly {
  /** Its name in i18n.ts. */
  name: string;
  /** Another name it is looked for by, said beside it. */
  also?: string;
  icon: LucideIcon;
  run: () => void;
}[] = [
  { name: "home.today", icon: CalendarCheck, run: on("home", undefined, showToday) },
  { name: "nav.chat", icon: MessageSquare, run: on("boni", undefined, showChat) },
  {
    name: "nav.notes",
    also: "find.allPages",
    icon: Library,
    run: on("pages", undefined, showAllPages),
  },
  { name: "nav.flows", icon: Workflow, run: on("pages", () => showFlows()) },
  { name: "settings.title", icon: Settings, run: () => openSettings() },
  { name: "page.trash", icon: Trash2, run: () => void loadTrash() },
  { name: "log.title", icon: ListChecks, run: on("boni", showLog) },
  { name: "audit.title", icon: ShieldCheck, run: on("boni", () => showAudit({})) },
];
