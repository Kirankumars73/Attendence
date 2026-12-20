import { ERROR_HTTP_STATUS, type ErrorCode } from '@presence/shared';

export class AppError extends Error {
  public readonly code: ErrorCode;
  public readonly status: number;
  public readonly detail: string;
  public readonly extras: Record<string, unknown> | undefined;

  constructor(code: ErrorCode, detail: string, extras?: Record<string, unknown>) {
    super(detail);
    this.name = 'AppError';
    this.code = code;
    this.status = ERROR_HTTP_STATUS[code];
    this.detail = detail;
    this.extras = extras;
  }
}

export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  code: ErrorCode;
  detail: string;
  instance?: string;
  requestId?: string;
  [key: string]: unknown;
}

export function toProblemDetails(
  err: AppError,
  instance?: string,
  requestId?: string,
): ProblemDetails {
  const problem: ProblemDetails = {
    type: `https://presence.local/errors/${err.code.toLowerCase()}`,
    title: err.code.replace(/_/g, ' '),
    status: err.status,
    code: err.code,
    detail: err.detail,
    ...(instance ? { instance } : {}),
    ...(requestId ? { requestId } : {}),
    ...(err.extras ?? {}),
  };
  return problem;
}
