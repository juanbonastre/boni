/**
 * The properties of an external calendar, as those of one of Boni's (task 380): its name, its address, its colour and its
 * reminders, each saved as it is changed.
 */
import { EXTERNAL_LIMITS } from "@boni/calendar";
import { RefreshCw, Trash2 } from "lucide-react";
import { type CSSProperties, useEffect, useState } from "react";
import { COLORS, colorName } from "../colors.ts";
import { t } from "../i18n.ts";
import { externalsShown, useApp } from "../store.ts";
import { feedAddress, Limited, statusText } from "./ExternalSettings.tsx";
import { DraftInput } from "./fields.tsx";
import { Modal, RemindersSection } from "./Modals.tsx";
import { Setting, SettingInput } from "./Setting.tsx";

export function ExternalProperties({ id }: { id: string }) {
  const cal = useApp((s) => externalsShown(s).find((c) => c.id === id));
  const status = useApp((s) => s.external.status[id]);
  const locale = useApp((s) => s.settings.locale);
  const tz = useApp((s) => s.settings.tz);
  const app = useApp.getState();
  const close = () => app.set({ schemaCalendarId: null });
  // Taken away here or from another device.
  const gone = !cal;
  useEffect(() => {
    if (gone) useApp.getState().set({ schemaCalendarId: null });
  }, [gone]);
  if (!cal) return null;
  return (
    <Modal title={t("schema.title", { name: cal.name })} onClose={close}>
      <Setting label={t("schema.calendarName")}>
        <DraftInput
          maxLength={EXTERNAL_LIMITS.name}
          value={cal.name}
          label={t("schema.calendarName")}
          onCommit={(v) => v.trim() && app.updateExternal(id, { name: v.trim() })}
        />
      </Setting>
      <Setting label={t("external.url")} hint={t("external.urlHint")}>
        <Address value={cal.url} onSave={(url) => app.updateExternal(id, { url })} />
      </Setting>
      <Setting label={t("schema.color")}>
        <div className="swatches">
          {COLORS.map((c) => (
            <button
              type="button"
              key={c}
              aria-label={colorName(c)}
              aria-pressed={c === cal.color}
              className={`swatch pick ${c === cal.color ? "on" : ""}`}
              style={{ "--c": c } as CSSProperties}
              onClick={() => app.updateExternal(id, { color: c })}
            />
          ))}
        </div>
      </Setting>
      <Setting label={t("external.copy")} hint={statusText(status, locale, tz)}>
        <button
          type="button"
          className="icon-btn"
          title={t("external.refresh")}
          onClick={() => void app.loadExternal(id)}
        >
          <RefreshCw size={14} />
        </button>
      </Setting>
      <RemindersSection id={id} name={cal.name} />
      <div className="schema-remove">
        <button type="button" className="btn danger" onClick={() => app.removeExternal(id)}>
          <Trash2 size={14} /> {t("schema.removeCalendar")}
        </button>
      </div>
    </Modal>
  );
}

/** Its address, saved as the field is left. One that is none stays typed, with what is wrong under it. */
function Address({ value, onSave }: { value: string; onSave: (url: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [wrong, setWrong] = useState(false);
  const typed = draft ?? value;
  const long = typed.trim().length > EXTERNAL_LIMITS.url;
  const leave = () => {
    if (draft === null || long) return;
    const url = feedAddress(draft);
    setWrong(!url);
    if (!url) return;
    setDraft(null);
    if (url !== value) onSave(url);
  };
  return (
    <Limited over={long} max={EXTERNAL_LIMITS.url} missing={wrong && t("external.needUrl")}>
      <SettingInput
        className="field-input"
        value={typed}
        aria-invalid={long || wrong || undefined}
        spellCheck={false}
        autoComplete="off"
        onChange={(e) => {
          setDraft(e.target.value);
          setWrong(false);
        }}
        onBlur={leave}
        onKeyDown={(e) => {
          if (e.key === "Enter") leave();
        }}
      />
    </Limited>
  );
}
