/**
 * What is pasted in a title, which is one line: cleaned before it goes in, by the browser's own insertion. A field whose
 * value is rewritten after a paste no longer fits the browser's Undo, which then wrote the old title after the new one
 * (task 244, t02-08).
 */

/** A page's title as it is kept while it is written: one line, one space between its words. */
export const titleLine = (title: string): string => title.replace(/\s+/g, " ");
/** A row's title as it is kept while it is written: one line. */
export const inOneLine = (title: string): string => title.replace(/\n/g, " ");

/** A text field as this reads it. */
export interface Field {
  value: string;
  selectionStart: number | null;
  selectionEnd: number | null;
}

/** What goes in the field instead of `text` for its value to be a `clean` one; null when it is one with it as it is. */
export function cleanPaste(
  field: Field,
  text: string,
  clean: (value: string) => string,
): string | null {
  const before = field.value.slice(0, field.selectionStart ?? field.value.length);
  const after = field.value.slice(field.selectionEnd ?? field.value.length);
  const own = text.replace(/\r\n?/g, "\n");
  const whole = before + own + after;
  const said = clean(whole);
  if (said === whole) return null;
  const fits =
    said.length >= before.length + after.length && said.startsWith(before) && said.endsWith(after);
  return fits ? said.slice(before.length, said.length - after.length) : clean(own);
}

/** The paste of a title's field: as one step of the browser's Undo. */
export function pasteClean(
  e: {
    currentTarget: HTMLTextAreaElement;
    clipboardData: DataTransfer;
    preventDefault: () => void;
  },
  clean: (value: string) => string,
): void {
  const text = cleanPaste(e.currentTarget, e.clipboardData.getData("text/plain"), clean);
  if (text !== null && document.execCommand("insertText", false, text)) e.preventDefault();
}
