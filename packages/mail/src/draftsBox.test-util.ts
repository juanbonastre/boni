import { createServer, Socket } from "node:net";

/** Tests only: an invented mailbox with a drafts' folder that keeps what is added to it, over plain TCP. */
export interface DraftsBox {
  asked: string[];
  drafts: string[];
  connect: () => Socket;
  close: () => void;
  /** Cuts whoever is connected. */
  hangUp: () => void;
}
export interface DraftsBoxOptions {
  /** The lines of its LIST; the default marks «Borradores» with \Drafts. */
  folders?: string[];
  /** Answers APPEND with this instead of taking it. */
  refuse?: string;
  /** Never answers which folders it has. */
  silent?: boolean;
  /** Says no to being asked for its folders. */
  refuseList?: boolean;
  /** Cuts the connection once the draft arrived: after keeping it, or without. */
  cut?: "kept" | "lost";
  password?: string;
  /** The mails of its INBOX, whole, by their order; a test adds to it. */
  inbox?: string[];
}

export function draftsBox(o: DraftsBoxOptions = {}): Promise<DraftsBox> {
  const asked: string[] = [];
  const drafts: string[] = [];
  const folders = o.folders ?? [
    '* LIST (\\HasNoChildren) "/" INBOX',
    '* LIST (\\HasNoChildren \\Drafts) "/" "[Gmail]/Borradores"',
    '* LIST (\\HasNoChildren \\Sent) "/" "[Gmail]/Enviados"',
  ];
  const inside = new Set<Socket>();
  const server = createServer((s) => {
    inside.add(s);
    s.on("close", () => inside.delete(s));
    s.on("error", () => {});
    s.write("* OK ready\r\n");
    let buf = "";
    let taking: { tag: string; size: number } | null = null;
    s.on("data", (d) => {
      buf += d.toString("latin1");
      for (;;) {
        if (taking) {
          if (buf.length < taking.size + 2) return;
          const raw = buf.slice(0, taking.size);
          buf = buf.slice(taking.size + 2);
          if (o.cut !== "lost") drafts.push(raw);
          if (o.cut) {
            s.destroy();
            return;
          }
          s.write(`${taking.tag} OK [APPENDUID 7 9] done\r\n`);
          taking = null;
          continue;
        }
        const i = buf.indexOf("\r\n");
        if (i < 0) return;
        const line = buf.slice(0, i);
        buf = buf.slice(i + 2);
        asked.push(line);
        const tag = line.split(" ")[0] as string;
        const cmd = line.slice(tag.length + 1);
        const wanted = /^UID SEARCH HEADER Message-ID "([^"]+)"$/.exec(cmd)?.[1];
        const fetched = /^UID FETCH (\d+) .*BODY\.PEEK\[\]/.exec(cmd)?.[1];
        const size = /^APPEND "[^"]+" \(\\Draft\) \{(\d+)\}$/.exec(cmd)?.[1];
        if (cmd.startsWith("LOGIN "))
          s.write(
            !o.password || cmd.includes(`"${o.password}"`)
              ? `${tag} OK in\r\n`
              : `${tag} NO [AUTHENTICATIONFAILED] no\r\n`,
          );
        else if (cmd === "CAPABILITY") s.write(`* CAPABILITY IMAP4rev1\r\n${tag} OK\r\n`);
        else if (cmd === 'LIST "" "*"' && o.silent) continue;
        else if (cmd === 'LIST "" "*"' && o.refuseList) s.write(`${tag} NO not now\r\n`);
        else if (cmd === 'LIST "" "*"') s.write(`${[...folders, `${tag} OK`].join("\r\n")}\r\n`);
        else if (cmd.startsWith("EXAMINE "))
          s.write(
            `* 0 EXISTS\r\n* OK [UIDVALIDITY 7] ok\r\n* OK [UIDNEXT 99] ok\r\n${tag} OK [READ-ONLY]\r\n`,
          );
        else if (fetched) {
          const raw = Buffer.from(o.inbox?.[Number(fetched) - 1] ?? "");
          s.write(
            Buffer.concat([
              Buffer.from(
                `* 1 FETCH (UID ${fetched} RFC822.SIZE ${raw.length} INTERNALDATE "19-Oct-2026 09:31:00 +0200" BODY[]<0> {${raw.length}}\r\n`,
              ),
              raw,
              Buffer.from(`)\r\n${tag} OK\r\n`),
            ]),
          );
        } else if (/^UID SEARCH (?:SINCE|UID)/.test(cmd))
          s.write(`* SEARCH ${(o.inbox ?? []).map((_, i) => i + 1).join(" ")}\r\n${tag} OK\r\n`);
        else if (wanted) {
          const n = drafts.findIndex((x) => x.includes(`Message-ID: <${wanted}>`));
          s.write(`* SEARCH${n < 0 ? "" : ` ${n + 1}`}\r\n${tag} OK\r\n`);
        } else if (size && o.refuse) s.write(`${tag} ${o.refuse}\r\n`);
        else if (size) {
          taking = { tag, size: Number(size) };
          s.write("+ go on\r\n");
        } else if (cmd === "LOGOUT") s.end(`* BYE\r\n${tag} OK\r\n`);
        else s.write(`${tag} BAD unknown\r\n`);
      }
    });
  });
  return new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () => {
      const a = server.address();
      const port = typeof a === "object" && a ? a.port : 0;
      resolve({
        asked,
        drafts,
        connect: () => new Socket().connect(port, "127.0.0.1"),
        close: () => server.close(),
        hangUp: () => {
          for (const s of inside) s.destroy();
        },
      });
    }),
  );
}
