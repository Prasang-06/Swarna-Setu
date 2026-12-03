import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentSession, hasActiveAccount, isShopMember } from "@/lib/auth/session";
import { validateAdminAccess } from "@/lib/auth/guards";

const PRODUCT_MEDIA_BUCKET = "product-images";
const PRODUCT_VIDEO_BUCKET = "product-videos";

const SAFE_OBJECT_PATH_REGEX =
  /^shops\/([0-9a-f-]{36})\/products\/([0-9a-f-]{36})\/[a-zA-Z0-9._-]+\.(jpg|jpeg|png|webp|mp4|webm|mov)$/i;

function isVideoExtension(path: string): boolean {
  const lower = path.toLowerCase();
  return lower.endsWith(".mp4") || lower.endsWith(".webm") || lower.endsWith(".mov");
}

function getContentType(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".mp4")) return "video/mp4";
  if (lower.endsWith(".webm")) return "video/webm";
  if (lower.endsWith(".mov")) return "video/quicktime";
  return "image/jpeg";
}

/**
 * Policy-neutral private media gateway (Decision 13 Open).
 * Enforces visibility checks before streaming bytes from private Supabase Storage:
 * - Publicly accessible ONLY if the associated product is 'active' AND its showroom is 'verified' and 'active'.
 * - Non-public product media requires an active user profile with an active shop membership or admin role.
 */
export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  try {
    const resolved = await context.params;
    const segments = resolved.path || [];
    const objectPath = segments.join("/");

    if (
      !objectPath ||
      objectPath.includes("..") ||
      objectPath.includes("\\") ||
      !SAFE_OBJECT_PATH_REGEX.test(objectPath)
    ) {
      return NextResponse.json({ error: "Invalid media path." }, { status: 400 });
    }

    const storagePath = `/api/media/${objectPath}`;
    const match = SAFE_OBJECT_PATH_REGEX.exec(objectPath);
    const isVideo = isVideoExtension(objectPath);

    let targetShopId: string | null = null;
    let isPubliclyVisible = false;

    if (isVideo && match) {
      const [, pathShopId, pathProductId] = match;
      const product = await db.product.findFirst({
        where: { id: pathProductId, shopId: pathShopId },
        select: {
          shopId: true,
          status: true,
          metadata: true,
          shop: {
            select: { sellingStatus: true, verificationStatus: true },
          },
        },
      });
      const videos = Array.isArray((product?.metadata as Record<string, unknown> | null)?.showcaseVideos)
        ? ((product?.metadata as Record<string, unknown>).showcaseVideos as Array<{ storagePath?: string }>)
        : [];
      const linked = videos.some((v) => v?.storagePath === storagePath);
      if (!product || !linked) {
        return NextResponse.json({ error: "Media asset not found." }, { status: 404 });
      }
      targetShopId = product.shopId;
      isPubliclyVisible =
        product.status === "active" &&
        product.shop.sellingStatus === "active" &&
        product.shop.verificationStatus === "verified";
    } else {
      const imageRecord = await db.productImage.findFirst({
        where: { storagePath },
        include: {
          product: {
            select: {
              id: true,
              shopId: true,
              status: true,
              shop: {
                select: {
                  id: true,
                  sellingStatus: true,
                  verificationStatus: true,
                },
              },
            },
          },
        },
      });

      if (!imageRecord) {
        return NextResponse.json({ error: "Media asset not found." }, { status: 404 });
      }
      targetShopId = imageRecord.product.shopId;
      isPubliclyVisible =
        imageRecord.product.status === "active" &&
        imageRecord.product.shop.sellingStatus === "active" &&
        imageRecord.product.shop.verificationStatus === "verified";
    }

    if (!isPubliclyVisible) {
      const session = await getCurrentSession();
      if (!session) {
        return NextResponse.json({ error: "Authentication required." }, { status: 401 });
      }
      if (!hasActiveAccount(session)) {
        return NextResponse.json(
          { error: "Account is suspended or inactive." },
          { status: 403 }
        );
      }
      const authorized =
        (targetShopId ? isShopMember(session, targetShopId) : false) ||
        validateAdminAccess(session).allowed;
      if (!authorized) {
        return NextResponse.json({ error: "Access denied for non-public media." }, { status: 403 });
      }
    }

    const supabaseAdmin = createAdminClient();
    const { data, error } = await supabaseAdmin.storage
      .from(isVideo ? PRODUCT_VIDEO_BUCKET : PRODUCT_MEDIA_BUCKET)
      .download(objectPath);

    if (error || !data) {
      return NextResponse.json({ error: "Media file could not be retrieved." }, { status: 404 });
    }

    const arrayBuffer = await data.arrayBuffer();

    return new NextResponse(arrayBuffer, {
      status: 200,
      headers: {
        "Content-Type": getContentType(objectPath),
        "Cache-Control": isPubliclyVisible ? "public, max-age=300" : "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    console.error("[MEDIA ROUTE ERROR]", err);
    return NextResponse.json({ error: "Failed to load media resource." }, { status: 500 });
  }
}

