/**
 * Makes an event at once at the next hour, with its detail open: the phone's «+» and the sidebar's pencil. It is made in
 * the days in sight (task 384), as going to a day view does: today when it is one of them, otherwise the first.
 */
import { timedSpan, toLocal } from "@boni/calendar";
import { nowMs } from "./clock.ts";
import { daysShown, monthDaysShown, useApp, useVisible } from "./store.ts";

export function newEventNow() {
  const s = useApp.getState();
  const tz = s.settings.tz;
  const now = toLocal(nowMs(), tz);
  const { heading } = useVisible.getState();
  const [from, to] = (s.view === "month" ? monthDaysShown : daysShown)(s, heading);
  const day = now.day >= from && now.day <= to ? now.day : from;
  const start = Math.min(23 * 60, Math.ceil(now.minute / 60) * 60);
  const end = Math.min(1440, start + s.settings.defaultDuration);
  const id = s.addEvent({
    when: timedSpan({ day, minute: start }, { day, minute: end }, tz),
  });
  // The phone's drawer, where the pencil is, would stay over it.
  if (s.compact) s.set({ sidebarOpen: false });
  s.showEvent(id, day);
}
