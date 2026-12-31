/** The calendar's sidebar: search, new event, the small month and the list of calendars. */
import { PanelLeft, Search, Settings, SquarePen } from "lucide-react";
import { t } from "../i18n.ts";
import { newEventNow } from "../newEvent.ts";
import { useApp } from "../store.ts";
import { CalendarList } from "./CalendarList.tsx";
import { MiniMonth } from "./MiniMonth.tsx";

export function Sidebar() {
  const toggle = useApp((s) => s.toggleSidebar);
  const user = useApp((s) => s.settings.server?.user);
  const compact = useApp((s) => s.compact);
  return (
    <aside className="sidebar">
      <div className="sidebar-top">
        <button type="button" className="icon-btn" title={t("sidebar.toggle")} onClick={toggle}>
          <PanelLeft size={16} strokeWidth={1.8} />
        </button>
        <span className="spacer" />
        <button
          type="button"
          className="icon-btn"
          title={t("sidebar.search")}
          onClick={() => useApp.getState().set({ paletteOpen: true, paletteNew: false })}
        >
          <Search size={16} strokeWidth={1.8} />
        </button>
        <button
          type="button"
          className="icon-btn"
          title={t("sidebar.newEvent")}
          onClick={newEventNow}
        >
          <SquarePen size={16} strokeWidth={1.8} />
        </button>
      </div>
      <MiniMonth />
      <div className="sidebar-scroll">
        <CalendarList />
      </div>
      <div className="sidebar-foot">
        <button
          type="button"
          className="foot-btn"
          onClick={() => useApp.getState().set({ settingsOpen: true })}
        >
          <Settings size={15} strokeWidth={1.8} />
          {t("settings.title")}
          {user && <span className="foot-user">{user}</span>}
        </button>
        <button
          type="button"
          className="foot-btn help"
          title={t(compact ? "shortcuts.gestures" : "shortcuts.title")}
          onClick={() => useApp.getState().set({ helpOpen: true })}
        >
          ?
        </button>
      </div>
    </aside>
  );
}
