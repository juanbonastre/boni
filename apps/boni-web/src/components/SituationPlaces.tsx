/**
 * «Sitios» (Ajustes › «Situaciones», docs/situaciones.md §8, D-179): the places he gave a name to, for his situations and
 * for «Dónde has estado». One is added by being there, on the phone; its name is changed and it is forgotten anywhere.
 */
import { useEffect, useRef, useState } from "react";
import { ApiError } from "../core/api.ts";
import { failedOf } from "../core/notLoaded.ts";
import type { NamedPlace, NamedPlaces } from "../core/situations.ts";
import { host } from "../host.ts";
import type { T } from "../i18n.ts";
import { agentApi, toast, useStore } from "../store.ts";
import { Disclosure } from "./Disclosure.tsx";
import { whyNotLoaded } from "./LoadFailed.tsx";
import { Sure } from "./Sure.tsx";

export const PLACE_NAME_MOST = 60;
/** Known no better than this, where he is would not tell one place from the next. */
const SURE_M = 100;
const REFUSED = ["taken", "near", "full"] as const;

/** Why a change of his places was refused, in words. */
function refused(t: T, e: unknown): string {
  const known = e instanceof ApiError && REFUSED.find((c) => c === e.code);
  if (known) return t(`places.${known}`);
  if (e instanceof ApiError && e.status === 404) return t("situations.gone");
  const why = failedOf(e);
  return why.why === "error" ? t("decisions.failed") : whyNotLoaded(t, why);
}

export function PlaceList(p: {
  places: NamedPlace[];
  set: (places: NamedPlace[]) => void;
  /** Read again: one of them was gone already. */
  again: () => void;
  /** A sign was of one that is forgotten now: the situations are read again. */
  forgotten: () => void;
}) {
  const t = useStore((s) => s.t);
  const [asked, setAsked] = useState<string | null>(null);
  const [naming, setNaming] = useState<string | null>(null);
  // Its name kept or left, he is where he was.
  const from = useRef<string | null>(null);
  const back = (id: string) => (button: HTMLButtonElement | null) => {
    if (!button || from.current !== id) return;
    from.current = null;
    button.focus();
  };
  const ask = async (what: Promise<NamedPlaces>) => {
    try {
      p.set((await what).places);
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) p.again();
      toast(refused(t, e));
      return false;
    }
  };
  return (
    <Disclosure
      title={t("places.title")}
      summary={p.places.map((x) => x.name).join(", ") || t("places.none")}
    >
      <p className="muted small setting-note">{t("places.help")}</p>
      {p.places.map((x) => (
        <section className="setting" key={x.id} aria-label={x.name}>
          {naming === x.id ? (
            <NameBox
              name={x.name}
              label={t("places.name")}
              save={(name) => ask(agentApi.renamePlace(x.id, name))}
              close={() => {
                from.current = x.id;
                setNaming(null);
              }}
            />
          ) : (
            <>
              <div className="setting-label">
                <span>{x.name}</span>
                {asked === x.id && (
                  <span className="muted small" role="status">
                    {t(x.used ? "places.forget.used" : "places.forget.help")}
                  </span>
                )}
              </div>
              <div className="setting-control with-gap">
                <button
                  ref={back(x.id)}
                  type="button"
                  className="btn ghost small"
                  onClick={() => setNaming(x.id)}
                >
                  {t("places.rename")}
                </button>
                <Sure
                  asked={asked === x.id}
                  setAsked={(on) => setAsked(on ? x.id : null)}
                  label={t("places.forget")}
                  sure={t("places.forget.sure")}
                  of={x.name}
                  onSure={async () => {
                    if (await ask(agentApi.forgetPlace(x.id))) p.forgotten();
                  }}
                />
              </div>
            </>
          )}
        </section>
      ))}
      <NewPlace made={(all) => p.set(all.places)} />
    </Disclosure>
  );
}

/** «Estoy aquí»: where the phone is now, by the name he gives it. On a computer, where that is done. */
export function NewPlace(p: { made: (all: NamedPlaces) => void }) {
  const t = useStore((s) => s.t);
  const [at, setAt] = useState<{ lat: number; lon: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [denied, setDenied] = useState(false);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const { places } = host;
  if (!places) return <p className="muted small setting-note">{t("places.phone")}</p>;
  const look = async () => {
    setBusy(true);
    const got = await places.here().catch(() => null);
    const allowed = got ? "always" : (await places.state().catch(() => null))?.allowed;
    if (!live.current) return;
    setBusy(false);
    setDenied(allowed === "no");
    if (got && (got.accuracy === null || got.accuracy <= SURE_M))
      setAt({ lat: got.lat, lon: got.lon });
    else if (allowed !== "no") toast(t("places.unsure"));
  };
  if (at)
    return (
      <NameBox
        name=""
        label={t("places.new.name")}
        save={async (name) => {
          try {
            p.made(await agentApi.addPlace({ name, ...at }));
            return true;
          } catch (e) {
            toast(refused(t, e));
            return false;
          }
        }}
        close={() => setAt(null)}
      />
    );
  return (
    <div className="situation-form">
      {denied && (
        <p className="muted small" role="status">
          {t("places.denied")}
        </p>
      )}
      <div className="with-gap">
        <button type="button" className="btn" disabled={busy} onClick={() => void look()}>
          {t(busy ? "places.looking" : "places.here")}
        </button>
        {denied && (
          <button type="button" className="btn" onClick={() => host.recorder?.openPermissions()}>
            {t("phoneNotices.allow")}
          </button>
        )}
      </div>
    </div>
  );
}

/** A name written where it stands, which may be inside another form: Enter keeps it, Esc leaves it. */
function NameBox(p: {
  name: string;
  label: string;
  save: (name: string) => Promise<boolean>;
  close: () => void;
}) {
  const t = useStore((s) => s.t);
  const [name, setName] = useState(p.name);
  const [busy, setBusy] = useState(false);
  const ready = !!name.trim() && !busy;
  const save = async () => {
    if (!ready) return;
    if (name.trim() === p.name) return p.close();
    setBusy(true);
    const done = await p.save(name.trim());
    setBusy(false);
    if (done) p.close();
  };
  return (
    <div className="situation-form place-name">
      <label>
        <span>{p.label}</span>
        <input
          className="input"
          // biome-ignore lint/a11y/noAutofocus: what opened it gives its place to it
          autoFocus
          value={name}
          maxLength={PLACE_NAME_MOST}
          placeholder={t("places.name.example")}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" && e.key !== "Escape") return;
            e.preventDefault();
            e.stopPropagation();
            if (e.key === "Enter") void save();
            else p.close();
          }}
        />
      </label>
      <div className="situation-form-foot">
        <button type="button" className="btn" onClick={p.close}>
          {t("situations.cancel")}
        </button>
        <button type="button" className="btn primary" disabled={!ready} onClick={() => void save()}>
          {t("situations.save")}
        </button>
      </div>
    </div>
  );
}
