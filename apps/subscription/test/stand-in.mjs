// A stand-in of Claude Code for the box's tests: it keeps what it was given (its options, its environment, its folder,
// its request) beside its settings folder, and answers what the test left there (`say.json`). It signs in to nothing.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const at = process.env.CLAUDE_CONFIG_DIR;
const say = JSON.parse(readFileSync(join(at, "say.json"), "utf8"));
const args = process.argv.slice(2);
const print = (x) => process.stdout.write(typeof x === "string" ? x : JSON.stringify(x));

if (args[0] === "--version") print(say.version ?? "2.1.358 (Claude Code)\n");
else if (args[0] === "auth") {
  print(
    say.auth ?? { loggedIn: true, authMethod: "claude.ai", email: "ejemplo.titular@example.org" },
  );
  process.exitCode = say.auth?.loggedIn === false ? 1 : 0;
} else {
  let input = "";
  for await (const d of process.stdin) input += d;
  const system = args[args.indexOf("--system-prompt-file") + 1];
  const n = readdirSync(at).filter((f) => f.startsWith("asked")).length;
  writeFileSync(
    join(at, `asked-${n}-${process.pid}.json`),
    JSON.stringify({
      args,
      env: process.env,
      cwd: process.cwd(),
      folder: readdirSync("."),
      system: existsSync(system) ? readFileSync(system, "utf8") : null,
      input,
      pid: process.pid,
    }),
  );
  if (say.hang) {
    process.on("SIGTERM", () => {});
    setInterval(() => {}, 1000);
  } else {
    print(say.answer);
    process.exitCode = say.exit ?? 0;
  }
}
