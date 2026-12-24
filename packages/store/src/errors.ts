// The store's one error, with a code the server turns into an HTTP status (its own module so files.ts and store.ts share it).

export class StoreError extends Error {
  code:
    | "invalid"
    | "not-found"
    | "conflict"
    | "undo"
    | "locked"
    | "too-big"
    | "broken"
    | "forbidden"
    /** It says it was seen later than this server's clock: one of the two is wrong, and it can be sent again. */
    | "early";
  /** A conflict's record: the one that changed since (an undo's, so the app can name it). */
  target?: string;
  constructor(code: StoreError["code"], message: string, target?: string) {
    super(message);
    this.code = code;
    if (target !== undefined) this.target = target;
  }
}
