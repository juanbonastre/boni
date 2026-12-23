/** What the rest of the app says of a flow without its editor (problem 410: components/workshop.ts). */
import type { T } from "../i18n.ts";

/**
 * What starts a flow, in a few words: «Llega a Correo», a schedule, «A mano» (as «Flujos»' «Disparador» says it).
 * `nameOf`: a collection's name by its key, where it is known.
 */
export function triggerText(
  t: T,
  on: Record<string, unknown>,
  nameOf?: (key: string) => string | null | undefined,
): string {
  if (typeof on.created === "string")
    return t("flows.on.created", { what: nameOf?.(on.created) ?? on.created });
  // Boni's «Traer correo» (docs/sistema.md §4.2): the mail connector found new mail.
  if (on.connector === "mail") return t("flows.on.connector.mail");
  // Boni's «Revisar la guía»: the owner's decisions ask for a review.
  if (on.learning === "mail") return t("flows.on.learning.mail");
  // Boni's «Aviso del presupuesto» (D-53): the month's spending on models passes the budget's warning.
  if (on.spending === "warn") return t("flows.on.spending.warn");
  // A page's chat (D-61): what the owner writes in it starts each of its turns.
  if (on.chat && typeof on.chat === "object") return t("flows.on.chat");
  if (on.schedule && typeof on.schedule === "object") {
    const s = on.schedule as { every?: unknown; at?: unknown; day?: unknown };
    const at = typeof s.at === "string" ? s.at : "08:00";
    if (s.every === "hour")
      return at.slice(3) === "00" ? t("flows.on.hour") : t("flows.on.hourAt", { m: at.slice(3) });
    if (s.every === "week")
      return t("flows.on.week", { day: t(`flows.day.${Number(s.day ?? 1)}`), at });
    return t("flows.on.day", { at });
  }
  if (on.manual) return t("flows.on.manual");
  return t("flows.on.other");
}
