/**
 * «Paquetes» in the app (docs/automatizaciones.md AU-145): what the server says of the packages installed, of a file before
 * it is installed and of one just made, read as its screen needs it, and the words of what stays behind or is refused.
 * The server decides everything (apps/server/src/automations/packages.ts); names and texts of a package came from
 * outside and are painted as plain text (A-01).
 */
import type { Ability, Automation, PackageProblem } from "@boni/automations";
import type { OwnViewSpec } from "@boni/views";
import type { AgentApi } from "../core/agent.ts";
import type { T } from "../i18n.ts";
import { isRefused, type Refused } from "./client.ts";
import { copySteps, pasteSteps } from "./edit.ts";
import { refusedWords } from "./publishing.ts";
import { TEMPLATE_ENTRY } from "./templates.ts";
import { KEY } from "./words.ts";

/** A template an installed package brought: a draft to copy (AU-146). */
interface KeptTemplate {
  doc: Automation;
  places: { step: string; x: number; y: number }[];
}
/** An installed package: what it brought that is still here. */
export interface InstalledPackage {
  id: string;
  name: string;
  about: string;
  installed: number;
  automations: { id: string; name: string; state: "unpublished" | "on" | "off" }[];
  pages: { id: string; title: string; icon: string }[];
  /** His own views; a server from before them does not say it, here or below. */
  views?: { id: string; name: string }[];
  functions: string[];
  collections: { id: string; name: string }[];
  templates: KeptTemplate[];
}
/** What «Crear paquete» can take. */
export interface PackageOffer {
  automations: { id: string; name: string }[];
  pages: { id: string; title: string; icon: string }[];
  views?: { id: string; name: string }[];
}
export interface PackageList {
  packages: InstalledPackage[];
  offer: PackageOffer;
}

/** What installing a file would do, by name. */
export interface PackagePlan {
  name: string;
  about: string;
  collections: {
    id: string;
    name: string;
    columns: string[];
    as: string;
    use: "mine" | "new";
    mine?: true;
    lacks?: string[];
  }[];
  functions: { name: string; as: string; same: boolean }[];
  views?: { name: string; as: string; same: boolean; spec: OwnViewSpec }[];
  pages: {
    title: string;
    icon: string;
    /** What its buttons change; a server of before does not say it. */
    can?: { collection: string; name: string; action: "create" | "update" | "remove" }[];
  }[];
  automations: {
    name: string;
    template: boolean;
    trigger: string | null;
    steps: number;
    can: (Omit<Ability, "steps"> & { name: string })[];
    /** It has an «Acción de Boni». */
    boni?: true;
    /** It prepares answers to his mails (IN-25), and he has yet to write what they say. */
    replies?: true;
  }[];
  /** When this very file was installed and is still here. */
  before: number | null;
  seen: string;
}

/** What does not go in the file as it is. */
export type LeftBehind =
  | { what: "rows"; n: number }
  | { what: "blocks"; name: string; n: number }
  | {
      what: "starts" | "view" | "boni" | "template" | "tests" | "mail" | "say" | "examples";
      name: string;
    }
  | { what: "column" | "inside"; name: string; of: string };
export interface PackageMade {
  text: string;
  holds: Record<"automations" | "templates" | "collections" | "functions" | "pages", string[]> & {
    views?: string[];
  };
  left: LeftBehind[];
}
/** What «Quitar» leaves, and why. */
export interface Stays {
  what: "automation" | "page" | "view" | "collection" | "function";
  name: string;
  why: "rows" | "used" | "changed";
}
export interface PackageChosen {
  name: string;
  about: string;
  automations: { id: string; template?: boolean }[];
  pages: string[];
  views?: string[];
}
/** The server's no, with what is wrong with the file when that is why (`package`). */
export type PackageNo = Refused & { problem?: PackageProblem; max?: number };

const isObj = (x: unknown): x is Record<string, unknown> =>
  !!x && typeof x === "object" && !Array.isArray(x);
const needs = <V>(x: unknown, key: string): V => {
  if (!isObj(x) || !(key in x)) throw new Error("automations: not a package's answer");
  return x as V;
};

export function packagesClient(api: Pick<AgentApi, "automations">) {
  const at = (id: string, rest = "") => `packages/${encodeURIComponent(id)}${rest}`;
  const post = async <V>(path: string, body: unknown, key: string): Promise<V | PackageNo> => {
    const r = await api.automations("POST", path, body);
    return isRefused(r) ? r : needs<V>(r, key);
  };
  return {
    list: async () => needs<PackageList>(await api.automations("GET", "packages"), "packages"),
    file: (chosen: PackageChosen) => post<PackageMade>("packages/file", chosen, "text"),
    preview: (text: string, choose: readonly string[]) =>
      post<PackagePlan>("packages/preview", { text, choose }, "seen"),
    install: (text: string, choose: readonly string[], seen: string) =>
      post<InstalledPackage>("packages", { text, choose, seen }, "id"),
    remove: async (id: string): Promise<{ stays: Stays[] } | PackageNo> => {
      const r = await api.automations("DELETE", at(id));
      return isRefused(r) ? r : needs<{ stays: Stays[] }>(r, "stays");
    },
    restore: (id: string) => post<InstalledPackage>(at(id, "/restore"), {}, "id"),
  };
}

// ---------------------------------------------------------------- words

/** Why a file is not installed, or not made. */
export function problemWords(t: T, p: PackageProblem): string {
  if (p.why === "over")
    return p.limit === "chars"
      ? t("auto.pack.big")
      : t("auto.pack.over", { max: p.max, what: t(`auto.pack.limit.${p.limit}`) });
  return p.why === "broken" ? t("auto.pack.broken", { where: p.where }) : t(`auto.pack.${p.why}`);
}

export function packageRefused(t: T, r: PackageNo): string {
  if (r.refused === "package" && r.problem) return problemWords(t, r.problem);
  if (r.refused === "views-full") return t("auto.pack.viewsFull", { max: r.max ?? 100 });
  if (r.refused === "full") return t("auto.fn.full", { max: r.max ?? 200 });
  return r.refused === "stale" ? t("auto.pack.stale") : refusedWords(t, r.refused);
}

/** What stays behind, one line each. */
export const leftWords = (t: T, x: LeftBehind): string =>
  t(`auto.pack.left.${x.what}`, { ...x } as Record<string, string | number>);

/** The notice of «Quitar»: where what he may have changed went, and what stays and why. */
export function removedWords(
  t: T,
  p: Pick<InstalledPackage, "name" | "automations" | "pages" | "views">,
  stays: readonly Stays[],
): string {
  const went = (all: readonly unknown[], what: Stays["what"]) =>
    all.length > stays.filter((x) => x.what === what).length;
  const [automations, pages] = [went(p.automations, "automation"), went(p.pages, "page")];
  const views = went(p.views ?? [], "view");
  const where =
    automations && pages && !views
      ? (["both"] as const)
      : [
          ...(automations ? (["automations"] as const) : []),
          ...(pages && views
            ? (["pagesViews"] as const)
            : pages
              ? (["pages"] as const)
              : views
                ? (["views"] as const)
                : []),
        ];
  const list = stays.map((x) => `«${x.name}» (${t(`auto.pack.stays.${x.why}`)})`).join(", ");
  return [
    t("auto.pack.removed", { name: p.name }),
    ...where.map((x) => t(`auto.pack.went.${x}`)),
    list && t(stays.length === 1 ? "auto.pack.stay" : "auto.pack.stays", { list }),
  ]
    .filter(Boolean)
    .join(" ");
}

/** The name of the file: the package's, with what every system takes in a name. */
export function fileName(name: string): string {
  const plain = name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${plain || "paquete"}.boni.json`;
}

// ---------------------------------------------------------------- its templates, on the empty canvas

/** A package's template as an entry of the panel (adding.ts). */
export interface PackedTemplate extends KeptTemplate {
  /** The package's name. */
  from: string;
}
export interface PackedEntry {
  type: typeof TEMPLATE_ENTRY;
  action: string;
  packed: PackedTemplate;
}

/** Those of the packages installed whose every step the server has. */
export const packedEntries = (
  packages: readonly InstalledPackage[],
  without: readonly string[],
): PackedEntry[] =>
  packages.flatMap((p) =>
    p.templates.flatMap((x, i) =>
      x.doc.steps.some((s) => without.includes(s.type))
        ? []
        : [{ type: TEMPLATE_ENTRY, action: `${p.id}/${i}`, packed: { ...x, from: p.name } }],
    ),
  );

/** Its steps in words, as those of Boni's templates. */
export const packedSteps = (t: T, x: PackedTemplate) =>
  x.doc.steps
    .map((s) =>
      t(
        typeof s.params.action === "string"
          ? KEY.action(s.type, s.params.action)
          : KEY.step(s.type),
      ),
    )
    .join("\u00a0· ");

/** A copy of it as the editor's draft, its steps with ids of their own; the name he wrote before stays. */
export function packedDraft(
  t: T,
  x: PackedTemplate,
  now: Automation,
  newId: () => string,
): Automation {
  const places = Object.fromEntries(x.places.map((p) => [p.step, { x: p.x, y: p.y }]));
  const clip = copySteps(
    x.doc,
    x.doc.steps.map((s) => s.id),
    places,
  );
  const { draft } = pasteSteps({ ...now, steps: [], arrows: [] }, clip, newId);
  return {
    ...draft,
    settings: structuredClone(x.doc.settings),
    name: now.name === t("auto.newName") ? x.doc.name : now.name,
  };
}
