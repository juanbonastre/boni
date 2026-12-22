/** Settings → Desktop (the desktop app only): keep running in the tray, open at login and Boni's address. */
import { useEffect, useState } from "react";
import { type DesktopPrefs, getHost } from "../host.ts";
import { t } from "../i18n.ts";
import { useApp } from "../store.ts";
import { Segmented, Setting, SettingInput } from "./Setting.tsx";

/** «No» and «Sí», the setting on or off. */
function YesNo({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  const yes = useApp((s) => s.settings.locale) === "es" ? "Sí" : "Yes";
  const options = [
    { v: false, label: "No" },
    { v: true, label: yes },
  ];
  return <Segmented value={value} options={options} onChange={onChange} />;
}

/** Boni's address, where the notes a double click opens come from (empty: Boni's desktop app shows them). */
function BoniUrl({
  value,
  onSave,
}: {
  value: string;
  onSave: (patch: Partial<DesktopPrefs>) => Promise<boolean>;
}) {
  const [text, setText] = useState(value);
  const [bad, setBad] = useState(false);
  const save = async () => {
    if (text.trim() === value) return;
    setBad(!(await onSave({ boniUrl: text.trim() })));
  };
  return (
    <Setting
      label={t("desktop.boniUrl")}
      hint={bad ? t("desktop.boniUrlBad") : t("desktop.boniUrlHint")}
    >
      <SettingInput
        className="field-input"
        aria-invalid={bad}
        value={text}
        placeholder="https://boni.example.ts.net"
        spellCheck={false}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => void save()}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      />
    </Setting>
  );
}

/** Settings → Desktop (the desktop app only): keep running in the tray, open at login, Boni's address. */
export function DesktopSettings() {
  const desktop = getHost().desktop;
  const [prefs, setPrefs] = useState<DesktopPrefs | null>(null);
  useEffect(() => {
    void desktop?.getPrefs().then(setPrefs);
  }, [desktop]);
  if (!desktop || !prefs) return null;
  const change = async (patch: Partial<DesktopPrefs>) => {
    const r = await desktop.setPrefs(patch);
    if (r.ok) setPrefs(r.value);
    return r.ok;
  };
  return (
    <div className="desktop-settings">
      <Setting label={t("desktop.background")} hint={t("desktop.backgroundHint")}>
        <YesNo value={prefs.background} onChange={(v) => void change({ background: v })} />
      </Setting>
      <Setting label={t("desktop.autostart")} hint={t("desktop.autostartHint")}>
        <YesNo value={prefs.autostart} onChange={(v) => void change({ autostart: v })} />
      </Setting>
      <BoniUrl value={prefs.boniUrl ?? ""} onSave={change} />
    </div>
  );
}
