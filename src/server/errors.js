/** Errors that are safe to show. Anything else is logged with a reference id and reported generically. */
export class AppError extends Error { constructor(code, message, status = 400, extra) { super(message); this.code = code; this.status = status; this.extra = extra; } }
export const fail = (code, message, status, extra) => { throw new AppError(code, message, status, extra); };
