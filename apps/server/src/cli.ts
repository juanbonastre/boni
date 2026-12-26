import {
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  writeSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { ensureSystemTypes } from "@boni/agent";
import { dayToIso, todayIn } from "@boni/calendar";
import { exportChunks, importExport, openZipFile, releaseSent } from "@boni/export";
import {
  devicesOf,
  endedLine,
  endSessions,
  importAccounts,
  issueSession,
  SCOPES,
  type Scope,
  setPassword,
  wrappedKeysIn,
} from "@boni/identity";
import { openUserStore, removeStoreCopy, restoreBackup, wrappedKeyProvider } from "@boni/store";
import { addUser, listUsers } from "./auth.ts";
import { conversionReport, wireDryConversion } from "./automations/convert.ts";
import { checkCopies, opensNot } from "./backups.ts";
import { diagnose } from "./diagnose.ts";
import { embedCounts, embedDoubts } from "./embeds.ts";
import { checkConciliacion } from "./money/check.ts";
import { storeFiles } from "./money/storeFiles.ts";
import { removeDerived } from "./observations/derived.ts";
import { planFromNote, reshape, undoReshape } from "./reshape.ts";
import { applyRoles, rolesLines, rolesToSet, undoRoles } from "./roles.ts";
import { codeHash, runInSandbox, sandboxSocket } from "./sandbox.ts";
import { loadKey } from "./secret.ts";
import { applySplit, splitLines, splitPlan, undoSplit } from "./split.ts";
import { databasePaths, openServerDb } from "./startup.ts";
import { V1Store } from "./v1/store.ts";

/**
 * Administration (accounts are never created by sign-up). Same commands as before; they now work on
 * the single account's system.db (next to BONI_DB, see startup.ts):
 *   node src/cli.ts add-user <name>                  asks for the password (or BONI_PASSWORD)
 *   node src/cli.ts users
 *   node src/cli.ts devices <name>                   the devices of an account, their trust and sessions
 *   node src/cli.ts revoke <name> [device]           ends the sessions of one device, or all of them
 *       (one that is not there is an error, never «0 sessions ended»)
 *   node src/cli.ts password <name>                  a new password, for one forgotten: every device signs in again
 *                                                    (asked for, or BONI_PASSWORD)
 *   node src/cli.ts import-boni <boni.sqlite3> <name> [--apply]
 *       the first Boni server's accounts and sessions (devices stay logged in) and its charts,
 *       shortcuts, widgets, preferences and captures, into account <name>; a dry run without --apply.
 *       Running it again moves nothing twice.
 *   node src/cli.ts export <name> <file.zip> [--log] everything of the account in one zip (docs/nucleo.md 9.3)
 *   node src/cli.ts import-export <file.zip> <name> [--apply] [--trust-labels]
 *       an export back into account <name> (ids already there are left alone); a dry run without --apply.
 *       --trust-labels keeps the file's provenance labels (only for an export of one's own that never left).
 *   node src/cli.ts restore <name> <backups/user-<id>-<day>.db.sealed> <out.db>
 *       opens one of the account's encrypted copies into a plain file; never over a file. From nothing: docs/servidor.md,
 *       «Recuperar Boni desde sus copias»
 *   node src/cli.ts check-backups [folder]           opens every copy of the folder (default: the server's) the way a
 *       restore does, each file too, and says which would not come back whole; it changes nothing
 *   node src/cli.ts token <name> <device> [--scope read,write,extensions:propose | --app]
 *       a session for an assistant's tools (Boni's MCP) and nothing else, shown once; with --scope, only those; with
 *       --app, one for a script of the owner's over the server's other routes
 *   node src/cli.ts reshape <name> (--plan <file.json> | --plan-note <id>) [--apply]
 *       the account's tree reshaped as a plan says (src/reshape.ts): a dry run with counts by default; applied, one
 *       run in one transaction. The plan may live in a note of the account (its first ```json block).
 *   node src/cli.ts reshape <name> --undo <run>      that reshape taken back whole
 *   node src/cli.ts roles <name> [--apply]           what each collection can do, worked out from its calendar's
 *       definition and the money's movements (src/roles.ts): a dry run lists the roles; applied, one run
 *   node src/cli.ts roles <name> --undo <run>        those roles taken back whole
 *   node src/cli.ts diagnose <name>                  where the account's time goes: how much there is of each thing and
 *                                                    how long the server's heavy reads take with it (read only)
 *   node src/cli.ts split-check <name>               the calendars picked by hand over one field (one definition
 *       each, from the first restructurings) that would become one definition split by it (src/split.ts, D-24)
 *   node src/cli.ts split <name> --apply | --undo    that change made, the colours kept; or taken back whole
 *   node src/cli.ts embeds <name> [--dudosas]        the `![[…]]` the vault left in the texts, counted; or the files
 *       still embedded, one per line with where files of that name are (src/embeds.ts)
 *   node src/cli.ts sandbox-check                    whether the box of the extensions' functions answers (its socket,
 *       BONI_SANDBOX_SOCKET), with how long a small call took and how many steps it used
 *   node src/cli.ts conciliacion-check <name> [--month YYYY-MM] [--detalle]
 *       on a copy of the account (never on it), the reconciliation's functions against `finanzas_import` and
 *       `finanzas_close` (src/money/check.ts): counts and field names only, the titles of what differs with --detalle
 *   node src/cli.ts conversion-check <name> [--detalle]  on a copy of the account (never on it), what the conversion of
 *       its flows to automations would do (src/automations/convert.ts, F16): counts, step types, «Lo que cambia», the
 *       flows that will be off because they cannot be converted, each with why (AU-150), and apart the ones left out
 *       for what starts them; each flow by its order, never a name, a text or a value of the account's, and the names
 *       of those off and left out only with --detalle (for him to read before a release; printed, never kept)
 */
const [cmd, ...args] = process.argv.slice(2);
const paths = databasePaths();
// Before the open below makes an empty one: what a restore needs first (docs/servidor.md, «Recuperar Boni desde sus copias»).
const FIRST = `on an empty server, first put the day's copy of system.db (backups/boni-calendar-<day>.db) in place as ${paths.system}, and secret.key beside it`;
if (cmd === "restore" && !existsSync(paths.system)) {
  console.error(`No ${paths.system}: ${FIRST}`);
  process.exit(1);
}
// check-backups changes nothing, not even an empty folder.
const { db } = openServerDb(
  cmd === "check-backups" && !existsSync(paths.system)
    ? { legacy: ":memory:", system: ":memory:" }
    : paths,
);

/** The server's zone, and the civil day there: what the server gives to what these commands check, never the UTC day. */
const zone = process.env.BONI_TZ ?? "Europe/Madrid";
const today = () => dayToIso(todayIn(zone));

async function ask(question: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  const answer = await rl.question(question);
  rl.close();
  return answer;
}

try {
  if (cmd === "add-user") {
    const [name] = args;
    if (!name) throw new Error("Usage: add-user <name>");
    const password = process.env.BONI_PASSWORD ?? (await ask("Password (12+ characters): "));
    const u = addUser(db, name, password);
    console.log(`User ${u.name} (${u.id})`);
  } else if (cmd === "users") {
    for (const u of listUsers(db)) console.log(`${u.name}\t${u.id}`);
  } else if (cmd === "devices") {
    const [name] = args;
    if (!name) throw new Error("Usage: devices <name>");
    for (const d of devicesOf(db, name))
      console.log(
        `${d.name}\t${d.kind}\t${d.trust}\t${d.sessions} sessions\tlast ${new Date(d.lastSeen).toISOString()}`,
      );
  } else if (cmd === "revoke") {
    const [name, device] = args;
    if (!name) throw new Error("Usage: revoke <name> [device]");
    console.log(endedLine(endSessions(db, name, device)));
  } else if (cmd === "password") {
    const [name] = args;
    if (!name) throw new Error("Usage: password <name>");
    // Said before the password is asked for.
    if (!listUsers(db).some((u) => u.name === name)) throw new Error(`No account "${name}"`);
    const password = process.env.BONI_PASSWORD ?? (await ask("New password (12+ characters): "));
    console.log(`Password changed; ${setPassword(db, name, password)} sessions ended`);
  } else if (cmd === "import-boni") {
    const apply = args.includes("--apply");
    const [file, name] = args.filter((a) => a !== "--apply");
    if (!file || !name) throw new Error("Usage: import-boni <boni.sqlite3> <name> [--apply]");
    if (!existsSync(file)) throw new Error(`No such file: ${file}`);
    const accounts = importAccounts(db, { boni: resolve(file), apply });
    for (const a of accounts.accounts)
      console.log(
        `account ${a.name}${a.existing ? "" : " (new)"}: ${a.sessions} sessions, password from ${a.password}`,
      );
    // Charts and the rest go to the account; in a dry run they are written and rolled back.
    db.exec("SAVEPOINT import_boni");
    try {
      const store = new V1Store(db);
      const id = (
        db.prepare("SELECT id FROM accounts WHERE name = ?").get(name) as { id: number } | undefined
      )?.id;
      if (id === undefined && apply) throw new Error(`No account ${name}`);
      const n = store.importFrom(resolve(file), id ?? -1);
      console.log(
        `${n.charts} charts, ${n.shortcuts} shortcuts, ${n.widgets} widgets, ${n.prefs} preferences, ${n.captures} captures -> ${name}`,
      );
      db.exec(apply ? "RELEASE import_boni" : "ROLLBACK TO import_boni; RELEASE import_boni");
    } catch (e) {
      db.exec("ROLLBACK TO import_boni; RELEASE import_boni");
      throw e;
    }
    console.log(apply ? "Imported." : "Dry run: nothing written (add --apply).");
  } else if (cmd === "restore") {
    const [name, sealed, out] = args;
    if (!name || !sealed || !out)
      throw new Error("Usage: restore <name> <file.db.sealed> <out.db>");
    if (!existsSync(sealed)) throw new Error(`No such file: ${sealed}`);
    const user = listUsers(db).find((u) => u.name === name);
    if (!user) throw new Error(`No account ${name} in ${paths.system}: ${FIRST}`);
    // A log of the store that was there would be read into the one put back.
    for (const f of [out, `${out}-wal`, `${out}-shm`])
      if (existsSync(f)) throw new Error(`${f} exists: choose a new file, or move what is there`);
    const wrapped = wrappedKeysIn(db);
    // Never a key made now: it would open nothing.
    if (!wrapped.get(String(user.id)))
      throw new Error(`${paths.system} does not hold the key of ${name}: ${FIRST}`);
    mkdirSync(dirname(resolve(out)), { recursive: true, mode: 0o700 });
    // Its files on disk, from the copies' own folder (DT-04), into the restored store's (`users/<id>/files`).
    const files = join(dirname(resolve(sealed)), `user-${user.id}-files`);
    let r: ReturnType<typeof restoreBackup>;
    const master = loadKey(paths.system, undefined, true);
    try {
      const key = wrappedKeyProvider(master, wrapped).dataKey(String(user.id));
      r = restoreBackup(sealed, key, out, files);
      // What was worked out for the store that was there is not this one's (docs/datos.md DT-29).
      removeDerived(out);
    } catch (e) {
      throw new Error(`${sealed}: ${opensNot(e)}`);
    }
    console.log(
      `${out}: restored, ${r.files} files (stop the server before putting it and its folder in place)`,
    );
    if (r.missing.length) {
      console.log(
        `${r.missing.length} files did not come back (not in ${files}, or damaged there): ${r.missing.join(", ")}`,
      );
      process.exitCode = 1;
    }
  } else if (cmd === "check-backups") {
    const dir = args[0] ?? join(dirname(paths.system), "backups");
    if (!existsSync(dir)) throw new Error(`No such folder: ${dir}`);
    // Opened outside the folder, which may be a copy mounted only to read.
    const own = mkdtempSync(join(tmpdir(), "boni-check-"));
    try {
      const r = checkCopies(
        dir,
        loadKey(paths.system, undefined, true),
        join(own, "copy.db"),
        (l) => console.log(l),
      );
      console.log(`${r.copies} copies, ${r.bad} that would not come back whole`);
      if (!r.good) process.exitCode = 1;
    } finally {
      rmSync(own, { recursive: true, force: true });
    }
  } else if (cmd === "export" || cmd === "import-export") {
    const flags = new Set(args.filter((a) => a.startsWith("--")));
    const [a, b] = args.filter((x) => !x.startsWith("--"));
    const [name, file] = cmd === "export" ? [a, b] : [b, a];
    if (!name || !file)
      throw new Error(
        "Usage: export <name> <file.zip> [--log] | import-export <file.zip> <name> [--apply] [--trust-labels]",
      );
    const user = listUsers(db).find((u) => u.name === name);
    if (!user) throw new Error(`No account ${name}`);
    if (paths.system === ":memory:") throw new Error("No data folder (BONI_DB)");
    const users = join(dirname(paths.system), "users");
    mkdirSync(users, { recursive: true, mode: 0o700 });
    const store = openUserStore(join(users, `${user.id}.db`), {
      zone,
    });
    ensureSystemTypes(store);
    try {
      if (cmd === "export") {
        const v1 = new V1Store(db);
        // Written as it is made (exportChunks): never the whole zip in memory.
        const out = openSync(file, "w", 0o600);
        let bytes = 0;
        const release = releaseSent();
        try {
          for (const c of exportChunks(store, {
            views: { charts: v1.charts(user.id), shortcuts: v1.shortcuts(user.id) },
            log: flags.has("--log"),
          })) {
            writeSync(out, c);
            bytes += c.length;
            release(c.length);
          }
        } finally {
          closeSync(out);
        }
        console.log(`${file}: ${bytes} bytes`);
      } else {
        // Read from disk a part at a time (a backup may pass 4 GB, a file in it 1 GB): never whole in memory.
        const zip = openZipFile(file);
        let r: ReturnType<typeof importExport>;
        try {
          r = importExport(zip, store, {
            apply: flags.has("--apply"),
            trustLabels: flags.has("--trust-labels"),
            name: file.split("/").pop() ?? file,
          });
        } finally {
          zip.close();
        }
        for (const t of r.types)
          console.log(`${t.name} (${t.key})${t.created ? " (new type)" : ""}: ${t.entities}`);
        console.log(
          `${r.created} entities to create, ${r.existing.length} already here, ${r.failed.length} failed`,
        );
        for (const f of r.failed.slice(0, 20)) console.log(`  ${f.id}: ${f.error}`);
        // Every one, however many: what a model or an assistant may see here that it could not there.
        for (const l of r.limits) console.log(`NOT LIMITED HERE  ${l.id}: ${l.why}`);
        for (const s of r.series)
          console.log(
            s.state === "existing"
              ? `Series ${s.id}: already here, left as it is`
              : `Series ${s.id}: ${s.rows} rows`,
          );
        const { added, present, missing } = r.files;
        const verb = r.applied ? "brought back" : "to bring back";
        console.log(`${added} files ${verb}, ${present} already here, ${missing.length} missing`);
        for (const m of missing)
          console.log(
            `  files/${m.sha256} (${m.mime}): ${m.error}; named by ${m.records.join(", ") || "no record"}`,
          );
        console.log(r.applied ? "Imported." : "Dry run: nothing written (add --apply).");
      }
    } finally {
      store.close();
    }
  } else if (cmd === "token") {
    // A session for an assistant's tools (Boni's MCP), made by the admin: shown once, kept only as a hash.
    const [name, device] = args;
    if (!name || !device)
      throw new Error(
        `Usage: token <name> <device> [--scope ${SCOPES.join(",")} | --app] (e.g. token elena claude-code)`,
      );
    // What the token may do through the MCP (docs/extensiones.md §11, E3); without --scope, all of it. With `--app`, one
    // for a script of the owner's over the other routes, as an app's login: the first time it calls the MCP it is an
    // assistant's, and those are closed to it (A-10).
    const app = args.includes("--app");
    const at = args.indexOf("--scope");
    const scope = at >= 0 ? (args[at + 1] ?? "").split(",").filter(Boolean) : null;
    if (app && at >= 0) throw new Error("--app: it is for the other routes, without --scope");
    const unknown = scope?.filter((x) => !(SCOPES as readonly string[]).includes(x)) ?? [];
    if (scope && (!scope.length || unknown.length))
      throw new Error(`--scope: some of ${SCOPES.join(", ")} (not ${unknown.join(", ")})`);
    const r = issueSession(db, name, device, {
      listener: "tailnet",
      ...(app ? {} : { scope: (scope as Scope[] | null) ?? SCOPES }),
    });
    if (!r) throw new Error(`No account ${name}`);
    console.log(
      `A session for ${name} on the device "${r.device.name}" (${r.device.trust}), ${app ? "for the server's routes, not for an assistant" : `for the MCP alone, ${scope ? `scope ${scope.join(", ")}` : "every scope"}`}.`,
    );
    console.log("Its token (shown only now; revoke it with: revoke <name> <device>):");
    console.log(r.token);
  } else if (cmd === "reshape") {
    const usage =
      "Usage: reshape <name> (--plan <file.json> | --plan-note <id>) [--apply] | reshape <name> --undo <run>";
    const [name] = args.filter((a) => !a.startsWith("--"));
    const user = listUsers(db).find((u) => u.name === name);
    const opt = (k: string) => {
      const i = args.indexOf(k);
      return i >= 0 ? args[i + 1] : undefined;
    };
    if (!name || !user) throw new Error(usage);
    if (paths.system === ":memory:") throw new Error("No data folder (BONI_DB)");
    const store = openUserStore(join(dirname(paths.system), "users", `${user.id}.db`));
    try {
      const undo = opt("--undo");
      if (undo) {
        console.log(`Deshecho: ${undoReshape(store, undo, "cli")} cambios de ${undo}.`);
      } else {
        const file = opt("--plan");
        const note = opt("--plan-note");
        const plan = file
          ? JSON.parse(readFileSync(file, "utf8"))
          : note
            ? planFromNote(store, note)
            : undefined;
        if (plan === undefined) throw new Error(usage);
        const apply = args.includes("--apply");
        // A dry run works on a copy, so the apps go on writing meanwhile (the real one is one transaction).
        const copy = apply
          ? null
          : `${join(dirname(paths.system), "users", `${user.id}`)}.ensayo.db`;
        if (copy) {
          rmSync(copy, { force: true });
          store.copyTo(copy);
        }
        const on = copy ? openUserStore(copy) : store;
        let r: ReturnType<typeof reshape>;
        try {
          r = reshape(on, plan, { apply, device: "cli" });
        } finally {
          if (copy) {
            on.close();
            removeStoreCopy(copy);
          }
        }
        for (const line of r.lines) console.log(line);
        for (const p of r.problems) console.log(`PROBLEMA: ${p}`);
        if (r.problems.length) process.exitCode = 1;
        else if (r.applied)
          console.log(
            `Hecho, en una sola ejecución (${r.run}). Para deshacerlo todo: reshape ${name} --undo ${r.run}`,
          );
        else console.log("Ensayo: no se ha cambiado nada (añade --apply).");
      }
    } finally {
      store.close();
    }
  } else if (cmd === "roles") {
    const usage = "Usage: roles <name> [--apply] | roles <name> --undo <run>";
    const [name] = args.filter((a) => !a.startsWith("--"));
    const user = listUsers(db).find((u) => u.name === name);
    if (!name || !user) throw new Error(usage);
    if (paths.system === ":memory:") throw new Error("No data folder (BONI_DB)");
    const store = openUserStore(join(dirname(paths.system), "users", `${user.id}.db`));
    try {
      const i = args.indexOf("--undo");
      const undo = i >= 0 ? args[i + 1] : undefined;
      if (undo) console.log(`Deshecho: ${undoRoles(store, undo, "cli")} cambios de ${undo}.`);
      else {
        const { found, problems } = rolesToSet(store);
        for (const line of rolesLines(store, found)) console.log(line);
        for (const p of problems) console.log(`PROBLEMA: ${p}`);
        if (!found.length)
          console.log("Nada que apuntar: cada colección ya dice lo que sabe hacer.");
        else if (args.includes("--apply")) {
          const run = applyRoles(store, found, "cli");
          console.log(
            `Hecho, en una sola ejecución (${run}). Para deshacerlo: roles ${name} --undo ${run}`,
          );
        } else console.log("Ensayo: no se ha cambiado nada (añade --apply).");
      }
    } finally {
      store.close();
    }
  } else if (cmd === "diagnose") {
    const [name] = args;
    const user = listUsers(db).find((u) => u.name === name);
    if (!name || !user) throw new Error("Usage: diagnose <name>");
    if (paths.system === ":memory:") throw new Error("No data folder (BONI_DB)");
    const store = openUserStore(join(dirname(paths.system), "users", `${user.id}.db`));
    try {
      const lines = await diagnose(store, {
        now: Date.now(),
        tz: zone,
        usdToEur: 0.92,
      });
      for (const line of lines) console.log(line);
    } finally {
      store.close();
    }
  } else if (cmd === "split-check" || cmd === "split") {
    const usage = "Usage: split-check <name> | split <name> --apply | split <name> --undo";
    const [name] = args.filter((a) => !a.startsWith("--"));
    const user = listUsers(db).find((u) => u.name === name);
    if (!name || !user) throw new Error(usage);
    if (paths.system === ":memory:") throw new Error("No data folder (BONI_DB)");
    const store = openUserStore(join(dirname(paths.system), "users", `${user.id}.db`));
    try {
      if (cmd === "split" && args.includes("--undo")) {
        const n = undoSplit(store);
        console.log(
          n === null ? "Nada que deshacer." : `Deshecho: ${n} definiciones como estaban.`,
        );
      } else {
        const plan = splitPlan(store);
        for (const line of splitLines(plan)) console.log(line);
        if (!plan.length)
          console.log(
            "Nada que juntar: ningún conjunto de calendarios elegidos a mano por un campo.",
          );
        else if (cmd === "split" && args.includes("--apply"))
          console.log(
            `Hecho: ${applySplit(store, plan)} definiciones separadas por su campo. Para deshacerlo: split ${name} --undo`,
          );
        else console.log("Ensayo: no se ha cambiado nada (split <name> --apply).");
      }
    } finally {
      store.close();
    }
  } else if (cmd === "embeds") {
    const user = listUsers(db).find((u) => u.name === args[0]);
    if (!user) throw new Error("Usage: embeds <name> [--dudosas]");
    if (paths.system === ":memory:") throw new Error("No data folder (BONI_DB)");
    const store = openUserStore(join(dirname(paths.system), "users", `${user.id}.db`));
    try {
      const lines = args.includes("--dudosas") ? embedDoubts(store) : embedCounts(store);
      for (const line of lines) console.log(line);
    } finally {
      store.close();
    }
  } else if (cmd === "sandbox-check") {
    const code =
      "function prueba(i, ctx) { let s = 0; for (let k = 0; k < i.n; k++) s += k % 7; return { s, dia: ctx.day } }";
    const started = Date.now();
    const r = await runInSandbox({
      id: "comprobacion",
      code,
      hash: codeHash(code),
      fn: "prueba",
      input: { n: 100_000 },
      day: today(),
      seed: 1,
    });
    if (!r.ok) throw new Error(`La caja (${sandboxSocket()}): ${r.error} · ${r.message}`);
    console.log(
      `La caja contesta (${sandboxSocket()}): ${Date.now() - started} ms en total, ${r.ms} ms la llamada, ${r.steps} pasos.`,
    );
  } else if (cmd === "conciliacion-check") {
    const usage = "Usage: conciliacion-check <name> [--month YYYY-MM] [--detalle]";
    const [name] = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--month");
    const user = listUsers(db).find((u) => u.name === name);
    if (!name || !user) throw new Error(usage);
    if (paths.system === ":memory:") throw new Error("No data folder (BONI_DB)");
    const at = args.indexOf("--month");
    const month = at >= 0 ? (args[at + 1] ?? "") : null;
    if (month !== null && !/^\d{4}-\d{2}$/.test(month)) throw new Error(usage);
    // On a copy: both ways write (and undo), and the apps go on writing to the account meanwhile.
    const base = join(dirname(paths.system), "users", `${user.id}`);
    const copy = `${base}.conciliacion.db`;
    rmSync(copy, { force: true });
    const live = openUserStore(`${base}.db`);
    try {
      live.copyTo(copy);
    } finally {
      live.close();
    }
    const store = openUserStore(copy, { zone });
    try {
      const r = await checkConciliacion(store, storeFiles(store), {
        today: today(),
        month,
        detail: args.includes("--detalle"),
      });
      for (const line of r.lines) console.log(line);
      console.log(
        r.same
          ? "Todo igual: las funciones dan lo mismo que finanzas_import y finanzas_close."
          : "Hay diferencias: todavía no sustituyen a finanzas_*.",
      );
      if (!r.same) process.exitCode = 1;
    } finally {
      store.close();
      removeStoreCopy(copy);
    }
  } else if (cmd === "conversion-check") {
    const [name] = args;
    const user = listUsers(db).find((u) => u.name === name);
    if (!name || !user) throw new Error("Usage: conversion-check <name> [--detalle]");
    if (paths.system === ":memory:") throw new Error("No data folder (BONI_DB)");
    // On a copy: the conversion writes, and the apps go on writing to the account meanwhile.
    const base = join(dirname(paths.system), "users", `${user.id}`);
    const copy = `${base}.conversion.db`;
    rmSync(copy, { force: true });
    const live = openUserStore(`${base}.db`);
    try {
      live.copyTo(copy);
    } finally {
      live.close();
    }
    const store = openUserStore(copy);
    // Boni's code and «Modelos» as the server wires them, with no agent and no key (convert.ts).
    const unwire = wireDryConversion(user.id);
    try {
      const names = args.includes("--detalle");
      console.log(JSON.stringify(conversionReport(store, Date.now(), { names }), null, 2));
    } finally {
      unwire();
      store.close();
      removeStoreCopy(copy);
    }
  } else {
    console.log(
      "Commands: add-user <name> | users | devices <name> | revoke <name> [device] | password <name> | token <name> <device> | import-boni <boni.sqlite3> <name> [--apply] | export <name> <file.zip> | import-export <file.zip> <name> | restore <name> <file.db.sealed> <out.db> | check-backups [folder] | reshape <name> (--plan <file> | --plan-note <id>) [--apply] | reshape <name> --undo <run> | embeds <name> [--dudosas] | sandbox-check | conciliacion-check <name> [--month YYYY-MM] [--detalle] | conversion-check <name> [--detalle]",
    );
  }
} catch (e) {
  console.error((e as Error).message);
  process.exitCode = 1;
} finally {
  db.close();
}
