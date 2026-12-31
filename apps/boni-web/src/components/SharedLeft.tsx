/**
 * What was written in a collection someone shared and has nowhere to be saved any more (docs/datos.md §12.3): it is no
 * longer shared, its record went, or this account only sees it now. It stays to be copied until it is thrown away.
 */
import { useId } from "react";
import { localeOf } from "../core/format.ts";
import { type SharedDraft, setSharedDraft } from "../core/shared.ts";
import { useStore } from "../store.ts";
import { saidValue } from "./sharedWords.ts";

export function SharedLeft({ left }: { left: [key: string, draft: SharedDraft][] }) {
  const t = useStore((s) => s.t);
  const locale = localeOf(useStore((s) => s.settings.language));
  const id = useId();
  if (!left.length) return null;
  const words = ({ c, typed, body }: SharedDraft) => {
    const said = c.fields.flatMap((f) => {
      const v = typed[f.id];
      if (v === undefined || typeof v === "boolean") return [];
      const text = typeof v === "string" && f.type !== "select" ? v : saidValue(f, v, locale);
      return text ? `${f.name}: ${text}` : [];
    });
    return [...said, ...(body ? [body] : [])].join("\n");
  };
  return (
    <section className="shared-left" aria-label={t("shared.left")}>
      <p>{t("shared.left")}</p>
      {left.map(([key, d]) => {
        const text = words(d);
        return (
          <div className="field" key={key}>
            <textarea
              id={`${id}-${key}`}
              className="input area"
              readOnly
              rows={Math.min(8, text.split("\n").length)}
              aria-label={t("shared.left")}
              value={text}
            />
            <button type="button" className="btn small" onClick={() => setSharedDraft(key, null)}>
              {t("mobile.discard")}
            </button>
          </div>
        );
      })}
    </section>
  );
}
