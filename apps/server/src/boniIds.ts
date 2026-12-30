/**
 * The ids Boni's own automations are stored under, those of their flows of before (AU-221): a leaf, so what only needs
 * the id imports nothing else. Which automation each is, and whether it is Boni's: automations/boni.ts `boniOf`.
 */
export const MAIL_FLOW = "leer-correo";
/** «Traer correo»: new mail in the mailbox, brought into the mail's collection. */
export const FETCH_FLOW = "traer-correo";
/** «Revisar instrucciones»: the owner's decisions on mail proposals, read by the reviewer. */
export const REVIEW_FLOW = "revisar-guia";
/** «Aviso del presupuesto»: the month's spending on models passes the warning. */
export const BUDGET_FLOW = "aviso-presupuesto";
