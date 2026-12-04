// =============================================================================
// AURIVON — MODULE 09: ORDER, CHECKOUT & FULFILMENT SERVER ACTIONS
// =============================================================================

"use server";

import "server-only";
import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { assertAuthenticatedUser } from "@/lib/auth/action-auth";
import { assertPlatformPermission } from "@/lib/admin/permissions";
import {
  ValidationError,
  ForbiddenError,
  NotFoundError,
  ConflictError,
  AppError,
} from "@/lib/errors/app-error";
import { mapDatabaseError } from "@/lib/errors/db-error-mapper";
import {
  dispatchMarketplaceNotification,
  dispatchShopStaffNotification,
} from "@/lib/notifications/service";
import type { ActionResponse } from "@/lib/types/action-response";
import { successResponse, errorResponse } from "@/lib/types/action-response";
import type {
  CheckoutProductItemDTO,
  OrderDTO,
  OrderStatus,
  PaymentStatus,
  FulfilmentType,
  PaymentProvider,
  DisputeDTO,
} from "@/lib/orders/types";
import {
  normalizeFulfilmentOption,
  normalizePurchaseMode,
  resolveProductPurchasePolicy,
} from "@/lib/catalogue/purchasing";
import { extractPublicPriceSummary } from "@/lib/pricing/recalculation-service";
import { PLACEHOLDER_JEWELLERY_IMAGE } from "@/lib/catalogue/formatters";
import { sanitizePublicMediaUrl } from "@/lib/media/url";
import {
  checkoutProductSchema,
  checkoutMultiVendorSchema,
  convertQuotationToOrderSchema,
  orderStatusTransitionSchema,
  completeOrderCollectionSchema,
  requestCancellationSchema,
  openOrderDisputeSchema,
  adminCancellationReviewSchema,
  adminDisputeResolveSchema,
} from "@/lib/orders/schemas";
import { validateOrderStateTransition } from "@/lib/orders/state-machine";
import { calculateOrderShipping } from "@/lib/fulfilment/shipping-calculator";
import { trackTrustedServerAnalyticsEvent } from "@/lib/analytics/events";
import { getPaymentGatewayPosture } from "@/lib/payments/config";
import type { Prisma } from "@prisma/client";

// -----------------------------------------------------------------------------
// HELPER: STANDARDIZED ACTION ERROR HANDLER
// -----------------------------------------------------------------------------
function handleActionError<T>(error: unknown): ActionResponse<T> {
  if (error instanceof AppError) {
    return errorResponse(error.code, error.message, error.issues);
  }
  const mapped = mapDatabaseError(error);
  return errorResponse(mapped.code, mapped.message, mapped.issues);
}

// -----------------------------------------------------------------------------
// HELPER: ASSERT SHOP MEMBER WITH PERMISSION
// -----------------------------------------------------------------------------
async function assertShopOrderStaff(
  shopId: string,
  mode: "read" | "write" | "collect" = "read"
) {
  const session = await assertAuthenticatedUser();

  // Check active unrevoked shop membership + delegated permissions
  const membership = await db.shopMembership.findFirst({
    where: {
      shopId,
      userId: session.user.id,
      status: "active",
      revokedAt: null,
    },
    include: {
      permissions: {
        include: {
          permission: true,
        },
      },
    },
  });

  if (!membership) {
    throw new ForbiddenError("You are not an authorized member of this showroom.");
  }

  const isElevatedRole = membership.role === "owner" || membership.role === "manager";
  if (!isElevatedRole) {
    const granted = new Set(membership.permissions.map((p) => p.permission.code));
    const allowedCodes =
      mode === "collect"
        ? ["orders.record_collection", "orders.manage", "orders.update_status"]
        : mode === "write"
        ? ["orders.manage", "orders.update_status"]
        : ["orders.read", "orders.manage", "orders.update_status", "orders.record_collection"];
    if (!allowedCodes.some((c) => granted.has(c))) {
      throw new ForbiddenError("Your showroom role lacks the required order operation permission.");
    }
  }

  return { session, membership };
}

// -----------------------------------------------------------------------------
// HELPER: SERIALIZE ORDER
// -----------------------------------------------------------------------------
function serializeOrder(order: any, isSellerOrAdmin: boolean): OrderDTO {
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    orderGroupId: order.orderGroupId,
    customerId: order.customerId,
    shopId: order.shopId,
    shopName: order.shop?.displayName || "Showroom",
    shopSlug: order.shop?.slug || "",
    quotationId: order.quotationId,
    customRequestId: order.customRequestId,
    status: order.status as OrderStatus,
    currency: order.currency,
    subtotalAmount: Number(order.subtotalAmount),
    taxAmount: Number(order.taxAmount),
    discountAmount: Number(order.discountAmount),
    shippingAmount: Number(order.shippingAmount || 0),
    totalAmount: Number(order.totalAmount),
    paymentStatus: order.paymentStatus as PaymentStatus,
    fulfilmentType: order.fulfilmentType as FulfilmentType,
    branchId: order.branchId,
    branchName: order.branch?.name || null,
    branchAddress: order.branch?.address || null,
    customerName: order.customerName,
    customerEmail: order.customerEmail,
    customerPhone: order.customerPhone,
    customerNotes: order.customerNotes,
    sellerNotes: isSellerOrAdmin ? order.sellerNotes : undefined,
    cancellationReason: order.cancellationReason,
    cancelledAt: order.cancelledAt?.toISOString() || null,
    collectionPassCode: order.collectionPassCode,
    collectedAt: order.collectedAt?.toISOString() || null,
    version: order.version,
    createdAt: order.createdAt.toISOString(),
    updatedAt: order.updatedAt.toISOString(),
    items: (order.items || []).map((item: any) => ({
      id: item.id,
      orderId: item.orderId,
      shopId: item.shopId,
      productId: item.productId,
      priceSnapshotId: item.priceSnapshotId,
      productName: item.productName,
      sku: item.sku,
      metalType: item.metalType,
      purityCode: item.purityCode,
      netWeightGrams: item.netWeightGrams ? Number(item.netWeightGrams) : null,
      grossWeightGrams: item.grossWeightGrams ? Number(item.grossWeightGrams) : null,
      selectedAttributes: (item.selectedAttributes as Record<string, unknown>) || {},
      priceBreakdown: (item.priceBreakdown as Record<string, unknown>) || {},
      unitPrice: Number(item.unitPrice),
      quantity: item.quantity,
      totalPrice: Number(item.totalPrice),
      createdAt: item.createdAt.toISOString(),
    })),
    statusHistory: order.statusHistory?.map((h: any) => ({
      id: h.id,
      orderId: h.orderId,
      fromStatus: h.fromStatus,
      toStatus: h.toStatus,
      actorId: h.actorId,
      actorName: h.actor?.displayName || null,
      actorRole: h.actorRole,
      reason: h.reason,
      metadata: (h.metadata as Record<string, unknown>) || {},
      createdAt: h.createdAt.toISOString(),
    })),
    payments: order.payments?.map((p: any) => ({
      id: p.id,
      orderId: p.orderId,
      shopId: p.shopId,
      customerId: p.customerId,
      paymentReference: p.paymentReference,
      amount: Number(p.amount),
      currency: p.currency,
      provider: p.provider as PaymentProvider,
      providerOrderId: p.providerOrderId,
      providerPaymentId: p.providerPaymentId,
      status: p.status,
      capturedAt: p.capturedAt?.toISOString() || null,
      createdAt: p.createdAt.toISOString(),
    })),
    cancellationRequests: order.cancellationRequests?.map((r: any) => ({
      id: r.id,
      orderId: r.orderId,
      shopId: r.shopId,
      requestedByUserId: r.requestedByUserId,
      requesterName: r.requester?.displayName || null,
      requesterRole: r.requesterRole,
      reasonCategory: r.reasonCategory,
      reasonDetails: r.reasonDetails,
      status: r.status,
      reviewedByAdminId: r.reviewedByAdminId,
      adminNotes: r.adminNotes,
      reviewedAt: r.reviewedAt?.toISOString() || null,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    })),
    refundRequests: order.refundRequests?.map((rf: any) => ({
      id: rf.id,
      orderId: rf.orderId,
      paymentId: rf.paymentId,
      shopId: rf.shopId,
      requestedByUserId: rf.requestedByUserId,
      requesterName: rf.requester?.displayName || null,
      amount: Number(rf.amount),
      reason: rf.reason,
      status: rf.status,
      reviewedByAdminId: rf.reviewedByAdminId,
      adminNotes: rf.adminNotes,
      reviewedAt: rf.reviewedAt?.toISOString() || null,
      createdAt: rf.createdAt.toISOString(),
      updatedAt: rf.updatedAt.toISOString(),
    })),
    disputes: order.disputes?.map((d: any) => ({
      id: d.id,
      orderId: d.orderId,
      shopId: d.shopId,
      openedByUserId: d.openedByUserId,
      openerName: d.opener?.displayName || null,
      initiatorRole: d.initiatorRole,
      disputeCategory: d.disputeCategory,
      claimDetails: d.claimDetails,
      evidenceUrls: Array.isArray(d.evidenceUrls) ? (d.evidenceUrls as string[]) : [],
      status: d.status,
      assignedAdminId: d.assignedAdminId,
      assignedAdminName: d.assignedAdmin?.displayName || null,
      resolutionNotes: d.resolutionNotes,
      resolvedAt: d.resolvedAt?.toISOString() || null,
      createdAt: d.createdAt.toISOString(),
      updatedAt: d.updatedAt.toISOString(),
    })),
    deliveryDetails: order.deliveryDetails
      ? {
          id: order.deliveryDetails.id,
          orderId: order.deliveryDetails.orderId,
          customerAddressId: order.deliveryDetails.customerAddressId,
          recipientName: order.deliveryDetails.recipientName,
          phone: order.deliveryDetails.phone,
          alternatePhone: order.deliveryDetails.alternatePhone,
          addressLine1: order.deliveryDetails.addressLine1,
          addressLine2: order.deliveryDetails.addressLine2,
          landmark: order.deliveryDetails.landmark,
          city: order.deliveryDetails.city,
          district: order.deliveryDetails.district,
          state: order.deliveryDetails.state,
          postalCode: order.deliveryDetails.postalCode,
          country: order.deliveryDetails.country,
          shippingCharge: Number(order.deliveryDetails.shippingCharge),
          estimatedDeliveryDate: order.deliveryDetails.estimatedDeliveryDate?.toISOString() || null,
          specialInstructions: order.deliveryDetails.specialInstructions,
          createdAt: order.deliveryDetails.createdAt.toISOString(),
          updatedAt: order.deliveryDetails.updatedAt.toISOString(),
        }
      : null,
    shipments: (order.shipments || []).map((s: any) => ({
      id: s.id,
      orderId: s.orderId,
      shopId: s.shopId,
      shipmentNumber: s.shipmentNumber,
      courierProvider: s.courierProvider,
      serviceType: s.serviceType,
      awbNumber: s.awbNumber,
      trackingUrl: s.trackingUrl,
      shippingLabelUrl: s.shippingLabelUrl,
      status: s.status,
      dispatchDate: s.dispatchDate?.toISOString() || null,
      estimatedDelivery: s.estimatedDelivery?.toISOString() || null,
      deliveredAt: s.deliveredAt?.toISOString() || null,
      deliveryPasscode: isSellerOrAdmin || order.status === "out_for_delivery" ? s.deliveryPasscode : null,
      deliveryPasscodeVerifiedAt: s.deliveryPasscodeVerifiedAt?.toISOString() || null,
      recipientSignature: s.recipientSignature,
      weightGrams: s.weightGrams ? Number(s.weightGrams) : null,
      failureReason: s.failureReason,
      metadata: (s.metadata as Record<string, unknown>) || {},
      createdAt: s.createdAt.toISOString(),
      updatedAt: s.updatedAt.toISOString(),
      events: (s.events || []).map((e: any) => ({
        id: e.id,
        shipmentId: e.shipmentId,
        eventCode: e.eventCode,
        eventStatus: e.eventStatus,
        location: e.location,
        description: e.description,
        occurredAt: e.occurredAt.toISOString(),
        source: e.source,
        rawPayload: (e.rawPayload as Record<string, unknown>) || {},
        createdAt: e.createdAt.toISOString(),
      })),
    })),
  };
}

const BLOCKED_DIRECT_CHECKOUT_AVAILABILITY = new Set([
  "out_of_stock",
  "unavailable",
  "reserved",
  "made_to_order",
  "custom_order",
  "on_enquiry",
]);

const BLOCKED_DIRECT_CHECKOUT_STOCK_MODE = new Set([
  "made_to_order",
  "custom_order",
  "on_enquiry",
]);

/**
 * Validates direct checkout eligibility (availability, seller purchase mode,
 * confirmed pricing snapshot) inside the checkout DB transaction.
 */
async function validateAndResolveCheckoutPricing(
  tx: Prisma.TransactionClient,
  product: {
    id: string;
    shopId: string;
    title: string;
    status: string;
    availabilityStatus: string;
    stockMode: string;
    metadata: unknown;
    shop: {
      displayName: string;
      verificationStatus: string;
      sellingStatus: string;
    };
    pricingProfile: {
      id: string;
      pricingMode: string;
      metalType: string;
      purityCode: string | null;
      netMetalWeight: Prisma.Decimal | null;
      currency: string;
      manualSellingPrice: Prisma.Decimal | null;
    } | null;
    priceSnapshots: Array<{
      id: string;
      pricingMode: string;
      isManualPrice: boolean;
      isRateUnavailable: boolean;
      currency: string;
      metalType: string | null;
      purityCode: string | null;
      estimatedTotal: Prisma.Decimal | null;
      breakdownJson: unknown;
    }>;
  }
) {
  if (product.status !== "published" && product.status !== "active") {
    throw new ValidationError(
      `Product '${product.title}' is not available for purchase (current status: '${product.status}').`
    );
  }

  if (product.shop.verificationStatus !== "verified" || product.shop.sellingStatus !== "active") {
    throw new ValidationError(`Showroom '${product.shop.displayName}' is currently not accepting new orders.`);
  }

  if (
    BLOCKED_DIRECT_CHECKOUT_AVAILABILITY.has(product.availabilityStatus) ||
    BLOCKED_DIRECT_CHECKOUT_STOCK_MODE.has(product.stockMode)
  ) {
    throw new ValidationError(
      `Product '${product.title}' cannot be purchased directly right now (${product.availabilityStatus.replace(/_/g, " ")}).`
    );
  }

  const rawMeta = (product.metadata as Record<string, unknown> | null) ?? {};
  const explicitPurchaseMode = normalizePurchaseMode(rawMeta.purchaseMode);

  if (explicitPurchaseMode === "quote_only" || product.pricingProfile?.pricingMode === "quote_only") {
    throw new ValidationError(
      `Product '${product.title}' is configured for showroom quotation only. Please submit an enquiry to request a formal quotation.`
    );
  }

  let priceSnapshot = product.priceSnapshots[0] ?? null;

  if (
    !priceSnapshot &&
    product.pricingProfile?.pricingMode === "manual_fixed" &&
    product.pricingProfile.manualSellingPrice &&
    Number(product.pricingProfile.manualSellingPrice) > 0
  ) {
    priceSnapshot = await tx.productPriceSnapshot.create({
      data: {
        productId: product.id,
        shopId: product.shopId,
        pricingProfileId: product.pricingProfile.id,
        pricingMode: "manual_fixed",
        isManualPrice: true,
        isStaleRate: false,
        isManualRateSource: false,
        isRateUnavailable: false,
        currency: product.pricingProfile.currency || "INR",
        metalType: product.pricingProfile.metalType,
        purityCode: product.pricingProfile.purityCode,
        netMetalWeight: product.pricingProfile.netMetalWeight,
        estimatedTotal: product.pricingProfile.manualSellingPrice,
        manualSellingPrice: product.pricingProfile.manualSellingPrice,
        breakdownJson: {
          pricingMode: "manual_fixed",
          isManualPrice: true,
          currency: product.pricingProfile.currency || "INR",
          manualSellingPrice: product.pricingProfile.manualSellingPrice.toString(),
        },
        isCurrent: true,
      },
    });
  }

  if (!priceSnapshot || (priceSnapshot.isRateUnavailable && !priceSnapshot.isManualPrice)) {
    throw new ValidationError(
      `Product '${product.title}' pricing is currently unavailable or awaiting confirmation.`
    );
  }

  const unitPrice = Number(priceSnapshot.estimatedTotal);
  if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
    throw new ValidationError(`Invalid product pricing snapshot for '${product.title}'.`);
  }

  if (
    priceSnapshot.pricingMode === "dynamic_metal" &&
    priceSnapshot.metalType === "gold" &&
    explicitPurchaseMode !== "direct_buy" &&
    explicitPurchaseMode !== "both"
  ) {
    throw new ValidationError(
      `Product '${product.title}' uses indicative gold rate pricing and requires a showroom quotation before order conversion.`
    );
  }

  return { priceSnapshot, unitPrice };
}

function assertCheckoutPaymentGatewayReady() {
  const posture = getPaymentGatewayPosture();
  if (posture.checkoutBlocked) {
    throw new AppError(
      posture.blockReason ||
        "Online payment gateway credentials are required before accepting production orders.",
      "PAYMENT_GATEWAY_NOT_CONFIGURED",
      503
    );
  }
}

// =============================================================================
// 1. CUSTOMER CHECKOUT ACTION (DIRECT CATALOGUE BUY)
// =============================================================================
export async function checkoutProductAction(
  rawInput: unknown
): Promise<ActionResponse<OrderDTO>> {
  try {
    const session = await assertAuthenticatedUser();
    assertCheckoutPaymentGatewayReady();
    const input = checkoutProductSchema.parse(rawInput);

    // Idempotency check: if an order with this idempotency key already exists for this customer, return it
    if (input.idempotencyKey) {
      const existing = await db.order.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
        include: {
          shop: true,
          branch: true,
          items: true,
          statusHistory: { include: { actor: true } },
          payments: true,
          deliveryDetails: true,
          shipments: { include: { events: true } },
        },
      });
      if (existing) {
        if (existing.customerId !== session.user.id) {
          throw new ConflictError("Idempotency key collision detected.");
        }
        return successResponse(serializeOrder(existing, false));
      }
    }

    // Execute atomic checkout transaction
    const order = await db.$transaction(async (tx) => {
      // 1. Fetch and revalidate product
      const product = await tx.product.findUnique({
        where: { id: input.productId },
        include: {
          shop: true,
          pricingProfile: true,
          priceSnapshots: {
            where: { isCurrent: true },
            take: 1,
          },
        },
      });

      if (!product) {
        throw new NotFoundError("Product not found.");
      }

      const { priceSnapshot, unitPrice } = await validateAndResolveCheckoutPricing(tx, product);

      const totalPrice = unitPrice * input.quantity;

      // 2. Revalidate and lock inventory atomically
      const inventory = await tx.productInventory.findFirst({
        where: {
          productId: product.id,
          shopId: product.shopId,
        },
      });

      if (!inventory) {
        throw new ValidationError("No inventory record found for this product.");
      }

      const availableQuantity = inventory.quantityOnHand - inventory.quantityReserved;
      if (availableQuantity < input.quantity) {
        throw new ValidationError(
          `Insufficient stock available. Only ${availableQuantity} piece(s) available.`
        );
      }

      // Reserve inventory atomically
      await tx.productInventory.update({
        where: { id: inventory.id },
        data: {
          quantityReserved: { increment: input.quantity },
        },
      });

      // 3. Resolve fulfilment method & delivery details
      const fulfilmentType = input.fulfilmentType || "in_store_collection";
      let branchId: string | null = null;
      let shippingAmount = 0;
      let deliveryDetailsCreate: any = undefined;

      if (fulfilmentType === "home_delivery") {
        if (product.fulfilmentOptions === "collect_only") {
          throw new ValidationError(
            "This jewellery piece is configured for showroom collection only. Home delivery is not available for this item."
          );
        }

        if (!product.shop.deliveryEnabled) {
          throw new ValidationError(
            `Showroom '${product.shop.displayName}' currently does not offer home delivery. Please select showroom collection.`
          );
        }

        // Resolve address
        let resolvedAddress: any = null;
        let customerAddressId: string | null = null;

        if (input.customerAddressId) {
          const saved = await tx.customerAddress.findFirst({
            where: { id: input.customerAddressId, customerId: session.user.id, isArchived: false },
          });
          if (!saved) {
            throw new ValidationError("Selected delivery address was not found.");
          }
          resolvedAddress = saved;
          customerAddressId = saved.id;
        } else if (input.deliveryAddress) {
          resolvedAddress = input.deliveryAddress;
        } else {
          // If no address provided, check if user has a default saved address
          const defaultAddress = await tx.customerAddress.findFirst({
            where: { customerId: session.user.id, isDefault: true, isArchived: false },
          });
          if (defaultAddress) {
            resolvedAddress = defaultAddress;
            customerAddressId = defaultAddress.id;
          } else {
            throw new ValidationError("A valid delivery address is required for home delivery.");
          }
        }

        const shippingResult = await calculateOrderShipping({
          shopId: product.shopId,
          destinationPincode: resolvedAddress.postalCode,
          orderSubtotal: totalPrice,
          items: [
            {
              weightGrams: product.grossWeight ? Number(product.grossWeight) : null,
              quantity: input.quantity,
            },
          ],
        });

        shippingAmount = shippingResult.shippingCharge;

        deliveryDetailsCreate = {
          customerAddressId,
          recipientName: resolvedAddress.recipientName,
          phone: resolvedAddress.phone,
          alternatePhone: resolvedAddress.alternatePhone || null,
          addressLine1: resolvedAddress.addressLine1,
          addressLine2: resolvedAddress.addressLine2 || null,
          landmark: resolvedAddress.landmark || null,
          city: resolvedAddress.city,
          district: resolvedAddress.district || null,
          state: resolvedAddress.state,
          postalCode: resolvedAddress.postalCode,
          country: resolvedAddress.country || "IN",
          shippingCharge: shippingAmount,
          estimatedDeliveryDate: new Date(Date.now() + shippingResult.estimatedDays * 24 * 60 * 60 * 1000),
        };
      } else {
        // Shop & Collect
        if (product.fulfilmentOptions === "deliver_only") {
          throw new ValidationError(
            "This product is configured for home delivery only. Showroom collection is not available."
          );
        }

        branchId = input.branchId || null;
        if (branchId) {
          const branch = await tx.shopBranch.findFirst({
            where: { id: branchId, shopId: product.shopId, status: "active" },
          });
          if (!branch) {
            throw new ValidationError("The selected showroom branch is unavailable for collection.");
          }
        } else {
          const primaryBranch = await tx.shopBranch.findFirst({
            where: { shopId: product.shopId, status: "active", isPrimary: true },
          });
          branchId = primaryBranch?.id || null;
        }
      }

      const totalOrderAmount = totalPrice + shippingAmount;

      // Generate order number and collection pass code
      const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, "");
      const orderSuffix = Math.random().toString(36).substring(2, 8).toUpperCase();
      const orderNumber = `ORD-${dateStr}-${orderSuffix}`;
      const collectionPassCode = `CLP-${Math.random().toString(36).substring(2, 6).toUpperCase()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;

      // 4. Create Order
      const newOrder = await tx.order.create({
        data: {
          orderNumber,
          customerId: session.user.id,
          shopId: product.shopId,
          status: "pending_payment",
          currency: priceSnapshot.currency || "INR",
          subtotalAmount: totalPrice,
          taxAmount: 0.00,
          discountAmount: 0.00,
          shippingAmount,
          totalAmount: totalOrderAmount,
          paymentStatus: "unpaid",
          fulfilmentType,
          branchId,
          customerName: session.profile?.displayName || "Valued Customer",
          customerEmail: session.user.email || "",
          customerPhone: session.user.phone || "",
          customerNotes: input.customerNotes || null,
          collectionPassCode,
          idempotencyKey: input.idempotencyKey || null,
          deliveryDetails: deliveryDetailsCreate ? { create: deliveryDetailsCreate } : undefined,
          items: {
            create: {
              shopId: product.shopId,
              productId: product.id,
              priceSnapshotId: priceSnapshot.id,
              productName: product.title,
              sku: product.sku || null,
              metalType: priceSnapshot.metalType,
              purityCode: priceSnapshot.purityCode,
              netWeightGrams: product.netWeight ? Number(product.netWeight) : null,
              grossWeightGrams: product.grossWeight ? Number(product.grossWeight) : null,
              selectedAttributes: input.selectedAttributes as object,
              priceBreakdown: (priceSnapshot.breakdownJson as object) || {},
              unitPrice,
              quantity: input.quantity,
              totalPrice,
            },
          },
          statusHistory: {
            create: {
              toStatus: "pending_payment",
              actorId: session.user.id,
              actorRole: "customer",
              reason: "Order placed by customer via showroom checkout",
            },
          },
        },
        include: {
          shop: true,
          branch: true,
          items: true,
          statusHistory: { include: { actor: true } },
          payments: true,
          deliveryDetails: true,
          shipments: { include: { events: true } },
        },
      });

      // 5. Record InventoryMovement
      await tx.inventoryMovement.create({
        data: {
          shopId: product.shopId,
          productId: product.id,
          inventoryItemId: inventory.id,
          branchId: inventory.branchId,
          movementType: "order_reservation",
          quantityDelta: 0,
          reservedDelta: input.quantity,
          beforeOnHand: inventory.quantityOnHand,
          afterOnHand: inventory.quantityOnHand,
          beforeReserved: inventory.quantityReserved,
          afterReserved: inventory.quantityReserved + input.quantity,
          reason: `Stock reserved for order ${orderNumber}`,
          referenceCode: orderNumber,
          actorId: session.user.id,
        },
      });

      return newOrder;
    });

    void dispatchMarketplaceNotification({
      recipientUserId: session.user.id,
      eventType: "order_created",
      category: "order",
      entityType: "order",
      entityId: order.id,
      title: `Order Placed: ${order.orderNumber}`,
      safePreview: `Your jewellery order has been confirmed. Collection code: ${order.collectionPassCode}.`,
      targetPath: "/account",
      idempotencyBaseKey: `order_created:${order.id}`,
    });

    void dispatchShopStaffNotification(order.shopId, ["orders.read", "orders.manage"], {
      eventType: "order_created",
      category: "order",
      entityType: "order",
      entityId: order.id,
      title: `New Order: ${order.orderNumber}`,
      safePreview: `New customer order confirmed for ${order.items[0]?.productName || "jewellery item"}.`,
      targetPath: "/seller/orders",
      idempotencyBaseKey: `shop_order_created:${order.id}`,
    });

    void trackTrustedServerAnalyticsEvent({
      eventName: "order_created",
      shopId: order.shopId,
      productId: order.items[0]?.productId ?? null,
      userId: order.customerId,
      metadata: { fulfilmentType: order.fulfilmentType, status: order.status },
    });
    void trackTrustedServerAnalyticsEvent({
      eventName: order.fulfilmentType === "home_delivery" ? "order_deliver_created" : "order_collect_created",
      shopId: order.shopId,
      productId: order.items[0]?.productId ?? null,
      userId: order.customerId,
    });
    if (order.status === "order_confirmed" || order.status === "payment_confirmed") {
      void trackTrustedServerAnalyticsEvent({
        eventName: "order_confirmed",
        shopId: order.shopId,
        userId: order.customerId,
      });
    }

    return successResponse(serializeOrder(order, false));
  } catch (err: unknown) {
    logger.error("checkoutProductAction failed", { error: String(err) });
    return handleActionError(err);
  }
}

// =============================================================================
// 1B. MULTI-VENDOR CHECKOUT ACTION
// =============================================================================
export async function checkoutMultiVendorAction(
  rawInput: unknown
): Promise<ActionResponse<{ orderGroupId: string; orders: OrderDTO[] }>> {
  try {
    const session = await assertAuthenticatedUser();
    assertCheckoutPaymentGatewayReady();
    const input = checkoutMultiVendorSchema.parse(rawInput);
    const orderGroupId = randomUUID();

    const createdOrders = await db.$transaction(async (tx) => {
      const productIds = input.items.map((i) => i.productId);
      const products = await tx.product.findMany({
        where: { id: { in: productIds } },
        include: {
          shop: true,
          pricingProfile: true,
          priceSnapshots: {
            where: { isCurrent: true },
            take: 1,
          },
        },
      });

      const productMap = new Map(products.map((p) => [p.id, p]));

      const itemsByShop = new Map<
        string,
        Array<{ item: (typeof input.items)[number]; product: (typeof products)[number] }>
      >();

      for (const item of input.items) {
        const prod = productMap.get(item.productId);
        if (!prod) {
          throw new NotFoundError(`Product ${item.productId} not found.`);
        }
        const existing = itemsByShop.get(prod.shopId) || [];
        existing.push({ item, product: prod });
        itemsByShop.set(prod.shopId, existing);
      }

      const results = [];

      for (const [shopId, shopItems] of itemsByShop.entries()) {
        const firstItem = shopItems[0];
        const shop = firstItem.product.shop;
        const fulfilmentType = firstItem.item.fulfilmentType || "in_store_collection";

        let shopSubtotal = 0;
        const lineItemsToCreate = [];
        const inventoryReservationsToLog: Array<{
          productId: string;
          inventoryId: string;
          branchId: string | null;
          quantity: number;
          beforeOnHand: number;
          beforeReserved: number;
        }> = [];
        const shippingItemsPayload: Array<{ weightGrams: number | null; quantity: number }> = [];

        for (const { item, product } of shopItems) {
          const { priceSnapshot, unitPrice } = await validateAndResolveCheckoutPricing(tx, product);
          const lineTotal = unitPrice * item.quantity;
          shopSubtotal += lineTotal;
          shippingItemsPayload.push({
            weightGrams: product.grossWeight ? Number(product.grossWeight) : null,
            quantity: item.quantity,
          });

          const inventory = await tx.productInventory.findFirst({
            where: { productId: product.id, shopId },
          });
          if (!inventory) {
            throw new ValidationError(`No inventory record found for '${product.title}'.`);
          }
          const available = inventory.quantityOnHand - inventory.quantityReserved;
          if (available < item.quantity) {
            throw new ValidationError(`Insufficient stock for '${product.title}'. Only ${available} available.`);
          }

          await tx.productInventory.update({
            where: { id: inventory.id },
            data: { quantityReserved: { increment: item.quantity } },
          });

          inventoryReservationsToLog.push({
            productId: product.id,
            inventoryId: inventory.id,
            branchId: inventory.branchId,
            quantity: item.quantity,
            beforeOnHand: inventory.quantityOnHand,
            beforeReserved: inventory.quantityReserved,
          });

          lineItemsToCreate.push({
            shopId,
            productId: product.id,
            priceSnapshotId: priceSnapshot.id,
            productName: product.title,
            sku: product.sku || null,
            metalType: priceSnapshot.metalType,
            purityCode: priceSnapshot.purityCode,
            netWeightGrams: product.netWeight ? Number(product.netWeight) : null,
            grossWeightGrams: product.grossWeight ? Number(product.grossWeight) : null,
            selectedAttributes: item.selectedAttributes as object,
            priceBreakdown: (priceSnapshot.breakdownJson as object) || {},
            unitPrice,
            quantity: item.quantity,
            totalPrice: lineTotal,
          });
        }

        let branchId: string | null = null;
        let shippingAmount = 0;
        let deliverySnapshot: any = undefined;

        if (fulfilmentType === "home_delivery") {
          for (const { product } of shopItems) {
            if (product.fulfilmentOptions === "collect_only") {
              throw new ValidationError(`Product '${product.title}' is available for showroom collection only.`);
            }
          }
          if (!shop.deliveryEnabled) {
            throw new ValidationError(`Showroom '${shop.displayName}' currently does not offer home delivery.`);
          }

          let resolvedAddress: any = null;
          let customerAddressId: string | null = null;

          if (firstItem.item.customerAddressId) {
            const saved = await tx.customerAddress.findFirst({
              where: { id: firstItem.item.customerAddressId, customerId: session.user.id, isArchived: false },
            });
            if (!saved) throw new ValidationError("Delivery address not found.");
            resolvedAddress = saved;
            customerAddressId = saved.id;
          } else if (firstItem.item.deliveryAddress) {
            resolvedAddress = firstItem.item.deliveryAddress;
          } else {
            const defaultAddress = await tx.customerAddress.findFirst({
              where: { customerId: session.user.id, isDefault: true, isArchived: false },
            });
            if (defaultAddress) {
              resolvedAddress = defaultAddress;
              customerAddressId = defaultAddress.id;
            } else {
              throw new ValidationError("A delivery address is required for home delivery.");
            }
          }

          const shippingResult = await calculateOrderShipping({
            shopId,
            destinationPincode: resolvedAddress.postalCode,
            orderSubtotal: shopSubtotal,
            items: shippingItemsPayload,
          });

          shippingAmount = shippingResult.shippingCharge;
          deliverySnapshot = {
            customerAddressId,
            recipientName: resolvedAddress.recipientName,
            phone: resolvedAddress.phone,
            alternatePhone: resolvedAddress.alternatePhone || null,
            addressLine1: resolvedAddress.addressLine1,
            addressLine2: resolvedAddress.addressLine2 || null,
            landmark: resolvedAddress.landmark || null,
            city: resolvedAddress.city,
            district: resolvedAddress.district || null,
            state: resolvedAddress.state,
            postalCode: resolvedAddress.postalCode,
            country: resolvedAddress.country || "IN",
            shippingCharge: shippingAmount,
            estimatedDeliveryDate: new Date(Date.now() + shippingResult.estimatedDays * 24 * 60 * 60 * 1000),
          };
        } else {
          for (const { product } of shopItems) {
            if (product.fulfilmentOptions === "deliver_only") {
              throw new ValidationError(
                `Product '${product.title}' is configured for home delivery only. Showroom collection is not available.`
              );
            }
          }
          branchId = firstItem.item.branchId || null;
          if (branchId) {
            const branch = await tx.shopBranch.findFirst({
              where: { id: branchId, shopId, status: "active" },
            });
            if (!branch) {
              throw new ValidationError("The selected showroom branch is unavailable for collection.");
            }
          } else {
            const primaryBranch = await tx.shopBranch.findFirst({
              where: { shopId, status: "active", isPrimary: true },
            });
            branchId = primaryBranch?.id || null;
          }
        }

        const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, "");
        const orderSuffix = Math.random().toString(36).substring(2, 8).toUpperCase();
        const orderNumber = `ORD-${dateStr}-${orderSuffix}`;
        const collectionPassCode = `CLP-${Math.random().toString(36).substring(2, 6).toUpperCase()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;

        const shopOrder = await tx.order.create({
          data: {
            orderNumber,
            orderGroupId,
            customerId: session.user.id,
            shopId,
            status: "pending_payment",
            currency: "INR",
            subtotalAmount: shopSubtotal,
            taxAmount: 0.00,
            discountAmount: 0.00,
            shippingAmount,
            totalAmount: shopSubtotal + shippingAmount,
            paymentStatus: "unpaid",
            fulfilmentType,
            branchId,
            customerName: session.profile?.displayName || "Valued Customer",
            customerEmail: session.user.email || "",
            customerPhone: session.user.phone || "",
            customerNotes: input.customerNotes || null,
            collectionPassCode,
            deliveryDetails: deliverySnapshot ? { create: deliverySnapshot } : undefined,
            items: { create: lineItemsToCreate },
            statusHistory: {
              create: {
                toStatus: "pending_payment",
                actorId: session.user.id,
                actorRole: "customer",
                reason: "Multi-vendor checkout order placed by customer",
              },
            },
          },
          include: {
            shop: true,
            branch: true,
            items: true,
            statusHistory: { include: { actor: true } },
            payments: true,
            deliveryDetails: true,
            shipments: { include: { events: true } },
          },
        });

        for (const resLog of inventoryReservationsToLog) {
          await tx.inventoryMovement.create({
            data: {
              shopId,
              productId: resLog.productId,
              inventoryItemId: resLog.inventoryId,
              branchId: resLog.branchId,
              movementType: "order_reservation",
              quantityDelta: 0,
              reservedDelta: resLog.quantity,
              beforeOnHand: resLog.beforeOnHand,
              afterOnHand: resLog.beforeOnHand,
              beforeReserved: resLog.beforeReserved,
              afterReserved: resLog.beforeReserved + resLog.quantity,
              reason: `Stock reserved for multi-vendor order ${orderNumber}`,
              referenceCode: orderNumber,
              actorId: session.user.id,
            },
          });
        }

        results.push(shopOrder);
      }

      return results;
    });

    for (const order of createdOrders) {
      void trackTrustedServerAnalyticsEvent({
        eventName: "order_created",
        shopId: order.shopId,
        userId: order.customerId,
        metadata: { fulfilmentType: order.fulfilmentType, multiVendor: true },
      });
      void trackTrustedServerAnalyticsEvent({
        eventName: order.fulfilmentType === "home_delivery" ? "order_deliver_created" : "order_collect_created",
        shopId: order.shopId,
        userId: order.customerId,
      });
      if (order.status === "order_confirmed" || order.status === "payment_confirmed") {
        void trackTrustedServerAnalyticsEvent({
          eventName: "order_confirmed",
          shopId: order.shopId,
          userId: order.customerId,
        });
      }
    }

    return successResponse({
      orderGroupId,
      orders: createdOrders.map((o) => serializeOrder(o, false)),
    });
  } catch (err: unknown) {
    logger.error("checkoutMultiVendorAction failed", { error: String(err) });
    return handleActionError(err);
  }
}

// =============================================================================
// 2. QUOTATION TO ORDER CONVERSION ACTION
// =============================================================================
export async function convertQuotationToOrderAction(
  rawInput: unknown
): Promise<ActionResponse<OrderDTO>> {
  try {
    const session = await assertAuthenticatedUser();
    assertCheckoutPaymentGatewayReady();
    const input = convertQuotationToOrderSchema.parse(rawInput);

    if (input.idempotencyKey) {
      const existing = await db.order.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
        include: {
          shop: true,
          branch: true,
          items: true,
          statusHistory: { include: { actor: true } },
          payments: true,
          deliveryDetails: true,
          shipments: { include: { events: true } },
        },
      });
      if (existing) {
        if (existing.customerId !== session.user.id) {
          throw new ConflictError("Idempotency key collision detected.");
        }
        return successResponse(serializeOrder(existing, false));
      }
    }

    const order = await db.$transaction(async (tx) => {
      // 1. Fetch quotation and verify customer ownership
      const quote = await tx.quotation.findFirst({
        where: {
          id: input.quotationId,
          status: "accepted",
          OR: [
            { customerId: session.user.id },
            { enquiry: { customerId: session.user.id } },
          ],
        },
        include: {
          shop: true,
          product: true,
          priceSnapshot: true,
          customRequest: true,
        },
      });

      if (!quote) {
        throw new NotFoundError(
          "Accepted quotation not found or belongs to a different customer."
        );
      }

      if (quote.convertedToOrderId) {
        throw new ConflictError("This quotation has already been converted into an order.");
      }

      if (quote.shop.verificationStatus !== "verified" || quote.shop.sellingStatus !== "active") {
        throw new ValidationError("This showroom is currently not accepting new orders.");
      }

      const totalAmount = Number(
        Number(quote.adjustedTotal) > 0 ? quote.adjustedTotal : quote.calculatedTotal
      );
      if (isNaN(totalAmount) || totalAmount <= 0) {
        throw new ValidationError("Invalid quotation pricing total.");
      }

      // 2. Resolve showroom branch
      let branchId = input.branchId || null;
      if (branchId) {
        const branch = await tx.shopBranch.findFirst({
          where: { id: branchId, shopId: quote.shopId, status: "active" },
        });
        if (!branch) {
          throw new ValidationError("The selected showroom branch is unavailable for collection.");
        }
      } else {
        const primaryBranch = await tx.shopBranch.findFirst({
          where: { shopId: quote.shopId, status: "active", isPrimary: true },
        });
        branchId = primaryBranch?.id || null;
      }

      // 3. Generate order number & collection pass
      const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, "");
      const orderSuffix = Math.random().toString(36).substring(2, 8).toUpperCase();
      const orderNumber = `ORD-${dateStr}-${orderSuffix}`;
      const collectionPassCode = `CLP-${Math.random().toString(36).substring(2, 6).toUpperCase()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;

      // 4. Create Order linked to quotation
      const newOrder = await tx.order.create({
        data: {
          orderNumber,
          customerId: session.user.id,
          shopId: quote.shopId,
          quotationId: quote.id,
          customRequestId: quote.customRequestId,
          status: "pending_payment",
          currency: quote.currency || "INR",
          subtotalAmount: totalAmount,
          taxAmount: 0.00,
          discountAmount: 0.00,
          totalAmount,
          paymentStatus: "unpaid",
          fulfilmentType: "in_store_collection",
          branchId,
          customerName: session.profile?.displayName || "Valued Customer",
          customerEmail: session.user.email || "",
          customerPhone: session.user.phone || "",
          customerNotes: input.customerNotes || quote.customerResponseMessage || null,
          collectionPassCode,
          idempotencyKey: input.idempotencyKey || null,
          items: {
            create: {
              shopId: quote.shopId,
              productId: quote.productId || null,
              priceSnapshotId: quote.priceSnapshotId || null,
              productName: quote.product?.title || quote.customRequest?.designDescription || "Custom Jewellery Piece",
              sku: quote.product?.sku || null,
              metalType: quote.priceSnapshot?.metalType || null,
              purityCode: quote.priceSnapshot?.purityCode || null,
              netWeightGrams: quote.priceSnapshot?.netMetalWeight ? Number(quote.priceSnapshot.netMetalWeight) : null,
              grossWeightGrams: quote.product?.grossWeight ? Number(quote.product.grossWeight) : null,
              priceBreakdown: (quote.priceSnapshot?.breakdownJson as object) || {},
              unitPrice: totalAmount,
              quantity: 1,
              totalPrice: totalAmount,
            },
          },
          statusHistory: {
            create: {
              toStatus: "pending_payment",
              actorId: session.user.id,
              actorRole: "customer",
              reason: `Converted from accepted quotation ${quote.quotationNumber}`,
            },
          },
        },
        include: {
          shop: true,
          branch: true,
          items: true,
          statusHistory: { include: { actor: true } },
          payments: true,
          deliveryDetails: true,
          shipments: { include: { events: true } },
        },
      });

      // 5. Update quotation converted link
      await tx.quotation.update({
        where: { id: quote.id },
        data: {
          convertedToOrderId: newOrder.id,
          convertedAt: new Date(),
        },
      });

      return newOrder;
    });

    void dispatchMarketplaceNotification({
      recipientUserId: session.user.id,
      eventType: "order_created",
      category: "order",
      entityType: "order",
      entityId: order.id,
      title: `Order Placed: ${order.orderNumber}`,
      safePreview: `Your jewellery order has been confirmed. Collection code: ${order.collectionPassCode}.`,
      targetPath: "/account",
      idempotencyBaseKey: `order_created:${order.id}`,
    });

    void dispatchShopStaffNotification(order.shopId, ["orders.read", "orders.manage"], {
      eventType: "order_created",
      category: "order",
      entityType: "order",
      entityId: order.id,
      title: `New Order: ${order.orderNumber}`,
      safePreview: `New customer order confirmed for ${order.items[0]?.productName || "jewellery item"}.`,
      targetPath: "/seller/orders",
      idempotencyBaseKey: `shop_order_created:${order.id}`,
    });

    return successResponse(serializeOrder(order, false));
  } catch (err: unknown) {
    logger.error("convertQuotationToOrderAction failed", { error: String(err) });
    return handleActionError(err);
  }
}

// =============================================================================
// 3. CUSTOMER ORDER ACTIONS
// =============================================================================
export async function listCustomerOrdersAction(): Promise<ActionResponse<OrderDTO[]>> {
  try {
    const session = await assertAuthenticatedUser();

    const orders = await db.order.findMany({
      where: { customerId: session.user.id },
      include: {
        shop: true,
        branch: true,
        items: true,
        statusHistory: { include: { actor: true }, orderBy: { createdAt: "desc" } },
        payments: true,
        deliveryDetails: true,
        shipments: { include: { events: true } },
      },
      orderBy: { createdAt: "desc" },
    });

    return successResponse(orders.map((o) => serializeOrder(o, false)));
  } catch (err: unknown) {
    return handleActionError(err);
  }
}

export async function getCustomerOrderDetailAction(
  orderId: string
): Promise<ActionResponse<OrderDTO>> {
  try {
    const session = await assertAuthenticatedUser();

    const order = await db.order.findFirst({
      where: { id: orderId, customerId: session.user.id },
      include: {
        shop: true,
        branch: true,
        items: true,
        statusHistory: { include: { actor: true }, orderBy: { createdAt: "desc" } },
        payments: true,
        cancellationRequests: true,
        refundRequests: true,
        disputes: true,
        deliveryDetails: true,
        shipments: { include: { events: true } },
      },
    });

    if (!order) {
      throw new NotFoundError("Order not found.");
    }

    return successResponse(serializeOrder(order, false));
  } catch (err: unknown) {
    return handleActionError(err);
  }
}

// =============================================================================
// 4. SELLER ORDER MANAGEMENT ACTIONS
// =============================================================================
export async function listSellerOrdersAction(
  shopId: string,
  filters?: { status?: string; search?: string }
): Promise<ActionResponse<OrderDTO[]>> {
  try {
    await assertShopOrderStaff(shopId);

    const where: any = { shopId };
    if (filters?.status && filters.status !== "all") {
      where.status = filters.status;
    }
    if (filters?.search && filters.search.trim()) {
      const q = filters.search.trim();
      where.OR = [
        { orderNumber: { contains: q, mode: "insensitive" } },
        { customerName: { contains: q, mode: "insensitive" } },
        { customerPhone: { contains: q, mode: "insensitive" } },
      ];
    }

    const orders = await db.order.findMany({
      where,
      include: {
        shop: true,
        branch: true,
        items: true,
        statusHistory: { include: { actor: true }, orderBy: { createdAt: "desc" } },
        payments: true,
        cancellationRequests: true,
        deliveryDetails: true,
        shipments: { include: { events: true } },
      },
      orderBy: { createdAt: "desc" },
    });

    return successResponse(orders.map((o) => serializeOrder(o, true)));
  } catch (err: unknown) {
    return handleActionError(err);
  }
}

export async function getSellerOrderDetailAction(
  shopId: string,
  orderId: string
): Promise<ActionResponse<OrderDTO>> {
  try {
    await assertShopOrderStaff(shopId);

    const order = await db.order.findFirst({
      where: { id: orderId, shopId },
      include: {
        shop: true,
        branch: true,
        items: true,
        statusHistory: { include: { actor: true }, orderBy: { createdAt: "desc" } },
        payments: true,
        cancellationRequests: true,
        refundRequests: true,
        disputes: true,
        deliveryDetails: true,
        shipments: { include: { events: true } },
      },
    });

    if (!order) {
      throw new NotFoundError("Showroom order not found.");
    }

    return successResponse(serializeOrder(order, true));
  } catch (err: unknown) {
    return handleActionError(err);
  }
}

export async function updateSellerOrderStatusAction(
  arg1: string | unknown,
  arg2?: unknown
): Promise<ActionResponse<OrderDTO>> {
  try {
    let shopId: string;
    let rawInput: unknown;
    if (typeof arg1 === "string" && arg2 !== undefined) {
      shopId = arg1;
      rawInput = arg2;
    } else {
      rawInput = arg1;
      const parsed = orderStatusTransitionSchema.safeParse(rawInput);
      if (!parsed.success) {
        throw new ValidationError(parsed.error.issues[0]?.message || "Invalid order transition payload");
      }
      const existing = await db.order.findUnique({
        where: { id: parsed.data.orderId },
        select: { shopId: true },
      });
      if (!existing) {
        throw new NotFoundError("Showroom order not found.");
      }
      shopId = existing.shopId;
    }

    const { session } = await assertShopOrderStaff(shopId, "write");
    const input = orderStatusTransitionSchema.parse(rawInput);

    const updated = await db.$transaction(async (tx) => {
      const existing = await tx.order.findFirst({
        where: { id: input.orderId, shopId },
      });

      if (!existing) {
        throw new NotFoundError("Showroom order not found.");
      }

      if (input.expectedVersion && existing.version !== input.expectedVersion) {
        throw new ConflictError("Order was updated concurrently. Please refresh.");
      }

      validateOrderStateTransition(
        existing.status as OrderStatus,
        input.toStatus as OrderStatus,
        "seller",
        input.reason
      );

      const res = await tx.order.update({
        where: { id: existing.id },
        data: {
          status: input.toStatus,
          version: { increment: 1 },
          cancellationReason: input.toStatus === "cancelled" ? input.reason : existing.cancellationReason,
          cancelledBy: input.toStatus === "cancelled" ? session.user.id : existing.cancelledBy,
          cancelledAt: input.toStatus === "cancelled" ? new Date() : existing.cancelledAt,
        },
        include: {
          shop: true,
          branch: true,
          items: true,
          statusHistory: { include: { actor: true }, orderBy: { createdAt: "desc" } },
          payments: true,
        },
      });

      await tx.orderStatusHistory.create({
        data: {
          orderId: existing.id,
          fromStatus: existing.status,
          toStatus: input.toStatus,
          actorId: session.user.id,
          actorRole: "seller",
          reason: input.reason || `Status updated to ${input.toStatus} by showroom staff`,
        },
      });

      // If cancelling, release reserved inventory
      if (input.toStatus === "cancelled") {
        for (const item of res.items) {
          if (item.productId) {
            const inv = await tx.productInventory.findFirst({
              where: { productId: item.productId, shopId },
            });
            if (inv && inv.quantityReserved >= item.quantity) {
              await tx.productInventory.update({
                where: { id: inv.id },
                data: { quantityReserved: { decrement: item.quantity } },
              });

              await tx.inventoryMovement.create({
                data: {
                  shopId,
                  productId: item.productId,
                  inventoryItemId: inv.id,
                  branchId: inv.branchId,
                  movementType: "order_cancellation_release",
                  quantityDelta: 0,
                  reservedDelta: -item.quantity,
                  beforeOnHand: inv.quantityOnHand,
                  afterOnHand: inv.quantityOnHand,
                  beforeReserved: inv.quantityReserved,
                  afterReserved: inv.quantityReserved - item.quantity,
                  reason: `Released reserved stock on order ${res.orderNumber} cancellation`,
                  referenceCode: res.orderNumber,
                  actorId: session.user.id,
                },
              });
            }
          }
        }
      }

      return res;
    });

    void dispatchMarketplaceNotification({
      recipientUserId: updated.customerId,
      eventType:
        updated.status === "ready_for_collection"
          ? "order_ready_for_collection"
          : updated.status === "cancelled"
          ? "order_cancelled"
          : "order_status_changed",
      category: "order",
      entityType: "order",
      entityId: updated.id,
      title:
        updated.status === "ready_for_collection"
          ? `Order Ready for Inspection: ${updated.orderNumber}`
          : `Order Status Update: ${updated.orderNumber}`,
      safePreview:
        updated.status === "ready_for_collection"
          ? `Your item is ready for in-person inspection and collection at ${updated.shop.displayName}. Pass code: ${updated.collectionPassCode}.`
          : `Your order status has transitioned to ${updated.status}.`,
      targetPath: "/account",
      idempotencyBaseKey: `order_status:${updated.id}:${updated.status}`,
    });

    return successResponse(serializeOrder(updated, true));
  } catch (err: unknown) {
    logger.error("updateSellerOrderStatusAction failed", { error: String(err) });
    return handleActionError(err);
  }
}

export async function completeOrderCollectionAction(
  arg1: string | unknown,
  arg2?: unknown
): Promise<ActionResponse<OrderDTO>> {
  try {
    let shopId: string;
    let rawInput: unknown;
    if (typeof arg1 === "string" && arg2 !== undefined) {
      shopId = arg1;
      rawInput = arg2;
    } else {
      rawInput = arg1;
      const parsed = completeOrderCollectionSchema.safeParse(rawInput);
      if (!parsed.success) {
        throw new ValidationError(parsed.error.issues[0]?.message || "Invalid collection payload");
      }
      const existing = await db.order.findUnique({
        where: { id: parsed.data.orderId },
        select: { shopId: true },
      });
      if (!existing) {
        throw new NotFoundError("Showroom order not found.");
      }
      shopId = existing.shopId;
    }

    const { session } = await assertShopOrderStaff(shopId, "collect");
    const input = completeOrderCollectionSchema.parse(rawInput);

    const completed = await db.$transaction(async (tx) => {
      const existing = await tx.order.findFirst({
        where: { id: input.orderId, shopId },
        include: { items: true },
      });

      if (!existing) {
        throw new NotFoundError("Showroom order not found.");
      }

      if (existing.status !== "ready_for_collection") {
        throw new ValidationError(
          `Order is not ready for physical collection (current status: '${existing.status}').`
        );
      }

      // Verify collection pass code strictly
      if (
        existing.collectionPassCode.trim().toUpperCase() !==
        input.collectionPassCode.trim().toUpperCase()
      ) {
        throw new ValidationError("Invalid showroom collection pass code provided by customer.");
      }

      const res = await tx.order.update({
        where: { id: existing.id },
        data: {
          status: "completed",
          collectedAt: new Date(),
          collectedByStaffId: session.user.id,
          version: { increment: 1 },
        },
        include: {
          shop: true,
          branch: true,
          items: true,
          statusHistory: { include: { actor: true }, orderBy: { createdAt: "desc" } },
          payments: true,
        },
      });

      await tx.orderStatusHistory.create({
        data: {
          orderId: existing.id,
          fromStatus: existing.status,
          toStatus: "completed",
          actorId: session.user.id,
          actorRole: "seller",
          reason: input.notes || "Customer physically collected piece at showroom counter with valid collection pass code",
        },
      });

      // Deduct inventory permanently upon physical handover
      for (const item of existing.items) {
        if (item.productId) {
          const inv = await tx.productInventory.findFirst({
            where: { productId: item.productId, shopId },
          });
          if (inv) {
            const newOnHand = Math.max(0, inv.quantityOnHand - item.quantity);
            const newReserved = Math.max(0, inv.quantityReserved - item.quantity);

            await tx.productInventory.update({
              where: { id: inv.id },
              data: {
                quantityOnHand: newOnHand,
                quantityReserved: newReserved,
              },
            });

            await tx.inventoryMovement.create({
              data: {
                shopId,
                productId: item.productId,
                inventoryItemId: inv.id,
                branchId: inv.branchId,
                movementType: "order_fulfillment",
                quantityDelta: -item.quantity,
                reservedDelta: -item.quantity,
                beforeOnHand: inv.quantityOnHand,
                afterOnHand: newOnHand,
                beforeReserved: inv.quantityReserved,
                afterReserved: newReserved,
                reason: `Physical showroom handover completed for order ${existing.orderNumber}`,
                referenceCode: existing.orderNumber,
                actorId: session.user.id,
              },
            });
          }
        }
      }

      return res;
    });

    void dispatchMarketplaceNotification({
      recipientUserId: completed.customerId,
      eventType: "order_collected",
      category: "order",
      entityType: "order",
      entityId: completed.id,
      title: `Showroom Handover Complete: ${completed.orderNumber}`,
      safePreview: `Your jewellery collection from ${completed.shop.displayName} has been completed and verified. Thank you for choosing AURIVON.`,
      targetPath: "/account",
      idempotencyBaseKey: `order_collected:${completed.id}`,
    });

    void trackTrustedServerAnalyticsEvent({
      eventName: "order_completed",
      shopId: completed.shopId,
      userId: completed.customerId,
      metadata: { fulfilmentType: completed.fulfilmentType },
    });

    return successResponse(serializeOrder(completed, true));
  } catch (err: unknown) {
    logger.error("completeOrderCollectionAction failed", { error: String(err) });
    return handleActionError(err);
  }
}

// =============================================================================
// 5. CANCELLATION, REFUND & DISPUTE WORKFLOW ACTIONS
// =============================================================================
export async function requestOrderCancellationAction(
  rawInput: unknown
): Promise<ActionResponse<{ message: string; cancelledImmediately: boolean; immediateCancelled?: boolean; requestId?: string }>> {
  try {
    const session = await assertAuthenticatedUser();
    const rawObj = typeof rawInput === "object" && rawInput !== null ? (rawInput as any) : {};
    const sanitizedInput = {
      orderId: rawObj.orderId,
      reasonCategory: rawObj.reasonCategory || "other",
      reasonDetails: rawObj.reasonDetails || rawObj.reason || "Customer requested cancellation.",
    };
    const input = requestCancellationSchema.parse(sanitizedInput);

    const order = await db.order.findFirst({
      where: { id: input.orderId },
      include: { items: true },
    });

    if (!order) {
      throw new NotFoundError("Order not found.");
    }

    const isCustomer = order.customerId === session.user.id;
    let isSeller = false;
    if (!isCustomer) {
      const membership = await db.shopMembership.findFirst({
        where: { shopId: order.shopId, userId: session.user.id, status: "active", revokedAt: null },
        include: { permissions: { include: { permission: true } } },
      });
      const isElevated = membership?.role === "owner" || membership?.role === "manager";
      const hasPerm = Boolean(
        membership?.permissions.some((p) =>
          ["orders.manage", "orders.update_status"].includes(p.permission.code)
        )
      );
      isSeller = Boolean(membership && (isElevated || hasPerm));
    }

    if (!isCustomer && !isSeller) {
      throw new ForbiddenError("Not authorized to request cancellation for this order.");
    }

    // If customer and order is unpaid pending_payment, cancel immediately!
    if (isCustomer && order.status === "pending_payment") {
      await db.$transaction(async (tx) => {
        await tx.order.update({
          where: { id: order.id },
          data: {
            status: "cancelled",
            cancellationReason: input.reasonDetails,
            cancelledBy: session.user.id,
            cancelledAt: new Date(),
            version: { increment: 1 },
          },
        });

        await tx.orderStatusHistory.create({
          data: {
            orderId: order.id,
            fromStatus: order.status,
            toStatus: "cancelled",
            actorId: session.user.id,
            actorRole: "customer",
            reason: `Customer cancelled unpaid order: ${input.reasonDetails}`,
          },
        });

        // Release inventory reservation
        for (const item of order.items) {
          if (item.productId) {
            const inv = await tx.productInventory.findFirst({
              where: { productId: item.productId, shopId: order.shopId },
            });
            if (inv && inv.quantityReserved >= item.quantity) {
              await tx.productInventory.update({
                where: { id: inv.id },
                data: { quantityReserved: { decrement: item.quantity } },
              });

              await tx.inventoryMovement.create({
                data: {
                  shopId: order.shopId,
                  productId: item.productId,
                  inventoryItemId: inv.id,
                  branchId: inv.branchId,
                  movementType: "order_cancellation_release",
                  quantityDelta: 0,
                  reservedDelta: -item.quantity,
                  beforeOnHand: inv.quantityOnHand,
                  afterOnHand: inv.quantityOnHand,
                  beforeReserved: inv.quantityReserved,
                  afterReserved: inv.quantityReserved - item.quantity,
                  reason: `Released stock on customer order cancellation ${order.orderNumber}`,
                  referenceCode: order.orderNumber,
                  actorId: session.user.id,
                },
              });
            }
          }
        }
      });

      return successResponse({
        message: "Order cancelled successfully and reserved stock released.",
        cancelledImmediately: true,
        immediateCancelled: true,
      });
    }

    // Otherwise, create an administrative cancellation request record
    const createdReq = await db.orderCancellationRequest.create({
      data: {
        orderId: order.id,
        shopId: order.shopId,
        requestedByUserId: session.user.id,
        requesterRole: isCustomer ? "customer" : "seller",
        reasonCategory: input.reasonCategory,
        reasonDetails: input.reasonDetails,
        status: "pending_review",
      },
    });

    return successResponse({
      message: "Cancellation request submitted for administrative review.",
      cancelledImmediately: false,
      immediateCancelled: false,
      requestId: createdReq.id,
    });
  } catch (err: unknown) {
    return handleActionError(err);
  }
}

export async function openOrderDisputeAction(
  rawInput: unknown
): Promise<ActionResponse<DisputeDTO>> {
  try {
    const session = await assertAuthenticatedUser();
    const rawObj = typeof rawInput === "object" && rawInput !== null ? (rawInput as any) : {};
    const sanitizedInput = {
      orderId: rawObj.orderId,
      disputeCategory: rawObj.disputeCategory || (rawObj.reason ? "other" : "other"),
      claimDetails: rawObj.claimDetails || rawObj.description || rawObj.claim || "Customer raised an order dispute.",
      evidenceUrls: rawObj.evidenceUrls || [],
    };
    const input = openOrderDisputeSchema.parse(sanitizedInput);

    const order = await db.order.findFirst({
      where: { id: input.orderId },
    });

    if (!order) {
      throw new NotFoundError("Order not found.");
    }

    const isCustomer = order.customerId === session.user.id;
    let isSeller = false;
    if (!isCustomer) {
      const membership = await db.shopMembership.findFirst({
        where: { shopId: order.shopId, userId: session.user.id, status: "active", revokedAt: null },
        include: { permissions: { include: { permission: true } } },
      });
      const isElevated = membership?.role === "owner" || membership?.role === "manager";
      const hasPerm = Boolean(
        membership?.permissions.some((p) =>
          ["orders.manage", "orders.update_status"].includes(p.permission.code)
        )
      );
      isSeller = Boolean(membership && (isElevated || hasPerm));
    }

    if (!isCustomer && !isSeller) {
      throw new ForbiddenError("Not authorized to open a dispute on this order.");
    }

    const dispute = await db.orderDispute.create({
      data: {
        orderId: order.id,
        shopId: order.shopId,
        openedByUserId: session.user.id,
        initiatorRole: isCustomer ? "customer" : "seller",
        disputeCategory: input.disputeCategory,
        claimDetails: input.claimDetails,
        evidenceUrls: input.evidenceUrls,
        status: "open",
      },
      include: {
        opener: true,
        assignedAdmin: true,
      },
    });

    void dispatchShopStaffNotification(order.shopId, ["orders.manage"], {
      eventType: "order_dispute_opened",
      category: "order",
      entityType: "order",
      entityId: order.id,
      title: `Dispute Opened on Order ${order.orderNumber}`,
      safePreview: `A formal dispute (${input.disputeCategory}) was lodged by the customer. Showroom response requested.`,
      targetPath: "/seller/orders",
      idempotencyBaseKey: `order_dispute:${dispute.id}`,
    });

    return successResponse({
      id: dispute.id,
      orderId: dispute.orderId,
      shopId: dispute.shopId,
      openedByUserId: dispute.openedByUserId,
      openerName: dispute.opener?.displayName || null,
      initiatorRole: dispute.initiatorRole as "customer" | "seller",
      disputeCategory: dispute.disputeCategory,
      claimDetails: dispute.claimDetails,
      evidenceUrls: Array.isArray(dispute.evidenceUrls) ? (dispute.evidenceUrls as string[]) : [],
      status: dispute.status as any,
      assignedAdminId: dispute.assignedAdminId,
      assignedAdminName: dispute.assignedAdmin?.displayName || null,
      resolutionNotes: dispute.resolutionNotes,
      resolvedAt: dispute.resolvedAt?.toISOString() || null,
      createdAt: dispute.createdAt.toISOString(),
      updatedAt: dispute.updatedAt.toISOString(),
    });
  } catch (err: unknown) {
    return handleActionError(err);
  }
}

// =============================================================================
// 6. ADMIN ORDER GOVERNANCE ACTIONS
// =============================================================================
export async function listAdminOrdersAction(filters?: {
  shopId?: string;
  status?: string;
  search?: string;
  page?: number;
  limit?: number;
}): Promise<ActionResponse<OrderDTO[]>> {
  try {
    await assertPlatformPermission("orders.read");

    const where: any = {};
    if (filters?.shopId) where.shopId = filters.shopId;
    if (filters?.status && filters.status !== "all") where.status = filters.status;
    if (filters?.search && filters.search.trim()) {
      const q = filters.search.trim();
      where.OR = [
        { orderNumber: { contains: q, mode: "insensitive" } },
        { customerName: { contains: q, mode: "insensitive" } },
        { customerEmail: { contains: q, mode: "insensitive" } },
        { customerPhone: { contains: q, mode: "insensitive" } },
        { collectionPassCode: { contains: q, mode: "insensitive" } },
      ];
    }

    const orders = await db.order.findMany({
      where,
      include: {
        shop: true,
        branch: true,
        items: true,
        statusHistory: { include: { actor: true }, orderBy: { createdAt: "desc" } },
        payments: true,
        cancellationRequests: true,
        disputes: true,
        deliveryDetails: true,
        shipments: { include: { events: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    });

    return successResponse(orders.map((o) => serializeOrder(o, true)));
  } catch (err: unknown) {
    return handleActionError(err);
  }
}

export async function getAdminOrderDetailAction(
  orderId: string
): Promise<ActionResponse<OrderDTO>> {
  try {
    await assertPlatformPermission("orders.read");

    const order = await db.order.findUnique({
      where: { id: orderId },
      include: {
        shop: true,
        branch: true,
        items: true,
        statusHistory: { include: { actor: true }, orderBy: { createdAt: "desc" } },
        payments: true,
        cancellationRequests: { include: { requester: true } },
        refundRequests: { include: { requester: true } },
        disputes: { include: { opener: true, assignedAdmin: true } },
        deliveryDetails: true,
        shipments: { include: { events: true } },
      },
    });

    if (!order) {
      throw new NotFoundError("Order not found.");
    }

    return successResponse(serializeOrder(order, true));
  } catch (err: unknown) {
    return handleActionError(err);
  }
}

export async function reviewOrderCancellationRequestAction(
  rawInput: unknown
): Promise<ActionResponse<{ message: string }>> {
  try {
    const { session } = await assertPlatformPermission("orders.manage");
    const rawObj = typeof rawInput === "object" && rawInput !== null ? (rawInput as any) : {};
    const sanitizedInput = {
      requestId: rawObj.requestId,
      decision: rawObj.decision,
      adminNotes: rawObj.adminNotes || rawObj.reviewNotes || null,
    };
    const input = adminCancellationReviewSchema.parse(sanitizedInput);

    await db.$transaction(async (tx) => {
      const req = await tx.orderCancellationRequest.findUnique({
        where: { id: input.requestId },
        include: { order: { include: { items: true } } },
      });

      if (!req) {
        throw new NotFoundError("Cancellation request not found.");
      }

      if (req.status !== "pending_review") {
        throw new ValidationError("Cancellation request has already been reviewed.");
      }

      await tx.orderCancellationRequest.update({
        where: { id: req.id },
        data: {
          status: input.decision === "approve" ? "approved" : "rejected",
          reviewedByAdminId: session.user.id,
          adminNotes: input.adminNotes || null,
          reviewedAt: new Date(),
        },
      });

      if (input.decision === "approve" && req.order.status !== "cancelled") {
        await tx.order.update({
          where: { id: req.order.id },
          data: {
            status: "cancelled",
            cancellationReason: `Approved administrative cancellation: ${req.reasonDetails}`,
            cancelledBy: session.user.id,
            cancelledAt: new Date(),
            version: { increment: 1 },
          },
        });

        await tx.orderStatusHistory.create({
          data: {
            orderId: req.order.id,
            fromStatus: req.order.status,
            toStatus: "cancelled",
            actorId: session.user.id,
            actorRole: "platform_admin",
            reason: `Admin approved cancellation request: ${input.adminNotes || req.reasonDetails}`,
          },
        });

        // Release inventory
        for (const item of req.order.items) {
          if (item.productId) {
            const inv = await tx.productInventory.findFirst({
              where: { productId: item.productId, shopId: req.shopId },
            });
            if (inv && inv.quantityReserved >= item.quantity) {
              await tx.productInventory.update({
                where: { id: inv.id },
                data: { quantityReserved: { decrement: item.quantity } },
              });

              await tx.inventoryMovement.create({
                data: {
                  shopId: req.shopId,
                  productId: item.productId,
                  inventoryItemId: inv.id,
                  branchId: inv.branchId,
                  movementType: "order_cancellation_release",
                  quantityDelta: 0,
                  reservedDelta: -item.quantity,
                  beforeOnHand: inv.quantityOnHand,
                  afterOnHand: inv.quantityOnHand,
                  beforeReserved: inv.quantityReserved,
                  afterReserved: inv.quantityReserved - item.quantity,
                  reason: `Released stock on admin cancellation approval for order ${req.order.orderNumber}`,
                  referenceCode: req.order.orderNumber,
                  actorId: session.user.id,
                },
              });
            }
          }
        }
      }
    });

    return successResponse({ message: `Cancellation request ${input.decision}d successfully.` });
  } catch (err: unknown) {
    return handleActionError(err);
  }
}

export async function resolveOrderDisputeAction(
  rawInput: unknown
): Promise<ActionResponse<{ message: string }>> {
  try {
    const { session } = await assertPlatformPermission("disputes.manage");
    const rawObj = typeof rawInput === "object" && rawInput !== null ? (rawInput as any) : {};
    const sanitizedInput = {
      disputeId: rawObj.disputeId,
      status: rawObj.status || "resolved",
      resolutionNotes: rawObj.resolutionNotes,
    };
    const input = adminDisputeResolveSchema.parse(sanitizedInput);

    const dispute = await db.orderDispute.findUnique({
      where: { id: input.disputeId },
    });

    if (!dispute) {
      throw new NotFoundError("Order dispute not found.");
    }

    await db.orderDispute.update({
      where: { id: dispute.id },
      data: {
        status: input.status,
        resolutionNotes: input.resolutionNotes,
        assignedAdminId: session.user.id,
        resolvedAt: input.status === "resolved" || input.status === "dismissed" ? new Date() : null,
      },
    });

    return successResponse({ message: `Dispute status updated to '${input.status}'.` });
  } catch (err: unknown) {
    return handleActionError(err);
  }
}

export async function adminOverrideOrderStatusAction(
  arg1: string | { orderId: string; toStatus: OrderStatus; reason: string },
  arg2?: OrderStatus,
  arg3?: string
): Promise<ActionResponse<OrderDTO>> {
  try {
    const { session } = await assertPlatformPermission("orders.manage");

    let orderId: string;
    let toStatus: OrderStatus;
    let reason: string;

    if (typeof arg1 === "object" && arg1 !== null) {
      orderId = (arg1 as any).orderId;
      toStatus = (arg1 as any).toStatus;
      reason = (arg1 as any).reason;
    } else {
      orderId = arg1;
      toStatus = arg2!;
      reason = arg3!;
    }

    if (!reason || reason.trim().length < 5) {
      throw new ValidationError("A detailed administrative override reason is mandatory.");
    }

    const updated = await db.$transaction(async (tx) => {
      const existing = await tx.order.findUnique({
        where: { id: orderId },
        include: { items: true },
      });

      if (!existing) {
        throw new NotFoundError("Order not found.");
      }

      validateOrderStateTransition(
        existing.status as OrderStatus,
        toStatus,
        "platform_admin",
        reason
      );

      const res = await tx.order.update({
        where: { id: existing.id },
        data: {
          status: toStatus,
          version: { increment: 1 },
          cancellationReason: toStatus === "cancelled" ? reason : existing.cancellationReason,
          cancelledBy: toStatus === "cancelled" ? session.user.id : existing.cancelledBy,
          cancelledAt: toStatus === "cancelled" ? new Date() : existing.cancelledAt,
        },
        include: {
          shop: true,
          branch: true,
          items: true,
          statusHistory: { include: { actor: true }, orderBy: { createdAt: "desc" } },
          payments: true,
        },
      });

      await tx.orderStatusHistory.create({
        data: {
          orderId: existing.id,
          fromStatus: existing.status,
          toStatus,
          actorId: session.user.id,
          actorRole: "platform_admin",
          reason: `Administrative override: ${reason}`,
        },
      });

      return res;
    });

    void dispatchMarketplaceNotification({
      recipientUserId: updated.customerId,
      eventType:
        updated.status === "ready_for_collection"
          ? "order_ready_for_collection"
          : updated.status === "cancelled"
          ? "order_cancelled"
          : "order_status_changed",
      category: "order",
      entityType: "order",
      entityId: updated.id,
      title:
        updated.status === "ready_for_collection"
          ? `Order Ready for Inspection: ${updated.orderNumber}`
          : `Order Status Update: ${updated.orderNumber}`,
      safePreview:
        updated.status === "ready_for_collection"
          ? `Your item is ready for in-person inspection and collection at ${updated.shop.displayName}. Pass code: ${updated.collectionPassCode}.`
          : `Your order status has transitioned to ${updated.status}.`,
      targetPath: "/account",
      idempotencyBaseKey: `order_status:${updated.id}:${updated.status}`,
    });

    return successResponse(serializeOrder(updated, true));
  } catch (err: unknown) {
    return handleActionError(err);
  }
}

/**
 * Loads server-verified product pricing, purchase eligibility, fulfilment options,
 * and showroom branches for Cart Checkout (`?mode=cart`).
 */
export async function getCheckoutCartProductsAction(
  productIds: string[]
): Promise<ActionResponse<CheckoutProductItemDTO[]>> {
  try {
    await assertAuthenticatedUser();
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const validIds = Array.from(new Set(productIds.filter((id) => uuidRegex.test(id)))).slice(0, 25);

    if (validIds.length === 0) {
      return successResponse([]);
    }

    const rows = await db.product.findMany({
      where: { id: { in: validIds } },
      include: {
        shop: {
          include: {
            deliverySettings: { select: { isEnabled: true, rateType: true } },
            branches: {
              where: { status: "active" },
              orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
              select: { id: true, name: true, address: true, locality: true, isPrimary: true },
            },
          },
        },
        pricingProfile: true,
        priceSnapshots: { where: { isCurrent: true }, take: 1 },
        inventoryItems: { select: { quantityOnHand: true, quantityReserved: true } },
        images: { orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }], take: 1 },
        category: { select: { id: true, name: true, slug: true } },
      },
    });

    const byId = new Map(rows.map((r) => [r.id, r]));
    const items: CheckoutProductItemDTO[] = [];

    for (const id of validIds) {
      const product = byId.get(id);
      if (!product) continue;

      const pricingSummary = extractPublicPriceSummary({
        priceSnapshots: product.priceSnapshots,
        pricingProfile: product.pricingProfile,
      });

      const shopDeliveryConfigured = Boolean(
        product.shop.deliveryEnabled &&
          product.shop.deliverySettings?.isEnabled &&
          product.shop.deliverySettings.rateType !== "unconfigured" &&
          product.shop.deliverySettings.rateType !== "pending_quotation"
      );

      const rawMeta = (product.metadata as Record<string, unknown> | null) ?? {};
      const serializedForPolicy: any = {
        id: product.id,
        shopId: product.shopId,
        categoryId: product.categoryId,
        title: product.title,
        slug: product.slug,
        description: product.description,
        sku: product.sku,
        grossWeight: product.grossWeight ? Number(product.grossWeight) : null,
        netWeight: product.netWeight ? Number(product.netWeight) : null,
        status: product.status,
        availabilityStatus: product.availabilityStatus,
        stockMode: product.stockMode,
        trackInventory: product.trackInventory,
        fulfilmentOptions: normalizeFulfilmentOption(product.fulfilmentOptions),
        deliveryLeadDays: product.deliveryLeadDays ?? null,
        purchaseMode: normalizePurchaseMode(rawMeta.purchaseMode),
        hasInventoryRecord: product.inventoryItems.length > 0,
        inStock: product.inventoryItems.some((inv) => inv.quantityOnHand - inv.quantityReserved > 0),
        attributes: (product.attributes as Record<string, unknown>) ?? {},
        pricing: {},
        metadata: {},
        pricingSummary,
        createdAt: product.createdAt.toISOString(),
        updatedAt: product.updatedAt.toISOString(),
        category: product.category,
        shop: {
          id: product.shop.id,
          slug: product.shop.slug,
          displayName: product.shop.displayName,
          verificationStatus: product.shop.verificationStatus,
          deliveryEnabled: shopDeliveryConfigured,
        },
      };

      const policy = resolveProductPurchasePolicy(serializedForPolicy);
      const attrs = (product.attributes as Record<string, unknown> | null) ?? {};

      items.push({
        id: product.id,
        title: product.title,
        slug: product.slug,
        shopId: product.shopId,
        shopName: product.shop.displayName,
        sku: product.sku,
        metalType:
          product.pricingProfile?.metalType ||
          (typeof attrs.metal_type === "string" ? attrs.metal_type : null) ||
          (typeof attrs.metalType === "string" ? attrs.metalType : null),
        purityCode:
          product.pricingProfile?.purityCode ||
          (typeof attrs.purity === "string" ? attrs.purity : null),
        netWeight: product.netWeight ? Number(product.netWeight) : null,
        grossWeight: product.grossWeight ? Number(product.grossWeight) : null,
        imageUrl:
          sanitizePublicMediaUrl(product.images[0]?.storagePath, PLACEHOLDER_JEWELLERY_IMAGE) ||
          PLACEHOLDER_JEWELLERY_IMAGE,
        price: policy.unitPrice ?? 0,
        currency: policy.currency,
        supportsDelivery: policy.supportsDelivery,
        supportsCollection: policy.supportsCollection,
        deliveryBlockedReason: policy.deliveryBlockedReason,
        deliveryLeadDays: product.deliveryLeadDays ?? null,
        canDirectBuy:
          policy.canDirectBuy &&
          product.shop.verificationStatus === "verified" &&
          product.shop.sellingStatus === "active",
        directBuyDisabledReason:
          product.shop.verificationStatus !== "verified" || product.shop.sellingStatus !== "active"
            ? "This showroom is currently not accepting new orders."
            : policy.directBuyDisabledReason,
        branches: product.shop.branches,
      });
    }

    return successResponse(items);
  } catch (err: unknown) {
    return handleActionError(err);
  }
}
