/** What the screens of a collection someone shared (D-139) say of its values and of a change that was not made. */
import type { DataField, DataValue } from "../core/agent.ts";
import { ApiError } from "../core/api.ts";
import { showValue } from "../core/cellText.ts";
import type { SharedCollection, SharedRow } from "../core/shared.ts";
import type { T } from "../i18n.ts";
import { agentApi, errorText, toast, toastUndo, useStore } from "../store.ts";

/** A new record, among what is being written (core/shared.ts) and the form open. */
export const NEW = "new";

/** A value in words, as plain text whatever its kind: it is another person's. */
export const saidValue = (f: DataField, v: DataValue | undefined, locale: string): string => {
  if (v === undefined || v === null) return "";
  if (f.type !== "select" && f.type !== "multiselect") return showValue(f, v, locale);
  return (Array.isArray(v) ? v : [v])
    .map((id) => f.options?.find((o) => o.id === id)?.name)
    .filter(Boolean)
    .join(", ");
};

/** Why a change to what someone shared was not made. */
export function refusedShared(t: T, e: unknown, c: SharedCollection): string {
  if (!(e instanceof ApiError) || e.status === 401) return errorText(t, e);
  const name = c.owner.name;
  if (e.status === 404) return t("shared.goneRow");
  if (e.code === "read-only") return t("shared.readOnly", { name });
  if (e.code === "too-many") return t("shared.tooMany", { name });
  if (e.code === "too-long") return t("shared.tooLong");
  if (e.status === 409) return t("shared.changed");
  return t("shared.failed");
}

/** «Añadido», with its way back; or that its owner decides. */
export function saidAdded(c: SharedCollection, row: SharedRow | null, drop: (id: string) => void) {
  const { t } = useStore.getState();
  if (!row) return toast(t("shared.proposed", { name: c.owner.name }));
  toastUndo(t("shared.added"), () =>
    agentApi
      .deleteSharedRow(c, row.id, {
        was: Object.fromEntries(c.fields.map((f) => [f.id, [row.values[f.id] ?? null]])),
        ...(row.bodyMark === undefined ? {} : { bodyWas: [row.bodyMark] }),
      })
      .then(() => drop(row.id))
      // What someone wrote in it since would go with it.
      .catch((e) =>
        toast(
          e instanceof ApiError && e.status === 409 ? t("log.cannotUndo") : refusedShared(t, e, c),
        ),
      ),
  );
}
