/**
 * Ajustes › «Situaciones» (docs/llamadas.md §12, D-127): what he does, by the name he gives it («En el coche»), and what
 * tells Boni that it begins and ends: today, this phone joining a Bluetooth device that he chooses here. Which device it
 * is stays on that phone (`host.signs`); the server has the name, whether it goes on, and since when.
 */
import { useEffect, useState } from "react";
import { loadPageLinks } from "../automations/pagePress.ts";
import type { SituationView } from "../core/agent.ts";
import { ApiError } from "../core/api.ts";
import { localeOf, moment } from "../core/format.ts";
import { failedOf } from "../core/notLoaded.ts";
import { type BluetoothDevice, type BluetoothSigns, host } from "../host.ts";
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
  const close = () => {
    setLast(open);
    setOpen(null);
  };
  useEffect(() => {
    let live = true;
    // Again when Boni comes back to the front: the permission or the Bluetooth may have changed meanwhile.
    const read = () => {
      if (document.visibilityState !== "visible") return;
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
  if (failed) return <LoadFailed failed={failed} again={again} />;
  if (value === undefined) return <Loading />;
  if (value === null) return <p className="muted">{t("situations.old")}</p>;

  /** Shown as the server has them after; what it refuses is said, and null given. */
  const ask = async <V extends { situations: SituationView[] }>(asked: Promise<V>) => {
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
    }
  };
  /** The devices of a sign are written on the phone only once the server has it. */
  const save = async (of: SituationView | null, name: string, devices: string[] | null) => {
    let s = of;
    if (!s) {
      const got = await ask(agentApi.addSituation(name));
      s = got?.situations.find((x) => x.id === got.made) ?? null;
    } else if (name !== s.name || (devices && !s.signs.some((x) => x.here))) {
      const change = {
        ...(name !== s.name ? { name } : {}),
        ...(devices ? { here: true as const } : {}),
      };
      const got = await ask(agentApi.changeSituation(s.id, change));
      s = got?.situations.find((x) => x.id === of?.id) ?? null;
    }
    const sign = s?.signs.find((x) => x.here);
    if (!s) return;
    if (devices && sign && host.signs) {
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
            remove={() => remove(s)}
          />
        ),
      )}
      {open === "" ? (
        <SituationForm of={null} save={save} close={close} />
      ) : host.signs ? (
        <button
          type="button"
          className="btn situation-new"
          // biome-ignore lint/a11y/noAutofocus: back from its own form
          autoFocus={last === ""}
          onClick={() => setOpen("")}
        >
          {t("situations.new")}
        </button>
      ) : (
        <p className="muted small situation-new">{t("situations.fromPhone")}</p>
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
  remove: () => Promise<void>;
}) {
  const { s, phone } = p;
  const t = useStore((x) => x.t);
  const lang = useStore((x) => x.settings.language);
  const [asked, setAsked] = useState(false);
  const sign = s.signs[0];
  const names = sign && phone ? phone.names[sign.id] : undefined;
  /** What stops it from being told, first of all. */
  const lacks = !sign?.here
    ? sign && !sign.reached && t("situations.unreached", { device: sign.device })
    : phone && !phone.allowed
      ? t("situations.denied")
      : phone && !names?.length && t("situations.noDevice");
  const now =
    s.on === null
      ? t("situations.unknown")
      : t(s.on ? "situations.on" : "situations.off", {
          when: moment(s.since ?? 0, localeOf(lang)),
        });
  return (
    <section className="situation" aria-label={s.name}>
      <div className="setting">
        <div className="setting-label">
          <span>{s.name}</span>
          <span className="muted small">
            {sign?.here
              ? names?.length
                ? t("situations.joins", { names: names.join(", ") })
                : ""
              : t("situations.told", { device: sign?.device ?? "" })}
          </span>
          {lacks ? (
            <span className="small bank-ends" role="status">
              {lacks}
            </span>
          ) : (
            <span className="muted small">{now}</span>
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
    </section>
  );
}

/** A name and, on a phone, the devices whose joining begins it. Elsewhere only its name can be changed. */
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
  const ready = !!name.trim() && !busy && (chosen && !lacks ? chosen.length > 0 : !!p.of);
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
      {host.signs && (
        <fieldset>
          <legend>{t("situations.sign")}</legend>
          {!list || lacks ? (
            <>
              <p className="muted small" role={lacks ? "status" : undefined}>
                {t(lacks ?? "situations.sign.help")}
              </p>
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
