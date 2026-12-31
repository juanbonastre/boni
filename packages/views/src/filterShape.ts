/** What a view's filter is made of: rules, groups of them, and the operators a rule may use (filter.ts applies them). */
export const FILTER_OPS = [
  "is",
  "is_not",
  "contains",
  "not_contains",
  "empty",
  "not_empty",
  "checked",
  "unchecked",
  "before",
  "after",
  "on_or_before",
  "on_or_after",
  "gt",
  "lt",
] as const;

export interface DatabaseFilter {
  field: string;
  op: (typeof FILTER_OPS)[number];
  /**
   * Text, a number, an option's id or, for a date, a day ("YYYY-MM-DD"), "today", a range from today by name
   * (`DAY_RANGES`) or the days between two ("YYYY-MM-DD/YYYY-MM-DD"), as the operator needs.
   */
  value?: string | number;
  /** In a page's table: the value is what this control of the page holds (pageValues.ts); empty, no rule. */
  from?: string;
}
/**
 * Notion's advanced filter (task 75), one level deep: rules joined by «y» (all hold) or «o» (one holds), beside the
 * view's plain rules, which all hold. A view saved before groups is a list of plain rules and reads the same.
 */
export interface FilterGroup {
  join: "and" | "or";
  rules: DatabaseFilter[];
}
export type FilterItem = DatabaseFilter | FilterGroup;
export const isFilterGroup = (x: FilterItem): x is FilterGroup => "rules" in x;
/** Every rule of a filter, its groups' included (to know which fields it reads). */
export const filterRulesOf = (items: readonly FilterItem[]): DatabaseFilter[] =>
  items.flatMap((x) => (isFilterGroup(x) ? x.rules : [x]));
