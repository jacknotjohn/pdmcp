export const ERROR_STATUS = {
  INVALID_INPUT: 400,
  UNAUTHORIZED: 401,
  NOT_FOUND: 404,
  ALREADY_ANSWERED: 409,
  SESSION_NOT_OPEN: 409,
  SESSION_CLOSED: 409,
  RESULTS_NOT_AVAILABLE: 409,
  LIMIT_ITEMS: 422,
  LIMIT_PARTICIPANTS: 422,
  RATE_LIMITED: 429,
  INTERNAL: 500,
};

export class ApiError extends Error {
  constructor(code, message, details = undefined) {
    super(message);
    this.code = code;
    this.status = ERROR_STATUS[code] ?? 500;
    this.details = details;
  }

  toJSON() {
    return { error: { code: this.code, message: this.message, ...(this.details ? { details: this.details } : {}) } };
  }
}

export const invalid = (message, details) => new ApiError('INVALID_INPUT', message, details);

export const UNAUTHORIZED_MESSAGE =
  'This link or token is not valid. It may be mistyped, or the session may have been deleted.';
export const unauthorized = () => new ApiError('UNAUTHORIZED', UNAUTHORIZED_MESSAGE);
