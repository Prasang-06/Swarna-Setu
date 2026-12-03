// =============================================================================
// AURIVON — MODULE 13: MEDIA & STORAGE HARDENING VALIDATOR
// =============================================================================

export interface MediaValidationResult {
  valid: boolean;
  sanitizedPath?: string;
  error?: string;
  errorCode?: string;
}

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

const DISALLOWED_SCHEMES_REGEX = /^(javascript|data|vbscript|file|blob):/i;
const TRAVERSAL_REGEX = /(?:\.\.[/\\]|[/\\]\.\.)/;
const CONTROL_CHAR_REGEX = /[\u0000-\u001F\u007F]/;

/**
 * Validates binary magic bytes for image uploads to prevent file extension spoofing
 * and SVG-based Stored Cross-Site Scripting (XSS).
 */
export function validateImageMagicBytes(
  bytes: Uint8Array | Buffer,
  mimeType: string
): boolean {
  if (!bytes || bytes.length < 12) {
    return false;
  }

  const mime = mimeType.toLowerCase();

  // JPEG: Starts with FF D8 FF
  if (mime === "image/jpeg" || mime === "image/jpg") {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }

  // PNG: Starts with 89 50 4E 47 0D 0A 1A 0A
  if (mime === "image/png") {
    return (
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    );
  }

  // WEBP: Starts with RIFF .... WEBP
  if (mime === "image/webp") {
    const riff = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
    const webp = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
    return riff === "RIFF" && webp === "WEBP";
  }

  return false;
}

/**
 * Verifies that a storage path belongs strictly to the designated showroom tenant namespace.
 * Prevents cross-tenant file attachment and directory traversal.
 */
export function validateTenantMediaStoragePath(
  shopId: string,
  storagePath: string
): MediaValidationResult {
  if (!storagePath || typeof storagePath !== "string") {
    return {
      valid: false,
      error: "Storage path is required.",
      errorCode: "EMPTY_PATH",
    };
  }

  const trimmed = storagePath.trim();

  if (CONTROL_CHAR_REGEX.test(trimmed)) {
    return {
      valid: false,
      error: "Path contains disallowed control characters.",
      errorCode: "INVALID_CHARACTERS",
    };
  }

  if (TRAVERSAL_REGEX.test(trimmed) || trimmed.includes("\\")) {
    return {
      valid: false,
      error: "Path contains directory traversal characters.",
      errorCode: "TRAVERSAL_DETECTED",
    };
  }

  if (DISALLOWED_SCHEMES_REGEX.test(trimmed)) {
    return {
      valid: false,
      error: "Disallowed URI scheme detected.",
      errorCode: "DANGEROUS_SCHEME",
    };
  }

  // Must strictly adhere to the showroom namespace: /api/media/shops/<shopId>/... or shops/<shopId>/...
  const expectedPrefix = `shops/${shopId}/`;
  const normalized = trimmed.startsWith("/api/media/")
    ? trimmed.substring("/api/media/".length)
    : trimmed;

  if (!normalized.startsWith(expectedPrefix)) {
    return {
      valid: false,
      error: `Cross-tenant media attachment rejected. Path does not reside within showroom ${shopId} boundary.`,
      errorCode: "CROSS_TENANT_PATH",
    };
  }

  return {
    valid: true,
    sanitizedPath: trimmed.startsWith("/api/media/") ? trimmed : `/api/media/${normalized}`,
  };
}

/**
 * Validates that an uploaded file does not exceed size limits and has a permitted MIME type.
 */
export function validateUploadedImageFile(
  fileSize: number,
  mimeType: string,
  maxSizeBytes: number = 10 * 1024 * 1024 // 10MB
): MediaValidationResult {
  if (fileSize <= 0) {
    return { valid: false, error: "File is empty.", errorCode: "EMPTY_FILE" };
  }

  if (fileSize > maxSizeBytes) {
    return {
      valid: false,
      error: `File size exceeds maximum allowed threshold of ${Math.round(maxSizeBytes / (1024 * 1024))}MB.`,
      errorCode: "FILE_TOO_LARGE",
    };
  }

  if (!ALLOWED_IMAGE_MIME_TYPES.has(mimeType.toLowerCase())) {
    return {
      valid: false,
      error: "Unsupported file type. Only JPEG, PNG, and WebP images are permitted (SVG is prohibited for security).",
      errorCode: "UNSUPPORTED_MIME",
    };
  }

  return { valid: true };
}
