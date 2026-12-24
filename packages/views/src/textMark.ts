/**
 * A short name of a text (FNV-1a in two lanes, and its length): a note's save says by it which texts the server may
 * hold for the save to be made on what it has (task 245). The app and the server work it out the same way, at once. It
 * tells a text from another, and is no proof against someone who wants two alike.
 */
export function textMark(text: string): string {
  let a = 0x811c9dc5;
  let b = 0x9747b28c;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x5bd1e995);
  }
  return `${text.length.toString(36)}-${(a >>> 0).toString(36)}-${(b >>> 0).toString(36)}`;
}
