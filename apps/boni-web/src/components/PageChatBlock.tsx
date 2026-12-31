/** The chat of a page: its block, what it asks when nobody has said what it is for, and its settings in its panel. */
import { MessageCircle, Plus, Send, SlidersHorizontal, X } from "lucide-react";
import { type ReactNode, useEffect, useId, useState } from "react";
import type { PageChat } from "../core/agent.ts";
import {
  CHAT_ABILITIES,
  type ChatLevel,
  changesOf,
  fits,
  levelsOf,
  missing,
  PAGE_CHAT_MAX,
  type PageChatEdit,
} from "../core/pageChatEdit.ts";
import {
  askPageChat,
  editPageChat,
  loadPageChat,
  openBlockPanel,
  savePageChat,
  sendInPageChat,
  showAutomation,
  toast,
  useStore,
} from "../store.ts";
import { Choice } from "./BlockControls.tsx";
import { OverLimit, overMessage } from "./OverLimit.tsx";

const NOTHING: PageChatEdit = {};

/**
 * A page's chat (docs/sistema.md §4.6 point 6, D-61, AU-137): the «Chat» block. It is for one thing (D-113), which its
 * owner says; until then it says that nobody has, and offers it, and still answers. What is written here (or a button's
 * text) opens a conversation in its mode in Boni's window, over the page (on the phone, in «Boni»), where it goes on.
 * The server reads what it says and may do again on every message. Every word of it is painted as plain text.
 */
export function PageChatBlock({ id, flow }: { id: string; flow: string }) {
  const t = useStore((s) => s.t);
  const chat = useStore((s) => s.pageChats[flow]);
  const busy = useStore((s) => s.chatBusy);
  const asked = useStore((s) => s.pageChatAsked === flow);
  const [text, setText] = useState("");
  useEffect(() => {
    if (chat === undefined) void loadPageChat(flow);
  }, [flow]);
  if (chat === null)
    return (
      <div className="pchat pchat-gone" role="note">
        {t("pagechat.gone")}
      </div>
    );
  const send = (words: string) => {
    if (!words.trim() || busy || overMessage(words)) return;
    const typed = text;
    setText("");
    // Not sent, what was typed comes back, unless something else is being written by then.
    void sendInPageChat(flow, words).then((sent) => {
      if (!sent) setText((now) => now || typed);
    });
  };
  const sayable = !!chat?.sees && !chat.fixed;
  const unsaid = sayable && !chat.instructions;
  // It goes on asking though another tab said it meanwhile: what is being written here is not lost under it.
  const asks = sayable && asked;
  const name = chat?.name || t("pagechat.title");
  return (
    <section className="pchat" data-boni-action="pages.figures" aria-label={name}>
      <header className="pchat-head">
        <MessageCircle size={16} strokeWidth={1.8} aria-hidden />
        <span className="pchat-name">{name}</span>
        {chat && !chat.enabled && <span className="muted small">{t("pagechat.off")}</span>}
        {chat && (
          <button
            type="button"
            className="icon-btn pchat-change"
            title={t("pagechat.change")}
            aria-label={t("pagechat.change")}
            onClick={() => openBlockPanel(id)}
          >
            <SlidersHorizontal size={15} strokeWidth={1.8} />
          </button>
        )}
      </header>
      {chat && asks ? (
        <Purpose chat={chat} />
      ) : unsaid ? (
        <p className="pchat-welcome">
          {t("pagechat.unsaid")}{" "}
          <button type="button" className="link-btn" onClick={() => askPageChat(flow)}>
            {t("pagechat.say")}
          </button>
        </p>
      ) : (
        (chat?.welcome || chat?.instructions) && (
          <p className={`pchat-welcome${chat.welcome ? "" : " pchat-for"}`}>
            {chat.welcome || chat.instructions}
          </p>
        )
      )}
      {unsaid && !asks && chat?.welcome && <p className="pchat-welcome">{chat.welcome}</p>}
      {!!chat?.buttons.length && (
        <div className="pchat-buttons">
          {chat.buttons.map((b, i) => (
            <button
              // biome-ignore lint/suspicious/noArrayIndexKey: two buttons may have the same label
              key={i}
              type="button"
              className="btn"
              disabled={busy || !chat.enabled}
              title={b.text}
              onClick={() => send(b.text)}
            >
              {b.label}
            </button>
          ))}
        </div>
      )}
      {!asks && (
        <form
          className="pchat-bar"
          onSubmit={(e) => {
            e.preventDefault();
            send(text);
          }}
        >
          <input
            className="input"
            value={text}
            aria-invalid={overMessage(text) || undefined}
            placeholder={t("pagechat.placeholder")}
            aria-label={t("pagechat.placeholder")}
            disabled={!!chat && !chat.enabled}
            onChange={(e) => setText(e.target.value)}
          />
          <OverLimit text={text} />
          <button
            type="submit"
            className="icon-btn"
            aria-label={t("pagechat.send")}
            disabled={busy || !text.trim() || overMessage(text) || (!!chat && !chat.enabled)}
          >
            <Send size={16} strokeWidth={1.8} />
          </button>
        </form>
      )}
    </section>
  );
}

/** Saving what was typed of a chat: under way, and why it was not saved, until something else is typed. */
function useSaving(flow: string) {
  const [saving, setSaving] = useState(false);
  const [why, setWhy] = useState<string | null>(null);
  const edit = (e: PageChatEdit) => {
    setWhy(null);
    editPageChat(flow, e);
  };
  /** Whether it was saved. */
  const save = async (keys?: readonly ("name" | "instructions")[]) => {
    if (saving) return false;
    setSaving(true);
    const no = await savePageChat(flow, keys);
    setSaving(false);
    setWhy(no);
    return no === null;
  };
  return { saving, why, setWhy, edit, save };
}

/** A text of the chat, with its limit said once it is over: nothing of a pasted one is cut unseen (task 217). */
function Words({
  label,
  value,
  max,
  rows,
  help,
  placeholder,
  focus,
  onChange,
}: {
  label: string;
  value: string;
  max: number;
  /** Lines of its box; none: a single line. */
  rows?: number;
  help?: ReactNode;
  placeholder?: string;
  focus?: boolean;
  onChange: (v: string) => void;
}) {
  const id = useId();
  const box = {
    id,
    className: "input",
    value,
    placeholder,
    "aria-invalid": value.trim().length > max || undefined,
    "aria-describedby": help ? `${id}-help` : undefined,
    onChange: (e: { target: { value: string } }) => onChange(e.target.value),
  };
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      {/* biome-ignore lint/a11y/noAutofocus: it is what putting the chat, or asking to say it, opens */}
      {rows ? <textarea {...box} rows={rows} autoFocus={focus} /> : <input {...box} />}
      <OverLimit text={value} max={max} />
      {help && (
        <p id={`${id}-help`} className="field-help">
          {help}
        </p>
      )}
    </div>
  );
}

/** Why «Guardar» cannot be pressed when nothing else says it: a text over its limit says so under its own box. */
function Missing({ change }: { change: PageChatEdit | null }) {
  const t = useStore((s) => s.t);
  if (!change || !missing(change)) return null;
  return (
    <p className="field-help" role="status">
      {t("pagechat.missing")}
    </p>
  );
}

/**
 * «¿Para qué es este chat?», in the block: the first thing a new one asks (task 361). It saves only its two boxes: what is
 * half written in the panel stays there.
 */
function Purpose({ chat }: { chat: PageChat }) {
  const t = useStore((s) => s.t);
  const edit = useStore((s) => s.pageChatEdits[chat.flow]) ?? NOTHING;
  const { saving, why, edit: type, save } = useSaving(chat.flow);
  const change = changesOf(chat, {
    ...(edit.name === undefined ? {} : { name: edit.name }),
    ...(edit.instructions === undefined ? {} : { instructions: edit.instructions }),
  });
  return (
    <form
      className="pchat-purpose"
      onSubmit={(e) => {
        e.preventDefault();
        if (change?.instructions && fits(change)) void save(["name", "instructions"]);
      }}
    >
      <Words
        label={t("pagechat.for")}
        value={edit.instructions ?? ""}
        max={PAGE_CHAT_MAX.instructions}
        rows={3}
        focus
        placeholder={t("pagechat.forExample")}
        help={t("pagechat.forHelp")}
        onChange={(instructions) => type({ instructions })}
      />
      <Words
        label={t("pagechat.name")}
        value={edit.name ?? chat.name}
        max={PAGE_CHAT_MAX.name}
        onChange={(name) => type({ name })}
      />
      <Missing change={change} />
      {why && (
        <p className="form-error" role="alert">
          {why}
        </p>
      )}
      <div className="pchat-buttons">
        <button
          type="submit"
          className="btn primary"
          disabled={saving || !change?.instructions || !fits(change)}
        >
          {t("pagechat.save")}
        </button>
        <button type="button" className="btn" disabled={saving} onClick={() => askPageChat(null)}>
          {t("pagechat.notNow")}
        </button>
      </div>
    </form>
  );
}

/**
 * The chat's settings in its block's panel (AU-137, task 361): its name, what it is for, its welcome, its buttons, what
 * it sees and what it may do on the page. «Guardar» publishes a new version of its automation; what is typed and not
 * saved stays while the panel is away. The rest, its versions and its runs are in its editor.
 */
export function PageChatSettings({ flow }: { flow: string }) {
  const t = useStore((s) => s.t);
  const chat = useStore((s) => s.pageChats[flow]);
  const edit = useStore((s) => s.pageChatEdits[flow]) ?? NOTHING;
  const { saving, why, setWhy, edit: type, save } = useSaving(flow);
  // Read again each time it opens, for the block to say what it says now.
  useEffect(() => {
    void loadPageChat(flow);
  }, [flow]);
  if (chat === null) return <p className="muted">{t("pagechat.gone")}</p>;
  if (!chat) return <p className="muted">{t("pagechat.loading")}</p>;
  const lead = (
    <button type="button" className="btn" onClick={() => showAutomation(flow)}>
      {t("pagechat.openAutomation")}
    </button>
  );
  // A server of before: it is changed only in its editor.
  if (!chat.sees)
    return (
      <div className="pchat-settings">
        <p className="muted">{t("pagechat.isAutomation")}</p>
        {lead}
      </div>
    );
  const change = changesOf(chat, edit);
  const does = edit.does ?? chat.does;
  // Two «Agente», or none: what it sees and does is no one step's.
  const one = !chat.fixed || chat.sees.length > 0 || chat.does.length > 0;
  return (
    <form
      className="pchat-settings"
      onSubmit={(e) => {
        e.preventDefault();
        if (change && fits(change)) void save().then((done) => done && toast(t("pagechat.saved")));
      }}
    >
      <Words
        label={t("pagechat.name")}
        value={edit.name ?? chat.name}
        max={PAGE_CHAT_MAX.name}
        onChange={(name) => type({ name })}
      />
      {chat.fixed ? (
        <p className="muted small">{t("pagechat.fixed")}</p>
      ) : (
        <Words
          label={t("pagechat.instructions")}
          value={edit.instructions ?? chat.instructions}
          max={PAGE_CHAT_MAX.instructions}
          rows={5}
          placeholder={t("pagechat.forExample")}
          onChange={(instructions) => type({ instructions })}
        />
      )}
      <Words
        label={t("pagechat.welcomeLabel")}
        value={edit.welcome ?? chat.welcome}
        max={PAGE_CHAT_MAX.welcome}
        rows={2}
        onChange={(welcome) => type({ welcome })}
      />
      <Buttons value={edit.buttons ?? chat.buttons} set={(buttons) => type({ buttons })} />
      {one && (
        <>
          <fieldset className="pchat-group">
            <legend className="block-panel-head">{t("pagechat.sees")}</legend>
            {!chat.sees.length && <p className="muted small">{t("pagechat.seesNone")}</p>}
            {chat.sees.map((x) =>
              x.level === "closed" ? (
                <div key={x.collection} className="field">
                  <span className="field-label">{x.name}</span>
                  <span className="muted small">{t("pagechat.level.closed")}</span>
                </div>
              ) : (
                <Choice
                  key={x.collection}
                  label={x.name}
                  value={edit.sees?.[x.collection] ?? x.level}
                  options={levelsOf(x).map((value) => ({
                    value,
                    label: t(`pagechat.level.${value}`),
                  }))}
                  onChange={(v) => type({ sees: { ...edit.sees, [x.collection]: v as ChatLevel } })}
                />
              ),
            )}
            {!!chat.sees.length && <p className="field-help">{t("pagechat.seesHelp")}</p>}
          </fieldset>
          <fieldset className="pchat-group">
            <legend className="block-panel-head">{t("pagechat.does")}</legend>
            {CHAT_ABILITIES.map((x) => (
              <label key={x} className="toggle-row">
                <input
                  type="checkbox"
                  className="switch"
                  checked={does.includes(x)}
                  onChange={(e) =>
                    type({
                      does: CHAT_ABILITIES.filter((y) =>
                        y === x ? e.target.checked : does.includes(y),
                      ),
                    })
                  }
                />
                <span>{t(`pagechat.does.${x}`)}</span>
              </label>
            ))}
            <p className="field-help">{t("pagechat.asks")}</p>
          </fieldset>
        </>
      )}
      <Missing change={change} />
      {why && (
        <p className="form-error" role="alert">
          {why}
        </p>
      )}
      <div className="pchat-buttons">
        <button type="submit" className="btn primary" disabled={saving || !change || !fits(change)}>
          {t("pagechat.save")}
        </button>
        {change && (
          <button
            type="button"
            className="btn"
            disabled={saving}
            onClick={() => {
              setWhy(null);
              editPageChat(flow, null);
            }}
          >
            {t("pagechat.discard")}
          </button>
        )}
      </div>
      <p className="muted small">{t("pagechat.rest")}</p>
      {lead}
    </form>
  );
}

/** The chat's buttons, each what it says and what pressing it writes. */
function Buttons({
  value,
  set,
}: {
  value: { label: string; text: string }[];
  set: (v: { label: string; text: string }[]) => void;
}) {
  const t = useStore((s) => s.t);
  const at = (i: number, change: { label?: string; text?: string }) =>
    set(value.map((b, j) => (j === i ? { ...b, ...change } : b)));
  return (
    <fieldset className="pchat-group">
      <legend className="block-panel-head">{t("pagechat.buttons")}</legend>
      {value.map((b, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: two buttons may say the same
        <div key={i} className="pchat-button">
          <div className="pchat-button-words">
            <Words
              label={t("pagechat.button.label", { n: i + 1 })}
              value={b.label}
              max={PAGE_CHAT_MAX.label}
              onChange={(label) => at(i, { label })}
            />
            <Words
              label={t("pagechat.button.text", { n: i + 1 })}
              value={b.text}
              max={PAGE_CHAT_MAX.text}
              onChange={(text) => at(i, { text })}
            />
          </div>
          <button
            type="button"
            className="icon-btn"
            title={t("pagechat.button.remove", { n: i + 1 })}
            aria-label={t("pagechat.button.remove", { n: i + 1 })}
            onClick={() => set(value.filter((_, j) => j !== i))}
          >
            <X size={16} strokeWidth={1.8} />
          </button>
        </div>
      ))}
      {value.length < PAGE_CHAT_MAX.buttons && (
        <button
          type="button"
          className="btn small"
          onClick={() => set([...value, { label: "", text: "" }])}
        >
          <Plus size={14} strokeWidth={1.8} />
          {t("pagechat.button.add")}
        </button>
      )}
    </fieldset>
  );
}
