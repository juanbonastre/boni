/**
 * Ajustes › Cuenta › «Dispositivos» (D-137): who has a session on the account now, and «Cerrar sesión» for any but this
 * one, such as a phone that was lost. The server decides who may (a personal device, on its own account).
 */
import { useEffect, useRef, useState } from "react";
import { inAccount } from "../core/account.ts";
import type { SignedInDevice } from "../core/agent.ts";
import { ApiError } from "../core/api.ts";
import { localeOf, moment } from "../core/format.ts";
import { failedOf } from "../core/notLoaded.ts";
import { agentApi, toast, useStore } from "../store.ts";
import { Loading } from "./Disclosure.tsx";
import { LoadFailed, whyNotLoaded } from "./LoadFailed.tsx";
import { Sure } from "./Sure.tsx";
import { beforeIsNull, useRead } from "./useRead.ts";

/** `null` where there is no such list: a server of before, or a device that is not only his. */
const read = () =>
  beforeIsNull(agentApi.devices()).catch((e: unknown) => {
    if (e instanceof ApiError && e.status === 403) return null;
    throw e;
  });

export function Devices() {
  const t = useStore((s) => s.t);
  const { value, setValue, failed, again } = useRead(read);
  const title = useRef<HTMLHeadingElement>(null);
  /** A row that goes takes the focus with it: it is given to the list's name, not lost. */
  const [gone, setGone] = useState(0);
  useEffect(() => {
    if (gone && !title.current?.closest("[role=dialog]")?.contains(document.activeElement))
      title.current?.focus();
  }, [gone]);
  /** The last thing asked: an earlier answer that comes after it would bring back one closed since. */
  const asked = useRef(0);
  if (value === null) return null;
  const close = async (d: SignedInDevice) => {
    const mine = ++asked.current;
    const { serverUrl, user } = useStore.getState().settings;
    const show = (now: SignedInDevice[]) => void (mine === asked.current && setValue(now));
    /** Said also with Ajustes closed, but never to another account, nor to nobody (A-61). */
    const say = (text: string) => {
      const s = useStore.getState().settings;
      if (inAccount(s) && s.serverUrl === serverUrl && s.user === user) toast(text);
    };
    try {
      show(await agentApi.closeDevice(d.id));
      say(t("devices.closed", { name: d.name }));
    } catch (e) {
      const why = failedOf(e);
      say(why.why === "error" ? t("devices.failed") : whyNotLoaded(t, why));
      // One whose answer was lost may be closed: the server is asked who is in.
      const now = await read().catch(() => undefined);
      if (now) show(now);
    }
    setGone((n) => n + 1);
  };
  return (
    <section className="devices" aria-labelledby="devices-title">
      <h4 id="devices-title" ref={title} tabIndex={-1}>
        {t("devices.title")}
      </h4>
      {failed ? (
        <LoadFailed failed={failed} again={again} />
      ) : value === undefined ? (
        <Loading />
      ) : (
        <ul>
          {value.map((d) => (
            <Device key={`${d.id} ${d.here}`} d={d} close={() => close(d)} />
          ))}
        </ul>
      )}
    </section>
  );
}

function Device({ d, close }: { d: SignedInDevice; close: () => Promise<void> }) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const [asked, setAsked] = useState(false);
  // A phone gives both apps its one name: they are one row, and closing it signs out the two.
  const apps = new Intl.ListFormat(localeOf(lang), { type: "conjunction" }).format(
    d.apps.map((a) => t(`devices.app.${a}`)),
  );
  const about = [
    d.assistant && t("devices.assistant"),
    apps,
    ...(d.here
      ? [t("devices.here")]
      : [
          d.sessions > 1 && t("devices.sessions", { n: d.sessions }),
          t("devices.seen", { when: moment(d.lastSeen, localeOf(lang)) }),
        ]),
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <li className="setting">
      <div className="setting-label">
        <span>{d.name}</span>
        <span className="muted small">{about}</span>
      </div>
      {!d.here && (
        <div className="setting-control">
          <Sure
            asked={asked}
            setAsked={setAsked}
            label={t("account.logout")}
            sure={t("devices.sure")}
            of={d.name}
            onSure={close}
          />
          {/* The room of the question, kept from the start: a row that changed height would move the next one from under
              the finger that presses it, and that press would be lost. */}
          <span className="btn small room" aria-hidden="true">
            {t("devices.sure")}
          </span>
        </div>
      )}
    </li>
  );
}
