/**
 * The calendar's dialogs: Settings, a calendar's properties and its calendar view (which column plays which role), the
 * command palette and the help.
 */
import {
  assignRole,
  type CalendarView,
  type Collection,
  calendarDefs,
  candidateColumns,
  civilFromDays,
  columnOfRole,
  daysAround,
  formatMinute,
  isRequired,
  NAME_MAX,
  occurrenceDays,
  occurrenceId,
  type PropertyDef,
  type PropertyType,
  parseQuickEvent,
  rolesOf,
  type SelectOption,
  setDoneValues,
  timedSpan,
  toLocal,
  type When,
  whenStartDay,
} from "@boni/calendar";
import { MAX_TEXT } from "@boni/entities";
import { Plus, Search, Trash2, X } from "lucide-react";
import { Fragment, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { COLORS, colorName } from "../colors.ts";
import { dayText } from "../dateText.ts";
import { type DefinitionEdit, freeName, withEdits } from "../definitionEdits.ts";
import { findInApp, getHost } from "../host.ts";
import { formatNumber, type Key, t } from "../i18n.ts";
import { nearestFirst } from "../nearest.ts";
import { recurrenceLabel } from "../recurrence.ts";
import { useApp } from "../store.ts";
import { TIMEZONES } from "../zones.ts";
import { DesktopSettings } from "./DesktopSettings.tsx";
import { DoneSettings } from "./DoneSettings.tsx";
import { ExternalSettings } from "./ExternalSettings.tsx";
import { ChoicePicker, DraftInput } from "./fields.tsx";
import { LanguageSetting } from "./LanguageSetting.tsx";
import { CalendarReminders, RemindersSettings } from "./Reminders.tsx";
import { ServerSettings } from "./ServerSettings.tsx";
import { Segmented, Setting, SettingSelect } from "./Setting.tsx";
import { useDialog } from "./useDialog.ts";
import { openByKeys } from "./useEventKeys.ts";

export function Modal({
  title,
  onClose,
  children,
  tabs,
  wide = false,
  small = false,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** Between the head and what scrolls. */
  tabs?: ReactNode;
  wide?: boolean;
  /** As the boxes that ask one thing. */
  small?: boolean;
}) {
  const box = useDialog(onClose);
  // The press closes it before the field being typed in is left: left first, so that its text is saved.
  const onDown = (e: React.MouseEvent) => {
    if (e.target !== e.currentTarget) return;
    findInApp(".modal :focus")?.blur();
    onClose();
  };
  return (
    <div className="scrim" onMouseDown={onDown}>
      <div
        ref={box}
        className={`modal ${wide ? "wide" : ""} ${small ? "scope" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="modal-head">
          <h2>{title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} title={t("event.close")}>
            <X size={16} />
          </button>
        </div>
        {tabs}
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

interface Section {
  id: "look" | "time" | "data" | "external" | "reminders" | "desktop";
  name: Key;
  body: ReactNode;
}

/** Settings: every section one under another; on a phone, one at a time, under a tab each. */
export function SettingsModal() {
  const compact = useApp((s) => s.compact);
  const focus = useApp((s) => s.settingsFocus);
  const [tab, setTab] = useState<Section["id"]>(focus === "feeds" ? "external" : (focus ?? "look"));
  const close = () => useApp.getState().set({ settingsOpen: false });
  const all: (Section | false)[] = [
    { id: "look", name: "settings.appearance", body: <LookSettings /> },
    { id: "time", name: "settings.time", body: <TimeSettings /> },
    { id: "data", name: "settings.data", body: <ServerSettings /> },
    { id: "external", name: "settings.external", body: <ExternalSettings /> },
    { id: "reminders", name: "settings.reminders", body: <RemindersSettings /> },
    !!getHost().desktop && {
      id: "desktop",
      name: "settings.desktop",
      body: <DesktopSettings />,
    },
  ];
  const sections = all.filter((x) => x !== false);
  if (!compact)
    return (
      <Modal title={t("settings.title")} onClose={close}>
        {sections.map((x) => (
          <Fragment key={x.id}>
            <h3>{t(x.name)}</h3>
            {x.body}
          </Fragment>
        ))}
      </Modal>
    );
  const on = sections.find((x) => x.id === tab) ?? sections[0];
  const tabs = (
    <div className="tabs" role="tablist" aria-label={t("settings.title")}>
      {sections.map((x) => (
        <button
          type="button"
          key={x.id}
          role="tab"
          aria-selected={x === on}
          className={x === on ? "on" : ""}
          onClick={(e) => {
            setTab(x.id);
            e.currentTarget.scrollIntoView({ block: "nearest", inline: "center" });
          }}
        >
          {t(x.name)}
        </button>
      ))}
    </div>
  );
  return (
    <Modal title={t("settings.title")} onClose={close} tabs={tabs}>
      <div role="tabpanel" aria-label={on && t(on.name)}>
        {on?.body}
      </div>
    </Modal>
  );
}

function LookSettings() {
  const settings = useApp((s) => s.settings);
  const set = useApp((s) => s.setSettings);
  return (
    <>
      <Setting label={t("settings.theme")}>
        <Segmented
          value={settings.theme}
          onChange={(v) => set({ theme: v })}
          options={[
            { v: "dark", label: t("settings.theme.dark") },
            { v: "light", label: t("settings.theme.light") },
            { v: "system", label: t("settings.theme.system") },
          ]}
        />
      </Setting>
      <Setting label={t("settings.density")}>
        <Segmented
          value={settings.density}
          onChange={(v) => set({ density: v })}
          options={[
            { v: "compact", label: t("settings.density.compact") },
            { v: "comfortable", label: t("settings.density.comfortable") },
          ]}
        />
      </Setting>
      <LanguageSetting />
    </>
  );
}

function TimeSettings() {
  const settings = useApp((s) => s.settings);
  const set = useApp((s) => s.setSettings);
  const tzs = TIMEZONES.includes(settings.tz) ? TIMEZONES : [settings.tz, ...TIMEZONES];
  return (
    <>
      <Setting label={t("settings.firstDay")}>
        <Segmented
          value={settings.firstDay}
          onChange={(v) => set({ firstDay: v })}
          options={[
            { v: 1, label: t("settings.monday") },
            { v: 0, label: t("settings.sunday") },
          ]}
        />
      </Setting>
      <Setting label={t("settings.hourFormat")}>
        <Segmented
          value={settings.h24}
          onChange={(v) => set({ h24: v })}
          options={[
            { v: true, label: t("settings.h24") },
            { v: false, label: t("settings.h12") },
          ]}
        />
      </Setting>
      <Setting label={t("settings.timezone")}>
        <SettingSelect
          className="select"
          value={settings.tz}
          onChange={(e) => set({ tz: e.target.value })}
        >
          {tzs.map((z) => (
            <option key={z} value={z}>
              {z.replace(/_/g, " ")}
            </option>
          ))}
        </SettingSelect>
      </Setting>
      <Setting label={t("settings.secondTz")}>
        <SettingSelect
          className="select"
          value={settings.secondTz ?? ""}
          onChange={(e) => set({ secondTz: e.target.value || null })}
        >
          <option value="">{t("settings.none")}</option>
          {TIMEZONES.filter((z) => z !== settings.tz).map((z) => (
            <option key={z} value={z}>
              {z.replace(/_/g, " ")}
            </option>
          ))}
        </SettingSelect>
      </Setting>
      <Setting label={t("settings.weekNumbers")}>
        <Segmented
          value={settings.weekNumbers}
          onChange={(v) => set({ weekNumbers: v })}
          options={[
            { v: false, label: "No" },
            { v: true, label: locale() === "es" ? "Sí" : "Yes" },
          ]}
        />
      </Setting>
      <Setting label={t("settings.defaultDuration")}>
        <Segmented
          value={settings.defaultDuration}
          onChange={(v) => set({ defaultDuration: v })}
          options={[15, 30, 45, 60, 90].map((v) => ({ v, label: String(v) }))}
        />
      </Setting>
      <Setting label={t("settings.snap")}>
        <Segmented
          value={settings.snap}
          onChange={(v) => set({ snap: v })}
          options={[5, 10, 15, 30].map((v) => ({ v, label: String(v) }))}
        />
      </Setting>
    </>
  );
}

const locale = () => useApp.getState().settings.locale;

const TYPES: PropertyType[] = [
  "text",
  "number",
  "select",
  "multiselect",
  "checkbox",
  "date",
  "url",
  "project",
];
export function SchemaEditor({ calendarId }: { calendarId: string }) {
  const collections = useApp((s) => s.collections);
  const views = useApp((s) => s.views);
  const edits = useApp((s) => s.edits);
  // The calendars as the server has them, with the changes on their way on top: only here (task 210).
  const shown = useMemo(
    () => withEdits({ collections, views }, edits),
    [collections, views, edits],
  );
  const calendars = useMemo(() => calendarDefs(shown.collections, shown.views), [shown]);
  const update = useApp((s) => s.updateCalendar);
  const setSchema = useApp((s) => s.setSchema);
  const source = useApp((s) => s.source);
  // A split waits for the calendars the server sends back; so does any other change (`edits`): its part of the screen
  // says «Guardando…» and stays in use (a name saved by clicking the next control never loses that click).
  const [splitting, setSplitting] = useState(0);
  /** The properties there were when one was added: the new one takes the focus. */
  const had = useRef<Set<string> | null>(null);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!had.current) return;
    const rows = [...(list.current?.querySelectorAll<HTMLElement>("[data-prop]") ?? [])];
    const input = rows.find((r) => !had.current?.has(r.dataset.prop ?? ""))?.querySelector("input");
    if (!input) return;
    had.current = null;
    input.focus();
    input.select();
  });
  const close = () => useApp.getState().set({ schemaCalendarId: null });
  // What was opened: a calendar (whole, or one a split made), or a node above some (the definition, or a value
  // split again: the group row's id). A node's properties are read through a calendar under it.
  const leaf = calendars.find((c) => c.id === calendarId);
  const under = leaf ? [] : calendars.filter((c) => c.path?.some((n) => n.id === calendarId));
  const node = leaf ? undefined : under[0]?.path?.find((n) => n.id === calendarId);
  const cal = leaf ?? under[0];
  if (!cal) return null;
  const root = cal.path?.[0];
  const isRoot = node ? root?.id === node.id : !cal.path?.length;
  const name = node ? node.name : cal.name;
  const nodeId = node ? node.id : cal.id;
  const nodeDepth = node ? (cal.path?.findIndex((n) => n.id === node.id) ?? 0) : 0;
  const splitField = node ? node.field : (cal.split?.field ?? null);
  const choices = [
    ...(node ? [{ id: node.field, name: node.fieldName }] : []),
    ...(cal.split?.choices ?? []),
  ].filter((c, k, all) => all.findIndex((x) => x.id === c.id) === k);
  // The calendars right under a node, each with its colour.
  const children = node
    ? calendars.filter((c) => c.path?.length === nodeDepth + 1 && c.path[nodeDepth]?.id === node.id)
    : [];
  const split = async (field: string | null) => {
    // The properties follow the node (its id) whatever it makes next.
    useApp.getState().set({ schemaCalendarId: nodeId });
    setSplitting((n) => n + 1);
    await useApp.getState().setSplit(nodeId, field);
    setSplitting((n) => n - 1);
  };
  const saving = (part: (e: DefinitionEdit) => unknown, also = false) =>
    (also || edits.some((e) => part(e.edit))) && (
      <small className="muted">{t("schema.saving")}</small>
    );
  // A calendar of the server can be taken away (its records stay in Boni; «+ Añadir calendario» brings it back);
  // a split one goes whole, with every calendar it makes.
  const remove = () => {
    close();
    void useApp.getState().removeCalendar(root?.id ?? cal.id);
  };
  const swatches = (id: string, color: string, who = "") => (
    <div className="swatches">
      {COLORS.map((c) => (
        <button
          type="button"
          key={c}
          className={`swatch pick ${c === color ? "on" : ""}`}
          data-boni-action="calendars.color"
          style={{ "--c": c } as React.CSSProperties}
          onClick={() => void useApp.getState().setCalendarColor(id, c)}
          aria-label={who ? `${who}: ${colorName(c)}` : colorName(c)}
          aria-pressed={c === color}
        />
      ))}
    </div>
  );
  const splitBy = cal.split && source === "server" && (
    <Setting label={t("schema.splitBy")}>
      <select
        className="select"
        aria-label={t("schema.splitBy")}
        data-boni-action="calendars.split"
        value={splitField ?? ""}
        disabled={splitting > 0 || edits.length > 0}
        onChange={(e) => void split(e.target.value || null)}
      >
        <option value="">{t("schema.splitNone")}</option>
        {choices.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
      {saving((e) => e.color, splitting > 0)}
    </Setting>
  );
  const members = node && children.length > 0 && (
    <>
      <h3>{t("schema.members", { field: node.fieldName })}</h3>
      <div className="schema-members">
        {children.map((m) => (
          <div key={m.id} className="schema-member">
            <span className="schema-member-name">{m.name}</span>
            {swatches(m.id, m.color, m.name)}
          </div>
        ))}
      </div>
    </>
  );
  // Below the definition (a calendar a split made, or a value split again): its own colour or calendars, its own
  // «Separar por», and the way up to the definition's properties.
  if (!isRoot) {
    return (
      <Modal title={t("schema.title", { name })} onClose={close}>
        {!node && <Setting label={t("schema.color")}>{swatches(cal.id, cal.color)}</Setting>}
        {splitBy}
        {members}
        {root && (
          <div className="schema-group-link">
            <button
              type="button"
              className="btn ghost"
              onClick={() => useApp.getState().set({ schemaCalendarId: root.id })}
            >
              {t("schema.groupSettings", { name: root.name })}
            </button>
          </div>
        )}
      </Modal>
    );
  }
  const schema = cal.schema;
  const view = shown.views.find((v) => v.id === cal.id);
  const coll = shown.collections.find((c) => c.id === view?.collectionId);
  const patch = (id: string, p: Partial<PropertyDef>) =>
    setSchema(
      cal.id,
      schema.map((d) => (d.id === id ? { ...d, ...p } : d)),
    );
  const nextId = () => `p-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  // The server knows a property by its name too, and so do the lists of columns: a new one never starts with another's.
  const newName = freeName;
  // A relation needs its target's records, which a calendar of the server does not have: not offered there.
  const types = source === "server" ? TYPES.filter((ty) => ty !== "project") : TYPES;
  return (
    <Modal title={t("schema.title", { name })} onClose={close} wide>
      {!node && (
        <Setting label={t("schema.calendarName")}>
          <DraftInput
            maxLength={NAME_MAX}
            value={cal.name}
            label={t("schema.calendarName")}
            onCommit={(v, over) => v.trim() && update(cal.id, { name: v.trim() }, over)}
          />
          {saving((e) => e.name)}
        </Setting>
      )}
      {!node && <Setting label={t("schema.color")}>{swatches(cal.id, cal.color)}</Setting>}
      {splitBy}
      {members}
      {view?.ticks && source === "server" && (
        <DoneSettings id={nodeId} name={name} ticks={view.ticks} disabled={view.readOnly} />
      )}
      {view && <RemindersSection id={nodeId} name={name} disabled={view.readOnly} />}
      {view && coll && (
        <ViewMapping view={view} coll={coll} saving={saving((e) => e.external !== undefined)} />
      )}
      <h3>
        {t("schema.props")} {saving((e) => e.set || e.remove)}
      </h3>
      <p className="muted small section-hint">{t("schema.subtitle")}</p>
      <div ref={list} className="schema-list">
        {schema.map((d) => (
          <div key={d.id} className="schema-row" data-prop={d.id}>
            <div className="schema-main">
              {/* What the collection has is changed in Boni: here it is shown, and only taken out (task 210). */}
              <fieldset className="schema-own" disabled={d.field}>
                <DraftInput
                  maxLength={NAME_MAX}
                  value={d.name}
                  label={t("schema.propName")}
                  onCommit={(v) => v.trim() && patch(d.id, { name: v.trim() })}
                />
                <select
                  className="select"
                  aria-label={`${t("schema.type")}: ${d.name}`}
                  data-boni-action="calendars.edit"
                  value={d.type}
                  onChange={(e) => {
                    const type = e.target.value as PropertyType;
                    patch(d.id, {
                      type,
                      options:
                        type === "select" || type === "multiselect" ? (d.options ?? []) : undefined,
                    });
                  }}
                >
                  {types.map((ty) => (
                    <option key={ty} value={ty}>
                      {t(`prop.type.${ty}` as Key)}
                    </option>
                  ))}
                </select>
              </fieldset>
              <button
                type="button"
                className="icon-btn"
                title={t("schema.remove")}
                data-boni-action="calendars.edit"
                onClick={() =>
                  setSchema(
                    cal.id,
                    schema.filter((x) => x.id !== d.id),
                  )
                }
              >
                <Trash2 size={14} />
              </button>
            </div>
            {(d.type === "select" || d.type === "multiselect") && (
              <fieldset className="schema-own" disabled={d.field}>
                <OptionsEditor
                  options={d.options ?? []}
                  newName={newName}
                  onChange={(options) => patch(d.id, { options })}
                />
              </fieldset>
            )}
          </div>
        ))}
      </div>
      <button
        type="button"
        className="btn add"
        data-boni-action="calendars.edit"
        onClick={() => {
          had.current = new Set(schema.map((d) => d.id));
          void setSchema(cal.id, [
            ...schema,
            {
              id: nextId(),
              name: newName(
                t("event.untitled"),
                // Also those the calendar reads for itself, which the list does not show.
                (coll?.columns ?? schema).map((c) => c.name),
              ),
              type: "text",
            },
          ]);
        }}
      >
        <Plus size={14} /> {t("schema.add")}
      </button>
      {source === "server" && (
        <div className="schema-remove">
          <button
            type="button"
            className="btn danger"
            data-boni-action="calendars.remove"
            onClick={remove}
          >
            <Trash2 size={14} /> {t("schema.removeCalendar")}
          </button>
        </div>
      )}
    </Modal>
  );
}

/** A calendar's own reminders among its properties; «Avisos…» in its menu opens them here. */
export function RemindersSection(p: { id: string; name: string; disabled?: boolean }) {
  const asked = useApp((s) => s.schemaFocus === "reminders");
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!asked) return;
    ref.current?.scrollIntoView({ block: "center" });
    ref.current?.querySelector("button")?.focus({ preventScroll: true });
    useApp.getState().set({ schemaFocus: null });
  }, [asked]);
  return (
    <section ref={ref} data-boni-action="calendars.reminders">
      <h3>{t("settings.reminders")}</h3>
      <CalendarReminders {...p} />
    </section>
  );
}

/**
 * Which column of each row plays which role in the calendar (date, times, tasks). With a server the day and the times are
 * the collection's roles, which Boni sets on its page (D-64): shown here, and only the link to external events is the
 * calendar's to choose; what marks them done is chosen in `DoneSettings`.
 */
function ViewMapping({
  view,
  coll,
  saving,
}: {
  view: CalendarView;
  coll: Collection;
  saving: ReactNode;
}) {
  const ofServer = useApp((s) => s.source === "server");
  const setMapping = useApp((s) => s.setMapping);
  const m = view.mapping;
  const taskCol = coll.columns.find((c) => c.id === m.task?.column);
  return (
    <>
      <h3>
        {t("schema.view")} {saving}
      </h3>
      <p className="muted small section-hint">
        {t(ofServer && view.ticks ? "schema.viewHintServer" : "schema.viewHint")}
      </p>
      {/* What marks them done has its own section (D-173). */}
      {rolesOf(m)
        .filter((role) => role !== "task" || !ofServer || !view.ticks)
        .map((role) => (
          <Setting key={role} label={t(`schema.map.${role}` as Key)}>
            <select
              className="select"
              aria-label={t(`schema.map.${role}` as Key)}
              value={columnOfRole(m, role) ?? ""}
              disabled={ofServer && role !== "external"}
              onChange={(e) =>
                setMapping(view.id, assignRole(m, coll, role, e.target.value || undefined))
              }
            >
              {!isRequired(role) && (
                <option value="">
                  {role === "task" ? t("schema.map.noTasks") : t("schema.map.none")}
                </option>
              )}
              {candidateColumns(coll, m, role).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Setting>
        ))}
      {!ofServer && taskCol?.type === "select" && m.task && (
        <Setting label={t("schema.map.doneWhen")}>
          <ChoicePicker
            multi
            choices={(taskCol.options ?? []).map((o) => ({
              id: o.id,
              label: o.label,
              color: o.color,
            }))}
            selected={m.task.doneValues ?? []}
            placeholder="—"
            onChange={(ids) => {
              // At least one done state and one open state must remain.
              if (ids.length > 0 && ids.length < (taskCol.options?.length ?? 0)) {
                setMapping(view.id, setDoneValues(m, ids));
              }
            }}
          />
        </Setting>
      )}
    </>
  );
}

function OptionsEditor({
  options,
  newName,
  onChange,
}: {
  options: SelectOption[];
  newName: (base: string, taken: string[]) => string;
  onChange: (o: SelectOption[]) => void;
}) {
  return (
    <div className="options">
      {options.map((o, i) => (
        // By its place: the server gives a new option its word as id, and a name being typed must not be lost.
        <span key={i} className="option-edit" style={{ "--c": o.color } as React.CSSProperties}>
          <button
            type="button"
            className="swatch sm pick"
            title={`${t("ctx.color")}: ${colorName(o.color)}`}
            onClick={() => {
              const color = COLORS[(COLORS.indexOf(o.color) + 1) % COLORS.length] ?? o.color;
              onChange(options.map((x, j) => (j === i ? { ...x, color } : x)));
            }}
          />
          <DraftInput
            maxLength={NAME_MAX}
            value={o.label}
            label={t("schema.optionName")}
            onCommit={(v) =>
              onChange(options.map((x, j) => (j === i ? { ...x, label: v || x.label } : x)))
            }
          />
          <button
            type="button"
            className="icon-btn tiny"
            title={t("schema.removeOption")}
            onClick={() => onChange(options.filter((_, j) => j !== i))}
          >
            <X size={11} />
          </button>
        </span>
      ))}
      <button
        type="button"
        className="mini-btn"
        onClick={() =>
          onChange([
            ...options,
            {
              id: `o-${Date.now().toString(36)}`,
              label: newName(
                t("prop.addOption"),
                options.map((o) => o.label),
              ),
              color: COLORS[options.length % COLORS.length] ?? "#94a3b8",
            },
          ])
        }
      >
        <Plus size={12} /> {t("prop.addOption")}
      </button>
    </div>
  );
}

interface Command {
  id: string;
  label: string;
  hint?: string;
  /** `byKeys`: chosen with Enter, not with the mouse. */
  run: (byKeys?: boolean) => void;
}

export function Palette() {
  const close = () => useApp.getState().set({ paletteOpen: false });
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const box = useDialog(close);
  const app = useApp();
  /** Opened with «N», to make an event. */
  const making = app.paletteNew;
  useEffect(() => inputRef.current?.focus(), []);

  const parsed = useMemo(
    () =>
      q.trim()
        ? parseQuickEvent(q, {
            today: app.today(),
            calendars: app.data.calendars.filter((c) => !c.readOnly),
            defaultDuration: app.settings.defaultDuration,
            locale: app.settings.locale,
            repeats: (id) => {
              const s = useApp.getState();
              return s.supportsRecurrence(id ?? s.defaultCalendar());
            },
          })
        : null,
    [q, app.data.calendars, app.settings.defaultDuration, app.settings.locale, app.today],
  );

  const commands: Command[] = useMemo(() => {
    const s = useApp.getState();
    const list: Command[] = [
      { id: "today", label: t("cmd.today"), hint: "T", run: () => s.goToday() },
      { id: "day", label: t("cmd.day"), hint: "D", run: () => s.setView("day") },
      { id: "week", label: t("cmd.week"), hint: "W", run: () => s.setView("week") },
      { id: "month", label: t("cmd.month"), hint: "M", run: () => s.setView("month") },
      ...[3, 4, 5].map((n) => ({
        id: `d${n}`,
        label: t("cmd.days", { n }),
        hint: String(n),
        run: () => s.setView("days", n),
      })),
      {
        id: "settings",
        label: t("cmd.settings"),
        hint: "Ctrl+,",
        run: () => s.set({ settingsOpen: true }),
      },
      { id: "sidebar", label: t("cmd.sidebar"), hint: "[", run: () => s.toggleSidebar() },
      {
        id: "theme",
        label: t("cmd.theme"),
        run: () => s.setSettings({ theme: s.settings.theme === "dark" ? "light" : "dark" }),
      },
      { id: "undo", label: t("cmd.undo"), hint: "Ctrl+Z", run: () => s.undo() },
      { id: "redo", label: t("cmd.redo"), hint: "Ctrl+Shift+Z", run: () => s.redo() },
      { id: "help", label: t("cmd.shortcuts"), hint: "?", run: () => s.set({ helpOpen: true }) },
    ];
    const needle = q.trim().toLowerCase();
    return needle ? list.filter((c) => c.label.toLowerCase().includes(needle)) : list;
  }, [q]);

  // A title over what an event's takes makes no event: said under the box, where it can be shortened (task 209).
  const over = (parsed?.title.length ?? 0) > MAX_TEXT;
  const tz = app.settings.tz;
  /** When the event would be: what the preview says is what Enter makes. */
  const when = useMemo((): When | null => {
    if (!parsed) return null;
    const { day, endDay, start, end, allDay } = parsed;
    if (allDay || start === null) return { kind: "allday", startDay: day, endDay };
    const to = end ?? start + app.settings.defaultDuration;
    return timedSpan({ day, minute: start }, { day, minute: to }, tz);
  }, [parsed, tz, app.settings.defaultDuration]);
  const hour = (ms: number) =>
    formatMinute(toLocal(ms, tz).minute, app.settings.h24, app.settings.locale);

  const createItem: Command | null =
    parsed?.title && when && !over
      ? {
          id: "create",
          label: `${t("palette.create")}: ${parsed.title}`,
          run: () => {
            const s = useApp.getState();
            const id = s.addEvent({
              title: parsed.title,
              when,
              ...(parsed.calendarId ? { calendarId: parsed.calendarId } : {}),
              ...(parsed.recurrence ? { recurrence: parsed.recurrence } : {}),
            });
            s.set({ newEventId: null });
            s.showEvent(id, parsed.day);
          },
        }
      : null;
  const thisYear = civilFromDays(app.today()).y;
  const day = (d: number) => dayText(d, app.settings.locale, thisYear, { bare: true });
  const needle = q.trim().toLowerCase();
  const gotoItem: Command | null = parsed?.hasDate
    ? {
        id: "goto",
        label: `${t("cmd.gotoDate")} ${app.settings.locale === "es" ? day(parsed.day).toLowerCase() : day(parsed.day)}`,
        run: () => useApp.getState().goTo(parsed.day),
      }
    : null;
  const eventItems: Command[] = useMemo(() => {
    if (needle.length < 2) return [];
    const st = useApp.getState();
    const visible = new Set(st.data.calendars.filter((c) => c.visible).map((c) => c.id));
    const found = st.data.events.filter(
      (e) => visible.has(e.calendarId) && e.title.toLowerCase().includes(needle),
    );
    return nearestFirst(found, Date.now(), tz)
      .slice(0, 8)
      .map((e) => {
        // For a series, jump to its next occurrence from today (or its first one).
        const today = st.today();
        const dayOf = (id: string) => whenStartDay((st.getEvent(id) ?? e).when);
        const next = occurrenceDays(e, ...daysAround(today, today + 400))
          .map((d) => occurrenceId(e.id, d))
          .find((id) => dayOf(id) >= today);
        const target = e.recurrence ? (next ?? occurrenceId(e.id, whenStartDay(e.when))) : e.id;
        const day = dayOf(target);
        return {
          id: `ev-${e.id}`,
          label: `${e.title} · ${dayText(day, st.settings.locale, civilFromDays(today).y, { bare: true })}`,
          run: (byKeys) => {
            useApp.getState().showEvent(target, day);
            if (byKeys) openByKeys(target);
          },
        };
      });
  }, [needle, tz]);
  // Looked for, the events come first: Enter opens the one found instead of making another (task 375).
  const items = [
    ...(making ? [] : eventItems),
    ...(createItem ? [createItem] : []),
    ...(gotoItem ? [gotoItem] : []),
    ...(making ? eventItems : []),
    ...commands,
  ];
  const run = (c: Command | undefined, byKeys = false) => {
    if (!c) return;
    close();
    setTimeout(() => c.run(byKeys), 0);
  };
  const calName = parsed?.calendarId
    ? app.data.calendars.find((c) => c.id === parsed.calendarId)?.name
    : null;

  return (
    <div className="scrim top" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div
        ref={box}
        className="palette"
        // A press on what is not a control leaves the focus where the text is typed.
        onMouseDown={(e) => {
          if (e.target !== inputRef.current) e.preventDefault();
        }}
        // Typing goes on in the text also from a choice reached with Tab.
        onKeyDown={(e) => {
          const letter =
            e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.metaKey && !e.altKey;
          if (letter && e.target !== inputRef.current) inputRef.current?.focus();
        }}
        role="dialog"
        aria-modal="true"
        aria-label={t("sidebar.search")}
      >
        <label className="palette-box">
          <Search size={16} strokeWidth={1.8} aria-hidden />
          <input
            ref={inputRef}
            className="palette-input"
            aria-label={t("sidebar.search")}
            placeholder={t("palette.placeholder")}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setSel(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setSel((s) => Math.min(items.length - 1, s + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setSel((s) => Math.max(0, s - 1));
              } else if (e.key === "Enter") {
                e.preventDefault();
                if (!over) run(items[sel], true);
              }
            }}
          />
        </label>
        {over && (
          <div className="palette-preview">
            <span className="field-limit" role="alert">
              {t("field.maxLength", { n: formatNumber(MAX_TEXT) })}
            </span>
          </div>
        )}
        {/* Of the event Enter would make: not when it opens one found. */}
        {parsed && when && createItem && items[0] === createItem && (
          <div className="palette-preview">
            {[
              when.kind === "allday" ? t("event.allDay") : `${hour(when.start)}–${hour(when.end)}`,
              parsed.endDay === parsed.day
                ? day(parsed.day)
                : `${day(parsed.day)} – ${day(parsed.endDay)}`,
              parsed.recurrence
                ? recurrenceLabel(parsed.recurrence, app.settings.locale, thisYear)
                : null,
              calName ? t("palette.createdIn", { calendar: calName }) : null,
            ]
              .filter(Boolean)
              .map((x) => (
                <span key={x} className="chip">
                  {x}
                </span>
              ))}
            {parsed.unknownCalendar && (
              <span className="chip missing">
                {t("palette.noCalendar", { calendar: parsed.unknownCalendar })}
              </span>
            )}
          </div>
        )}
        <div className="palette-list">
          {items.length === 0 && <div className="muted pad">{t("palette.noResults")}</div>}
          {items.map((c, i) => (
            <button
              type="button"
              key={c.id}
              className={`palette-item ${i === sel ? "on" : ""}`}
              onMouseMove={() => setSel(i)}
              onClick={() => run(c)}
            >
              <span>{c.label}</span>
              {c.hint && <kbd>{c.hint}</kbd>}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function HelpModal() {
  const compact = useApp((s) => s.compact);
  const close = () => useApp.getState().set({ helpOpen: false });
  const rows: [string, string][] = [
    ["T", t("shortcuts.today")],
    ["D  W  M", t("shortcuts.views")],
    ["2 – 9", t("shortcuts.ndays")],
    ["← →  J  K", t("shortcuts.nav")],
    ["Tab  ← ↑ ↓ →", t("shortcuts.events")],
    ["N", t("shortcuts.new")],
    ["Ctrl K  /", t("shortcuts.palette")],
    ["Ctrl Z · Ctrl Shift Z", t("shortcuts.undo")],
    [t("ctx.deleteKey"), t("shortcuts.delete")],
    ["[", t("shortcuts.sidebar")],
    ["Ctrl ,", t("shortcuts.settings")],
    ["Ctrl A", t("shortcuts.selectAll")],
    ["Esc", t("shortcuts.close")],
  ];
  // On a phone there are no keys: what the fingers do.
  if (compact)
    return (
      <Modal title={t("shortcuts.gestures")} onClose={close}>
        <ul className="gestures">
          {(["tap", "hold", "holdEmpty", "swipe", "pinch", "several", "sheet"] as const).map(
            (g) => (
              <li key={g}>{t(`gestures.${g}`)}</li>
            ),
          )}
        </ul>
      </Modal>
    );
  return (
    <Modal title={t("shortcuts.title")} onClose={close}>
      <div className="shortcuts">
        {rows.map(([k, v]) => (
          <div key={k} className="shortcut">
            <kbd>{k}</kbd>
            <span>{v}</span>
          </div>
        ))}
      </div>
      <ul className="muted tips">
        <li>{t("shortcuts.wheel")}</li>
        <li>{t("shortcuts.ctrlWheel")}</li>
        <li>{t("shortcuts.shiftWheel")}</li>
        <li>{t("shortcuts.drag")}</li>
        <li>{t("shortcuts.multi")}</li>
      </ul>
    </Modal>
  );
}
