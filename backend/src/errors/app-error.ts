/**
 * Kind of a domain error — the only signal the HTTP boundary needs to pick
 * a status code. Kept as a closed union so the global filter's mapping
 * stays exhaustive.
 */
export type AppErrorKind =
  'VALIDATION' | 'UNAUTHORIZED' | 'FORBIDDEN' | 'NOT_FOUND' | 'CONFLICT';

/**
 * Base class for every error thrown by services, utils and plugins.
 * Carries a stable machine-readable `code` (see error-codes.ts) and a
 * human-readable `message` taken from the error-messages constants —
 * never a hardcoded string. Nest HTTP exceptions stay at the HTTP
 * boundary (guards, controllers); everything below it throws `AppError`.
 */
export class AppError extends Error {
  constructor(
    readonly kind: AppErrorKind,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

/** Input failed validation or transformation (HTTP 400). */
export class ValidationError extends AppError {
  constructor(code: string, message: string) {
    super('VALIDATION', code, message);
    this.name = 'ValidationError';
  }
}

/** Missing or invalid credentials (HTTP 401). */
export class UnauthorizedError extends AppError {
  constructor(code: string, message: string) {
    super('UNAUTHORIZED', code, message);
    this.name = 'UnauthorizedError';
  }
}

/** Authenticated but not allowed to perform the action (HTTP 403). */
export class ForbiddenError extends AppError {
  constructor(code: string, message: string) {
    super('FORBIDDEN', code, message);
    this.name = 'ForbiddenError';
  }
}

/** Requested entity does not exist (HTTP 404). */
export class NotFoundError extends AppError {
  constructor(code: string, message: string) {
    super('NOT_FOUND', code, message);
    this.name = 'NotFoundError';
  }
}

/** State conflict, e.g. duplicate unique value (HTTP 409). */
export class ConflictError extends AppError {
  constructor(code: string, message: string) {
    super('CONFLICT', code, message);
    this.name = 'ConflictError';
  }
}
