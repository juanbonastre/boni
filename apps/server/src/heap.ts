// Prints Node's heap for the server in MB, derived from the memory limit it sees (DT-07): the container's command passes it to `--max-old-space-size`.
import { memory } from "./memory.ts";

console.log(Math.max(64, Math.floor(memory().heap / 1024 / 1024)));
