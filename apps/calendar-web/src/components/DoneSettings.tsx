/**
 * «Marcar como hecho», in a calendar's properties (rule D-173): the checkbox that marks its entries done, which of them
 * have it, and how a done one looks. All of it is the collection's, so it is the same in Boni.
 */
import type { CalendarTicks } from "@boni/calendar";
import { useState } from "react";
import { t } from "../i18n.ts";
import type { DoneEdit } from "../remote.ts";
import { useApp } from "../store.ts";
import { Segmented, Setting, SettingSelect } from "./Setting.tsx";

/** The choice of the list that makes a checkbox: no field's id has a space. */
const NEW = "new box";

export function DoneSettings({
  id,
  name,
  ticks,
  disabled = false,
}: {
  /** The calendar's, or its definition's. */
  id: string;
  name: string;
  ticks: CalendarTicks;
  disabled?: boolean;
}) {
  const [saving, setSaving] = useState(0);
  const set = async (edit: DoneEdit) => {
    setSaving((n) => n + 1);
    await useApp.getState().setDone(id, edit);
    setSaving((n) => n - 1);
  };
  return (
    <section data-boni-action="schema.set_roles">
      <h3>
        {t("done.title")} {saving > 0 && <small className="muted">{t("schema.saving")}</small>}
      </h3>
      <p className="muted small section-hint">{t("done.hint", { name: ticks.of ?? name })}</p>
      <Setting
        label={t("done.box")}
        hint={ticks.from ? t("done.from", { name: ticks.from }) : undefined}
      >
        <SettingSelect
          className="select"
          value={ticks.field ?? ""}
          disabled={disabled || !!ticks.from}
          onChange={(e) => {
            // One at a time, or a box would be made twice; never disabled meanwhile, which would lose the focus.
            if (saving) return;
            const box = e.target.value;
            void set({ box: box === NEW ? { new: t("done.boxName") } : box || null });
          }}
        >
          <option value="">{t("done.none")}</option>
          {ticks.choices.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
          <option value={NEW}>{t("done.newBox")}</option>
        </SettingSelect>
      </Setting>
      {ticks.field && (
        <fieldset className="schema-own" disabled={disabled}>
          {/* Its tasks made in a collection of their own: what is there is a task, and the rest are events. */}
          {!ticks.of && (
            <Setting label={t("done.which")} hint={t(ticks.all ? "done.allHint" : "done.someHint")}>
              <Segmented
                value={ticks.all}
                options={[
                  { v: true, label: t("done.all") },
                  { v: false, label: t("done.some") },
                ]}
                onChange={(all) => void set({ all })}
              />
            </Setting>
          )}
          <Setting label={t("done.look")}>
            <Segmented
              value={ticks.look ?? "strike"}
              options={(["strike", "dim", "plain"] as const).map((v) => ({
                v,
                label: t(`done.look.${v}`),
              }))}
              onChange={(look) => void set({ look })}
            />
          </Setting>
        </fieldset>
      )}
    </section>
  );
}
