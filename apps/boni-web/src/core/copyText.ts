/** Text put on the clipboard from code, as the user's own copy would. */

/** `mark`: another kind of data beside the text (whole blocks copied in Boni, their Markdown). Whether it was copied. */
export async function copyText(
  text: string,
  mark?: { type: string; data: string },
): Promise<boolean> {
  const put = (e: ClipboardEvent) => {
    e.clipboardData?.setData("text/plain", text);
    if (mark) e.clipboardData?.setData(mark.type, mark.data);
    e.preventDefault();
  };
  document.addEventListener("copy", put);
  const done = document.execCommand("copy");
  document.removeEventListener("copy", put);
  if (done) return true;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
