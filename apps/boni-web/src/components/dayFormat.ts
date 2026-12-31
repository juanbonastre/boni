/** A day in the words the cards say it with. */
import { useStore } from "../store.ts";

export function useDayFormat() {
  const lang = useStore((s) => s.settings.language);
  return {
    /** With its year: a value he says yes to, whichever year it is. */
    full: (day: string) =>
      new Intl.DateTimeFormat(lang === "en" ? "en-GB" : "es-ES", {
        weekday: "short",
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      }).format(new Date(`${day}T12:00:00Z`)),
    long: (day: string) =>
      new Intl.DateTimeFormat(lang === "en" ? "en-GB" : "es-ES", {
        weekday: "short",
        day: "numeric",
        month: "short",
        timeZone: "UTC",
      }).format(new Date(`${day}T12:00:00Z`)),
    short: (day: string) =>
      new Intl.DateTimeFormat(lang === "en" ? "en-GB" : "es-ES", {
        weekday: "short",
        day: "numeric",
        timeZone: "UTC",
      }).format(new Date(`${day}T12:00:00Z`)),
  };
}
