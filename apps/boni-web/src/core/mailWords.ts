// Why something of «Correo» failed, in words.

/** The words of an error's code; one this app has no words for is said as a failure, never as its code. */
export function mailError(t: (k: string) => string, code: string, of = "mail.error"): string {
  for (const key of [`${of}.${code}`, `mail.error.${code}`]) {
    const words = t(key);
    if (words !== key) return words;
  }
  return t("mail.error.failed");
}
