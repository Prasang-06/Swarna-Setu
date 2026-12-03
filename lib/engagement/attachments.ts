import { createHash, randomUUID } from "node:crypto";

export const PRIVATE_CUSTOM_REFERENCES_BUCKET = "private-custom-references";

export const CUSTOM_REF_SUPPORTED_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export type SupportedCustomRefMimeType = (typeof CUSTOM_REF_SUPPORTED_MIME_TYPES)[number];

export const CUSTOM_REQUEST_MAX_ATTACHMENTS = 6;
export const CUSTOM_REQUEST_MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MiB per image

export const SAFE_CUSTOM_REF_PATH_REGEX =
  /^custom-requests\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[a-zA-Z0-9._-]+\.(jpg|png|webp)$/i;

const MIME_TO_EXT: Record<SupportedCustomRefMimeType, "jpg" | "png" | "webp"> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export function normalizeDeclaredCustomRefMimeType(rawMime: string): string {
  const lower = rawMime.trim().toLowerCase().split(";")[0]?.trim() || "";
  if (lower === "image/jpg" || lower === "image/pjpeg") return "image/jpeg";
  return lower;
}

/**
 * Inspects binary magic headers so spoofed MIME types or non-image payloads
 * (HTML, SVG scripts, PDFs, executables) fail closed.
 */
export function detectCustomReferenceMagicMimeType(
  buffer: Buffer
): SupportedCustomRefMimeType | null {
  if (!buffer || buffer.length < 4) return null;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return "image/png";
  }

  // WebP: RIFF....WEBP
  if (
    buffer.length >= 12 &&
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    return "image/webp";
  }

  return null;
}

export function sanitizeAttachmentFileName(
  rawFileName: string,
  extension: string
): string {
  const baseOnly = (rawFileName || "design-reference").split(/[\\/]/).pop() || "design-reference";
  const withoutDotSegments = baseOnly.replace(/\.\.+/g, ".");
  const stem = withoutDotSegments.replace(/\.[^.]+$/, "");
  const cleanStem = stem
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 72);

  return `${cleanStem || "design-reference"}.${extension}`;
}

export function safeAttachmentDispositionName(rawName: string): string {
  const cleaned = rawName.replace(/[^a-zA-Z0-9._-]/g, "-").slice(0, 96);
  return cleaned || "design-reference.jpg";
}

export interface ValidatedCustomRefFile {
  mimeType: SupportedCustomRefMimeType;
  extension: "jpg" | "png" | "webp";
  sanitizedFileName: string;
  fileSizeBytes: number;
  sha256Checksum: string;
}

export function validateCustomReferenceImageBuffer(params: {
  buffer: Buffer;
  declaredMimeType?: string | null;
  originalFileName?: string | null;
  maxBytes?: number;
}): { ok: true; data: ValidatedCustomRefFile } | { ok: false; code: string; message: string } {
  const maxBytes = params.maxBytes ?? CUSTOM_REQUEST_MAX_FILE_BYTES;
  const { buffer } = params;

  if (!buffer || buffer.length === 0) {
    return {
      ok: false,
      code: "EMPTY_FILE",
      message: "Uploaded reference image cannot be empty.",
    };
  }

  if (buffer.length > maxBytes) {
    const maxMb = (maxBytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, "");
    return {
      ok: false,
      code: "FILE_TOO_LARGE",
      message: `Design reference image exceeds the ${maxMb} MB maximum file size limit.`,
    };
  }

  const rawName = (params.originalFileName || "").trim();
  if (rawName.includes("..") || rawName.includes("/") || rawName.includes("\\")) {
    // Extract only when client didn't try path traversal; block explicit traversal strings
    if (rawName.includes("..") || rawName.includes("\\") || rawName.startsWith("/")) {
      return {
        ok: false,
        code: "INVALID_FILENAME",
        message: "Invalid attachment file name (path traversal sequences are blocked).",
      };
    }
  }

  const detectedMime = detectCustomReferenceMagicMimeType(buffer);
  if (!detectedMime) {
    return {
      ok: false,
      code: "INVALID_FILE_SIGNATURE",
      message:
        "Unsupported or corrupted image signature. Only authentic JPEG, PNG, and WebP design reference images are accepted.",
    };
  }

  const declared = normalizeDeclaredCustomRefMimeType(params.declaredMimeType || "");
  if (declared && declared !== "application/octet-stream" && declared !== detectedMime) {
    return {
      ok: false,
      code: "MIME_MISMATCH",
      message: `Declared image content type (${declared}) does not match the actual image signature (${detectedMime}).`,
    };
  }

  const extension = MIME_TO_EXT[detectedMime];
  const sanitizedFileName = sanitizeAttachmentFileName(rawName, extension);
  const sha256Checksum = createHash("sha256").update(buffer).digest("hex");

  return {
    ok: true,
    data: {
      mimeType: detectedMime,
      extension,
      sanitizedFileName,
      fileSizeBytes: buffer.length,
      sha256Checksum,
    },
  };
}

/**
 * Generates an unpredictable server-derived private storage path.
 */
export function buildCustomRequestAttachmentStoragePath(
  customerId: string,
  customRequestId: string,
  extension: "jpg" | "png" | "webp"
): string {
  const token = randomUUID();
  return `custom-requests/${customerId}/${customRequestId}/${token}.${extension}`;
}

export function buildCustomRequestAttachmentRetrievalPath(storagePath: string): string {
  return `/api/engagement/attachments/${storagePath}`;
}

