/**
 * The order words go in wherever they are listed: a table's rows, its groups and the phone's lists (task 309), a chart
 * by name and what an automation sorts (task 335). As a dictionary has them, whatever the app's or the machine's
 * language: capitals and accents aside, «ñ» after «n», and a number inside a text by its value («Tema 2» before
 * «Tema 10»).
 */
const words = new Intl.Collator("es", { sensitivity: "base", numeric: true });
export const compareWords = (a: string, b: string): number => words.compare(a, b);
