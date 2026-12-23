/** The days of a month as a small grid, one Tab stop walked with the arrows: the sidebar's month and the date picker. */
import {
  addMonths,
  type CivilDay,
  civilFromDays,
  type FirstDay,
  isoWeek,
  type Locale,
  monthNames,
  monthWeeks,
  startOfMonth,
  startOfWeek,
  weekdayNames,
} from "@boni/calendar";
import { ChevronDown, ChevronUp } from "lucide-react";
import {
  type KeyboardEvent,
  type ReactNode,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { dayName } from "../eventName.ts";
import { t } from "../i18n.ts";

interface Props {
  /** The first day of the month shown. */
  shown: CivilDay;
  setShown: (month: CivilDay) => void;
  /** The day Tab stops at while none of the grid has been walked to. */
  stop: CivilDay;
  today: CivilDay;
  firstDay: FirstDay;
  locale: Locale;
  onPick: (day: CivilDay) => void;
  classOf?: (day: CivilDay) => string;
  /** The first day that can be picked. */
  min?: CivilDay;
  /** The day that is picked now, when it is a choice. */
  chosen?: CivilDay;
  weekNumbers?: boolean;
  /** Beside the arrows of the head. */
  actions?: ReactNode;
  autoFocus?: boolean;
}

export function MonthGrid(p: Props) {
  const { shown, firstDay, locale } = p;
  const grid = useRef<HTMLDivElement>(null);
  /** The day the arrows went to. */
  const [walked, setWalked] = useState<CivilDay | null>(null);
  const focusing = useRef(p.autoFocus ?? false);
  const weeks = useMemo(() => monthWeeks(shown, firstDay, true), [shown, firstDay]);
  const first = weeks[0] ?? shown;
  const inGrid = (day: CivilDay | null) => day !== null && day >= first && day < first + 42;
  const { y, m } = civilFromDays(shown);
  const at =
    walked !== null && inGrid(walked) ? walked : inGrid(p.stop) ? p.stop : (p.min ?? shown);

  useLayoutEffect(() => {
    if (!focusing.current) return;
    focusing.current = false;
    grid.current?.querySelector<HTMLElement>(`[data-date="${at}"]`)?.focus({ preventScroll: true });
  });

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const on = Number((e.target as HTMLElement).dataset.date);
    const week = startOfWeek(on, firstDay);
    const to = {
      ArrowLeft: on - 1,
      ArrowRight: on + 1,
      ArrowUp: on - 7,
      ArrowDown: on + 7,
      Home: week,
      End: week + 6,
      PageUp: addMonths(on, -1),
      PageDown: addMonths(on, 1),
    }[e.key];
    if (to === undefined || Number.isNaN(on)) return;
    // Taken: the app's shortcuts leave it alone.
    e.preventDefault();
    const day = Math.max(to, p.min ?? to);
    focusing.current = true;
    setWalked(day);
    if (startOfMonth(day) !== shown) p.setShown(startOfMonth(day));
  };

  const names = weekdayNames(locale, "long");
  return (
    <>
      <div className="mini-head">
        <span className="mini-title" aria-live="polite">
          {monthNames(locale, "long")[m - 1]} {y}
        </span>
        <span className="mini-actions">
          {p.actions}
          <button
            type="button"
            className="icon-btn"
            title={t("nav.prevMonth")}
            onClick={() => p.setShown(addMonths(shown, -1))}
          >
            <ChevronUp size={15} strokeWidth={1.8} />
          </button>
          <button
            type="button"
            className="icon-btn"
            title={t("nav.nextMonth")}
            onClick={() => p.setShown(addMonths(shown, 1))}
          >
            <ChevronDown size={15} strokeWidth={1.8} />
          </button>
        </span>
      </div>
      <div
        ref={grid}
        className={`mini-grid ${p.weekNumbers ? "with-weeks" : ""}`}
        onKeyDown={onKeyDown}
      >
        {p.weekNumbers && <span />}
        {Array.from({ length: 7 }, (_, i) => names[(firstDay + i) % 7] ?? "").map((name) => (
          <span key={name} className="mini-dow">
            {name.slice(0, 2)}
          </span>
        ))}
        {weeks.flatMap((w) => [
          ...(p.weekNumbers
            ? [
                <span key={`w${w}`} className="mini-week">
                  {isoWeek(w + 3)}
                </span>,
              ]
            : []),
          ...Array.from({ length: 7 }, (_, i) => {
            const day = w + i;
            const other = startOfMonth(day) !== shown;
            return (
              <button
                type="button"
                key={day}
                data-date={day}
                tabIndex={day === at ? 0 : -1}
                disabled={p.min !== undefined && day < p.min}
                aria-label={dayName(day, locale)}
                aria-current={day === p.today ? "date" : undefined}
                aria-pressed={p.chosen === undefined ? undefined : day === p.chosen}
                className={`mini-day ${p.classOf?.(day) ?? ""} ${day === p.chosen ? "chosen" : ""} ${other ? "other" : ""} ${day === p.today ? "today" : ""}`}
                onClick={() => p.onPick(day)}
              >
                {civilFromDays(day).d}
              </button>
            );
          }),
        ])}
      </div>
    </>
  );
}
