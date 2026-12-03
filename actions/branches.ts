"use server";

import "server-only";
import { randomUUID } from "node:crypto";
import { Prisma, type ShopBranch } from "@prisma/client";
import { db } from "@/lib/db";
import { assertOperationPermission, assertShopMember } from "@/lib/auth/action-auth";
import { isShopOwner, type AppSession } from "@/lib/auth/session";
import { ActionResponse, errorResponse, successResponse } from "@/lib/types/action-response";
import {
  AppError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors/app-error";
import { mapDatabaseError } from "@/lib/errors/db-error-mapper";
import { assertCanCreateBranch } from "@/lib/subscriptions/entitlements";
import { logger } from "@/lib/logger";

import { checkShopActivationEligibility, evaluateBranchActivationEligibility } from "@/lib/branches/eligibility";
import {
  branchCreateSchema,
  branchStatusChangeSchema,
  branchUpdateSchema,
  mapZodBranchIssues,
} from "@/lib/branches/schemas";
import type {
  ShopBranchDTO,
  ShopBranchEligibilitySummary,
  ShopBranchWorkspaceDTO,
} from "@/lib/branches/types";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function serializeBranch(row: ShopBranch): ShopBranchDTO {
  return {
    id: row.id,
    shopId: row.shopId,
    name: row.name,
    slug: row.slug,
    address: row.address,
    locality: row.locality,
    city: row.city,
    state: row.state,
    pincode: row.pincode,
    latitude: row.latitude !== null ? Number(row.latitude) : null,
    longitude: row.longitude !== null ? Number(row.longitude) : null,
    contactPhone: row.contactPhone,
    collectionInstructions: row.collectionInstructions,
    isPrimary: row.isPrimary,
    status: row.status === "inactive" ? "inactive" : "active",
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function generateBranchSlug(name: string): string {
  const base = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  const suffix = randomUUID().replace(/-/g, "").slice(0, 6);
  return `${base || "branch"}-${suffix}`;
}

function resolveMembershipRole(session: AppSession, shopId: string): string {
  const membership = session.shopMemberships.find(
    (m) => m.shopId === shopId && m.status === "active"
  );
  return membership?.role || "shop_member";
}

async function canManageBranchesForSession(
  session: AppSession,
  shopId: string
): Promise<boolean> {
  if (isShopOwner(session, shopId)) {
    return true;
  }
  try {
    await assertOperationPermission(shopId, "branch.manage");
    return true;
  } catch {
    return false;
  }
}

function assertValidBranchIdFormat(branchId: string): void {
  if (!branchId || !UUID_REGEX.test(branchId)) {
    throw new NotFoundError("Showroom branch");
  }
}

function buildBranchAuditSnapshot(row: ShopBranch) {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    address: row.address,
    locality: row.locality,
    city: row.city,
    state: row.state,
    pincode: row.pincode,
    latitude: row.latitude !== null ? Number(row.latitude) : null,
    longitude: row.longitude !== null ? Number(row.longitude) : null,
    contactPhone: row.contactPhone,
    collectionInstructions: row.collectionInstructions,
    isPrimary: row.isPrimary,
    status: row.status,
  };
}

async function hasForeignKeyReferencesToBranch(
  tx: Prisma.TransactionClient,
  branchId: string
): Promise<{ referenced: boolean; referencingTable?: string }> {
  const fkRefs = await tx.$queryRawUnsafe<
    Array<{ schema_name: string; table_name: string; column_name: string }>
  >(`
    SELECT
      ns.nspname AS schema_name,
      cls.relname AS table_name,
      att.attname AS column_name
    FROM pg_constraint con
    JOIN pg_class cls ON cls.oid = con.conrelid
    JOIN pg_namespace ns ON ns.oid = cls.relnamespace
    JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = con.conkey[1]
    WHERE con.contype = 'f'
      AND con.confrelid = 'public.shop_branches'::regclass
      AND array_length(con.conkey, 1) = 1
  `);

  for (const ref of fkRefs) {
    const safeSchema = ref.schema_name.replace(/"/g, '""');
    const safeTable = ref.table_name.replace(/"/g, '""');
    const safeCol = ref.column_name.replace(/"/g, '""');
    const rows = await tx.$queryRawUnsafe<Array<{ has_ref: boolean }>>(
      `SELECT EXISTS (SELECT 1 FROM "${safeSchema}"."${safeTable}" WHERE "${safeCol}" = $1::uuid) AS has_ref`,
      branchId
    );
    if (rows[0]?.has_ref) {
      return { referenced: true, referencingTable: `${ref.schema_name}.${ref.table_name}` };
    }
  }

  return { referenced: false };
}

/**
 * Jeweller Portal: Loads the branch management workspace for an authenticated member
 * of the target showroom, including `branch.manage` capability flag and activation eligibility.
 */
export async function getShopBranchesWorkspaceAction(
  shopId: string
): Promise<ActionResponse<ShopBranchWorkspaceDTO>> {
  try {
    const session = await assertShopMember(shopId);
    const canManageBranches = await canManageBranchesForSession(session, shopId);

    const shop = await db.shop.findUnique({
      where: { id: shopId },
      select: {
        id: true,
        slug: true,
        displayName: true,
        verificationStatus: true,
        sellingStatus: true,
        branches: {
          orderBy: [{ isPrimary: "desc" }, { status: "asc" }, { createdAt: "asc" }],
        },
      },
    });

    if (!shop) {
      throw new NotFoundError("Showroom");
    }

    const eligibility = evaluateBranchActivationEligibility(shop.branches);

    return successResponse({
      shop: {
        id: shop.id,
        slug: shop.slug,
        displayName: shop.displayName,
        verificationStatus: shop.verificationStatus,
        sellingStatus: shop.sellingStatus,
      },
      canManageBranches,
      branches: shop.branches.map(serializeBranch),
      eligibility,
    });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Jeweller Portal: Creates a physical showroom branch & informational collection desk entry.
 * Guarded strictly by `branch.manage`. Never alters shop verification or selling status.
 */
export async function createShopBranchAction(
  shopId: string,
  input: unknown
): Promise<ActionResponse<{ branch: ShopBranchDTO; eligibility: ShopBranchEligibilitySummary }>> {
  try {
    const session = await assertOperationPermission(shopId, "branch.manage");
    await assertCanCreateBranch(shopId);

    const parsed = branchCreateSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError(
        "Branch validation failed. Please review the highlighted fields.",
        mapZodBranchIssues(parsed.error.issues)
      );
    }

    const data = parsed.data;
    const actorRole = resolveMembershipRole(session, shopId);

    const result = await db.$transaction(async (tx) => {
      const shop = await tx.shop.findUnique({
        where: { id: shopId },
        select: { id: true },
      });
      if (!shop) {
        throw new NotFoundError("Showroom");
      }

      const existing = await tx.shopBranch.findMany({
        where: { shopId },
        select: { id: true, status: true, isPrimary: true },
      });

      const hasActivePrimary = existing.some((b) => b.status === "active" && b.isPrimary);
      const shouldBePrimary = Boolean(data.isPrimary) || !hasActivePrimary;

      if (shouldBePrimary) {
        await tx.shopBranch.updateMany({
          where: { shopId, isPrimary: true },
          data: { isPrimary: false },
        });
      }

      const created = await tx.shopBranch.create({
        data: {
          shopId,
          name: data.name,
          slug: generateBranchSlug(data.name),
          address: data.address,
          locality: data.locality,
          city: data.city,
          state: data.state,
          pincode: data.pincode,
          latitude:
            data.latitude !== undefined && data.latitude !== null
              ? new Prisma.Decimal(data.latitude.toFixed(6))
              : null,
          longitude:
            data.longitude !== undefined && data.longitude !== null
              ? new Prisma.Decimal(data.longitude.toFixed(6))
              : null,
          contactPhone: data.contactPhone,
          collectionInstructions: data.collectionInstructions ?? null,
          isPrimary: shouldBePrimary,
          status: "active",
        },
      });

      const eligibility = await checkShopActivationEligibility(tx, shopId);

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole,
          action: "branch.create",
          entityType: "shop_branch",
          entityId: created.id,
          shopId,
          reason: `Created showroom branch "${created.name}" (${created.city ?? ""}, ${created.pincode ?? ""})`,
          afterState: buildBranchAuditSnapshot(created),
        },
      });

      return { branch: serializeBranch(created), eligibility };
    });

    logger.info("Created showroom branch", {
      shopId,
      branchId: result.branch.id,
      userId: session.user.id,
    });

    return successResponse(result);
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Jeweller Portal: Updates a physical branch's address, coordinates, phone, informational
 * collection instructions, or primary designation. Guarded strictly by `branch.manage`.
 */
export async function updateShopBranchAction(
  shopId: string,
  branchId: string,
  input: unknown
): Promise<ActionResponse<{ branch: ShopBranchDTO; eligibility: ShopBranchEligibilitySummary }>> {
  try {
    const session = await assertOperationPermission(shopId, "branch.manage");
    assertValidBranchIdFormat(branchId);

    const parsed = branchUpdateSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError(
        "Branch update validation failed. Please review the highlighted fields.",
        mapZodBranchIssues(parsed.error.issues)
      );
    }

    const data = parsed.data;
    if (Object.keys(data).length === 0) {
      throw new ValidationError("Provide at least one branch field to update.");
    }

    const actorRole = resolveMembershipRole(session, shopId);

    const result = await db.$transaction(async (tx) => {
      const existing = await tx.shopBranch.findFirst({
        where: { id: branchId, shopId },
      });

      if (!existing) {
        throw new NotFoundError("Showroom branch");
      }

      const nextLat =
        data.latitude !== undefined
          ? data.latitude
          : existing.latitude !== null
            ? Number(existing.latitude)
            : null;
      const nextLon =
        data.longitude !== undefined
          ? data.longitude
          : existing.longitude !== null
            ? Number(existing.longitude)
            : null;

      if ((nextLat === null) !== (nextLon === null)) {
        throw new ValidationError(
          "Provide both GPS latitude and longitude together, or clear both.",
          [
            {
              field: nextLat === null ? "latitude" : "longitude",
              code: "INVALID_FIELD",
              message: "GPS latitude and longitude must be provided as a pair.",
            },
          ]
        );
      }

      let nextIsPrimary = existing.isPrimary;
      let promotedAlternativeId: string | null = null;

      if (data.isPrimary === true) {
        if (existing.status !== "active") {
          throw new ValidationError(
            "Only an active branch can be designated as the primary showroom branch.",
            [
              {
                field: "isPrimary",
                code: "INACTIVE_PRIMARY_FORBIDDEN",
                message: "Activate this branch before setting it as primary.",
              },
            ]
          );
        }
        await tx.shopBranch.updateMany({
          where: { shopId, isPrimary: true, id: { not: branchId } },
          data: { isPrimary: false },
        });
        nextIsPrimary = true;
      } else if (data.isPrimary === false && existing.isPrimary) {
        const otherActive = await tx.shopBranch.findFirst({
          where: { shopId, id: { not: branchId }, status: "active" },
          orderBy: { createdAt: "asc" },
          select: { id: true },
        });
        if (!otherActive) {
          throw new ValidationError(
            "An active showroom must keep its sole active branch as primary. Add another active branch before switching primary status.",
            [
              {
                field: "isPrimary",
                code: "PRIMARY_BRANCH_REQUIRED",
                message: "At least one active branch must remain primary.",
              },
            ]
          );
        }
        nextIsPrimary = false;
        promotedAlternativeId = otherActive.id;
      }

      const updateData: Prisma.ShopBranchUpdateInput = {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.address !== undefined ? { address: data.address } : {}),
        ...(data.locality !== undefined ? { locality: data.locality } : {}),
        ...(data.city !== undefined ? { city: data.city } : {}),
        ...(data.state !== undefined ? { state: data.state } : {}),
        ...(data.pincode !== undefined ? { pincode: data.pincode } : {}),
        ...(data.latitude !== undefined
          ? {
            latitude:
              data.latitude !== null ? new Prisma.Decimal(data.latitude.toFixed(6)) : null,
          }
          : {}),
        ...(data.longitude !== undefined
          ? {
            longitude:
              data.longitude !== null ? new Prisma.Decimal(data.longitude.toFixed(6)) : null,
          }
          : {}),
        ...(data.contactPhone !== undefined ? { contactPhone: data.contactPhone } : {}),
        ...(data.collectionInstructions !== undefined
          ? { collectionInstructions: data.collectionInstructions }
          : {}),
        isPrimary: nextIsPrimary,
      };

      const updated = await tx.shopBranch.update({
        where: { id: branchId },
        data: updateData,
      });

      if (promotedAlternativeId) {
        await tx.shopBranch.update({
          where: { id: promotedAlternativeId },
          data: { isPrimary: true },
        });
      }

      const eligibility = await checkShopActivationEligibility(tx, shopId);

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole,
          action: "branch.update",
          entityType: "shop_branch",
          entityId: branchId,
          shopId,
          reason: `Updated showroom branch "${updated.name}"`,
          beforeState: buildBranchAuditSnapshot(existing),
          afterState: buildBranchAuditSnapshot(updated),
        },
      });

      return { branch: serializeBranch(updated), eligibility };
    });

    logger.info("Updated showroom branch", {
      shopId,
      branchId,
      userId: session.user.id,
    });

    return successResponse(result);
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Jeweller Portal: Activates or deactivates a branch non-destructively.
 * Enforces the last-active-branch invariant for active/verified showrooms and preserves
 * all historical branch metadata intact. Never modifies `shop.verificationStatus` or `sellingStatus`.
 */
export async function setShopBranchStatusAction(
  shopId: string,
  branchId: string,
  input: unknown
): Promise<ActionResponse<{ branch: ShopBranchDTO; eligibility: ShopBranchEligibilitySummary }>> {
  try {
    const session = await assertOperationPermission(shopId, "branch.manage");
    assertValidBranchIdFormat(branchId);

    const normalizedInput = typeof input === "boolean" ? { isActive: input } : input;
    const parsed = branchStatusChangeSchema.safeParse(normalizedInput);
    if (!parsed.success) {
      throw new ValidationError(
        "Branch status validation failed.",
        mapZodBranchIssues(parsed.error.issues)
      );
    }

    const { isActive, reason } = parsed.data;
    const nextStatus = isActive ? "active" : "inactive";
    const actorRole = resolveMembershipRole(session, shopId);

    const result = await db.$transaction(async (tx) => {
      const shop = await tx.shop.findUnique({
        where: { id: shopId },
        select: { id: true, verificationStatus: true, sellingStatus: true },
      });
      if (!shop) {
        throw new NotFoundError("Showroom");
      }

      const existing = await tx.shopBranch.findFirst({
        where: { id: branchId, shopId },
      });
      if (!existing) {
        throw new NotFoundError("Showroom branch");
      }

      if (existing.status === nextStatus) {
        const eligibility = await checkShopActivationEligibility(tx, shopId);
        return { branch: serializeBranch(existing), eligibility };
      }

      const otherActiveBranches = await tx.shopBranch.findMany({
        where: {
          shopId,
          id: { not: branchId },
          status: "active",
        },
        orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
      });

      const shopIsLive =
        shop.sellingStatus === "active" || shop.verificationStatus === "verified";

      if (nextStatus === "inactive" && shopIsLive && otherActiveBranches.length === 0) {
        throw new ConflictError(
          "An active or verified showroom must maintain at least one active physical branch. Add or activate another branch before deactivating this one.",
          [
            {
              field: "status",
              code: "LAST_ACTIVE_BRANCH_REQUIRED",
              message:
                "Cannot deactivate the last active branch while this showroom is active or verified.",
            },
          ]
        );
      }

      let nextIsPrimary = existing.isPrimary;
      let promotedAlternativeId: string | null = null;

      if (nextStatus === "inactive") {
        if (existing.isPrimary) {
          nextIsPrimary = false;
          if (otherActiveBranches.length > 0 && !otherActiveBranches.some((b) => b.isPrimary)) {
            promotedAlternativeId = otherActiveBranches[0].id;
          }
        }
      } else {
        // Reactivating an inactive branch: auto-designate primary if no active primary exists
        const hasActivePrimary = otherActiveBranches.some((b) => b.isPrimary);
        if (!hasActivePrimary) {
          nextIsPrimary = true;
        }
      }

      const updated = await tx.shopBranch.update({
        where: { id: branchId },
        data: {
          status: nextStatus,
          isPrimary: nextIsPrimary,
        },
      });

      if (promotedAlternativeId) {
        await tx.shopBranch.update({
          where: { id: promotedAlternativeId },
          data: { isPrimary: true },
        });
      }

      const eligibility = await checkShopActivationEligibility(tx, shopId);

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole,
          action: nextStatus === "active" ? "branch.activate" : "branch.deactivate",
          entityType: "shop_branch",
          entityId: branchId,
          shopId,
          reason:
            reason ??
            (nextStatus === "active"
              ? `Activated showroom branch "${updated.name}"`
              : `Deactivated showroom branch "${updated.name}"`),
          beforeState: buildBranchAuditSnapshot(existing),
          afterState: buildBranchAuditSnapshot(updated),
        },
      });

      return { branch: serializeBranch(updated), eligibility };
    });

    logger.info("Changed showroom branch lifecycle status", {
      shopId,
      branchId,
      status: result.branch.status,
      userId: session.user.id,
    });

    return successResponse(result);
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Jeweller Portal: Designates an active showroom branch as the primary branch.
 */
export async function setPrimaryShopBranchAction(
  shopId: string,
  branchId: string
): Promise<ActionResponse<{ branch: ShopBranchDTO; eligibility: ShopBranchEligibilitySummary }>> {
  return updateShopBranchAction(shopId, branchId, { isPrimary: true });
}

/**
 * Jeweller Portal: Safely deletes a branch ONLY when it has zero historical foreign-key
 * references AND does not violate the last-active-branch invariant. Otherwise rejects
 * cleanly in favor of non-destructive deactivation (`setShopBranchStatusAction`).
 */
export async function deleteShopBranchAction(
  shopId: string,
  branchId: string
): Promise<ActionResponse<{ deletedId: string; eligibility: ShopBranchEligibilitySummary }>> {
  try {
    const session = await assertOperationPermission(shopId, "branch.manage");
    assertValidBranchIdFormat(branchId);

    const actorRole = resolveMembershipRole(session, shopId);

    const result = await db.$transaction(async (tx) => {
      const shop = await tx.shop.findUnique({
        where: { id: shopId },
        select: { id: true, verificationStatus: true, sellingStatus: true },
      });
      if (!shop) {
        throw new NotFoundError("Showroom");
      }

      const existing = await tx.shopBranch.findFirst({
        where: { id: branchId, shopId },
      });
      if (!existing) {
        throw new NotFoundError("Showroom branch");
      }

      const refCheck = await hasForeignKeyReferencesToBranch(tx, branchId);
      if (refCheck.referenced) {
        throw new ConflictError(
          "This branch is referenced by historical marketplace records and cannot be deleted. Deactivate the branch instead so historical records remain intact.",
          [
            {
              field: "id",
              code: "BRANCH_HAS_HISTORICAL_REFERENCES",
              message: `Historical records in ${refCheck.referencingTable} reference this branch.`,
            },
          ]
        );
      }

      const otherActiveBranches = await tx.shopBranch.findMany({
        where: { shopId, id: { not: branchId }, status: "active" },
        orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
      });

      const shopIsLive =
        shop.sellingStatus === "active" || shop.verificationStatus === "verified";

      if (existing.status === "active" && shopIsLive && otherActiveBranches.length === 0) {
        throw new ConflictError(
          "An active or verified showroom must maintain at least one active physical branch.",
          [
            {
              field: "status",
              code: "LAST_ACTIVE_BRANCH_REQUIRED",
              message: "Cannot remove the last active branch of an active or verified showroom.",
            },
          ]
        );
      }

      await tx.shopBranch.delete({
        where: { id: branchId },
      });

      if (
        existing.isPrimary &&
        otherActiveBranches.length > 0 &&
        !otherActiveBranches.some((b) => b.isPrimary)
      ) {
        await tx.shopBranch.update({
          where: { id: otherActiveBranches[0].id },
          data: { isPrimary: true },
        });
      }

      const eligibility = await checkShopActivationEligibility(tx, shopId);

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole,
          action: "branch.delete",
          entityType: "shop_branch",
          entityId: branchId,
          shopId,
          reason: `Removed unreferenced showroom branch "${existing.name}"`,
          beforeState: buildBranchAuditSnapshot(existing),
        },
      });

      return { deletedId: branchId, eligibility };
    });

    return successResponse(result);
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

