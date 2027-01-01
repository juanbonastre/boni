/**
 * Ajustes → Modelos › «Tu plan de ChatGPT» (docs/suscripciones.md, D-185): signing in to ChatGPT so that the chat may answer
 * with the plan the owner pays, its switch, and signing out. OpenAI sends the browser back to an address of this same computer
 * that opens nothing: the owner copies it and pastes it here, and the server does the rest. Shown only to an account
 * that keeps the server, on a personal device; what it spends and what is not known of its data is said beside it.
 */
import { useEffect, useRef, useState } from "react";
import type { ChatGptPlan } from "../core/agent.ts";
import { ApiError } from "../core/api.ts";
import { agentApi, errorText, reloadModelChoices, toast, useStore } from "../store.ts";
import { LoadFailed } from "./LoadFailed.tsx";
import { OutLink } from "./OutLink.tsx";
import { beforeIsNull, useRead } from "./useRead.ts";

/** OpenAI's own pages: what the plan has left and its credits, the plans that do, the terms of this access, and what it does with what it gets. */
const USAGE = "https://chatgpt.com/settings/usage";
const PLANS =
  "https://help.openai.com/en/articles/20001542-using-your-chatgpt-plan-in-other-apps-and-sites";
const TERMS = "https://openai.com/policies/sign-in-with-chatgpt-terms/";
const DATA = "https://help.openai.com/en/articles/7730893-data-controls-in-chatgpt";

export function ChatGptSettings({ readOnly }: { readOnly: boolean }) {
  const t = useStore((s) => s.t);
  const { value, setValue, failed, again } = useRead(() => beforeIsNull(agentApi.chatGpt()));
  const [busy, setBusy] = useState(false);
  /** A sign-in begun: OpenAI's address to open, and what is pasted. `no`: why what was pasted did not do. */
  const [begun, setBegun] = useState<{ url: string; address: string; no: string } | null>(null);
  /** Why the last sign-in did not finish: it stays there, with its code, until another begins. */
  const [ended, setEnded] = useState("");
  const start = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const open = begun !== null;
  const was = useRef(open);
  // The focus goes to what is next: opening ChatGPT is a link above the field, and closing it gives the button back.
  useEffect(() => {
    if (was.current && !open) start.current?.focus();
    was.current = open;
  }, [open]);
  if (value === null) return null;

  const why = (e: unknown) => {
    if (!(e instanceof ApiError) || !e.code.startsWith("chatgpt-")) return errorText(t, e);
    const said = t(`models.gpt.no.${e.code.slice("chatgpt-".length)}`);
    const { code } = (e.body ?? {}) as { code?: unknown };
    return typeof code === "string" && code ? t("models.gpt.code", { said, code }) : said;
  };
  /** One thing at a time; `fail` says why not, or the notice does. */
  const run = async (does: () => Promise<void>, fail?: (why: string, e: unknown) => void) => {
    if (busy) return;
    setBusy(true);
    try {
      await does();
    } catch (e) {
      if (fail) fail(why(e), e);
      else toast(why(e));
    } finally {
      setBusy(false);
    }
  };
  const take = (v: ChatGptPlan | null) => {
    if (v) setValue(v);
    void reloadModelChoices();
  };
  const begin = () =>
    run(
      async () => {
        setBegun({ url: await agentApi.beginChatGpt(), address: "", no: "" });
        setEnded("");
      },
      (no) => {
        toast(no);
        // Signed in from another device meanwhile: it is shown.
        void agentApi.chatGpt().then(take, () => {});
      },
    );
  const finish = () =>
    run(
      async () => {
        if (!begun?.address.trim()) return;
        take(await agentApi.finishChatGpt(begun.address.trim()));
        setBegun(null);
      },
      (no, e) => {
        // That sign-in is over (too late, refused): only another begins; else the address can be corrected.
        const stays =
          !(e instanceof ApiError) ||
          !e.code.startsWith("chatgpt-") ||
          ["chatgpt-address", "chatgpt-network", "chatgpt-provider"].includes(e.code);
        if (stays) {
          setBegun((b) => b && { ...b, no });
          field.current?.focus();
          return;
        }
        setBegun(null);
        setEnded(no);
      },
    );
  const turn = (on: boolean) =>
    run(
      async () => take(await agentApi.setChatGpt(on)),
      (no) => {
        toast(no);
        // What it says of itself now, so the line under the switch and the notice agree.
        void agentApi.chatGpt().then(take, () => {});
      },
    );
  const leave = () =>
    run(async () => {
      const v = await agentApi.leaveChatGpt();
      take(v);
      toast(t(v?.closed ? "models.gpt.left" : "models.gpt.leftHere"));
    });

  const signed = !!value && value.state !== "signed-out" && value.state !== "expired";
  return (
    <section className="settings-group" aria-label={t("models.gpt")} aria-busy={busy}>
      <h4>{t("models.gpt")}</h4>
      {failed ? (
        <LoadFailed failed={failed} again={again} />
      ) : (
        <>
          <div className="setting">
            <div className="setting-label">
              <span>{t("models.gpt.switch")}</span>
              <span className="muted small">
                {t("models.gpt.help")} <OutLink to={USAGE}>{t("models.gpt.usage")}</OutLink>
              </span>
              <span className="muted small">
                {t("models.gpt.data")} <OutLink to={DATA}>{t("models.gpt.dataLink")}</OutLink>
                {" · "}
                <OutLink to={TERMS}>{t("models.gpt.terms")}</OutLink>
              </span>
              {value && !signed && (
                <span className="muted small">
                  {t("models.gpt.plans")} <OutLink to={PLANS}>{t("models.gpt.plansLink")}</OutLink>
                </span>
              )}
              <span className="small" role="status">
                {value
                  ? t(`models.gpt.${value.state}`, { who: value.who || "ChatGPT" })
                  : t("models.gpt.asking")}
              </span>
            </div>
            <div className="setting-control with-gap">
              {value && value.state !== "ready" && signed && (
                <button
                  type="button"
                  className="btn small"
                  aria-disabled={busy}
                  onClick={() => void run(async () => take(await agentApi.chatGpt()))}
                >
                  {t("models.plan.look")}
                </button>
              )}
              {value && value.state !== "signed-out" && !readOnly && !begun && (
                <button
                  type="button"
                  className="btn small"
                  aria-disabled={busy}
                  onClick={() => void leave()}
                >
                  {t("models.gpt.leave")}
                </button>
              )}
              {value && !signed && !readOnly && !begun && (
                <button
                  type="button"
                  ref={start}
                  className="btn small primary"
                  aria-disabled={busy}
                  onClick={() => void begin()}
                >
                  {t("models.gpt.continue")}
                </button>
              )}
              {signed && (
                <input
                  type="checkbox"
                  className="switch"
                  aria-label={t("models.gpt.switch")}
                  checked={value.on}
                  // Off can always be; on, once OpenAI takes it (and the server asks again as it does it).
                  disabled={readOnly || (!value.on && value.state !== "ready")}
                  onChange={(e) => void turn(e.target.checked)}
                />
              )}
            </div>
          </div>
          {ended && !begun && !signed && (
            <p className="field-error" role="alert">
              {ended}
            </p>
          )}
          {begun && (
            <form
              className="gpt-steps"
              aria-label={t("models.gpt.continue")}
              onSubmit={(e) => {
                e.preventDefault();
                void finish();
              }}
            >
              <ol>
                <li>
                  {t("models.gpt.step1")} <OutLink to={begun.url}>{t("models.gpt.open")}</OutLink>
                </li>
                <li>{t("models.gpt.step2")}</li>
                <li>{t("models.gpt.step3")}</li>
              </ol>
              <div className="models-key">
                <input
                  className="input"
                  ref={field}
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={8000}
                  aria-label={t("models.gpt.address")}
                  aria-invalid={!!begun.no}
                  aria-describedby={begun.no ? "gpt-no" : undefined}
                  placeholder="http://127.0.0.1…"
                  value={begun.address}
                  onChange={(e) => setBegun({ ...begun, address: e.target.value, no: "" })}
                />
                <button
                  type="button"
                  className="btn"
                  // Sent already, it cannot be taken back: what comes of it is said.
                  aria-disabled={busy}
                  onClick={() => {
                    if (!busy) setBegun(null);
                  }}
                >
                  {t("models.cancel")}
                </button>
                <button
                  type="submit"
                  className="btn primary"
                  aria-disabled={busy}
                  disabled={!begun.address.trim()}
                >
                  {t("models.gpt.finish")}
                </button>
              </div>
              {begun.no && (
                <p id="gpt-no" className="field-error" role="alert">
                  {begun.no}
                </p>
              )}
            </form>
          )}
        </>
      )}
    </section>
  );
}
