/**
 * «Escribir con IA» under a «Código» or an expression of a step's view, phase F19 (docs/automatizaciones.md AU-39): he
 * says what it should do, and the code proposed is text until his «Usar» puts it there (D-112). The editor
 * (AutomationEditor.tsx) gives the way to ask; with it, what this box shares with «Pedir a Boni» (AutomationAsk.tsx).
 * Everything a model wrote is painted as plain text (A-01).
 */
import { type Automation, abilities } from "@boni/automations";
import { Sparkles } from "lucide-react";
import {
  createContext,
  type KeyboardEvent,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { sameSteps, withCode } from "../automations/asking.ts";
import { abilityLine, replyLines } from "../automations/publishing.ts";
import { DO, localeOf } from "../automations/words.ts";
import { useStore } from "../store.ts";
import { useCallNames } from "./AutomationCalls.tsx";
import { useKept } from "./Part.tsx";

/** The most he may write, as the server takes it (`ASK_LIMITS.text`). */
export const TEXT_MAX = 2_000;

/** Intro asks, Mayús+Intro is another line, as in the conversation. */
export const enterSends = (send: () => void) => (e: KeyboardEvent<HTMLTextAreaElement>) => {
  if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
  e.preventDefault();
  send();
};

/** «Preparando la propuesta…», or why there is none: the model's own sentence among them, as plain text. */
export function AskState({ busy, said }: { busy: boolean; said: string | null }) {
  const t = useStore((s) => s.t);
  return (
    <>
      <p className="muted auto-asked-wait" role="status">
        {busy ? t("auto.asked.wait") : ""}
      </p>
      {said && !busy && (
        <p className="form-error auto-asked-why" role="alert">
          {said}
        </p>
      )}
    </>
  );
}

/** «Lo que podrá hacer» (AU-182): what an automation may do with his data and which it may call, line by line. */
export function CanDo({ doc, outside }: { doc: Automation; outside: readonly string[] }) {
  const t = useStore((s) => s.t);
  const locale = localeOf(useStore((s) => s.settings.language) === "en" ? "en" : "es");
  const types = useStore((s) => s.dataTypes);
  const nameOf = (key: string) => types?.find((d) => d.key === key)?.name ?? key;
  const calls = useCallNames(doc);
  const can = [
    ...abilities(doc, {
      collectionNamed: (name) => types?.find((d) => d.name === name)?.key,
      outside: new Set(outside),
    }).map((a) => abilityLine(t, a, nameOf, doc, locale)),
    ...calls.map((name) => t("auto.call.can", { name })),
    ...replyLines(t, doc.steps),
  ];
  return (
    <section className="auto-pub-part" aria-label={t("auto.pub.canTitle")}>
      <h3>{t("auto.pub.canTitle")}</h3>
      {can.length ? (
        <ul className="auto-pub-can">
          {can.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      ) : (
        <p className="muted">{t("auto.pub.cannot")}</p>
      )}
    </section>
  );
}

/** A code proposed, with the draft it was asked over: over other steps it is «Caducada». */
interface Written {
  source: string;
  base: Automation;
}

/** What the editor gives the canvas and the pieces of a step's view to ask Boni; null where nothing is changed. */
export interface Writer {
  /** The draft as it is now. */
  draft: Automation;
  /** Opens «Pedir a Boni» (AU-141). */
  ask: () => void;
  /** The code proposed for a «Código» or, with `param`, for the expression there; or why there is none, in words. */
  write: (
    step: string,
    param: string | undefined,
    text: string,
  ) => Promise<Written | { said: string }>;
  /** `put` writes the code he takes in its place; every «Sí» it was not given to comes down (AU-188). */
  use: (step: string, put: () => void) => void;
}
export const WriterContext = createContext<Writer | null>(null);

/**
 * «Pedir a Boni» on the bar of «Probar», with what else is done to the whole draft: the header keeps its six things
 * (AU-62). Nothing where the automation is only looked at, nor in one of Boni's own.
 */
export function AskButton() {
  const writer = useContext(WriterContext);
  const t = useStore((s) => s.t);
  if (!writer) return null;
  return (
    <button
      type="button"
      className="btn small auto-ask-boni"
      data-boni-action="automations.ask"
      onClick={writer.ask}
    >
      <Sparkles size={14} strokeWidth={1.8} aria-hidden />
      <span>{t(DO.askBoni)}</span>
    </button>
  );
}

/**
 * «Escribir con IA» under a code or an expression: its button; then the box, and what is proposed as text with «Usar» and
 * «Descartar». The code that is there stays until «Usar».
 */
export function WriteAi({
  step,
  param,
  put,
}: {
  step: string;
  /** Where the expression is in the step, as `Problem.param` writes it; absent, the source of the «Código». */
  param?: string;
  put: (source: string) => void;
}) {
  const writer = useContext(WriterContext);
  const t = useStore((s) => s.t);
  const key = `write:${step}:${param ?? ""}`;
  const [open, setOpen] = useKept(`${key}:open`, false);
  const [text, setText] = useKept(`${key}:text`, "");
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [written, setWritten] = useKept<Written | null>(`${key}:source`, null);
  const box = useRef<HTMLTextAreaElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  /** The asking an answer is of: closed or asked again, what arrives of another is not shown. */
  const round = useRef(0);
  useEffect(
    () => () => {
      round.current = -1;
    },
    [],
  );
  const was = useRef(open);
  useEffect(() => {
    if (open !== was.current) (open ? box : button).current?.focus();
    was.current = open;
  }, [open]);
  const doc = useMemo(
    () => (written && writer ? withCode(writer.draft, step, written.source) : null),
    [written, writer, step],
  );
  if (!writer) return null;
  /** Written for other steps than the ones there are now: it may cite what is gone, or undo what he wrote since. */
  const moved = written !== null && !sameSteps(written.base, writer.draft);
  const close = () => {
    round.current++;
    setOpen(false);
    setText("");
    setBusy(false);
    setSaid(null);
    setWritten(null);
  };
  const ask = () => {
    if (!text.trim() || busy) return;
    const mine = ++round.current;
    setBusy(true);
    setSaid(null);
    setWritten(null);
    void writer.write(step, param, text).then((r) => {
      if (mine !== round.current) return;
      setBusy(false);
      if ("source" in r) setWritten(r);
      else setSaid(r.said);
    });
  };
  if (!open)
    return (
      <button
        ref={button}
        type="button"
        className="link-btn auto-write-ai"
        data-boni-action="automations.ask"
        onClick={() => setOpen(true)}
      >
        <Sparkles size={13} strokeWidth={1.8} aria-hidden />
        {t(DO.writeAi)}
      </button>
    );
  return (
    <section className="auto-write" aria-label={t(DO.writeAi)}>
      <textarea
        ref={box}
        className="input"
        aria-label={t("auto.asked.whatCode")}
        placeholder={t("auto.asked.hintCode")}
        rows={2}
        maxLength={TEXT_MAX}
        value={text}
        readOnly={busy}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Escape" || e.nativeEvent.isComposing) return enterSends(ask)(e);
          // Esc leaves this box, and not the step's view it is in.
          e.preventDefault();
          e.stopPropagation();
          close();
        }}
      />
      <AskState busy={busy} said={said} />
      {written && (
        <section aria-label={t("auto.asked.code")}>
          <pre className="auto-asked-source">{written.source}</pre>
        </section>
      )}
      {param === undefined && doc && !moved && <CanDo doc={doc} outside={[]} />}
      {moved && (
        <p className="form-error" role="alert">
          {t("auto.asked.moved")}
        </p>
      )}
      <div className="auto-write-do">
        <button type="button" className="btn small" onClick={close}>
          {written ? t(DO.dropAsked) : t("flows.cancel")}
        </button>
        <button
          type="button"
          className={`btn small${written && !moved ? "" : " primary"}`}
          data-boni-action="automations.ask"
          disabled={busy || !text.trim()}
          onClick={ask}
        >
          {t(written ? DO.askAgain : DO.sendAsk)}
        </button>
        {written && !moved && (
          <button
            type="button"
            className="btn primary small"
            data-boni-action="automations.edit"
            onClick={() => {
              writer.use(step, () => put(written.source));
              close();
            }}
          >
            {t(DO.useCode)}
          </button>
        )}
      </div>
    </section>
  );
}
