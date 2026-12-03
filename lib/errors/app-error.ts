/**
 * Domain error classes for AURIVON backend operations.
 * Provide typed HTTP status mapping, machine-readable codes,
 * and safe serialization without leaking secrets or internals.
 */

export interface ErrorIssue {
  field?: string;
  code: string;
  message: string;
}

export class AppError extends Error {
  public readonly code: string;
  public readonly statusCode: number;
  public readonly issues?: ErrorIssue[];

  constructor(message: string, code: string = "INTERNAL_ERROR", statusCode: number = 500, issues?: ErrorIssue[]) {
    super(message);
    this.name = this.constructor.name;
    this.code = code;
    this.statusCode = statusCode;
    this.issues = issues;
    Object.setPrototypeOf(this, new.target.prototype);
  }

  public toResponse() {
    return {
      code: this.code,
      message: this.message,
      ...(this.issues && this.issues.length > 0 ? { details: this.issues } : {}),
    };
  }
}

export class UnauthorizedError extends AppError {
  constructor(message: string = "Authentication required. Please sign in.") {
    super(message, "UNAUTHORIZED", 401);
  }
}

export class ForbiddenError extends AppError {
  constructor(message: string = "Access denied. You lack permission for this operation.") {
    super(message, "FORBIDDEN", 403);
  }
}

export class TenantIsolationError extends AppError {
  constructor(
    message: string = "Access denied. Resource does not belong to your authorized showroom boundary."
  ) {
    super(message, "CROSS_TENANT_VIOLATION", 403);
  }
}

export class NotFoundError extends AppError {
  constructor(resource: string = "Requested resource") {
    super(`${resource} was not found.`, "NOT_FOUND", 404);
  }
}

export class ValidationError extends AppError {
  constructor(message: string = "Input validation failed.", issues?: ErrorIssue[]) {
    super(message, "VALIDATION_FAILED", 400, issues);
  }
}

export class ConflictError extends AppError {
  constructor(message: string = "A conflicting record already exists.", issues?: ErrorIssue[]) {
    super(message, "CONFLICT", 409, issues);
  }
}

export class DatabaseError extends AppError {
  constructor(message: string = "A database operation failed. Please try again.") {
    super(message, "DATABASE_ERROR", 500);
  }
}

