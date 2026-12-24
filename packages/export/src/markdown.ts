import { neutralize } from "@boni/agent";
import type { PropValue } from "@boni/calendar";
import type { FieldDef, Integrity, Label, TypeDef, Value } from "@boni/entities";
import type { StoredEntity } from "@boni/store";

/**
 * An entity as the properties and text of a Markdown note, for the export's `<type>/<title>.md` (Obsidian and any
 * editor open them). What Markdown cannot hold is left out and named in `boni_omitted` (attachments travel apart,
 * in files/, where `boni_files` says). Text whose integrity is `model` or `external` is written with its remote resources neutralized (P17):
 * an editor loads `![](https://…)` by itself, and other programs read these notes. `boni_integrity` tells them how
 * far to trust the note. Hidden fields (where a note came from) are not written.
 */
export const ID_KEY = "boni_id";
export const INTEGRITY_KEY = "boni_integrity";
export const OMITTED_KEY = "boni_omitted";
/** Where in the zip each attachment it omits is, in the same order. */
export const FILES_KEY = "boni_files";

const ORDER: Integrity[] = ["external", "model", "ambient", "imported", "own", "user"];
const lower = (a: Integrity, b: Integrity) => (ORDER.indexOf(b) < ORDER.indexOf(a) ? b : a);
const low = (l: Label | undefined) => l?.integrity === "model" || l?.integrity === "external";

export interface Links {
  /** The note name a related entity is linked by (`[[name]]`). */
  nameOf(entity: string): string | null;
  /** The content (sha256) of the file a row holds, which a text shows by the row's id; null when the zip has none. */
  fileOf(entity: string): string | null;
}

/** A text of Boni's with what it shows of the user's files leading to where the zip has them (`files/<sha256>`). */
export const withFiles = (text: string, fileOf: Links["fileOf"]): string =>
  text.replace(/\]\(boni:([a-z0-9][a-z0-9_-]{0,63})\)/gi, (whole, id: string) => {
    const sha = fileOf(id);
    return sha ? `](../files/${sha})` : whole;
  });

/** What Windows keeps for its devices, with any extension («con.md»). */
const DEVICE = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$)$/i;
/** A name that is one of those starts with «_», which no collection's key does: two never end as the same file. */
export const notDevice = (name: string): string =>
  DEVICE.test((name.split(".")[0] ?? "").trim()) ? `_${name}` : name;

/** Characters nobody sees: controls, marks that turn the text round, spaces with no width, half an emoji. */
const UNSEEN = /[\p{Cc}\p{Cs}\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069]/gu;
/** Under the 255 bytes most file systems give a name, with « 12.md» after it. */
const NAME_BYTES = 200;

/**
 * A title as a file name any system can write (problem 542): no characters a file system or a link refuses, none
 * unseen, not a name of Windows' own, at most 100 long.
 */
export const safeName = (title: string): string => {
  const seen = title
    .normalize("NFC")
    .replace(/[\\/:*?"<>|#^[\]]/g, " ")
    .replace(/\s+/g, " ")
    .replace(UNSEEN, "")
    .trim();
  let name = "";
  for (const c of seen) {
    if (name.length + c.length > 100 || Buffer.byteLength(name + c) > NAME_BYTES) break;
    name += c;
  }
  return notDevice(name.trim()) || "Sin título";
};

/** The fields a note shows, each with the property it is written as (its name; its key too when two share it). */
function noteFields(type: TypeDef): { field: FieldDef; prop: string }[] {
  const used = new Set<string>([ID_KEY, INTEGRITY_KEY, OMITTED_KEY, FILES_KEY]);
  const out: { field: FieldDef; prop: string }[] = [];
  for (const f of type.fields) {
    if (f.archived || f.hidden || f.type === "file") continue;
    const prop = used.has(f.name) ? `${f.name} (${f.key})` : f.name;
    used.add(prop);
    out.push({ field: f, prop });
  }
  return out;
}

const optionName = (f: FieldDef, id: string) => f.options?.find((o) => o.id === id)?.name ?? id;

function propOf(f: FieldDef, v: Value, links: Links): PropValue {
  if (v === null) return null;
  switch (f.type) {
    case "select":
      return optionName(f, v as string);
    case "multiselect":
      return (v as string[]).map((id) => optionName(f, id));
    case "relation": {
      const link = (id: string) => `[[${links.nameOf(id) ?? id}]]`;
      return Array.isArray(v) ? v.map(link) : link(v as string);
    }
    case "money": {
      const m = v as { amount: number; currency: string };
      return `${m.amount} ${m.currency}`;
    }
    default:
      return v as PropValue;
  }
}

const clean = (p: PropValue): PropValue =>
  typeof p === "string" ? neutralize(p) : Array.isArray(p) ? p.map((x) => neutralize(x)) : p;

/** The note of an entity: its properties (Boni's own keys included) and its text. */
export function render(
  s: StoredEntity,
  type: TypeDef,
  links: Links,
): { props: Record<string, PropValue>; body: string } {
  const e = s.entity;
  const props: Record<string, PropValue> = {};
  let integrity: Integrity = "user";
  const omitted: string[] = [];
  const files: string[] = [];
  for (const f of type.fields)
    if (f.type === "file" && !f.archived && e.values[f.id] != null) {
      omitted.push(f.key);
      files.push(`files/${e.values[f.id]}`);
    }
  for (const { field: f, prop } of noteFields(type)) {
    const v = e.values[f.id] ?? null;
    const l = s.labels[f.id];
    if (v !== null && l) integrity = lower(integrity, l.integrity);
    const p = propOf(f, v, links);
    props[prop] = low(l) ? clean(p) : p;
  }
  const bodyLabel = s.labels.$body;
  let body = withFiles(e.body ?? "", links.fileOf);
  if (body && bodyLabel) integrity = lower(integrity, bodyLabel.integrity);
  if (low(bodyLabel)) body = neutralize(body);
  props[ID_KEY] = e.id;
  props[INTEGRITY_KEY] = integrity;
  if (omitted.length) {
    props[OMITTED_KEY] = omitted;
    props[FILES_KEY] = files;
  }
  return { props, body };
}
