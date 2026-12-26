/** Fehler, dessen Meldung der Agent sehen darf. */
export class ToolError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}
