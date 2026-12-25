/** Which weeks the month shows where its six do not fit (a phone on its side, task 291). */
import { civilFromDays, daysFromCivil, type FirstDay } from "@boni/calendar";
import { expect, it } from "vitest";
import {
  alignForView,
  daysShown,
  MONTH_ROWS,
  monthDaysShown,
  monthMiddle,
  monthRowsIn,
  useApp,
  useVisible,
} from "./store.ts";

const month = (day: number) => {
  const { y, m } = civilFromDays(day);
  return y * 12 + m;
};

it("shows six weeks while each has two lines for its events, and never under three", () => {
  expect([844, 532, 414, 413, 352, 351, 274, 60].map(monthRowsIn)).toEqual([
    6, 6, 6, 4, 4, 3, 3, 3,
  ]);
});

it("going to a day shows it, in a month still named by that day, whatever the weeks that fit", () => {
  const from = daysFromCivil(2024, 1, 1);
  for (const firstDay of [0, 1, 6] as FirstDay[])
    for (const monthRows of [3, 4, MONTH_ROWS])
      for (let day = from; day < from + 1500; day++) {
        const s = useApp.getState();
        const shown = {
          ...s,
          view: "month" as const,
          monthRows,
          settings: { ...s.settings, firstDay },
        };
        const middle = monthMiddle(alignForView(day, shown), monthRows);
        const [first, last] = daysShown(shown, middle);
        expect(day >= first && day <= last && month(middle) === month(day), `${day}`).toBe(true);
      }
});

it("leaving a month that does not fit goes to a day that was on screen", () => {
  const today = useApp.getState().today();
  const { y, m } = civilFromDays(today);
  // A month far from today, seen by its end: «Día» lands on the first of its days in sight, not on the 1st.
  const end = daysFromCivil(y + 1, m, 28);
  const app = () => useApp.getState();
  useApp.setState({ monthRows: 3 });
  app().setView("month");
  app().goTo(end, false);
  const [from, to] = monthDaysShown(app(), useVisible.getState().heading);
  expect(from).toBeGreaterThan(daysFromCivil(y + 1, m, 1));
  app().setView("day");
  expect(app().nav.day).toBe(from);
  expect(to).toBeGreaterThanOrEqual(end);
  useApp.setState({ monthRows: MONTH_ROWS });
});
