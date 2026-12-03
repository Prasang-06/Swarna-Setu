// =============================================================================
// AURIVON — MODULE 13: INPUT BOUNDS & DEFENSIVE SANITIZATION
// =============================================================================

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;
export const MIN_PAGE_SIZE = 1;

export interface BoundedPagination {
  page: number;
  limit: number;
  skip: number;
  take: number;
}

/**
 * Enforces strict lower and upper bounds on pagination query parameters
 * to protect against server resource exhaustion via unbound requests.
 */
export function clampPaginationParams(
  pageRaw?: unknown,
  limitRaw?: unknown,
  maxLimit: number = MAX_PAGE_SIZE
): BoundedPagination {
  let page = typeof pageRaw === "number" ? pageRaw : parseInt(String(pageRaw || 1), 10);
  if (isNaN(page) || page < 1) {
    page = 1;
  }

  let limit = typeof limitRaw === "number" ? limitRaw : parseInt(String(limitRaw || DEFAULT_PAGE_SIZE), 10);
  if (isNaN(limit) || limit < MIN_PAGE_SIZE) {
    limit = DEFAULT_PAGE_SIZE;
  } else if (limit > maxLimit) {
    limit = maxLimit;
  }

  const skip = (page - 1) * limit;
  const take = limit;

  return {
    page,
    limit,
    skip,
    take,
  };
}

/**
 * Strips null bytes and control characters from user text inputs.
 */
export function sanitizeTextInput(input: unknown, maxLength: number = 2000): string {
  if (typeof input !== "string") {
    return "";
  }

  // Remove null bytes and non-printable control characters (except common whitespace)
  const cleaned = input
    .replace(/\0/g, "")
    .replace(/[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim();

  return cleaned.slice(0, maxLength);
}
