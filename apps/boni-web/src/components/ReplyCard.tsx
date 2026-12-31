/**
 * Answering a mail (docs/internet.md F20b, D-146): the card that waits with the answer, wherever it is shown (the
 * Bandeja, under a turn, on its mail), and «Preparar respuesta» on a mail. Nothing here sends: «Dejar en Borradores»
 * leaves in his mailbox exactly the text the card shows, for the address it shows, and he sends it from his mail.
 */
import { Reply } from "lucide-react";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import type { Proposal } from "../core/agent.ts";
import { reveal } from "../core/agent.ts";
import { focusAtEnd } from "../core/caret.ts";
import { correctionOf, setCorrection, useCorrectionOf } from "../core/corrections.ts";
import { linksLeft, type MailReply, REPLY_MAX, replyGapAt, SAY_MAX } from "../core/mailReply.ts";
import { chipTitle, pointAttrs } from "../core/pointing.ts";
import {
  acceptProposal,
  firstInbox,
  loadInbox,
  mailboxHost,
  prepareReply,
  rejectProposal,
  toast,
  useStore,
} from "../store.ts";
import { Marks } from "./ChatValues.tsx";
import { DecideButtons } from "./DecideButtons.tsx";
import { Part, useKept } from "./Part.tsx";

/** How long it is and how long it may be, once it is over. */
function Over({ n, max }: { n: number; max: number }) {
  const t = useStore((s) => s.t);
  const locale = useStore((s) => (s.settings.language === "en" ? "en-GB" : "es-ES"));
  return n > max ? (
    <span className="over-limit-count" role="status">
      {t("limit.message", { n: n.toLocaleString(locale), max: max.toLocaleString(locale) })}
    </span>
  ) : null;
}

const LIST_WORDS = {
  one: "mail.reply.list",
  everyone: "mail.reply.everyone",
  unknown: "mail.reply.listUnknown",
} as const;
/** How often a card being left elsewhere is asked for again. */
const LEAVING_MS = 3000;

export function ReplyProposalCard({ p, reply }: { p: Proposal; reply: MailReply }) {
  const t = useStore((s) => s.t);
  const failed = useStore((s) => s.decideErrors[p.id]);
  // Being left from another device, or still on the server after its answer did not come: it is not decided yet.
  const elsewhere = reply.leaving && !failed;
  const busy = useStore((s) => !!s.deciding[p.id]) || elsewhere;
  useEffect(() => {
    if (!elsewhere || !p) return;
    const again = setTimeout(() => void loadInbox(), LEAVING_MS);
    return () => clearTimeout(again);
  }, [elsewhere, p]);
  const edit = useCorrectionOf(p.id);
  const box = useRef<HTMLElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const name = useId();
  const said = edit ? edit.title : reply.text;
  const gap = replyGapAt(said);
  const bad = !said.trim() || said.length > REPLY_MAX;
  const links = linksLeft(reply.links, said);
  const write = (text: string) =>
    text === reply.text
      ? setCorrection(p.id, null)
      : setCorrection(p.id, (now) => ({
          ...(now ?? correctionOf({ title: reply.text, collection: "", values: {} })),
          title: text,
        }));
  const leave = () => {
    if (bad) return field.current?.focus();
    if (gap) {
      field.current?.focus();
      return field.current?.setSelectionRange(gap.start, gap.end);
    }
    void acceptProposal(p.id, said === reply.written ? undefined : { values: { text: said } });
  };
  const copy = () =>
    void navigator.clipboard.writeText(said).then(
      () => toast(t("log.copied")),
      () => toast(t("send.notCopied")),
    );
  // «Otra vez» once it was tried: the same button, for the same text or the one he has now.
  const again = reply.unsure || (!!failed && !failed.gone);
  return (
    <section
      ref={box}
      tabIndex={-1}
      className="card proposal inbox-card detailed reply-card"
      aria-labelledby={`${name}-kind ${name}-to`}
      {...pointAttrs(
        { kind: "proposal", id: p.id },
        chipTitle(t("inbox.kind.reply"), reply.subject),
      )}
    >
      <p className="inbox-kind" id={`${name}-kind`}>
        <Reply size={12} strokeWidth={1.8} aria-hidden="true" />
        {t("inbox.kind.reply")}
      </p>
      {reply.by !== null && (
        <p className="reply-by">{t("mail.reply.by", { name: reveal(reply.by) })}</p>
      )}
      <dl className="mail-head reply-head">
        <div className="mail-line">
          <dt>{t("mail.to")}</dt>
          <dd id={`${name}-to`}>
            {reply.to.name && <span className="reply-name">{reveal(reply.to.name)}</span>}
            <span className="reply-address">{reveal(reply.to.address)}</span>
          </dd>
        </div>
        <div className="mail-line">
          <dt>{t("mail.reply.subject")}</dt>
          <dd>{reveal(reply.subject)}</dd>
        </div>
      </dl>
      <Marks marks={reply.marks} />
      <ul className="reply-warnings">
        {reply.unproved && <li className="mark-warn">{t("mail.reply.unproved")}</li>}
        {reply.touched && <li className="mark-warn">{t("mail.reply.touched")}</li>}
        {reply.replyTo !== null && (
          <li className={reply.replyTo ? "mark-warn" : undefined}>
            {reply.replyTo
              ? t("mail.reply.elsewhere", { address: reveal(reply.replyTo) })
              : t("mail.reply.elsewhereUnknown")}
          </li>
        )}
        {reply.list && (
          <li className={reply.list === "one" ? undefined : "mark-warn"}>
            {t(LIST_WORDS[reply.list])}
          </li>
        )}
        {reply.later && <li>{t("mail.reply.later")}</li>}
      </ul>
      <textarea
        ref={field}
        className="input area reply-words"
        aria-label={t("mail.reply.words")}
        aria-invalid={bad || undefined}
        value={said}
        readOnly={busy || !!failed?.gone}
        onChange={(e) => write(e.target.value)}
        onKeyDown={(e) => {
          // Esc only leaves the box, what is written kept, in the Bandeja, in the conversation and on the mail.
          if (e.key !== "Escape" || e.nativeEvent.isComposing) return;
          e.preventDefault();
          box.current?.focus();
        }}
      />
      <Over n={said.length} max={REPLY_MAX} />
      {(gap ||
        links.length > 0 ||
        reply.asks.length > 0 ||
        (reply.unsure && failed?.code !== "tool-reply-unsure")) && (
        <ul className="reply-warnings">
          {gap && <li className="mark-warn">{t("mail.reply.gap")}</li>}
          {reply.asks.length > 0 && (
            <li>{t("mail.reply.asks", { asks: reply.asks.map(reveal).join(", ") })}</li>
          )}
          {links.length > 0 && (
            <li className="mark-warn">
              {t("mail.reply.links", { links: links.map(reveal).join(", ") })}
            </li>
          )}
          {reply.unsure && failed?.code !== "tool-reply-unsure" && (
            <li className="mark-warn">{t("mail.reply.unsure")}</li>
          )}
        </ul>
      )}
      <div className="inbox-actions">
        <DecideButtons
          id={p.id}
          elsewhere={elsewhere}
          accept={leave}
          acceptLabel={t(again ? "mail.reply.again" : "mail.reply.leave")}
          between={
            <button type="button" className="btn decide-btn" onClick={copy}>
              <span className="decide-label">{t("log.copy")}</span>
            </button>
          }
          reject={() => void rejectProposal(p.id)}
          rejectLabel={t("mail.reply.discard")}
        />
      </div>
    </section>
  );
}

/** What he was writing to answer each mail, while the app is open: leaving the mail and coming back finds it. */
const asked = new Map<string, string>();

/**
 * What a mail lets him do: «Preparar respuesta» where a mailbox is connected, with the box for what he wants to say and,
 * once written, its card; beside it, what the mail already had (`children`).
 */
export function MailActions({ mail, children }: { mail: string; children?: ReactNode }) {
  const t = useStore((s) => s.t);
  const back = useStore((s) => s.back);
  const waiting = useStore((s) => s.inbox);
  const cards = waiting.filter((p) => p.reply?.mail === mail);
  const [box, setBox] = useState(false);
  const [open, setOpen] = useKept("reply-open", asked.has(mail));
  const [say, keepSay] = useKept("reply-say", asked.get(mail) ?? "");
  const setSay = (words: string) => {
    keepSay(words);
    if (words) asked.set(mail, words);
    else asked.delete(mail);
  };
  const [state, setState] = useState<{ busy: boolean; why: string | null }>({
    busy: false,
    why: null,
  });
  const field = useRef<HTMLTextAreaElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const shown = useRef(true);
  useEffect(() => {
    shown.current = true;
    // Its answer may already wait; a window of its own has not read the Bandeja.
    void mailboxHost().then((h) => {
      if (!shown.current) return;
      setBox(!!h);
      if (h) firstInbox();
    });
    return () => {
      shown.current = false;
    };
  }, [back]);
  const close = () => {
    setOpen(false);
    requestAnimationFrame(() => button.current?.focus());
  };
  const over = say.length > SAY_MAX;
  const prepare = async () => {
    if (state.busy) return;
    if (!say.trim() || over) return field.current?.focus();
    setState({ busy: true, why: null });
    const why = await prepareReply(mail, say.trim());
    if (!shown.current) return;
    setState({ busy: false, why });
    if (why) return;
    setOpen(false);
    setSay("");
  };
  return (
    <>
      {(children || (box && !cards.length && !open)) && (
        <div className="mail-actions">
          {box && !cards.length && !open && (
            <button
              ref={button}
              type="button"
              className="btn small mail-answer"
              onClick={() => {
                setOpen(true);
                requestAnimationFrame(() => focusAtEnd(field.current));
              }}
            >
              <Reply size={14} strokeWidth={1.8} aria-hidden="true" />
              {t("mail.reply.prepare")}
            </button>
          )}
          {children}
        </div>
      )}
      {box && !cards.length && open && (
        <form
          className="card reply-ask"
          onSubmit={(e) => {
            e.preventDefault();
            void prepare();
          }}
        >
          <label>
            <span>{t("mail.reply.ask")}</span>
            <textarea
              ref={field}
              className="input area reply-say"
              value={say}
              readOnly={state.busy}
              placeholder={t("mail.reply.ask.placeholder")}
              onChange={(e) => setSay(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  void prepare();
                } else if (e.key === "Escape" && !state.busy) {
                  // What he wrote stays for when he opens it again.
                  e.preventDefault();
                  e.stopPropagation();
                  close();
                }
              }}
            />
          </label>
          <Over n={say.length} max={SAY_MAX} />
          <div className="inbox-actions">
            <button
              type="submit"
              className={`btn primary decide-btn${state.busy ? " busy" : ""}`}
              data-boni-action="mail.reply"
              disabled={state.busy || !say.trim() || over}
              aria-busy={state.busy}
              aria-label={state.busy ? t("mail.reply.preparing") : undefined}
            >
              <span className="decide-label">{t("mail.reply.go")}</span>
              {state.busy && <span className="spinner" aria-hidden="true" />}
            </button>
            <button type="button" className="btn decide-btn" disabled={state.busy} onClick={close}>
              <span className="decide-label">{t("mail.cancel")}</span>
            </button>
            {state.why && (
              <p className="decide-error" role="alert">
                <span>{state.why}</span>
              </p>
            )}
          </div>
        </form>
      )}
      {cards.map(
        (p) =>
          p.reply && (
            <Part key={p.id} on={p}>
              <ReplyProposalCard p={p} reply={p.reply} />
            </Part>
          ),
      )}
    </>
  );
}
