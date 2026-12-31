/**
 * «Oye Boni» (Ajustes → Privacidad, docs/conversacion.md §3.7, D-124): the phone's switch to listen for it, what the
 * phone still needs for that, and when it was heard. Only on an Android phone whose app can.
 */
import { useEffect, useState } from "react";
import { localeOf, moment } from "../core/format.ts";
import { host, type WakeState } from "../host.ts";
import { useStore } from "../store.ts";
import { Disclosure } from "./Disclosure.tsx";
import { Switch } from "./Recorded.tsx";

/** The last ones, enough to see whether it wakes by itself. */
const SHOWN = 5;

export function WakeSection() {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const [wake, setWake] = useState<WakeState | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    // Again when Boni comes back to the front, from the phone's settings, and when the phone says that it changed.
    const read = () => {
      if (document.visibilityState !== "visible") return;
      void host.wake?.state().then(
        (s) => live && setWake(s),
        () => undefined,
      );
    };
    read();
    document.addEventListener("visibilitychange", read);
    const off = host.onEvent((e) => e.type === "wake" && read());
    return () => {
      live = false;
      off();
      document.removeEventListener("visibilitychange", read);
    };
  }, []);
  if (!host.wake || !wake) return null;
  const turn = async (on: boolean) => {
    setBusy(true);
    setWake((await host.wake?.set(on).catch(() => null)) ?? wake);
    setBusy(false);
  };
  const missing =
    wake.on &&
    (!wake.allowed ? "allowed" : !wake.seen ? "seen" : !wake.assistant ? "assistant" : null);
  const summary = !wake.on ? "isOff" : missing ? "missing" : wake.hears ? "isOn" : "rests";
  return (
    <Disclosure title={t("wake.title")} summary={t(`wake.${summary}`)}>
      <Switch
        name={t("wake.listen")}
        help={t("wake.help")}
        on={wake.on}
        disabled={busy}
        turn={(on) => void turn(on)}
      />
      {missing && (
        <div className="setting">
          <div className="setting-label">
            <span role="status">{t(`wake.needs.${missing}`)}</span>
          </div>
          <div className="setting-control">
            <button
              type="button"
              className="btn"
              onClick={() =>
                missing === "assistant" ? host.wake?.choose() : host.recorder?.openPermissions()
              }
            >
              {t(missing === "assistant" ? "wake.choose" : "obs.phone.open")}
            </button>
          </div>
        </div>
      )}
      {summary === "rests" && (
        <p className="muted small setting-note" role="status">
          {t("wake.why")}
        </p>
      )}
      {wake.times.length > 0 && (
        <p className="muted small setting-note">
          {t("wake.times", {
            times: wake.times
              .slice(0, SHOWN)
              .map((at) => moment(at, localeOf(lang)))
              .join("; "),
          })}
        </p>
      )}
    </Disclosure>
  );
}
