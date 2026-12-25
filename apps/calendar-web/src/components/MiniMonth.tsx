/** The sidebar's small month: the visible days highlighted, a click goes to a day. */
import { startOfMonth, weekday } from "@boni/calendar";
import { CalendarCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { useToday } from "../hooks.ts";
import { t } from "../i18n.ts";
import { monthDaysShown, useApp, useVisible, visibleDays } from "../store.ts";
import { MonthGrid } from "./MonthGrid.tsx";

export function MiniMonth() {
  const settings = useApp((s) => s.settings);
  const view = useApp((s) => s.view);
  const start = useVisible((s) => s.start);
  const goTo = useApp((s) => s.goTo);
  const today = useToday();
  const n = useApp(visibleDays);

  const focus = view === "month" ? start : start + Math.floor((n - 1) / 2);
  const [shown, setShown] = useState(() => startOfMonth(focus));
  useEffect(() => setShown(startOfMonth(focus)), [focus]);

  const monthRows = useApp((s) => s.monthRows);
  const [from, to] =
    view === "month"
      ? monthDaysShown({ ...useApp.getState(), monthRows }, start)
      : [start, start + n - 1];
  const first = settings.firstDay;
  const classOf = (day: number) => {
    if (day < from || day > to) return "";
    const col = (weekday(day) - first + 7) % 7;
    return `in ${col === 0 || day === from ? "in-start" : ""} ${col === 6 || day === to ? "in-end" : ""}`;
  };

  return (
    <div className="mini">
      <MonthGrid
        shown={shown}
        setShown={setShown}
        stop={today >= from && today <= to ? today : from}
        today={today}
        firstDay={first}
        locale={settings.locale}
        onPick={goTo}
        classOf={classOf}
        weekNumbers={settings.weekNumbers}
        actions={
          <button
            type="button"
            className="icon-btn"
            title={t("nav.backToToday")}
            onClick={() => goTo(today)}
          >
            <CalendarCheck size={15} strokeWidth={1.8} />
          </button>
        }
      />
    </div>
  );
}
