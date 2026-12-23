/**
 * The icon of a page or a collection, the same wherever it is listed (task 225, problems 375 and 477): the emoji its
 * owner chose; for Boni's own, a line icon as those beside it, in place of the emoji the server gives it; else `none`.
 */
import { templatePage } from "@boni/views";
import {
  Bot,
  FileText,
  Library,
  type LucideIcon,
  ReceiptText,
  ScrollText,
  Workflow,
} from "lucide-react";
import type { DataType, PageInfo } from "../core/agent.ts";

const LINE: Record<string, LucideIcon> = {
  "🤖": Bot,
  "🧾": ReceiptText,
  "📜": ScrollText,
  "🗂️": Library,
  "⚡": Workflow,
};
/** The emoji each of Boni's pages comes with: another one in it is its owner's. */
const FIRST: Record<string, string> = Object.fromEntries(
  (["uso-ia", "actividad", "registro"] as const).map((name) => [name, templatePage(name).icon]),
);

/** What has an icon: a page, a collection, or neither yet. */
export type Thing = Partial<
  Pick<PageInfo, "icon" | "template"> & Pick<DataType, "icon" | "system">
> | null;

/** The line icon of one of Boni's own; null for anything else. */
export function lineIcon(of: Thing | undefined): LucideIcon | null {
  const icon = of?.icon;
  if (!icon || !(of.system || (of.template && FIRST[of.template] === icon))) return null;
  return LINE[icon] ?? null;
}

export function ThingIcon({
  of,
  size,
  none: None = FileText,
  className,
}: {
  of: Thing | undefined;
  size: number;
  /** What it is without an icon of its own; null, nothing. */
  none?: LucideIcon | null;
  className?: string;
}) {
  const Line = lineIcon(of) ?? (of?.icon ? null : None);
  if (Line) return <Line size={size} strokeWidth={1.8} className={className} aria-hidden="true" />;
  return of?.icon ? <span className={className}>{of.icon}</span> : null;
}
