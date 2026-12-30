/** Makes an event at once, today at the next hour, with its detail open: the phone's «+» and the sidebar's pencil. */
import { timedSpan, toLocal } from "@boni/calendar";
import { nowMs } from "./clock.ts";
import { useApp } from "./store.ts";

export function newEventNow() {
  const s = useApp.getState();
  const tz = s.settings.tz;
  const now = toLocal(nowMs(), tz);
  const start = Math.min(23 * 60, Math.ceil(now.minute / 60) * 60);
  const end = Math.min(1440, start + s.settings.defaultDuration);
  const id = s.addEvent({
    when: timedSpan({ day: now.day, minute: start }, { day: now.day, minute: end }, tz),
  });
  // The phone's drawer, where the pencil is, would stay over it.
  if (s.compact) s.set({ sidebarOpen: false });
  s.showEvent(id, now.day);
}
