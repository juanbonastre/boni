/**
 * Ajustes › «Conexiones» (docs/internet.md §12.1, D-183): his automations that ask a web, whoever assembled them, each with
 * its site, how its last time went and its switch; «Conexión nueva», whose form opens in place of the list; and «Claves»,
 * of one site each, that are written once and never shown again (IN-30).
 */
import type { WebKeyInfo } from "@boni/entities";
import { SYS } from "@boni/views";
import { useEffect, useState } from "react";
import { automationsClient, isRefused } from "../automations/client.ts";
import { begin, connectingNow, leave, targets, useConnecting } from "../automations/connecting.ts";
import { formOf, freshKey } from "../automations/connection.ts";
import { saidNames } from "../automations/lost.ts";
import { refusedWords } from "../automations/publishing.ts";
import { whenWords } from "../automations/runWords.ts";
import { type SaidNames, said } from "../automations/words.ts";
import type { WebsState } from "../core/agent.ts";
import { ApiError } from "../core/api.ts";
import { deviceZone } from "../core/clock.ts";
import { localeOf } from "../core/format.ts";
import type { ConnectionView, NewKey } from "../core/webKeys.ts";
import {
  agentApi,
  loadDataTypes,
  loadRows,
  openSettings,
  showAutomation,
  toast,
  toastUndo,
  useStore,
} from "../store.ts";
import { touchError } from "./AutomationRuns.tsx";
import { ConnectionForm } from "./ConnectionForm.tsx";
import { Loading } from "./Disclosure.tsx";
import { LoadFailed } from "./LoadFailed.tsx";
import { Sure } from "./Sure.tsx";
import { beforeIsNull, useRead } from "./useRead.ts";
import { keyLacks, keyRefused, WebKeyFields } from "./WebKeyFields.tsx";

const client = automationsClient(agentApi);
/** What is still on its way is asked again this often. */
const UNDER_WAY_MS = 2_500;

export function ConnectionSettings() {
  const t = useStore((s) => s.t);
  const { value, setValue, failed, again } = useRead(() => beforeIsNull(agentApi.webs()));
  useConnecting((h) => h.now);
  useEffect(() => {
    // What a failure names of his tables is said by its name.
    void loadDataTypes();
  }, []);
  const [open, setOpen] = useState(false);
  /** Which opened the form that closed last: the focus goes back there. */
  const [last, setLast] = useState<string | null>(null);
  const [key, setKey] = useState<string | null>(null);
  const kept = value?.kept;
  const reading = !open && !!kept?.connections.some((c) => underWay(c));
  useEffect(() => {
    if (!reading) return;
    const timer = setInterval(() => void again(), UNDER_WAY_MS);
    return () => clearInterval(timer);
  }, [reading]);
  if (failed) return <LoadFailed failed={failed} again={again} />;
  if (value === undefined) return <Loading />;
  if (!value || !kept) return <p className="muted small">{t("mail.error.personal-device-only")}</p>;
  const keysNow = (keys: WebKeyInfo[]) => setValue({ ...value, kept: { ...kept, keys } });

  if (open && connectingNow())
    return (
      <ConnectionForm
        keys={kept.keys}
        keysNow={keysNow}
        on={value.on}
        close={(changed) => {
          setOpen(false);
          void again();
          if (changed) void loadRows(SYS.automations.id).catch(() => undefined);
        }}
      />
    );
  const start = () => {
    setLast("");
    // What was left half written is there again.
    if (!connectingNow()) begin();
    setOpen(true);
  };
  /** One that was never finished goes on in the form; any other opens in its editor. */
  const enter = async (c: ConnectionView) => {
    if (!c.published) {
      if (connectingNow()?.form.id === c.id) {
        setLast(c.id);
        return setOpen(true);
      }
      try {
        const [now, types] = await Promise.all([client.open(c.id), loadDataTypes()]);
        const form = formOf(now.automation, now, targets(types));
        if (form) {
          begin(form);
          setLast(c.id);
          return setOpen(true);
        }
      } catch (e) {
        return toast(touchError(t, e));
      }
    }
    openSettings(false);
    showAutomation(c.id);
  };
  return (
    <>
      <p className="muted small setting-note">{t("connections.help")}</p>
      {!value.on && (
        <p className="setting-note">
          {t("connections.off")}{" "}
          <button type="button" className="link-btn" onClick={() => openSettings(true, "ai")}>
            {t("connections.off.open")}
          </button>
        </p>
      )}
      {kept.connections.map((c) => (
        <Connection
          key={c.id}
          c={c}
          back={last === c.id}
          enter={() => enter(c)}
          changeKey={
            c.last?.why?.code === "web.key" && c.keys[0] ? () => setKey(c.keys[0] ?? null) : null
          }
          again={again}
        />
      ))}
      <button
        type="button"
        className="btn situation-new"
        // biome-ignore lint/a11y/noAutofocus: back from its own form
        autoFocus={last === ""}
        onClick={start}
      >
        {t("connections.new")}
      </button>
      <Keys value={value} set={setValue} open={key} setOpen={setKey} />
    </>
  );
}

const underWay = (c: ConnectionView) => c.last?.state === "queued" || c.last?.state === "running";

function Connection({
  c,
  back,
  enter,
  changeKey,
  again,
}: {
  c: ConnectionView;
  back: boolean;
  enter: () => Promise<void>;
  /** Offered when its web did not take the key (IN-40). */
  changeKey: (() => void) | null;
  again: () => Promise<void>;
}) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const types = useStore((s) => s.dataTypes);
  const [asked, setAsked] = useState(false);
  const [busy, setBusy] = useState(false);
  const turn = async (on: boolean) => {
    setBusy(true);
    try {
      const r = await client.setEnabled(c.id, on);
      if (isRefused(r)) toast(refusedWords(t, r.refused));
    } catch (e) {
      toast(touchError(t, e));
    }
    await again();
    setBusy(false);
  };
  const remove = async () => {
    try {
      await client.remove(c.id);
    } catch (e) {
      return toast(touchError(t, e));
    }
    if (connectingNow()?.form.id === c.id) leave();
    await again();
    toastUndo(
      t("connections.removed", { name: c.name }),
      () =>
        void client
          .restore(c.id)
          .then(again)
          .catch((e) => toast(touchError(t, e))),
    );
  };
  const { text, bad } = stateWords(c, t, lang, saidNames(types));
  return (
    <div className="setting connection">
      <div className="setting-label">
        <span>{c.name}</span>
        <span className="muted small">{c.hosts.join(", ")}</span>
        <span className={bad ? "small bank-ends" : "muted small"}>{text}</span>
      </div>
      <div className="setting-control with-gap situation-acts">
        {changeKey && (
          <button type="button" className="btn" onClick={changeKey}>
            {t("connections.changeKey")}
          </button>
        )}
        <button
          type="button"
          className="btn"
          aria-label={`${t(c.published ? "connections.open" : "connections.goOn")}: ${c.name}`}
          // biome-ignore lint/a11y/noAutofocus: back from its own form
          autoFocus={back}
          onClick={() => void enter()}
        >
          {t(c.published ? "connections.open" : "connections.goOn")}
        </button>
        <Sure
          asked={asked}
          setAsked={setAsked}
          label={t("connections.keys.remove")}
          sure={t("connections.remove.sure")}
          of={c.name}
          onSure={remove}
        />
        {c.published && (
          <input
            type="checkbox"
            className="switch"
            data-boni-action="automations.enable"
            aria-label={t("connections.on", { name: c.name })}
            checked={c.enabled}
            disabled={busy}
            onChange={(e) => void turn(e.target.checked)}
          />
        )}
      </div>
    </div>
  );
}

function stateWords(
  c: ConnectionView,
  t: ReturnType<typeof useStore.getState>["t"],
  lang: "es" | "en",
  names: SaidNames,
): { text: string; bad: boolean } {
  if (!c.published) return { text: t("connections.unfinished"), bad: false };
  if (underWay(c)) return { text: t("connections.reading"), bad: false };
  const { last } = c;
  const off = c.enabled ? "" : `${t("connections.isOff")} · `;
  if (!last)
    return { text: c.enabled ? t("connections.never") : t("connections.isOff"), bad: false };
  const when = whenWords(t, lang, deviceZone(), last.at, Date.now());
  const fine = last.state === "done" || last.state === "cancelled" || last.state === "waiting";
  if (fine) return { text: `${off}${t("connections.read", { when })}`, bad: false };
  const why = last.why && said(t, "failure", last.why as never, localeOf(lang), names);
  return {
    text: `${off}${why ? t("connections.failedWhy", { when, why }) : t("connections.failed", { when })}`,
    bad: true,
  };
}

// ---------------------------------------------------------------- «Claves»

function Keys({
  value,
  set,
  open,
  setOpen,
}: {
  value: WebsState;
  set: (v: WebsState) => void;
  /** The one being changed. */
  open: string | null;
  setOpen: (id: string | null) => void;
}) {
  const t = useStore((s) => s.t);
  const [asked, setAsked] = useState<string | null>(null);
  const { keys, connections } = value.kept ?? { keys: [], connections: [] };
  const users = (id: string) => connections.filter((c) => c.keys.includes(id)).map((c) => c.name);
  const refused = (e: unknown) => {
    const known = e instanceof ApiError ? keyRefused(e.code) : null;
    toast(known ? t(known) : touchError(t, e));
  };
  const keep = async (k: WebKeyInfo, now: NewKey) => {
    try {
      set(
        await agentApi.keepWebKey(k.id, {
          name: now.name.trim(),
          site: k.site,
          header: now.header.trim(),
          bearer: now.bearer,
          ...(now.key ? { key: now.key.trim() } : {}),
        }),
      );
      toast(t("connections.keys.kept"));
      setOpen(null);
    } catch (e) {
      refused(e);
    }
  };
  const forget = async (id: string) => {
    try {
      set(await agentApi.forgetWebKey(id));
      toast(t("connections.keys.removed"));
    } catch (e) {
      refused(e);
    }
  };
  if (!keys.length) return null;
  return (
    <section className="connection-keys" aria-label={t("connections.keys")}>
      <h4>{t("connections.keys")}</h4>
      <p className="muted small setting-note">{t("connections.keys.help")}</p>
      {keys.map((k) => {
        const used = users(k.id);
        const names = used.map((n) => `«${n}»`).join(", ");
        if (open === k.id)
          return <KeyForm key={k.id} k={k} keep={(n) => keep(k, n)} close={() => setOpen(null)} />;
        return (
          <div key={k.id} className="setting">
            <div className="setting-label">
              <span>{k.name}</span>
              <span className="muted small">{k.site}</span>
              <span className="muted small" role={asked === k.id ? "status" : undefined}>
                {used.length === 0
                  ? t("connections.keys.unused")
                  : t(asked === k.id ? "connections.keys.remove.lost" : "connections.keys.used", {
                      names,
                    })}
              </span>
            </div>
            <div className="setting-control with-gap situation-acts">
              <button
                type="button"
                className="btn"
                aria-label={`${t("connections.keys.change")}: ${k.name}`}
                onClick={() => setOpen(k.id)}
              >
                {t("connections.keys.change")}
              </button>
              <Sure
                asked={asked === k.id}
                setAsked={(on) => setAsked(on ? k.id : null)}
                label={t("connections.keys.remove")}
                sure={t("connections.keys.remove.sure")}
                of={k.name}
                onSure={() => forget(k.id)}
              />
            </div>
          </div>
        );
      })}
    </section>
  );
}

/** A key that is there, changed: its site never is, as it was given to that one. */
function KeyForm({
  k,
  keep,
  close,
}: {
  k: WebKeyInfo;
  keep: (now: NewKey) => Promise<void>;
  close: () => void;
}) {
  const t = useStore((s) => s.t);
  const [now, setNow] = useState<NewKey>({ ...freshKey(), ...k, key: "" });
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="connection-form connection-key"
      aria-label={`${t("connections.keys.change")}: ${k.name}`}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || e.defaultPrevented) return;
        e.preventDefault();
        close();
      }}
      onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        void keep(now).finally(() => setBusy(false));
      }}
    >
      <label>
        <span>{t("connections.keys.name")}</span>
        <input
          className="input"
          aria-label={t("connections.keys.name")}
          value={now.name}
          maxLength={60}
          onChange={(e) => setNow({ ...now, name: e.target.value })}
        />
      </label>
      <WebKeyFields value={now} set={setNow} site={k.site} kept focus />
      <div className="connection-foot">
        <button type="button" className="btn" onClick={close}>
          {t("connections.cancel")}
        </button>
        <button
          type="submit"
          className="btn primary"
          disabled={busy || !now.name.trim() || keyLacks(now, true) !== null}
        >
          {t("connections.keys.keep")}
        </button>
      </div>
    </form>
  );
}
