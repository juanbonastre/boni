/** A tool's refusal, by its fixed code: in a file that imports nothing, so whatever a tool calls can refuse as it does (T-30). */
export class ToolError extends Error {
  code: string;
  /** What does not fit, in words of the code's own: a model is told it beside the code, to mend what it wrote. */
  why?: string;
  /** `cause`: the error of the area's own code it says, with what that one tells besides its code. */
  constructor(code: string, options?: ErrorOptions) {
    super(code, options);
    this.code = code;
  }
}
