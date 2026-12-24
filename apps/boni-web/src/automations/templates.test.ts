// The templates of «Nueva» in the app (docs/automatizaciones.md AU-146; templates.ts): which ones the empty canvas
// offers and the draft one makes, in both languages. Real tests: no screen. No name of anyone's collections.
import { TEMPLATES, templateTypes } from "@boni/automations";
import { describe, expect, it } from "vitest";
import { translator } from "../i18n.ts";
import { panelList, searchPanel } from "./adding.ts";
import { emptyEditor, undo } from "./state.ts";
import { templateChosen, templateDraft, templateName, templateSteps } from "./templates.ts";
import { entryNames, namer } from "./words.ts";

const es = translator("es");
const en = translator("en");
const ids = () => {
  let n = 0;
  return () => `s_${++n}`;
};
const one = (key: string) => TEMPLATES.find((x) => x.key === key) ?? TEMPLATES[0]!;

describe("AU-146: the templates of «Nueva»", () => {
  it("AU-146: an empty canvas lists them under the triggers, and nowhere else", () => {
    const keys = (l: ReturnType<typeof panelList>) =>
      l.kind === "triggers" ? l.templates.map((e) => e.action) : [];
    expect(keys(panelList("empty"))).toEqual(TEMPLATES.map((x) => x.key));
    expect(keys(panelList("triggers"))).toEqual([]);
    expect(keys(panelList("empty", ["failure"]))).not.toContain("failed");
    expect(
      searchPanel("clasificar", "empty", (e) => entryNames(es, e)).map((e) => e.action),
    ).toEqual(["sort"]);
  });

  it.each(["es", "en"] as const)("AU-146: every word of each is said, in %s", (lang) => {
    const t = lang === "es" ? es : en;
    for (const x of TEMPLATES) {
      const made = templateDraft(t, x, emptyEditor(t("auto.newName")).draft, namer(t, {}), ids());
      expect(made.name).toBe(templateName(t, x));
      expect(JSON.stringify(made)).not.toContain("auto.");
      expect(`${templateName(t, x)} ${templateSteps(t, x)}`).not.toContain("auto.");
      expect(made.steps.map((s) => s.type)).toEqual(expect.arrayContaining(templateTypes(x)));
      expect(new Set(made.steps.map((s) => s.name)).size).toBe(made.steps.length);
    }
  });

  it("AU-146: a text cites its row by what the engine gives", () => {
    const made = templateDraft(es, one("failed"), emptyEditor("").draft, namer(es, {}), ids());
    expect(JSON.stringify(made.steps[1]?.params)).toMatch(/«\{\{ \$json\.\w+ \}\}» ha fallado/);
  });

  it("AU-146: it is one change of the draft, keeps a name already written and marks what is left", () => {
    const empty = emptyEditor("La mía");
    const s = templateChosen(
      empty,
      templateDraft(es, one("tell"), empty.draft, namer(es, {}), ids()),
    );
    expect(s.draft.name).toBe("La mía");
    expect(s.draft.steps).toHaveLength(3);
    expect(Object.keys(s.places)).toHaveLength(3);
    expect([s.asked, s.open]).toEqual([true, null]);
    expect(undo(s).draft).toEqual(empty.draft);
  });
});
