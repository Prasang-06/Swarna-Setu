import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors/app-error";
import { getCatalogueInventoryPolicy } from "./policy";
import type { BranchTransferInput, InventoryAdjustmentInput } from "./schemas";
import type {
  CatalogueInventoryPolicyConfig,
  InventoryMovementDTO,
  InventoryMovementType,
  ProductAvailabilityStatus,
  ProductInventoryItemDTO,
  ProductInventorySummaryDTO,
  ProductStockMode,
} from "./types";

interface RawInventoryRow {
  id: string;
  shop_id: string;
  product_id: string;
  branch_id: string | null;
  branch_name: string | null;
  branch_status: string | null;
  quantity_on_hand: number;
  quantity_reserved: number;
  quantity_available: number;
  low_stock_threshold: number | null;
  bin_location: string | null;
  updated_by: string | null;
  created_at: Date;
  updated_at: Date;
}

export interface InventoryItemLike {
  id: string;
  shopId: string;
  productId: string;
  branchId: string | null;
  quantityOnHand: number;
  quantityReserved: number;
  quantityAvailable: number;
  lowStockThreshold: number | null;
  binLocation: string | null;
  updatedBy: string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
  branch?: {
    id: string;
    name: string;
    status: string;
  } | null;
}

export function serializeInventoryItem(
  row: InventoryItemLike,
  policy: CatalogueInventoryPolicyConfig
): ProductInventoryItemDTO {
  const effectiveThreshold = row.lowStockThreshold ?? policy.lowStockThresholdDefault;
  const available = Number(row.quantityAvailable ?? row.quantityOnHand - row.quantityReserved);
  return {
    id: row.id,
    shopId: row.shopId,
    productId: row.productId,
    branchId: row.branchId,
    branchName: row.branch?.name ?? null,
    branchStatus: row.branch?.status ?? null,
    quantityOnHand: row.quantityOnHand,
    quantityReserved: row.quantityReserved,
    quantityAvailable: available,
    lowStockThreshold: row.lowStockThreshold,
    effectiveLowStockThreshold: effectiveThreshold,
    isLowStock: available > 0 && available <= effectiveThreshold,
    isOutOfStock: available <= 0,
    binLocation: row.binLocation,
    updatedBy: row.updatedBy,
    createdAt: typeof row.createdAt === "string" ? row.createdAt : row.createdAt.toISOString(),
    updatedAt: typeof row.updatedAt === "string" ? row.updatedAt : row.updatedAt.toISOString(),
  };
}

export function deriveAvailabilityStatusFromSummary(params: {
  stockMode: ProductStockMode;
  trackInventory: boolean;
  totalOnHand: number;
  totalReserved: number;
  totalAvailable: number;
  isLowStock: boolean;
  currentAvailabilityStatus?: string;
}): ProductAvailabilityStatus | null {
  const { stockMode, trackInventory, totalOnHand, totalReserved, totalAvailable, isLowStock } = params;

  if (stockMode === "made_to_order") return "made_to_order";
  if (stockMode === "custom_order") return "custom_order";
  if (stockMode === "on_enquiry") return "on_enquiry";
  if (!trackInventory || stockMode === "unquantified") {
    return null;
  }

  if (totalOnHand <= 0) {
    return "out_of_stock";
  }
  if (totalAvailable <= 0 && totalReserved > 0) {
    return "reserved";
  }
  if (isLowStock) {
    return "low_stock";
  }
  return "in_stock";
}

export function computeInventorySummary(
  product: {
    trackInventory: boolean;
    stockMode: string;
    availabilityStatus?: string;
  },
  items: ProductInventoryItemDTO[],
  policy: CatalogueInventoryPolicyConfig
): ProductInventorySummaryDTO {
  const stockMode = (product.stockMode as ProductStockMode) || "standard";
  const trackInventory = Boolean(product.trackInventory) && stockMode === "standard";

  let totalOnHand = 0;
  let totalReserved = 0;
  let totalAvailable = 0;
  let branchCount = 0;
  let unassignedOnHand = 0;
  let unassignedAvailable = 0;
  let lowStockLocationCount = 0;

  for (const item of items) {
    totalOnHand += item.quantityOnHand;
    totalReserved += item.quantityReserved;
    totalAvailable += item.quantityAvailable;
    if (item.branchId) {
      branchCount += 1;
    } else {
      unassignedOnHand += item.quantityOnHand;
      unassignedAvailable += item.quantityAvailable;
    }
    if (item.isLowStock) {
      lowStockLocationCount += 1;
    }
  }

  const isOutOfStock = trackInventory && totalAvailable <= 0;
  const isLowStock =
    trackInventory &&
    totalAvailable > 0 &&
    (totalAvailable <= policy.lowStockThresholdDefault || lowStockLocationCount > 0);

  const derivedAvailabilityStatus = deriveAvailabilityStatusFromSummary({
    stockMode,
    trackInventory,
    totalOnHand,
    totalReserved,
    totalAvailable,
    isLowStock,
    currentAvailabilityStatus: product.availabilityStatus,
  });

  return {
    trackInventory,
    stockMode,
    totalOnHand,
    totalReserved,
    totalAvailable,
    locationCount: items.length,
    branchCount,
    unassignedOnHand,
    unassignedAvailable,
    lowStockLocationCount,
    isLowStock,
    isOutOfStock,
    derivedAvailabilityStatus,
  };
}

async function fetchProductInventoryRows(
  tx: Prisma.TransactionClient | PrismaClient,
  shopId: string,
  productId: string,
  policy: CatalogueInventoryPolicyConfig
): Promise<ProductInventoryItemDTO[]> {
  const rows = await tx.productInventory.findMany({
    where: { shopId, productId },
    include: {
      branch: {
        select: { id: true, name: true, status: true },
      },
    },
    orderBy: [{ branchId: "asc" }, { createdAt: "asc" }],
  });
  return rows.map((r) => serializeInventoryItem(r, policy));
}

async function lockAndFetchInventoryRowForLocation(
  tx: Prisma.TransactionClient,
  shopId: string,
  productId: string,
  branchId: string | null
): Promise<RawInventoryRow | null> {
  const rows = await tx.$queryRawUnsafe<RawInventoryRow[]>(
    `SELECT
       pi.id,
       pi.shop_id,
       pi.product_id,
       pi.branch_id,
       sb.name AS branch_name,
       sb.status AS branch_status,
       pi.quantity_on_hand,
       pi.quantity_reserved,
       pi.quantity_available,
       pi.low_stock_threshold,
       pi.bin_location,
       pi.updated_by,
       pi.created_at,
       pi.updated_at
     FROM public.product_inventory pi
     LEFT JOIN public.shop_branches sb ON sb.id = pi.branch_id
     WHERE pi.shop_id = $1::uuid
       AND pi.product_id = $2::uuid
       AND (($3::uuid IS NULL AND pi.branch_id IS NULL) OR pi.branch_id = $3::uuid)
     FOR UPDATE OF pi`,
    shopId,
    productId,
    branchId
  );
  return rows[0] ?? null;
}

export async function executeInventoryAdjustment(
  db: PrismaClient,
  params: {
    shopId: string;
    productId: string;
    actorId: string;
    actorRole: string;
    input: InventoryAdjustmentInput;
  }
): Promise<{
  item: ProductInventoryItemDTO;
  movement: InventoryMovementDTO;
  summary: ProductInventorySummaryDTO;
  availabilityStatus: string;
}> {
  const { shopId, productId, actorId, actorRole, input } = params;
  const branchId = input.branchId ?? null;

  return db.$transaction(async (tx) => {
    const policy = await getCatalogueInventoryPolicy(tx);
    await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(hashtext($1))`, productId);

    const lockedProducts = await tx.$queryRawUnsafe<
      Array<{
        id: string;
        shop_id: string;
        title: string;
        status: string;
        availability_status: string;
        track_inventory: boolean;
        stock_mode: string;
      }>
    >(
      `SELECT id, shop_id, title, status, availability_status, track_inventory, stock_mode
       FROM public.products
       WHERE id = $1::uuid AND shop_id = $2::uuid
       FOR UPDATE`,
      productId,
      shopId
    );

    const product = lockedProducts[0];
    if (!product) {
      throw new NotFoundError(`Product (${productId}) in authorized showroom`);
    }

    if (!product.track_inventory || product.stock_mode !== "standard") {
      throw new ConflictError(
        `Cannot adjust physical stock counts when stock mode is '${product.stock_mode}'. Switch this item to Standard Tracked Inventory first.`,
        [
          {
            field: "stockMode",
            code: "NON_TRACKED_STOCK_MODE",
            message: "Stock count mutations are disabled for non-tracked items.",
          },
        ]
      );
    }

    let branchRow: { id: string; name: string; status: string } | null = null;
    if (branchId) {
      const branches = await tx.$queryRawUnsafe<
        Array<{ id: string; name: string; status: string }>
      >(
        `SELECT id, name, status FROM public.shop_branches WHERE id = $1::uuid AND shop_id = $2::uuid`,
        branchId,
        shopId
      );
      branchRow = branches[0] ?? null;
      if (!branchRow) {
        throw new NotFoundError(`Showroom branch (${branchId}) in authorized showroom`);
      }
    }

    const existingRow = await lockAndFetchInventoryRowForLocation(tx, shopId, productId, branchId);

    const beforeOnHand = existingRow?.quantity_on_hand ?? 0;
    const beforeReserved = existingRow?.quantity_reserved ?? 0;

    let afterOnHand = beforeOnHand;
    let afterReserved = beforeReserved;
    let movementType: InventoryMovementType = "manual_adjustment";

    switch (input.action) {
      case "restock": {
        if (input.quantity <= 0) {
          throw new ValidationError("Restock quantity must be a positive integer.");
        }
        afterOnHand = beforeOnHand + input.quantity;
        movementType = "restock";
        break;
      }
      case "damage_loss": {
        if (input.quantity <= 0) {
          throw new ValidationError("Damage/loss quantity must be a positive integer.");
        }
        afterOnHand = beforeOnHand - input.quantity;
        movementType = "damage_loss";
        break;
      }
      case "manual_delta": {
        if (input.quantity === 0) {
          throw new ValidationError("Manual stock delta cannot be zero.");
        }
        afterOnHand = beforeOnHand + input.quantity;
        movementType = "manual_adjustment";
        break;
      }
      case "manual_set": {
        if (input.quantity < 0) {
          throw new ValidationError("Stock on hand cannot be set to a negative number.");
        }
        afterOnHand = input.quantity;
        movementType = "manual_adjustment";
        break;
      }
      case "reservation_hold": {
        if (input.quantity <= 0) {
          throw new ValidationError("Reservation hold quantity must be positive.");
        }
        afterReserved = beforeReserved + input.quantity;
        movementType = "reservation_hold";
        break;
      }
      case "reservation_release": {
        if (input.quantity <= 0) {
          throw new ValidationError("Reservation release quantity must be positive.");
        }
        afterReserved = beforeReserved - input.quantity;
        movementType = "reservation_release";
        break;
      }
    }

    if (branchRow && branchRow.status !== "active") {
      if (!existingRow || input.action === "restock" || afterOnHand > beforeOnHand) {
        throw new ConflictError(
          `Branch '${branchRow.name}' is inactive. New allocations or restocks are blocked; transfer remaining stock to an active branch instead.`,
          [
            {
              field: "branchId",
              code: "INACTIVE_BRANCH_FORBIDDEN",
              message: "Cannot allocate or restock inventory in an inactive branch.",
            },
          ]
        );
      }
    }

    if (afterOnHand < 0) {
      throw new ConflictError(
        `Insufficient stock on hand (${beforeOnHand}) for requested adjustment.`,
        [
          {
            field: "quantity",
            code: "INSUFFICIENT_STOCK",
            message: "On-hand stock cannot drop below zero.",
          },
        ]
      );
    }

    if (afterReserved < 0) {
      throw new ConflictError(
        `Cannot release ${input.quantity} reserved unit(s); only ${beforeReserved} reserved.`,
        [
          {
            field: "quantity",
            code: "INVALID_RESERVATION",
            message: "Reserved stock cannot become negative.",
          },
        ]
      );
    }

    if (afterReserved > afterOnHand) {
      throw new ConflictError(
        `Reserved quantity (${afterReserved}) cannot exceed physical stock on hand (${afterOnHand}).`,
        [
          {
            field: "quantity",
            code: "INSUFFICIENT_AVAILABLE_STOCK",
            message: "Insufficient unreserved units available.",
          },
        ]
      );
    }

    const nextThreshold =
      input.lowStockThreshold !== undefined
        ? input.lowStockThreshold
        : (existingRow?.low_stock_threshold ?? null);
    const nextBin =
      input.binLocation !== undefined
        ? (input.binLocation?.trim() || null)
        : (existingRow?.bin_location ?? null);

    let inventoryItemId: string;
    if (existingRow) {
      await tx.$executeRawUnsafe(
        `UPDATE public.product_inventory
         SET quantity_on_hand = $1,
             quantity_reserved = $2,
             low_stock_threshold = $3,
             bin_location = $4,
             updated_by = $5::uuid
         WHERE id = $6::uuid`,
        afterOnHand,
        afterReserved,
        nextThreshold,
        nextBin,
        actorId,
        existingRow.id
      );
      inventoryItemId = existingRow.id;
    } else {
      const inserted = await tx.$queryRawUnsafe<Array<{ id: string }>>(
        `INSERT INTO public.product_inventory (
           shop_id, product_id, branch_id, quantity_on_hand, quantity_reserved,
           low_stock_threshold, bin_location, updated_by
         ) VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7, $8::uuid)
         RETURNING id`,
        shopId,
        productId,
        branchId,
        afterOnHand,
        afterReserved,
        nextThreshold,
        nextBin,
        actorId
      );
      inventoryItemId = inserted[0].id;
    }

    const quantityDelta = afterOnHand - beforeOnHand;
    const reservedDelta = afterReserved - beforeReserved;
    const refCode = input.referenceCode?.trim() || null;

    const insertedMovements = await tx.$queryRawUnsafe<
      Array<{ id: string; created_at: Date }>
    >(
      `INSERT INTO public.inventory_movements (
         shop_id, product_id, inventory_item_id, branch_id, movement_type,
         quantity_delta, reserved_delta, before_on_hand, after_on_hand,
         before_reserved, after_reserved, reason, reference_code, actor_id
       ) VALUES (
         $1::uuid, $2::uuid, $3::uuid, $4::uuid, $5,
         $6, $7, $8, $9,
         $10, $11, $12, $13, $14::uuid
       ) RETURNING id, created_at`,
      shopId,
      productId,
      inventoryItemId,
      branchId,
      movementType,
      quantityDelta,
      reservedDelta,
      beforeOnHand,
      afterOnHand,
      beforeReserved,
      afterReserved,
      input.reason.trim(),
      refCode,
      actorId
    );

    const updatedItems = await fetchProductInventoryRows(tx, shopId, productId, policy);
    const updatedItem = updatedItems.find((i) => i.id === inventoryItemId)!;

    const summary = computeInventorySummary(
      {
        trackInventory: product.track_inventory,
        stockMode: product.stock_mode,
        availabilityStatus: product.availability_status,
      },
      updatedItems,
      policy
    );

    let nextAvailability = product.availability_status;
    if (
      policy.autoDeriveAvailabilityFromInventory &&
      summary.derivedAvailabilityStatus &&
      product.availability_status !== "unavailable"
    ) {
      nextAvailability = summary.derivedAvailabilityStatus;
      if (nextAvailability !== product.availability_status) {
        await tx.$executeRawUnsafe(
          `UPDATE public.products
           SET availability_status = $1,
               updated_by = $2::uuid
           WHERE id = $3::uuid AND shop_id = $4::uuid`,
          nextAvailability,
          actorId,
          productId,
          shopId
        );
      }
    }

    await tx.auditLog.create({
      data: {
        actorId,
        actorRole,
        action: `inventory.${movementType}`,
        entityType: "product_inventory",
        entityId: inventoryItemId,
        shopId,
        reason: input.reason.trim(),
        beforeState: {
          productId,
          branchId,
          onHand: beforeOnHand,
          reserved: beforeReserved,
        },
        afterState: {
          productId,
          branchId,
          onHand: afterOnHand,
          reserved: afterReserved,
          availabilityStatus: nextAvailability,
        },
      },
    });

    const movement: InventoryMovementDTO = {
      id: insertedMovements[0].id,
      shopId,
      productId,
      inventoryItemId,
      branchId,
      branchName: branchRow?.name ?? null,
      movementType,
      quantityDelta,
      reservedDelta,
      beforeOnHand,
      afterOnHand,
      beforeReserved,
      afterReserved,
      reason: input.reason.trim(),
      referenceCode: refCode,
      actorId,
      actorName: null,
      createdAt: insertedMovements[0].created_at.toISOString(),
    };

    return {
      item: updatedItem,
      movement,
      summary,
      availabilityStatus: nextAvailability,
    };
  });
}

export async function executeBranchInventoryTransfer(
  db: PrismaClient,
  params: {
    shopId: string;
    productId: string;
    actorId: string;
    actorRole: string;
    input: BranchTransferInput;
  }
): Promise<{
  items: ProductInventoryItemDTO[];
  movements: [InventoryMovementDTO, InventoryMovementDTO];
  summary: ProductInventorySummaryDTO;
  availabilityStatus: string;
}> {
  const { shopId, productId, actorId, actorRole, input } = params;
  const fromBranchId = input.fromBranchId ?? null;
  const toBranchId = input.toBranchId ?? null;

  if (fromBranchId === toBranchId) {
    throw new ValidationError("Source and destination inventory locations must be different.", [
      {
        field: "toBranchId",
        code: "SAME_LOCATION_TRANSFER",
        message: "Select a different destination branch or showroom pool.",
      },
    ]);
  }

  return db.$transaction(async (tx) => {
    const policy = await getCatalogueInventoryPolicy(tx);
    await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(hashtext($1))`, productId);

    const lockedProducts = await tx.$queryRawUnsafe<
      Array<{
        id: string;
        shop_id: string;
        availability_status: string;
        track_inventory: boolean;
        stock_mode: string;
      }>
    >(
      `SELECT id, shop_id, availability_status, track_inventory, stock_mode
       FROM public.products
       WHERE id = $1::uuid AND shop_id = $2::uuid
       FOR UPDATE`,
      productId,
      shopId
    );

    const product = lockedProducts[0];
    if (!product) {
      throw new NotFoundError(`Product (${productId}) in authorized showroom`);
    }

    if (!product.track_inventory || product.stock_mode !== "standard") {
      throw new ConflictError(
        `Cannot transfer physical inventory when stock mode is '${product.stock_mode}'.`,
        [
          {
            field: "stockMode",
            code: "NON_TRACKED_STOCK_MODE",
            message: "Transfers only apply to tracked physical inventory items.",
          },
        ]
      );
    }

    let fromBranchRow: { id: string; name: string; status: string } | null = null;
    if (fromBranchId) {
      const rows = await tx.$queryRawUnsafe<Array<{ id: string; name: string; status: string }>>(
        `SELECT id, name, status FROM public.shop_branches WHERE id = $1::uuid AND shop_id = $2::uuid`,
        fromBranchId,
        shopId
      );
      fromBranchRow = rows[0] ?? null;
      if (!fromBranchRow) {
        throw new NotFoundError(`Source branch (${fromBranchId}) in authorized showroom`);
      }
    }

    let toBranchRow: { id: string; name: string; status: string } | null = null;
    if (toBranchId) {
      const rows = await tx.$queryRawUnsafe<Array<{ id: string; name: string; status: string }>>(
        `SELECT id, name, status FROM public.shop_branches WHERE id = $1::uuid AND shop_id = $2::uuid`,
        toBranchId,
        shopId
      );
      toBranchRow = rows[0] ?? null;
      if (!toBranchRow) {
        throw new NotFoundError(`Destination branch (${toBranchId}) in authorized showroom`);
      }
      if (toBranchRow.status !== "active") {
        throw new ConflictError(
          `Destination branch '${toBranchRow.name}' is inactive and cannot receive transferred stock.`,
          [
            {
              field: "toBranchId",
              code: "INACTIVE_BRANCH_FORBIDDEN",
              message: "Transfers into an inactive branch are not permitted.",
            },
          ]
        );
      }
    }

    // Lock in deterministic location order to prevent deadlocks
    const srcSortKey = fromBranchId ?? "";
    const dstSortKey = toBranchId ?? "";
    let srcRow: RawInventoryRow | null;
    let dstRow: RawInventoryRow | null;

    if (srcSortKey < dstSortKey) {
      srcRow = await lockAndFetchInventoryRowForLocation(tx, shopId, productId, fromBranchId);
      dstRow = await lockAndFetchInventoryRowForLocation(tx, shopId, productId, toBranchId);
    } else {
      dstRow = await lockAndFetchInventoryRowForLocation(tx, shopId, productId, toBranchId);
      srcRow = await lockAndFetchInventoryRowForLocation(tx, shopId, productId, fromBranchId);
    }

    if (!srcRow) {
      throw new ConflictError("Source location has no recorded stock to transfer.", [
        {
          field: "fromBranchId",
          code: "INSUFFICIENT_AVAILABLE_STOCK",
          message: "No inventory found at source location.",
        },
      ]);
    }

    const srcBeforeOnHand = srcRow.quantity_on_hand;
    const srcBeforeReserved = srcRow.quantity_reserved;
    const srcAvailable = srcBeforeOnHand - srcBeforeReserved;

    if (srcAvailable < input.quantity) {
      throw new ConflictError(
        `Only ${srcAvailable} unreserved unit(s) available at source location; cannot transfer ${input.quantity}.`,
        [
          {
            field: "quantity",
            code: "INSUFFICIENT_AVAILABLE_STOCK",
            message: "Transfer quantity exceeds available unreserved stock at source location.",
          },
        ]
      );
    }

    const srcAfterOnHand = srcBeforeOnHand - input.quantity;
    await tx.$executeRawUnsafe(
      `UPDATE public.product_inventory
       SET quantity_on_hand = $1,
           updated_by = $2::uuid
       WHERE id = $3::uuid`,
      srcAfterOnHand,
      actorId,
      srcRow.id
    );

    const dstBeforeOnHand = dstRow?.quantity_on_hand ?? 0;
    const dstBeforeReserved = dstRow?.quantity_reserved ?? 0;
    const dstAfterOnHand = dstBeforeOnHand + input.quantity;
    let dstItemId: string;

    if (dstRow) {
      await tx.$executeRawUnsafe(
        `UPDATE public.product_inventory
         SET quantity_on_hand = $1,
             updated_by = $2::uuid
         WHERE id = $3::uuid`,
        dstAfterOnHand,
        actorId,
        dstRow.id
      );
      dstItemId = dstRow.id;
    } else {
      const inserted = await tx.$queryRawUnsafe<Array<{ id: string }>>(
        `INSERT INTO public.product_inventory (
           shop_id, product_id, branch_id, quantity_on_hand, quantity_reserved, updated_by
         ) VALUES ($1::uuid, $2::uuid, $3::uuid, $4, 0, $5::uuid)
         RETURNING id`,
        shopId,
        productId,
        toBranchId,
        dstAfterOnHand,
        actorId
      );
      dstItemId = inserted[0].id;
    }

    const transferRef = input.referenceCode?.trim() || `TRF-${randomUUID().slice(0, 8).toUpperCase()}`;
    const reasonText = input.reason.trim();

    const outMov = await tx.$queryRawUnsafe<Array<{ id: string; created_at: Date }>>(
      `INSERT INTO public.inventory_movements (
         shop_id, product_id, inventory_item_id, branch_id, movement_type,
         quantity_delta, reserved_delta, before_on_hand, after_on_hand,
         before_reserved, after_reserved, reason, reference_code, actor_id
       ) VALUES (
         $1::uuid, $2::uuid, $3::uuid, $4::uuid, 'branch_transfer_out',
         $5, 0, $6, $7, $8, $8, $9, $10, $11::uuid
       ) RETURNING id, created_at`,
      shopId,
      productId,
      srcRow.id,
      fromBranchId,
      -input.quantity,
      srcBeforeOnHand,
      srcAfterOnHand,
      srcBeforeReserved,
      reasonText,
      transferRef,
      actorId
    );

    const inMov = await tx.$queryRawUnsafe<Array<{ id: string; created_at: Date }>>(
      `INSERT INTO public.inventory_movements (
         shop_id, product_id, inventory_item_id, branch_id, movement_type,
         quantity_delta, reserved_delta, before_on_hand, after_on_hand,
         before_reserved, after_reserved, reason, reference_code, actor_id
       ) VALUES (
         $1::uuid, $2::uuid, $3::uuid, $4::uuid, 'branch_transfer_in',
         $5, 0, $6, $7, $8, $8, $9, $10, $11::uuid
       ) RETURNING id, created_at`,
      shopId,
      productId,
      dstItemId,
      toBranchId,
      input.quantity,
      dstBeforeOnHand,
      dstAfterOnHand,
      dstBeforeReserved,
      reasonText,
      transferRef,
      actorId
    );

    const updatedItems = await fetchProductInventoryRows(tx, shopId, productId, policy);
    const summary = computeInventorySummary(
      {
        trackInventory: product.track_inventory,
        stockMode: product.stock_mode,
        availabilityStatus: product.availability_status,
      },
      updatedItems,
      policy
    );

    let nextAvailability = product.availability_status;
    if (
      policy.autoDeriveAvailabilityFromInventory &&
      summary.derivedAvailabilityStatus &&
      product.availability_status !== "unavailable"
    ) {
      nextAvailability = summary.derivedAvailabilityStatus;
      if (nextAvailability !== product.availability_status) {
        await tx.$executeRawUnsafe(
          `UPDATE public.products
           SET availability_status = $1,
               updated_by = $2::uuid
           WHERE id = $3::uuid AND shop_id = $4::uuid`,
          nextAvailability,
          actorId,
          productId,
          shopId
        );
      }
    }

    await tx.auditLog.create({
      data: {
        actorId,
        actorRole,
        action: "inventory.branch_transfer",
        entityType: "product",
        entityId: productId,
        shopId,
        reason: reasonText,
        beforeState: {
          fromBranchId,
          fromOnHand: srcBeforeOnHand,
          toBranchId,
          toOnHand: dstBeforeOnHand,
        },
        afterState: {
          fromBranchId,
          fromOnHand: srcAfterOnHand,
          toBranchId,
          toOnHand: dstAfterOnHand,
          quantityTransferred: input.quantity,
          referenceCode: transferRef,
        },
      },
    });

    const outDto: InventoryMovementDTO = {
      id: outMov[0].id,
      shopId,
      productId,
      inventoryItemId: srcRow.id,
      branchId: fromBranchId,
      branchName: fromBranchRow?.name ?? null,
      movementType: "branch_transfer_out",
      quantityDelta: -input.quantity,
      reservedDelta: 0,
      beforeOnHand: srcBeforeOnHand,
      afterOnHand: srcAfterOnHand,
      beforeReserved: srcBeforeReserved,
      afterReserved: srcBeforeReserved,
      reason: reasonText,
      referenceCode: transferRef,
      actorId,
      actorName: null,
      createdAt: outMov[0].created_at.toISOString(),
    };

    const inDto: InventoryMovementDTO = {
      id: inMov[0].id,
      shopId,
      productId,
      inventoryItemId: dstItemId,
      branchId: toBranchId,
      branchName: toBranchRow?.name ?? null,
      movementType: "branch_transfer_in",
      quantityDelta: input.quantity,
      reservedDelta: 0,
      beforeOnHand: dstBeforeOnHand,
      afterOnHand: dstAfterOnHand,
      beforeReserved: dstBeforeReserved,
      afterReserved: dstBeforeReserved,
      reason: reasonText,
      referenceCode: transferRef,
      actorId,
      actorName: null,
      createdAt: inMov[0].created_at.toISOString(),
    };

    return {
      items: updatedItems,
      movements: [outDto, inDto],
      summary,
      availabilityStatus: nextAvailability,
    };
  });
}

