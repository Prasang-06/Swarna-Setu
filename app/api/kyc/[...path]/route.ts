import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentSession, hasActiveAccount, isShopOwner } from "@/lib/auth/session";
import { validateAdminAccess } from "@/lib/auth/guards";
import { PRIVATE_KYC_BUCKET } from "@/lib/onboarding/kyc-policy";

const SAFE_KYC_OBJECT_PATH_REGEX =
  /^shops\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/kyc\/[a-zA-Z0-9._-]+\.(pdf|jpg|jpeg|png|webp)$/i;

function safeContentDispositionFileName(rawName: string): string {
  const cleaned = rawName.replace(/[^a-zA-Z0-9._-]/g, "-").slice(0, 100);
  return cleaned || "kyc-document";
}

function kycJsonError(error: string, status: number): NextResponse {
  return NextResponse.json(
    { error },
    {
      status,
      headers: {
        "Cache-Control": "private, no-store, max-age=0",
        "X-Robots-Tag": "noindex, nofollow",
      },
    }
  );
}

/**
 * Private KYC document retrieval endpoint.
 * Strictly isolated from public `/api/media/[...path]` and never exposes public access.
 * Authorized ONLY for:
 * - Active showroom owner for `doc.shopId`
 * - Active showroom member holding explicit `shop.kyc.read` permission (ordinary staff are denied)
 * - Active Platform Administrator holding `shops.verify`, `shops.manage`, or `platform.admin`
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
      !SAFE_KYC_OBJECT_PATH_REGEX.test(objectPath)
    ) {
      return kycJsonError("Invalid KYC document path.", 400);
    }

    const session = await getCurrentSession();
    if (!session) {
      return kycJsonError("Authentication required.", 401);
    }
    if (!hasActiveAccount(session)) {
      return kycJsonError("Account is inactive or suspended.", 403);
    }

    const doc = await db.shopKycDocument.findUnique({
      where: { storageObjectPath: objectPath },
    });

    if (!doc || doc.status !== "uploaded") {
      return kycJsonError("KYC document not found.", 404);
    }

    let authorized = isShopOwner(session, doc.shopId);

    if (!authorized) {
      const explicitShopGrant = await db.shopMembershipPermission.findFirst({
        where: {
          permission: { code: "shop.kyc.read" },
          membership: {
            shopId: doc.shopId,
            userId: session.user.id,
            status: "active",
            revokedAt: null,
          },
        },
        select: { id: true },
      });
      authorized = Boolean(explicitShopGrant);
    }

    if (!authorized && session.platformRoles.length > 0) {
      const hasStaticAdminRole =
        validateAdminAccess(session, "super_admin").allowed ||
        validateAdminAccess(session, "platform.admin").allowed ||
        validateAdminAccess(session, "verification_admin").allowed ||
        validateAdminAccess(session, "ops_admin").allowed;

      if (hasStaticAdminRole) {
        authorized = true;
      } else {
        const dbAdminPerm = await db.platformRolePermission.findFirst({
          where: {
            roleCode: { in: session.platformRoles },
            permission: {
              code: { in: ["platform.admin", "shops.verify", "shops.manage"] },
            },
          },
          select: { id: true },
        });
        authorized = Boolean(dbAdminPerm);
      }
    }

    if (!authorized) {
      return kycJsonError(
        "Access denied. Private KYC document access is restricted.",
        403
      );
    }

    const supabaseAdmin = createAdminClient();
    const { data, error } = await supabaseAdmin.storage
      .from(PRIVATE_KYC_BUCKET)
      .download(objectPath);

    if (error || !data) {
      return kycJsonError("KYC file bytes could not be retrieved.", 404);
    }

    const arrayBuffer = await data.arrayBuffer();
    const dispositionFileName = safeContentDispositionFileName(doc.originalFileName);

    // Best-effort read audit log without exposing sensitive compliance strings
    try {
      await db.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: isShopOwner(session, doc.shopId) ? "owner" : session.platformRoles[0] || "authorized_reader",
          action: "shop.kyc.document_viewed",
          entityType: "shop_kyc_document",
          entityId: doc.id,
          shopId: doc.shopId,
          reason: `Private KYC document accessed (${doc.documentType})`,
        },
      });
    } catch {
      // Non-fatal audit logging failure
    }

    return new NextResponse(arrayBuffer, {
      status: 200,
      headers: {
        "Content-Type": doc.mimeType,
        "Content-Disposition": `inline; filename="${dispositionFileName}"`,
        "Cache-Control": "private, no-store, max-age=0",
        "X-Robots-Tag": "noindex, nofollow",
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "SAMEORIGIN",
      },
    });
  } catch (err) {
    console.error("[KYC ROUTE ERROR]", err);
    return kycJsonError("Failed to retrieve private KYC document.", 500);
  }
}

