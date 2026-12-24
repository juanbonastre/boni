import { ChevronRight, Eye, EyeOff, Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  type AccessLevel,
  AI_LEVELS,
  type AiLevel,
  type AreaAccuracy,
  type MailAuthserv,
  type MailView,
  type ProposalView,
  type Visibility,
} from "../core/agent.ts";
import { ApiError } from "../core/api.ts";
import { localeOf, moment } from "../core/format.ts";
import { useMailDraft } from "../core/mailDraft.ts";
import { failedOf, type NotLoaded } from "../core/notLoaded.ts";
import { toneOf } from "../core/palette.ts";
import { host, phoneLayout, type Theme } from "../host.ts";
import type { Lang } from "../i18n.ts";
import {
  addWidget,
  agentApi,
  answerSuggestion,
  changeAccess,
  changeExtension,
  changeVisibility,
  checkMail,
  configured,
  decideExtension,
  forgetMail,
  loadDecisions,
  loadMailAuthserv,
  login,
  logout,
  openSettings,
  removeWidget,
  rereadMail,
  reviewMail,
  saveMail,
  saveMailAuthserv,
  saveMailGuide,
  saveSettings,
  setDecisionAuto,
  setLearning,
  setWidgetHidden,
  showAutomation,
  suggestedDevice,
  toast,
  useStore,
  useVisibleCharts,
} from "../store.ts";
import { AccessList } from "./AccessList.tsx";
import { AppsUpdate } from "./AppsUpdate.tsx";
import { ACCENT } from "./Chart.tsx";
import { whoName } from "./Dash.tsx";
import { useDialogFocus } from "./dialogFocus.ts";
import { LearnedCells, shownCells } from "./LearnedCells.tsx";
import { LoadFailed } from "./LoadFailed.tsx";
import { ModelsSettings } from "./ModelsSettings.tsx";
import { MenuRow, PopButton } from "./Popover.tsx";
import { ServerUpdate } from "./ServerUpdate.tsx";

/** Settings (Boni Calendar's modal): account, appearance and, on the desktop, the tray and the widgets. */
export function SettingsModal() {
  const t = useStore((s) => s.t);
  const settings = useStore((s) => s.settings);
  const close = () => openSettings(false);
  const focus = useDialogFocus<HTMLDivElement>();
  const linked = configured(settings);
  type Section =
    | "account"
    | "models"
    | "ai"
    | "decisions"
    | "extensions"
    | "mail"
    | "data"
    | "server"
    | "appearance"
    | "desktop";
  const sections: Section[] = [
    "account",
    // What was the page «Modelos» (design audit, 2026-10-25): what configures Boni lives here.
    ...(linked ? (["models", "ai", "decisions", "extensions", "mail"] as const) : []),
    ...(linked && (host.saveExport || settings.backup) ? (["data"] as const) : []),
    ...(linked ? (["server"] as const) : []),
    "appearance",
    ...(host.desktop ? (["desktop"] as const) : []),
  ];
  const asked = useStore((s) => s.settingsSection) as Section | null;
  const [chosen, setSection] = useState<Section>(asked ?? "account");
  const section: Section = sections.includes(chosen) ? chosen : "account";

  // The arrows go through the tabs, round at the ends, and open each (problem 443): Tab stops only at the one open.
  const tabKeys = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    const at = sections.indexOf(section);
    const to = e.key === "Home" ? 0 : e.key === "End" ? -1 : step && (at + step) % sections.length;
    const next = to === undefined ? undefined : sections.at(to);
    if (!next || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    setSection(next);
    document.getElementById(`settings-tab-${next}`)?.focus();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        e.preventDefault();
        close();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div
        ref={focus}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={t("settings.title")}
      >
        <div className="modal-head">
          <h2>{t("settings.title")}</h2>
          <button
            type="button"
            className="icon-btn"
            onClick={close}
            title={t("settings.close")}
            aria-label={t("settings.close")}
          >
            <X size={16} strokeWidth={1.8} />
          </button>
        </div>
        <div className="settings-layout">
          <div
            className="settings-nav"
            role="tablist"
            aria-label={t("settings.title")}
            onKeyDown={tabKeys}
          >
            {sections.map((id) => (
              <button
                key={id}
                type="button"
                role="tab"
                id={`settings-tab-${id}`}
                aria-selected={section === id}
                aria-controls="settings-pane"
                tabIndex={section === id ? 0 : -1}
                className={section === id ? "on" : ""}
                onClick={() => setSection(id)}
              >
                {t(`settings.section.${id}`)}
              </button>
            ))}
          </div>
          <div
            className="modal-body settings-pane"
            id="settings-pane"
            key={section}
            role="tabpanel"
            aria-labelledby={`settings-tab-${section}`}
          >
            {/* «Modelos» writes its own: its title has «Añadir modelo» beside it. */}
            {section !== "models" && <h3>{t(`settings.section.${section}`)}</h3>}
            {section === "account" && <Account />}
            {/* What configures the models (D-05); what they do is on the map's steps (docs/sistema.md §4.4). */}
            {section === "models" && <ModelsSettings />}
            {section === "ai" && <AiVisibility />}
            {section === "decisions" && <Decisions />}
            {section === "extensions" && <Extensions />}
            {section === "mail" && <MailSettings />}
            {section === "data" && (
              <>
                {host.saveExport && <ExportData />}
                {settings.backup && <BackupSettings />}
              </>
            )}
            {section === "server" && <ServerUpdate />}
            {section === "appearance" && <Appearance />}
            {section === "desktop" && <DesktopSettings />}
          </div>
        </div>
      </div>
    </div>
  );
}

/** "Apariencia": theme, language and, in the desktop app, the size of everything (its windows' zoom). */
function Appearance() {
  const t = useStore((s) => s.t);
  const settings = useStore((s) => s.settings);
  const zoom = settings.zoom;
  return (
    <>
      <div className="setting">
        <div className="setting-label">{t("settings.theme")}</div>
        <div className="setting-control">
          <fieldset className="segmented" aria-label={t("settings.theme")}>
            {(["dark", "light", "system"] as Theme[]).map((th) => (
              <button
                key={th}
                type="button"
                aria-pressed={settings.theme === th}
                className={settings.theme === th ? "on" : ""}
                onClick={() => void saveSettings({ theme: th })}
              >
                {t(`settings.theme.${th}`)}
              </button>
            ))}
          </fieldset>
        </div>
      </div>
      <div className="setting">
        <div className="setting-label">{t("settings.language")}</div>
        <div className="setting-control">
          <fieldset className="segmented" aria-label={t("settings.language")}>
            {(
              [
                ["es", "Español"],
                ["en", "English"],
              ] as [Lang, string][]
            ).map(([l, label]) => (
              <button
                key={l}
                type="button"
                aria-pressed={settings.language === l}
                className={settings.language === l ? "on" : ""}
                onClick={() => void saveSettings({ language: l })}
              >
                {label}
              </button>
            ))}
          </fieldset>
        </div>
      </div>
      {typeof zoom === "number" && (
        <div className="setting">
          <div className="setting-label">{t("settings.zoom")}</div>
          <div className="setting-control">
            <fieldset className="segmented" aria-label={t("settings.zoom")}>
              <button
                type="button"
                onClick={() => void saveSettings({ zoom: zoom - 0.1 })}
                aria-label={t("settings.zoom.smaller")}
                title={t("settings.zoom.smaller")}
              >
                −
              </button>
              <button
                type="button"
                onClick={() => void saveSettings({ zoom: 1 })}
                title={t("settings.zoom.reset")}
              >
                {Math.round(zoom * 100)} %
              </button>
              <button
                type="button"
                onClick={() => void saveSettings({ zoom: zoom + 0.1 })}
                aria-label={t("settings.zoom.bigger")}
                title={t("settings.zoom.bigger")}
              >
                +
              </button>
            </fieldset>
          </div>
        </div>
      )}
    </>
  );
}

/** "Escritorio" (the desktop shell only): start with the computer, the widgets on the desktop. */
/** This computer's desktop widgets: each a chart, shown or hidden here, removed with its X. */
function DesktopWidgets() {
  const t = useStore((s) => s.t);
  const settings = useStore((s) => s.settings);
  const widgets = useStore((s) => s.widgets);
  const specs = useVisibleCharts();
  return (
    <div className="setting column">
      <div className="setting-label">
        <span>{t("widgets.title")}</span>
        {widgets.length === 0 && <span className="muted small">{t("widgets.none")}</span>}
      </div>
      {widgets.length > 0 && (
        <ul className="nav-list widget-list">
          {widgets.map((w) => {
            const spec = specs.find((s) => s.id === w.chart_id);
            const name = spec?.title ?? w.chart_id;
            const hidden = !settings.showWidgets || settings.hiddenWidgets.includes(w.id);
            return (
              <li key={w.id} className={`chart-row${hidden ? " off" : ""}`}>
                <span className="chart-main static">
                  <span
                    className={`swatch square${hidden ? " hollow" : ""}`}
                    style={{ ["--c" as string]: toneOf(spec?.color) ?? ACCENT }}
                  />
                  <span className="nav-name">{name}</span>
                </span>
                <button
                  type="button"
                  className={`icon-btn tiny eye${hidden ? " shown" : ""}`}
                  onClick={() => void setWidgetHidden(w.id, !settings.hiddenWidgets.includes(w.id))}
                  title={hidden ? t("widgets.show") : t("widgets.hide")}
                  aria-label={`${hidden ? t("widgets.show") : t("widgets.hide")}: ${name}`}
                >
                  {hidden ? (
                    <EyeOff size={13} strokeWidth={1.8} />
                  ) : (
                    <Eye size={13} strokeWidth={1.8} />
                  )}
                </button>
                <button
                  type="button"
                  className="icon-btn tiny"
                  onClick={() => void removeWidget(w.id)}
                  title={t("widgets.remove")}
                  aria-label={`${t("widgets.remove")}: ${name}`}
                >
                  <X size={13} strokeWidth={1.8} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {specs.length > 0 && (
        <PopButton
          className="btn"
          title={t("widgets.add")}
          align="start"
          label={
            <>
              <Plus size={14} strokeWidth={2} />
              {t("widgets.add")}
            </>
          }
        >
          {(close) => (
            <div className="menu-list scroll" role="menu">
              {specs.map((s) => (
                <MenuRow
                  key={s.id}
                  label={s.title}
                  icon={
                    <span
                      className="swatch"
                      style={{ ["--c" as string]: toneOf(s.color) ?? ACCENT }}
                    />
                  }
                  onClick={() => {
                    close();
                    void addWidget(s.id);
                  }}
                />
              ))}
            </div>
          )}
        </PopButton>
      )}
    </div>
  );
}

function DesktopSettings() {
  const t = useStore((s) => s.t);
  const settings = useStore((s) => s.settings);
  return (
    <>
      <AppsUpdate />
      <DesktopWidgets />
      <div className="setting">
        <div className="setting-label">
          <span>{t("settings.autostart")}</span>
          <span className="muted small">{t("settings.autostartHelp")}</span>
        </div>
        <div className="setting-control">
          <input
            type="checkbox"
            className="switch"
            aria-label={t("settings.autostart")}
            checked={settings.autostart}
            onChange={(e) => void saveSettings({ autostart: e.target.checked })}
          />
        </div>
      </div>
      <div className="setting">
        <div className="setting-label">
          <span>{t("settings.showWidgets")}</span>
          <span className="muted small">
            {settings.layerAvailable ? t("settings.widgetsHelp") : t("settings.layerMissing")}
          </span>
        </div>
        <div className="setting-control">
          <input
            type="checkbox"
            className="switch"
            aria-label={t("settings.showWidgets")}
            checked={settings.showWidgets}
            onChange={(e) => void saveSettings({ showWidgets: e.target.checked })}
          />
        </div>
      </div>
      <div className="setting">
        <div className="setting-label">{t("settings.resetWidgets")}</div>
        <div className="setting-control">
          <button
            type="button"
            className="btn"
            onClick={() => void saveSettings({ showWidgets: true, resetWidgets: true })}
          >
            {t("settings.reset")}
          </button>
        </div>
      </div>
    </>
  );
}

/**
 * A group that opens and closes (a disclosure): its title and a one-line summary of what is inside, so
 * the section shows the common things first and the rest one click away.
 */
export function Disclosure({
  title,
  label,
  summary,
  defaultOpen = false,
  children,
}: {
  title: string;
  /** Its name for a screen reader, where several have the same title. */
  label?: string;
  summary?: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className={`disclosure${open ? " open" : ""}`}>
      <button
        type="button"
        className="disclosure-head"
        aria-expanded={open}
        aria-label={label}
        onClick={() => setOpen((o) => !o)}
      >
        <ChevronRight className="disclosure-chevron" size={14} strokeWidth={2} />
        <span className="disclosure-title">{title}</span>
        {summary && <span className="muted small disclosure-summary">{summary}</span>}
      </button>
      {open && <div className="disclosure-body">{children}</div>}
    </div>
  );
}

/**
 * The account, as Boni Calendar's "Data → Server": logged in ("Logged in as elena · portatil", live or not, Log out),
 * or the login form (address, user, password, this device's name). An old device token works, but asks to log in.
 */
export function Account() {
  const t = useStore((s) => s.t);
  const settings = useStore((s) => s.settings);
  const loggedIn = configured(settings) && Boolean(settings.user) && !settings.sessionEnded;
  const [form, setForm] = useState({
    serverUrl: settings.serverUrl,
    user: settings.user,
    password: "",
    device: settings.device,
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const password = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (loggedIn || form.device) return;
    void suggestedDevice().then((device) => setForm((f) => (f.device ? f : { ...f, device })));
  }, [loggedIn]);

  if (loggedIn) {
    return (
      <div className="setting">
        <div className="setting-label">
          <span>{t("account.as", { user: settings.user, device: settings.device })}</span>
          <span className="muted small">
            {settings.serverUrl}
            {host.desktop ? ` · ${settings.live ? t("account.live") : t("account.notLive")}` : ""}
          </span>
        </div>
        <div className="setting-control">
          <button type="button" className="btn" onClick={() => void logout()}>
            {t("account.logout")}
          </button>
        </div>
      </div>
    );
  }

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));
  const submit = async (at: HTMLFormElement) => {
    // What is missing takes the caret: the button is never dimmed for it.
    const empty = [...at.querySelectorAll("input")].find((x) => !x.value.trim());
    if (empty) return empty.focus();
    setBusy(true);
    setError(null);
    const r = await login(form);
    setBusy(false);
    if (r.ok) {
      setForm((f) => ({ ...f, password: "" }));
      // On the phone Inicio greets with the day and the account's initial (decided 2026-10-31: no greeting).
      if (!phoneLayout()) toast(t("account.welcome", { user: r.settings.user }));
    } else {
      // Each failure is new: said again, and the password is there to write again (what the network lost is kept).
      setError(t(`account.error.${r.code}`));
      if (r.code === "bad-login") setForm((f) => ({ ...f, password: "" }));
      password.current?.focus();
      password.current?.select();
    }
  };
  return (
    <form
      className="server-form"
      onSubmit={(e) => {
        e.preventDefault();
        void submit(e.currentTarget);
      }}
    >
      {(settings.legacyToken || settings.sessionEnded) && (
        <p className="notice">
          {settings.sessionEnded ? t("account.endedHelp") : t("account.legacyHelp")}
        </p>
      )}
      {/* In a browser (and Boni Calendar's peek) the address is the page's own: nothing to choose. */}
      {!host.ownServer && (
        <label className="field">
          <span className="field-label">{t("settings.url")}</span>
          <input
            className="input"
            value={form.serverUrl}
            placeholder="https://boni.example.ts.net"
            inputMode="url"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            autoComplete="url"
            onChange={set("serverUrl")}
          />
        </label>
      )}
      <div className="field-pair">
        <label className="field">
          <span className="field-label">{t("account.user")}</span>
          <input
            className="input"
            value={form.user}
            // A phone's keyboard would capitalise it and space it after a dot («The owner. Ejemplo»): an e-mail's
            // keyboard does neither.
            inputMode="email"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            autoComplete="username"
            onChange={set("user")}
          />
        </label>
        <label className="field">
          <span className="field-label">{t("account.password")}</span>
          <input
            className="input"
            type="password"
            ref={password}
            value={form.password}
            autoComplete="current-password"
            onChange={set("password")}
          />
        </label>
      </div>
      <label className="field">
        <span className="field-label">{t("account.device")}</span>
        <input className="input" value={form.device} onChange={set("device")} />
        <span className="field-help">{t("account.deviceHelp")}</span>
      </label>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="modal-actions">
        <button type="submit" className="btn primary" disabled={busy}>
          {busy ? t("account.loggingIn") : t("account.login")}
        </button>
      </div>
    </form>
  );
}

/** "Tus datos": everything of the account in one zip of open formats, in one click. */
function ExportData() {
  const t = useStore((s) => s.t);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      const r = (await host.saveExport?.()) ?? "error";
      toast(t(`export.${r}`));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="setting">
      <div className="setting-label">
        <span>{t("export.label")}</span>
        <span className="muted small">{t("export.help")}</span>
      </div>
      <div className="setting-control">
        <button type="button" className="btn" disabled={busy} onClick={() => void run()}>
          {busy ? t("export.busy") : t("export.button")}
        </button>
      </div>
    </div>
  );
}

/**
 * The daily copy on this computer (decided 2026-10-23: a copy that does not depend on the NAS): on or off first, then
 * how the last one went and "Hacer copia ahora", then the folder (rarely changed). The desktop app does the work.
 */
function BackupSettings() {
  const t = useStore((s) => s.t);
  const b = useStore((s) => s.settings.backup);
  const lang = useStore((s) => s.settings.language);
  const [dir, setDir] = useState(b?.dir ?? "");
  useEffect(() => setDir(b?.dir ?? ""), [b?.dir]);
  if (!b) return null;
  const when = (ms: number) => moment(ms, localeOf(lang));
  const size = (n: number) =>
    n >= 1024 ** 3
      ? `${(n / 1024 ** 3).toFixed(1)} GB`
      : `${Math.max(1, Math.round(n / 1024 ** 2))} MB`;
  const status = b.running
    ? t("backup.running")
    : b.error
      ? t(`backup.error.${b.error}`)
      : b.last
        ? t("backup.last", { when: when(b.last), size: size(b.bytes) })
        : t("backup.none");
  const commitDir = () => {
    if (dir.trim() && dir.trim() !== b.dir) void saveSettings({ backupDir: dir.trim() });
  };
  return (
    <>
      <div className="setting">
        <div className="setting-label">
          <span>{t("backup.on")}</span>
          <span className="muted small">{t("backup.help", { keep: b.keep })}</span>
        </div>
        <div className="setting-control">
          <input
            type="checkbox"
            className="switch"
            aria-label={t("backup.on")}
            checked={b.on}
            onChange={(e) => void saveSettings({ backupOn: e.target.checked })}
          />
        </div>
      </div>
      <div className="setting">
        <div className="setting-label">
          <span>{t("backup.state")}</span>
          <span
            className={`small backup-status${b.error && !b.running ? " bad" : " muted"}`}
            role="status"
          >
            {status}
          </span>
        </div>
        <div className="setting-control">
          <button
            type="button"
            className="btn"
            disabled={b.running}
            onClick={() => void saveSettings({ backupNow: true })}
          >
            {t("backup.now")}
          </button>
        </div>
      </div>
      <Disclosure title={t("backup.dir")} summary={b.dir}>
        <div className="setting">
          <div className="setting-label">
            <label htmlFor="backup-dir">{t("backup.dir")}</label>
            <span className="muted small">{t("backup.dirHelp")}</span>
          </div>
          <div className="setting-control">
            <input
              id="backup-dir"
              className="input"
              value={dir}
              spellCheck={false}
              onChange={(e) => setDir(e.target.value)}
              onBlur={commitDir}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitDir();
              }}
            />
          </div>
        </div>
      </Disclosure>
    </>
  );
}

/**
 * What a section shows, read as it opens: until it comes the section waits (`undefined`), and what could not be read is
 * said as what it was, never as another cause (problem 236), and asked again (`LoadFailed`).
 */
function useRead<V>(read: () => Promise<V>) {
  const [value, setValue] = useState<V | undefined>(undefined);
  const [failed, setFailed] = useState<NotLoaded | null>(null);
  const live = useRef(true);
  const again = async () => {
    try {
      const v = await read();
      if (!live.current) return;
      setValue(v);
      setFailed(null);
    } catch (e) {
      if (live.current) setFailed(failedOf(e));
    }
  };
  useEffect(() => {
    live.current = true;
    void again();
    return () => {
      live.current = false;
    };
  }, []);
  return { value, setValue, failed: value === undefined ? failed : null, again };
}
/** `null` from a server without these permissions yet, whose list says nothing of them. */
const beforeIsNull = <V,>(asked: Promise<V>): Promise<V | null> =>
  asked.catch((e: unknown) => {
    if (e instanceof ApiError && (e.status === 404 || e.code === "agent-off")) return null;
    throw e;
  });
/** `null` when the server says its agent is off (503 «agent-off»); any other failure is the caller's to say. */
const offIsNull = <V,>(asked: Promise<V>): Promise<V | null> =>
  asked.catch((e: unknown) => {
    if (e instanceof ApiError && e.code === "agent-off") return null;
    throw e;
  });

/**
 * «Privacidad»: per collection, what the models may see (docs/nucleo.md 7.3) and who else reaches it, each up to where
 * (docs/datos.md §6.4). The owner's choice only: the agent has no tool for it, and the server takes it from a personal
 * device only.
 */
function AiVisibility() {
  const t = useStore((s) => s.t);
  const {
    value: types,
    setValue: setTypes,
    failed,
    again,
  } = useRead(() => offIsNull(agentApi.visibility()));
  const access = useRead(() => beforeIsNull(agentApi.access()));
  const choose = async (id: string, level: AiLevel) => {
    const before = types;
    setTypes((ts) => ts?.map((x) => (x.id === id ? { ...x, level } : x)) ?? ts);
    if (!(await changeVisibility(id, level))) setTypes(before);
    // What the assistants reach follows it.
    else void access.again();
  };
  const limit = async (id: string, actor: string, level: AccessLevel | null) => {
    const before = access.value;
    access.setValue(
      (all) =>
        all &&
        new Map(all).set(
          id,
          (all.get(id) ?? []).map((a) =>
            a.actor === actor ? { ...a, set: level, level: level ?? a.most } : a,
          ),
        ),
    );
    if (!(await changeAccess(id, actor, level))) access.setValue(before);
    // Its own level and that of the collections inside, as the server has them now, whoever changed them.
    void access.again();
  };
  return (
    <>
      {access.failed && !failed && <LoadFailed failed={access.failed} again={access.again} />}
      {failed ? (
        <LoadFailed failed={failed} again={again} />
      ) : types === undefined ? null : types === null ? (
        <p className="muted small setting-note">{t("ai.off")}</p>
      ) : (
        types.map((v) => (
          <div className="access" key={v.id}>
            <div className="setting">
              <div className="setting-label">
                <span>{v.name}</span>
                <span className="muted small">{t("ai.count", { n: v.count })}</span>
              </div>
              <div className="setting-control">
                <select
                  className="input auto-width"
                  aria-label={v.name}
                  disabled={v.level === "private"}
                  // What the level chosen means, said nowhere else here (problem 445).
                  title={t(
                    v.level === "private" ? "protect.lockedHere" : `ai.level.${v.level}.help`,
                  )}
                  value={v.level}
                  onChange={(e) => void choose(v.id, e.target.value as AiLevel)}
                >
                  {AI_LEVELS.map((l) => (
                    <option key={l} value={l}>
                      {t(`ai.level.${l}`)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <AccessList
              collection={v.name}
              seen={v.level}
              actors={access.value?.get(v.id) ?? []}
              choose={(actor, level) => void limit(v.id, actor, level)}
            />
          </div>
        ))
      )}
    </>
  );
}

/**
 * "Correo": the account's mailbox (docs/nucleo.md, mail as a source). Boni reads it, read-only, every few
 * minutes; each new mail lands in "Correos" as outside text and the tasks it asks become proposals in the
 * inbox, into one of the collections marked here (the AI picks which). The password is sent once and never
 * comes back; the server tries the connection before it keeps anything.
 */
/**
 * «Autenticación» (AU-250): the server whose Authentication-Results he trusts, picked once from those seen on top of his
 * last 200 mails. The ids come from his mail, outside text: plain text, and only a choice of his sets one.
 */
function MailAuthservSetting() {
  const t = useStore((s) => s.t);
  const [state, setState] = useState<MailAuthserv | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    void loadMailAuthserv().then((a) => live && setState(a));
    return () => {
      live = false;
    };
  }, []);
  if (!state) return null;
  const listed = state.trusted && !state.servers.some((x) => x.id === state.trusted);
  const pick = async (value: string) => {
    setBusy(true);
    const r = await saveMailAuthserv(value || null);
    setBusy(false);
    if ("error" in r) return toast(t(`mail.error.${r.error}`));
    setState(r);
    toast(t("mail.authserv.saved"));
  };
  return (
    <div className="setting">
      <div className="setting-label">
        <span>{t("mail.authserv")}</span>
        <span className="muted small">{t("mail.authserv.help")}</span>
        {state.trusted && !state.seen ? (
          <span className="muted small" role="note">
            {t("mail.authserv.gone", { id: state.trusted })}
          </span>
        ) : !state.servers.length ? (
          <span className="muted small">{t("mail.authserv.empty")}</span>
        ) : null}
      </div>
      <div className="setting-control">
        <select
          className="input auto-width"
          aria-label={t("mail.authserv")}
          value={state.trusted ?? ""}
          disabled={busy || (!state.servers.length && !state.trusted)}
          onChange={(e) => void pick(e.target.value)}
        >
          <option value="">{t("mail.authserv.none")}</option>
          {listed && state.trusted ? (
            <option value={state.trusted} disabled>
              {state.trusted}
            </option>
          ) : null}
          {state.servers.map((x) => (
            <option key={x.id} value={x.id}>
              {t("mail.authserv.option", { id: x.id, n: x.count })}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

function MailSettings() {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const {
    value: read,
    setValue,
    failed,
    again,
  } = useRead(async () => {
    const [mail, types] = await Promise.all([
      agentApi.mail(),
      agentApi.visibility().catch(() => null),
    ]);
    return { mail, types };
  });
  const mail = read?.mail;
  const types = read?.types ?? null;
  const setMail = (m: MailView | null) => setValue({ mail: m, types });
  const [form, setForm, kept] = useMailDraft();
  const [editing, setEditing] = useState(kept);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [days, setDays] = useState(7);
  const [rereading, setRereading] = useState(false);
  if (failed) return <LoadFailed failed={failed} again={again} />;
  if (mail === undefined) return <Loading />;
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm({ ...form, [k]: e.target.value });
  const submit = async () => {
    setBusy(true);
    setError(null);
    const r = await saveMail({
      host: form.host.trim(),
      user: form.user.trim(),
      folder: form.folder.trim() || "INBOX",
      ...(form.password ? { password: form.password } : {}),
    });
    setBusy(false);
    if ("error" in r) return setError(t(`mail.error.${r.error}`));
    setMail(r);
    setEditing(false);
    setForm(null);
    toast(t("mail.connected"));
  };
  const toggle = async (id: string, on: boolean) => {
    if (!mail) return;
    const collections = on ? [...mail.collections, id] : mail.collections.filter((c) => c !== id);
    setMail({ ...mail, collections });
    const r = await saveMail({ collections });
    if ("error" in r) {
      setMail(mail);
      toast(t(`mail.error.${r.error}`));
    } else setMail(r);
  };
  const when = (ms: number) => moment(ms, localeOf(lang));
  return (
    <>
      {mail && !editing ? (
        <>
          <div className="setting" data-boni-action="connectors.mail_view">
            <div className="setting-label">
              <span>{t("mail.connectedAs", { user: mail.user })}</span>
              <span className="muted small">
                {mail.state.lastError
                  ? t(`mail.error.${mail.state.lastError}`)
                  : mail.state.lastCheck
                    ? t("mail.state", { when: when(mail.state.lastCheck), n: mail.state.count })
                    : t("mail.never")}
              </span>
            </div>
            <div className="setting-control">
              <button
                type="button"
                className="btn"
                data-boni-action="connectors.mail_check"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  const m = await checkMail();
                  setBusy(false);
                  if (m) setMail(m);
                }}
              >
                {busy ? t("mail.checking") : t("mail.check")}
              </button>
            </div>
          </div>
          {mail.automation ? (
            // As an automation (AU-249): the mailbox stays here; what it reads and where it creates are its steps.
            <div className="setting" data-boni-action="automations.read">
              <div className="setting-label">
                <span>{t("mail.automation")}</span>
              </div>
              <div className="setting-control">
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    openSettings(false);
                    showAutomation(mail.automation as string);
                  }}
                >
                  {t("mail.automation.open")}
                </button>
              </div>
            </div>
          ) : (
            (() => {
              const offered = (types ?? []).filter(
                (v) => (v.level === "visible" || v.level === "opaque") && v.id !== mail.state.type,
              );
              const marked = offered.filter((v) => mail.collections.includes(v.id));
              return (
                <Disclosure
                  title={t("mail.collections.title")}
                  summary={
                    marked.length
                      ? marked.map((v) => v.name).join(", ")
                      : t("mail.collections.none")
                  }
                  defaultOpen={types !== null && !marked.length}
                >
                  {offered.map((v) => (
                    <div className="setting" key={v.id}>
                      <div className="setting-label">{v.name}</div>
                      <div className="setting-control">
                        <input
                          type="checkbox"
                          className="switch"
                          aria-label={v.name}
                          data-boni-action="connectors.mail"
                          checked={mail.collections.includes(v.id)}
                          onChange={(e) => void toggle(v.id, e.target.checked)}
                        />
                      </div>
                    </div>
                  ))}
                </Disclosure>
              );
            })()
          )}
          <MailAuthservSetting />
          {!mail.automation && (
            <MailGuideSettings
              collections={(types ?? []).filter((v) => mail.collections.includes(v.id))}
              mail={mail}
              onMail={setMail}
            />
          )}
          <Disclosure title={t("mail.more")}>
            <div className="setting">
              <div className="setting-label">
                <span>{t("mail.reread")}</span>
                <span className="muted small">{t("mail.reread.help")}</span>
              </div>
              <div className="setting-control with-gap">
                <select
                  className="input auto-width"
                  aria-label={t("mail.reread.days")}
                  value={days}
                  onChange={(e) => setDays(Number(e.target.value))}
                >
                  {[1, 3, 7, 14, 30].map((d) => (
                    <option key={d} value={d}>
                      {t("mail.reread.option", { n: d })}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn"
                  data-boni-action="connectors.mail_reread"
                  disabled={rereading}
                  onClick={async () => {
                    setRereading(true);
                    await rereadMail(days);
                    setRereading(false);
                  }}
                >
                  {t("mail.reread.go")}
                </button>
              </div>
            </div>
            <div className="setting">
              <div className="setting-label">
                <span>{t("mail.box")}</span>
                <span className="muted small">
                  {mail.host} · {mail.folder}
                </span>
              </div>
              <div className="setting-control with-gap">
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setForm({
                      host: mail.host,
                      user: mail.user,
                      password: "",
                      folder: mail.folder,
                    });
                    setEditing(true);
                  }}
                >
                  {t("mail.change")}
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={async () => {
                    if (await forgetMail()) setMail(null);
                  }}
                >
                  {t("mail.forget")}
                </button>
              </div>
            </div>
          </Disclosure>
        </>
      ) : (
        <form
          className="server-form"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <div className="field-pair">
            <label className="field">
              <span className="field-label">{t("mail.server")}</span>
              <input
                className="input"
                value={form.host}
                placeholder="imap.example.com"
                inputMode="url"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                onChange={set("host")}
              />
            </label>
            <label className="field">
              <span className="field-label">{t("mail.folder")}</span>
              <input className="input" value={form.folder} onChange={set("folder")} />
            </label>
          </div>
          <div className="field-pair">
            <label className="field">
              <span className="field-label">{t("mail.user")}</span>
              <input
                className="input"
                value={form.user}
                autoComplete="off"
                placeholder="nombre@example.com"
                // The phone's keyboard for an address: with «@», and no capital first (problem 549).
                inputMode="email"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                onChange={set("user")}
              />
            </label>
            <label className="field">
              <span className="field-label">{t("mail.password")}</span>
              <input
                className="input"
                type="password"
                value={form.password}
                autoComplete="new-password"
                onChange={set("password")}
              />
            </label>
          </div>
          <span className="field-help">{t("mail.passwordHelp")}</span>
          {error && <p className="form-error">{error}</p>}
          <div className="modal-actions">
            {(mail || kept) && (
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setForm(null);
                  setError(null);
                  setEditing(false);
                }}
              >
                {t("mail.cancel")}
              </button>
            )}
            <button
              type="submit"
              className="btn primary"
              disabled={busy || !form.host.trim() || !form.user.trim() || (!mail && !form.password)}
            >
              {busy ? t("mail.connecting") : t("mail.connect")}
            </button>
          </div>
        </form>
      )}
    </>
  );
}

/**
 * "Guía de lectura" (docs/nucleo.md 7.4b): the owner's words for the reader, the rules the code applies
 * (never read a sender, or send what it asks to one collection) and the examples kept from his decisions
 * (removable here, never written here).
 */
function MailGuideSettings({
  collections,
  mail,
  onMail,
}: {
  collections: Visibility[];
  mail: MailView;
  onMail: (m: MailView) => void;
}) {
  const t = useStore((s) => s.t);
  const {
    value: guide,
    setValue: setGuide,
    failed,
    again,
  } = useRead(async () => {
    const g = await agentApi.mailGuide();
    if (g) setText(g.instructions);
    return g ?? undefined;
  });
  const [text, setText] = useState("");
  const [from, setFrom] = useState("");
  const [action, setAction] = useState("skip");
  const [error, setError] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const suggestion = mail.state.suggestion;
  if (failed) return <LoadFailed failed={failed} again={again} />;
  if (!guide) return <Loading />;
  const save = async (input: Parameters<typeof saveMailGuide>[0], done?: string) => {
    setError(null);
    const r = await saveMailGuide(input);
    if ("error" in r) return setError(t(`mail.guide.error.${r.error}`));
    setGuide(r);
    if (done) toast(t(done));
  };
  const nameOf = (id?: string) => collections.find((c) => c.id === id)?.name ?? id ?? "";
  const summary = [
    guide.instructions ? t("mail.guide.hasText") : "",
    guide.rules.length ? t("mail.guide.nRules", { n: guide.rules.length }) : "",
    guide.examples.length ? t("mail.guide.nExamples", { n: guide.examples.length }) : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <Disclosure
      title={t("mail.guide.title")}
      summary={suggestion ? t("mail.suggestion.waiting") : summary || t("mail.guide.empty")}
      defaultOpen={!!suggestion}
    >
      {suggestion && (
        <div
          className="suggestion"
          role="group"
          aria-label={t("mail.suggestion.title")}
          data-boni-action="connectors.mail_suggestion"
        >
          <div className="suggestion-head">
            <strong>{t("mail.suggestion.title")}</strong>
            <span className="muted small">
              {t("mail.suggestion.score", {
                after: suggestion.after,
                before: suggestion.before,
                total: suggestion.total,
              })}
            </span>
          </div>
          <ul className="small">
            {suggestion.rules.map((r) => (
              <li key={r.id}>
                <span className="breakable">{r.from}</span>:{" "}
                {r.action === "skip"
                  ? t("mail.guide.skip")
                  : t("mail.guide.to", { name: nameOf(r.collection) })}
              </li>
            ))}
            {suggestion.examples.map((e) => (
              <li key={e.id}>
                {t("mail.suggestion.example", { subject: e.subject })}{" "}
                {e.want.length ? e.want.map((w) => w.title).join(" · ") : t("mail.guide.nothing")}
              </li>
            ))}
          </ul>
          <div className="modal-actions">
            {(["reject", "change", "accept"] as const).map((answer) => (
              <button
                key={answer}
                type="button"
                className={answer === "accept" ? "btn primary" : "btn"}
                onClick={async () => {
                  const r = await answerSuggestion(
                    suggestion.id,
                    answer === "accept",
                    answer === "change",
                  );
                  if (!r) return;
                  // In his words (docs/preferencias.md §5): the suggestion, as a person would say it, goes to
                  // his instructions for him to rewrite and save; the rules themselves are not added.
                  if (answer === "change") {
                    const words = [
                      ...suggestion.rules.map((x) =>
                        x.action === "skip"
                          ? t("mail.suggestion.words.skip", { from: x.from })
                          : t("mail.suggestion.words.to", {
                              from: x.from,
                              name: nameOf(x.collection),
                            }),
                      ),
                      ...suggestion.examples.map((e) =>
                        t("mail.suggestion.words.example", {
                          subject: e.subject,
                          want: e.want.length
                            ? e.want.map((w) => w.title).join(" · ")
                            : t("mail.guide.nothing"),
                        }),
                      ),
                    ].join("\n");
                    setText((prev) => (prev.trim() ? `${prev.trimEnd()}\n${words}` : words));
                    setTimeout(() => document.getElementById("mail-guide-text")?.focus(), 0);
                  } else if (r.guide) {
                    setGuide(r.guide);
                    setText(r.guide.instructions);
                  }
                  if (r.mail) onMail(r.mail);
                }}
              >
                {t(`mail.suggestion.${answer}`)}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="setting stacked">
        <label className="setting-label" htmlFor="mail-guide-text">
          <span>{t("mail.guide.instructions")}</span>
        </label>
        <textarea
          id="mail-guide-text"
          className="input area"
          maxLength={2000}
          value={text}
          placeholder={t("mail.guide.placeholder")}
          onChange={(e) => setText(e.target.value)}
        />
        <div className="setting-control">
          <button
            type="button"
            className="btn"
            data-boni-action="connectors.mail_guide"
            disabled={text.trim() === guide.instructions.trim()}
            onClick={() => void save({ instructions: text }, "mail.guide.saved")}
          >
            {t("mail.guide.save")}
          </button>
        </div>
      </div>
      <p className="muted small setting-note">{t("mail.guide.rules")}</p>
      {guide.rules.map((r) => (
        <div className="setting" key={r.id}>
          <div className="setting-label">
            <span className="breakable">{r.from}</span>
            <span className="muted small">
              {r.action === "skip"
                ? t("mail.guide.skip")
                : t("mail.guide.to", { name: nameOf(r.collection) })}
            </span>
          </div>
          <div className="setting-control">
            <button
              type="button"
              className="btn"
              onClick={() => void save({ rules: guide.rules.filter((x) => x.id !== r.id) })}
            >
              {t("mail.guide.remove")}
            </button>
          </div>
        </div>
      ))}
      <div className="setting">
        <div className="setting-control with-gap grow">
          <input
            className="input"
            aria-label={t("mail.guide.from")}
            placeholder={t("mail.guide.from")}
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
          <select
            className="input auto-width"
            aria-label={t("mail.guide.action")}
            value={action}
            onChange={(e) => setAction(e.target.value)}
          >
            <option value="skip">{t("mail.guide.skip")}</option>
            {collections.map((c) => (
              <option key={c.id} value={c.id}>
                {t("mail.guide.to", { name: c.name })}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn"
            disabled={!from.trim()}
            onClick={async () => {
              const rule =
                action === "skip"
                  ? { from: from.trim(), action: "skip" as const }
                  : { from: from.trim(), action: "collection" as const, collection: action };
              await save({ rules: [...guide.rules, rule] });
              setFrom("");
            }}
          >
            {t("mail.guide.add")}
          </button>
        </div>
      </div>
      {error && <p className="form-error">{error}</p>}
      {guide.examples.length > 0 && (
        <>
          <p className="muted small setting-note">{t("mail.guide.examples")}</p>
          {guide.examples.map((e) => (
            <div className="setting" key={e.id}>
              <div className="setting-label">
                <span>{e.subject}</span>
                <span className="muted small">
                  {e.want.length ? e.want.map((w) => w.title).join(" · ") : t("mail.guide.nothing")}
                </span>
              </div>
              <div className="setting-control">
                <button
                  type="button"
                  className="btn"
                  onClick={() =>
                    void save({
                      keepExamples: guide.examples.filter((x) => x.id !== e.id).map((x) => x.id),
                    })
                  }
                >
                  {t("mail.guide.remove")}
                </button>
              </div>
            </div>
          ))}
        </>
      )}
      <div className="setting">
        <div className="setting-label">
          <span>{t("mail.review")}</span>
          <span className="muted small">{t("mail.review.help")}</span>
        </div>
        <div className="setting-control">
          <button
            type="button"
            className="btn"
            data-boni-action="connectors.mail_review"
            disabled={reviewing}
            onClick={async () => {
              setReviewing(true);
              const m = await reviewMail();
              setReviewing(false);
              if (m) {
                onMail(m);
                if (!m.state.suggestion) toast(t("mail.review.nothing"));
              }
            }}
          >
            {reviewing ? t("mail.review.busy") : t("mail.review.go")}
          </button>
        </div>
      </div>
    </Disclosure>
  );
}

/**
 * A version of an extension proposed through Boni's MCP, as the card the owner activates it from (docs/extensiones.md §11,
 * E3): what it asks for beyond the active version (in the account's names), what it reads that is private, its
 * tests, a dry run on his data, its code (folded) and Activar / Rechazar. Only a device of his gets here.
 */
function ProposalCard({
  p,
  onDecide,
}: {
  p: ProposalView;
  onDecide: (action: "activate" | "reject") => void;
}) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const when = moment(p.at, localeOf(lang));
  const list = (xs: string[]) => xs.join(", ");
  const quoted = (xs: string[]) => xs.map((x) => `«${x}»`).join(", ");
  const other = (code: string) => {
    const [kind, rest = ""] = code.split(":");
    const s = t(`extp.other.${kind}`, { what: rest });
    return s === `extp.other.${kind}` ? code : s;
  };
  const asks = [
    ...(p.more.code.length ? [t("extp.ask.code", { list: quoted(p.more.code) })] : []),
    ...p.more.reads.map((g) => t("extp.ask.reads", { name: g.collection, list: list(g.fields) })),
    ...p.more.writes.map((g) => t("extp.ask.writes", { name: g.collection, list: list(g.fields) })),
    ...p.more.creates.map((c) => t("extp.ask.creates", { name: c })),
    ...p.more.updates.map((c) => t("extp.ask.updates", { name: c })),
    ...(p.more.asks ? [t("extp.ask.asks")] : []),
    ...p.more.other.map(other),
  ];
  const passing = p.tests.filter((x) => x.ok).length;
  const short = (h: string) => `${h.slice(0, 4)}…${h.slice(-3)}`;
  return (
    <section className="ext-proposal" aria-label={`${t("extp.label")}: ${p.name}`}>
      <header className="ext-proposal-head">
        <span className="ext-proposal-pill">{t("extp.pill")}</span>
        <h3>{p.name}</h3>
        <span className="muted small">
          {p.active === null
            ? t("extp.byNew", { who: whoName(t, p.by), when })
            : t("extp.by", { who: whoName(t, p.by), when, v: p.version, active: p.active })}
        </span>
      </header>
      {p.description && <p className="ext-proposal-what">{p.description}</p>}
      <h4 className="ext-proposal-h">
        {p.active === null ? t("extp.moreTitleNew") : t("extp.moreTitle", { v: p.active })}
      </h4>
      {asks.length ? (
        <ul className="ext-proposal-asks">
          {asks.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      ) : (
        <p className="small">{t("extp.nothingMore")}</p>
      )}
      {p.privateReads.length ? (
        <p className="ext-proposal-private is-warn">
          {t("extp.privateReads", { list: list(p.privateReads) })}
        </p>
      ) : (
        <p className="ext-proposal-private">
          <span aria-hidden="true">✓</span> {t("extp.private")}
        </p>
      )}
      <h4 className="ext-proposal-h">{t("extp.testsTitle", { ok: passing, n: p.tests.length })}</h4>
      <ul className="ext-proposal-tests">
        {p.tests.map((x) => (
          <li key={`${x.function}:${x.name}`}>
            <span className={x.ok ? "ok" : "ko"} aria-hidden="true">
              {x.ok ? "✓" : "✗"}
            </span>{" "}
            {x.name}
            {!x.ok && x.message ? <span className="muted"> · {x.message}</span> : null}
          </li>
        ))}
      </ul>
      <h4 className="ext-proposal-h">{t("extp.dryTitle")}</h4>
      <ul className="ext-proposal-tests">
        {p.dryRuns.map((d) => (
          <li key={d.function}>
            «{d.function}»:{" "}
            {d.ok
              ? [
                  ...Object.entries(d.creates).map(([c, n]) =>
                    t("extp.dry.creates", { n, name: c }),
                  ),
                  ...(d.updates ? [t("extp.dry.updates", { n: d.updates })] : []),
                  ...(d.asks.length ? [t("extp.dry.asks", { n: d.asks.length })] : []),
                ].join(", ") || t("extp.dry.nothing")
              : t("extp.dry.failed", { why: d.message })}
          </li>
        ))}
      </ul>
      <p className="muted small">{t("extp.dryNote")}</p>
      <Disclosure
        title={t("extp.codeTitle")}
        summary={t(p.functions.length === 1 ? "extp.codeSummaryOne" : "extp.codeSummary", {
          n: p.functions.length,
          hash: p.functions.map((f) => short(f.hash)).join(" · "),
        })}
      >
        {p.functions.map((f) => (
          <div key={f.name}>
            <p className="small muted">
              «{f.name}» · sha256 {f.hash}
            </p>
            <pre className="ext-proposal-code">{f.code}</pre>
          </div>
        ))}
      </Disclosure>
      <div className="ext-proposal-actions">
        <button
          type="button"
          className="btn primary"
          disabled={passing !== p.tests.length}
          onClick={() => onDecide("activate")}
        >
          {t("extp.activate", { v: p.version })}
        </button>
        <button type="button" className="btn ghost" onClick={() => onDecide("reject")}>
          {t("extp.reject")}
        </button>
      </div>
      <p className="muted small">{t("extp.personalOnly")}</p>
    </section>
  );
}

/**
 * "Extensiones" (docs/extensiones.md 3): what Boni has installed, each with what it does in one line, a
 * switch, and what it uses behind a disclosure (sources, what it reads, whether it proposes, its daily
 * budget). The owner's choice only: the agent has no tool for it.
 */
function Extensions() {
  const t = useStore((s) => s.t);
  const [waiting, setWaiting] = useState<ProposalView[]>([]);
  const {
    value: list,
    setValue: setList,
    failed,
    again,
  } = useRead(async () => {
    const [ext, props] = await Promise.all([
      offIsNull(agentApi.extensions()),
      // The versions proposed through the MCP (E3): none when the server says no.
      agentApi.extensionProposals().catch(() => []),
    ]);
    setWaiting(props);
    return ext;
  });
  const decide = async (id: string, action: "activate" | "reject" | "revert") => {
    if (await decideExtension(id, action)) await again();
  };
  if (failed) return <LoadFailed failed={failed} again={again} />;
  if (list === undefined) return <Loading />;
  if (list === null) return <p className="muted small setting-note">{t("ai.off")}</p>;
  // A catalogue piece by its name in the user's language; one an extension defined, by its id.
  const named = (key: string, fallback: string) => {
    const s = t(key);
    return s === key ? fallback : s;
  };
  // One that comes with Boni says its name and what it does in the app's language; one that was changed, its own words.
  const own = (x: (typeof list)[number], what: "name" | "description") =>
    x.preset ? named(`ext.${x.id}.${what}`, x[what]) : x[what];
  const nameOf = (x: (typeof list)[number]) => own(x, "name");
  const toggle = async (id: string, on: boolean) => {
    const before = list;
    setList(list.map((x) => (x.id === id ? { ...x, enabled: on } : x)));
    if (!(await changeExtension(id, on))) setList(before);
  };
  return (
    <>
      {waiting.map((p) => (
        <ProposalCard key={p.id} p={p} onDecide={(action) => void decide(p.id, action)} />
      ))}
      {list.map((x) => (
        <div key={x.id} className="extension">
          <div className="setting">
            <div className="setting-label">
              <span>{nameOf(x)}</span>
              <span className="muted small">{own(x, "description")}</span>
            </div>
            <div className="setting-control">
              <input
                type="checkbox"
                className="switch"
                aria-label={nameOf(x)}
                data-boni-action="extensions.enable"
                checked={x.enabled}
                onChange={(e) => void toggle(x.id, e.target.checked)}
              />
            </div>
          </div>
          <Disclosure
            title={t("ext.uses")}
            summary={
              x.preset ? t("ext.preset", { v: x.preset }) : t("ext.changed", { v: x.version })
            }
          >
            <ul className="notes-list small muted">
              {x.sources.length > 0 && (
                <li>
                  {t("ext.sources", {
                    list: x.sources.map((c) => named(`ext.connector.${c}`, c)).join(", "),
                  })}
                </li>
              )}
              <li>{t("ext.reads", { list: x.reads.join(", ") })}</li>
              {x.modules.length > 0 && (
                <li>
                  {t("ext.modules", {
                    list: x.modules.map((m) => named(`ext.module.${m}`, m)).join(", "),
                  })}
                </li>
              )}
              <li>{x.proposes ? t("ext.proposes") : t("ext.noProposes")}</li>
              {x.readersPerDay !== null && <li>{t("ext.budget", { n: x.readersPerDay })}</li>}
            </ul>
          </Disclosure>
          {x.previous !== null && (
            <button
              type="button"
              className="btn ghost small ext-back"
              onClick={() => void decide(x.id, "revert")}
            >
              {t("extp.back", { v: x.previous })}
            </button>
          )}
        </div>
      ))}
    </>
  );
}

/** A section still coming from the server keeps its room with the pulsing placeholder (docs/design-guide.md «Waiting»). */
export function Loading() {
  const t = useStore((s) => s.t);
  return (
    <div
      className="page-loading short"
      role="status"
      aria-busy="true"
      aria-label={t("chart.loading")}
    />
  );
}

/**
 * «Decisiones» (docs/fiabilidad.md §3.4): each area Boni decides in, how right it has been and, where it has one,
 * its «Solo» switch: on only once earned (the server says with what), off whenever the owner wants; Boni turns it off
 * itself when it fails too often, and the row says so.
 */
function Decisions() {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const areas = useStore((s) => s.accuracy);
  const learning = useStore((s) => s.learning);
  const cells = useStore((s) => shownCells(s.learnedCells).length > 0);
  // Until the server answers, the pane shows the switch alone: «Sin decisiones» would be false (decided 2026-11-03).
  const { value, failed, again } = useRead(() => offIsNull(loadDecisions().then(() => true)));
  const loaded = value !== undefined || areas.length > 0;
  const name = (area: string) => {
    const key = `accuracy.area.${area}`;
    const s = t(key);
    return s === key ? area : s;
  };
  const day = new Intl.DateTimeFormat(lang === "en" ? "en-GB" : "es-ES", { dateStyle: "medium" });
  // Its state in a word or a number (decided 2026-11-02: no explanations in the app): what Boni turned off and when,
  // or what «Solo» asks for (problem 444); on, or earned, the switch says it.
  const state = (a: AreaAccuracy) => {
    if (!a.switchable || a.auto || a.earned) return "";
    if (a.autoBy === "boni" && a.autoAt)
      return t("decisions.backedOff", { when: day.format(new Date(a.autoAt)) });
    return a.earnsWith
      ? t("decisions.earnsWith", {
          n: a.earnsWith.decisions,
          pct: Math.round(a.earnsWith.accuracy * 100),
        })
      : t("decisions.notYet");
  };
  // What is not known is not shown as if it were (the switch too).
  if (failed && !loaded) return <LoadFailed failed={failed} again={again} />;
  return (
    <>
      <div className="setting">
        <div className="setting-label">
          <span>{t("decisions.learn")}</span>
        </div>
        <div className="setting-control">
          <input
            type="checkbox"
            className="switch"
            aria-label={t("decisions.learn")}
            checked={learning}
            onChange={(e) => void setLearning(e.target.checked)}
          />
        </div>
      </div>
      {!loaded && <Loading />}
      {loaded && areas.length === 0 && !cells && (
        <p className="muted small setting-none">{t("decisions.none")}</p>
      )}
      {areas.map((a) => (
        <div className="setting" key={a.area}>
          <div className="setting-label">
            <span>{name(a.area)}</span>
            <span className="muted small">
              {/* As the Registro counts them: the same decisions, judged or not. */}
              {t("decisions.count", { n: a.total })} ·{" "}
              {a.judged
                ? t("accuracy.judged", {
                    right: a.right,
                    judged: a.judged,
                    pct: Math.round((100 * a.right) / a.judged),
                  })
                : t("accuracy.judged.none")}
            </span>
            {state(a) && (
              <span className="muted small" id={`decisions-why-${a.area}`}>
                {state(a)}
              </span>
            )}
          </div>
          {a.switchable && (
            <div className="setting-control with-gap">
              <span className="small">{t("decisions.solo")}</span>
              <input
                type="checkbox"
                className="switch"
                aria-label={`${t("decisions.solo")} · ${name(a.area)}`}
                aria-describedby={state(a) ? `decisions-why-${a.area}` : undefined}
                checked={a.auto}
                disabled={!a.auto && !a.earned}
                onChange={(e) => void setDecisionAuto(a.area, e.target.checked)}
              />
            </div>
          )}
        </div>
      ))}
      {loaded && <LearnedCells />}
    </>
  );
}
