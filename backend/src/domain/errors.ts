export class AppError extends Error {
  public readonly status: number;
  public readonly error: string;
  public readonly code: string;
  public readonly reason: string;
  public readonly details?: Record<string, unknown>;

  constructor(params: {
    status: number;
    error: string;
    code: string;
    reason: string;
    details?: Record<string, unknown>;
  }) {
    super(params.reason);
    this.name = 'AppError';
    this.status = params.status;
    this.error = params.error;
    this.code = params.code;
    this.reason = params.reason;
    this.details = params.details;
  }

  toJSON(): Record<string, unknown> {
    const payload: Record<string, unknown> = {
      error: this.error,
      code: this.code,
      reason: this.reason,
    };
    if (this.details !== undefined) {
      payload.details = this.details;
    }
    return payload;
  }
}

export function badRequest(
  code: string,
  error: string,
  reason: string,
  details?: Record<string, unknown>,
): AppError {
  return new AppError({ status: 400, error, code, reason, details });
}

export function unauthorized(
  code: string,
  error: string,
  reason: string,
  details?: Record<string, unknown>,
): AppError {
  return new AppError({ status: 401, error, code, reason, details });
}

export function forbidden(
  code: string,
  error: string,
  reason: string,
  details?: Record<string, unknown>,
): AppError {
  return new AppError({ status: 403, error, code, reason, details });
}

export function notFound(
  code: string,
  error: string,
  reason: string,
  details?: Record<string, unknown>,
): AppError {
  return new AppError({ status: 404, error, code, reason, details });
}

export function conflict(
  code: string,
  error: string,
  reason: string,
  details?: Record<string, unknown>,
): AppError {
  return new AppError({ status: 409, error, code, reason, details });
}
