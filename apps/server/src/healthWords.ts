/**
 * The words of what stopped working and of its return (health.ts, task 208): what it is, why, and what to do about it,
 * in the person's language. Only from the code of the failure and the owner's own names; never what a server answered.
 */
import type { Kind } from "@boni/agent";
import type { AppLanguage } from "@boni/store";

export type HealthKind =
  | "mail"
  | "reading"
  | "calendar"
  | "models"
  | "model"
  | "budget"
  | "copies"
  | "push"
  | "automation"
  | "bank";

/** What the words need of a thing that fails. */
export interface Said {
  kind: HealthKind;
  code: string;
  since: number;
  name?: string;
  server?: boolean;
  instead?: { model: string; kind: Kind };
  /** Why it fails is only what one try was told (health.ts `isSure`): said so, and nothing of his is blamed. */
  unsure?: boolean;
  /** How long a write waited for the server's disk while it failed, when that was very long. */
  slow?: number;
}

const CONNECTIONS: Record<string, string> = {
  anthropic: "Anthropic",
  openrouter: "OpenRouter",
  typesafe: "TypeSafe",
};
const named = (s: Pick<Said, "name">) => {
  const n = s.name ?? "";
  return n.length > 60 ? `${n.slice(0, 59)}…` : n;
};

/** The thing, as the subject of a sentence. */
function what(s: Pick<Said, "kind" | "name">, en: boolean): string {
  const n = named(s);
  switch (s.kind) {
    case "mail":
      return en ? "your mail" : "tu correo";
    case "bank":
      return en ? `reading the bank ${n}` : `la lectura del banco ${n}`;
    case "reading":
      return en ? "the automation «Leer correo»" : "la automatización «Leer correo»";
    case "calendar":
      if (!n) return en ? "an external calendar" : "un calendario externo";
      return en ? `the calendar «${n}»` : `el calendario «${n}»`;
    case "models": {
      const c = CONNECTIONS[n] ?? n;
      return en ? `the models of ${c}` : `los modelos de ${c}`;
    }
    case "model":
      return en ? `the model ${n}` : `el modelo ${n}`;
    case "budget":
      return en ? "what Boni does alone with models" : "lo que Boni hace solo con modelos";
    case "copies":
      return en ? "the daily copy of your data" : "la copia diaria de tus datos";
    case "push":
      return en ? "the notices on your phone" : "los avisos en el móvil";
    case "automation":
      if (!n) return en ? "an automation" : "una automatización";
      return en ? `the automation «${n}»` : `la automatización «${n}»`;
  }
}

const list = (parts: string[], en: boolean) =>
  parts.length < 2
    ? (parts[0] ?? "")
    : `${parts.slice(0, -1).join(", ")} ${en ? "and" : "y"} ${parts.at(-1)}`;

const when = (at: number, en: boolean, tz: string) => {
  const f = (o: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(en ? "en-GB" : "es-ES", { ...o, timeZone: tz }).format(at);
  const day = f({ day: "numeric", month: "long" });
  const time = f({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  return en ? `${day} at ${time}` : `el ${day} a las ${time}`;
};

/** The kinds of call as Ajustes → Modelos names them. */
const KINDS_SAID: Record<Kind, [es: string, en: string]> = {
  agent: ["Agente", "Agent"],
  reading: ["Lectura", "Reading"],
  decision: ["Decisión", "Decision"],
};
/**
 * Which model Boni uses while the account of another is refused (A-54), and for which kind of call, since another kind
 * may have none; nothing when none may stand in.
 */
function meanwhile(s: Said, en: boolean): string {
  if (s.kind !== "models" || !s.instead) return "";
  const { model, kind } = s.instead;
  const m = model.length > 60 ? `${model.slice(0, 59)}…` : model;
  const [es, english] = KINDS_SAID[kind];
  return en
    ? ` Meanwhile, for “${english}” Boni uses ${m}, which you already evaluated.`
    : ` Mientras tanto, para «${es}» Boni usa ${m}, que ya evaluaste.`;
}

/** What is known when the cause is not sure (task 352). */
function unknown(s: Said, en: boolean): string {
  const t = (es: string, english: string) => (en ? english : es);
  const known =
    s.kind === "push"
      ? t(
          "El servidor de avisos (ntfy) rechaza a Boni, pero no es seguro que sea por la clave.",
          "The notices server (ntfy) refuses Boni, but it is not sure that the key is why.",
        )
      : s.kind === "mail" && s.code === "auth"
        ? t(
            "El servidor de correo no deja entrar a Boni, pero no es seguro que sea por la contraseña.",
            "The mail server does not let Boni in, but it is not sure that the password is why.",
          )
        : t("Aún no se sabe por qué.", "Why is not known yet.");
  return `${known} ${t(
    "No tienes que hacer nada por ahora: Boni sigue probando y te avisa cuando lo sepa o cuando vuelva.",
    "For now you need do nothing: Boni keeps trying and tells you when it knows or when it is back.",
  )}`;
}

/** What a server's disk that is stalled can cause: its own answers late, or a neighbour's that cannot read its data. */
const BY_DISK = /^(?:network|timeout|failed|push-failed)$/;
/** That the server's disk was very slow while these failed, when that may be why. */
function disk(things: readonly Said[], en: boolean, over: boolean): string {
  const slow = Math.max(
    0,
    ...things
      .filter((s) => s.kind !== "automation" && (s.unsure || BY_DISK.test(s.code)))
      .map((s) => s.slow ?? 0),
  );
  if (!slow) return "";
  const n = Math.round(slow / 1000);
  return en
    ? ` At the same time the server's disk was very slow (a write took ${n} s): that ${over ? "may have been" : "may be"} why.`
    : ` A la vez, el disco del servidor iba muy lento (escribir en él tardó ${n} s): ${over ? "pudo" : "puede"} ser por eso.`;
}
/** With `more` when it still fits in a notice. */
const fitting = (text: string, more: string) =>
  text.length + more.length <= 500 ? `${text}${more}` : text;

/** Why, and what to do: a sentence or two. */
function why(s: Said, en: boolean): string {
  if (s.unsure) return unknown(s, en);
  const t = (es: string, english: string) => (en ? english : es);
  const itself = t(
    "No tienes que hacer nada si es algo pasajero: Boni sigue probando y te avisa cuando vuelva.",
    "If it is passing you need do nothing: Boni keeps trying and tells you when it is back.",
  );
  switch (s.kind) {
    case "mail":
      if (s.code === "auth")
        return t(
          "El servidor de correo no acepta el usuario o la contraseña; pasa, por ejemplo, al cambiar la contraseña de la cuenta. Crea una contraseña de aplicación nueva en tu cuenta de correo y ponla en Ajustes → Correo.",
          "The mail server does not accept the user or password; it happens, for example, after changing the account's password. Create a new app password in your mail account and enter it in Settings → Mail.",
        );
      if (s.code === "fetch-stopped")
        return t(
          "La automatización «Traer correo» se ejecutó sin guardar el correo. Ábrela en Automatizaciones y corrígela: no vuelve a ejecutarse hasta que publiques un cambio.",
          "The automation «Traer correo» ran without keeping the mail. Open it in Automations and fix it: it does not run again until you publish a change.",
        );
      if (s.code === "network" || s.code === "timeout")
        return `${t("El servidor de correo no responde.", "The mail server does not answer.")} ${itself}`;
      if (s.code === "failed")
        return t(
          "Boni no ha podido guardarlo. El motivo está en el registro del servidor; Boni lo sigue intentando.",
          "Boni could not keep it. The reason is in the server's log; Boni keeps trying.",
        );
      return t(
        "El servidor de correo contesta algo que Boni no entiende. Mira el servidor y la carpeta en Ajustes → Correo.",
        "The mail server answers something Boni does not understand. Check the server and the folder in Settings → Mail.",
      );
    case "bank":
      if (s.code === "expired")
        return t(
          "El permiso que le diste en tu banco ha acabado. Dale a «Renovar» en Ajustes → Bancos: lo que se quedó sin leer entra solo.",
          "The consent you gave at your bank is over. Press «Renew» in Settings → Banks: what was not read comes in by itself.",
        );
      if (s.code === "action-required")
        return t(
          "Tu banco pide que entres antes en su app o en su web, por si tienes algo que aceptar allí. Luego dale a «Leer ahora» en Ajustes → Bancos.",
          "Your bank asks you to sign in to its app or site first, in case there is something to accept there. Then press «Read now» in Settings → Banks.",
        );
      if (s.code === "setup")
        return t(
          "Enable Banking no acepta la aplicación o su clave. Mira allí que siga activa, o ponla otra vez en Ajustes → Bancos.",
          "Enable Banking does not accept the application or its key. Check there that it is still active, or enter it again in Settings → Banks.",
        );
      return `${t("El banco no da los movimientos.", "The bank does not give the movements.")} ${itself}`;
    case "reading":
      return t(
        "No puede empezar: el correo espera en la cola y se leerá en cuanto pueda. Ábrela en Automatizaciones para ver qué le falta.",
        "It cannot start: the mail waits in the queue and is read as soon as it can. Open it in Automations to see what it lacks.",
      );
    case "calendar":
      if (/^http-4(?:0[134]|10)$/.test(s.code) || s.code === "not-calendar")
        return t(
          "Su dirección ya no da el calendario. Copia la dirección nueva donde lo tengas y cámbiala en Boni Calendar, en Ajustes → Calendarios externos.",
          "Its address no longer gives the calendar. Copy the new address from where you keep it and change it in Boni Calendar, in Settings → External calendars.",
        );
      return `${t("No se puede descargar; se sigue viendo la última copia.", "It cannot be downloaded; the last copy is still shown.")} ${itself}`;
    case "models":
      if (s.code === "bad-key" || s.code === "no-api-key")
        return s.server
          ? t(
              "No acepta la clave del servidor. Pon una tuya en Ajustes → Modelos, o cambia la del servidor.",
              "It does not accept the server's key. Enter one of yours in Settings → Models, or change the server's.",
            )
          : t(
              "No acepta tu clave. Crea una nueva en su web y ponla en Ajustes → Modelos.",
              "It does not accept your key. Create a new one on its site and enter it in Settings → Models.",
            );
      if (s.code === "no-credit")
        return t(
          "La cuenta no tiene saldo. Recárgala en su web.",
          "The account has no credit. Top it up on its site.",
        );
      if (s.code === "spend-limit")
        return t(
          "La cuenta llegó a su límite de gasto. Súbelo en su web, o espera a que se renueve.",
          "The account reached its spending limit. Raise it on its site, or wait until it renews.",
        );
      return `${t("No responden.", "They do not answer.")} ${itself}`;
    case "model":
      if (s.code === "forbidden")
        return t(
          "Su proveedor no deja usarlo: la cuenta no tiene permiso, o la clave llegó a su límite. Míralo en su web, o elige otro en Ajustes → Modelos.",
          "Its provider does not let it be used: the account has no permission, or the key reached its limit. Check it on its site, or choose another in Settings → Models.",
        );
      return t(
        "Su proveedor ya no lo ofrece. Elige otro en Ajustes → Modelos.",
        "Its provider no longer offers it. Choose another in Settings → Models.",
      );
    case "budget":
      return t(
        "Se ha gastado el presupuesto del mes. Súbelo en Ajustes → Modelos, o espera al mes que viene.",
        "The month's budget is spent. Raise it in Settings → Models, or wait until next month.",
      );
    case "copies":
      if (s.code === "disk-full")
        return t(
          "No queda sitio en el disco del servidor. Haz sitio: Boni la repite sola.",
          "The server's disk is full. Make room: Boni does it again by itself.",
        );
      if (s.code === "store-gone")
        return t(
          "Al arrancar, el almacén de una cuenta no estaba y Boni ha abierto uno vacío. Sus copias siguen en el servidor: recupéralo antes de dos semanas (docs/servidor.md, «Recuperar Boni desde sus copias»).",
          "At the start an account's store was not there and Boni opened an empty one. Its copies are still on the server: recover it within two weeks (docs/servidor.md, «Recuperar Boni desde sus copias»).",
        );
      if (s.code === "damaged")
        return t(
          "Se hace, pero no se puede abrir; puede ser el disco del servidor. El motivo está en su registro, en la línea «backup failed». Las copias anteriores siguen guardadas.",
          "It is made, but it does not open; it may be the server's disk. The reason is in its log, in the line «backup failed». The earlier copies are still kept.",
        );
      if (s.code === "incomplete")
        return t(
          "Se hace, pero le faltan archivos que ya no están en el disco del servidor. Cuáles, en su registro, en la línea «backup checked».",
          "It is made, but it lacks files that are no longer on the server's disk. Which ones, in its log, in the line «backup checked».",
        );
      return t(
        "El servidor no puede hacerla. El motivo está en su registro, en la línea «backup failed»; Boni lo sigue intentando.",
        "The server cannot make it. The reason is in its log, in the line «backup failed»; Boni keeps trying.",
      );
    case "push":
      return s.code === "push-refused"
        ? t(
            "El servidor de avisos no acepta la clave de Boni. Revisa BONI_PUSH_TOKEN en el servidor.",
            "The notices server does not accept Boni's key. Check BONI_PUSH_TOKEN on the server.",
          )
        : t(
            "El servidor de avisos (ntfy) no los recoge. Mira si está en marcha.",
            "The notices server (ntfy) does not take them. Check that it is running.",
          );
    case "automation":
      return t("Mira por qué en Ejecuciones.", "See why in Runs.");
  }
}

/** That these stopped working: one, with why; several, taken down by one cut. */
export function downText(things: readonly Said[], language: AppLanguage, tz: string): string {
  const en = language === "en";
  const [one] = things;
  if (!one) return "";
  const since = when(Math.min(...things.map((x) => x.since)), en, tz);
  const slow = disk(things, en, false);
  if (things.length === 1)
    return fitting(
      en
        ? `Not working: ${what(one, en)}, since ${since}. ${why(one, en)}${meanwhile(one, en)}`
        : `Ha dejado de funcionar: ${what(one, en)}, desde ${since}. ${why(one, en)}${meanwhile(one, en)}`,
      slow,
    );
  const names = list(some(things, en), en);
  return fitting(
    en
      ? `Boni cannot connect since ${since}. Not working: ${names}. Check that the server has internet; Boni keeps trying and tells you when it is back.`
      : `Boni no consigue conectarse desde ${since}. No funciona: ${names}. Mira si el servidor tiene internet; Boni sigue probando y te avisa cuando vuelva.`,
    slow,
  );
}

/** At most four by name, so a notice keeps its last sentence (500 characters). */
function some(things: readonly Said[], en: boolean): string[] {
  const names = things.map((x) => what(x, en));
  return names.length <= 4
    ? names
    : [...names.slice(0, 3), en ? `${names.length - 3} more` : `${names.length - 3} cosas más`];
}

/** That these work again, and what of the same notice still does not. */
export function backText(
  things: readonly Said[],
  still: readonly Said[],
  language: AppLanguage,
  tz: string,
): string {
  const en = language === "en";
  const since = when(Math.min(...things.map((x) => x.since)), en, tz);
  const names = list(some(things, en), en);
  const text = en
    ? `Working again: ${names}. It was failing since ${since}.`
    : `Vuelve a funcionar: ${names}. Fallaba desde ${since}.`;
  const mail = things.some((x) => x.kind === "mail" && x.code !== "fetch-stopped")
    ? en
      ? " The mail that arrived meanwhile is coming in now."
      : " El correo que llegó mientras tanto está entrando ahora."
    : "";
  const rest = still.length
    ? en
      ? ` Still not working: ${list(some(still, en), en)}.`
      : ` Sigue sin funcionar: ${list(some(still, en), en)}.`
    : "";
  return fitting(`${text}${mail}${rest}`, disk(things, en, true));
}

/** The thing by itself, as the history of failures names it (failures.ts). */
export const thingText = (s: Pick<Said, "kind" | "name">, language: AppLanguage): string => {
  const text = what(s, language === "en");
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
};

/** Why a try failed, by its code, whatever became of it since: the notice's words also say what to do now. */
const REASONS: Record<string, [es: string, en: string]> = {
  "mail auth": [
    "El servidor de correo no aceptó el usuario o la contraseña.",
    "The mail server did not accept the user or password.",
  ],
  "mail fetch-stopped": [
    "«Traer correo» se ejecutó sin guardar el correo.",
    "«Traer correo» ran without keeping the mail.",
  ],
  "mail protocol": [
    "El servidor de correo contestó algo que Boni no entiende.",
    "The mail server answered something Boni does not understand.",
  ],
  "mail failed": ["Boni no pudo guardar el correo.", "Boni could not keep the mail."],
  "bank expired": ["El permiso del banco había acabado.", "The bank's consent was over."],
  "bank action-required": [
    "El banco pedía entrar antes en su app o en su web.",
    "The bank asked to sign in to its app or site first.",
  ],
  "bank setup": [
    "Enable Banking no aceptó la aplicación o su clave.",
    "Enable Banking did not accept the application or its key.",
  ],
  "bank bank-down": ["El banco no respondía.", "The bank did not answer."],
  "bank failed": [
    "El banco contestó algo que Boni no entiende.",
    "The bank answered something Boni does not understand.",
  ],
  "reading not-started": ["No podía empezar.", "It could not start."],
  "calendar not-calendar": [
    "Su dirección no dio un calendario.",
    "Its address did not give a calendar.",
  ],
  "models bad-key": ["El proveedor no aceptó la clave.", "The provider did not accept the key."],
  "models no-api-key": ["No tenía clave.", "It had no key."],
  "models no-credit": ["La cuenta no tenía saldo.", "The account had no credit."],
  "models spend-limit": [
    "La cuenta llegó a su límite de gasto.",
    "The account reached its spending limit.",
  ],
  "models rate-limit": [
    "El proveedor pidió esperar: demasiadas llamadas seguidas.",
    "The provider asked to wait: too many calls in a row.",
  ],
  "models overloaded": ["El proveedor estaba saturado.", "The provider was overloaded."],
  "models server-error": [
    "El proveedor tuvo un fallo suyo.",
    "The provider had a fault of its own.",
  ],
  "model no-model": ["Su proveedor ya no lo ofrece.", "Its provider no longer offers it."],
  "model forbidden": ["Su proveedor no dejó usarlo.", "Its provider did not let it be used."],
  "budget budget": ["Se gastó el presupuesto del mes.", "The month's budget was spent."],
  "copies disk-full": ["No quedaba sitio en el disco del servidor.", "The server's disk was full."],
  "copies store-gone": [
    "Al arrancar faltaba el almacén de una cuenta.",
    "At the start an account's store was missing.",
  ],
  "copies damaged": ["La copia se hizo, pero no se abría.", "The copy was made, but did not open."],
  "copies incomplete": ["A la copia le faltaban archivos.", "The copy lacked files."],
  "push push-refused": [
    "El servidor de avisos (ntfy) no aceptó la clave de Boni.",
    "The notices server (ntfy) did not accept Boni's key.",
  ],
  "push push-failed": [
    "El servidor de avisos (ntfy) contestó con un error.",
    "The notices server (ntfy) answered with an error.",
  ],
  "automation failed": ["Una ejecución suya falló.", "One of its runs failed."],
};
/** Why it failed, from its last code, whether that is sure, and whether the server's disk may be why. */
export function reasonText(
  s: Pick<Said, "kind" | "code" | "unsure" | "slow">,
  language: AppLanguage,
): string {
  const en = language === "en";
  const status = /^http-(\d{3})/.exec(s.code)?.[1];
  const [es, english] =
    REASONS[`${s.kind} ${s.code}`] ??
    (s.code === "network" || s.code === "timeout"
      ? ["No respondía.", "It did not answer."]
      : status
        ? [`Contestó con un error (${status}).`, `It answered with an error (${status}).`]
        : ["No se sabe por qué.", "It is not known why."]);
  const doubt = !s.unsure
    ? ""
    : en
      ? " It was not sure that this was why: it may have been a passing fault of that server."
      : " No es seguro que fuera por eso: pudo ser un fallo pasajero de ese servidor.";
  return `${en ? english : es}${doubt}${disk([{ ...s, since: 0 }], en, true)}`;
}
