// =============================================================================
// AURIVON — MODULE 09B: FULFILMENT & HOME DELIVERY SERVER ACTIONS
// =============================================================================

"use server";

import "server-only";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { assertAuthenticatedUser, assertShopMember } from "@/lib/auth/action-auth";
import { assertPlatformPermission } from "@/lib/admin/permissions";
import {
  ValidationError,
  ForbiddenError,
  NotFoundError,
  AppError,
} from "@/lib/errors/app-error";
import { mapDatabaseError } from "@/lib/errors/db-error-mapper";
import type { ActionResponse } from "@/lib/types/action-response";
import { successResponse, errorResponse } from "@/lib/types/action-response";
import type {
  CustomerAddressDTO,
  DeliveryEligibilityResult,
  DeliveryZoneDTO,
  ShopDeliverySettingDTO,
  ShipmentDTO,
  ShippingCalculationResult,
  ThirdPartyPartnerStatusDTO,
} from "@/lib/fulfilment/types";
import {
  checkProductDeliveryPinSchema,
  customerAddressSchema,
  deliveryZoneInputSchema,
  updateCustomerAddressSchema,
  shopDeliverySettingSchema,
  createShipmentSchema,
  dispatchShipmentSchema,
  updateShipmentStatusSchema,
  verifyDeliveryPasscodeSchema,
} from "@/lib/fulfilment/schemas";
import { evaluateDeliveryEligibilityCore } from "@/lib/fulfilment/delivery-eligibility";
import {
  isPartnerConfiguredInEnvironment,
  listThirdPartyPartnerStatuses,
} from "@/lib/fulfilment/partners";
import {
  listCustomerAddresses,
  createCustomerAddress,
  updateCustomerAddress,
  deleteCustomerAddress,
  setDefaultCustomerAddress,
} from "@/lib/fulfilment/address-service";
import {
  calculateOrderShipping,
  serializeShopDeliverySettings,
} from "@/lib/fulfilment/shipping-calculator";
import {
  createShipmentForOrder,
  recordShipmentDispatch,
  recordShipmentEvent,
  verifyDeliveryPasscodeAndComplete,
  serializeShipment,
} from "@/lib/fulfilment/shipment-service";
import { getCourierAdapter } from "@/lib/fulfilment/courier/registry";

function handleActionError<T>(error: unknown): ActionResponse<T> {
  if (error instanceof AppError) {
    return errorResponse(error.code, error.message, error.issues);
  }
  const mapped = mapDatabaseError(error);
  return errorResponse(mapped.code, mapped.message, mapped.issues);
}

// -----------------------------------------------------------------------------
// 1. CUSTOMER DELIVERY ADDRESS ACTIONS
// -----------------------------------------------------------------------------

export async function listCustomerAddressesAction(): Promise<ActionResponse<CustomerAddressDTO[]>> {
  try {
    const session = await assertAuthenticatedUser();
    const addresses = await listCustomerAddresses(session.user.id);
    return successResponse(addresses);
  } catch (err: unknown) {
    logger.error("listCustomerAddressesAction failed", { error: String(err) });
    return handleActionError(err);
  }
}

export async function createCustomerAddressAction(
  rawInput: unknown
): Promise<ActionResponse<CustomerAddressDTO>> {
  try {
    const session = await assertAuthenticatedUser();
    const input = customerAddressSchema.parse(rawInput);
    const address = await createCustomerAddress(session.user.id, input);
    return successResponse(address);
  } catch (err: unknown) {
    logger.error("createCustomerAddressAction failed", { error: String(err) });
    return handleActionError(err);
  }
}

export async function updateCustomerAddressAction(
  addressId: string,
  rawInput: unknown
): Promise<ActionResponse<CustomerAddressDTO>> {
  try {
    const session = await assertAuthenticatedUser();
    const input = updateCustomerAddressSchema.parse(rawInput);
    const updated = await updateCustomerAddress(session.user.id, addressId, input);
    return successResponse(updated);
  } catch (err: unknown) {
    logger.error("updateCustomerAddressAction failed", { error: String(err) });
    return handleActionError(err);
  }
}

export async function deleteCustomerAddressAction(
  addressId: string
): Promise<ActionResponse<{ success: boolean }>> {
  try {
    const session = await assertAuthenticatedUser();
    await deleteCustomerAddress(session.user.id, addressId);
    return successResponse({ success: true });
  } catch (err: unknown) {
    logger.error("deleteCustomerAddressAction failed", { error: String(err) });
    return handleActionError(err);
  }
}

export async function setDefaultCustomerAddressAction(
  addressId: string
): Promise<ActionResponse<CustomerAddressDTO>> {
  try {
    const session = await assertAuthenticatedUser();
    const updated = await setDefaultCustomerAddress(session.user.id, addressId);
    return successResponse(updated);
  } catch (err: unknown) {
    logger.error("setDefaultCustomerAddressAction failed", { error: String(err) });
    return handleActionError(err);
  }
}

// -----------------------------------------------------------------------------
// 2. SHOWROOM DELIVERY CONFIGURATION ACTIONS
// -----------------------------------------------------------------------------

async function assertAuthorizedFulfilmentMember(
  shopId: string,
  userId: string,
  requiredPermissionCodes: string[],
  errorMessage: string
) {
  const membership = await db.shopMembership.findFirst({
    where: {
      shopId,
      userId,
      status: "active",
      revokedAt: null,
    },
    include: {
      permissions: {
        include: { permission: true },
      },
    },
  });

  if (!membership) {
    throw new ForbiddenError(errorMessage);
  }

  const isElevatedRole = membership.role === "owner" || membership.role === "manager";
  const hasExplicitPerm = membership.permissions.some((row) =>
    requiredPermissionCodes.includes(row.permission.code)
  );

  if (!isElevatedRole && !hasExplicitPerm) {
    throw new ForbiddenError(errorMessage);
  }

  return membership;
}

export async function getShopDeliverySettingsAction(
  shopId: string
): Promise<ActionResponse<ShopDeliverySettingDTO | null>> {
  try {
    await assertShopMember(shopId);
    const settings = await db.shopDeliverySetting.findUnique({
      where: { shopId },
    });
    if (!settings) {
      return successResponse(null);
    }
    return successResponse(serializeShopDeliverySettings(settings));
  } catch (err: unknown) {
    logger.error("getShopDeliverySettingsAction failed", { error: String(err) });
    return handleActionError(err);
  }
}

export async function updateShopDeliverySettingsAction(
  rawInput: unknown
): Promise<ActionResponse<ShopDeliverySettingDTO>> {
  try {
    const session = await assertAuthenticatedUser();
    const input = shopDeliverySettingSchema.parse(rawInput);

    // Verify user is owner/manager or holds delegated branch/order management permission
    await assertAuthorizedFulfilmentMember(
      input.shopId,
      session.user.id,
      ["branch.manage", "branches.manage", "orders.manage"],
      "Only showroom owners, managers, or authorized operations staff can modify delivery settings."
    );

    const upserted = await db.$transaction(async (tx) => {
      // Also update shop.deliveryEnabled flag
      await tx.shop.update({
        where: { id: input.shopId },
        data: { deliveryEnabled: input.isEnabled },
      });

      return tx.shopDeliverySetting.upsert({
        where: { shopId: input.shopId },
        create: {
          shopId: input.shopId,
          isEnabled: input.isEnabled,
          rateType: input.rateType,
          baseCharge: input.baseCharge !== undefined ? input.baseCharge : null,
          freeShippingThreshold:
            input.freeShippingThreshold !== undefined ? input.freeShippingThreshold : null,
          serviceablePincodes: input.serviceablePincodes,
          allowAllPincodes: input.allowAllPincodes,
          handlingDays: input.handlingDays,
          courierPartner: input.courierPartner,
          city: input.city,
          originPincode: input.originPincode ?? null,
          sameDayEnabled: input.sameDayEnabled,
          sameDayCutoffTime: input.sameDayCutoffTime ?? "16:00",
          sameDayFee: input.sameDayFee !== undefined ? input.sameDayFee : null,
          sameDayFreeThreshold:
            input.sameDayFreeThreshold !== undefined ? input.sameDayFreeThreshold : null,
          sameDayPrepMinutes: input.sameDayPrepMinutes,
          maxDeliveryDistanceKm:
            input.maxDeliveryDistanceKm !== undefined ? input.maxDeliveryDistanceKm : null,
          sameDayPincodes: input.sameDayPincodes,
          deliverySuspended: input.deliverySuspended,
          suspensionReason: input.suspensionReason ?? null,
        },
        update: {
          isEnabled: input.isEnabled,
          rateType: input.rateType,
          baseCharge: input.baseCharge !== undefined ? input.baseCharge : null,
          freeShippingThreshold:
            input.freeShippingThreshold !== undefined ? input.freeShippingThreshold : null,
          serviceablePincodes: input.serviceablePincodes,
          allowAllPincodes: input.allowAllPincodes,
          handlingDays: input.handlingDays,
          courierPartner: input.courierPartner,
          city: input.city,
          originPincode: input.originPincode ?? null,
          sameDayEnabled: input.sameDayEnabled,
          sameDayCutoffTime: input.sameDayCutoffTime ?? "16:00",
          sameDayFee: input.sameDayFee !== undefined ? input.sameDayFee : null,
          sameDayFreeThreshold:
            input.sameDayFreeThreshold !== undefined ? input.sameDayFreeThreshold : null,
          sameDayPrepMinutes: input.sameDayPrepMinutes,
          maxDeliveryDistanceKm:
            input.maxDeliveryDistanceKm !== undefined ? input.maxDeliveryDistanceKm : null,
          sameDayPincodes: input.sameDayPincodes,
          deliverySuspended: input.deliverySuspended,
          suspensionReason: input.suspensionReason ?? null,
        },
      });
    });

    return successResponse(serializeShopDeliverySettings(upserted));
  } catch (err: unknown) {
    logger.error("updateShopDeliverySettingsAction failed", { error: String(err) });
    return handleActionError(err);
  }
}

// -----------------------------------------------------------------------------
// 3. SHIPPING CALCULATION & SERVICEABILITY ACTION
// -----------------------------------------------------------------------------

export async function checkDeliveryServiceabilityAction(params: {
  shopId: string;
  destinationPincode: string;
  orderSubtotal: number;
}): Promise<ActionResponse<ShippingCalculationResult>> {
  try {
    const result = await calculateOrderShipping({
      shopId: params.shopId,
      destinationPincode: params.destinationPincode,
      orderSubtotal: params.orderSubtotal,
    });
    return successResponse(result);
  } catch (err: unknown) {
    logger.error("checkDeliveryServiceabilityAction failed", { error: String(err) });
    return handleActionError(err);
  }
}

// -----------------------------------------------------------------------------
// 4. SELLER SHIPMENT CREATION & DISPATCH ACTIONS
// -----------------------------------------------------------------------------

export async function createShipmentAction(
  rawInput: unknown
): Promise<ActionResponse<ShipmentDTO>> {
  try {
    const session = await assertAuthenticatedUser();
    const input = createShipmentSchema.parse(rawInput);

    await assertAuthorizedFulfilmentMember(
      input.shopId,
      session.user.id,
      ["orders.manage", "orders.update_status"],
      "Showroom order fulfilment permissions are required to create shipments."
    );

    const shipment = await createShipmentForOrder({
      orderId: input.orderId,
      shopId: input.shopId,
      courierProvider: input.courierProvider,
      serviceType: input.serviceType,
      awbNumber: input.awbNumber,
      trackingUrl: input.trackingUrl,
      shippingLabelUrl: input.shippingLabelUrl,
      estimatedDelivery: input.estimatedDelivery ? new Date(input.estimatedDelivery) : null,
      actorUserId: session.user.id,
    });

    return successResponse(shipment);
  } catch (err: unknown) {
    logger.error("createShipmentAction failed", { error: String(err) });
    return handleActionError(err);
  }
}

export async function dispatchShipmentAction(
  rawInput: unknown
): Promise<ActionResponse<ShipmentDTO>> {
  try {
    const session = await assertAuthenticatedUser();
    const input = dispatchShipmentSchema.parse(rawInput);

    await assertAuthorizedFulfilmentMember(
      input.shopId,
      session.user.id,
      ["orders.manage", "orders.update_status"],
      "Showroom order fulfilment permissions are required to create shipments."
    );

    const shipment = await recordShipmentDispatch({
      shipmentId: input.shipmentId,
      shopId: input.shopId,
      awbNumber: input.awbNumber,
      trackingUrl: input.trackingUrl,
      courierProvider: input.courierProvider,
      dispatchNotes: input.dispatchNotes,
      actorUserId: session.user.id,
    });

    return successResponse(shipment);
  } catch (err: unknown) {
    logger.error("dispatchShipmentAction failed", { error: String(err) });
    return handleActionError(err);
  }
}

export async function updateShipmentStatusAction(
  rawInput: unknown
): Promise<ActionResponse<ShipmentDTO>> {
  try {
    const session = await assertAuthenticatedUser();
    const input = updateShipmentStatusSchema.parse(rawInput);

    const shipment = await db.shipment.findUnique({
      where: { id: input.shipmentId },
    });

    if (!shipment) {
      throw new NotFoundError("Shipment not found.");
    }

    await assertAuthorizedFulfilmentMember(
      shipment.shopId,
      session.user.id,
      ["orders.manage", "orders.update_status"],
      "Not authorized to update shipment status for this showroom."
    );

    const updated = await recordShipmentEvent({
      shipmentId: input.shipmentId,
      eventCode: input.status,
      eventStatus: input.status,
      location: input.location,
      description: input.description,
      source: "seller_manual",
      failureReason: input.failureReason,
      recipientSignature: input.recipientSignature,
    });

    return successResponse(updated);
  } catch (err: unknown) {
    logger.error("updateShipmentStatusAction failed", { error: String(err) });
    return handleActionError(err);
  }
}

export async function verifyDeliveryPasscodeAction(
  rawInput: unknown
): Promise<ActionResponse<ShipmentDTO>> {
  try {
    const session = await assertAuthenticatedUser();
    const input = verifyDeliveryPasscodeSchema.parse(rawInput);

    const shipment = await db.shipment.findUnique({
      where: { id: input.shipmentId },
    });

    if (!shipment) {
      throw new NotFoundError("Shipment not found.");
    }

    await assertAuthorizedFulfilmentMember(
      shipment.shopId,
      session.user.id,
      ["orders.manage", "orders.update_status", "orders.record_collection"],
      "Not authorized to verify delivery passcodes for this showroom."
    );

    const completed = await verifyDeliveryPasscodeAndComplete({
      orderId: input.orderId,
      shipmentId: input.shipmentId,
      passcode: input.passcode,
      recipientSignature: input.recipientSignature,
      actorUserId: session.user.id,
      actorRole: "seller",
    });

    return successResponse(completed);
  } catch (err: unknown) {
    logger.error("verifyDeliveryPasscodeAction failed", { error: String(err) });
    return handleActionError(err);
  }
}

export async function getShipmentTrackingAction(
  shipmentId: string
): Promise<ActionResponse<ShipmentDTO>> {
  try {
    const session = await assertAuthenticatedUser();
    const shipment = await db.shipment.findUnique({
      where: { id: shipmentId },
      include: {
        order: true,
        events: {
          orderBy: { occurredAt: "asc" },
        },
      },
    });

    if (!shipment) {
      throw new NotFoundError("Shipment not found.");
    }

    // Must be either customer who placed order, showroom staff, or platform admin
    const isCustomer = shipment.order.customerId === session.user.id;
    if (!isCustomer) {
      const membership = await db.shopMembership.findFirst({
        where: {
          shopId: shipment.shopId,
          userId: session.user.id,
          status: "active",
          revokedAt: null,
        },
      });
      if (!membership) {
        await assertPlatformPermission("orders.read");
      }
    }

    return successResponse(serializeShipment(shipment));
  } catch (err: unknown) {
    logger.error("getShipmentTrackingAction failed", { error: String(err) });
    return handleActionError(err);
  }
}

// -----------------------------------------------------------------------------
// 5. ADMIN FULFILMENT GOVERNANCE ACTIONS
// -----------------------------------------------------------------------------

export async function listAdminShipmentsAction(filters?: {
  shopId?: string;
  status?: string;
}): Promise<ActionResponse<ShipmentDTO[]>> {
  try {
    const session = await assertAuthenticatedUser();
    await assertPlatformPermission("orders.read");

    const where: any = {};
    if (filters?.shopId) where.shopId = filters.shopId;
    if (filters?.status) where.status = filters.status;

    const shipments = await db.shipment.findMany({
      where,
      include: {
        order: {
          select: {
            orderNumber: true,
            customerName: true,
            totalAmount: true,
          },
        },
        events: {
          orderBy: { occurredAt: "desc" },
          take: 3,
        },
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    });

    return successResponse(shipments.map(serializeShipment));
  } catch (err: unknown) {
    logger.error("listAdminShipmentsAction failed", { error: String(err) });
    return handleActionError(err);
  }
}

export async function adminOverrideShipmentStatusAction(params: {
  shipmentId: string;
  status: any;
  reason: string;
}): Promise<ActionResponse<ShipmentDTO>> {
  try {
    const session = await assertAuthenticatedUser();
    await assertPlatformPermission("orders.manage");

    const updated = await recordShipmentEvent({
      shipmentId: params.shipmentId,
      eventCode: params.status,
      eventStatus: params.status,
      description: `Admin Override: ${params.reason}`,
      source: "admin_override",
    });

    return successResponse(updated);
  } catch (err: unknown) {
    logger.error("adminOverrideShipmentStatusAction failed", { error: String(err) });
    return handleActionError(err);
  }
}

// -----------------------------------------------------------------------------
// 6. MODULE 15: SAME-DAY PIN CHECKER, NAGPUR ZONES & PARTNER DIAGNOSTICS
// -----------------------------------------------------------------------------

export async function checkProductPinDeliveryAction(
  rawInput: unknown
): Promise<ActionResponse<DeliveryEligibilityResult>> {
  try {
    const input = checkProductDeliveryPinSchema.parse(rawInput);
    const product = await db.product.findUnique({
      where: { id: input.productId },
      include: {
        pricingProfile: { select: { manualSellingPrice: true } },
        priceSnapshots: { where: { isCurrent: true }, take: 1, select: { estimatedTotal: true } },
        inventoryItems: { select: { quantityOnHand: true, quantityReserved: true } },
        shop: {
          include: {
            deliverySettings: true,
          },
        },
      },
    });

    if (!product || product.shop.verificationStatus !== "verified" || product.shop.sellingStatus !== "active") {
      throw new NotFoundError("Product not found.");
    }

    const activeZones = await db.deliveryZone.findMany({
      where: { isActive: true },
    });

    const snapTotal = product.priceSnapshots[0]?.estimatedTotal
      ? Number(product.priceSnapshots[0].estimatedTotal)
      : product.fixedPriceInr
        ? Number(product.fixedPriceInr)
        : product.pricingProfile?.manualSellingPrice
          ? Number(product.pricingProfile.manualSellingPrice)
          : null;
    const subtotal = snapTotal !== null ? snapTotal * input.quantity : null;
    const inStock =
      product.stockMode !== "standard"
        ? true
        : product.inventoryItems.some((row) => row.quantityOnHand - row.quantityReserved >= input.quantity);

    const serializedSettings = product.shop.deliverySettings
      ? serializeShopDeliverySettings(product.shop.deliverySettings)
      : null;

    const result = evaluateDeliveryEligibilityCore({
      product: {
        status: product.status,
        availabilityStatus: product.availabilityStatus,
        stockMode: product.stockMode,
        fulfilmentOptions: product.fulfilmentOptions,
        sameDayEligible: product.sameDayEligible,
        prepTimeMinutes: product.prepTimeMinutes,
        deliveryLeadDays: product.deliveryLeadDays,
        purchaseMode: product.purchaseMode,
        inStock,
      },
      shop: {
        displayName: product.shop.displayName,
        deliveryEnabled: product.shop.deliveryEnabled,
        deliveryMinOrderValue: product.shop.deliveryMinOrderValue
          ? Number(product.shop.deliveryMinOrderValue)
          : null,
        deliveryMaxOrderValue: product.shop.deliveryMaxOrderValue
          ? Number(product.shop.deliveryMaxOrderValue)
          : null,
      },
      shopSettings: serializedSettings,
      destinationPincode: input.destinationPincode,
      orderSubtotal: subtotal,
      zones: activeZones.map((z) => ({
        zoneName: z.zoneName,
        pincodes: Array.isArray(z.pincodes) ? (z.pincodes as string[]) : [],
        sameDaySupported: z.sameDaySupported,
        isActive: z.isActive,
      })),
      partnerConfigured: serializedSettings?.courierPartner
        ? isPartnerConfiguredInEnvironment(serializedSettings.courierPartner)
        : true,
    });

    return successResponse(result);
  } catch (err: unknown) {
    logger.error("checkProductPinDeliveryAction failed", { error: String(err) });
    return handleActionError(err);
  }
}

export async function listDeliveryZonesAction(): Promise<ActionResponse<DeliveryZoneDTO[]>> {
  try {
    const zones = await db.deliveryZone.findMany({
      orderBy: [{ city: "asc" }, { zoneName: "asc" }],
    });
    return successResponse(
      zones.map((z) => ({
        id: z.id,
        city: z.city,
        zoneName: z.zoneName,
        zoneCode: z.zoneCode,
        pincodes: Array.isArray(z.pincodes) ? (z.pincodes as string[]) : [],
        sameDaySupported: z.sameDaySupported,
        isActive: z.isActive,
        maxRadiusKm: z.maxRadiusKm ? Number(z.maxRadiusKm) : null,
        notes: z.notes,
        createdAt: z.createdAt.toISOString(),
        updatedAt: z.updatedAt.toISOString(),
      }))
    );
  } catch (err: unknown) {
    logger.error("listDeliveryZonesAction failed", { error: String(err) });
    return handleActionError(err);
  }
}

export async function upsertDeliveryZoneAction(
  rawInput: unknown
): Promise<ActionResponse<DeliveryZoneDTO>> {
  try {
    await assertPlatformPermission("orders.manage");
    const input = deliveryZoneInputSchema.parse(rawInput);

    const saved = input.id
      ? await db.deliveryZone.update({
          where: { id: input.id },
          data: {
            city: input.city,
            zoneName: input.zoneName,
            zoneCode: input.zoneCode,
            pincodes: input.pincodes,
            sameDaySupported: input.sameDaySupported,
            isActive: input.isActive,
            maxRadiusKm: input.maxRadiusKm ?? null,
            notes: input.notes ?? null,
          },
        })
      : await db.deliveryZone.upsert({
          where: { zoneCode: input.zoneCode },
          create: {
            city: input.city,
            zoneName: input.zoneName,
            zoneCode: input.zoneCode,
            pincodes: input.pincodes,
            sameDaySupported: input.sameDaySupported,
            isActive: input.isActive,
            maxRadiusKm: input.maxRadiusKm ?? null,
            notes: input.notes ?? null,
          },
          update: {
            city: input.city,
            zoneName: input.zoneName,
            pincodes: input.pincodes,
            sameDaySupported: input.sameDaySupported,
            isActive: input.isActive,
            maxRadiusKm: input.maxRadiusKm ?? null,
            notes: input.notes ?? null,
          },
        });

    return successResponse({
      id: saved.id,
      city: saved.city,
      zoneName: saved.zoneName,
      zoneCode: saved.zoneCode,
      pincodes: Array.isArray(saved.pincodes) ? (saved.pincodes as string[]) : [],
      sameDaySupported: saved.sameDaySupported,
      isActive: saved.isActive,
      maxRadiusKm: saved.maxRadiusKm ? Number(saved.maxRadiusKm) : null,
      notes: saved.notes,
      createdAt: saved.createdAt.toISOString(),
      updatedAt: saved.updatedAt.toISOString(),
    });
  } catch (err: unknown) {
    logger.error("upsertDeliveryZoneAction failed", { error: String(err) });
    return handleActionError(err);
  }
}

export async function listThirdPartyPartnerStatusesAction(): Promise<
  ActionResponse<ThirdPartyPartnerStatusDTO[]>
> {
  try {
    await assertAuthenticatedUser();
    return successResponse(listThirdPartyPartnerStatuses());
  } catch (err: unknown) {
    logger.error("listThirdPartyPartnerStatusesAction failed", { error: String(err) });
    return handleActionError(err);
  }
}
