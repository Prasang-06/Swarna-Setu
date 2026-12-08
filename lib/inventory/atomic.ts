// =============================================================================
// AURIVON — MODULE 15: ATOMIC INVENTORY RESERVATION, COMMIT & RESTOCK ENGINE
// Concurrency-safe conditional SQL updates preventing overselling and leaks.
// =============================================================================

import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ConflictError, ValidationError } from "@/lib/errors/app-error";
import { getCatalogueInventoryPolicy } from "./policy";

export const CHECKOUT_RESERVATION_TTL_MINUTES = 30;

const DISPATCHED_NON_RETURNED_SHIPMENT_STATUSES = new Set([
  "dispatched",
  "in_transit",
  "out_for_delivery",
  "delivered",
]);

function resolveSyncedProductAvailability(params: {
  quantityOnHand: number;
  quantityReserved: number;
  lowStockThreshold: number | null;
  policyDefaultThreshold: number;
  currentAvailabilityStatus: string;
}): string {
  const {
    quantityOnHand,
    quantityReserved,
    lowStockThreshold,
    policyDefaultThreshold,
    currentAvailabilityStatus,
  } = params;

  if (
    currentAvailabilityStatus === "made_to_order" ||
    currentAvailabilityStatus === "custom_order" ||
    currentAvailabilityStatus === "on_enquiry" ||
    currentAvailabilityStatus === "unavailable"
  ) {
    return currentAvailabilityStatus;
  }

  const available = quantityOnHand - quantityReserved;
  if (quantityOnHand <= 0) {
    return "out_of_stock";
  }
  if (available <= 0) {
    return "reserved";
  }
  const threshold = lowStockThreshold ?? policyDefaultThreshold;
  if (available <= threshold) {
    return "low_stock";
  }
  return "in_stock";
}

async function resolveTargetInventoryRow(
  tx: Prisma.TransactionClient,
  shopId: string,
  productId: string,
  variantId?: string | null
) {
  if (variantId) {
    const variantInv = await tx.productInventory.findFirst({
      where: { shopId, productId, variantId },
      orderBy: [{ quantityAvailable: "desc" }, { createdAt: "asc" }],
    });
    if (variantInv) return variantInv;
  }

  return tx.productInventory.findFirst({
    where: { shopId, productId, variantId: null },
    orderBy: [{ quantityAvailable: "desc" }, { createdAt: "asc" }],
  }) ??
    tx.productInventory.findFirst({
      where: { shopId, productId },
      orderBy: [{ quantityAvailable: "desc" }, { createdAt: "asc" }],
    });
}

export interface ReserveInventoryAtomicParams {
  shopId: string;
  productId: string;
  productTitle: string;
  variantId?: string | null;
  quantity: number;
  referenceCode: string;
  actorId?: string | null;
  currentAvailabilityStatus?: string;
}

export interface ReserveInventoryResult {
  inventoryItemId: string;
  branchId: string | null;
  beforeOnHand: number;
  beforeReserved: number;
  afterOnHand: number;
  afterReserved: number;
}

/**
 * Atomically reserves stock using a single conditional SQL UPDATE verifying
 * `(quantity_on_hand - quantity_reserved) >= quantity`, eliminating concurrent oversell races.
 */
export async function reserveInventoryAtomic(
  tx: Prisma.TransactionClient,
  params: ReserveInventoryAtomicParams
): Promise<ReserveInventoryResult> {
  const {
    shopId,
    productId,
    productTitle,
    variantId,
    quantity,
    referenceCode,
    actorId = null,
    currentAvailabilityStatus = "available",
  } = params;

  if (!Number.isInteger(quantity) || quantity <= 0) {
    throw new ValidationError("Order quantity must be a positive integer.");
  }

  const candidate = await resolveTargetInventoryRow(tx, shopId, productId, variantId);
  if (!candidate) {
    throw new ValidationError(`No inventory record found for '${productTitle}'.`);
  }

  const rows = await tx.$queryRawUnsafe<
    Array<{
      id: string;
      branch_id: string | null;
      quantity_on_hand: number;
      quantity_reserved: number;
      low_stock_threshold: number | null;
    }>
  >(
    `UPDATE public.product_inventory
     SET quantity_reserved = quantity_reserved + $1,
         updated_by = $2::uuid,
         updated_at = timezone('utc'::text, now())
     WHERE id = $3::uuid
       AND shop_id = $4::uuid
       AND (quantity_on_hand - quantity_reserved) >= $1
     RETURNING id, branch_id, quantity_on_hand, quantity_reserved, low_stock_threshold`,
    quantity,
    actorId,
    candidate.id,
    shopId
  );

  if (rows.length === 0) {
    const latest = await tx.productInventory.findUnique({
      where: { id: candidate.id },
      select: { quantityOnHand: true, quantityReserved: true },
    });
    const available = latest ? Math.max(0, latest.quantityOnHand - latest.quantityReserved) : 0;
    throw new ConflictError(
      `Insufficient ready stock for '${productTitle}'. Only ${available} piece(s) available.`,
      [
        {
          field: "quantity",
          code: "INSUFFICIENT_AVAILABLE_STOCK",
          message: `Only ${available} piece(s) available.`,
        },
      ]
    );
  }

  const updated = rows[0];
  const beforeReserved = updated.quantity_reserved - quantity;

  await tx.inventoryMovement.create({
    data: {
      shopId,
      productId,
      inventoryItemId: updated.id,
      branchId: updated.branch_id,
      movementType: "reservation_hold",
      quantityDelta: 0,
      reservedDelta: quantity,
      beforeOnHand: updated.quantity_on_hand,
      afterOnHand: updated.quantity_on_hand,
      beforeReserved,
      afterReserved: updated.quantity_reserved,
      reason: `Reserved stock during checkout (${referenceCode})`,
      referenceCode,
      actorId,
    },
  });

  const policy = await getCatalogueInventoryPolicy(tx as unknown as typeof db);
  const nextAvail = resolveSyncedProductAvailability({
    quantityOnHand: updated.quantity_on_hand,
    quantityReserved: updated.quantity_reserved,
    lowStockThreshold: updated.low_stock_threshold,
    policyDefaultThreshold: policy.lowStockThresholdDefault,
    currentAvailabilityStatus,
  });

  if (nextAvail !== currentAvailabilityStatus) {
    await tx.product.update({
      where: { id: productId },
      data: { availabilityStatus: nextAvail },
    });
  }

  return {
    inventoryItemId: updated.id,
    branchId: updated.branch_id,
    beforeOnHand: updated.quantity_on_hand,
    beforeReserved,
    afterOnHand: updated.quantity_on_hand,
    afterReserved: updated.quantity_reserved,
  };
}

/**
 * Commits reserved inventory into sold inventory upon verified payment capture (idempotent).
 */
export async function commitReservedInventoryOnPayment(
  tx: Prisma.TransactionClient,
  params: {
    orderId: string;
    referenceCode: string;
    actorId?: string | null;
  }
): Promise<{ committed: boolean; alreadyCommitted: boolean }> {
  const order = await tx.order.findUnique({
    where: { id: params.orderId },
    include: {
      items: true,
    },
  });

  if (!order) {
    return { committed: false, alreadyCommitted: false };
  }

  if (order.inventoryCommittedAt) {
    return { committed: false, alreadyCommitted: true };
  }

  const policy = await getCatalogueInventoryPolicy(tx as unknown as typeof db);

  for (const item of order.items) {
    if (!item.productId) continue;

    const selectedAttrs = (item.selectedAttributes as Record<string, unknown> | null) ?? {};
    const variantId =
      typeof selectedAttrs.variantId === "string" ? selectedAttrs.variantId : null;
    const inv = await resolveTargetInventoryRow(tx, order.shopId, item.productId, variantId);
    if (!inv) continue;

    // Atomically move reserved units into sold count & deduct physical on-hand
    const updatedRows = await tx.$queryRawUnsafe<
      Array<{
        id: string;
        branch_id: string | null;
        quantity_on_hand: number;
        quantity_reserved: number;
        low_stock_threshold: number | null;
      }>
    >(
      `UPDATE public.product_inventory
       SET quantity_on_hand = GREATEST(0, quantity_on_hand - $1),
           quantity_reserved = GREATEST(0, quantity_reserved - LEAST(quantity_reserved, $1)),
           quantity_sold = quantity_sold + $1,
           updated_by = $2::uuid,
           updated_at = timezone('utc'::text, now())
       WHERE id = $3::uuid
       RETURNING id, branch_id, quantity_on_hand, quantity_reserved, low_stock_threshold`,
      item.quantity,
      params.actorId ?? null,
      inv.id
    );

    if (updatedRows.length > 0) {
      const updated = updatedRows[0];
      await tx.inventoryMovement.create({
        data: {
          shopId: order.shopId,
          productId: item.productId,
          inventoryItemId: updated.id,
          branchId: updated.branch_id,
          movementType: "order_sale_commit",
          quantityDelta: -(inv.quantityOnHand - updated.quantity_on_hand),
          reservedDelta: -(inv.quantityReserved - updated.quantity_reserved),
          beforeOnHand: inv.quantityOnHand,
          afterOnHand: updated.quantity_on_hand,
          beforeReserved: inv.quantityReserved,
          afterReserved: updated.quantity_reserved,
          reason: `Payment captured; committed reserved inventory for order ${order.orderNumber}`,
          referenceCode: params.referenceCode || order.orderNumber,
          actorId: params.actorId ?? null,
        },
      });

      const product = await tx.product.findUnique({
        where: { id: item.productId },
        select: { availabilityStatus: true },
      });

      if (product) {
        const nextAvail = resolveSyncedProductAvailability({
          quantityOnHand: updated.quantity_on_hand,
          quantityReserved: updated.quantity_reserved,
          lowStockThreshold: updated.low_stock_threshold,
          policyDefaultThreshold: policy.lowStockThresholdDefault,
          currentAvailabilityStatus: product.availabilityStatus,
        });
        if (nextAvail !== product.availabilityStatus) {
          await tx.product.update({
            where: { id: item.productId },
            data: { availabilityStatus: nextAvail },
          });
        }
      }
    }
  }

  await tx.order.update({
    where: { id: order.id },
    data: {
      inventoryCommittedAt: new Date(),
      reservedUntil: null,
    },
  });

  return { committed: true, alreadyCommitted: false };
}

/**
 * Safely restores reserved or committed inventory upon order cancellation or approved return.
 * Blocks automatic restocking if order is already dispatched/delivered without a return confirmation.
 */
export async function restockCancelledOrderInventory(
  tx: Prisma.TransactionClient,
  params: {
    orderId: string;
    shopId: string;
    orderNumber: string;
    actorId?: string | null;
    reason: string;
    allowDispatchedReturnRestock?: boolean;
  }
): Promise<{ restocked: boolean; blockedReason?: string }> {
  const order = await tx.order.findUnique({
    where: { id: params.orderId },
    include: {
      items: true,
      shipments: { select: { status: true } },
    },
  });

  if (!order) {
    return { restocked: false, blockedReason: "Order not found." };
  }

  if (order.inventoryReleasedAt) {
    return { restocked: false, blockedReason: "Inventory was already released for this order." };
  }

  const hasDispatchedUnreturnedShipment = order.shipments.some((s) =>
    DISPATCHED_NON_RETURNED_SHIPMENT_STATUSES.has(s.status)
  );

  if (hasDispatchedUnreturnedShipment && !params.allowDispatchedReturnRestock) {
    return {
      restocked: false,
      blockedReason:
        "Automatic restocking is disabled once a shipment is dispatched or delivered unless a return/RTO is confirmed.",
    };
  }

  const policy = await getCatalogueInventoryPolicy(tx as unknown as typeof db);
  const wasCommitted = Boolean(order.inventoryCommittedAt);

  for (const item of order.items) {
    if (!item.productId) continue;

    const selectedAttrs = (item.selectedAttributes as Record<string, unknown> | null) ?? {};
    const variantId =
      typeof selectedAttrs.variantId === "string" ? selectedAttrs.variantId : null;
    const inv = await resolveTargetInventoryRow(tx, params.shopId, item.productId, variantId);
    if (!inv) continue;

    if (wasCommitted) {
      const nextOnHand = inv.quantityOnHand + item.quantity;
      await tx.$executeRawUnsafe(
        `UPDATE public.product_inventory
         SET quantity_on_hand = $1,
             quantity_sold = GREATEST(0, quantity_sold - $2),
             updated_by = $3::uuid,
             updated_at = timezone('utc'::text, now())
         WHERE id = $4::uuid`,
        nextOnHand,
        item.quantity,
        params.actorId ?? null,
        inv.id
      );

      await tx.inventoryMovement.create({
        data: {
          shopId: params.shopId,
          productId: item.productId,
          inventoryItemId: inv.id,
          branchId: inv.branchId,
          movementType: "order_cancellation_restock",
          quantityDelta: item.quantity,
          reservedDelta: 0,
          beforeOnHand: inv.quantityOnHand,
          afterOnHand: nextOnHand,
          beforeReserved: inv.quantityReserved,
          afterReserved: inv.quantityReserved,
          reason: params.reason,
          referenceCode: params.orderNumber,
          actorId: params.actorId ?? null,
        },
      });
    } else if (inv.quantityReserved > 0) {
      const releaseQty = Math.min(inv.quantityReserved, item.quantity);
      const nextReserved = inv.quantityReserved - releaseQty;
      await tx.$executeRawUnsafe(
        `UPDATE public.product_inventory
         SET quantity_reserved = $1,
             updated_by = $2::uuid,
             updated_at = timezone('utc'::text, now())
         WHERE id = $3::uuid`,
        nextReserved,
        params.actorId ?? null,
        inv.id
      );

      await tx.inventoryMovement.create({
        data: {
          shopId: params.shopId,
          productId: item.productId,
          inventoryItemId: inv.id,
          branchId: inv.branchId,
          movementType: "order_cancellation_release",
          quantityDelta: 0,
          reservedDelta: -releaseQty,
          beforeOnHand: inv.quantityOnHand,
          afterOnHand: inv.quantityOnHand,
          beforeReserved: inv.quantityReserved,
          afterReserved: nextReserved,
          reason: params.reason,
          referenceCode: params.orderNumber,
          actorId: params.actorId ?? null,
        },
      });
    }

    const refreshed = await tx.productInventory.findUnique({
      where: { id: inv.id },
      select: {
        quantityOnHand: true,
        quantityReserved: true,
        lowStockThreshold: true,
        product: { select: { availabilityStatus: true } },
      },
    });
    if (refreshed?.product) {
      const nextAvail = resolveSyncedProductAvailability({
        quantityOnHand: refreshed.quantityOnHand,
        quantityReserved: refreshed.quantityReserved,
        lowStockThreshold: refreshed.lowStockThreshold,
        policyDefaultThreshold: policy.lowStockThresholdDefault,
        currentAvailabilityStatus: refreshed.product.availabilityStatus,
      });
      if (nextAvail !== refreshed.product.availabilityStatus) {
        await tx.product.update({
          where: { id: item.productId },
          data: { availabilityStatus: nextAvail },
        });
      }
    }
  }

  await tx.order.update({
    where: { id: order.id },
    data: {
      inventoryReleasedAt: new Date(),
      reservedUntil: null,
    },
  });

  return { restocked: true };
}

/**
 * Releases expired checkout reservations (`pending_payment` past `reserved_until`).
 */
export async function releaseExpiredOrderReservations(params?: {
  now?: Date;
  maxBatch?: number;
  actorId?: string | null;
}): Promise<{ releasedOrderCount: number; releasedOrderIds: string[] }> {
  const now = params?.now ?? new Date();
  const maxBatch = Math.min(200, Math.max(1, params?.maxBatch ?? 50));

  const expiredOrders = await db.order.findMany({
    where: {
      status: "pending_payment",
      paymentStatus: { in: ["unpaid", "failed"] },
      reservedUntil: { lt: now },
      inventoryReleasedAt: null,
    },
    orderBy: { reservedUntil: "asc" },
    take: maxBatch,
    select: { id: true, shopId: true, orderNumber: true, status: true },
  });

  const releasedOrderIds: string[] = [];

  for (const expired of expiredOrders) {
    await db.$transaction(async (tx) => {
      const claim = await tx.order.updateMany({
        where: {
          id: expired.id,
          status: "pending_payment",
          inventoryReleasedAt: null,
        },
        data: {
          status: "cancelled",
          cancellationReason: "Checkout payment reservation window expired automatically.",
          cancelledAt: now,
          version: { increment: 1 },
        },
      });

      if (claim.count === 0) return;

      await tx.orderStatusHistory.create({
        data: {
          orderId: expired.id,
          fromStatus: expired.status,
          toStatus: "cancelled",
          actorId: params?.actorId ?? null,
          actorRole: "system_scheduler",
          reason: "Unpaid checkout reservation TTL expired; released stock back to available inventory.",
        },
      });

      await restockCancelledOrderInventory(tx, {
        orderId: expired.id,
        shopId: expired.shopId,
        orderNumber: expired.orderNumber,
        actorId: params?.actorId ?? null,
        reason: `Automatic release of expired reservation (${expired.orderNumber})`,
      });

      releasedOrderIds.push(expired.id);
    });
  }

  return {
    releasedOrderCount: releasedOrderIds.length,
    releasedOrderIds,
  };
}

export interface LowStockAlertItem {
  inventoryItemId: string;
  productId: string;
  productTitle: string;
  sku: string | null;
  shopId: string;
  shopName?: string;
  branchName: string | null;
  variantTitle: string | null;
  quantityOnHand: number;
  quantityReserved: number;
  quantityAvailable: number;
  lowStockThreshold: number;
  severity: "out_of_stock" | "low_stock";
}

/**
 * Returns tracked inventory items at or below their configured low-stock threshold.
 */
export async function getLowStockAlerts(params: {
  shopId?: string;
  limit?: number;
}): Promise<LowStockAlertItem[]> {
  const policy = await getCatalogueInventoryPolicy(db);
  const rows = await db.productInventory.findMany({
    where: {
      ...(params.shopId ? { shopId: params.shopId } : {}),
      product: {
        trackInventory: true,
        status: { in: ["active", "draft", "pending_review", "inactive"] },
      },
    },
    include: {
      product: { select: { title: true, sku: true } },
      shop: { select: { displayName: true } },
      branch: { select: { name: true } },
      variant: { select: { title: true, sku: true } },
    },
    orderBy: [{ quantityAvailable: "asc" }, { updatedAt: "desc" }],
    take: Math.min(200, Math.max(10, (params.limit ?? 50) * 3)),
  });

  const alerts: LowStockAlertItem[] = [];
  for (const row of rows) {
    const threshold = row.lowStockThreshold ?? policy.lowStockThresholdDefault;
    const available = Math.max(0, row.quantityOnHand - row.quantityReserved);
    if (available <= threshold) {
      alerts.push({
        inventoryItemId: row.id,
        productId: row.productId,
        productTitle: row.product.title,
        sku: row.variant?.sku ?? row.product.sku,
        shopId: row.shopId,
        shopName: row.shop.displayName,
        branchName: row.branch?.name ?? null,
        variantTitle: row.variant?.title ?? null,
        quantityOnHand: row.quantityOnHand,
        quantityReserved: row.quantityReserved,
        quantityAvailable: available,
        lowStockThreshold: threshold,
        severity: available <= 0 ? "out_of_stock" : "low_stock",
      });
    }
    if (alerts.length >= (params.limit ?? 50)) break;
  }

  return alerts;
}
