/**
 * What was typed in a record's field and cannot be saved as it is (a link half written, a text too long), kept when its
 * editor goes with it: the row left the table, another place was opened, the phone's sheet was closed (task 211). The
 * next editor of that field opens with it and says why; Esc or a value that reads forgets it. In memory only: a cell
 * says it in a toast as it goes.
 */
const kept = new Map<string, Map<string, string>>();

/** What waits for a row's field, if anything does. */
export const unreadOf = (row: string, field: string): string | undefined =>
  kept.get(row)?.get(field);

/** Whether anything waits for the row, in any field. */
export const hasUnread = (row: string): boolean => kept.has(row);

export function keepUnread(row: string, field: string, text: string) {
  const fields = kept.get(row) ?? new Map<string, string>();
  kept.set(row, fields.set(field, text));
}

/** Without `field`, all of the row's. */
export function forgetUnread(row: string, field?: string) {
  const fields = kept.get(row);
  if (field !== undefined) fields?.delete(field);
  if (field === undefined || !fields?.size) kept.delete(row);
}
