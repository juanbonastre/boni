/**
 * «Llamadas» (Ajustes › Avisos, docs/llamadas.md, D-127): whether Boni may ring this phone to ask what an automation
 * asks by call, between which hours and how often; what the phone still needs for it, and one to try. It is turned on only
 * from the phone that rings; from any other device it is seen, changed and turned off.
 */
import { useEffect, useState } from "react";
import type { CallSettings as Calls, CallsChange } from "../core/agent.ts";
import { ApiError } from "../core/api.ts";
import { deviceZone } from "../core/clock.ts";
import { type CallsPhone, host } from "../host.ts";
import { agentApi, toast, useStore } from "../store.ts";
import { CallTrialList } from "./CallTrialList.tsx";
import { Loading } from "./Disclosure.tsx";
import { LoadFailed } from "./LoadFailed.tsx";
import { Switch } from "./Switch.tsx";
import { useKept } from "./useKept.ts";
import { useRead } from "./useRead.ts";

/** Every hour of the day; another one, set elsewhere, is listed as it is. */
const HOURS = Array.from({ length: 24 }, (_, i) => `${String(i).padStart(2, "0")}:00`);
const PER_DAY = [1, 2, 3, 4, 5];
/** Between one and the next, in minutes: the server takes these. */
const GAPS = [30, 60, 120, 180];
/** Why the phone would not ring now, as it says it. */
const WHY = ["silent", "in-call", "no-microphone", "no-voices", "no-screen"] as const;

export function CallSettings() {
  return (
    <>
      <Calling />
      {/* They are this phone's: there with no network, and with a server that does not call. */}
      {host.calls?.trials && <CallTrialList of={host.calls.trials} />}
    </>
  );
}

function Calling() {
  const t = useStore((s) => s.t);
  const { value, failed, again, change } = useKept<Calls, CallsChange>(agentApi.calls, (e) =>
    e instanceof ApiError && e.code === "no-phone" ? t("calls.noPhone") : null,
  );
  if (failed) return <LoadFailed failed={failed} again={again} />;
  if (value === undefined) return <Loading />;
  // A server from before does not call: there is nothing to say of it.
  if (value === null) return null;
  const set = (what: CallsChange) => {
    // Turned on, it is this device that rings: until the server says so, nothing is said of the one before.
    const mine = what.on ? { here: true, reached: true } : {};
    void change(what, { ...value, ...what, ...mine });
  };
  const rings = value.on && value.here && !!host.calls;
  /** This one can ring: the app can, and its notices reach it. */
  const could = !!host.calls && value.could;
  const turn = async (on: boolean) => {
    if (on) void host.calls?.ready();
    set(on ? { on: true } : { on: false });
  };
  const elsewhere = value.zone && value.zone !== deviceZone();
  return (
    <>
      <Switch
        name={t("calls.title")}
        help={t(host.calls && !could && !value.on ? "calls.noPhone" : "calls.help")}
        on={value.on}
        disabled={!value.on && !could}
        turn={(on) => void turn(on)}
      />
      {!value.on && !host.calls && (
        <p className="muted small setting-note">{t("calls.fromPhone")}</p>
      )}
      {value.on && !value.here && (
        <div className="setting">
          <div className="setting-label">
            <span role="status">
              {t(value.reached ? "calls.rings" : "calls.unreached", { device: value.device ?? "" })}
            </span>
          </div>
          {could && (
            <div className="setting-control">
              <button type="button" className="btn" onClick={() => void turn(true)}>
                {t("calls.here")}
              </button>
            </div>
          )}
        </div>
      )}
      {rings && <PhoneNeeds />}
      {value.on && (
        <>
          <div className="setting">
            <div className="setting-label">
              <span>{t("calls.hours")}</span>
              {elsewhere && (
                <span className="muted small">{t("leftNotice.zone", { zone: value.zone })}</span>
              )}
            </div>
            <div className="setting-control with-gap">
              <Pick
                name={t("calls.from")}
                value={value.from}
                of={listed(HOURS, value.from).filter((h) => h < value.to)}
                pick={(from) => set({ from })}
              />
              <Pick
                name={t("calls.to")}
                value={value.to}
                of={listed(HOURS, value.to).filter((h) => h > value.from)}
                pick={(to) => set({ to })}
              />
            </div>
          </div>
          <Row name={t("calls.perDay")}>
            <Pick
              name={t("calls.perDay")}
              value={value.perDay}
              of={PER_DAY}
              pick={(perDay) => set({ perDay })}
            />
          </Row>
          <Row name={t("calls.gap")}>
            <Pick
              name={t("calls.gap")}
              value={value.gapMin}
              of={GAPS}
              word={(m) => (m < 60 ? t("calls.min", { n: m }) : t("calls.hour", { n: m / 60 }))}
              pick={(gapMin) => set({ gapMin })}
            />
          </Row>
        </>
      )}
    </>
  );
}

const listed = (all: readonly string[], one: string) => [...new Set([...all, one])].sort();

function Row(p: { name: string; children: React.ReactNode }) {
  return (
    <div className="setting">
      <div className="setting-label">
        <span>{p.name}</span>
      </div>
      <div className="setting-control">{p.children}</div>
    </div>
  );
}

function Pick<V extends string | number>(p: {
  name: string;
  value: V;
  of: readonly V[];
  word?: (v: V) => string;
  pick: (v: V) => void;
}) {
  return (
    <select
      className="input auto-width"
      aria-label={p.name}
      value={String(p.value)}
      onChange={(e) => {
        const v = p.of.find((x) => String(x) === e.target.value);
        if (v !== undefined) p.pick(v);
      }}
    >
      {p.of.map((v) => (
        <option key={v} value={String(v)}>
          {p.word?.(v) ?? v}
        </option>
      ))}
    </select>
  );
}

/** What this phone still needs to ring, one thing at a time, and one to try how it goes. */
function PhoneNeeds() {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const [phone, setPhone] = useState<CallsPhone | null>(null);
  /** The phone did not say how it is. */
  const [lost, setLost] = useState(false);
  /** How much of the voices has come, while they come. */
  const [getting, setGetting] = useState<number | null>(null);
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    let live = true;
    // Again when Boni comes back to the front, from the phone's own question or its settings.
    const read = () => {
      if (document.visibilityState !== "visible") return;
      void host.calls?.state().then(
        (s) => {
          if (!live) return;
          setPhone(s);
          setLost(false);
        },
        () => live && setLost(true),
      );
    };
    read();
    document.addEventListener("visibilitychange", read);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", read);
    };
  }, [asked]);
  const needs = !phone
    ? null
    : !phone.allowed
      ? "allowed"
      : !phone.seen
        ? "seen"
        : !phone.voices
          ? "voices"
          : !phone.screen
            ? "screen"
            : null;
  const get = async () => {
    setGetting(0);
    // One after the other: together they would share the network and take the same.
    const all = [host.voice, host.speech].flatMap((x) => (x ? [x] : []));
    const at = await Promise.all(all.map((x) => x.state())).catch(() => null);
    let got: string = at ? "ready" : "error";
    const total = at?.reduce((sum, x) => sum + x.bytes, 0) ?? 0;
    let before = 0;
    for (const [i, x] of all.entries()) {
      if (got !== "ready") break;
      if (!at?.[i]?.ready) {
        got = await x
          .get((have) => setGetting(Math.floor(((before + have) / Math.max(total, 1)) * 100)))
          .catch(() => "error");
      }
      before += at?.[i]?.bytes ?? 0;
    }
    setGetting(null);
    if (got !== "ready" && got !== "cancelled") toast(t(`voice.problem.${got}`));
    setAsked((n) => n + 1);
  };
  const fix = () =>
    needs === "voices"
      ? void get()
      : needs === "screen"
        ? host.calls?.openScreen()
        : host.recorder?.openPermissions();
  const tryIt = async () => {
    const why = await host.calls?.try(lang).catch(() => "error");
    if (!why) return toast(t("calls.trying"));
    const known = WHY.find((w) => w === why);
    toast(known ? t(`calls.why.${known}`) : t("decisions.failed"));
  };
  return (
    <>
      {lost && (
        <div className="setting">
          <div className="setting-label">
            <span role="status">{t("calls.lost")}</span>
          </div>
          <div className="setting-control">
            <button type="button" className="btn" onClick={() => setAsked((n) => n + 1)}>
              {t("load.again")}
            </button>
          </div>
        </div>
      )}
      {needs && !lost && (
        <div className="setting">
          <div className="setting-label">
            <span role="status">{t(`calls.needs.${needs}`)}</span>
          </div>
          <div className="setting-control">
            {getting === null ? (
              <button type="button" className="btn" onClick={fix}>
                {t(needs === "voices" ? "voice.get" : "phoneNotices.allow")}
              </button>
            ) : (
              <span
                role="progressbar"
                aria-label={t("voice.get")}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={getting}
              >
                {getting} %
              </span>
            )}
          </div>
        </div>
      )}
      {/* Always there, under what is missing: pressed before that is mended, it says what it is. */}
      <div className="setting">
        <div className="setting-label">
          <span>{t("calls.try")}</span>
          <span className="muted small">{t("calls.try.help")}</span>
        </div>
        <div className="setting-control">
          <button type="button" className="btn" onClick={() => void tryIt()}>
            {t("calls.try.go")}
          </button>
        </div>
      </div>
    </>
  );
}

/** Under «Por dónde» of a step that calls: with the calls off, or a phone that no longer hears of them, he is told apart. */
export function CallsOff() {
  const t = useStore((s) => s.t);
  const { value } = useRead(agentApi.calls);
  if (!value || (value.on && value.reached)) return null;
  return (
    <p className="auto-param-cost">{t(value.on ? "calls.step.unreached" : "calls.step.off")}</p>
  );
}
