// An invented mailbox for the desktop suites (AU-127): an IMAP server on this machine that knows only what Boni's
// connector asks, over TLS as a real one, with a certificate made for the test and trusted by the server under test
// alone (`NODE_EXTRA_CA_CERTS`). No mail leaves this machine and no key is kept in the repository.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { createServer, type TLSSocket } from "node:tls";

export interface Mailbox {
  port: number;
  /** Its certificate, for the environment of the server that reads it. */
  cert: string;
  /** A new mail in the box, from an invented person. */
  arrive(subject: string, body: string): void;
  /** What was left in its drafts (D-146), each as it came. */
  drafts: string[];
  close(): void;
}

/** Its answers to one command; a mail is numbered by its place, from 1. */
function answer(mails: readonly string[], tag: string, command: string): string | Buffer {
  const ok = `${tag} OK\r\n`;
  const uids = mails.map((_, i) => i + 1);
  if (command.startsWith("LOGIN ")) return ok;
  if (command.startsWith("CAPABILITY")) return `* CAPABILITY IMAP4rev1\r\n${ok}`;
  if (command.startsWith("EXAMINE"))
    return `* ${mails.length} EXISTS\r\n* OK [UIDVALIDITY 7] ejemplo\r\n${ok}`;
  const from = /^UID SEARCH UID (\d+):/.exec(command);
  if (from) {
    // «n:*» gives the last one even when none is new, as IMAP says.
    const found = uids.filter((u) => u >= Number(from[1]));
    return `* SEARCH ${(found.length ? found : uids.slice(-1)).join(" ")}\r\n${ok}`;
  }
  if (command.startsWith("LIST"))
    return `* LIST (\\HasNoChildren) "/" INBOX\r\n* LIST (\\Drafts) "/" Borradores\r\n${ok}`;
  if (command.startsWith("UID SEARCH SINCE")) return `* SEARCH ${uids.join(" ")}\r\n${ok}`;
  if (command.startsWith("UID SEARCH")) return `* SEARCH\r\n${ok}`;
  const uid = Number(/^UID FETCH (\d+)/.exec(command)?.[1] ?? 0);
  if (!uid) return command.startsWith("LOGOUT") ? ok : `${tag} BAD\r\n`;
  if (command.endsWith("(UID FLAGS)")) return `* 1 FETCH (UID ${uid} FLAGS (\\Recent))\r\n${ok}`;
  const raw = Buffer.from(mails[uid - 1] ?? "", "utf8");
  const size = `* 1 FETCH (UID ${uid} RFC822.SIZE ${raw.length} BODY[]<0> {${raw.length}}\r\n`;
  return Buffer.concat([Buffer.from(size), raw, Buffer.from(`)\r\n${ok}`)]);
}

/** Starts it, its key and its certificate in `dir`. */
export async function startMailbox(dir: string): Promise<Mailbox> {
  const [key, cert] = [join(dir, "buzon.key"), join(dir, "buzon.crt")];
  execFileSync(
    "openssl",
    [
      ...["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=localhost"],
      ...["-addext", "subjectAltName=DNS:localhost", "-keyout", key, "-out", cert],
    ],
    { stdio: "ignore" },
  );
  const mails: string[] = [];
  const drafts: string[] = [];
  const open = new Set<TLSSocket>();
  const server = createServer({ key: readFileSync(key), cert: readFileSync(cert) }, (s) => {
    open.add(s);
    s.on("error", () => {});
    s.on("close", () => open.delete(s));
    s.write("* OK listo\r\n");
    let read = "";
    /** The draft that is coming: its tag, and how many bytes. */
    let coming: { tag: string; size: number } | null = null;
    s.on("data", (d) => {
      read += d.toString("latin1");
      if (coming && read.length >= coming.size + 2) {
        drafts.push(Buffer.from(read.slice(0, coming.size), "latin1").toString("utf8"));
        read = read.slice(coming.size + 2);
        s.write(`${coming.tag} OK\r\n`);
        coming = null;
      }
      if (coming) return;
      for (let i = read.indexOf("\r\n"); i >= 0; i = read.indexOf("\r\n")) {
        const [tag = "", ...rest] = read.slice(0, i).split(" ");
        read = read.slice(i + 2);
        const size = /^APPEND .*\{(\d+)\}$/.exec(rest.join(" "))?.[1];
        if (size) {
          coming = { tag, size: Number(size) };
          s.write("+ listo\r\n");
          return;
        }
        s.write(answer(mails, tag, rest.join(" ")));
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    port: (server.address() as AddressInfo).port,
    cert,
    drafts,
    arrive(subject, body) {
      mails.push(
        [
          "From: Lucía Ejemplo <lucia.ejemplo@example.com>",
          "To: elena@example.com",
          `Subject: ${subject}`,
          `Date: ${new Date().toUTCString()}`,
          `Message-ID: <m${mails.length + 1}@example.com>`,
          "Content-Type: text/plain; charset=utf-8",
          "",
          body,
          "",
        ].join("\r\n"),
      );
    },
    close() {
      for (const s of open) s.destroy();
      server.close();
    },
  };
}
