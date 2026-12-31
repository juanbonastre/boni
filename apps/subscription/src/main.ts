// The box's process: listens on its socket (BONI_SUBSCRIPTION_SOCKET) until it is stopped (docs/suscripciones.md).
import { DEFAULT_SOCKET } from "@boni/subscription";
import { startBox } from "./server.ts";

const socketPath = process.env.BONI_SUBSCRIPTION_SOCKET ?? DEFAULT_SOCKET;
const box = await startBox(socketPath, {
  claude: "/usr/local/bin/claude",
  config: process.env.CLAUDE_CONFIG_DIR ?? "/config",
});
console.log(`Boni subscription box listening on ${socketPath}`);
for (const signal of ["SIGTERM", "SIGINT"] as const)
  process.on(signal, () => void box.close().then(() => process.exit(0)));
