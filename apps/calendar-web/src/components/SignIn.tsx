/** Nobody is signed in: the app shows the way in and nothing else, never an event that is not the person's (A-64). */
import { t } from "../i18n.ts";
import { LanguageSetting } from "./LanguageSetting.tsx";
import { ServerForm } from "./ServerSettings.tsx";

export function SignIn() {
  return (
    <main className="sign-in">
      <h1>Boni Calendar</h1>
      <p className="muted">{t("signIn.why")}</p>
      <ServerForm />
      {/* The one setting whoever cannot read this screen needs before the rest. */}
      <LanguageSetting />
    </main>
  );
}
