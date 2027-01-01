/**
 * Ajustes › «Bancos» (docs/bancos.md §7): the steps to let Boni read his banks, each bank with its accounts and how long
 * its consent lasts, and the movements that wait for him to say what they are.
 */
import { ExternalLink } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { ApiError } from "../core/api.ts";
import {
  appOf,
  type BankAccountView,
  type BankLineView,
  type BankOffered,
  type BanksView,
  type BankView,
  bankError,
  consents,
  daysLeft,
  monthBefore,
  parseBanks,
  parseOffered,
  returnAddress,
} from "../core/banks.ts";
import { today } from "../core/clock.ts";
import { dateFormat, day, dayOfInstant, localeOf, moment, money } from "../core/format.ts";
import { openUrl } from "../host.ts";
import { agentApi, askBoni, openCollection, openSettings, toast, useStore } from "../store.ts";
import { Disclosure, Loading } from "./Disclosure.tsx";
import { LoadFailed } from "./LoadFailed.tsx";
import { beforeIsNull, useRead } from "./useRead.ts";

const SITE = "https://enablebanking.com/cp/applications";
/** Boni's own page, for the two addresses its form asks for. */
const PAGE = "https://github.com/juanbonastre/boni";
/** Where Enable Banking has banks, in Europe: the names are the browser's. */
const COUNTRIES =
  "AT BE BG CY CZ DE DK EE ES FI FR GB GR HR HU IE IS IT LI LT LU LV MT NL NO PL PT RO SE SI SK".split(
    " ",
  );
/** How often it looks whether he came back from his bank, or whether a reading ended; and for how long. */
const LOOK_MS = 4000;
const LOOK_FOR_MS = 15 * 60_000;

type Act = (
  method: "POST" | "PUT" | "DELETE",
  path: string,
  body?: unknown,
) => Promise<Record<string, unknown> | null>;

export function BankSettings() {
  const t = useStore((s) => s.t);
  const { value, setValue, failed, again } = useRead(() =>
    beforeIsNull(agentApi.banks("GET", "").then(parseBanks)),
  );
  const [busy, setBusy] = useState(false);
  /** The bank he went to say yes at, with the consents there were: it looks for another until he is back. */
  const [gone, setGone] = useState<{ bank: string; had: string; at: number } | null>(null);
  /** «Cambiar la clave», pressed; and once left, the keyboard goes back to it. */
  const [another, setAnother] = useState(false);
  const back = useRef(false);
  const view = value ?? null;
  const looking = gone !== null || !!view?.reading;
  const now = useRef({ view, gone });
  now.current = { view, gone };

  useEffect(() => {
    if (!looking) return;
    const look = async () => {
      const v = await agentApi
        .banks("GET", "", undefined, true)
        .then(parseBanks)
        .catch(() => null);
      const g = now.current.gone;
      if (!v) return;
      if (g && consents(v) !== g.had) {
        setGone(null);
        toast(t("banks.connected", { bank: g.bank }));
      } else if (g && Date.now() - g.at > LOOK_FOR_MS) setGone(null);
      setValue(v);
    };
    const timer = setInterval(() => void look(), LOOK_MS);
    const back = () => void look();
    window.addEventListener("focus", back);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", back);
    };
  }, [looking]);

  if (failed) return <LoadFailed failed={failed} again={again} />;
  if (value === undefined) return <Loading />;
  if (view === null) return <p className="muted">{t("banks.old")}</p>;

  const act: Act = async (method, path, body) => {
    setBusy(true);
    try {
      const b = (await agentApi.banks(method, path, body)) as Record<string, unknown>;
      const v = parseBanks(b);
      if (v) setValue(v);
      return b;
    } catch (e) {
      const code = e instanceof ApiError ? e.code : "offline";
      toast(t(bankError(code)));
      // What he saw is no longer so: as it is now.
      if (code === "settled" || code === "not-found") await again();
      return null;
    } finally {
      setBusy(false);
    }
  };
  const go = async (bank: string, country: string) => {
    const language = useStore.getState().settings.language === "en" ? "en" : "es";
    const b = await act("POST", "/link", { bank, country, language });
    if (typeof b?.url !== "string") return;
    if ((await openUrl(b.url)) === "error") return toast(t("banks.error.failed"));
    setGone({ bank, had: consents(view), at: Date.now() });
  };

  if (!view.configured)
    return (
      <>
        <Register view={view} act={act} busy={busy} />
        <MoneyPlace view={view} act={act} busy={busy} />
        {/* With the statements he keeps, a month is closed with no bank connected. */}
        {view.closes && <CloseMonth />}
      </>
    );
  return (
    <>
      {gone && (
        <div className="setting" role="status">
          <div className="setting-label">
            <span>{t("banks.gone", { bank: gone.bank })}</span>
            <span className="muted small">{t("banks.gone.help")}</span>
          </div>
          <div className="setting-control">
            <button type="button" className="btn" onClick={() => setGone(null)}>
              {t("banks.gone.stop")}
            </button>
          </div>
        </div>
      )}
      {view.connections
        .flatMap((c) => c.accounts)
        .map(
          (a) =>
            a.on && a.called && <Called key={a.key} a={a} name={a.called} act={act} busy={busy} />,
        )}
      {view.connections.length > 0 && <WaitingLines view={view} act={act} busy={busy} />}
      <MoneyPlace view={view} act={act} busy={busy} />
      {view.closes && <CloseMonth />}
      {view.connections.map((c) => (
        <Bank key={c.id} c={c} act={act} busy={busy} renew={go} />
      ))}
      {view.connections.length > 0 ? (
        <>
          <div className="setting">
            <div className="setting-label">
              <span>{t("banks.read")}</span>
              <span className="muted small">{t("banks.read.help")}</span>
            </div>
            <div className="setting-control">
              <button
                type="button"
                className="btn"
                disabled={busy || view.reading}
                onClick={() => void act("POST", "/sync", {})}
              >
                {busy || view.reading ? t("banks.reading") : t("banks.readNow")}
              </button>
            </div>
          </div>
          <Disclosure title={t("banks.another")}>
            <Choose go={go} busy={busy} />
          </Disclosure>
        </>
      ) : (
        <>
          <p className="muted setting-note">{t("banks.choose.help")}</p>
          <Choose go={go} busy={busy} />
        </>
      )}
      <Disclosure title={t("banks.more")}>
        <Address address={view.redirect ?? ""} />
        <div className="setting">
          <div className="setting-label">
            <span>{t("banks.app")}</span>
            <span className="muted small">{t("banks.app.help")}</span>
          </div>
          <div className="setting-control with-gap">
            {!another && (
              <button
                type="button"
                className="btn"
                ref={(b) => {
                  if (b && back.current) b.focus();
                  if (b) back.current = false;
                }}
                onClick={() => setAnother(true)}
              >
                {t("banks.app.change")}
              </button>
            )}
            <Sure
              label={t("banks.app.remove")}
              sure={t("banks.app.sure")}
              busy={busy}
              run={async () => {
                const b = await act("DELETE", "/app");
                if (b?.revoked === false) toast(t("banks.notRevoked"));
              }}
            />
          </div>
        </div>
        {another && (
          <KeyForm
            address={view.redirect ?? ""}
            act={act}
            busy={busy}
            done={() => {
              back.current = true;
              setAnother(false);
            }}
          />
        )}
      </Disclosure>
    </>
  );
}

/** A button that asks once more, in its own place, before doing what is not taken back. */
function Sure({
  label,
  sure,
  busy,
  run,
}: {
  label: string;
  sure: string;
  busy: boolean;
  run: () => Promise<void>;
}) {
  const t = useStore((s) => s.t);
  const [asked, setAsked] = useState(false);
  /** The one pressed goes, and the keyboard stays where he was: on what takes its place. */
  const took = useRef(false);
  const place = (b: HTMLButtonElement | null) => {
    if (b && took.current) b.focus();
    if (b) took.current = false;
  };
  const ask = (yes: boolean) => {
    took.current = true;
    setAsked(yes);
  };
  if (!asked)
    return (
      <button
        key="ask"
        type="button"
        className="btn"
        ref={place}
        disabled={busy}
        onClick={() => ask(true)}
      >
        {label}
      </button>
    );
  return (
    <>
      <button
        key="sure"
        type="button"
        className="btn danger"
        ref={place}
        disabled={busy}
        onClick={() => void run().then(() => ask(false))}
      >
        {sure}
      </button>
      <button type="button" className="btn" onClick={() => ask(false)}>
        {t("banks.cancel")}
      </button>
    </>
  );
}

function Address({ address }: { address: string }) {
  const t = useStore((s) => s.t);
  return (
    <div className="setting">
      <div className="setting-label">
        <span>{t("banks.address")}</span>
        <code className="small bank-address">{address}</code>
      </div>
      <div className="setting-control">
        <button
          type="button"
          className="btn"
          onClick={() =>
            void navigator.clipboard.writeText(address).then(
              () => toast(t("banks.copied")),
              () => toast(t("banks.notCopied")),
            )
          }
        >
          {t("banks.copy")}
        </button>
      </div>
    </div>
  );
}

/** The steps at Enable Banking, and the key it gives. */
function Register({ view, act, busy }: { view: BanksView; act: Act; busy: boolean }) {
  const t = useStore((s) => s.t);
  const server = useStore((s) => s.settings.serverUrl);
  const address = view.redirect ?? returnAddress(server);
  return (
    <>
      <p className="muted setting-note">{t("banks.intro")}</p>
      {!address.startsWith("https://") && <p className="form-error">{t("banks.noHttps")}</p>}
      <ol className="bank-steps">
        <li>
          {t("banks.step.account")}{" "}
          <button type="button" className="link-btn" onClick={() => void openUrl(SITE)}>
            <ExternalLink size={13} strokeWidth={1.8} />
            enablebanking.com
          </button>
        </li>
        <li>
          {t("banks.step.register")}
          <Address address={address} />
          <p>{t("banks.step.fields", { page: PAGE })}</p>
          <p>{t("banks.step.pem")}</p>
        </li>
        <li>{t("banks.step.activate")}</li>
        <li>
          <KeyForm address={address} act={act} busy={busy} />
        </li>
      </ol>
    </>
  );
}

/** The key's file, and its application's id when the file's name does not say it. */
function KeyForm({
  address,
  act,
  busy,
  done,
}: {
  address: string;
  act: Act;
  busy: boolean;
  /** Another for the one there is: he may leave it, and is told once it is kept. */
  done?: () => void;
}) {
  const t = useStore((s) => s.t);
  const [key, setKey] = useState<{ name: string; text: string } | null>(null);
  const [id, setId] = useState("");
  const file = useId();
  const known = key ? appOf(key.name) : null;
  const save = async () => {
    if (!key) return;
    const b = await act("PUT", "/app", { id: known ?? id, key: key.text, redirect: address });
    if (!b || !done) return;
    toast(t("banks.saved"));
    done();
  };
  return (
    <form
      className="bank-key"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <label htmlFor={file}>{t("banks.step.key")}</label>
      <input
        id={file}
        type="file"
        className="bank-file"
        // biome-ignore lint/a11y/noAutofocus: it takes the place of the button he pressed
        autoFocus={!!done}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (!f) return setKey(null);
          // A key is small: something else, picked by mistake, is not read whole.
          void f
            .slice(0, 20_000)
            .text()
            .then((text) => setKey({ name: f.name, text }));
        }}
      />
      {key && !known && (
        <label className="field">
          <span className="field-label">{t("banks.appId")}</span>
          <input
            className="input"
            value={id}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            placeholder="00000000-0000-0000-0000-000000000000"
            onChange={(e) => setId(e.target.value)}
          />
        </label>
      )}
      <div className="modal-actions">
        {done && (
          <button type="button" className="btn" onClick={done}>
            {t("banks.cancel")}
          </button>
        )}
        <button
          type="submit"
          className="btn primary"
          disabled={busy || !key || !(known ?? id.trim())}
        >
          {busy ? t("banks.checking") : t("banks.save")}
        </button>
      </div>
    </form>
  );
}

/** The country of the device's language, where Enable Banking has banks. */
const here = (): string => {
  const c = new Intl.Locale(navigator.language).region;
  return c && COUNTRIES.includes(c) ? c : "ES";
};

/** The bank to connect: its country, and one of those there are. */
function Choose({ go, busy }: { go: (bank: string, country: string) => void; busy: boolean }) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const [country, setCountry] = useState(here);
  const [banks, setBanks] = useState<BankOffered[] | null | undefined>(undefined);
  const [bank, setBank] = useState("");
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let live = true;
    setBanks(undefined);
    setBank("");
    agentApi
      .banks("GET", `/list?country=${country}`)
      .then((b) => live && setBanks(parseOffered(b)))
      .catch(() => live && setBanks(null));
    return () => {
      live = false;
    };
  }, [country, tries]);
  const names = new Intl.DisplayNames([localeOf(lang)], { type: "region" });
  return (
    <div className="setting-control grow">
      <select
        className="input auto-width"
        aria-label={t("banks.country")}
        value={country}
        onChange={(e) => setCountry(e.target.value)}
      >
        {COUNTRIES.map((c) => ({ c, name: names.of(c) ?? c }))
          .sort((a, b) => a.name.localeCompare(b.name, lang))
          .map(({ c, name }) => (
            <option key={c} value={c}>
              {name}
            </option>
          ))}
      </select>
      <select
        className="input auto-width"
        aria-label={t("banks.bank")}
        value={bank}
        disabled={!banks?.length}
        onChange={(e) => setBank(e.target.value)}
      >
        <option value="">
          {banks === undefined
            ? t("banks.loading")
            : banks?.length
              ? t("banks.pick")
              : t(banks ? "banks.none" : "banks.listFailed")}
        </option>
        {banks?.map((b) => (
          <option key={b.name} value={b.name}>
            {b.beta ? t("banks.beta", { name: b.name }) : b.name}
          </option>
        ))}
      </select>
      {banks === null ? (
        <button type="button" className="btn" onClick={() => setTries((n) => n + 1)}>
          {t("load.again")}
        </button>
      ) : (
        <button
          type="button"
          className="btn primary"
          disabled={busy || !bank}
          onClick={() => go(bank, country)}
        >
          {t("banks.connect")}
        </button>
      )}
    </div>
  );
}

function Bank({
  c,
  act,
  busy,
  renew,
}: {
  c: BankView;
  act: Act;
  busy: boolean;
  renew: (bank: string, country: string) => void;
}) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const left = daysLeft(c.validUntil, Date.now());
  const until = { day: dayOfInstant(c.validUntil, localeOf(lang)), n: left };
  return (
    <section className="bank" aria-label={c.bank.name}>
      <div className="setting">
        <div className="setting-label">
          <span className="bank-name">{c.bank.name}</span>
          <span className={c.expired || left <= 7 ? "small bank-ends" : "muted small"}>
            {c.expired
              ? t("banks.expired")
              : t(left === 1 ? "banks.untilOne" : "banks.until", until)}
          </span>
        </div>
        <div className="setting-control with-gap">
          <button
            type="button"
            className={c.expired ? "btn primary" : "btn"}
            disabled={busy}
            onClick={() => renew(c.bank.name, c.bank.country)}
          >
            {t("banks.renew")}
          </button>
          <Sure
            label={t("banks.disconnect")}
            sure={t("banks.disconnect.sure")}
            busy={busy}
            run={async () => {
              const b = await act("DELETE", `/${encodeURIComponent(c.id)}`);
              if (b) toast(t(b.revoked === false ? "banks.notRevoked" : "banks.disconnected"));
            }}
          />
        </div>
      </div>
      {c.accounts.map((a) => (
        <Account key={a.key} a={a} act={act} busy={busy} />
      ))}
    </section>
  );
}

/** An account as it is told from the rest: one bank may give several of one IBAN, each in its currency. */
const accountText = (a: BankAccountView) =>
  ([a.name, a.iban4 && `···· ${a.iban4}`].filter(Boolean).join(" ") || a.label) +
  (a.currency && a.currency !== "EUR" ? ` · ${a.currency}` : "");

/** First of all: his movements seem to call an account otherwise, and by that name what waits is mostly settled. */
function Called({
  a,
  name,
  act,
  busy,
}: {
  a: BankAccountView;
  name: string;
  act: Act;
  busy: boolean;
}) {
  const t = useStore((s) => s.t);
  return (
    <div className="setting">
      <div className="setting-label">
        <span>{t("banks.called", { account: accountText(a), name })}</span>
        <span className="muted small">{t("banks.called.help")}</span>
      </div>
      <div className="setting-control">
        <button
          type="button"
          className="btn primary"
          disabled={busy}
          onClick={async () => {
            const b = await act("PUT", `/accounts/${encodeURIComponent(a.key)}`, { label: name });
            if (b) toast(t("banks.saved"));
          }}
        >
          {t("banks.called.use")}
        </button>
      </div>
    </div>
  );
}

function Account({ a, act, busy }: { a: BankAccountView; act: Act; busy: boolean }) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const [label, setLabel] = useState(a.label);
  const [from, setFrom] = useState(a.from);
  useEffect(() => setLabel(a.label), [a.label]);
  useEffect(() => setFrom(a.from), [a.from]);
  const said = accountText(a);
  const when = (ms: number) => moment(ms, localeOf(lang));
  const put = (b: object) => act("PUT", `/accounts/${encodeURIComponent(a.key)}`, b);
  const save = async () => {
    const more = {
      ...(label.trim() !== a.label ? { label: label.trim() } : {}),
      ...(from !== a.from ? { from } : {}),
    };
    // Refused: what he typed stays, to be mended.
    if (Object.keys(more).length && (await put(more))) toast(t("banks.saved"));
  };
  const state = !a.on
    ? t("banks.account.off")
    : a.error === "rate-limit"
      ? t("banks.limit", { when: when(a.retryAt) })
      : a.error
        ? t(bankError(a.error))
        : a.lastCheck
          ? t("banks.account.read", { when: when(a.lastCheck) }) +
            (a.lost
              ? `. ${t(a.lost === 1 ? "banks.account.lostOne" : "banks.account.lost", { n: a.lost })}`
              : "")
          : t("banks.account.first");
  return (
    <>
      <div className="setting bank-account">
        <div className="setting-label">
          <span>{said}</span>
          <span className="muted small">{state}</span>
        </div>
        <div className="setting-control">
          <input
            type="checkbox"
            className="switch"
            aria-label={t("banks.account.on", { name: said })}
            checked={a.on}
            disabled={busy}
            onChange={(e) => void put({ on: e.target.checked })}
          />
        </div>
      </div>
      {a.on && (
        <Disclosure
          title={t("banks.account.how")}
          label={t("banks.account.howOf", { name: said })}
          summary={t("banks.account.sum", { label: a.label, day: day(a.from, localeOf(lang)) })}
        >
          <form
            className="field-pair bank-how"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <label className="field">
              <span className="field-label">{t("banks.account.label")}</span>
              <input
                className="input"
                value={label}
                maxLength={60}
                onChange={(e) => setLabel(e.target.value)}
              />
            </label>
            <label className="field">
              <span className="field-label">{t("banks.account.from")}</span>
              <input
                type="date"
                className="input"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
              />
            </label>
            <button
              type="submit"
              className="btn"
              disabled={
                busy || !label.trim() || !from || (label.trim() === a.label && from === a.from)
              }
            >
              {t("banks.account.save")}
            </button>
          </form>
          <p className="field-help">{t("banks.account.help")}</p>
        </Disclosure>
      )}
    </>
  );
}

/** The last whole month closed with Boni, who asks what is missing (D-152): the button only asks for it in the chat. */
function CloseMonth() {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const month = monthBefore(today());
  const name = dateFormat(localeOf(lang), { month: "long", timeZone: "UTC" }).format(
    new Date(`${month}-01T00:00:00Z`),
  );
  return (
    <div className="setting" data-boni-action="money.settle">
      <div className="setting-label">
        <span>{t("banks.close")}</span>
        <span className="muted small">{t("banks.close.help")}</span>
      </div>
      <div className="setting-control">
        <button
          type="button"
          className="btn"
          data-boni-action="money.close"
          onClick={() => askBoni(t("banks.close.ask", { month: name, year: month.slice(0, 4) }))}
        >
          {t("banks.close.do", { month: name })}
        </button>
      </div>
    </div>
  );
}

/** Which of his collections keeps his money, where several could: with one, there is nothing to choose. */
function MoneyPlace({ view, act, busy }: { view: BanksView; act: Act; busy: boolean }) {
  const t = useStore((s) => s.t);
  const help = useId();
  if (view.places.length < 2) return null;
  return (
    <div className="setting">
      <div className="setting-label">
        <span>{t("banks.place")}</span>
        <span className="muted small" id={help}>
          {t("banks.place.help")}
        </span>
      </div>
      <div className="setting-control">
        <select
          className="input auto-width"
          aria-label={t("banks.place")}
          aria-describedby={help}
          value={view.place ?? ""}
          disabled={busy}
          onChange={(e) => void act("PUT", "/money", { type: e.target.value })}
        >
          {view.places.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

/** What the bank gave and is not among his movements yet. */
function WaitingLines({ view, act, busy }: { view: BanksView; act: Act; busy: boolean }) {
  const t = useStore((s) => s.t);
  const w = view.waiting;
  const ready = w.count.join + w.count.create;
  const some = (k: "banks.wait" | "banks.enter", n: number) => t(n === 1 ? `${k}One` : k, { n });
  const undo = (b: Record<string, unknown> | null, text: string) => {
    const done = b?.done as { run?: unknown } | undefined;
    if (typeof done?.run !== "string") return;
    const run = done.run;
    toast(text, {
      label: t("toast.undo"),
      run: () => void act("POST", "/undo", { run }),
    });
  };
  const say = async (l: BankLineView, body: object, text: string) =>
    undo(await act("POST", `/lines/${encodeURIComponent(l.id)}`, body), text);
  if (!view.money) return <p className="muted setting-note">{t("banks.noMoney")}</p>;
  return (
    <>
      <div className="setting">
        <div className="setting-label">
          <span>{ready ? some("banks.wait", ready) : t("banks.waitNone")}</span>
          <span className="muted small">
            {w.count.join
              ? t(w.count.join === 1 ? "banks.wait.joinOne" : "banks.wait.join", {
                  n: w.count.join,
                })
              : t("banks.wait.help")}
          </span>
        </div>
        <div className="setting-control with-gap">
          {view.type && (
            <button
              type="button"
              className="btn"
              onClick={() => {
                openSettings(false);
                openCollection(view.type as string);
              }}
            >
              {t("banks.open")}
            </button>
          )}
          {ready > 0 && (
            <button
              type="button"
              className="btn primary"
              data-boni-action="money.bring"
              disabled={busy}
              onClick={async () => undo(await act("POST", "/enter", {}), t("banks.entered"))}
            >
              {some("banks.enter", ready)}
            </button>
          )}
        </div>
      </div>
      {ready > 0 && (
        <Disclosure title={t("banks.wait.which")}>
          <ul className="bank-lines">
            {w.join.map((l) => (
              <Line key={l.id} l={l}>
                <span className="muted small">
                  {t("banks.line.with", { title: l.candidates[0]?.title ?? "" })}
                </span>
              </Line>
            ))}
            {w.create.map((l) => (
              <Line key={l.id} l={l}>
                <button
                  type="button"
                  className="btn small"
                  disabled={busy}
                  onClick={() => void say(l, { skip: true }, t("banks.line.skipped"))}
                >
                  {t("banks.line.skip")}
                </button>
              </Line>
            ))}
          </ul>
          {w.join.length + w.create.length < ready && (
            <p className="muted small">
              {t("banks.wait.more", { n: ready - w.join.length - w.create.length })}
            </p>
          )}
        </Disclosure>
      )}
      {w.doubtful.length > 0 && (
        <Disclosure title={t("banks.doubt", { n: w.count.doubtful })} defaultOpen>
          <p className="muted small setting-note">{t("banks.doubt.help")}</p>
          <ul className="bank-lines" data-boni-action="money.line">
            {w.doubtful.map((l) => (
              <Line key={l.id} l={l}>
                {l.candidates.map((c) => (
                  <button
                    type="button"
                    key={c.id}
                    className="btn small"
                    disabled={busy}
                    onClick={() => void say(l, { movement: c.id }, t("banks.line.joined"))}
                  >
                    {t("banks.line.is", { title: c.title })}
                  </button>
                ))}
                <button
                  type="button"
                  className="btn small"
                  disabled={busy}
                  onClick={() => void say(l, { new: true }, t("banks.entered"))}
                >
                  {t("banks.line.new")}
                </button>
              </Line>
            ))}
          </ul>
        </Disclosure>
      )}
      {w.repeated.length > 0 && (
        <Disclosure title={t("banks.twice", { n: w.count.repeated })} defaultOpen>
          <p className="muted small setting-note">{t("banks.twice.help")}</p>
          <ul className="bank-lines">
            {w.repeated.map((l) => (
              <Line key={l.id} l={l}>
                {l.candidates.slice(0, 1).map((c) => (
                  <button
                    type="button"
                    key={c.id}
                    className="btn small"
                    disabled={busy}
                    onClick={() => void say(l, { movement: c.id }, t("banks.line.joined"))}
                  >
                    {t("banks.line.one", { title: c.title })}
                  </button>
                ))}
              </Line>
            ))}
          </ul>
        </Disclosure>
      )}
      <div className="setting">
        <div className="setting-label">
          <span>{t("banks.alone")}</span>
          <span className="muted small">{t("banks.alone.help")}</span>
        </div>
        <div className="setting-control">
          <input
            type="checkbox"
            className="switch"
            aria-label={t("banks.alone")}
            checked={view.alone}
            disabled={busy}
            onChange={(e) => void act("PUT", "/alone", { on: e.target.checked })}
          />
        </div>
      </div>
    </>
  );
}

function Line({ l, children }: { l: BankLineView; children: React.ReactNode }) {
  const lang = useStore((s) => s.settings.language);
  return (
    <li>
      <span className="bank-line">
        <span className="bank-line-text">{l.text}</span>
        <span className="muted small">
          {day(l.date, localeOf(lang))} · {l.account}
        </span>
      </span>
      <span className="bank-line-amount">{money(l.amount, { currency: l.currency })}</span>
      <span className="bank-line-say">{children}</span>
    </li>
  );
}
