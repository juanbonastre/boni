// A record's properties under its title on the phone, each changed by a tap on it (docs/design-guide.md, «El móvil»).
import { ExternalLink, Mail, Phone } from "lucide-react";
import { useRef, useState } from "react";
import {
  type DataField,
  type DataRow,
  type DataType,
  type DataValue,
  fieldEditable,
} from "../core/agent.ts";
import { durationWords } from "../core/answers.ts";
import { showValue } from "../core/cellText.ts";
import { localeOf, moment } from "../core/format.ts";
import { dayText, linkedName } from "../core/recordLine.ts";
import { contactLink, openContact, openUrl } from "../host.ts";
import { changeProp, toast, useStore } from "../store.ts";
import { Cell, SaysEmpty } from "./DatabaseBlock.tsx";
import { BottomSheet } from "./MobileParts.tsx";
import { Part } from "./Part.tsx";
import { RowChip } from "./RowChip.tsx";

const blank = (v: DataValue | undefined) => v === null || v === undefined || v === "";
const WHEN = new Set(["date", "time", "datetime"]);
/** They open a list of their own over the screen: the chip is its button. */
const LISTS = new Set(["select", "multiselect", "relation", "dates"]);

/**
 * A tap on a chip changes that property and no other (task 354): a box is ticked or not, a list opens as it does in a
 * cell, and the rest is written in a sheet of its own. `onAll` («Propiedades») opens them all.
 */
export function RowChips({
  type,
  row,
  fields,
  titles,
  fresh,
  onOpen,
  onAll,
}: {
  type: DataType;
  row: DataRow;
  fields: readonly DataField[];
  titles: Record<string, string>;
  /** Just made: it says which days it has to fill (327). */
  fresh: boolean;
  /** A record a relation names, pressed: only where nobody changes it, whose chip opens its value. */
  onOpen: (id: string, target: string) => void;
  onAll: (() => void) | null;
}) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const locale = localeOf(lang);
  const [writing, setWriting] = useState<string | null>(null);
  // One that was here stays while the record is open, also left empty: a tap made by mistake is put right in its place.
  const seen = useRef(new Set<string>());
  const save = (f: DataField) => (v: DataValue, from?: DataValue) =>
    changeProp(type.id, row.id, f, v, from);
  const chip = (f: DataField) => {
    const said = chipText(t, f, row.values[f.id], titles, locale, lang);
    if (said) seen.current.add(f.id);
    const asked = fresh && WHEN.has(f.type) && blank(row.values[f.id]);
    if (!said && !asked && !seen.current.has(f.id)) return null;
    const box = f.type === "checkbox";
    const text = said || (box ? f.name : `${f.name}: ${t("db.emptyWord")}`);
    const className = `m-chip${said ? "" : " ghost"}`;
    const label = (
      <RowChip type={type} field={f} values={row.values} text={text} lang={locale.slice(0, 2)} />
    );
    const editable = fieldEditable(type, f.id, row);
    if (editable && LISTS.has(f.type))
      return (
        <Cell
          type={type}
          field={f}
          row={row}
          titles={titles}
          onSave={save(f)}
          chip={{ className, label }}
        />
      );
    const on = row.values[f.id] === true;
    return (
      <button
        type="button"
        className={className}
        title={f.name}
        {...(box && editable
          ? { "aria-pressed": on, onClick: () => save(f)(!on) }
          : { "aria-haspopup": "dialog", onClick: () => setWriting(f.id) })}
      >
        {label}
      </button>
    );
  };
  const open = fields.find((f) => f.id === writing);
  return (
    <div className="m-row-chips">
      {fields.map((f) => (
        <ContactButton key={f.id} field={f} value={row.values[f.id]} chip />
      ))}
      {fields.map((f) => (
        <Part key={f.id} on={row}>
          {chip(f)}
        </Part>
      ))}
      {onAll && (
        <button type="button" className="m-chip ghost" aria-haspopup="dialog" onClick={onAll}>
          {t("row.props")}
        </button>
      )}
      {open && (
        <BottomSheet title={open.name} close={() => setWriting(null)}>
          <SaysEmpty.Provider value>
            <div className="row-props">
              <div className="row-prop">
                <div className="row-prop-value">
                  <Cell
                    type={type}
                    field={open}
                    row={row}
                    titles={titles}
                    onSave={save(open)}
                    onOpen={onOpen}
                    onWritten={() => setWriting(null)}
                    whole
                  />
                </div>
              </div>
            </div>
          </SaysEmpty.Provider>
        </BottomSheet>
      )}
    </div>
  );
}

/** Calls, writes to or opens what a property holds (251): beside its value, and under the title as a chip. */
export function ContactButton({
  field,
  value,
  chip = false,
}: {
  field: DataField;
  value: DataValue | undefined;
  chip?: boolean;
}) {
  const t = useStore((s) => s.t);
  if (typeof value !== "string" || !value.trim()) return null;
  const kind = field.type;
  if (kind !== "phone" && kind !== "email" && kind !== "url") return null;
  const link = kind === "url" ? null : contactLink(kind, value);
  if (kind !== "url" && !link) return null;
  const word = t(kind === "phone" ? "row.call" : kind === "email" ? "row.write" : "row.openWeb");
  const Icon = kind === "phone" ? Phone : kind === "email" ? Mail : ExternalLink;
  return (
    <button
      type="button"
      className={chip ? "m-chip m-contact" : "m-icon m-contact"}
      aria-label={`${word}: ${value}`}
      onClick={() =>
        void (link ? openContact(link) : openUrl(value.trim())).then(
          (r) => r === "error" && toast(t("row.linkFailed")),
        )
      }
    >
      <Icon size={chip ? 15 : 20} strokeWidth={1.8} aria-hidden="true" />
      {chip && word}
    </button>
  );
}

/** Read badly as a chip, or with a place of their own: a mail or a number (its button), a file (seen or opened). */
const OWN_PLACE = new Set(["text", "longtext", "url", "email", "phone", "file"]);

/** A property's value as a chip says it: a day, an option's name, a related title, «Hecha»; nothing when empty. */
function chipText(
  t: (key: string) => string,
  f: { type: string; name: string; options?: { id: string; name: string }[] },
  v: unknown,
  titles: Record<string, string>,
  locale: string,
  lang: string,
): string {
  if (v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length)) return "";
  // Free text (a time zone, an address, a long line) reads badly as a chip: it stays in «Propiedades».
  if (OWN_PLACE.has(f.type)) return "";
  if (f.type === "checkbox") return v === true ? f.name : "";
  if (f.type === "date" && typeof v === "string") return dayText(v.slice(0, 10), lang);
  if (f.type === "datetime" && typeof v === "string") {
    const ms = Date.parse(v);
    return Number.isNaN(ms) ? "" : moment(ms, locale);
  }
  if (f.type === "dates" && Array.isArray(v)) return v.map((d) => dayText(d, lang)).join(", ");
  if (f.type === "duration" && typeof v === "number") return durationWords(v);
  if (typeof v === "number" || (typeof v === "object" && !Array.isArray(v)))
    return showValue(f as DataField, v as DataValue, locale);
  const one = (x: unknown) =>
    f.type === "relation"
      ? linkedName(titles[String(x)], t)
      : (f.options?.find((o) => o.id === x)?.name ?? (typeof x === "string" ? x : ""));
  const text = (Array.isArray(v) ? v.map(one) : [one(v)]).filter(Boolean).join(", ");
  return text.length > 40 ? `${text.slice(0, 39)}…` : text;
}
