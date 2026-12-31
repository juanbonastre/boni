/**
 * Ajustes › «Situaciones» (docs/llamadas.md §12, D-127): what he does, by the name he gives it («En el coche»), and what
 * tells Boni that it begins and ends: this phone joining a Bluetooth device that he chooses here, or his own hand, which
 * wins over that («Empezar», «Acabar», «No es así»). Which device it is stays on that phone (`host.signs`); the server has
 * the name, whether it goes on, and since when.
 */
import { useEffect, useRef, useState } from "react";
import { loadPageLinks } from "../automations/pagePress.ts";
import type { SituationView } from "../core/agent.ts";
import { ApiError } from "../core/api.ts";
import { nextAt } from "../core/clock.ts";
import { localeOf, moment } from "../core/format.ts";
import { failedOf } from "../core/notLoaded.ts";
import { type BluetoothDevice, type BluetoothSigns, host } from "../host.ts";
import type { T } from "../i18n.ts";
import { agentApi, toast, useStore } from "../store.ts";
import { Loading } from "./Disclosure.tsx";
import { LoadFailed, whyNotLoaded } from "./LoadFailed.tsx";
import { Sure } from "./Sure.tsx";
import { beforeIsNull, useRead } from "./useRead.ts";

const NAME_MOST = 60;
const REFUSED = ["taken", "full", "personal-device-only"] as const;

export function SituationSettings() {
  const t = useStore((s) => s.t);
  const { value, setValue, failed, again } = useRead(() => beforeIsNull(agentApi.situations()));
  const [phone, setPhone] = useState<BluetoothSigns | null>(null);
  /** The one being written: an id, or "" for a new one. */
  const [open, setOpen] = useState<string | null>(null);
  /** The one whose form closed last: the focus goes back to what opened it. */
  const [last, setLast] = useState<string | null>(null);
  /** What was changed from here, counted as it is asked and as it is done: a read from before that is old. */
  const changes = useRef(0);
  /** What goes on may have changed meanwhile; what was seen stays if this does not get there. */
  const look = () => {
    const mine = changes.current;
    void agentApi.situations().then(
      (s) => mine === changes.current && setValue(s),
      () => undefined,
    );
  };
  const close = () => {
    setLast(open);
    setOpen(null);
  };
  useEffect(() => {
    let live = true;
    // Again when Boni comes back to the front: the permission or the Bluetooth may have changed meanwhile.
    const read = (e?: Event) => {
      if (document.visibilityState !== "visible") return;
      if (e) look();
      void host.signs?.state().then(
        (s) => live && setPhone(s),
        () => undefined,
      );
    };
    read();
    document.addEventListener("visibilitychange", read);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", read);
    };
  }, []);
  useEffect(() => {
    // One that ends at its hour is seen to end.
    const left = Math.min(...(value ?? []).map((s) => (s.on && s.until) || Infinity)) - Date.now();
    if (left <= 0 || left > 2 ** 31 - 2000) return;
    const timer = setTimeout(look, left + 2000);
    return () => clearTimeout(timer);
  }, [value]);
  if (failed) return <LoadFailed failed={failed} again={again} />;
  if (value === undefined) return <Loading />;
  if (value === null) return null;

  /** Shown as the server has them after; what it refuses is said, and null given. */
  const ask = async <V extends { situations: SituationView[] }>(asked: Promise<V>) => {
    changes.current++;
    try {
      const got = await asked;
      setValue(got.situations);
      void loadPageLinks();
      return got;
    } catch (e) {
      // Deleted meanwhile from another device: shown as they are now.
      const lost = e instanceof ApiError && e.status === 404;
      if (lost) void again();
      const known = e instanceof ApiError && REFUSED.find((c) => c === e.code);
      const why = failedOf(e);
      toast(
        known || lost
          ? t(`situations.${known || "gone"}`)
          : why.why === "error"
            ? t("decisions.failed")
            : whyNotLoaded(t, why),
      );
      return null;
    } finally {
      changes.current++;
    }
  };
  /** The devices of a sign are written on the phone only once the server has it. */
  const save = async (of: SituationView | null, name: string, devices: string[] | null) => {
    let s = of;
    if (!s) {
      const got = await ask(agentApi.addSituation(name, !devices?.length));
      s = got?.situations.find((x) => x.id === got.made) ?? null;
    } else if (name !== s.name || (devices?.length && !s.signs.some((x) => x.here))) {
      const change = {
        ...(name !== s.name ? { name } : {}),
        ...(devices?.length ? { here: true as const } : {}),
      };
      const got = await ask(agentApi.changeSituation(s.id, change));
      s = got?.situations.find((x) => x.id === of?.id) ?? null;
    }
    const sign = s?.signs.find((x) => x.here);
    if (!s) return;
    if (devices?.length && sign && host.signs) {
      const now = await host.signs.choose(sign.id, devices).catch(() => null);
      if (now) setPhone(now);
      else toast(t("decisions.failed"));
    }
    close();
  };
  const remove = async (s: SituationView) => {
    if (!(await ask(agentApi.removeSituation(s.id)))) return;
    for (const x of s.signs)
      if (x.here) await host.signs?.choose(x.id, []).then(setPhone, () => undefined);
  };
  return (
    <>
      <p className="muted small setting-note">{t("situations.help")}</p>
      {value.map((s) =>
        open === s.id ? (
          <SituationForm key={s.id} of={s} save={save} close={close} />
        ) : (
          <Situation
            key={s.id}
            s={s}
            phone={phone}
            back={last === s.id}
            change={() => setOpen(s.id)}
            say={async (now) => !!(await ask(agentApi.changeSituation(s.id, { now })))}
            remove={() => remove(s)}
          />
        ),
      )}
      {open === "" ? (
        <SituationForm of={null} save={save} close={close} />
      ) : (
        <button
          type="button"
          className="btn situation-new"
          // biome-ignore lint/a11y/noAutofocus: back from its own form
          autoFocus={last === ""}
          onClick={() => setOpen("")}
        >
          {t("situations.new")}
        </button>
      )}
    </>
  );
}

function Situation(p: {
  s: SituationView;
  phone: BluetoothSigns | null;
  /** Its form has just closed. */
  back: boolean;
  change: () => void;
  /** Whether the server took it. */
  say: (now: { on: boolean; until?: number }) => Promise<boolean>;
  remove: () => Promise<void>;
}) {
  const { s, phone } = p;
  const t = useStore((x) => x.t);
  const lang = useStore((x) => x.settings.language);
  const [asked, setAsked] = useState(false);
  const [starting, setStarting] = useState(false);
  /** Its beginning was left or told: the focus goes back to its button. */
  const [told, setTold] = useState(false);
  const [busy, setBusy] = useState(false);
  const sign = s.signs[0];
  const names = sign && phone ? phone.names[sign.id] : undefined;
  /** What stops it from being told, first of all. */
  const lacks = !sign?.here
    ? sign && !sign.reached && t("situations.unreached", { device: sign.device })
    : phone && !phone.allowed
      ? t("situations.denied")
      : phone && !names?.length && t("situations.noDevice");
  const at = (ms: number) => moment(ms, localeOf(lang));
  const now = nowWords(t, s, at);
  const say = async (what: { on: boolean; until?: number }) => {
    setBusy(true);
    const done = await p.say(what);
    setBusy(false);
    if (!done) return;
    setStarting(false);
    setTold(true);
  };
  return (
    <section className="situation" aria-label={s.name}>
      <div className="setting">
        <div className="setting-label">
          <span>{s.name}</span>
          <span className="muted small">
            {!sign
              ? t("situations.byHand")
              : !sign.here
                ? t("situations.told", { device: sign.device })
                : names?.length
                  ? t("situations.joins", { names: names.join(", ") })
                  : ""}
          </span>
          {lacks && (
            <span className="small bank-ends" role="status">
              {lacks}
            </span>
          )}
          {(!lacks || s.by === "hand") && (
            <span className="muted small" role="status">
              {now}
            </span>
          )}
          {s.starts.length > 0 && (
            <span className="muted small" role={asked ? "status" : undefined}>
              {t(asked ? "situations.starts.lost" : "situations.starts.these", {
                names: s.starts.map((x) => `«${x}»`).join(", "),
              })}
            </span>
          )}
        </div>
        <div className="setting-control with-gap">
          {sign?.here && phone && !phone.allowed && (
            <button type="button" className="btn" onClick={() => host.recorder?.openPermissions()}>
              {t("phoneNotices.allow")}
            </button>
          )}
          {!starting && (
            <button
              // Another button once it goes on: what was pressed twice does not end what it began.
              key={s.on ? "end" : "start"}
              type="button"
              className="btn"
              // biome-ignore lint/a11y/noAutofocus: back from what it opened
              autoFocus={told}
              // Once: later, he may be writing elsewhere as it changes.
              onFocus={() => setTold(false)}
              disabled={busy}
              onClick={() => (s.on ? void say({ on: false }) : setStarting(true))}
            >
              {t(
                !s.on
                  ? "situations.start"
                  : s.by === "sign"
                    ? "situations.notSo"
                    : "situations.end",
              )}
            </button>
          )}
          <button
            type="button"
            className="btn"
            // biome-ignore lint/a11y/noAutofocus: back from its own form
            autoFocus={p.back}
            onClick={p.change}
          >
            {t("situations.change")}
          </button>
          <Sure
            asked={asked}
            setAsked={setAsked}
            label={t("situations.remove")}
            sure={t("situations.remove.sure")}
            of={s.name}
            onSure={p.remove}
          />
        </div>
      </div>
      {starting && (
        <Start
          busy={busy}
          begin={(until) => void say({ on: true, ...(until ? { until } : {}) })}
          close={() => {
            setStarting(false);
            setTold(true);
          }}
        />
      )}
    </section>
  );
}

/** Whether it goes on, since when, and who says so. */
function nowWords(t: T, s: SituationView, at: (ms: number) => string): string {
  if (s.on === null) return t("situations.unknown");
  if (s.waits) return t("situations.off.waits");
  if (s.since === null) return t("situations.off.plain");
  const when = at(s.since);
  if (!s.on) return t("situations.off", { when });
  if (s.by !== "hand") return t("situations.on", { when });
  return s.until === null
    ? t("situations.on.hand", { when })
    : t("situations.on.until", { when, until: at(s.until) });
}

const UNTIL = ["open", "hour", "at"] as const;
/** «Empezar»: until when, before it begins. */
function Start(p: { busy: boolean; begin: (until: number | null) => void; close: () => void }) {
  const t = useStore((s) => s.t);
  const [until, setUntil] = useState<(typeof UNTIL)[number]>("open");
  const [time, setTime] = useState("");
  return (
    <form
      className="situation-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (p.busy || (until === "at" && !time)) return;
        p.begin(
          until === "open" ? null : until === "hour" ? Date.now() + 60 * 60_000 : nextAt(time),
        );
      }}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        p.close();
      }}
    >
      <label>
        <span>{t("situations.start.until")}</span>
        <select
          className="input"
          // biome-ignore lint/a11y/noAutofocus: what opened it gives its place to it
          autoFocus
          value={until}
          onChange={(e) => setUntil(UNTIL.find((x) => x === e.target.value) ?? "open")}
        >
          {UNTIL.map((x) => (
            <option key={x} value={x}>
              {t(`situations.start.${x}`)}
            </option>
          ))}
        </select>
      </label>
      {until === "at" && (
        <label>
          <span>{t("situations.start.time")}</span>
          <input
            type="time"
            className="input"
            value={time}
            onChange={(e) => setTime(e.target.value)}
          />
        </label>
      )}
      <div className="situation-form-foot">
        <button type="button" className="btn" onClick={p.close}>
          {t("situations.cancel")}
        </button>
        <button
          type="submit"
          className="btn primary"
          disabled={p.busy || (until === "at" && !time)}
        >
          {t("situations.start")}
        </button>
      </div>
    </form>
  );
}

/** A name and, on a phone, the devices whose joining begins it. With none, he begins it and ends it. */
function SituationForm(p: {
  of: SituationView | null;
  save: (of: SituationView | null, name: string, devices: string[] | null) => Promise<void>;
  close: () => void;
}) {
  const t = useStore((s) => s.t);
  const [name, setName] = useState(p.of?.name ?? "");
  const [list, setList] = useState<(BluetoothSigns & { paired: BluetoothDevice[] }) | null>(null);
  const [busy, setBusy] = useState(false);
  const sign = p.of?.signs.find((x) => x.here);
  /** Another device of his tells of it: choosing here, this one does from then on. */
  const other = sign ? undefined : p.of?.signs[0];
  const chosen = list?.paired.filter((d) => d.mine).map((d) => d.id) ?? null;
  const look = async () => {
    const got = await host.signs?.paired(sign?.id ?? null).catch(() => null);
    if (got) setList(got);
    else toast(t("decisions.failed"));
  };
  const lacks =
    list &&
    (!list.allowed
      ? "situations.denied"
      : !list.on
        ? "situations.dark"
        : !list.paired.length
          ? "situations.none"
          : null);
  // One that this phone notices already is left with a device at least.
  const ready = !!name.trim() && !busy && (!sign || !chosen || !!lacks || chosen.length > 0);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    await p.save(p.of, name.trim(), lacks ? null : chosen);
    setBusy(false);
  };
  return (
    <form
      className="situation-form"
      onSubmit={(e) => void submit(e)}
      // Esc leaves the form, as «Cancelar»; the next one closes Ajustes.
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        p.close();
      }}
    >
      <label>
        <span>{t("situations.name")}</span>
        <input
          className="input"
          // biome-ignore lint/a11y/noAutofocus: what opened the form gives its place to it
          autoFocus
          value={name}
          maxLength={NAME_MOST}
          placeholder={t("situations.name.example")}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      {!host.signs && !p.of && <p className="muted small">{t("situations.byHand.help")}</p>}
      {host.signs && (
        <fieldset>
          <legend>{t("situations.sign")}</legend>
          {!list || lacks ? (
            <>
              <p className="muted small" role={lacks ? "status" : undefined}>
                {t(lacks ?? "situations.sign.help")}
              </p>
              {!p.of?.signs.length && <p className="muted small">{t("situations.byHand.phone")}</p>}
              {lacks === "situations.denied" && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => host.recorder?.openPermissions()}
                >
                  {t("phoneNotices.allow")}
                </button>
              )}
              {other && (
                <p className="muted small">{t("situations.instead", { device: other.device })}</p>
              )}
              <button type="button" className="btn" onClick={() => void look()}>
                {t(lacks ? "situations.again" : "situations.choose")}
              </button>
            </>
          ) : (
            list.paired.map((d) => (
              <label key={d.id} className="situation-device">
                <input
                  type="checkbox"
                  checked={d.mine}
                  onChange={(e) =>
                    setList({
                      ...list,
                      paired: list.paired.map((x) =>
                        x.id === d.id ? { ...x, mine: e.target.checked } : x,
                      ),
                    })
                  }
                />
                <span>{d.name}</span>
              </label>
            ))
          )}
        </fieldset>
      )}
      <div className="situation-form-foot">
        <button type="button" className="btn" onClick={p.close}>
          {t("situations.cancel")}
        </button>
        <button type="submit" className="btn primary" disabled={!ready}>
          {t(p.of ? "situations.save" : "situations.create")}
        </button>
      </div>
    </form>
  );
}
