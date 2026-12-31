/**
 * What Boni says of a bank outside the app, in the person's language (docs/bancos.md §7): the two notices of its own and
 * the page the bank's site comes back to. The bank's name is the only thing in them that is not Boni's words.
 */
import type { BankCode } from "@boni/banks";
import type { AppLanguage } from "@boni/store";

const nameOf = (bank: string) => (bank.length > 60 ? `${bank.slice(0, 59)}…` : bank);

/** That a consent ends soon. */
export function endsText(bank: string, days: number, language: AppLanguage): string {
  const b = nameOf(bank);
  if (language === "en")
    return `${days <= 0 ? "Today" : days === 1 ? "Tomorrow" : `In ${days} days`} Boni will stop being able to read ${b}. Renew it in Settings → Banks: it takes a minute and nothing is lost.`;
  return `${days <= 0 ? "Hoy" : days === 1 ? "Mañana" : `En ${days} días`} Boni dejará de poder leer ${b}. Renuévalo en Ajustes → Bancos: es un minuto y no se pierde nada.`;
}

/** That lines wait for him: how many, never what they say. */
export function waitText(n: number, language: AppLanguage): string {
  if (language === "en")
    return n === 1
      ? "1 movement from the bank is waiting for you in Settings → Banks."
      : `${n} movements from the bank are waiting for you in Settings → Banks.`;
  return n === 1
    ? "Hay 1 movimiento del banco esperándote en Ajustes → Bancos."
    : `Hay ${n} movimientos del banco esperándote en Ajustes → Bancos.`;
}

/** Why the way back from the bank did not end well; the rest is «otra cosa». */
const BACK: Partial<Record<BankCode, [es: string, en: string]>> = {
  cancelled: ["Lo has cancelado en la web del banco.", "You cancelled it on the bank's site."],
  code: [
    "Esta dirección ya no vale: es de un solo uso y dura quince minutos. Vuelve a Boni y pulsa «Conectar» otra vez.",
    "This address is no longer valid: it works once and lasts fifteen minutes. Go back to Boni and press «Connect» again.",
  ],
  "no-accounts": [
    "El banco no ha dado ninguna cuenta. Vuelve a Boni, pulsa «Conectar» otra vez y marca al menos una.",
    "The bank gave no account. Go back to Boni, press «Connect» again and tick at least one.",
  ],
};

/** The whole page: plain text of Boni's, no script, nothing of the bank's or of the address. */
export function backPage(code: BankCode | null, language: AppLanguage): string {
  const en = language === "en";
  const title =
    code === null
      ? en
        ? "Bank connected"
        : "Banco conectado"
      : en
        ? "The bank was not connected"
        : "El banco no se ha conectado";
  const said =
    code === null
      ? en
        ? "You can close this page and go back to Boni: it is reading your movements."
        : "Puedes cerrar esta página y volver a Boni: ya está leyendo tus movimientos."
      : ((BACK[code] ?? [
          "Vuelve a Boni y pulsa «Conectar» otra vez en un rato.",
          "Go back to Boni and press «Connect» again in a while.",
        ])[en ? 1 : 0] as string);
  return `<!doctype html><html lang="${en ? "en" : "es"}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>body{font:17px/1.5 system-ui,sans-serif;max-width:28rem;margin:20vh auto 0;padding:0 1.5rem;color-scheme:light dark}h1{font-size:1.4rem}</style><h1>${title}</h1><p>${said}</p></html>`;
}
