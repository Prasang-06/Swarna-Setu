// =============================================================================
// AURIVON — MODULE 13: REQUEST CORRELATION & TRACEABILITY
// =============================================================================

export const CORRELATION_HEADER = "x-request-id";
export const ALT_CORRELATION_HEADER = "x-correlation-id";

function generateUUID(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/**
 * Extracts an existing correlation ID from headers or generates a new RFC 4122 v4 UUID.
 */
export function resolveCorrelationId(headers: Headers | Record<string, string | null | undefined>): string {
  if (headers instanceof Headers) {
    const fromHeader = headers.get(CORRELATION_HEADER) || headers.get(ALT_CORRELATION_HEADER);
    if (fromHeader && isValidCorrelationId(fromHeader)) {
      return fromHeader;
    }
  } else {
    const fromObj = headers[CORRELATION_HEADER] || headers[ALT_CORRELATION_HEADER];
    if (fromObj && isValidCorrelationId(fromObj)) {
      return fromObj;
    }
  }

  return generateUUID();
}

/**
 * Validates that an incoming correlation ID is a safe string without control characters.
 */
export function isValidCorrelationId(id: string): boolean {
  return typeof id === "string" && id.length > 0 && id.length <= 128 && !/[\u0000-\u001F\u007F]/.test(id);
}
