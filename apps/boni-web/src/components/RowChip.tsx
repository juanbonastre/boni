// What a chip under a record's title says on the phone (docs/design-guide.md, «El móvil»): which field, and its value.
import { currencyOf } from "@boni/views";
import { Check, Square } from "lucide-react";
import type { DataField, DataType, DataValue } from "../core/agent.ts";
import { moneyText } from "../core/recordLine.ts";

/** `text`: its value in words; a box says only its name, with its tick (or an empty box, once unticked here). */
export function RowChip({
  type,
  field,
  values,
  text,
  lang,
}: {
  type: DataType;
  field: DataField;
  values: Readonly<Record<string, DataValue>>;
  text: string;
  lang: string;
}) {
  if (field.type === "checkbox")
    return (
      <>
        {values[field.id] === true ? (
          <Check size={14} strokeWidth={2.4} aria-hidden="true" />
        ) : (
          <Square size={14} strokeWidth={2} aria-hidden="true" />
        )}
        {text}
      </>
    );
  // Already says whose it is («Fecha: vacío»).
  if (text.startsWith(`${field.name}:`)) return <>{text}</>;
  const value = values[field.id];
  const amount = field.id === type.roles?.amount && typeof value === "number";
  return (
    <>
      <span className="m-chip-name">{field.name}</span>{" "}
      {amount
        ? moneyText({ amount: value, currency: currencyOf(type.fields, values, value) }, lang)
        : text}
    </>
  );
}
