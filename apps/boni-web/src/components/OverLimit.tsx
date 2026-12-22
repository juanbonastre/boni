/** A message longer than Boni takes (task 217): how long it is and how long it may be, while it is over. It is not cut
 * nor sent until it fits, so nothing of a pasted text is lost without being seen. */
import { useStore } from "../store.ts";

/** The longest message to Boni, in characters (the server's, `agent.ts`). */
export const MAX_MESSAGE = 8000;

/** Whether what is written is over the limit, as it is sent (trimmed). */
export const overMessage = (text: string) => text.trim().length > MAX_MESSAGE;

export function OverLimit({ text }: { text: string }) {
  const t = useStore((s) => s.t);
  const locale = useStore((s) => (s.settings.language === "en" ? "en-GB" : "es-ES"));
  if (!overMessage(text)) return null;
  return (
    <span className="over-limit-count" role="status">
      {t("limit.message", {
        n: text.trim().length.toLocaleString(locale),
        max: MAX_MESSAGE.toLocaleString(locale),
      })}
    </span>
  );
}
