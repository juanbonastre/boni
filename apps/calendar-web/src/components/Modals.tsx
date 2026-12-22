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
  formatMinute,
  fromLocal,
  isRequired,
  NAME_MAX,
  occurrenceDays,
  occurrenceId,
  PALETTE,
  type PropertyDef,
  type PropertyType,
  parseQuickEvent,
  rolesOf,
  type SelectOption,
  setDoneValues,
  toLocal,
} from "@boni/calendar";
import { MAX_TEXT } from "@boni/entities";
import { Plus, Trash2, X } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { type DefinitionEdit, freeName, withEdits } from "../definitionEdits.ts";
import { findInApp, onKeys } from "../host.ts";
import { formatNumber, type Key, t } from "../i18n.ts";
import { useApp } from "../store.ts";
import { DesktopSettings } from "./DesktopSettings.tsx";
import { ExternalSettings } from "./ExternalSettings.tsx";
import { ChoicePicker, DraftInput } from "./fields.tsx";
import { RemindersSettings } from "./Reminders.tsx";
import { ServerSettings } from "./ServerSettings.tsx";

function Modal({
  title,
  onClose,
  children,
  wide = false,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    return onKeys(key, true);
  }, [onClose]);
  // The press closes it before the field being typed in is left: left first, so that its text is saved.
  const onDown = (e: React.MouseEvent) => {
    if (e.target !== e.currentTarget) return;
    findInApp(".modal :focus")?.blur();
    onClose();
  };
  return (
    <div className="scrim" onMouseDown={onDown}>
      <div className={`modal ${wide ? "wide" : ""}`} role="dialog" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} title={t("event.close")}>
            <X size={16} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="setting">
      <div className="setting-label">
        <span>{label}</span>
        {hint && <small className="muted">{hint}</small>}
      </div>
      <div className="setting-control">{children}</div>
    </div>
  );
}

function Segmented<T extends string | number | boolean>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { v: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="segmented" role="radiogroup">
      {options.map((o) => (
        <button
          type="button"
          key={String(o.v)}
          role="radio"
          aria-checked={o.v === value}
          className={o.v === value ? "on" : ""}
          onClick={() => onChange(o.v)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

const TIMEZONES = [
  "Europe/Madrid",
  "Europe/London",
  "Europe/Paris",
  "Europe/Berlin",
  "Europe/Lisbon",
  "Europe/Moscow",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/Mexico_City",
  "America/Bogota",
  "America/Sao_Paulo",
  "America/Argentina/Buenos_Aires",
  "Asia/Tokyo",
  "Asia/Shanghai",
  "Asia/Kolkata",
  "Asia/Dubai",
  "Australia/Sydney",
  "Pacific/Auckland",
  "UTC",
];

/** Where the calendars come from: a Boni Calendar Server (without one, invented sample data). */
function DataSettings() {
  return (
    <>
      <h3>{t("settings.data")}</h3>
      <ServerSettings />
    </>
  );
}

export function SettingsModal() {
  const settings = useApp((s) => s.settings);
  const source = useApp((s) => s.source);
  const set = useApp((s) => s.setSettings);
  const close = () => useApp.getState().set({ settingsOpen: false });
  const tzs = TIMEZONES.includes(settings.tz) ? TIMEZONES : [settings.tz, ...TIMEZONES];
  return (
    <Modal title={t("settings.title")} onClose={close}>
      <h3>{t("settings.appearance")}</h3>
      <Field label={t("settings.theme")}>
        <Segmented
          value={settings.theme}
          onChange={(v) => set({ theme: v })}
          options={[
            { v: "dark", label: t("settings.theme.dark") },
            { v: "light", label: t("settings.theme.light") },
            { v: "system", label: t("settings.theme.system") },
          ]}
        />
      </Field>
      <Field label={t("settings.density")}>
        <Segmented
          value={settings.density}
          onChange={(v) => set({ density: v })}
          options={[
            { v: "compact", label: t("settings.density.compact") },
            { v: "comfortable", label: t("settings.density.comfortable") },
          ]}
        />
      </Field>
      <Field label={t("settings.language")}>
        <Segmented
          value={settings.locale}
          onChange={(v) => set({ locale: v })}
          options={[
            { v: "es", label: "Español" },
            { v: "en", label: "English" },
          ]}
        />
      </Field>
      <h3>{t("settings.time")}</h3>
      <Field label={t("settings.firstDay")}>
        <Segmented
          value={settings.firstDay}
          onChange={(v) => set({ firstDay: v })}
          options={[
            { v: 1, label: t("settings.monday") },
            { v: 0, label: t("settings.sunday") },
          ]}
        />
      </Field>
      <Field label={t("settings.hourFormat")}>
        <Segmented
          value={settings.h24}
          onChange={(v) => set({ h24: v })}
          options={[
            { v: true, label: t("settings.h24") },
            { v: false, label: t("settings.h12") },
          ]}
        />
      </Field>
      <Field label={t("settings.timezone")}>
        <select
          className="select"
          value={settings.tz}
          onChange={(e) => set({ tz: e.target.value })}
        >
          {tzs.map((z) => (
            <option key={z} value={z}>
              {z.replace(/_/g, " ")}
            </option>
          ))}
        </select>
      </Field>
      <Field label={t("settings.secondTz")}>
        <select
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
        </select>
      </Field>
      <Field label={t("settings.weekNumbers")}>
        <Segmented
          value={settings.weekNumbers}
          onChange={(v) => set({ weekNumbers: v })}
          options={[
            { v: false, label: "No" },
            { v: true, label: locale() === "es" ? "Sí" : "Yes" },
          ]}
        />
      </Field>
      <Field label={t("settings.defaultDuration")}>
        <Segmented
          value={settings.defaultDuration}
          onChange={(v) => set({ defaultDuration: v })}
          options={[15, 30, 45, 60, 90].map((v) => ({ v, label: String(v) }))}
        />
      </Field>
      <Field label={t("settings.snap")}>
        <Segmented
          value={settings.snap}
          onChange={(v) => set({ snap: v })}
          options={[5, 10, 15, 30].map((v) => ({ v, label: String(v) }))}
        />
      </Field>
      <DataSettings />
      <ExternalSettings />
      <RemindersSettings />
      <DesktopSettings />
      {source === "sample" && (
        <>
          <h3>{t("settings.general")}</h3>
          <Field label={t("settings.reset")} hint={t("settings.resetHint")}>
            <button type="button" className="btn" onClick={() => useApp.getState().resetData()}>
              {t("settings.reset")}
            </button>
          </Field>
        </>
      )}
    </Modal>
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
const COLOR_CHOICES = Object.values(PALETTE);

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
      {COLOR_CHOICES.map((c) => (
        <button
          type="button"
          key={c}
          className={`swatch pick ${c === color ? "on" : ""}`}
          data-boni-action="calendars.color"
          style={{ "--c": c } as React.CSSProperties}
          onClick={() => void useApp.getState().setCalendarColor(id, c)}
          aria-label={who ? `${who}: ${c}` : c}
        />
      ))}
    </div>
  );
  const splitBy = cal.split && source === "server" && (
    <Field label={t("schema.splitBy")}>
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
    </Field>
  );
  const members = node && children.length > 0 && (
    <>
      <h3 className="schema-head">{t("schema.members", { field: node.fieldName })}</h3>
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
        {!node && <Field label={t("schema.color")}>{swatches(cal.id, cal.color)}</Field>}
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
  // The server knows a property by its name too: a new one never starts with another's. A relation needs its target's
  // records, which a calendar of the server does not have: not offered there.
  const newName = (base: string, taken: string[]) =>
    source === "server" ? freeName(base, taken) : base;
  const types = source === "server" ? TYPES.filter((ty) => ty !== "project") : TYPES;
  return (
    <Modal title={t("schema.title", { name })} onClose={close} wide>
      <p className="muted">{t("schema.subtitle")}</p>
      {!node && (
        <Field label={t("schema.calendarName")}>
          <DraftInput
            maxLength={NAME_MAX}
            value={cal.name}
            onCommit={(v) => v.trim() && update(cal.id, { name: v.trim() })}
          />
          {saving((e) => e.name)}
        </Field>
      )}
      {!node && <Field label={t("schema.color")}>{swatches(cal.id, cal.color)}</Field>}
      {splitBy}
      {members}
      {view && coll && (
        <ViewMapping view={view} coll={coll} saving={saving((e) => e.external !== undefined)} />
      )}
      {source === "server" && (
        <div className="schema-remove">
          <button
            type="button"
            className="btn ghost"
            data-boni-action="calendars.remove"
            onClick={remove}
          >
            {t("schema.removeCalendar")}
          </button>
        </div>
      )}
      <h3 className="schema-head">
        {t("schema.props")} {saving((e) => e.set || e.remove)}
      </h3>
      <div className="schema-list">
        {schema.map((d) => (
          <div key={d.id} className="schema-row">
            <div className="schema-main">
              {/* What the collection has is changed in Boni: here it is shown, and only taken out (task 210). */}
              <fieldset className="schema-own" disabled={d.field}>
                <DraftInput
                  maxLength={NAME_MAX}
                  value={d.name}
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
        onClick={() =>
          setSchema(cal.id, [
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
          ])
        }
      >
        <Plus size={14} /> {t("schema.add")}
      </button>
    </Modal>
  );
}

/**
 * Which column of each row plays which role in the calendar (date, times, tasks). With a server the day, the times and
 * the tasks are the collection's roles, which Boni sets on its page (D-64): shown here, and only the link to external
 * events is the calendar's to choose.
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
      <h3 className="schema-head">
        {t("schema.view")} {saving}
      </h3>
      <p className="muted">{t("schema.viewHint")}</p>
      {rolesOf(m).map((role) => (
        <Field key={role} label={t(`schema.map.${role}` as Key)}>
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
        </Field>
      ))}
      {!ofServer && taskCol?.type === "select" && m.task && (
        <Field label={t("schema.map.doneWhen")}>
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
        </Field>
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
            title={t("schema.color")}
            onClick={() => {
              const idx = COLOR_CHOICES.indexOf(o.color as (typeof COLOR_CHOICES)[number]);
              const color = COLOR_CHOICES[(idx + 1) % COLOR_CHOICES.length] ?? o.color;
              onChange(options.map((x, j) => (j === i ? { ...x, color } : x)));
            }}
          />
          <DraftInput
            maxLength={NAME_MAX}
            value={o.label}
            onCommit={(v) =>
              onChange(options.map((x, j) => (j === i ? { ...x, label: v || x.label } : x)))
            }
          />
          <button
            type="button"
            className="icon-btn tiny"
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
              color: COLOR_CHOICES[options.length % COLOR_CHOICES.length] ?? "#94a3b8",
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
  run: () => void;
}

export function Palette() {
  const close = () => useApp.getState().set({ paletteOpen: false });
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const app = useApp();
  useEffect(() => inputRef.current?.focus(), []);
  // Wherever the focus is: Tab takes it out of the text box.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      useApp.getState().set({ paletteOpen: false });
    };
    return onKeys(key, true);
  }, []);

  const parsed = useMemo(
    () =>
      q.trim()
        ? parseQuickEvent(q, {
            today: app.today(),
            calendars: app.data.calendars.filter((c) => !c.readOnly),
            defaultDuration: app.settings.defaultDuration,
            locale: app.settings.locale,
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
  const createItem: Command | null =
    parsed?.title && !over
      ? {
          id: "create",
          label: `${t("palette.create")}: ${parsed.title}`,
          run: () => {
            const s = useApp.getState();
            const tz = s.settings.tz;
            const when =
              parsed.allDay || parsed.start === null
                ? { kind: "allday" as const, startDay: parsed.day, endDay: parsed.day }
                : {
                    kind: "timed" as const,
                    start: fromLocal(parsed.day, parsed.start, tz),
                    end: fromLocal(
                      parsed.day,
                      parsed.end ?? parsed.start + s.settings.defaultDuration,
                      tz,
                    ),
                    tz,
                  };
            const id = s.addEvent({
              title: parsed.title,
              when,
              ...(parsed.calendarId ? { calendarId: parsed.calendarId } : {}),
            });
            s.set({ newEventId: null });
            s.goTo(parsed.day);
            s.select(id, true);
          },
        }
      : null;
  const needle = q.trim().toLowerCase();
  const gotoItem: Command | null = parsed?.hasDate
    ? {
        id: "goto",
        label: `${t("cmd.gotoDate")} ${dayLabel(parsed.day, app.today())}`,
        run: () => useApp.getState().goTo(parsed.day),
      }
    : null;
  const eventItems: Command[] = useMemo(() => {
    if (needle.length < 2) return [];
    const st = useApp.getState();
    const visible = new Set(st.data.calendars.filter((c) => c.visible).map((c) => c.id));
    const now = Date.now();
    const startOf = (e: (typeof st.data.events)[number]) =>
      e.when.kind === "timed" ? e.when.start : e.when.startDay * 86_400_000;
    return st.data.events
      .filter((e) => visible.has(e.calendarId) && e.title.toLowerCase().includes(needle))
      .sort((a, b) => Math.abs(startOf(a) - now) - Math.abs(startOf(b) - now))
      .slice(0, 8)
      .map((e) => {
        const first =
          e.when.kind === "timed" ? toLocal(e.when.start, e.when.tz).day : e.when.startDay;
        // For a series, jump to its next occurrence from today (or its first one).
        const today = st.today();
        const day = e.recurrence ? (occurrenceDays(e, today, today + 400)[0] ?? first) : first;
        const target = e.recurrence ? occurrenceId(e.id, day) : e.id;
        return {
          id: `ev-${e.id}`,
          label: `${e.title} · ${dayLabel(day)}`,
          run: () => {
            const s2 = useApp.getState();
            s2.goTo(day);
            s2.select(target, true);
          },
        };
      });
  }, [needle]);
  const items = [
    ...(createItem ? [createItem] : []),
    ...(gotoItem ? [gotoItem] : []),
    ...eventItems,
    ...commands,
  ];
  const run = (c: Command | undefined) => {
    if (!c) return;
    close();
    setTimeout(c.run, 0);
  };
  const calName = parsed?.calendarId
    ? app.data.calendars.find((c) => c.id === parsed.calendarId)?.name
    : null;

  return (
    <div className="scrim top" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="palette" role="dialog">
        <input
          ref={inputRef}
          className="palette-input"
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
              if (!over) run(items[sel]);
            }
          }}
        />
        {over && (
          <div className="palette-preview">
            <span className="field-limit" role="alert">
              {t("field.maxLength", { n: formatNumber(MAX_TEXT) })}
            </span>
          </div>
        )}
        {parsed && createItem && (
          <div className="palette-preview">
            {[
              parsed.allDay || parsed.start === null
                ? t("event.allDay")
                : `${formatMinute(parsed.start, app.settings.h24)}–${formatMinute(parsed.end ?? parsed.start, app.settings.h24)}`,
              dayLabel(parsed.day, app.today()),
              calName ? t("palette.createdIn", { calendar: calName }) : null,
            ]
              .filter(Boolean)
              .map((x) => (
                <span key={x} className="chip">
                  {x}
                </span>
              ))}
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

/** "mié, 17 sept"; given `today`, with the year when it is not today's. */
function dayLabel(day: number, today = day): string {
  const d = new Date(day * 86_400_000);
  return new Intl.DateTimeFormat(locale(), {
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(civilFromDays(day).y === civilFromDays(today).y ? {} : { year: "numeric" }),
    timeZone: "UTC",
  }).format(d);
}

export function HelpModal() {
  const close = () => useApp.getState().set({ helpOpen: false });
  const rows: [string, string][] = [
    ["T", t("shortcuts.today")],
    ["D  W  M", t("shortcuts.views")],
    ["2 – 9", t("shortcuts.ndays")],
    ["← →  J  K", t("shortcuts.nav")],
    ["N", t("shortcuts.new")],
    ["Ctrl K  /", t("shortcuts.palette")],
    ["Ctrl Z · Ctrl Shift Z", t("shortcuts.undo")],
    ["Supr", t("shortcuts.delete")],
    ["[", t("shortcuts.sidebar")],
    ["Ctrl ,", t("shortcuts.settings")],
    ["Ctrl A", t("shortcuts.selectAll")],
    ["Esc", t("shortcuts.close")],
  ];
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
