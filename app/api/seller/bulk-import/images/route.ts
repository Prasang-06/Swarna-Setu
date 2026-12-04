import { NextRequest, NextResponse } from "next/server";
import { assertOperationPermission } from "@/lib/auth/action-auth";
import { assertCanBulkImport } from "@/lib/subscriptions/entitlements";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger";
import { validateIncomingImageSecurity } from "@/lib/catalogue/image-matching";
import {
  extractValidatedImagesFromZip,
  processBulkProductImagesForShop,
  type BulkImageProcessFile,
} from "@/lib/catalogue/bulk-image-upload";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const shopIdRaw = formData.get("shopId");
    const shopId = typeof shopIdRaw === "string" ? shopIdRaw.trim() : "";

    if (!shopId || !UUID_REGEX.test(shopId)) {
      return NextResponse.json(
        { error: "Valid showroom identifier (shopId) is required." },
        { status: 400 }
      );
    }

    const session = await assertOperationPermission(shopId, "catalogue.import");
    await assertCanBulkImport(shopId);

    const membership = session.shopMemberships.find(
      (m) => m.shopId === shopId && m.status === "active"
    );
    const actorRole = membership?.role ?? "shop_member";

    const onlyProductIdsRaw = formData.get("productIds");
    let onlyProductIds: string[] | undefined;
    if (typeof onlyProductIdsRaw === "string" && onlyProductIdsRaw.trim()) {
      onlyProductIds = onlyProductIdsRaw
        .split(",")
        .map((id) => id.trim())
        .filter((id) => UUID_REGEX.test(id));
    }

    const validImages: BulkImageProcessFile[] = [];
    const preRejectedFiles: Array<{ filename: string; reason: string }> = [];

    const zipEntry = formData.get("zipFile");
    if (zipEntry && zipEntry instanceof File && zipEntry.size > 0) {
      const lowerName = zipEntry.name.toLowerCase();
      if (!lowerName.endsWith(".zip")) {
        return NextResponse.json(
          { error: "Archive upload must have a .zip file extension." },
          { status: 400 }
        );
      }
      const zipBuf = new Uint8Array(await zipEntry.arrayBuffer());
      const extracted = extractValidatedImagesFromZip(zipBuf);
      validImages.push(...extracted.validImages);
      preRejectedFiles.push(...extracted.invalidFiles);
    }

    const rawImages = formData.getAll("images");
    for (const item of rawImages) {
      if (!(item instanceof File) || item.size === 0) continue;
      const bytes = new Uint8Array(await item.arrayBuffer());
      const sec = validateIncomingImageSecurity({
        filename: item.name,
        mimeType: item.type,
        sizeBytes: item.size,
        bytes,
      });
      if (!sec.valid || !sec.mimeType || !sec.basename) {
        preRejectedFiles.push({
          filename: item.name,
          reason: sec.reason || "Invalid image upload.",
        });
        continue;
      }
      validImages.push({
        filename: sec.basename,
        bytes,
        mimeType: sec.mimeType,
        sizeBytes: item.size,
      });
    }

    const summary = await processBulkProductImagesForShop({
      shopId,
      actorId: session.user.id,
      actorRole,
      files: validImages,
      preRejectedFiles,
      onlyProductIds,
    });

    return NextResponse.json({ success: true, data: summary }, { status: 200 });
  } catch (error) {
    if (error instanceof AppError) {
      return NextResponse.json(
        { success: false, error: error.message, code: error.code },
        { status: error.statusCode }
      );
    }
    const msg = error instanceof Error ? error.message : "Failed to process bulk image upload.";
    logger.error("Bulk image ZIP upload API error", { error: msg });
    return NextResponse.json(
      { success: false, error: msg, code: "BULK_IMAGE_UPLOAD_FAILED" },
      { status: 400 }
    );
  }
}
