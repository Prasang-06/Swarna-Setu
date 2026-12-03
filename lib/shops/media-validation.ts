import type { ShopBrandingMediaKind } from "./types";

export const PUBLIC_JEWELLERY_MEDIA_BUCKET = "public-jewellery-media";

/**
 * Maximum branding file size limit: strictly below 5 MiB (< 5,242,880 bytes).
 */
export const MAX_BRAND_MEDIA_BYTES = 5 * 1024 * 1024;
export const MAX_ALLOWED_BRAND_MEDIA_BYTES = MAX_BRAND_MEDIA_BYTES - 1;

export const BRAND_MEDIA_ALLOWED_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export type SupportedBrandMediaMimeType = (typeof BRAND_MEDIA_ALLOWED_MIME_TYPES)[number];

const MIME_TO_EXTENSION: Record<SupportedBrandMediaMimeType, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function normalizeDeclaredBrandImageMimeType(rawMime?: string | null): string {
  const lower = (rawMime || "").trim().toLowerCase().split(";")[0]?.trim() || "";
  if (lower === "image/jpg" || lower === "image/pjpeg") return "image/jpeg";
  return lower;
}

/**
 * Inspects leading bytes to verify authentic JPEG, PNG, or WebP magic headers.
 * Fails closed on SVG, HTML, PDF, GIF, scripts, or spoofed extensions.
 */
export function detectBrandImageMagicMimeType(
  bytes: Uint8Array
): SupportedBrandMediaMimeType | null {
  if (!bytes || bytes.length < 12) return null;

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }

  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }

  return null;
}

export function sanitizeBrandingFileName(rawFileName: string, extension: string): string {
  const baseOnly = (rawFileName || "brand-asset").split(/[\\/]/).pop() || "brand-asset";
  const withoutDotSegments = baseOnly.replace(/\.\.+/g, ".");
  const stem = withoutDotSegments.replace(/\.[^.]+$/, "");
  const cleanStem = stem
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);

  return `${cleanStem || "brand-asset"}.${extension}`;
}

export function buildShopBrandingObjectPath(
  shopId: string,
  kind: ShopBrandingMediaKind,
  uniqueToken: string,
  extension: string
): string {
  if (!UUID_REGEX.test(shopId)) {
    throw new Error("Invalid shop identifier for branding storage path.");
  }
  if (kind !== "logo" && kind !== "banner") {
    throw new Error("Invalid branding asset kind.");
  }
  const cleanToken = uniqueToken.trim();
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(cleanToken)) {
    throw new Error("Invalid unique token for branding storage path.");
  }
  const cleanExt = extension.trim().toLowerCase();
  if (cleanExt !== "jpg" && cleanExt !== "png" && cleanExt !== "webp") {
    throw new Error("Invalid file extension for branding storage path.");
  }
  return `shops/${shopId}/branding/${kind}-${cleanToken}.${cleanExt}`;
}

export function isOwnedShopBrandingObjectPath(
  shopId: string,
  objectPath?: string | null
): boolean {
  if (!shopId || !UUID_REGEX.test(shopId) || !objectPath || typeof objectPath !== "string") {
    return false;
  }
  if (objectPath.includes("..") || objectPath.includes("\\")) {
    return false;
  }
  const expectedPrefix = `shops/${shopId}/branding/`;
  if (!objectPath.startsWith(expectedPrefix)) {
    return false;
  }
  const remainder = objectPath.slice(expectedPrefix.length);
  return /^(logo|banner)-[a-zA-Z0-9_-]{8,64}\.(jpg|png|webp)$/i.test(remainder);
}

export interface ValidatedBrandingImage {
  mimeType: SupportedBrandMediaMimeType;
  extension: string;
  sanitizedFileName: string;
  fileSizeBytes: number;
}

export function validateBrandingImageBuffer(params: {
  bytes: Uint8Array;
  declaredMimeType?: string | null;
  originalFileName?: string | null;
}):
  | { ok: true; data: ValidatedBrandingImage }
  | { ok: false; code: string; message: string } {
  const { bytes } = params;

  if (!bytes || bytes.byteLength === 0) {
    return {
      ok: false,
      code: "EMPTY_FILE",
      message: "Uploaded image file cannot be empty.",
    };
  }

  // Strictly below 5 MB (< 5 * 1024 * 1024 bytes)
  if (bytes.byteLength >= MAX_BRAND_MEDIA_BYTES) {
    return {
      ok: false,
      code: "FILE_TOO_LARGE",
      message: "Branding image size must be strictly below 5 MB.",
    };
  }

  const rawName = (params.originalFileName || "").trim();
  if (rawName.includes("..")) {
    return {
      ok: false,
      code: "INVALID_FILENAME",
      message: "Invalid image file name (path traversal segments are blocked).",
    };
  }

  const detectedMime = detectBrandImageMagicMimeType(bytes);
  if (!detectedMime) {
    return {
      ok: false,
      code: "INVALID_FILE_SIGNATURE",
      message:
        "Unsupported or corrupted image format. Only authentic JPEG, PNG, and WebP images are accepted.",
    };
  }

  const declared = normalizeDeclaredBrandImageMimeType(params.declaredMimeType);
  if (declared && declared !== "application/octet-stream" && declared !== detectedMime) {
    return {
      ok: false,
      code: "MIME_MISMATCH",
      message: `Declared image type (${declared}) does not match the actual file signature (${detectedMime}).`,
    };
  }

  const extension = MIME_TO_EXTENSION[detectedMime];
  const sanitizedFileName = sanitizeBrandingFileName(rawName, extension);

  return {
    ok: true,
    data: {
      mimeType: detectedMime,
      extension,
      sanitizedFileName,
      fileSizeBytes: bytes.byteLength,
    },
  };
}

