import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentSession, hasActiveAccount, isShopOwner } from "@/lib/auth/session";
import { validateAdminAccess } from "@/lib/auth/guards";
import {
  PRIVATE_CUSTOM_REFERENCES_BUCKET,
  SAFE_CUSTOM_REF_PATH_REGEX,
  safeAttachmentDispositionName,
} from "@/lib/engagement/attachments";

function attachmentError(error: string, status: number): NextResponse {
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
 * Private custom jewellery reference attachment retrieval proxy.
 * Never publicly accessible. Authorized strictly for:
 * - The owning customer (`attachment.customerId === session.user.id`)
 * - Active showroom owners or explicitly permitted staff (`enquiries.read` / `quotations.read`)
 *   of a showroom linked via an active `Enquiry` pointing to `attachment.customRequestId`
 * - Permitted platform administrators (`audit.read`, `shops.manage`, `platform.admin`, etc.)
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
      !SAFE_CUSTOM_REF_PATH_REGEX.test(objectPath)
    ) {
      return attachmentError("Invalid custom attachment path.", 400);
    }

    const session = await getCurrentSession();
    if (!session) {
      return attachmentError("Authentication required.", 401);
    }
    if (!hasActiveAccount(session)) {
      return attachmentError("Account is inactive or suspended.", 403);
    }

    const attachment = await db.customRequestAttachment.findUnique({
      where: { storageObjectPath: objectPath },
    });

    if (!attachment || attachment.status !== "uploaded") {
      return attachmentError("Custom reference image not found.", 404);
    }

    let authorized = attachment.customerId === session.user.id;
    let accessRole = authorized ? "customer_owner" : "unknown";

    if (!authorized && session.shopMemberships.length > 0) {
      const linkedEnquiries = await db.enquiry.findMany({
        where: { customRequestId: attachment.customRequestId },
        select: { shopId: true },
      });
      const linkedShopIds = Array.from(new Set(linkedEnquiries.map((e) => e.shopId)));

      if (linkedShopIds.length > 0) {
        const ownsLinkedShop = linkedShopIds.some((sid) => isShopOwner(session, sid));
        if (ownsLinkedShop) {
          authorized = true;
          accessRole = "shop_owner";
        } else {
          const explicitGrant = await db.shopMembershipPermission.findFirst({
            where: {
              permission: {
                code: {
                  in: [
                    "enquiries.read",
                    "enquiries.manage",
                    "enquiries.assign",
                    "quotations.read",
                    "quotations.manage",
                  ],
                },
              },
              membership: {
                shopId: { in: linkedShopIds },
                userId: session.user.id,
                status: "active",
                revokedAt: null,
              },
            },
            select: { id: true },
          });
          if (explicitGrant) {
            authorized = true;
            accessRole = "shop_permitted_member";
          }
        }
      }
    }

    if (!authorized && session.platformRoles.length > 0) {
      const hasStaticAdmin =
        validateAdminAccess(session, "super_admin").allowed ||
        validateAdminAccess(session, "platform.admin").allowed ||
        validateAdminAccess(session, "ops_admin").allowed ||
        validateAdminAccess(session, "moderation_admin").allowed ||
        validateAdminAccess(session, "support_admin").allowed ||
        validateAdminAccess(session, "verification_admin").allowed;

      if (hasStaticAdmin) {
        authorized = true;
        accessRole = session.platformRoles[0] || "platform_admin";
      } else {
        const dbAdminPerm = await db.platformRolePermission.findFirst({
          where: {
            roleCode: { in: session.platformRoles },
            permission: {
              code: { in: ["audit.read", "shops.manage", "platform.admin"] },
            },
          },
          select: { id: true },
        });
        if (dbAdminPerm) {
          authorized = true;
          accessRole = session.platformRoles[0] || "platform_admin";
        }
      }
    }

    if (!authorized) {
      return attachmentError(
        "Access denied. You do not have permission to view this private custom design reference.",
        403
      );
    }

    const supabaseAdmin = createAdminClient();
    const { data, error } = await supabaseAdmin.storage
      .from(PRIVATE_CUSTOM_REFERENCES_BUCKET)
      .download(objectPath);

    if (error || !data) {
      return attachmentError("Custom reference image bytes could not be retrieved.", 404);
    }

    const arrayBuffer = await data.arrayBuffer();
    const fileName = safeAttachmentDispositionName(attachment.originalFileName);

    // Best-effort audit record for non-customer reads
    if (accessRole !== "customer_owner") {
      try {
        await db.auditLog.create({
          data: {
            actorId: session.user.id,
            actorRole: accessRole,
            action: "engagement.custom_attachment.viewed",
            entityType: "custom_request_attachment",
            entityId: attachment.id,
            reason: "Authorized private design reference viewed",
          },
        });
      } catch {
        // Non-fatal
      }
    }

    return new NextResponse(arrayBuffer, {
      status: 200,
      headers: {
        "Content-Type": attachment.mimeType,
        "Content-Disposition": `inline; filename="${fileName}"`,
        "Cache-Control": "private, no-store, max-age=0",
        "X-Robots-Tag": "noindex, nofollow",
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "SAMEORIGIN",
      },
    });
  } catch (err) {
    console.error("[ENGAGEMENT ATTACHMENT ROUTE ERROR]", err);
    return attachmentError("Failed to retrieve custom reference image.", 500);
  }
}

