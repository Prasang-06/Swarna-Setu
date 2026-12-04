import "server-only";
import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { createAdminClient } from "@/lib/supabase/admin";
import { AppError, ValidationError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger";
import { validateProductImageAttachment } from "./media-security";
import {
  matchImagesToCatalogueTargets,
  validateIncomingImageSecurity,
  type IncomingUploadImage,
} from "./image-matching";
import { extractZipArchiveEntries } from "./zip-archive";

const PRODUCT_MEDIA_BUCKET = "product-images";
const MAX_MEDIA_BYTES = 5 * 1024 * 1024;
const ALLOWED_IMAGE_MIME = ["image/jpeg", "image/png", "image/webp"];

export interface BulkImageProcessFile extends IncomingUploadImage {
  bytes: Uint8Array;
}

export interface BulkImageUploadSummary {
  totalFilesScanned: number;
  uploadedCount: number;
  linkedProductsCount: number;
  skippedInvalidCount: number;
  unmatchedFilenames: string[];
  ambiguousFilenames: Array<{ filename: string; candidateTargetIds: string[] }>;
  invalidFiles: Array<{ filename: string; reason: string }>;
  matchedDetails: Array<{
    productId: string;
    sku: string | null;
    title: string;
    filenames: string[];
  }>;
}

async function ensurePrivateMediaBucket(): Promise<void> {
  const supabaseAdmin = createAdminClient();
  const { data: existing, error: getErr } = await supabaseAdmin.storage.getBucket(PRODUCT_MEDIA_BUCKET);
  if (!getErr && existing) {
    return;
  }
  const { error: createErr } = await supabaseAdmin.storage.createBucket(PRODUCT_MEDIA_BUCKET, {
    public: false,
    fileSizeLimit: MAX_MEDIA_BYTES,
    allowedMimeTypes: ALLOWED_IMAGE_MIME,
  });
  if (createErr && !/already exists/i.test(createErr.message)) {
    throw new AppError("Could not initialize private media storage bucket.", "STORAGE_ERROR", 500);
  }
}

/**
 * Extracts validated JPEG/PNG/WebP image entries from a ZIP buffer without writing to disk.
 * Reports per-file rejection reasons cleanly while stopping immediately on archive-level zip bombs or traversal.
 */
export function extractValidatedImagesFromZip(zipBytes: Uint8Array): {
  validImages: BulkImageProcessFile[];
  invalidFiles: Array<{ filename: string; reason: string }>;
} {
  const entries = extractZipArchiveEntries(zipBytes, {
    maxArchiveBytes: 60 * 1024 * 1024,
    maxEntries: 1500,
    maxEntryBytes: MAX_MEDIA_BYTES,
    maxTotalUncompressedBytes: 120 * 1024 * 1024,
  });

  const validImages: BulkImageProcessFile[] = [];
  const invalidFiles: Array<{ filename: string; reason: string }> = [];

  for (const entry of entries) {
    const sec = validateIncomingImageSecurity({
      filename: entry.basename,
      bytes: entry.bytes,
      sizeBytes: entry.bytes.byteLength,
    });
    if (!sec.valid || !sec.mimeType || !sec.basename) {
      invalidFiles.push({
        filename: entry.path,
        reason: sec.reason || "Invalid or unsafe image file inside ZIP archive.",
      });
      continue;
    }
    validImages.push({
      filename: sec.basename,
      bytes: entry.bytes,
      mimeType: sec.mimeType,
      sizeBytes: entry.bytes.byteLength,
    });
  }

  return { validImages, invalidFiles };
}

/**
 * Matches uploaded product photos (from a ZIP archive or multi-file form upload) strictly against
 * products owned by `shopId`, uploads bytes to private Supabase Storage, and persists `ProductImage` rows.
 */
export async function processBulkProductImagesForShop(params: {
  shopId: string;
  actorId: string;
  actorRole: string;
  files: BulkImageProcessFile[];
  preRejectedFiles?: Array<{ filename: string; reason: string }>;
  onlyProductIds?: string[];
}): Promise<BulkImageUploadSummary> {
  const { shopId, actorId, actorRole, files, preRejectedFiles = [], onlyProductIds } = params;

  if (files.length === 0 && preRejectedFiles.length === 0) {
    throw new ValidationError("Provide a ZIP archive or one or more JPEG/PNG/WebP image files.");
  }

  const products = await db.product.findMany({
    where: {
      shopId,
      ...(onlyProductIds && onlyProductIds.length > 0 ? { id: { in: onlyProductIds } } : {}),
    },
    select: {
      id: true,
      sku: true,
      title: true,
      metadata: true,
      images: {
        select: { id: true, sortOrder: true, isPrimary: true },
        orderBy: [{ sortOrder: "asc" }],
      },
    },
  });

  const productMap = new Map(products.map((p) => [p.id, p]));

  const targets = products.map((p) => {
    const meta = (p.metadata as Record<string, unknown> | null) ?? {};
    const declared = Array.isArray(meta.declaredImageFilenames)
      ? meta.declaredImageFilenames.filter((f): f is string => typeof f === "string")
      : [];
    return {
      id: p.id,
      sku: p.sku,
      title: p.title,
      declaredFilenames: declared,
    };
  });

  const matchResult = matchImagesToCatalogueTargets(targets, files, { verifyBytes: true });
  const combinedInvalid = [...preRejectedFiles, ...matchResult.invalidFiles];

  const matchedProductIds = Object.keys(matchResult.matchedByTargetId);
  if (matchedProductIds.length === 0) {
    return {
      totalFilesScanned: files.length + preRejectedFiles.length,
      uploadedCount: 0,
      linkedProductsCount: 0,
      skippedInvalidCount: combinedInvalid.length,
      unmatchedFilenames: matchResult.unmatchedFilenames,
      ambiguousFilenames: matchResult.ambiguousFilenames,
      invalidFiles: combinedInvalid,
      matchedDetails: [],
    };
  }

  await ensurePrivateMediaBucket();
  const supabaseAdmin = createAdminClient();

  let uploadedCount = 0;
  const matchedDetails: BulkImageUploadSummary["matchedDetails"] = [];

  for (const productId of matchedProductIds) {
    const product = productMap.get(productId);
    if (!product) continue;

    const assignments = matchResult.matchedByTargetId[productId] ?? [];
    if (assignments.length === 0) continue;

    const hasExistingPrimary = product.images.some((img) => img.isPrimary);
    const maxExistingSort = product.images.reduce(
      (max, img) => Math.max(max, img.sortOrder ?? 0),
      -1
    );

    const linkedFilenames: string[] = [];

    for (let idx = 0; idx < assignments.length; idx++) {
      const assignment = assignments[idx];
      const sec = validateIncomingImageSecurity(assignment.file);
      if (!sec.valid || !sec.mimeType || !sec.ext) {
        combinedInvalid.push({
          filename: assignment.filename,
          reason: sec.reason || "Image failed security verification.",
        });
        continue;
      }

      const objectPath = `shops/${shopId}/products/${productId}/${randomUUID()}.${sec.ext}`;
      const storagePath = `/api/media/${objectPath}`;
      const mediaCheck = validateProductImageAttachment(shopId, productId, storagePath);
      if (!mediaCheck.valid || !mediaCheck.normalizedPath) {
        combinedInvalid.push({
          filename: assignment.filename,
          reason: mediaCheck.message || "Media path violated tenant isolation boundary.",
        });
        continue;
      }

      const { error: uploadErr } = await supabaseAdmin.storage
        .from(PRODUCT_MEDIA_BUCKET)
        .upload(objectPath, assignment.file.bytes, {
          contentType: sec.mimeType,
          upsert: false,
        });

      if (uploadErr) {
        logger.error("Bulk image storage upload failed", uploadErr, {
          shopId,
          productId,
          filename: assignment.filename,
        });
        combinedInvalid.push({
          filename: assignment.filename,
          reason: "Storage upload failed for this image.",
        });
        continue;
      }

      const makePrimary = !hasExistingPrimary && linkedFilenames.length === 0;
      const sortOrder = maxExistingSort + 1 + linkedFilenames.length;

      try {
        await db.$transaction(async (tx) => {
          if (makePrimary) {
            await tx.productImage.updateMany({
              where: { productId, isPrimary: true },
              data: { isPrimary: false },
            });
          }
          await tx.productImage.create({
            data: {
              productId,
              storagePath: mediaCheck.normalizedPath!,
              altText: `${product.title} — ${assignment.filename}`.slice(0, 255),
              sortOrder,
              isPrimary: makePrimary,
            },
          });
        });
        linkedFilenames.push(assignment.filename);
        uploadedCount += 1;
      } catch (dbErr) {
        await supabaseAdmin.storage.from(PRODUCT_MEDIA_BUCKET).remove([objectPath]).catch(() => {});
        combinedInvalid.push({
          filename: assignment.filename,
          reason: dbErr instanceof Error ? dbErr.message : "Database attachment failed.",
        });
      }
    }

    if (linkedFilenames.length > 0) {
      matchedDetails.push({
        productId,
        sku: product.sku,
        title: product.title,
        filenames: linkedFilenames,
      });
    }
  }

  if (uploadedCount > 0) {
    await db.auditLog.create({
      data: {
        actorId,
        actorRole,
        action: "catalogue.bulk_image_upload",
        entityType: "shop",
        entityId: shopId,
        shopId,
        reason: `Bulk photo upload linked ${uploadedCount} image(s) across ${matchedDetails.length} showroom product(s).`,
        afterState: {
          uploadedCount,
          linkedProductsCount: matchedDetails.length,
          unmatchedCount: matchResult.unmatchedFilenames.length,
        },
      },
    });
  }

  return {
    totalFilesScanned: files.length + preRejectedFiles.length,
    uploadedCount,
    linkedProductsCount: matchedDetails.length,
    skippedInvalidCount: combinedInvalid.length,
    unmatchedFilenames: matchResult.unmatchedFilenames,
    ambiguousFilenames: matchResult.ambiguousFilenames,
    invalidFiles: combinedInvalid,
    matchedDetails,
  };
}
