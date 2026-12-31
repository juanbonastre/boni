/** The one error of reading a saved automation (format.ts, connections.ts). */

/** What was saved is not an automation of this format: `path` says where («steps.2.params»). */
export class FormatError extends Error {
  readonly path: string;
  constructor(path: string, message: string) {
    super(`${path}: ${message}`);
    this.name = "FormatError";
    this.path = path;
  }
}
