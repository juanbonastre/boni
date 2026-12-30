// @vitest-environment-options { "url": "http://localhost/?sample" }
/**
 * New events and copies (task 209): a new event without a title goes when its detail closes only if nothing else was
 * written in it, and a copy's title stays within what a title takes.
 */
import { MAX_TEXT } from "@boni/entities";
import { beforeEach, describe, expect, it } from "vitest";
import { useApp } from "./store.ts";

const app = () => useApp.getState();
const event = (id: string) => app().data.events.find((e) => e.id === id);
const when = { kind: "allday", startDay: 20_440, endDay: 20_440 } as const;
/** A calendar of the sample whose events have free properties. */
const calendar = () =>
  app().data.calendars.find((c) => !c.readOnly && c.schema.some((p) => p.type === "text")) ??
  app().data.calendars[0];

beforeEach(() => app().resetData());

describe("a new event without a title", () => {
  it("goes when its detail closes, with no step to undo", () => {
    const id = app().addEvent({ when });
    const steps = app().past.length;
    app().clearSelection();
    expect(event(id)).toBeUndefined();
    expect(app().past).toHaveLength(steps - 1);
  });

  it.each([
    ["a place", { location: "Aula 7" }],
    ["a description", { description: "Traer el informe" }],
  ])("with %s written in it stays when its detail closes", (_, patch) => {
    const id = app().addEvent({ when });
    app().editEvents([id], patch);
    app().clearSelection();
    expect(event(id)).toMatchObject({ title: "", ...patch });
    expect(app().newEventId).toBeNull();
  });

  it("stays for a property the person filled, not for one its calendar gives new events", () => {
    const calendarId = calendar()?.id ?? "";
    // What the server fills in a new entry reaches the draft as a property nobody wrote here.
    const given = app().addEvent({ when, calendarId, props: { area: "[[docencia]]" } });
    app().clearSelection();
    expect(event(given)).toBeUndefined();

    const filled = app().addEvent({ when, calendarId, props: { area: "[[docencia]]" } });
    const prop = calendar()?.schema.find((p) => p.type === "text")?.id ?? "notas";
    app().editEvents([filled], { props: { area: "[[docencia]]", [prop]: "Sala grande" } });
    app().set({ popoverId: null });
    expect(event(filled)?.props[prop]).toBe("Sala grande");
    expect(app().newEventId).toBeNull();
  });
});

describe("a copy", () => {
  it("of an event with the longest title keeps its « (2)» within what a title takes", () => {
    const id = app().addEvent({ when, title: "a".repeat(MAX_TEXT) });
    const copy = app().duplicateEvent(id) ?? "";
    expect(event(copy)?.title).toBe(`${"a".repeat(MAX_TEXT - 4)} (2)`);
    const short = app().addEvent({ when, title: "Clase" });
    expect(event(app().duplicateEvent(short) ?? "")?.title).toBe("Clase (2)");
  });
});
