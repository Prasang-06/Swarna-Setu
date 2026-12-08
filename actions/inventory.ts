"use server";

import "server-only";
import { db } from "@/lib/db";
import { assertAuthenticatedUser, assertOperationPermission } from "@/lib/auth/action-auth";
import { assertPlatformPermission } from "@/lib/admin/permissions";
import { resolveStockModeAndTracking } from "@/lib/catalogue/schemas";
import {
  AppError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors/app-error";
import { mapDatabaseError } from "@/lib/errors/db-error-mapper";
import {
  CATALOGUE_INVENTORY_POLICY_KEY,
  getCatalogueInventoryPolicy,
  parseCatalogueInventoryPolicy,
} from "@/lib/inventory/policy";
import {
  branchTransferInputSchema,
  catalogueInventoryPolicyUpdateSchema,
  inventoryAdjustmentInputSchema,
  productInventorySettingsSchema,
} from "@/lib/inventory/schemas";
import {
  computeInventorySummary,
  deriveAvailabilityStatusFromSummary,
  executeBranchInventoryTransfer,
  executeInventoryAdjustment,
  serializeInventoryItem,
} from "@/lib/inventory/service";
import {
  getLowStockAlerts,
  releaseExpiredOrderReservations,
  type LowStockAlertItem,
} from "@/lib/inventory/atomic";
import type {
  CatalogueInventoryPolicyConfig,
  InventoryMovementDTO,
  InventoryMovementType,
  ProductInventoryItemDTO,
  ProductInventorySummaryDTO,
  ProductInventoryWorkspaceDTO,
  ProductStockMode,
  ShopInventoryOverviewItemDTO,
} from "@/lib/inventory/types";
import { logger } from "@/lib/logger";
import { ActionResponse, errorResponse, successResponse } from "@/lib/types/action-response";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function resolveActorRole(session: Awaited<ReturnType<typeof assertOperationPermission>>, shopId: string): string {
  const m = session.shopMemberships.find((row) => row.shopId === shopId && row.status === "active");
  return m?.role ?? "shop_member";
}

export async function getCatalogueInventoryPolicyAction(): Promise<
  ActionResponse<CatalogueInventoryPolicyConfig>
> {
  try {
    await assertAuthenticatedUser();
    const policy = await getCatalogueInventoryPolicy(db);
    return successResponse(policy);
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

export async function updateCatalogueInventoryPolicyAction(
  input: unknown
): Promise<ActionResponse<CatalogueInventoryPolicyConfig>> {
  try {
    const { session } = await assertPlatformPermission("platform.settings.manage");

    const parsed = catalogueInventoryPolicyUpdateSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Invalid policy update parameters.",
        parsed.error.issues.map((i) => ({
          field: i.path.join("."),
          code: "INVALID_FIELD",
          message: i.message,
        }))
      );
    }

    const existing = await getCatalogueInventoryPolicy(db);
    const nextConfig: CatalogueInventoryPolicyConfig = parseCatalogueInventoryPolicy({
      ...existing,
      lowStockThresholdDefault: parsed.data.lowStockThresholdDefault,
      requireModerationBeforePublish: parsed.data.requireModerationBeforePublish,
      requireCategoryForPublish: parsed.data.requireCategoryForPublish,
      requireImageForPublish: parsed.data.requireImageForPublish,
      allowPublicDisplayWhenOutOfStock: parsed.data.allowPublicDisplayWhenOutOfStock,
      autoDeriveAvailabilityFromInventory: parsed.data.autoDeriveAvailabilityFromInventory,
    });

    await db.$transaction(async (tx) => {
      await tx.platformSetting.upsert({
        where: { key: CATALOGUE_INVENTORY_POLICY_KEY },
        update: {
          value: nextConfig as unknown as object,
          updatedBy: session.user.id,
        },
        create: {
          key: CATALOGUE_INVENTORY_POLICY_KEY,
          value: nextConfig as unknown as object,
          description:
            "Configurable product publication gates, stock thresholds, and availability derivation while Platform Decisions 04 and 05 remain open.",
          isSecret: false,
          updatedBy: session.user.id,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: session.platformRoles[0] ?? "super_admin",
          action: "platform_setting.catalogue_policy.update",
          entityType: "platform_setting",
          entityId: CATALOGUE_INVENTORY_POLICY_KEY,
          reason: parsed.data.reason.trim(),
          beforeState: existing as unknown as object,
          afterState: nextConfig as unknown as object,
        },
      });
    });

    return successResponse(nextConfig);
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

export async function getProductInventoryDetailAction(
  shopId: string,
  productId: string
): Promise<ActionResponse<ProductInventoryWorkspaceDTO>> {
  try {
    await assertOperationPermission(shopId, "inventory.read");

    if (!UUID_REGEX.test(productId)) {
      throw new NotFoundError("Product");
    }

    const [policy, product, items, movements, branches] = await Promise.all([
      getCatalogueInventoryPolicy(db),
      db.product.findFirst({
        where: { id: productId, shopId },
        select: {
          id: true,
          shopId: true,
          title: true,
          sku: true,
          status: true,
          availabilityStatus: true,
          trackInventory: true,
          stockMode: true,
        },
      }),
      db.productInventory.findMany({
        where: { shopId, productId },
        include: {
          branch: { select: { id: true, name: true, status: true } },
        },
        orderBy: [{ branchId: "asc" }, { createdAt: "asc" }],
      }),
      db.inventoryMovement.findMany({
        where: { shopId, productId },
        orderBy: { createdAt: "desc" },
        take: 60,
        include: {
          branch: { select: { id: true, name: true } },
          actor: { select: { displayName: true } },
        },
      }),
      db.shopBranch.findMany({
        where: { shopId },
        orderBy: [{ status: "asc" }, { isPrimary: "desc" }, { name: "asc" }],
        select: {
          id: true,
          name: true,
          locality: true,
          city: true,
          status: true,
          isPrimary: true,
        },
      }),
    ]);

    if (!product) {
      throw new NotFoundError(`Product (${productId}) in authorized showroom`);
    }

    const serializedItems = items.map((row) => serializeInventoryItem(row, policy));
    const summary = computeInventorySummary(product, serializedItems, policy);

    return successResponse({
      product: {
        id: product.id,
        shopId: product.shopId,
        title: product.title,
        sku: product.sku,
        status: product.status,
        availabilityStatus: product.availabilityStatus,
        trackInventory: product.trackInventory,
        stockMode: (product.stockMode as ProductStockMode) || "standard",
      },
      policy,
      summary,
      items: serializedItems,
      movements: movements.map((m) => ({
        id: m.id,
        shopId: m.shopId,
        productId: m.productId,
        inventoryItemId: m.inventoryItemId,
        branchId: m.branchId,
        branchName: m.branch?.name ?? null,
        movementType: m.movementType as InventoryMovementType,
        quantityDelta: m.quantityDelta,
        reservedDelta: m.reservedDelta,
        beforeOnHand: m.beforeOnHand,
        afterOnHand: m.afterOnHand,
        beforeReserved: m.beforeReserved,
        afterReserved: m.afterReserved,
        reason: m.reason,
        referenceCode: m.referenceCode,
        actorId: m.actorId,
        actorName: m.actor?.displayName ?? null,
        createdAt: m.createdAt.toISOString(),
      })),
      branches: branches.map((b) => ({
        id: b.id,
        name: b.name,
        locality: b.locality,
        city: b.city,
        status: b.status === "inactive" ? "inactive" : "active",
        isPrimary: b.isPrimary,
      })),
    });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

export async function listShopInventoryOverviewAction(
  shopId: string,
  options: {
    filter?: "all" | "low_stock" | "out_of_stock" | "non_tracked";
    branchId?: string;
    search?: string;
  } = {}
): Promise<ActionResponse<{ items: ShopInventoryOverviewItemDTO[]; policy: CatalogueInventoryPolicyConfig }>> {
  try {
    await assertOperationPermission(shopId, "inventory.read");

    const policy = await getCatalogueInventoryPolicy(db);
    const products = await db.product.findMany({
      where: {
        shopId,
        status: { not: "archived" },
        ...(options.search?.trim()
          ? {
              OR: [
                { title: { contains: options.search.trim(), mode: "insensitive" } },
                { sku: { contains: options.search.trim(), mode: "insensitive" } },
              ],
            }
          : {}),
      },
      orderBy: { updatedAt: "desc" },
      include: {
        category: { select: { name: true } },
        inventoryItems: {
          where: options.branchId
            ? options.branchId === "unassigned"
              ? { branchId: null }
              : { branchId: options.branchId }
            : undefined,
          include: { branch: { select: { id: true, name: true, status: true } } },
        },
      },
    });

    const mapped: ShopInventoryOverviewItemDTO[] = products.map((p) => {
      const locations = p.inventoryItems.map((i) => serializeInventoryItem(i, policy));
      const summary = computeInventorySummary(p, locations, policy);
      return {
        productId: p.id,
        title: p.title,
        sku: p.sku,
        status: p.status,
        availabilityStatus: p.availabilityStatus,
        trackInventory: summary.trackInventory,
        stockMode: summary.stockMode,
        categoryName: p.category?.name ?? null,
        totalOnHand: summary.totalOnHand,
        totalReserved: summary.totalReserved,
        totalAvailable: summary.totalAvailable,
        branchCount: summary.branchCount,
        lowStockLocationCount: summary.lowStockLocationCount,
        isLowStock: summary.isLowStock,
        isOutOfStock: summary.isOutOfStock,
        locations,
      };
    });

    const filtered = mapped.filter((item) => {
      if (options.filter === "low_stock") return item.isLowStock;
      if (options.filter === "out_of_stock") return item.isOutOfStock;
      if (options.filter === "non_tracked") return !item.trackInventory;
      return true;
    });

    return successResponse({ items: filtered, policy });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

export async function listProductInventoryMovementsAction(
  shopId: string,
  productId?: string | null,
  options: { limit?: number; branchId?: string } = {}
): Promise<ActionResponse<InventoryMovementDTO[]>> {
  try {
    await assertOperationPermission(shopId, "inventory.read");
    const limit = Math.min(200, Math.max(1, options.limit ?? 50));

    if (productId && !UUID_REGEX.test(productId)) {
      throw new NotFoundError("Product");
    }

    const movements = await db.inventoryMovement.findMany({
      where: {
        shopId,
        ...(productId ? { productId } : {}),
        ...(options.branchId ? { branchId: options.branchId } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: limit,
      include: {
        branch: { select: { name: true } },
        actor: { select: { displayName: true } },
      },
    });

    return successResponse(
      movements.map((m) => ({
        id: m.id,
        shopId: m.shopId,
        productId: m.productId,
        inventoryItemId: m.inventoryItemId,
        branchId: m.branchId,
        branchName: m.branch?.name ?? null,
        movementType: m.movementType as InventoryMovementType,
        quantityDelta: m.quantityDelta,
        reservedDelta: m.reservedDelta,
        beforeOnHand: m.beforeOnHand,
        afterOnHand: m.afterOnHand,
        beforeReserved: m.beforeReserved,
        afterReserved: m.afterReserved,
        reason: m.reason,
        referenceCode: m.referenceCode,
        actorId: m.actorId,
        actorName: m.actor?.displayName ?? null,
        createdAt: m.createdAt.toISOString(),
      }))
    );
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

export async function adjustProductInventoryAction(
  shopId: string,
  productId: string,
  input: unknown
): Promise<
  ActionResponse<{
    item: ProductInventoryItemDTO;
    movement: InventoryMovementDTO;
    summary: ProductInventorySummaryDTO;
    availabilityStatus: string;
  }>
> {
  try {
    const session = await assertOperationPermission(shopId, "inventory.update");
    if (!UUID_REGEX.test(productId)) {
      throw new NotFoundError("Product");
    }

    const parsed = inventoryAdjustmentInputSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Inventory adjustment validation failed.",
        parsed.error.issues.map((i) => ({
          field: i.path.join("."),
          code: "INVALID_FIELD",
          message: i.message,
        }))
      );
    }

    const result = await executeInventoryAdjustment(db, {
      shopId,
      productId,
      actorId: session.user.id,
      actorRole: resolveActorRole(session, shopId),
      input: parsed.data,
    });

    logger.info("Inventory adjusted", {
      shopId,
      productId,
      action: parsed.data.action,
      quantity: parsed.data.quantity,
      userId: session.user.id,
    });

    return successResponse(result);
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    logger.error("Failed inventory adjustment", mapped, { shopId, productId });
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

export async function transferBranchInventoryAction(
  shopId: string,
  productId: string,
  input: unknown
): Promise<
  ActionResponse<{
    items: ProductInventoryItemDTO[];
    movements: [InventoryMovementDTO, InventoryMovementDTO];
    summary: ProductInventorySummaryDTO;
    availabilityStatus: string;
  }>
> {
  try {
    const session = await assertOperationPermission(shopId, "inventory.update");
    if (!UUID_REGEX.test(productId)) {
      throw new NotFoundError("Product");
    }

    const parsed = branchTransferInputSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Branch transfer validation failed.",
        parsed.error.issues.map((i) => ({
          field: i.path.join("."),
          code: "INVALID_FIELD",
          message: i.message,
        }))
      );
    }

    const result = await executeBranchInventoryTransfer(db, {
      shopId,
      productId,
      actorId: session.user.id,
      actorRole: resolveActorRole(session, shopId),
      input: parsed.data,
    });

    logger.info("Branch inventory transferred", {
      shopId,
      productId,
      fromBranchId: parsed.data.fromBranchId ?? null,
      toBranchId: parsed.data.toBranchId ?? null,
      quantity: parsed.data.quantity,
      userId: session.user.id,
    });

    return successResponse(result);
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    logger.error("Failed branch inventory transfer", mapped, { shopId, productId });
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

export async function updateProductInventorySettingsAction(
  shopId: string,
  productId: string,
  input: unknown
): Promise<
  ActionResponse<{
    productId: string;
    stockMode: ProductStockMode;
    trackInventory: boolean;
    availabilityStatus: string;
    summary: ProductInventorySummaryDTO;
  }>
> {
  try {
    const session = await assertOperationPermission(shopId, "inventory.update");
    if (!UUID_REGEX.test(productId)) {
      throw new NotFoundError("Product");
    }

    const parsed = productInventorySettingsSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Stock mode validation failed.",
        parsed.error.issues.map((i) => ({
          field: i.path.join("."),
          code: "INVALID_FIELD",
          message: i.message,
        }))
      );
    }

    const resolved = resolveStockModeAndTracking({
      stockMode: parsed.data.stockMode,
      trackInventory: parsed.data.trackInventory,
    });

    const result = await db.$transaction(async (tx) => {
      const policy = await getCatalogueInventoryPolicy(tx);
      const product = await tx.product.findFirst({
        where: { id: productId, shopId },
        include: {
          inventoryItems: {
            include: { branch: { select: { id: true, name: true, status: true } } },
          },
        },
      });

      if (!product) {
        throw new NotFoundError(`Product (${productId}) in authorized showroom`);
      }

      const items = product.inventoryItems.map((i) => serializeInventoryItem(i, policy));
      const summary = computeInventorySummary(
        {
          trackInventory: resolved.trackInventory,
          stockMode: resolved.stockMode,
          availabilityStatus: product.availabilityStatus,
        },
        items,
        policy
      );

      let nextAvailability = product.availabilityStatus;
      if (resolved.stockMode === "made_to_order") {
        nextAvailability = "made_to_order";
      } else if (resolved.stockMode === "custom_order") {
        nextAvailability = "custom_order";
      } else if (resolved.stockMode === "on_enquiry") {
        nextAvailability = "on_enquiry";
      } else if (resolved.stockMode === "unquantified") {
        if (["made_to_order", "custom_order", "on_enquiry"].includes(product.availabilityStatus)) {
          nextAvailability = "available";
        }
      } else {
        // standard tracked
        const derived = deriveAvailabilityStatusFromSummary({
          stockMode: resolved.stockMode,
          trackInventory: resolved.trackInventory,
          totalOnHand: summary.totalOnHand,
          totalReserved: summary.totalReserved,
          totalAvailable: summary.totalAvailable,
          isLowStock: summary.isLowStock,
        });
        if (items.length > 0 && derived && policy.autoDeriveAvailabilityFromInventory) {
          nextAvailability = derived;
        } else if (["made_to_order", "custom_order", "on_enquiry"].includes(product.availabilityStatus)) {
          nextAvailability = items.length === 0 ? "available" : (derived ?? "available");
        }
      }

      await tx.product.update({
        where: { id: productId },
        data: {
          stockMode: resolved.stockMode,
          trackInventory: resolved.trackInventory,
          availabilityStatus: nextAvailability,
          updatedBy: session.user.id,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: resolveActorRole(session, shopId),
          action: "product.inventory_settings.update",
          entityType: "product",
          entityId: productId,
          shopId,
          reason:
            parsed.data.reason?.trim() ||
            `Stock mode updated from '${product.stockMode}' to '${resolved.stockMode}'`,
          beforeState: {
            stockMode: product.stockMode,
            trackInventory: product.trackInventory,
            availabilityStatus: product.availabilityStatus,
          },
          afterState: {
            stockMode: resolved.stockMode,
            trackInventory: resolved.trackInventory,
            availabilityStatus: nextAvailability,
          },
        },
      });

      return {
        productId,
        stockMode: resolved.stockMode as ProductStockMode,
        trackInventory: resolved.trackInventory,
        availabilityStatus: nextAvailability,
        summary,
      };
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

export async function getShopLowStockAlertsAction(
  shopId: string
): Promise<ActionResponse<LowStockAlertItem[]>> {
  try {
    if (!UUID_REGEX.test(shopId)) {
      throw new ValidationError("Valid shop ID required.");
    }
    await assertOperationPermission(shopId, "inventory.read");
    const alerts = await getLowStockAlerts({ shopId, limit: 100 });
    return successResponse(alerts);
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

export async function getAdminLowStockAlertsAction(): Promise<
  ActionResponse<LowStockAlertItem[]>
> {
  try {
    await assertPlatformPermission("catalogue.manage");
    const alerts = await getLowStockAlerts({ limit: 120 });
    return successResponse(alerts);
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

export async function releaseExpiredOrderReservationsAction(): Promise<
  ActionResponse<{ releasedOrderCount: number; releasedOrderIds: string[] }>
> {
  try {
    const { session } = await assertPlatformPermission("orders.manage");
    const result = await releaseExpiredOrderReservations({
      actorId: session.user.id,
      maxBatch: 100,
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

