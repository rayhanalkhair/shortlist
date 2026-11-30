/**
 * Services and actions return a typed result and throw only for real bugs (stack convention).
 * `unauthorized` is added to the spec's codes: it means "no session".
 */
export type ErrorCode =
  | "validation"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "upstream"
  | "limit"
  | "schema"
  | "truncated";

export interface AppError {
  code: ErrorCode;
  message: string;
  /** For `limit` errors with a known reset (the daily quota): ISO time the limit lifts. */
  resetsAt?: string;
}

export type Result<T> = { ok: true; data: T } | { ok: false; error: AppError };

export const ok = <T>(data: T): Result<T> => ({ ok: true, data });

export const fail = (code: ErrorCode, message: string, resetsAt?: string): Result<never> => ({
  ok: false,
  error: resetsAt === undefined ? { code, message } : { code, message, resetsAt },
});
