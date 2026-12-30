/** Settings → External calendars: subscriptions by iCal address, read-only, added, edited and removed. */
import { EXTERNAL_LIMITS } from "@boni/calendar";
import { Pencil, RefreshCw, Trash2 } from "lucide-react";
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import { COLORS, colorName } from "../colors.ts";
import type { ExternalCal, ExternalStatus } from "../external.ts";
import { formatNumber, t } from "../i18n.ts";
import { feedProblem } from "../problems.ts";
import { externalsAway, externalsShown, useApp } from "../store.ts";
import { NetworkHint } from "./NetworkHint.tsx";
import { Setting, SettingInput } from "./Setting.tsx";

/** A field that says under it what is wrong: its limit, once what is typed passes it, or that it is `missing`. */
function Limited(p: { over: boolean; max: number; missing: string | false; children: ReactNode }) {
  const wrong = p.over ? t("field.maxLength", { n: formatNumber(p.max) }) : p.missing;
  return (
    <span className="field-limited">
      {p.children}
      {wrong && (
        <span className="field-limit" role="alert">
          {wrong}
        </span>
      )}
    </span>
  );
}

/** An external calendar's state in words: events and when its copy was downloaded, downloading, or the error. */
export function statusText(st: ExternalStatus | undefined, locale: string, tz: string): string {
  if (!st) return t("external.never");
  if (st.state === "loading" && st.at === undefined) return t("external.loading");
  const parts: string[] = [];
  if (st.at !== undefined) {
    const when = new Intl.DateTimeFormat(locale, {
      dateStyle: "short",
      timeStyle: "short",
      timeZone: tz,
    }).format(st.at);
    parts.push(t("external.ok", { n: st.events ?? 0, when }));
  }
  if (st.state === "loading") parts.push(t("external.loading"));
  if (st.state === "error")
    parts.push(
      t("external.error", {
        message: feedProblem(st.message),
      }),
    );
  if (st.unsupported) parts.push(t("external.unsupported", { n: st.unsupported }));
  return parts.join(" · ");
}

/** Adding or editing one external calendar: name, iCal address, colour. */
function ExternalForm({ initial, onDone }: { initial?: ExternalCal; onDone: () => void }) {
  const externals = useApp((s) => s.settings.externals);
  const used = externals.map((c) => c.color);
  const [name, setName] = useState(initial?.name ?? "");
  const [url, setUrl] = useState(initial?.url ?? "");
  const [color, setColor] = useState(
    initial?.color ?? COLORS.find((c) => !used.includes(c)) ?? COLORS[0] ?? "#60a5fa",
  );
  const source = useApp((s) => s.source);
  const [missing, setMissing] = useState<"name" | "url" | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const urlRef = useRef<HTMLInputElement>(null);
  useEffect(() => nameRef.current?.focus(), []);
  const address = url.trim().replace(/^webcal:\/\//i, "https://");
  // What the account takes (the server refuses the whole list over it), also without one: it may join one later.
  const longName = name.trim().length > EXTERNAL_LIMITS.name;
  const longUrl = address.length > EXTERNAL_LIMITS.url;
  const full = !initial && externals.length >= EXTERNAL_LIMITS.calendars;
  const save = () => {
    if (longName || longUrl || full) return;
    // What is missing is said, and its field takes the focus.
    const lacks = !name.trim() ? "name" : /^https?:\/\/\S+$/i.test(address) ? null : "url";
    setMissing(lacks);
    if (lacks) return (lacks === "name" ? nameRef : urlRef).current?.focus();
    const app = useApp.getState();
    if (initial) app.updateExternal(initial.id, { name: name.trim(), url: address, color });
    else app.addExternal({ name: name.trim(), url: address, color });
    onDone();
  };
  return (
    <div className="ext-form">
      <Setting label={t("external.name")}>
        <Limited
          over={longName}
          max={EXTERNAL_LIMITS.name}
          missing={missing === "name" && t("external.needName")}
        >
          <SettingInput
            ref={nameRef}
            className="field-input"
            value={name}
            aria-invalid={longName || missing === "name" || undefined}
            placeholder={t("external.namePlaceholder")}
            onChange={(e) => {
              setName(e.target.value);
              setMissing(null);
            }}
            onKeyDown={(e) => e.key === "Enter" && save()}
          />
        </Limited>
      </Setting>
      <Setting label={t("external.url")} hint={t("external.urlHint")}>
        <Limited
          over={longUrl}
          max={EXTERNAL_LIMITS.url}
          missing={missing === "url" && t("external.needUrl")}
        >
          <SettingInput
            ref={urlRef}
            className="field-input"
            value={url}
            aria-invalid={longUrl || missing === "url" || undefined}
            placeholder="https://calendar.google.com/calendar/ical/…/basic.ics"
            spellCheck={false}
            autoComplete="off"
            onChange={(e) => {
              setUrl(e.target.value);
              setMissing(null);
            }}
            onKeyDown={(e) => e.key === "Enter" && save()}
          />
        </Limited>
      </Setting>
      <Setting label={t("external.color")}>
        <div className="swatches">
          {COLORS.map((c) => (
            <button
              type="button"
              key={c}
              aria-label={colorName(c)}
              aria-pressed={c === color}
              className={`swatch pick ${c === color ? "on" : ""}`}
              style={{ "--c": c } as CSSProperties}
              onClick={() => setColor(c)}
            />
          ))}
        </div>
      </Setting>
      <details className="how">
        <summary>{t("external.how")}</summary>
        <p className="muted small">
          {t("external.howGoogle")}{" "}
          {t(source === "server" ? "external.where.server" : "external.where.device")}
        </p>
      </details>
      {full && (
        <p className="field-limit" role="alert">
          {t("external.max", { n: EXTERNAL_LIMITS.calendars })}
        </p>
      )}
      <div className="ext-actions">
        <button type="button" className="btn" onClick={onDone}>
          {t("external.cancel")}
        </button>
        <button
          type="button"
          className="btn primary"
          disabled={longName || longUrl || full}
          onClick={save}
        >
          {initial ? t("external.save") : t("external.add")}
        </button>
      </div>
    </div>
  );
}

/**
 * Settings → External calendars: subscriptions by iCal address (Google Calendar...), read-only.
 * The address stays on this device.
 */
export function ExternalSettings() {
  const externals = useApp(externalsShown);
  const away = useApp(externalsAway);
  const status = useApp((s) => s.external.status);
  const locale = useApp((s) => s.settings.locale);
  const tz = useApp((s) => s.settings.tz);
  const focus = useApp((s) => s.settingsFocus);
  const asked = useApp((s) => s.settingsFor);
  const [editing, setEditing] = useState<string | null>(
    focus === "external" ? (asked ?? "new") : null,
  );
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focus !== "external" && focus !== "feeds") return;
    const form = asked && ref.current?.querySelector(".ext-form");
    if (form) form.scrollIntoView({ block: "center" });
    else ref.current?.scrollIntoView({ block: "start" });
    useApp.getState().set({ settingsFocus: null, settingsFor: null });
  }, [focus, asked]);
  const app = useApp.getState();
  // Of an account whose session is over (A-61): changed blind, what is not seen would go with it.
  if (away)
    return (
      <div ref={ref} className="ext-settings">
        <p className="muted small section-hint">{t("external.away")}</p>
      </div>
    );
  return (
    <div ref={ref} className="ext-settings">
      <p className="muted small section-hint">{t("external.hint")}</p>
      {externals.length > 0 && <NetworkHint />}
      {externals.map((c) =>
        editing === c.id ? (
          <ExternalForm key={c.id} initial={c} onDone={() => setEditing(null)} />
        ) : (
          <Setting
            key={c.id}
            label={
              <span className="ext-name">
                <span className="swatch" style={{ "--c": c.color } as CSSProperties} />
                <span>{c.name}</span>
              </span>
            }
            hint={statusText(status[c.id], locale, tz)}
          >
            <button
              type="button"
              className="icon-btn"
              title={t("external.refresh")}
              onClick={() => void app.loadExternal(c.id)}
            >
              <RefreshCw size={14} />
            </button>
            <button
              type="button"
              className="icon-btn"
              title={t("external.edit")}
              onClick={() => setEditing(c.id)}
            >
              <Pencil size={14} />
            </button>
            <button
              type="button"
              className="icon-btn"
              title={t("external.remove")}
              onClick={() => app.removeExternal(c.id)}
            >
              <Trash2 size={14} />
            </button>
          </Setting>
        ),
      )}
      {editing === "new" ? (
        <ExternalForm onDone={() => setEditing(null)} />
      ) : (
        <button type="button" className="btn add" onClick={() => setEditing("new")}>
          {t("external.addCalendar")}
        </button>
      )}
    </div>
  );
}
