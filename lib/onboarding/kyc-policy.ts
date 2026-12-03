import { createHash } from "node:crypto";
import type { KycDocumentType } from "./schemas";

export const PRIVATE_KYC_BUCKET = "private-kyc-documents";

export const KYC_SUPPORTED_MIME_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export type SupportedKycMimeType = (typeof KYC_SUPPORTED_MIME_TYPES)[number];

export interface KycUploadPolicy {
  bucketName: string;
  maxFileSizeBytes: number;
  maxDocumentsPerShop: number;
  allowedMimeTypes: SupportedKycMimeType[];
  mandatoryDocumentTypes: KycDocumentType[];
  requireAdminVerificationForActivation: boolean;
  policyStatus: string;
}

export const DEFAULT_KYC_UPLOAD_POLICY: KycUploadPolicy = {
  bucketName: PRIVATE_KYC_BUCKET,
  maxFileSizeBytes: 5 * 1024 * 1024, // 5 MiB configurable baseline (Decision 13 Open)
  maxDocumentsPerShop: 12,
  allowedMimeTypes: [...KYC_SUPPORTED_MIME_TYPES],
  mandatoryDocumentTypes: [], // Intentionally empty while Decisions 01 & 23 remain Open
  requireAdminVerificationForActivation: true,
  policyStatus: "pending_decision_01_13_23",
};

const MIME_TO_EXTENSION: Record<SupportedKycMimeType, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export function normalizeDeclaredKycMimeType(rawMime: string): string {
  const lower = rawMime.trim().toLowerCase().split(";")[0]?.trim() || "";
  if (lower === "image/jpg" || lower === "image/pjpeg") return "image/jpeg";
  if (lower === "application/x-pdf") return "application/pdf";
  return lower;
}

/**
 * Inspects leading file bytes to verify real binary format matches an accepted
 * KYC document signature (PDF, JPEG, PNG, or WebP). Fails closed on spoofing.
 */
export function detectKycMagicMimeType(buffer: Buffer): SupportedKycMimeType | null {
  if (!buffer || buffer.length < 4) return null;

  // PDF: "%PDF-" (25 50 44 46 2D)
  if (
    buffer.length >= 5 &&
    buffer[0] === 0x25 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x44 &&
    buffer[3] === 0x46 &&
    buffer[4] === 0x2d
  ) {
    return "application/pdf";
  }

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

/**
 * Strips path separators, traversal sequences, and unsafe characters from user file names.
 */
export function sanitizeKycFileName(rawFileName: string, extension: string): string {
  const baseOnly = (rawFileName || "kyc-document").split(/[\\/]/).pop() || "kyc-document";
  const withoutDotSegments = baseOnly.replace(/\.\.+/g, ".");
  const stem = withoutDotSegments.replace(/\.[^.]+$/, "");
  const cleanStem = stem
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);

  return `${cleanStem || "kyc-document"}.${extension}`;
}

export interface ValidatedKycFile {
  mimeType: SupportedKycMimeType;
  extension: string;
  sanitizedFileName: string;
  fileSizeBytes: number;
  sha256Checksum: string;
}

export function validateKycFileBuffer(params: {
  buffer: Buffer;
  declaredMimeType?: string | null;
  originalFileName?: string | null;
  policy?: KycUploadPolicy;
}): { ok: true; data: ValidatedKycFile } | { ok: false; code: string; message: string } {
  const policy = params.policy ?? DEFAULT_KYC_UPLOAD_POLICY;
  const { buffer } = params;

  if (!buffer || buffer.length === 0) {
    return {
      ok: false,
      code: "EMPTY_FILE",
      message: "Uploaded KYC file cannot be empty.",
    };
  }

  if (buffer.length > policy.maxFileSizeBytes) {
    const maxMb = (policy.maxFileSizeBytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, "");
    return {
      ok: false,
      code: "FILE_TOO_LARGE",
      message: `Document exceeds the configured ${maxMb} MB maximum file size limit.`,
    };
  }

  const rawName = (params.originalFileName || "").trim();
  if (rawName.includes("..")) {
    return {
      ok: false,
      code: "INVALID_FILENAME",
      message: "Invalid document file name (path traversal segments are blocked).",
    };
  }

  const detectedMime = detectKycMagicMimeType(buffer);
  if (!detectedMime) {
    return {
      ok: false,
      code: "INVALID_FILE_SIGNATURE",
      message: "Unsupported or corrupted file signature. Only authentic PDF, JPEG, PNG, and WebP files are accepted.",
    };
  }

  if (!policy.allowedMimeTypes.includes(detectedMime)) {
    return {
      ok: false,
      code: "UNSUPPORTED_FILE_TYPE",
      message: `File format '${detectedMime}' is currently disabled by platform KYC upload policy.`,
    };
  }

  const declared = normalizeDeclaredKycMimeType(params.declaredMimeType || "");
  if (declared && declared !== "application/octet-stream" && declared !== detectedMime) {
    return {
      ok: false,
      code: "MIME_MISMATCH",
      message: `Declared content type (${declared}) does not match the actual file signature (${detectedMime}).`,
    };
  }

  const extension = MIME_TO_EXTENSION[detectedMime];
  const sanitizedFileName = sanitizeKycFileName(rawName, extension);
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
 * Masks sensitive regulatory identifiers (GSTIN, PAN, licence numbers) before
 * writing diagnostic logs or general audit summaries.
 */
export function maskComplianceIdentifier(value?: string | null): string | null {
  if (!value) return null;
  const cleaned = value.trim();
  if (!cleaned) return null;
  if (cleaned.length <= 4) {
    return "*".repeat(cleaned.length);
  }
  const head = cleaned.slice(0, Math.min(3, cleaned.length - 2));
  const tail = cleaned.slice(-2);
  return `${head}${"*".repeat(Math.max(2, cleaned.length - head.length - tail.length))}${tail}`;
}

