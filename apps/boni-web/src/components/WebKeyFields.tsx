/**
 * What a key for a web is written with (docs/internet.md IN-30, IN-34): its name, how it is sent and the key, which is
 * never shown again. The same in «Conexión nueva» and in «Claves».
 */
import { AUTHORIZATION, headerFault, keyFault, WEB_KEYS } from "@boni/entities";
import { useState } from "react";
import type { NewKey } from "../core/webKeys.ts";
import { useStore } from "../store.ts";

/** Why it cannot be kept yet, or null. `kept`: one there is, whose key may stay as it was. */
export const keyLacks = (k: NewKey, kept: boolean): string | null => {
  const header = headerFault(k.header.trim());
  if (header) return `connections.keys.header.${header}`;
  if (kept && !k.key) return null;
  const fault = keyFault(k.key.trim());
  return fault && `connections.keys.fault.${fault}`;
};

type How = "bearer" | "plain" | "other";
const howOf = (k: NewKey): How =>
  k.header !== AUTHORIZATION ? "other" : k.bearer ? "bearer" : "plain";

export function WebKeyFields({
  value,
  set,
  site,
  kept = false,
  focus = false,
}: {
  value: NewKey;
  set: (k: NewKey) => void;
  /** Where it goes, once it is known. */
  site: string | null;
  kept?: boolean;
  focus?: boolean;
}) {
  const t = useStore((s) => s.t);
  /** What is wrong is said once he has left it: a key half written is always wrong. */
  const [left, setLeft] = useState({ key: false, header: false });
  const how = howOf(value);
  const header = left.header && value.header ? headerFault(value.header.trim()) : null;
  const key = left.key && value.key ? keyFault(value.key.trim()) : null;
  return (
    <>
      <label>
        <span>{t("connections.keys.key")}</span>
        <input
          className="input"
          aria-label={t("connections.keys.key")}
          type="password"
          // No browser offers to keep it, nor one of his passwords in its place.
          autoComplete="new-password"
          data-1p-ignore
          data-lpignore="true"
          spellCheck={false}
          maxLength={WEB_KEYS.chars}
          value={value.key}
          aria-invalid={!!key || undefined}
          placeholder={kept ? t("connections.keys.keeps") : undefined}
          // biome-ignore lint/a11y/noAutofocus: it takes the place of the button he pressed
          autoFocus={focus}
          onFocus={() => setLeft((x) => ({ ...x, key: false }))}
          onBlur={() => setLeft((x) => ({ ...x, key: true }))}
          onChange={(e) => set({ ...value, key: e.target.value })}
        />
        {key && (
          <span className="form-error" role="status">
            {t(`connections.keys.fault.${key}`)}
          </span>
        )}
      </label>
      <label>
        <span>{t("connections.keys.how")}</span>
        <select
          className="input"
          aria-label={t("connections.keys.how")}
          value={how}
          onChange={(e) => {
            const to = e.target.value as How;
            set({
              ...value,
              header: to === "other" ? "X-API-Key" : AUTHORIZATION,
              bearer: to === "bearer",
            });
          }}
        >
          {(["bearer", "plain", "other"] as const).map((h) => (
            <option key={h} value={h}>
              {t(`connections.keys.how.${h}`)}
            </option>
          ))}
        </select>
      </label>
      {how === "other" && (
        <label>
          <span>{t("connections.keys.header")}</span>
          <input
            className="input"
            aria-label={t("connections.keys.header")}
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            maxLength={WEB_KEYS.header}
            value={value.header}
            aria-invalid={!!header || undefined}
            onFocus={() => setLeft((x) => ({ ...x, header: false }))}
            onBlur={() => setLeft((x) => ({ ...x, header: true }))}
            onChange={(e) => set({ ...value, header: e.target.value })}
          />
          {header && (
            <span className="form-error" role="status">
              {t(`connections.keys.header.${header}`)}
            </span>
          )}
        </label>
      )}
      {site && <p className="muted small">{t("connections.keys.once", { site })}</p>}
    </>
  );
}

/** What the server says of a key it did not keep, in words; null for anything else. */
export const keyRefused = (code: string): string | null =>
  REFUSED.includes(code) ? `connections.keys.error.${code}` : null;
const REFUSED: readonly string[] = [
  "web-key-many",
  "web-key-name",
  "web-key-site",
  "web-key-header",
  "web-key-shape",
  "not-found",
  "no-store",
];
