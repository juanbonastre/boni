/** The SHA-256 of a text, in hexadecimal: what a document, a step's parameters or a row are compared by. */
import { createHash } from "node:crypto";

export const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
