// By its path: the calendar's rule for a start that moves, and nothing else of its package.

import {
  END_PARTS,
  endsBeforeStart,
  hasLength,
  isoToDay,
  moveEnd,
  START_PARTS,
  WHEN_PARTS,
  type WhenPart,
  type WhenParts,
} from "@boni/calendar";
import { markdownToBlocks } from "@boni/views";
import {
  BellRing,
  Brain,
  ChevronDown,
  ChevronRight,
  HelpCircle,
  Inbox,
  Mail,
  Maximize2,
  Pencil,
  Sparkles,
  X,
} from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { abilityLine } from "../automations/publishing.ts";
import { localeOf } from "../automations/words.ts";
import type {
  AutomationProposalView,
  ClashProposal,
  ConfirmRow,
  ConfirmView,
  DataField,
  DataType,
  DataValue,
  FlowProposalView,
  FollowSaid,
  InboxCard,
  InboxRequest,
  InvitationSaid,
  Proposal,
  RunProposal,
} from "../core/agent.ts";
import { reveal, textOf } from "../core/agent.ts";
import { parseNumber } from "../core/answers.ts";
import { focusAtEnd } from "../core/caret.ts";
import { deviceZone, today } from "../core/clock.ts";
import {
  type Corrected,
  correctionOf,
  proposedValue,
  type Refused,
  setCorrection,
  useCorrectionOf,
} from "../core/corrections.ts";
import { triggerText } from "../core/flowText.ts";
import { invitationLines, seriesText, spanText } from "../core/invitationText.ts";
import { MAX_MEMORY, PARTS, pickPart, usePartPicked } from "../core/memories.ts";
import { chipTitle, pointAttrs } from "../core/pointing.ts";
import { dayText } from "../core/recordLine.ts";
import { forgetUnread } from "../core/unreadTyping.ts";
import { webmailOf } from "../core/webmail.ts";
import { coincide, saidWhen } from "../core/when.ts";
import {
  acceptProposal,
  answerRequest,
  closeProposal,
  createCollectionNamed,
  dismissProposal,
  dismissRequest,
  inboxCount,
  inboxFocused,
  inboxOrder,
  loadDataTypes,
  loadInbox,
  mailboxHost,
  openProposal,
  openProposedAutomation,
  openRow,
  openWebmail,
  peekMail,
  rejectProposal,
  showAutomation,
  showInbox,
  showRun,
  toggleInbox,
  useStore,
} from "../store.ts";
import { AskFile } from "./AskFile.tsx";
import { CallRows, functionRowName, labelOf, Marks, ValueText } from "./Chat.tsx";
import { whoName } from "./Dash.tsx";
import { Cell } from "./DatabaseBlock.tsx";
import { type OptionsLoader, SearchList } from "./FormView.tsx";
import { InstructionsCard } from "./InstructionsCard.tsx";
import { useCardFocus } from "./inboxFocus.ts";
import { FlowPreview } from "./Later.tsx";
import { LearningCard } from "./LearningCard.tsx";
import { LoadFailed } from "./LoadFailed.tsx";
import { GmailMark, KeptMail } from "./MailIcons.tsx";
import { Part, useKept } from "./Part.tsx";
import { MenuRow, PointMenu } from "./Popover.tsx";
import { AcceptedLines, RunProposalCard } from "./RunProposalCard.tsx";

/**
 * The inbox (decided 2026-10-22): a panel on the right that comes out when something new arrives, and the same cards
 * in Conversación → Bandeja. A card says what the proposal does ("Añadir tarea a Docencia"), where it came from
 * (the mailbox and the sender, or the note edited by hand), its day with what is already there (the proposal drawn
 * with a dashed border), and Aceptar / Rechazar. Compact when the source said everything and it happened before
 * (three days, little text), detailed otherwise (the mail's words, the fields, one day): the server's code decides,
 * and "Más detalles" opens it anyway. Everything is painted as text from the server's values: nothing is followed.
 */
export function InboxPanel({ under = false }: { under?: boolean }) {
  const t = useStore((s) => s.t);
  const open = useStore((s) => s.inboxOpen);
  const asked = useStore((s) => s.inboxAsked);
  const panel = useRef<HTMLElement>(null);
  // Opened by the user it takes the focus, once; come out by itself it leaves it where it is.
  useEffect(() => {
    if (!asked) return;
    panel.current?.focus();
    inboxFocused();
  }, [asked]);
  const focus = useCardFocus(panel);
  // Closed from inside, or with the focus nowhere, it goes back to its button; from elsewhere it stays there.
  const close = () => {
    const at = document.activeElement;
    const inside = panel.current?.contains(at) || at === document.body;
    toggleInbox(false);
    if (inside) document.querySelector<HTMLElement>(".inbox-btn")?.focus();
  };
  const queue = useInboxQueue();
  const learning = useStore((s) => s.cellNotices);
  const instructions = useStore((s) => s.instructionNotices);
  const waiting = queue.length + learning.length + instructions.length;
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      const st = useStore.getState();
      if (e.key === "Escape" && !e.defaultPrevented && !st.settingsOpen && !st.panel) {
        e.preventDefault();
        // In a field of a card Esc only leaves the field, what is written kept; the next one closes the panel.
        const at = e.target as HTMLElement;
        if (
          panel.current?.contains(at) &&
          at.matches("input:not([type=checkbox]), textarea, select")
        )
          panel.current.focus();
        else close();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  if (!open) return null;
  return (
    <aside
      ref={panel}
      tabIndex={-1}
      {...focus}
      className="side-panel inbox-panel"
      data-boni-action="inbox.pending"
      aria-label={t("inbox.title")}
      style={under ? { display: "none" } : undefined}
    >
      <header className="panel-head">
        <h2>{waiting ? t("inbox.titleN", { n: waiting }) : t("inbox.title")}</h2>
        <button
          type="button"
          className="icon-btn"
          onClick={showInbox}
          title={t("boni.widen")}
          aria-label={t("boni.widen")}
        >
          <Maximize2 size={16} strokeWidth={1.8} />
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={close}
          title={t("settings.close")}
          aria-label={t("settings.close")}
        >
          <X size={16} strokeWidth={1.8} />
        </button>
      </header>
      <div className="panel-body inbox-list">
        {waiting === 0 && <InboxEmpty />}
        {queue.map((x) =>
          "p" in x ? <ProposalCard key={x.p.id} p={x.p} /> : <RequestCard key={x.r.id} r={x.r} />,
        )}
        {instructions.map((c) => (
          <Part key={c.id} on={c}>
            <InstructionsCard c={c} />
          </Part>
        ))}
        {learning.map((c) => (
          <Part key={learningKey(c)} on={c}>
            <LearningCard c={c} />
          </Part>
        ))}
      </div>
    </aside>
  );
}

/** Nothing waits; or it could not be asked, which is not the same (task 225, problem 363). */
export function InboxEmpty() {
  const t = useStore((s) => s.t);
  const failed = useStore((s) => s.notLoaded.inbox);
  return failed ? (
    <LoadFailed failed={failed} again={loadInbox} />
  ) : (
    <p className="muted center-note inbox-empty" tabIndex={-1}>
      {t("inbox.empty")}
    </p>
  );
}

/** One card of a cell's pause or suggestion, by the cell it names. */
export const learningKey = (c: {
  automation: string;
  step: string;
  collection: string;
  action: string;
}) => `${c.automation}\u0000${c.step}\u0000${c.collection}\u0000${c.action}`;

/**
 * One queue in the order things arrived (decided 2026-10-24, option A): proposals and questions mixed, each card
 * saying what it is.
 */
export function useInboxQueue(): ({ p: Proposal } | { r: InboxRequest })[] {
  const inbox = useStore((s) => s.inbox);
  const requests = useStore((s) => s.requests);
  return inboxOrder(inbox, requests);
}

/** The top bar's way into the inbox: its count, the panel open or closed. */
export function InboxButton() {
  const t = useStore((s) => s.t);
  const n = useStore(inboxCount);
  const open = useStore((s) => s.inboxOpen);
  useEffect(() => {
    void loadInbox();
  }, []);
  return (
    <button
      type="button"
      className={`pill inbox-btn${open ? " on" : ""}`}
      aria-pressed={open}
      onClick={() => toggleInbox()}
    >
      <Inbox size={14} strokeWidth={1.8} />
      <span>{n ? t("inbox.titleN", { n }) : t("inbox.title")}</span>
    </button>
  );
}

/** What the proposal does, in words made by code from its arguments. */
/**
 * The card's title is the proposal's own («Revisar actas»); this is the line under it: where it goes, its
 * collection (decided 2026-11-02: «Añadir tarea a Tarea» said nothing). Without a title, «Añadir a Tarea». For a
 * change or a deletion, what the view says.
 */
function headline(t: ReturnType<typeof useStore.getState>["t"], p: Proposal, c: InboxCard | null) {
  if (c?.action === "create" && c.collection)
    return c.title ? c.collection : t("inbox.add.item", { collection: c.collection });
  return p.view?.title ?? p.tool;
}

export function useDayFormat() {
  const lang = useStore((s) => s.settings.language);
  return {
    /** With its year: a value he says yes to, whichever year it is. */
    full: (day: string) =>
      new Intl.DateTimeFormat(lang === "en" ? "en-GB" : "es-ES", {
        weekday: "short",
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      }).format(new Date(`${day}T12:00:00Z`)),
    long: (day: string) =>
      new Intl.DateTimeFormat(lang === "en" ? "en-GB" : "es-ES", {
        weekday: "short",
        day: "numeric",
        month: "short",
        timeZone: "UTC",
      }).format(new Date(`${day}T12:00:00Z`)),
    short: (day: string) =>
      new Intl.DateTimeFormat(lang === "en" ? "en-GB" : "es-ES", {
        weekday: "short",
        day: "numeric",
        timeZone: "UTC",
      }).format(new Date(`${day}T12:00:00Z`)),
  };
}

/**
 * Correcting a proposal before accepting it (decided 2026-10-23): its title and the collection it goes to. The
 * server keeps what changed as a mistake of the reading, and the reviewer learns from it.
 */
/**
 * A collection's kind for the correction's select (task 47): one with a «done» box keeps tasks, one with a day and
 * no box keeps events, the rest keep other things. Grouped, so «tarea o evento» is one choice in the one control.
 */
function kindOf(x: DataType): "task" | "event" | "other" {
  const r = x.roles ?? {};
  // An amount is money, whatever its day; what may last days is an event, also where some of them can be ticked.
  if (r.amount) return "other";
  if (r.done && !r.endDate) return "task";
  if (r.date || r.start) return "event";
  // Not given its roles yet: a box with a day and its hour are a task's (a book's box and «Terminado» are not).
  const has = (type: string) => x.fields?.some((f) => f.type === type);
  return has("checkbox") && has("date") && has("time") ? "task" : "other";
}
/** The inbox's collections come inline: nothing to load from a source. */
const NO_OPTIONS: OptionsLoader = async () => [];
const KIND_KEY = {
  task: "inbox.kind.task",
  event: "inbox.kind.event",
  other: "inbox.kind.other",
} as const;
/**
 * The fields of a collection's day, start and end, by their roles (docs/clases.md §6); none without them: a date
 * field that only records the past (a book's «Terminado») is no day to correct. In the order of `WHEN_PARTS`.
 */
function whenFields(x: DataType): (DataField | undefined)[] {
  const r = x.roles ?? {};
  return WHEN_PARTS.map((part) => (r[part] ? x.fields.find((f) => f.id === r[part]) : undefined));
}
/** The part of the when a field of a collection plays, or undefined. */
const partOf = (x: DataType, f: DataField) => WHEN_PARTS.find((part) => x.roles?.[part] === f.id);
/** The when's parts among values by field key. */
const partsOf = (x: DataType, values: Record<string, DataValue>): WhenParts =>
  Object.fromEntries(
    whenFields(x).map((f, i) => [WHEN_PARTS[i], (f?.key && values[f.key]) ?? null]),
  );
/**
 * The values with one changed on the card (problem 26): a start that moves takes its end with it, seen at once, and
 * one that would leave the end before the start is null (the card keeps what it had and says so).
 */
function corrected(x: DataType, now: Corrected, f: DataField, v: DataValue): Corrected | null {
  const values = { ...now.values, [f.key as string]: v };
  const part = partOf(x, f);
  if (!part) return { ...now, values };
  const tz = deviceZone();
  const was = now.when ?? partsOf(x, now.values);
  const starts = START_PARTS.includes(part);
  const lasts = starts && hasLength(was, tz);
  if (lasts) {
    const endDay = !!whenFields(x)[WHEN_PARTS.indexOf("endDate")]?.key;
    const moved = { ...was, ...moveEnd(was, partsOf(x, values), { tz, endDay }) };
    whenFields(x).forEach((g, i) => {
      const end = WHEN_PARTS[i] as WhenPart;
      if (g?.key && END_PARTS.includes(end)) values[g.key] = (moved[end] ?? null) as DataValue;
    });
  }
  const next = { values, when: lasts ? was : partsOf(x, values) };
  if (!endsBeforeStart(partsOf(x, values), tz)) return next;
  // Proposed already so: its start may be corrected in steps; the card goes on saying it, and it is not accepted.
  return starts && endsBeforeStart(partsOf(x, now.values), tz) ? next : null;
}

/** The corrections still not taken once `f` was: a start or an end that is taken settles their order. */
const takenIn = (x: DataType, refused: Record<string, Refused>, f: DataField) =>
  Object.fromEntries(
    Object.entries(refused).filter(([id, r]) => id !== f.id && !(r.order && partOf(x, f))),
  );

function useCorrection(p: Proposal) {
  const t = useStore((s) => s.t);
  const types = useStore((s) => s.dataTypes);
  const c = p.card;
  // Its values by field key, as the owner leaves them: kept when he goes to another place and comes back (problem 88).
  const edit = useCorrectionOf(p.id);
  const setEdit = (next: Parameters<typeof setCorrection>[1]) => setCorrection(p.id, next);
  const box = useRef<HTMLDivElement>(null);
  const row = `proposal:${p.id}`;
  // Put away, nothing half typed in it waits for the next time.
  const correcting = !!edit;
  useEffect(() => {
    if (!correcting) forgetUnread(row);
  }, [correcting]);
  const can = c?.action === "create" && !!c.collectionId;
  // The proposal's values by field key, and the titles of what its relations point to (for the cells).
  const proposed = useMemo(() => {
    const values: Record<string, DataValue> = {};
    const titles: Record<string, string> = {};
    for (const r of p.view?.rows ?? []) {
      if (!r.arg.startsWith("values.")) continue;
      const key = r.arg.slice("values.".length);
      const v: unknown = r.value;
      const d: unknown = r.detail;
      if (typeof v === "string" || typeof v === "number" || typeof v === "boolean" || v === null)
        values[key] = v;
      else if (Array.isArray(v) && v.every((x): x is string => typeof x === "string"))
        values[key] = v;
      if (typeof v === "string" && typeof d === "string") titles[v] = d;
      if (Array.isArray(v) && Array.isArray(d))
        v.forEach((id, i) => {
          const title = d[i];
          if (typeof id === "string" && typeof title === "string") titles[id] = title;
        });
    }
    return { values, titles };
  }, [p]);
  const start = () => {
    if (!types) void loadDataTypes();
    setEdit(
      correctionOf({
        title: c?.title ?? "",
        collection: c?.collectionId ?? "",
        values: { ...proposed.values },
      }),
    );
  };
  const edits = () => {
    if (!edit || !c) return undefined;
    const out: { title?: string; collection?: string; values?: Record<string, DataValue> } = {};
    const title = edit.title.replace(/\s+/g, " ").trim();
    if (title && title !== c.title) out.title = title;
    if (edit.collection && edit.collection !== c.collectionId) out.collection = edit.collection;
    const values: Record<string, DataValue> = {};
    const to = (types ?? []).find((x) => x.id === edit.collection);
    const asHeld = (k: string, v: DataValue | undefined) =>
      proposedValue(to?.fields.find((f) => f.key === k)?.type, v ?? null);
    for (const [k, v] of Object.entries(edit.values)) {
      const now = asHeld(k, v);
      if (JSON.stringify(now) !== JSON.stringify(asHeld(k, proposed.values[k]))) values[k] = now;
    }
    // With a start he moved goes the end the card shows, also one left as it was proposed: it is his, not to be moved.
    const when = to ? whenFields(to) : [];
    const key = (part: WhenPart) => when[WHEN_PARTS.indexOf(part)]?.key;
    if (START_PARTS.some((part) => (key(part) ?? "") in values))
      for (const part of END_PARTS) {
        const k = key(part);
        if (k && edit.values[k] != null) values[k] = edit.values[k] as DataValue;
      }
    if (Object.keys(values).length) out.values = values;
    return out.title || out.collection || out.values ? out : undefined;
  };
  const options = [
    ...(types ?? []).filter((x) => x.zone === undefined && x.level !== "private" && !x.readOnly),
  ].sort((a, b) => a.name.localeCompare(b.name));
  if (c?.collectionId && !options.some((x) => x.id === c.collectionId))
    options.unshift({ id: c.collectionId, name: c.collection ?? "" } as (typeof options)[number]);
  const groups = (["task", "event", "other"] as const).map((k) => ({
    kind: k,
    items: options.filter((o) => kindOf(o) === k),
  }));
  const grouped = groups.some((g) => g.kind !== "other" && g.items.length > 0);
  // Boni's searchable list (the one of relations and forms; task 53): the collections under their kind, the
  // chosen one as a chip, and «Crear «nombre»» for one that does not exist yet.
  const listOptions = useMemo(
    () =>
      grouped
        ? groups.flatMap((g) =>
            g.items.map((o) => ({ value: o.id, label: o.name, group: t(KIND_KEY[g.kind]) })),
          )
        : options.map((o) => ({ value: o.id, label: o.name })),
    [types, grouped, t],
  );
  // Another collection keeps the day and the hours, each under the field that plays its role there (task 47).
  const changeCollection = (id: string) => {
    if (!edit) return;
    const from = (types ?? []).find((x) => x.id === edit.collection);
    const to = (types ?? []).find((x) => x.id === id);
    const values = { ...edit.values };
    if (from && to)
      whenFields(from).forEach((f, i) => {
        const g = whenFields(to)[i];
        if (!f?.key || !g?.key || f.key === g.key || values[f.key] === undefined) return;
        values[g.key] = values[f.key] as DataValue;
        delete values[f.key];
      });
    // The end goes on being moved from the start and end he set, in the parts both collections have.
    let when = edit.when;
    if (when && from && to) {
      const has = (x: DataType, i: number) => !!whenFields(x)[i]?.key;
      const [was, at] = [when, partsOf(to, values)];
      when = Object.fromEntries(
        WHEN_PARTS.map((part, i) => [
          part,
          has(to, i) ? (has(from, i) ? was[part] : at[part]) : null,
        ]),
      );
    }
    setEdit({ ...edit, collection: id, values, when, refused: {} });
  };
  // The chosen collection's day and hours, always in view; its other properties (its title is the line above)
  // folded under «Propiedades»; each with its own cell to change it.
  const chosen = edit ? (types ?? []).find((x) => x.id === edit.collection) : undefined;
  const when = chosen ? whenFields(chosen).filter((f): f is DataField => !!f?.key) : [];
  // Proposed (or moved to a collection with no end day) with its end before its start: said beside its end.
  const inverted =
    edit && chosen && endsBeforeStart(partsOf(chosen, edit.values), deviceZone())
      ? when.find((f) => ["endTime", "endDate", "end"].includes(partOf(chosen, f) ?? ""))?.id
      : undefined;
  const props = chosen
    ? chosen.fields.filter(
        (f) => f.id !== chosen.titleField && !!f.key && f.type !== "file" && !when.includes(f),
      )
    : [];
  const cell = (f: DataField) => {
    const refusal = edit?.refused[f.id];
    return !chosen ? null : (
      <div key={f.id} className="inbox-prop" data-field={f.id}>
        <span className="inbox-prop-name">{f.name}</span>
        <div className="inbox-prop-value">
          <Cell
            type={chosen}
            field={f}
            row={{
              id: row,
              values: { [f.id]: proposedValue(f.type, edit?.values[f.key as string] ?? null) },
              updated: 0,
            }}
            titles={proposed.titles}
            onSave={(v) => {
              setEdit((e) => {
                if (!e) return e;
                const next = corrected(chosen, e, f, v);
                const why = { why: t("inbox.endBeforeStart"), open: false, order: true };
                return next
                  ? { ...e, ...next, refused: takenIn(chosen, e.refused, f) }
                  : { ...e, refused: { ...e.refused, [f.id]: why } };
              });
            }}
            onProblem={(why, open) =>
              setEdit((e) => {
                if (!e) return e;
                const { [f.id]: _gone, ...others } = e.refused;
                return {
                  ...e,
                  refused: why === null ? others : { ...others, [f.id]: { why, open } },
                };
              })
            }
          />
          {/* Its open field says why itself. */}
          {(refusal ? !refusal.open : inverted === f.id) && (
            <div className="field-error" role="alert">
              {refusal?.why ?? t("inbox.endBeforeStart")}
            </div>
          )}
        </div>
      </div>
    );
  };
  /**
   * Whether it can be decided as the card shows it. With a correction not taken it is not: pressed right after typing
   * it, «Aceptar» would take the proposal without it. Its field gets the focus, with why in view (task 211).
   */
  const ready = () => {
    const field = Object.keys(edit?.refused ?? {})[0];
    if (!edit || !field) return true;
    if (props.some((f) => f.id === field)) setEdit({ ...edit, open: true });
    requestAnimationFrame(() => toField(field));
    return false;
  };
  const toField = (field: string) =>
    box.current
      ?.querySelector<HTMLElement>(`[data-field="${CSS.escape(field)}"] :is(.db-input, .db-cell)`)
      ?.focus();
  // The press on «Aceptar» that left the field may never arrive: the line that says why moves the button from under it.
  const notTaken = Object.keys(edit?.refused ?? {})[0];
  useEffect(() => {
    if (!notTaken) return;
    const frame = requestAnimationFrame(() => {
      const at = document.activeElement;
      const card = box.current?.closest(".inbox-card, .proposal-page");
      if (at?.matches('.decide-btn:not([data-boni-action="inbox.reject"])') && card?.contains(at))
        toField(notTaken);
    });
    return () => cancelAnimationFrame(frame);
  }, [notTaken]);
  const form = edit && (
    <div className="inbox-correct" ref={box}>
      <label className="inbox-correct-row">
        <span>{t("inbox.correctTitle")}</span>
        <input
          className="input"
          value={edit.title}
          maxLength={300}
          onChange={(e) => setEdit({ ...edit, title: e.target.value })}
        />
      </label>
      {/* A row of a run's proposal stays in the collection its cell lets it write (AU-251, AU-250). */}
      {!p.runRow && (
        <label className="inbox-correct-row" htmlFor={`correct-collection-${p.id}`}>
          <span>{t("inbox.correctCollection")}</span>
          <SearchList
            id={`correct-collection-${p.id}`}
            source={null}
            inline={listOptions}
            multi={false}
            required
            selected={[edit.collection]}
            loadOptions={NO_OPTIONS}
            onChange={([id]) => id && changeCollection(id)}
            onCreate={async (name) => {
              const id = await createCollectionNamed(name);
              if (id) changeCollection(id);
            }}
          />
        </label>
      )}
      {when.length > 0 && <div className="inbox-props inbox-when">{when.map(cell)}</div>}
      {props.length > 0 && (
        <button
          type="button"
          className={`row-props-toggle inbox-props-toggle${edit.open ? " open" : ""}`}
          aria-expanded={edit.open}
          onClick={() => setEdit({ ...edit, open: !edit.open })}
        >
          <ChevronRight size={14} strokeWidth={2} />
          {t("inbox.properties")}
        </button>
      )}
      {edit.open && chosen && <div className="inbox-props">{props.map(cell)}</div>}
      <div className="inbox-correct-foot">
        <button type="button" className="btn ghost small" onClick={() => setEdit(null)}>
          {t("inbox.cancelCorrect")}
        </button>
      </div>
    </div>
  );
  const button = can && (
    <button
      type="button"
      className={`icon-btn inbox-fix${edit ? " on" : ""}`}
      data-boni-action="inbox.correct"
      aria-pressed={!!edit}
      title={t("inbox.correct")}
      aria-label={t("inbox.correct")}
      onClick={() => (edit ? setEdit(null) : start())}
    >
      <Pencil size={14} strokeWidth={1.8} />
    </button>
  );
  /** The card as it would be accepted now: it follows the correction while it is typed (task 222, problem 301). */
  const said = (): InboxCard | null => {
    if (!edit || !c) return c;
    const name = edit.collection !== c.collectionId ? chosen?.name : undefined;
    const base = {
      ...c,
      title: edit.title.replace(/\s+/g, " ").trim() || c.title,
      collection: name ?? c.collection,
    };
    if (!chosen) return base;
    const at = saidWhen(partsOf(chosen, edit.values), deviceZone());
    const from = types?.find((x) => x.id === c.collectionId);
    const was = from
      ? saidWhen(partsOf(from, proposed.values), deviceZone())
      : { day: c.day, start: c.start, end: c.end };
    if (at.day === was.day && at.start === was.start && at.end === was.end) return base;
    const calendar = c.calendar && {
      ...c.calendar,
      overlaps: (c.context.find((d) => d.day === at.day)?.items ?? [])
        .filter(
          (i) =>
            coincide(i, at) &&
            ![c.calendar?.already, c.calendar?.same].some(
              (x) => x && x.title === i.title && x.start === i.start,
            ),
        )
        .slice(0, 3),
    };
    const near = at.day ? (isoToDay(at.day) ?? 0) - (isoToDay(today()) ?? 0) : null;
    return {
      ...base,
      ...at,
      calendar,
      now: {
        fromToday: near === -1 || near === 0 || near === 1 ? near : null,
        // «Pasado» was of the day it had; the server says it again of the one it is saved with.
        state: c.now.state === "past" ? null : c.now.state,
      },
    };
  };
  return { form, button, edits, ready, said };
}

/** Wherever it is shown, a card that fails leaves the others to be answered. */
export function ProposalCard(of: { p: Proposal; wide?: boolean }) {
  return (
    <Part on={of.p}>
      <ProposalCardOf {...of} />
    </Part>
  );
}

function ProposalCardOf({ p, wide = false }: { p: Proposal; wide?: boolean }) {
  // What a run of an automation asked (AU-193): its own card, painted from the run's view.
  if (p.runAsked) return <RunProposalCard p={p} asked={p.runAsked} />;
  if (p.automation) return <AutomationProposalCard p={p} auto={p.automation} />;
  if (p.tool === MEMORY) return <MemoryProposalCard p={p} />;
  if (p.clash) return <ClashCard p={p} clash={p.clash} />;
  if (p.drop) return <ClashCard p={p} drop={p.drop.who} />;
  if (p.card?.follow) return <FollowCard p={p} card={p.card} follow={p.card.follow} />;
  return p.flow ? (
    <FlowProposalCard p={p} flow={p.flow} />
  ) : (
    <RecordProposalCard p={p} wide={wide} />
  );
}

/** What the model wants to remember (packages/agent `memory.save`). */
export const MEMORY = "memory.save";

/**
 * «¿Lo recuerdo?» (task 157, docs/preferencias.md §5): what the model wants to remember, whole, and his answer. «Sí»
 * keeps it as his, «No» keeps nothing and these words are not asked again; «Cambiarlo…» opens them to be written as he
 * wants, and then «Sí» keeps his. What he is writing is kept while it waits, as a correction is (`corrections.ts`).
 */
function MemoryProposalCard({ p }: { p: Proposal }) {
  const t = useStore((s) => s.t);
  const locale = useStore((s) => (s.settings.language === "en" ? "en-GB" : "es-ES"));
  const busy = useStore((s) => !!s.deciding[p.id] || !!s.decideErrors[p.id]?.gone);
  const row = p.view?.rows.find((r) => r.arg === "text");
  const said = typeof row?.value === "string" ? row.value : "";
  const edit = useCorrectionOf(p.id);
  const field = useRef<HTMLTextAreaElement>(null);
  const name = useId();
  const box = useRef<HTMLElement>(null);
  const his = edit ? edit.title.trim() : said;
  const changed = his !== said;
  const over = changed && his.length > MAX_MEMORY;
  const bad = !his || over;
  const part = usePartPicked(p.id);
  const accept = () => {
    if (bad) return field.current?.focus();
    // On the wire it is the card's title: a server before this card refuses it instead of keeping the model's words.
    const edits = {
      ...(changed ? { title: his } : {}),
      ...(p.memory && part !== "fact" ? { part } : {}),
    };
    void acceptProposal(p.id, Object.keys(edits).length ? edits : undefined);
  };
  const change = () => {
    if (edit) return setCorrection(p.id, null);
    setCorrection(p.id, correctionOf({ title: said, collection: "", values: {} }));
    requestAnimationFrame(() => focusAtEnd(field.current));
  };
  return (
    <section
      ref={box}
      tabIndex={-1}
      className="card proposal inbox-card detailed memory-proposal"
      // The question and the words, also once the Bandeja names the card it takes the focus to (inboxFocus.ts).
      aria-labelledby={`${name}-kind ${name}-said`}
      {...pointAttrs({ kind: "proposal", id: p.id }, chipTitle(t("inbox.kind.memory"), said))}
    >
      <p className="inbox-kind" id={`${name}-kind`}>
        <Brain size={12} strokeWidth={1.8} aria-hidden="true" />
        {t("inbox.kind.memory")}
      </p>
      {edit ? (
        <>
          <textarea
            ref={field}
            className="input area memory-words"
            aria-label={t("inbox.memory.words")}
            aria-invalid={bad || undefined}
            value={edit.title}
            disabled={busy}
            onChange={(e) => setCorrection(p.id, { ...edit, title: e.target.value })}
            onKeyDown={(e) => {
              // Esc only leaves the box, what is written kept, in the Bandeja and in the conversation.
              if (e.key !== "Escape" || e.nativeEvent.isComposing) return;
              e.preventDefault();
              box.current?.focus();
            }}
          />
          {over && (
            <span className="over-limit-count" role="status">
              {t("limit.message", {
                n: his.length.toLocaleString(locale),
                max: MAX_MEMORY.toLocaleString(locale),
              })}
            </span>
          )}
        </>
      ) : (
        <header className="inbox-card-head">
          <h3 className="memory-said" id={`${name}-said`}>
            {reveal(said)}
          </h3>
        </header>
      )}
      {!edit && row && <Marks marks={row.marks} />}
      {p.card?.why && <Why why={p.card.why} />}
      {p.memory && (
        // Where it goes in «Memoria» (task 241): «Hechos» unless he says otherwise.
        <div className="memory-where">
          <span aria-hidden="true">{t("memory.where")}</span>
          <fieldset className="segmented small" aria-label={t("memory.where")}>
            {PARTS.map((x) => (
              <button
                key={x}
                type="button"
                aria-pressed={part === x}
                className={part === x ? "on" : ""}
                disabled={busy}
                onClick={() => pickPart(p.id, x)}
              >
                {t(`memory.part.${x}`)}
              </button>
            ))}
          </fieldset>
        </div>
      )}
      {p.memory?.closed && <p className="memory-closed">{t("memory.willBeClosed")}</p>}
      <div className="inbox-actions">
        <DecideButtons
          id={p.id}
          accept={accept}
          acceptLabel={t("ask.yes")}
          reject={() => void rejectProposal(p.id)}
          rejectLabel={t("ask.no")}
        />
        <button
          type="button"
          className="btn ghost decide-btn"
          data-boni-action="inbox.correct"
          disabled={busy}
          onClick={change}
        >
          <span className="decide-label">
            {t(edit ? "inbox.cancelCorrect" : "inbox.memory.change")}
          </span>
        </button>
      </div>
    </section>
  );
}

/** How each of these questions is said: two at once, what was written without network, what was deleted without it. */
const WORDS = {
  once: {
    kind: "inbox.kind.clash",
    said: "inbox.clash.said",
    kept: "inbox.clash.kept",
    other: "inbox.clash.other",
    take: "inbox.clash.take",
    keep: "inbox.clash.keep",
  },
  late: {
    kind: "inbox.kind.clash",
    said: "inbox.clash.offline",
    kept: "inbox.clash.there",
    other: "inbox.clash.away",
    take: "inbox.clash.takeAway",
    keep: "inbox.clash.keepThere",
  },
  drop: {
    kind: "inbox.kind.drop",
    said: "inbox.drop.said",
    kept: "inbox.clash.there",
    other: "inbox.clash.away",
    take: "inbox.drop.yes",
    keep: "inbox.drop.no",
  },
} as const;

/**
 * A field he and an automation or an assistant wrote at once (docs/datos.md DT-16): his stayed, and the other's is
 * beside it, to put it or leave it. Every value is painted as plain text.
 */
function ClashCard({ p, clash, drop }: { p: Proposal; clash?: ClashProposal; drop?: string }) {
  const t = useStore((s) => s.t);
  const words = drop !== undefined ? WORDS.drop : clash?.late ? WORDS.late : WORDS.once;
  const who = drop ?? clash?.who ?? "";
  const device = /^user:(?!\?$)(.+)$/.exec(who)?.[1] ?? t("inbox.clash.someDevice");
  const name = useId();
  const { long } = useDayFormat();
  const title = p.card?.title || t("audit.oneRecord");
  // A value that is none has no row (confirm.ts): a field one of the two emptied is only in the other's.
  const theirs = p.view?.rows.filter((r) => r.arg.startsWith("values.")) ?? [];
  const only = (clash?.kept ?? []).filter((k) => !theirs.some((r) => r.arg === k.arg));
  const rows = [
    ...theirs.map((r) => ({ named: r, his: clash?.kept.find((k) => k.arg === r.arg), other: r })),
    ...only.map((k) => ({ named: k, his: k, other: undefined })),
  ];
  const at = (arg: string) => p.view?.rows.find((r) => r.arg === arg)?.value;
  const [type, id] = [at("type"), at("id")];
  const types = useStore((s) => s.dataTypes);
  const def = types?.find((x) => x.key === type || x.id === type);
  return (
    <section
      className="card proposal inbox-card detailed clash-proposal"
      // Also once the Bandeja names the card it takes the focus to (inboxFocus.ts).
      aria-labelledby={`${name}-kind ${name}-title`}
      {...pointAttrs({ kind: "proposal", id: p.id }, chipTitle(t(words.kind), title))}
    >
      <p className="inbox-kind" id={`${name}-kind`}>
        <Inbox size={12} strokeWidth={1.8} aria-hidden="true" />
        {t(words.kind)}
      </p>
      <header className="inbox-card-head">
        <h3 id={`${name}-title`}>
          {def && typeof id === "string" ? (
            <button
              type="button"
              className="link-btn clash-title"
              onClick={() => void openRow(def.id, id)}
            >
              {title}
            </button>
          ) : (
            title
          )}
        </h3>
      </header>
      <p className="inbox-what">{t(words.said, { who: whoName(t, who, clash?.name), device })}</p>
      {rows.map(({ named: r, his, other }) => {
        const field =
          r.arg === "values.$body" ? t("inbox.note") : (r.name ?? r.arg.replace(/^values\./, ""));
        const said = (x: ConfirmRow | undefined) =>
          (x && rowText(t, x, long)) || t("inbox.clash.empty");
        return (
          <dl key={r.arg} className="clash-field" aria-label={field}>
            <dt className="clash-name">{field}</dt>
            <dd>
              <span className="muted">{t(words.kept)}</span>
              <span className="clash-value">{said(his)}</span>
            </dd>
            <dd>
              <span className="muted">{t(words.other)}</span>
              <span className="clash-value">{said(other)}</span>
            </dd>
          </dl>
        );
      })}
      <div className="inbox-actions">
        <DecideButtons
          id={p.id}
          accept={() => void acceptProposal(p.id)}
          acceptLabel={t(words.take)}
          reject={() => void rejectProposal(p.id)}
          rejectLabel={t(words.keep)}
        />
      </div>
    </section>
  );
}

/** One thing of an event as he has it and as it would be; said once when it stays the same. */
function WasNow(o: { name: string; was: string; now: string; off?: boolean }) {
  const t = useStore((s) => s.t);
  const changes = o.was !== o.now;
  return (
    <dl className="clash-field">
      <dt className="clash-name">{o.name}</dt>
      <dd>
        {(changes || o.off) && <span className="muted">{t("inbox.follow.was")}</span>}
        <span className="clash-value">{o.was}</span>
      </dd>
      {changes && (
        <dd>
          <span className="muted">{t("inbox.follow.now")}</span>
          <span className="clash-value">{o.now}</span>
        </dd>
      )}
    </dl>
  );
}

/**
 * An event he already has that a later mail of its invitation moves or calls off (task 288, D-101): as he has it and
 * as it would be, one beside the other, and the mail that says it. Every value is painted as plain text.
 */
function FollowCard({ p, card, follow }: { p: Proposal; card: InboxCard; follow: FollowSaid }) {
  const t = useStore((s) => s.t);
  const name = useId();
  const { long, short } = useDayFormat();
  const { off, all, was, now, open } = follow;
  const kind = t(off ? "inbox.kind.off" : "inbox.kind.moved");
  const title = card.title || t("audit.oneRecord");
  const collection = `«${card.collection ?? ""}»`;
  const [before, after] = [spanText(long, was), spanText(long, now)];
  const said = (a: (string | null | false)[]) => a.filter(Boolean).join(" · ");
  const when = [said([follow.renamed, before]), said([follow.renamed && title, after])] as const;
  const nowhere = t("inbox.follow.nowhere");
  const { where } = follow;
  return (
    <section
      className="card proposal inbox-card detailed follow-proposal"
      // Also once the Bandeja names the card it takes the focus to (inboxFocus.ts).
      aria-labelledby={`${name}-kind ${name}-title`}
      {...pointAttrs({ kind: "proposal", id: p.id }, chipTitle(kind, title))}
    >
      <p className="inbox-kind" id={`${name}-kind`}>
        <Inbox size={12} strokeWidth={1.8} aria-hidden="true" />
        {kind}
      </p>
      <header className="inbox-card-head">
        <h3 id={`${name}-title`}>
          <button
            type="button"
            className="link-btn clash-title"
            onClick={() => void openRow(open.type, open.id)}
          >
            {title}
          </button>
        </h3>
      </header>
      <p className="inbox-what">
        {t(off ? "inbox.follow.off" : "inbox.follow.moved", { collection })}
      </p>
      <WasNow name={t("inbox.follow.when")} was={when[0]} now={off ? when[0] : when[1]} off={off} />
      {where && (
        <WasNow
          name={t("inbox.follow.where")}
          was={where.was || nowhere}
          now={where.now || nowhere}
        />
      )}
      {all && <p className="inbox-what">{seriesText(t, all)}</p>}
      {card.source && <MailSource source={card.source} earlier={card.earlier} />}
      {!off && now.day && card.context.length > 0 && (
        <MiniDays
          days={card.context}
          proposed={{ day: now.day, start: now.start, end: now.end, title }}
          short={short}
        />
      )}
      <div className="inbox-actions">
        <DecideButtons
          id={p.id}
          accept={() => void acceptProposal(p.id)}
          acceptLabel={t(off ? "inbox.follow.remove" : "inbox.follow.take")}
          reject={() => void rejectProposal(p.id)}
          rejectLabel={t("inbox.follow.keep")}
        />
      </div>
    </section>
  );
}

/**
 * A flow a model proposed (docs/flujos.md F5): its name, what starts it and what it changes, the flow drawn (what it
 * adds in `--accent`, what it takes away struck); «Activar» saves it as the user's and turns it on.
 */
function FlowProposalCard({ p, flow }: { p: Proposal; flow: FlowProposalView }) {
  const t = useStore((s) => s.t);
  const count = (c: "new" | "changed" | "removed") =>
    flow.nodes.filter((n) => n.change === c).length;
  const said = (c: "new" | "changed" | "removed") => {
    const n = count(c);
    return n ? t(n === 1 ? `inbox.flow.${c}.one` : `inbox.flow.${c}.n`, { n }) : null;
  };
  const steps = flow.nodes.filter((n) => n.change !== "removed").length;
  const summary = flow.changes
    ? [said("new"), said("changed"), said("removed")].filter(Boolean).join(" · ") ||
      t("inbox.flow.same")
    : t(steps === 1 ? "inbox.flow.steps.one" : "inbox.flow.steps", { n: steps });
  return (
    <section
      className="card proposal inbox-card detailed flow-proposal"
      {...pointAttrs(
        { kind: "proposal", id: p.id },
        chipTitle(t("inbox.kind.proposal"), flow.changes?.name ?? flow.name),
      )}
    >
      <p className="inbox-kind">
        <Inbox size={12} strokeWidth={1.8} aria-hidden="true" />
        {t("inbox.kind.flow")}
      </p>
      <header className="inbox-card-head">
        <h3>{flow.changes ? t("inbox.flow.change", { name: flow.changes.name }) : flow.name}</h3>
      </header>
      <p className="inbox-what">
        <span className="inbox-title">{triggerText(t, flow.trigger)}</span>
        <span className="muted"> · {summary}</span>
      </p>
      <FlowPreview flow={flow} />
      <div className="inbox-actions">
        <DecideButtons
          id={p.id}
          accept={() => void acceptProposal(p.id)}
          acceptLabel={t("inbox.flow.activate")}
          reject={() => void rejectProposal(p.id)}
        />
      </div>
    </section>
  );
}

/**
 * An automation a model proposed (docs/automatizaciones.md AU-140): its name, its steps in words and «Lo que podrá
 * hacer», inert. «Abrir borrador» is his hand: the server makes a draft from what it stored, every «Sí» lowered, and
 * the canvas opens it; nothing is published or turned on. A change over a draft that changed since is «Caducada» and
 * cannot be opened. Every name in it a model wrote, painted as plain text (A-01).
 */
function AutomationProposalCard({ p, auto }: { p: Proposal; auto: AutomationProposalView }) {
  const t = useStore((s) => s.t);
  const locale = localeOf(useStore((s) => s.settings.language) === "en" ? "en" : "es");
  const types = useStore((s) => s.dataTypes);
  const names = useMemo(
    () => Object.fromEntries((types ?? []).map((d) => [d.key, d.name])),
    [types],
  );
  const title = auto.changes ? t("inbox.flow.change", { name: auto.changes.name }) : auto.name;
  const can = auto.abilities.map((a) => abilityLine(t, a, (k) => names[k] ?? k, undefined, locale));
  return (
    <section
      className={`card proposal inbox-card detailed automation-proposal${auto.stale ? " stale" : ""}`}
      {...pointAttrs({ kind: "proposal", id: p.id }, chipTitle(t("inbox.kind.proposal"), title))}
    >
      <p className="inbox-kind">
        <Inbox size={12} strokeWidth={1.8} aria-hidden="true" />
        {t("inbox.kind.flow")}
        {auto.stale && (
          <span className="auto-proposal-stale">{t("inbox.automation.staleTag")}</span>
        )}
      </p>
      <header className="inbox-card-head">
        <h3>{title}</h3>
      </header>
      <ol className="auto-proposal-steps" aria-label={t("inbox.automation.steps")}>
        {auto.steps.map((s) => (
          <li key={s.id}>
            <span className="auto-proposal-type">{t(`auto.step.${s.type}`)}</span>
            {s.name && <span className="muted"> · {s.name}</span>}
          </li>
        ))}
      </ol>
      <div className="auto-proposal-can">
        <h4>{t("auto.pub.canTitle")}</h4>
        {can.length ? (
          <ul>
            {can.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        ) : (
          <p className="muted">{t("auto.pub.cannot")}</p>
        )}
      </div>
      <div className="inbox-actions">
        <DecideButtons
          id={p.id}
          accept={() => void openProposedAutomation(p.id)}
          acceptLabel={t("inbox.automation.open")}
          acceptBlocked={auto.stale}
          reject={() => void rejectProposal(p.id)}
        />
      </div>
    </section>
  );
}

/** A row's own card says too that an «Agente» chose it (AU-42), as the line of a run's one card does. */
const ByAgent = ({ asked }: { asked: RunProposal }) => {
  const t = useStore((s) => s.t);
  return asked.first[0]?.byAgent ? (
    <span className="run-asked-agent"> · {t("auto.conn.byAgent")}</span>
  ) : null;
};

function RecordProposalCard({ p, wide = false }: { p: Proposal; wide?: boolean }) {
  const t = useStore((s) => s.t);
  const c = p.card;
  const fmt = useDayFormat();
  const [more, setMore] = useState(c?.mode !== "compact");
  const fix = useCorrection(p);
  // A time Boni suggests for a task (the first free hour): one tap takes it, and it goes with the acceptance.
  const ask = c?.suggestedTime?.outcome === "ask" ? c.suggestedTime : null;
  const [takeTime, setTakeTime] = useKept("time", false);
  // The right button (I-17): the card's menu where the pointer is, with «Ver en el mapa» (I-25).
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const taken = takeTime && ask ? ask : null;
  // What it says, with what is being corrected in it.
  const now = fix.said();
  const start = now?.start ?? taken?.start ?? null;
  const end = now?.end ?? taken?.end ?? null;
  const when = now ? withEnd(whenText(t, fmt.long, now, start, end), fmt.long, now, c) : null;
  // What it was before a reply in the same thread moved it (task 46): the earlier card is gone, this one says it.
  const b = c?.before;
  const before =
    b && (b.day || b.start)
      ? `${b.day ? fmt.long(b.day) : ""}${b.start ? `${b.day ? ", " : ""}${b.start}${b.end ? `–${b.end}` : ""}` : ""}`
      : null;
  // What the calendar already has of it (task 51), or that it is done or past (task 73): said on the line; an
  // external event's id makes «Aceptar» «Enlazar», and the record is made linked to it (task 50).
  const state = stateOf(t, now);
  const same = sameOf(c);
  const overlaps = now?.calendar?.overlaps.length
    ? now.calendar.overlaps.map((o) => o.title).join(", ")
    : null;
  const link = c?.calendar?.already?.external ?? null;
  const edits = () => {
    const e = fix.edits();
    const timed = taken
      ? {
          ...(e ?? {}),
          values: {
            ...(e?.values ?? {}),
            [taken.startKey]: taken.start,
            ...(taken.endKey && taken.end ? { [taken.endKey]: taken.end } : {}),
          },
        }
      : e;
    return link ? { ...(timed ?? {}), link } : timed;
  };
  const body = p.view?.rows.find((r) => r.arg === "values.body" || r.arg.endsWith(".body"));
  const rest: ConfirmView | null = p.view
    ? {
        ...p.view,
        rows: p.view.rows.filter((r) => r !== body),
      }
    : null;
  // On the inbox's own page (more room), a detailed card from mail is two columns (decided 2026-10-23): the mail on
  // the left, the three days with the proposal on the right.
  const two = wide && more && c?.source?.kind === "mail" && !!c.day && c.context.length > 0;
  const where = headline(t, p, now);
  const source = (
    <>
      {(where || when) && (
        <p className="inbox-what">
          {where && <span className="inbox-title">{where}</span>}
          {when && <span className="muted"> · {when}</span>}
          {before && (
            <span className="muted inbox-before"> · {t("inbox.before", { when: before })}</span>
          )}
          {state && (
            <span className="inbox-already inbox-state" data-state={state.state}>
              {" "}
              · {state.text}
            </span>
          )}
          {same && <span className="inbox-same"> · {t("inbox.same", { what: same.text })}</span>}
          {overlaps && (
            <span className="muted inbox-overlap">
              {" "}
              · {t("inbox.overlaps", { title: overlaps })}
            </span>
          )}
          {ask && !takeTime && (
            <button
              type="button"
              className="btn ghost small inbox-time-ask"
              onClick={() => setTakeTime(true)}
            >
              {t("inbox.timeAsk", { start: ask.start })}
            </button>
          )}
        </p>
      )}
      {c?.invitation && <InvitationLines said={c.invitation} />}
      {c?.source?.kind === "mail" && <MailSource source={c.source} earlier={c.earlier} />}
    </>
  );
  const mail = more && c?.source?.kind === "mail" && (c.source.subject || c.source.excerpt) && (
    <div className="inbox-mail">
      {c.why && <Why why={c.why} />}
      {c.source.subject && <p className="inbox-subject">{c.source.subject}</p>}
      {c.source.excerpt && (
        <p className={`inbox-quote${two ? " long" : ""}`}>«{c.source.excerpt}»</p>
      )}
    </div>
  );
  // The day it goes to now; one the card did not bring (further than a day) has no drawing.
  const days = c && now?.day && c.context.some((d) => d.day === now.day) && (
    <MiniDays
      days={more && !two ? c.context.filter((d) => d.day === now.day) : c.context}
      proposed={{ day: now.day, start: now.start, end: now.end, title: now.title ?? "" }}
      short={fmt.short}
    />
  );
  const fields = (
    <>
      {more &&
        rest &&
        rest.rows.length > 0 &&
        (c ? (
          <FieldRows view={rest} card={c} day={fmt.long} outside={!!p.runRow} />
        ) : (
          <CallRows view={rest} />
        ))}
      {more && body && typeof body.value === "string" && (
        <div className="inbox-body">
          <MarkdownPreview text={body.value} />
        </div>
      )}
    </>
  );
  return (
    <section
      className={`card proposal inbox-card${more ? " detailed" : " compact"}${two ? " two" : ""}`}
      // A card can be pointed at for Boni (F9, `Ctrl+Shift+E`), by reference.
      {...pointAttrs(
        { kind: "proposal", id: p.id },
        chipTitle(t("inbox.kind.proposal"), c?.title || where),
      )}
      onContextMenu={(e) => {
        // Text chosen in the card keeps the browser's own menu (to copy it).
        if (window.getSelection()?.toString()) return;
        e.preventDefault();
        setMenu({ x: e.clientX, y: e.clientY });
      }}
    >
      {menu && (
        <PointMenu
          x={menu.x}
          y={menu.y}
          label={t("inbox.menu")}
          focusBack
          onClose={() => setMenu(null)}
        >
          {(close) => (
            <div className="menu-list" role="menu">
              <MenuRow
                label={t("inbox.open")}
                onClick={() => {
                  close();
                  void openProposal(p.id);
                }}
              />
              {/* A row of a run's proposal (AU-251): the run of its automation that asked it. */}
              {p.runRow && (
                <MenuRow
                  label={t("inbox.run.open")}
                  onClick={() => {
                    close();
                    const r = p.runRow as RunProposal;
                    showAutomation(r.automation, { run: r.run });
                  }}
                />
              )}
              {/* Its Recorrido: the map with the run that proposed it drawn on it (task 90). */}
              {p.run && (
                <MenuRow
                  label={t("log.trace")}
                  onClick={() => {
                    close();
                    showRun(p.run as string);
                  }}
                />
              )}
            </div>
          )}
        </PointMenu>
      )}
      <p className="inbox-kind">
        <Inbox size={12} strokeWidth={1.8} aria-hidden="true" />
        {t("inbox.kind.proposal")}
        {p.runRow && <ByAgent asked={p.runRow} />}
        {p.card?.by && <span> · {t("inbox.by", { name: p.card.by })}</span>}
      </p>
      <header className="inbox-card-head">
        <h3>{now?.title || where}</h3>
        {fix.button}
        <button
          type="button"
          className="icon-btn inbox-open"
          onClick={() => void openProposal(p.id)}
          title={t("inbox.open")}
          aria-label={t("inbox.open")}
        >
          <Maximize2 size={14} strokeWidth={1.8} />
        </button>
      </header>
      {two ? (
        <div className="inbox-two">
          <div className="inbox-col">
            {source}
            {mail}
            {fields}
          </div>
          <div className="inbox-col">{days}</div>
        </div>
      ) : (
        <>
          {source}
          {mail}
          {days}
          {fields}
        </>
      )}
      {/* «Más detalles» before what he can change (decided 2026-11-02): the mail above it, the correction below. */}
      <button
        type="button"
        className={`btn ghost small inbox-more${more ? " open" : ""}`}
        aria-expanded={more}
        onClick={() => setMore(!more)}
      >
        {more ? t("inbox.less") : t("inbox.more")}
        <ChevronDown size={13} strokeWidth={1.8} />
      </button>
      {fix.form}
      {more && p.runRow && <AcceptedLines asked={p.runRow} />}
      <div className="inbox-actions">
        <DecideButtons
          id={p.id}
          accept={() => fix.ready() && void acceptProposal(p.id, edits())}
          {...(link ? { acceptLabel: t("inbox.link") } : {})}
          {...(same
            ? {
                same: {
                  label: t("inbox.sameYes"),
                  run: () =>
                    fix.ready() &&
                    void acceptProposal(
                      p.id,
                      { ...(edits() ?? {}), ...same.as },
                      { same: same.title },
                    ),
                },
              }
            : {})}
          {...(c?.canMarkDone
            ? {
                done: () => fix.ready() && void acceptProposal(p.id, edits(), { done: true }),
              }
            : {})}
          reject={() => void rejectProposal(p.id)}
        />
        <span className="spacer" />
        {c?.wouldAccept && <WouldAccept />}
      </div>
    </section>
  );
}

const DAY_MS = 24 * 60 * 60_000;

/**
 * A question from background work (decided 2026-10-24): what Boni asks, where it came from, its options as pills or
 * a line to type in, and "Descartar" with how long it still waits. Painted as text from the server's values (what
 * came from outside keeps its mark); answering sends the choice's number or the typed text, never more.
 */
export function RequestCard({ r }: { r: InboxRequest }) {
  return <Part on={r}>{r.notice ? <NoticeCard r={r} /> : <QuestionCard r={r} />}</Part>;
}

/**
 * An «Avisar» whose «Por dónde» has «Bandeja» (AU-246): its text, the automation that sent it, and «Descartar»; it
 * waits for nothing, and the server says whether this device puts it away (any of the account, never a speaker).
 * The text is the step's, painted as plain text with its mark when it came from outside.
 */
function NoticeCard({ r }: { r: InboxRequest }) {
  const t = useStore((s) => s.t);
  const busy = useStore((s) => s.deciding[r.id]);
  const failed = useStore((s) => s.decideErrors[r.id]);
  const off = !!busy || !!failed?.gone;
  return (
    <section
      className="card inbox-card request-card notice-card"
      {...pointAttrs(
        { kind: "question", id: r.id },
        chipTitle(t("inbox.kind.notice"), textOf(r.ask.prompt)),
      )}
    >
      <p className="inbox-kind">
        <BellRing size={12} strokeWidth={1.8} aria-hidden="true" />
        {t("inbox.kind.notice")}
      </p>
      <h3 className="request-prompt">
        <ValueText p={r.ask.prompt} />
      </h3>
      <p className="inbox-source muted">
        {r.automation?.name
          ? t("inbox.ask.from", { name: r.automation.name })
          : t("inbox.run.unnamed")}
      </p>
      {r.mayAnswer !== false && (
        <div className="inbox-actions">
          <span className="spacer" />
          <button
            type="button"
            className={`btn ghost small decide-btn${busy === "reject" ? " busy" : ""}`}
            disabled={off}
            aria-busy={busy === "reject"}
            aria-label={busy === "reject" ? t("inbox.puttingAway") : undefined}
            onClick={() => void dismissRequest(r.id)}
          >
            <span className="decide-label">{t("inbox.putAway")}</span>
            {busy === "reject" && <span className="spinner" aria-hidden="true" />}
          </button>
        </div>
      )}
      {failed && (
        <p className="decide-error" role="alert">
          <span>{failed.text}</span>
          {failed.gone && (
            <button type="button" className="btn ghost small" onClick={() => dismissProposal(r.id)}>
              {t("inbox.dismiss")}
            </button>
          )}
        </p>
      )}
    </section>
  );
}

function QuestionCard({ r }: { r: InboxRequest }) {
  const t = useStore((s) => s.t);
  const busy = useStore((s) => s.deciding[r.id]);
  const failed = useStore((s) => s.decideErrors[r.id]);
  const lang = useStore((s) => s.settings.language);
  const [text, setText] = useKept("text", "");
  // A number that does not read as one says so (AU-222), as the chat's own question does.
  const [bad, setBad] = useState(false);
  // «Varias opciones» (an automation's «Preguntar», AU-125): the options ticked so far, by their number.
  const [ticked, setTicked] = useKept<number[]>("ticked", []);
  const off = !!busy || !!failed?.gone;
  // Whole days left, rounded (a new question says 7; less than half a day, "hoy").
  const days = Math.round((r.expires - Date.now()) / DAY_MS);
  const about = r.about;
  // What this device may do is the server's word, never a rule of this screen (decision 26): a card it may not
  // answer is read-only, with the reason, since putting it away follows the same rule.
  const answers = r.mayAnswer !== false;
  return (
    <section
      className="card inbox-card request-card"
      {...pointAttrs(
        { kind: "question", id: r.id },
        chipTitle(t("inbox.kind.question"), textOf(r.ask.prompt)),
      )}
    >
      <p className="inbox-kind">
        <HelpCircle size={12} strokeWidth={1.8} aria-hidden="true" />
        {t("inbox.kind.question")} ·{" "}
        {days >= 1 ? t("inbox.expiresIn", { n: days }) : t("inbox.expiresToday")}
      </p>
      <h3 className="request-prompt">
        <ValueText p={r.ask.prompt} />
      </h3>
      {about?.kind === "mail" && (
        <p className="inbox-source">
          <Mail size={13} strokeWidth={1.8} aria-hidden="true" />
          <span className="inbox-source-text" title={t("chat.fromOutside")}>
            {about.account ?? t("inbox.mail")}
            {about.from ? ` · ${about.from}` : ""}
            {about.subject ? ` · ${about.subject}` : ""}
          </span>
          {r.open && <MailTools open={r.open} />}
        </p>
      )}
      {about?.kind === "review" && <p className="inbox-source muted">{t("inbox.fromReview")}</p>}
      {about?.kind === "flow" && <p className="inbox-source muted">{about.flow}</p>}
      {r.automation && (
        // The automation that asks (AU-125), by its name: his words, plain text.
        <p className="inbox-source muted">
          {r.automation.name
            ? t("inbox.ask.from", { name: r.automation.name })
            : t("inbox.run.unnamed")}
        </p>
      )}
      {!answers ? (
        <p className="inbox-source muted">{t("inbox.ask.personalOnly")}</p>
      ) : r.ask.control === "file" ? (
        // «Un archivo» (AU-222), here since its conversation was deleted, maybe for good.
        <AskFile question={r.id} busy={off} answer={(file) => answerRequest(r.id, { file })} />
      ) : r.ask.control === "yesno" ? (
        // An automation's «Sí o no» (AU-125): the words are the app's, neither is the first.
        <div className="ask-options even">
          {([true, false] as const).map((yes) => (
            <button
              key={String(yes)}
              type="button"
              className={`pill${busy === "accept" ? " busy" : ""}`}
              disabled={off}
              onClick={() => void answerRequest(r.id, { yes })}
            >
              {t(yes ? "ask.yes" : "ask.no")}
            </button>
          ))}
        </div>
      ) : r.ask.control === "several" ? (
        <div className="ask-options">
          {r.ask.options.map((o, i) => (
            <button
              key={i}
              type="button"
              className={`pill${ticked.includes(i) ? " on" : ""}`}
              aria-pressed={ticked.includes(i)}
              disabled={off}
              onClick={() =>
                setTicked((l) => (l.includes(i) ? l.filter((x) => x !== i) : [...l, i]))
              }
            >
              <ValueText p={labelOf(o)} />
            </button>
          ))}
          <button
            type="button"
            className={`btn primary decide-btn${busy === "accept" ? " busy" : ""}`}
            disabled={off}
            onClick={() => void answerRequest(r.id, { choices: [...ticked].sort((a, b) => a - b) })}
          >
            <span className="decide-label">{t("inbox.send")}</span>
          </button>
        </div>
      ) : r.ask.control === "choice" ? (
        <div className="ask-options">
          {r.ask.options.map((o, i) => (
            <button
              key={i}
              type="button"
              className={`pill${busy === "accept" ? " busy" : ""}`}
              disabled={off}
              onClick={() => void answerRequest(r.id, { choice: i })}
            >
              <ValueText p={labelOf(o)} />
            </button>
          ))}
        </div>
      ) : (
        <form
          className="ask-text"
          onSubmit={(e) => {
            e.preventDefault();
            if (!text.trim()) return;
            // An automation's «Número» or «Fecha» (AU-222): a number as he writes it, a civil day.
            if (r.ask.control === "number") {
              const n = parseNumber(text, lang);
              if (n === null) return setBad(true);
              return void answerRequest(r.id, { number: n });
            }
            void answerRequest(r.id, r.ask.control === "date" ? { date: text } : { text });
          }}
        >
          {/* Never a password field: Boni does not ask for secrets here (docs/nucleo.md, 7.5). */}
          <input
            type={r.ask.control === "date" ? "date" : "text"}
            inputMode={r.ask.control === "number" ? "decimal" : undefined}
            value={text}
            maxLength={r.ask.control === "date" ? undefined : r.ask.control === "number" ? 40 : 500}
            disabled={off}
            aria-label={
              r.ask.control === "number"
                ? t("ask.number")
                : r.ask.control === "date"
                  ? t("ask.date")
                  : t("ask.answer")
            }
            aria-invalid={bad || undefined}
            onChange={(e) => {
              setText(e.target.value);
              setBad(false);
            }}
          />
          <button
            type="submit"
            className={`btn primary decide-btn${busy === "accept" ? " busy" : ""}`}
            disabled={off || !text.trim()}
            aria-busy={busy === "accept"}
            aria-label={busy === "accept" ? t("inbox.answering") : undefined}
          >
            <span className="decide-label">{t("inbox.send")}</span>
            {busy === "accept" && <span className="spinner" aria-hidden="true" />}
          </button>
        </form>
      )}
      {bad && <p className="turn-error">{t("ask.badNumber")}</p>}
      {answers && (
        <div className="inbox-actions">
          {busy === "accept" && r.ask.control === "choice" && (
            <span className="muted small" role="status">
              {t("inbox.answering")}
            </span>
          )}
          <span className="spacer" />
          <button
            type="button"
            className={`btn ghost small decide-btn${busy === "reject" ? " busy" : ""}`}
            disabled={off}
            title={t("inbox.putAwayHelp")}
            aria-busy={busy === "reject"}
            aria-label={busy === "reject" ? t("inbox.puttingAway") : undefined}
            onClick={() => void dismissRequest(r.id)}
          >
            <span className="decide-label">{t("inbox.putAway")}</span>
            {busy === "reject" && <span className="spinner" aria-hidden="true" />}
          </button>
        </div>
      )}
      {failed && (
        <p className="decide-error" role="alert">
          <span>{failed.text}</span>
          {failed.gone && (
            <button type="button" className="btn ghost small" onClick={() => dismissProposal(r.id)}>
              {t("inbox.dismiss")}
            </button>
          )}
        </p>
      )}
    </section>
  );
}

/**
 * Boni would have accepted this one alone (decided 2026-10-23: measured before it is ever turned on): a quiet mark,
 * explained on hover; the Registro says how often it would have been right.
 */
function WouldAccept() {
  const t = useStore((s) => s.t);
  return (
    <span className="would-accept" title={t("inbox.wouldAcceptHelp")}>
      <Sparkles size={12} strokeWidth={1.8} aria-hidden="true" />
      {t("inbox.wouldAccept")}
    </span>
  );
}

/**
 * Aceptar, Marcar como hecha and Rechazar of one proposal: the one clicked turns into a spinner while the server answers (decided
 * 2026-10-23), both stay off meanwhile, and other cards can be decided. A failure says why under them; one that
 * can no longer be decided (stale, already decided) can be taken out of the list.
 */
/** «Clase IPM, 17:00–18:00»: an entry of the calendar as a card names it (tasks 51 and 58). */
const entryText = (a: { title: string; start: string | null; end: string | null }): string =>
  `${a.title}${a.start ? `, ${a.start}${a.end ? `–${a.end}` : ""}` : ""}`;

/** «Ya en el calendario: Clase IPM, 17:00–18:00»: the entry the calendar already has of a proposal (task 51). */
function alreadyText(c: InboxCard | null): string | null {
  const a = c?.calendar?.already;
  return a ? entryText(a) : null;
}

type T = ReturnType<typeof useStore.getState>["t"];
/**
 * The card's word, checked each time it is seen (task 73): «Hecho» (the same task, done), «Ya está en el
 * calendario: …», «Pasado» (its day or hour has gone by). Nothing takes the card out: the owner decides.
 */
function stateOf(t: T, c: InboxCard | null): { state: string; text: string } | null {
  const already = alreadyText(c);
  const s = c?.now.state ?? null;
  if (s === "done")
    return {
      state: "done",
      text: already ? t("inbox.state.doneWhat", { what: already }) : t("inbox.state.done"),
    };
  if (s === "past") return { state: "past", text: t("inbox.state.past") };
  return already ? { state: "calendar", text: t("inbox.already", { what: already }) } : null;
}
/** Its day by its name and number, with «Hoy», «Mañana» or «Ayer» in front when it is one of those (task 73). */
function whenText(
  t: T,
  long: (day: string) => string,
  c: InboxCard,
  start: string | null,
  end: string | null,
): string | null {
  if (!c.day) return null;
  const near =
    c.now.fromToday === 0
      ? t("inbox.today")
      : c.now.fromToday === 1
        ? t("inbox.tomorrow")
        : c.now.fromToday === -1
          ? t("inbox.yesterday")
          : null;
  return `${near ? `${near}, ` : ""}${long(c.day)}${start ? `, ${start}${end ? `–${end}` : ""}` : ""}`;
}

/** When it is, with the day it ends when that is another one; not while he corrects its day, whose end goes with it. */
function withEnd(
  when: string | null,
  long: (day: string) => string,
  now: InboxCard,
  card: InboxCard | null,
): string | null {
  const until = card?.invitation?.until;
  if (!when || !until || now.day !== card.day || now.end) return when;
  return `${when} – ${long(until.day)}${until.time ? `, ${until.time}` : ""}`;
}

/** How an invitation repeats, and what of it his collection does not keep (D-102). */
function InvitationLines({ said }: { said: InvitationSaid }) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const { long } = useDayFormat();
  return invitationLines(t, long, lang, said).map((x) => (
    <p key={x} className="inbox-what muted">
      {x}
    </p>
  ));
}

/**
 * The entry a proposal may be («Posible duplicado: «Quedada cafe, 16:00–17:00»», task 58) and how «Es el mismo» accepts it: linked
 * to the external event, or into the record (what the record lacks, the server decides).
 */
function sameOf(
  c: InboxCard | null,
): { title: string; text: string; as: { link: string } | { into: string } } | null {
  const s = c?.calendar?.same;
  if (!s || c?.calendar?.already) return null;
  if (s.external) return { title: s.title, text: entryText(s), as: { link: s.external } };
  if (s.id) return { title: s.title, text: entryText(s), as: { into: s.id } };
  return null;
}

function DecideButtons({
  id,
  accept,
  acceptLabel,
  acceptBlocked,
  same,
  done,
  reject,
  rejectLabel,
}: {
  id: string;
  accept: () => void;
  /** The proposal cannot be taken as it is (an automation's «Caducada», AU-140): only «Rechazar». */
  acceptBlocked?: boolean;
  /** «Enlazar» (task 51) where accepting links the record to an event the calendar already has. */
  acceptLabel?: string;
  /** «Es el mismo» (task 58): the proposal goes into the entry the calendar already has at that moment. */
  same?: { label: string; run: () => void };
  /** "Marcar como hecha": only where the proposal can be made already done. */
  done?: () => void;
  reject: () => void;
  /** «No» of «¿Lo recuerdo?». */
  rejectLabel?: string;
}) {
  const t = useStore((s) => s.t);
  const busy = useStore((s) => s.deciding[id]);
  const failed = useStore((s) => s.decideErrors[id]);
  return (
    <>
      {same && (
        <button
          type="button"
          className="btn decide-btn"
          disabled={!!busy || !!failed?.gone}
          onClick={same.run}
        >
          <span className="decide-label">{same.label}</span>
        </button>
      )}
      <button
        type="button"
        className={`btn primary decide-btn${busy === "accept" ? " busy" : ""}`}
        disabled={!!busy || !!failed?.gone || !!acceptBlocked}
        aria-busy={busy === "accept"}
        aria-label={busy === "accept" ? t("inbox.accepting") : undefined}
        data-boni-action="inbox.accept"
        onClick={accept}
      >
        <span className="decide-label">{acceptLabel ?? t("inbox.accept")}</span>
        {busy === "accept" && <span className="spinner" aria-hidden="true" />}
      </button>
      {done && (
        <button
          type="button"
          className={`btn decide-btn${busy === "done" ? " busy" : ""}`}
          disabled={!!busy || !!failed?.gone}
          aria-busy={busy === "done"}
          aria-label={t(busy === "done" ? "inbox.markingDone" : "inbox.done")}
          title={t("inbox.done")}
          onClick={done}
        >
          <span className="decide-label">{t("inbox.doneShort")}</span>
          {busy === "done" && <span className="spinner" aria-hidden="true" />}
        </button>
      )}
      <button
        type="button"
        className={`btn decide-btn${busy === "reject" ? " busy" : ""}`}
        disabled={!!busy || !!failed?.gone}
        aria-busy={busy === "reject"}
        aria-label={busy === "reject" ? t("inbox.rejecting") : undefined}
        data-boni-action="inbox.reject"
        onClick={reject}
      >
        <span className="decide-label">{rejectLabel ?? t("inbox.reject")}</span>
        {busy === "reject" && <span className="spinner" aria-hidden="true" />}
      </button>
      {failed && (
        <p className="decide-error" role="alert">
          <span>{failed.text}</span>
          {failed.gone && (
            <button type="button" className="btn ghost small" onClick={() => dismissProposal(id)}>
              {t("inbox.dismiss")}
            </button>
          )}
        </p>
      )}
    </>
  );
}

/** A field's value as a person reads it. */
function rowText(t: T, r: ConfirmRow, day: (d: string) => string): string {
  const value = r.detail ?? r.value;
  if (value === null || value === undefined) return "";
  const text = r.box
    ? t(value === "true" ? "inbox.yes" : "inbox.no")
    : typeof value === "string"
      ? value
      : typeof value === "boolean"
        ? t(value ? "inbox.yes" : "inbox.no")
        : JSON.stringify(value);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? day(text) : text;
}

/**
 * The proposal's fields, each with its name and value: where it came from is said once (the source line), not on
 * every row (decided 2026-10-22). What will not be applied says so. Text only.
 */
function FieldRows({
  view,
  card,
  day,
  all = false,
  outside = false,
}: {
  view: ConfirmView;
  card: InboxCard;
  day: (d: string) => string;
  /** Every value, the title and the day too (the proposal's own page). */
  all?: boolean;
  /** Each value that came from outside says so (a row of a run's proposal, AU-251, as its summary card did). */
  outside?: boolean;
}) {
  const t = useStore((s) => s.t);
  // What the card's line already says (the title, the day, the times) is not repeated below it.
  const said = new Set(all ? [] : [card.title, card.day, card.start, card.end].filter(Boolean));
  const rows = view.rows.filter(
    (r) =>
      r.arg !== "type" && r.role !== "type" && !(typeof r.value === "string" && said.has(r.value)),
  );
  if (!rows.length) return null;
  return (
    <dl className="inbox-fields">
      {rows.map((r) => {
        const ignored = r.arg === "ignored" || r.arg.startsWith("ignored");
        const name = ignored
          ? t("inbox.notApplied")
          : (r.name ??
            functionRowName(t, r.arg) ??
            r.arg.replace(/^values\./, "").replace(/^id$/, () => t("inbox.element")));
        return (
          <div key={r.arg} className={`inbox-field${ignored ? " warn" : ""}`}>
            <dt>{name}</dt>
            <dd>
              {rowText(t, r, day)}
              {outside && r.integrity === "external" && (
                <span className="run-asked-outside">{t("inbox.run.outside")}</span>
              )}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

/**
 * A mail's two icons at the end of its card's line (tasks 68 and 74), on a proposal's card and a question's: the mail
 * kept in Boni, seen without leaving the Bandeja (the desktop's peek, else the side panel), and, from a Gmail mailbox,
 * that very mail in Gmail. Never shrunk by a long sender.
 */
function MailTools({ open }: { open: { type: string; id: string } }) {
  const t = useStore((s) => s.t);
  const [gmail, setGmail] = useState(false);
  useEffect(() => {
    let live = true;
    void mailboxHost().then((h) => live && setGmail(!!h && webmailOf(h) === "gmail"));
    return () => {
      live = false;
    };
  }, []);
  return (
    <span className="inbox-source-tools">
      <button
        type="button"
        className="icon-btn inbox-see-mail"
        title={t("inbox.seeMail")}
        aria-label={t("inbox.seeMail")}
        onClick={() => peekMail(open)}
      >
        <KeptMail />
      </button>
      {gmail && (
        <button
          type="button"
          className="icon-btn inbox-webmail"
          title={t("inbox.inGmail")}
          aria-label={t("inbox.inGmail")}
          onClick={() => void openWebmail(open.id)}
        >
          <GmailMark />
        </button>
      )}
    </span>
  );
}

/**
 * Where a mail proposal came from (mailbox and sender), with its two icons (`MailTools`, tasks 68 and 74). When the
 * proposal also comes from earlier mails of its thread, «+N correos» shows them, each opening as the card's mail does.
 */
function MailSource({
  source,
  earlier,
}: {
  source: Extract<InboxCard["source"], { kind: "mail" }>;
  earlier: InboxCard["earlier"];
}) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const [showEarlier, setShowEarlier] = useState(false);
  const day = (at: string | null) => {
    const ms = at ? Date.parse(at) : Number.NaN;
    return Number.isFinite(ms) ? dayText(at, lang) : "";
  };
  return (
    <>
      <p className="inbox-source">
        <Mail size={13} strokeWidth={1.8} aria-hidden="true" />
        <span className="inbox-source-text">
          {source.account ?? t("inbox.mail")}
          {source.from ? ` · ${source.from}` : ""}
        </span>
        {source.read && <span className="muted inbox-read">· {t("inbox.read")}</span>}
        {earlier.length > 0 && (
          <button
            type="button"
            className="btn ghost small inbox-earlier-toggle"
            aria-expanded={showEarlier}
            onClick={() => setShowEarlier(!showEarlier)}
          >
            {earlier.length === 1
              ? t("inbox.earlier.one")
              : t("inbox.earlier", { n: earlier.length })}
          </button>
        )}
        {source.open && <MailTools open={source.open} />}
      </p>
      {showEarlier && (
        <ul className="inbox-earlier">
          {earlier.map((e) => (
            <li key={e.open.id}>
              <button
                type="button"
                className="inbox-earlier-mail"
                title={t("inbox.seeMail")}
                onClick={() => peekMail(e.open)}
              >
                <span className="inbox-earlier-from">{e.from}</span>
                <span className="inbox-earlier-subject">{e.subject}</span>
                <span className="inbox-earlier-at">{day(e.at)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** Why the proposal was made: the mail's words (in quotes only when the server found them in the mail). */
function Why({ why }: { why: NonNullable<InboxCard["why"]> }) {
  const t = useStore((s) => s.t);
  return (
    <p className="inbox-why" title={why.verbatim ? undefined : t("inbox.whySummary")}>
      <span className="inbox-why-label">{t("inbox.why")}: </span>
      {why.verbatim ? `«${why.text}»` : why.text}
    </p>
  );
}

/**
 * A proposal on a page of its own (decided 2026-10-23: its row could not be opened), read-only: what it would add
 * with every value and its note, why it was made, where it came from (with "Ver correo") and the days around it.
 * Accepted or rejected here, it goes back to where it was opened from.
 */
export function ProposalPage({ id, onDone }: { id: string; onDone?: () => void }) {
  const t = useStore((s) => s.t);
  const p = useStore((s) => s.inbox.find((x) => x.id === id));
  const loading = useStore((s) => s.inboxLoading);
  if (!p)
    return (
      <div className="content proposal-page">
        {!loading && <p className="muted center-note">{t("inbox.gone")}</p>}
      </div>
    );
  if (p.flow)
    return (
      <div className="content proposal-page">
        <FlowProposalCard p={p} flow={p.flow} />
      </div>
    );
  if (p.automation)
    return (
      <div className="content proposal-page">
        <AutomationProposalCard p={p} auto={p.automation} />
      </div>
    );
  if (p.tool === MEMORY)
    return (
      <div className="content proposal-page">
        <MemoryProposalCard p={p} />
      </div>
    );
  if (p.clash || p.drop)
    return (
      <div className="content proposal-page">
        <ClashCard
          p={p}
          {...(p.clash ? { clash: p.clash } : {})}
          {...(p.drop ? { drop: p.drop.who } : {})}
        />
      </div>
    );
  if (p.card?.follow)
    return (
      <div className="content proposal-page">
        <FollowCard p={p} card={p.card} follow={p.card.follow} />
      </div>
    );
  if (p.runAsked)
    return (
      <div className="content proposal-page">
        <RunProposalCard p={p} asked={p.runAsked} />
      </div>
    );
  return <ProposalPageOf p={p} onDone={onDone} />;
}

function ProposalPageOf({ p, onDone }: { p: Proposal; onDone?: () => void }) {
  const t = useStore((s) => s.t);
  const id = p.id;
  const fmt = useDayFormat();
  const fix = useCorrection(p);
  const c = p.card;
  const body = p.view?.rows.find((r) => r.arg === "values.body" || r.arg.endsWith(".body"));
  const rows: ConfirmView | null = p.view
    ? {
        ...p.view,
        rows: p.view.rows.filter((r) => r !== body),
      }
    : null;
  const state = stateOf(t, c);
  const same = sameOf(c);
  const link = c?.calendar?.already?.external ?? null;
  const decide = async (how: "accept" | "done" | "reject" | "same") => {
    if (how !== "reject" && !fix.ready()) return;
    const e = fix.edits();
    const { inbox, requests } = useStore.getState();
    const at = inboxOrder(inbox, requests).findIndex((x) => "p" in x && x.p.id === id);
    await (how === "reject"
      ? rejectProposal(id)
      : how === "same" && same
        ? acceptProposal(id, { ...(e ?? {}), ...same.as }, { same: same.title })
        : acceptProposal(id, link ? { ...(e ?? {}), link } : e, { done: how === "done" }));
    const s = useStore.getState();
    // A failed decision stays on the page, saying why under its buttons.
    if (s.decideErrors[id]) return;
    if (s.view.kind === "proposal" && s.view.id === id) {
      closeProposal();
      // Back on the Bandeja, or with it beside: its next card.
      useStore.setState({ cardFocus: { at } });
    }
    onDone?.();
  };
  return (
    <div className="content proposal-page">
      <header className="pp-head">
        <p className="pp-kind">
          <span className="ghost-tag">{t("ghost.proposed")}</span>
          <span className="muted">
            {headline(t, p, c)}
            {p.runRow && <ByAgent asked={p.runRow} />}
          </span>
          {c?.wouldAccept && <WouldAccept />}
        </p>
        <div className="pp-title-row">
          <h2 className="pp-title">{c?.title ?? headline(t, p, c)}</h2>
          {fix.button}
          {/* Its Recorrido: the map with the run that proposed it drawn on it (task 90). */}
          {p.run && (
            <button
              type="button"
              className="btn ghost small"
              onClick={() => showRun(p.run as string)}
            >
              {t("log.trace")}
            </button>
          )}
        </div>
        {(c?.day || state) && (
          <p className="inbox-what">
            {c && withEnd(whenText(t, fmt.long, c, c.start, c.end), fmt.long, c, c)}
            {state && (
              <span className="inbox-already inbox-state" data-state={state.state}>
                {c?.day ? " · " : ""}
                {state.text}
              </span>
            )}
          </p>
        )}
        {same && <p className="inbox-same">{t("inbox.same", { what: same.text })}</p>}
        {c?.invitation && <InvitationLines said={c.invitation} />}
      </header>
      {rows && rows.rows.length > 0 && (
        <section className="pp-section">
          <h3>{t("inbox.properties")}</h3>
          {c ? (
            <FieldRows view={rows} card={c} day={fmt.long} all outside={!!p.runRow} />
          ) : (
            <CallRows view={rows} />
          )}
        </section>
      )}
      {body && typeof body.value === "string" && body.value.trim() && (
        <section className="pp-section">
          <h3>{t("inbox.note")}</h3>
          <div className="inbox-body">
            <MarkdownPreview text={body.value} />
          </div>
        </section>
      )}
      {c?.why && (
        <section className="pp-section">
          <h3>{t("inbox.why")}</h3>
          <p className={`pp-why${c.why.verbatim ? " verbatim" : ""}`}>
            {c.why.verbatim ? `«${c.why.text}»` : c.why.text}
          </p>
          {!c.why.verbatim && <p className="muted small">{t("inbox.whySummary")}</p>}
        </section>
      )}
      {c?.source && (
        <section className="pp-section">
          <h3>{t("inbox.origin")}</h3>
          <MailSource source={c.source} earlier={c.earlier} />
          {c.source.subject && <p className="inbox-subject">{c.source.subject}</p>}
          {c.source.excerpt && <p className="inbox-quote long">«{c.source.excerpt}»</p>}
        </section>
      )}
      {c?.day && c.context.length > 0 && (
        <section className="pp-section">
          <h3>{t("inbox.days")}</h3>
          <MiniDays
            days={c.context}
            proposed={{ day: c.day, start: c.start, end: c.end, title: c.title ?? "" }}
            short={fmt.short}
          />
        </section>
      )}
      {fix.form}
      {p.runRow && <AcceptedLines asked={p.runRow} />}
      <div className="inbox-actions">
        <DecideButtons
          id={id}
          accept={() => void decide("accept")}
          {...(link ? { acceptLabel: t("inbox.link") } : {})}
          {...(same ? { same: { label: t("inbox.sameYes"), run: () => void decide("same") } } : {})}
          {...(c?.canMarkDone ? { done: () => void decide("done") } : {})}
          reject={() => void decide("reject")}
        />
      </div>
    </div>
  );
}

/**
 * The days around the proposal: what is already there, in time order, and the proposal among it with a dashed
 * border (an entry without time first, as a day's task). A list, not a scaled grid: readable in a narrow panel.
 */
function MiniDays({
  days,
  proposed,
  short,
}: {
  days: InboxCard["context"];
  proposed: { day: string; start: string | null; end: string | null; title: string };
  short: (day: string) => string;
}) {
  const t = useStore((s) => s.t);
  const MAX = 5;
  return (
    <div
      className="mini-days"
      style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}
    >
      {days.map((d) => {
        const items = [
          ...d.items.map((i) => ({ ...i, proposed: false })),
          ...(d.day === proposed.day ? [{ ...proposed, proposed: true }] : []),
        ].sort((a, b) => (a.start ?? "").localeCompare(b.start ?? ""));
        const shown = items.slice(0, MAX);
        if (items.length > MAX && !shown.some((i) => i.proposed)) {
          const mine = items.find((i) => i.proposed);
          if (mine) shown[MAX - 1] = mine;
        }
        return (
          <div key={d.day} className={`mini-day${d.day === proposed.day ? " target" : ""}`}>
            <div className="mini-day-head">{short(d.day)}</div>
            {items.length === 0 && <div className="mini-empty muted">{t("inbox.free")}</div>}
            {shown.map((i, n) => (
              <div
                key={`${i.title}-${n}`}
                className={`mini-item${i.proposed ? " proposed" : ""}`}
                title={i.title}
              >
                {i.start && <span className="mini-time">{i.start}</span>}
                <span className="mini-title">{i.title || t("page.untitled")}</span>
              </div>
            ))}
            {items.length > MAX && (
              <div className="mini-more muted">
                {t("inbox.moreItems", { n: items.length - MAX })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** A note's Markdown as reading text (headings, lists, to-dos, quotes, code): never HTML, never a link followed. */
function MarkdownPreview({ text }: { text: string }) {
  const blocks = markdownToBlocks(text).slice(0, 60);
  return (
    <div className="md-preview">
      {blocks.map((b) => {
        switch (b.type) {
          case "heading":
            return (
              <p key={b.id} className={`md-h md-h${b.level ?? 1}`}>
                {b.text}
              </p>
            );
          case "bullet":
          case "numbered":
            return (
              <p key={b.id} className="md-li">
                {b.type === "bullet" ? "• " : "· "}
                {b.text}
              </p>
            );
          case "todo":
            return (
              <p key={b.id} className="md-li">
                {b.done ? "☑ " : "☐ "}
                {b.text}
              </p>
            );
          case "quote":
            return (
              <p key={b.id} className="md-quote">
                {b.text}
              </p>
            );
          case "code":
            return (
              <pre key={b.id} className="md-code">
                {b.text}
              </pre>
            );
          case "divider":
            return <hr key={b.id} />;
          default:
            return "text" in b ? (
              <p key={b.id} className="md-p">
                {String(b.text)}
              </p>
            ) : null;
        }
      })}
    </div>
  );
}
