// The thread that opens a copy just made, the way a restore would, so the server goes on answering (backups.ts, A-58): one answer and out.
import { parentPort, workerData } from "node:worker_threads";
import { checkBackup } from "@boni/store";

const { file, key, files, tmp } = workerData as {
  file: string;
  key: Uint8Array;
  files: string;
  tmp: string;
};
parentPort?.postMessage(checkBackup(file, Buffer.from(key), files, tmp));
