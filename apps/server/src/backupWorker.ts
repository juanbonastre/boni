// The thread that makes a store's copy (DT-36) or opens one just made the way a restore would (A-58), so the server goes on answering (backups.ts): one answer and out.
import { parentPort, workerData } from "node:worker_threads";
import { checkBackup, openUserStore } from "@boni/store";

type Asked = { file: string; key: Uint8Array; files: string } & (
  | { tmp: string }
  | { path: string }
);

const o = workerData as Asked;
const key = Buffer.from(o.key);
if ("tmp" in o) parentPort?.postMessage(checkBackup(o.file, key, o.files, o.tmp));
else {
  // Its own connection to the store at `path`, opened only to read: SQLite copies it as it is at one moment.
  const store = openUserStore(o.path, { readOnly: true });
  try {
    parentPort?.postMessage(store.backupTo(o.file, key, o.files));
  } finally {
    store.close();
  }
}
