/** Settings → Data with a server: log this device in, see the connection and log out. */
import { type FormEvent, useEffect, useRef, useState } from "react";
import { t } from "../i18n.ts";
import { serverAddress, serverProblem } from "../problems.ts";
import { deviceName, suggestedDevice, useApp } from "../store.ts";
import { NetworkHint } from "./NetworkHint.tsx";
import { Setting, SettingInput } from "./Setting.tsx";

/** Settings → Data with a server: log this device in, see the connection, log out. */
export function ServerSettings() {
  const cfg = useApp((s) => s.settings.server);
  const remote = useApp((s) => s.remote);
  const unsent = useApp((s) => s.unsent);
  const status =
    remote.status === "live"
      ? t("server.status.live")
      : remote.status === "offline"
        ? t("server.status.offline")
        : remote.status === "undated"
          ? t("server.undated")
          : t("server.status.connecting");

  if (!cfg || remote.status === "login") return <ServerForm />;
  return (
    <>
      <NetworkHint />
      <Setting
        label={
          deviceName()
            ? t("server.connectedAs", { user: cfg.user, device: deviceName() })
            : t("server.connected", { user: cfg.user })
        }
        hint={unsent ? `${status} · ${t("server.unsent", { n: unsent })}` : status}
      >
        <button
          type="button"
          className="btn"
          onClick={() => void useApp.getState().disconnectServer()}
        >
          {t("server.disconnect")}
        </button>
      </Setting>
    </>
  );
}

/** Logs this device in: in Settings once a session ended, and all there is on the screen while nobody is in (`SignIn.tsx`). */
export function ServerForm() {
  const cfg = useApp((s) => s.settings.server);
  const remote = useApp((s) => s.remote);
  // Logged out a moment ago: the same account, to be written again only if it is another.
  const last = useApp((s) => s.lastServer);
  const [url, setUrl] = useState((cfg ?? last)?.url ?? "https://");
  const [user, setUser] = useState((cfg ?? last)?.user ?? "");
  const [password, setPassword] = useState("");
  const [device, setDevice] = useState(deviceName);
  const named = useRef(device !== "");
  useEffect(() => {
    // Offered, unless he has written another meanwhile.
    if (!named.current) void suggestedDevice().then((d) => named.current || setDevice(d));
  }, []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const form = useRef<HTMLFormElement>(null);
  const connect = async () => {
    const address = serverAddress(url);
    // What is missing is said, and its field takes the focus.
    const missing = !address ? 0 : user.trim() === "" ? 1 : password === "" ? 2 : -1;
    if (!address || missing >= 0) {
      setError(t(address ? "server.needLogin" : "server.needAddress"));
      form.current?.querySelectorAll("input")[missing]?.focus();
      return;
    }
    setUrl(address);
    setBusy(true);
    setError(null);
    try {
      await useApp.getState().connectServer(address, user.trim(), password, device);
      setPassword("");
    } catch (e) {
      setError(serverProblem(e, address));
    } finally {
      setBusy(false);
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!busy) void connect();
  };
  return (
    <form ref={form} className="server-form" noValidate onSubmit={onSubmit}>
      <NetworkHint />
      {remote.status === "login" && <p className="muted small">{t("server.status.login")}</p>}
      <Setting label={t("server.url")}>
        <SettingInput
          className="field-input"
          value={url}
          spellCheck={false}
          autoComplete="url"
          onChange={(e) => setUrl(e.target.value)}
          onBlur={() => setUrl(serverAddress(url) ?? url)}
        />
      </Setting>
      <Setting label={t("server.user")}>
        <SettingInput
          className="field-input"
          value={user}
          autoComplete="username"
          onChange={(e) => setUser(e.target.value)}
        />
      </Setting>
      <Setting label={t("server.password")}>
        <SettingInput
          className="field-input"
          type="password"
          value={password}
          autoComplete="current-password"
          onChange={(e) => setPassword(e.target.value)}
        />
      </Setting>
      <Setting label={t("server.device")} hint={t("server.deviceHint")}>
        <SettingInput
          className="field-input"
          value={device}
          maxLength={80}
          spellCheck={false}
          autoComplete="off"
          onChange={(e) => {
            named.current = true;
            setDevice(e.target.value);
          }}
        />
      </Setting>
      {error && (
        <p className="small server-error" role="alert">
          {error}
        </p>
      )}
      <div className="ext-actions">
        <button type="submit" className="btn primary" disabled={busy}>
          {busy ? t("server.status.connecting") : t("server.connect")}
        </button>
      </div>
    </form>
  );
}
