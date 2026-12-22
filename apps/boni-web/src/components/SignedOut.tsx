/** Nobody is in after an account was (core/account.ts): said, with the way back in. */
import { openSettings, useStore } from "../store.ts";

export function SignedOut() {
  const t = useStore((s) => s.t);
  const ended = useStore((s) => s.settings.sessionEnded);
  return (
    <div className="empty-state" role="status">
      <img src="./favicon.png" alt="" width={56} height={56} />
      <p>{t(ended ? "account.ended" : "account.out")}</p>
      <button type="button" className="btn primary" onClick={() => openSettings(true, "account")}>
        {t("account.login")}
      </button>
    </div>
  );
}
