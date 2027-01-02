/**
 * A walk through the app that knows nothing of it (task 438, docs/agents/live-round.md): it presses what it has pressed least, as many
 * times as `STEPS`, and after each press looks at what must hold whatever the screen is (`look.ts`): nothing thrown,
 * no control without a name, no choice cut so that it cannot be read, no field written in under something else, no
 * page wider than the screen, no word of the code's, nothing that loads for ever, and the same bar after a reload.
 * It finds what no test was written for. Another seed is another walk (`make walk SEED=7`); the
 * same one repeats it nearly, as the app's own timing changes what is there to press: the trail and the picture of
 * each find (`walk/found/`) are what it is reproduced with.
 */
import { expect, type Page, test } from "@playwright/test";
import { hurry, openApp } from "../e2e-boni/fixtures.ts";
import { look, type Seen } from "./look.ts";

const STEPS = Number(process.env.WALK_STEPS ?? 250);
/** Two walks of each size: from the seed given (CI gives the run's number), and the next. */
const SEED = Number(process.env.WALK_SEED ?? 1);
/** What leaves the app or its language, or hands over to the system: not pressed. */
const NEVER =
  /cerrar sesión|salir|english|inglés|actualizar|instalar|borrar cuenta|descargar|exportar|imprimir|subir|elegir archivo|contraseña|restaurar copia|^entrar$/i;
const TEXTS = [
  "Prueba",
  "12,50",
  "mañana a las 10",
  "",
  "Añón «ñ» & <b>x</b>",
  "2027-02-30",
  "una frase bastante larga que no cabe en un campo estrecho",
];
const SIZES = [
  { name: "the computer", width: 1280, height: 900, phone: false },
  { name: "the phone", width: 390, height: 844, phone: true },
];

async function walk(page: Page, phone: boolean, seed: number) {
  let s = seed;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
  const pick = <T>(of: readonly T[]) => of[Math.floor(rnd() * of.length)] as T;
  const found = new Map<string, string>();
  const trail: string[] = [];
  const tries = new Map<string, number>();
  const tell = async (kind: string, what: string) => {
    const k = `${kind} · ${what.replace(/\d+/g, "#").slice(0, 200)}`;
    if (found.has(k)) return;
    found.set(k, trail.slice(-6).join(" → "));
    const path = `walk/found/${phone ? "phone" : "computer"}-${seed}-${found.size}.png`;
    await page.screenshot({ path }).catch(() => null);
  };
  page.on("pageerror", (e) => void tell("thrown", String(e.stack ?? e).slice(0, 300)));
  page.on(
    "dialog",
    (d) => void (d.type() === "beforeunload" ? d.accept() : d.dismiss()).catch(() => {}),
  );
  page.setDefaultTimeout(4000);
  const see = (): Promise<Seen | null> => page.evaluate(look).catch(() => null);
  const key = (dialog: string, t: Seen["things"][number]) =>
    `${dialog}|${t.role}|${t.name.replace(/\d+/g, "#").slice(0, 60)}`;
  for (let step = 1; step <= STEPS; step++) {
    const seen = await see();
    if (seen?.wrong.length) {
      await page.waitForTimeout(350);
      const still = await see();
      for (const [kind, what] of seen.wrong)
        if (still?.wrong.some((x) => x[0] === kind && x[1] === what)) await tell(kind, what);
    }
    const can = (seen?.things ?? []).filter((t) => !NEVER.test(t.name));
    if (!can.length) {
      await page.reload();
      await page.waitForTimeout(800);
      continue;
    }
    const at = (t: Seen["things"][number]) => tries.get(key(seen?.dialog ?? "", t)) ?? 0;
    const least = Math.min(...can.map(at));
    const t = pick(rnd() < 0.85 ? can.filter((x) => at(x) === least) : can);
    tries.set(key(seen?.dialog ?? "", t), at(t) + 1);
    const r = rnd();
    if (r < 0.05) {
      trail.push("Escape");
      await page.keyboard.press("Escape");
    } else if (r < 0.07 && !phone) {
      trail.push("Ctrl+K");
      await page.keyboard.press("Control+k");
    } else if (r < 0.09) {
      trail.push("Ctrl+Z");
      await page.keyboard.press("Control+z");
    } else {
      trail.push(`${t.role} «${t.name.slice(0, 50)}»`);
      if (t.role === "select")
        await page.evaluate(
          ([x, y, n]) => {
            const el = document.elementFromPoint(x as number, y as number)?.closest("select");
            if (!el?.options.length) return;
            el.selectedIndex = (n as number) % el.options.length;
            el.dispatchEvent(new Event("change", { bubbles: true }));
          },
          [t.x, t.y, Math.floor(rnd() * 50)],
        );
      else if (phone) await page.touchscreen.tap(t.x, t.y);
      else await page.mouse.click(t.x, t.y);
      if (t.role === "text") {
        await page.keyboard.type(pick(TEXTS));
        if (rnd() < 0.6) await page.keyboard.press("Enter");
      }
    }
    await page.waitForTimeout(100);
    // Loaded again, the bar says the same: a number that only some screens read goes with the reload.
    if (step % 50 === 0) {
      const bar = () =>
        page
          .locator(phone ? ".m-tabs" : ".sidebar .nav")
          .evaluateAll((l) => l.map((n) => n.textContent?.replace(/\s+/g, "")).join(" "))
          .catch(() => "");
      const before = await bar();
      await page.reload();
      await page.waitForTimeout(1200);
      const after = await bar();
      if (before && after && before !== after) await tell("reload differs", `${before} → ${after}`);
    }
    if (seen?.busy) {
      const end = Date.now() + 5000;
      while (Date.now() < end && (await see())?.busy) await page.waitForTimeout(200);
      if (Date.now() >= end) await tell("never ends", seen.dialog);
    }
  }
  return { found, pressed: tries.size };
}

for (const seed of [SEED, SEED + 1])
  for (const { name, width, height, phone } of SIZES)
    test.describe(`${name}, seed ${seed}`, () => {
      test.use({ viewport: { width, height }, hasTouch: phone, isMobile: phone });
      test(`a walk of ${STEPS} presses on ${name} finds nothing thrown, unnamed, cut, covered or wider than the screen`, async ({
        page,
      }) => {
        test.setTimeout(240_000);
        await hurry(page);
        await openApp(page, "/?still", { changes: true, language: "es", sharedPages: true });
        await page.waitForTimeout(500);
        const { found, pressed } = await walk(page, phone, seed);
        console.log(`walk ${seed} on ${name}: ${pressed} different things pressed`);
        expect([...found].map(([what, how]) => `${what}\n    after ${how}`)).toEqual([]);
      });
    });
