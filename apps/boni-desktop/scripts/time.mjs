// Writes time.gen.cjs: what the shell (plain .cjs, packaged without a build) needs of the calendar's time.ts, where a day's
// length is written (T-26). Run it when time.ts changes: `node scripts/time.mjs`; mirror.test.cjs says if it is behind.
import { writeFileSync } from "node:fs";
import { MS_DAY, MS_HOUR, MS_MIN } from "../../../packages/calendar/src/time.ts";

export const text = `// Written by scripts/time.mjs from packages/calendar/src/time.ts: not by hand.
module.exports = ${JSON.stringify({ MS_MIN, MS_HOUR, MS_DAY }).replaceAll('"', "").replaceAll(":", ": ").replaceAll(",", ", ").replace("{", "{ ").replace("}", " }")};
`;
if (import.meta.main) writeFileSync(new URL("../time.gen.cjs", import.meta.url), text);
