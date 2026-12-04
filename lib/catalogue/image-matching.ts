import { normalizeSku } from "./schemas";
import { hasValidImageMagicBytes } from "./media-security";

export interface ImageMatchCandidate {
  id: string; // previewId or productId
  sku: string | null | undefined;
  title?: string;
  declaredFilenames?: string[];
}

export interface IncomingUploadImage {
  filename: string;
  bytes?: Uint8Array;
  mimeType?: string;
  sizeBytes?: number;
}

export interface MatchedImageAssignment<T extends IncomingUploadImage = IncomingUploadImage> {
  targetId: string;
  sku: string | null;
  filename: string;
  sortOrder: number;
  isPrimary: boolean;
  matchSource: "explicit_filename" | "sku_convention";
  file: T;
}

export interface ImageMatchSummary<T extends IncomingUploadImage = IncomingUploadImage> {
  matchedByTargetId: Record<string, Array<MatchedImageAssignment<T>>>;
  missingExpectedByTargetId: Record<string, string[]>;
  targetsWithoutImages: string[];
  unmatchedFilenames: string[];
  ambiguousFilenames: Array<{ filename: string; candidateTargetIds: string[] }>;
  invalidFiles: Array<{ filename: string; reason: string }>;
  matchedCount: number;
}

const IMAGE_EXT_TO_MIME: Record<string, "image/jpeg" | "image/png" | "image/webp"> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

export function inferImageMimeFromFilename(
  filename: string
): "image/jpeg" | "image/png" | "image/webp" | null {
  const clean = filename.trim().toLowerCase();
  const extMatch = clean.match(/\.([a-z0-9]+)$/);
  if (!extMatch) return null;
  return IMAGE_EXT_TO_MIME[extMatch[1]] ?? null;
}

export function validateIncomingImageSecurity(file: IncomingUploadImage): {
  valid: boolean;
  mimeType?: "image/jpeg" | "image/png" | "image/webp";
  ext?: string;
  basename?: string;
  reason?: string;
} {
  const rawName = file.filename?.trim() || "";
  if (!rawName || rawName.includes("..") || rawName.includes("\\") || /[\u0000-\u001F\u007F]/.test(rawName)) {
    return { valid: false, reason: "Unsafe or malformed image filename." };
  }

  const parts = rawName.split("/").filter(Boolean);
  const basename = parts[parts.length - 1] ?? "";
  if (!basename) {
    return { valid: false, reason: "Missing image basename." };
  }

  const extMatch = basename.toLowerCase().match(/\.([a-z0-9]+)$/);
  const ext = extMatch?.[1] ?? "";
  const inferredMime = IMAGE_EXT_TO_MIME[ext] ?? null;

  if (!inferredMime) {
    return {
      valid: false,
      reason: `Unsupported file type '${basename}'. Only JPEG, PNG, and WebP images are permitted.`,
    };
  }

  if (file.mimeType && file.mimeType !== inferredMime) {
    // Allow image/jpg alias sometimes sent by browsers
    const normalizedMime = file.mimeType === "image/jpg" ? "image/jpeg" : file.mimeType;
    if (normalizedMime !== inferredMime) {
      return {
        valid: false,
        reason: `MIME type mismatch for '${basename}' (${file.mimeType}).`,
      };
    }
  }

  const size = file.sizeBytes ?? file.bytes?.byteLength ?? 0;
  if (size <= 0 || size > 5 * 1024 * 1024) {
    return {
      valid: false,
      reason: `File '${basename}' size must be between 1 byte and 5 MB.`,
    };
  }

  if (file.bytes && !hasValidImageMagicBytes(file.bytes, inferredMime)) {
    return {
      valid: false,
      reason: `File '${basename}' failed binary image signature validation.`,
    };
  }

  return { valid: true, mimeType: inferredMime, ext: ext === "jpeg" ? "jpg" : ext, basename };
}

/**
 * Extracts normalized filename basename lowercased for deterministic comparison.
 */
export function normalizeImageFilenameKey(raw: string): string {
  const clean = raw.replace(/\\/g, "/").trim();
  const segments = clean.split("/").filter(Boolean);
  return (segments[segments.length - 1] ?? "").toLowerCase();
}

/**
 * Parses `DJ001_1.jpg`, `DJ001-2.png`, `DJ001.webp` into `{ stemUpper, prefixCandidates }`.
 */
export function parseImageSkuCandidates(filename: string): {
  stemUpper: string;
  baseBeforeSuffix: string | null;
  sortHint: number;
} {
  const baseName = normalizeImageFilenameKey(filename);
  const withoutExt = baseName.replace(/\.[a-z0-9]+$/i, "");
  const stemUpper = normalizeSku(withoutExt) ?? withoutExt.toUpperCase();

  // Support `DJ001_1`, `DJ001_02`, `DJ001-1`, or `DJ001 (1)`
  const trailingMatch = withoutExt.match(/^(.+?)[_-](\d{1,3})$/);
  if (trailingMatch) {
    const candidate = normalizeSku(trailingMatch[1]);
    const sortNum = parseInt(trailingMatch[2], 10);
    return {
      stemUpper,
      baseBeforeSuffix: candidate,
      sortHint: Number.isFinite(sortNum) ? sortNum : 0,
    };
  }

  return {
    stemUpper,
    baseBeforeSuffix: null,
    sortHint: 0,
  };
}

/**
 * Deterministically matches uploaded image files to catalogue products or staged preview rows
 * without ever silently linking ambiguous or unrelated images to the wrong SKU.
 */
export function matchImagesToCatalogueTargets<T extends IncomingUploadImage>(
  targets: ImageMatchCandidate[],
  incomingFiles: T[],
  options: { verifyBytes?: boolean } = {}
): ImageMatchSummary<T> {
  const skuToTargetIds = new Map<string, string[]>();
  const explicitFileToTargets = new Map<string, Array<{ targetId: string; order: number }>>();
  const targetExpectedFiles = new Map<string, string[]>();
  const targetSkuMap = new Map<string, string | null>();

  for (const target of targets) {
    const normSku = normalizeSku(target.sku);
    targetSkuMap.set(target.id, normSku);
    if (normSku) {
      const list = skuToTargetIds.get(normSku) ?? [];
      list.push(target.id);
      skuToTargetIds.set(normSku, list);
    }

    const declared = (target.declaredFilenames ?? [])
      .map((f) => f.trim())
      .filter(Boolean);
    targetExpectedFiles.set(target.id, declared);

    declared.forEach((rawFile, idx) => {
      const key = normalizeImageFilenameKey(rawFile);
      if (!key) return;
      const list = explicitFileToTargets.get(key) ?? [];
      list.push({ targetId: target.id, order: idx });
      explicitFileToTargets.set(key, list);
    });
  }

  const matchedByTargetId: Record<string, Array<MatchedImageAssignment<T>>> = {};
  const unmatchedFilenames: string[] = [];
  const ambiguousFilenames: Array<{ filename: string; candidateTargetIds: string[] }> = [];
  const invalidFiles: Array<{ filename: string; reason: string }> = [];
  const seenFileKeys = new Set<string>();
  let matchedCount = 0;

  for (const file of incomingFiles) {
    const basename = normalizeImageFilenameKey(file.filename);
    if (!basename) continue;

    if (options.verifyBytes) {
      const sec = validateIncomingImageSecurity(file);
      if (!sec.valid) {
        invalidFiles.push({ filename: file.filename, reason: sec.reason || "Invalid image file." });
        continue;
      }
    }

    if (seenFileKeys.has(basename)) {
      invalidFiles.push({
        filename: file.filename,
        reason: `Duplicate image filename '${basename}' in upload batch.`,
      });
      continue;
    }
    seenFileKeys.add(basename);

    // 1. Check explicit filename declaration on product rows first
    const explicitMatches = explicitFileToTargets.get(basename);
    if (explicitMatches && explicitMatches.length > 0) {
      const uniqueTargetIds = Array.from(new Set(explicitMatches.map((m) => m.targetId)));
      if (uniqueTargetIds.length > 1) {
        ambiguousFilenames.push({
          filename: file.filename,
          candidateTargetIds: uniqueTargetIds,
        });
        continue;
      }
      const winner = explicitMatches[0];
      const bucket = matchedByTargetId[winner.targetId] ?? [];
      bucket.push({
        targetId: winner.targetId,
        sku: targetSkuMap.get(winner.targetId) ?? null,
        filename: file.filename,
        sortOrder: winner.order,
        isPrimary: false,
        matchSource: "explicit_filename",
        file,
      });
      matchedByTargetId[winner.targetId] = bucket;
      matchedCount += 1;
      continue;
    }

    // 2. Fall back to deterministic SKU naming convention (`DJ001.jpg`, `DJ001_1.jpg`, `DJ001-2.png`)
    const { stemUpper, baseBeforeSuffix, sortHint } = parseImageSkuCandidates(file.filename);
    const exactSkuTargets = skuToTargetIds.get(stemUpper);
    const prefixedSkuTargets =
      !exactSkuTargets?.length && baseBeforeSuffix ? skuToTargetIds.get(baseBeforeSuffix) : undefined;

    const candidateTargetIds = exactSkuTargets?.length
      ? exactSkuTargets
      : prefixedSkuTargets?.length
        ? prefixedSkuTargets
        : [];

    if (candidateTargetIds.length === 0) {
      unmatchedFilenames.push(file.filename);
      continue;
    }

    if (candidateTargetIds.length > 1) {
      ambiguousFilenames.push({
        filename: file.filename,
        candidateTargetIds,
      });
      continue;
    }

    const targetId = candidateTargetIds[0];
    const bucket = matchedByTargetId[targetId] ?? [];
    bucket.push({
      targetId,
      sku: targetSkuMap.get(targetId) ?? null,
      filename: file.filename,
      sortOrder: exactSkuTargets?.length ? 0 : sortHint,
      isPrimary: false,
      matchSource: "sku_convention",
      file,
    });
    matchedByTargetId[targetId] = bucket;
    matchedCount += 1;
  }

  // Sort each product's matched images deterministically and flag primary image
  for (const targetId of Object.keys(matchedByTargetId)) {
    matchedByTargetId[targetId].sort((a, b) => {
      if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
      return a.filename.localeCompare(b.filename);
    });
    matchedByTargetId[targetId].forEach((entry, idx) => {
      entry.sortOrder = idx;
      entry.isPrimary = idx === 0;
    });
  }

  // Detect missing expected filenames & targets without any matched images
  const missingExpectedByTargetId: Record<string, string[]> = {};
  const targetsWithoutImages: string[] = [];

  for (const target of targets) {
    const matched = matchedByTargetId[target.id] ?? [];
    const matchedKeys = new Set(matched.map((m) => normalizeImageFilenameKey(m.filename)));
    const expected = targetExpectedFiles.get(target.id) ?? [];

    const missing = expected.filter((exp) => !matchedKeys.has(normalizeImageFilenameKey(exp)));
    if (missing.length > 0) {
      missingExpectedByTargetId[target.id] = missing;
    }
    if (matched.length === 0) {
      targetsWithoutImages.push(target.id);
    }
  }

  return {
    matchedByTargetId,
    missingExpectedByTargetId,
    targetsWithoutImages,
    unmatchedFilenames,
    ambiguousFilenames,
    invalidFiles,
    matchedCount,
  };
}
