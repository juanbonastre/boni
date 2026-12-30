/** The app's language: a line of Settings, and of the screen to sign in. */
import { t } from "../i18n.ts";
import { useApp } from "../store.ts";
import { Segmented, Setting } from "./Setting.tsx";

export function LanguageSetting() {
  const locale = useApp((s) => s.settings.locale);
  return (
    <Setting label={t("settings.language")}>
      <Segmented
        value={locale}
        onChange={(v) => useApp.getState().setSettings({ locale: v })}
        options={[
          { v: "es", label: "Español" },
          { v: "en", label: "English" },
        ]}
      />
    </Setting>
  );
}
