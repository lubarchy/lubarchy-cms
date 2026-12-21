export class CoreError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly statusCode: number,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class CoreValidationError extends CoreError {
  constructor(message: string, details?: unknown) {
    super(message, "VALIDATION_ERROR", 400, details);
  }
}

export class CoreNotFoundError extends CoreError {
  constructor(message: string, details?: unknown) {
    super(message, "NOT_FOUND", 404, details);
  }
}

export class CoreConflictError extends CoreError {
  constructor(message: string, details?: unknown) {
    super(message, "CONFLICT", 409, details);
  }
}

export class CoreUnauthorizedError extends CoreError {
  constructor(message: string, details?: unknown) {
    super(message, "UNAUTHORIZED", 401, details);
  }
}

export class CoreForbiddenError extends CoreError {
  constructor(message: string, details?: unknown) {
    super(message, "FORBIDDEN", 403, details);
  }
}
