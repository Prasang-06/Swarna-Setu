// =============================================================================
// AURIVON — MODULE 09B: SHIPMENT LIFECYCLE & DISPATCH MANAGEMENT SERVICE
// =============================================================================

import "server-only";
import { db } from "@/lib/db";
import { ValidationError, NotFoundError, ForbiddenError, ConflictError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger";
import {
  dispatchMarketplaceNotification,
  dispatchShopStaffNotification,
} from "@/lib/notifications/service";
import type { ShipmentDTO, ShipmentEventDTO, ShipmentStatus } from "./types";
import { getCourierAdapter } from "./courier/registry";
import { validateOrderStateTransition } from "@/lib/orders/state-machine";

export function serializeShipment(row: any): ShipmentDTO {
  return {
    id: row.id,
    orderId: row.orderId,
    shopId: row.shopId,
    shipmentNumber: row.shipmentNumber,
    courierProvider: row.courierProvider,
    serviceType: row.serviceType,
    awbNumber: row.awbNumber,
    trackingUrl: row.trackingUrl,
    shippingLabelUrl: row.shippingLabelUrl,
    status: row.status as ShipmentStatus,
    dispatchDate: row.dispatchDate ? row.dispatchDate.toISOString() : null,
    estimatedDelivery: row.estimatedDelivery ? row.estimatedDelivery.toISOString() : null,
    deliveredAt: row.deliveredAt ? row.deliveredAt.toISOString() : null,
    deliveryPasscode: row.deliveryPasscode,
    deliveryPasscodeVerifiedAt: row.deliveryPasscodeVerifiedAt
      ? row.deliveryPasscodeVerifiedAt.toISOString()
      : null,
    recipientSignature: row.recipientSignature,
    weightGrams: row.weightGrams ? Number(row.weightGrams) : null,
    dimensionsCm: (row.dimensionsCm as Record<string, unknown>) || null,
    failureReason: row.failureReason,
    metadata: (row.metadata as Record<string, unknown>) || {},
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    events: (row.events || []).map((e: any) => ({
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
  };
}

/**
 * Creates a new shipment for an order in home_delivery mode.
 */
export async function createShipmentForOrder(params: {
  orderId: string;
  shopId: string;
  courierProvider?: string;
  serviceType?: string;
  awbNumber?: string | null;
  trackingUrl?: string | null;
  shippingLabelUrl?: string | null;
  estimatedDelivery?: Date | null;
  actorUserId: string;
}): Promise<ShipmentDTO> {
  const { orderId, shopId, courierProvider = "manual_dispatch", actorUserId } = params;

  return db.$transaction(async (tx) => {
    const order = await tx.order.findUnique({
      where: { id: orderId },
      include: {
        deliveryDetails: true,
        items: true,
        shipments: true,
      },
    });

    if (!order) {
      throw new NotFoundError("Order not found.");
    }

    if (order.shopId !== shopId) {
      throw new ForbiddenError("Order does not belong to this showroom.");
    }

    if (order.fulfilmentType !== "home_delivery") {
      throw new ValidationError(
        "Shipments can only be created for orders configured with 'home_delivery'."
      );
    }

    if (order.status === "cancelled" || order.status === "completed") {
      throw new ValidationError(`Cannot create shipment for order in terminal status '${order.status}'.`);
    }

    const adapter = getCourierAdapter(courierProvider);

    const adapterResult = await adapter.createShipment({
      orderId,
      shopId,
      deliveryDetails: order.deliveryDetails as any,
      items: order.items.map((i) => ({
        productName: i.productName,
        sku: i.sku,
        quantity: i.quantity,
        price: Number(i.unitPrice),
      })),
      declaredValue: Number(order.totalAmount),
    });

    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    const randomHex = Math.random().toString(36).substring(2, 8).toUpperCase();
    const shipmentNumber = adapterResult.shipmentNumber || `SHP-${dateStr}-${randomHex}`;
    const awbNumber = params.awbNumber || adapterResult.awbNumber;
    const trackingUrl = params.trackingUrl || adapterResult.trackingUrl || null;
    const deliveryPasscode = adapterResult.deliveryPasscode || Math.floor(100000 + Math.random() * 900000).toString();

    const shipment = await tx.shipment.create({
      data: {
        orderId,
        shopId,
        shipmentNumber,
        courierProvider,
        serviceType: params.serviceType || "standard",
        awbNumber,
        trackingUrl,
        shippingLabelUrl: params.shippingLabelUrl || adapterResult.shippingLabelUrl || null,
        status: "manifested",
        estimatedDelivery: params.estimatedDelivery || adapterResult.estimatedDeliveryDate || null,
        deliveryPasscode,
        metadata: (adapterResult.rawResponse || {}) as any,
        events: {
          create: {
            eventCode: "manifested",
            eventStatus: "manifested",
            description: "Shipment manifested and ready for dispatch.",
            occurredAt: new Date(),
            source: "seller_manual",
          },
        },
      },
      include: { events: true },
    });

    // Update order status to ready_for_dispatch if it was in seller_accepted or processing
    if (order.status === "seller_accepted" || order.status === "processing") {
      validateOrderStateTransition(order.status as any, "ready_for_dispatch", "seller");

      await tx.order.update({
        where: { id: orderId },
        data: {
          status: "ready_for_dispatch",
          version: { increment: 1 },
          statusHistory: {
            create: {
              fromStatus: order.status,
              toStatus: "ready_for_dispatch",
              actorId: actorUserId,
              actorRole: "seller",
              reason: `Shipment ${shipmentNumber} generated. Order packed and ready for dispatch.`,
            },
          },
        },
      });

      void dispatchMarketplaceNotification({
        recipientUserId: order.customerId,
        eventType: "order_ready_for_dispatch",
        category: "order",
        entityType: "order",
        entityId: order.id,
        title: `Order Ready for Dispatch: ${order.orderNumber}`,
        safePreview: `Your jewellery order has been packed securely and is prepared for courier dispatch.`,
        targetPath: "/account",
        idempotencyBaseKey: `order_ready_for_dispatch:${order.id}:${shipment.id}`,
      });
    }

    return serializeShipment(shipment);
  });
}

/**
 * Records physical courier handover / dispatch with tracking information.
 */
export async function recordShipmentDispatch(params: {
  shipmentId: string;
  shopId: string;
  awbNumber: string;
  trackingUrl?: string | null;
  courierProvider?: string;
  dispatchNotes?: string;
  actorUserId: string;
}): Promise<ShipmentDTO> {
  const { shipmentId, shopId, awbNumber, trackingUrl, courierProvider, dispatchNotes, actorUserId } = params;

  return db.$transaction(async (tx) => {
    const shipment = await tx.shipment.findUnique({
      where: { id: shipmentId },
      include: { order: true, events: true },
    });

    if (!shipment) {
      throw new NotFoundError("Shipment not found.");
    }

    if (shipment.shopId !== shopId) {
      throw new ForbiddenError("Shipment does not belong to this showroom.");
    }

    if (shipment.status !== "manifested") {
      throw new ValidationError(
        `Cannot dispatch shipment in current status '${shipment.status}'. Expected 'manifested'.`
      );
    }

    const now = new Date();

    const updatedShipment = await tx.shipment.update({
      where: { id: shipmentId },
      data: {
        status: "dispatched",
        awbNumber,
        trackingUrl: trackingUrl || shipment.trackingUrl,
        courierProvider: courierProvider || shipment.courierProvider,
        dispatchDate: now,
        events: {
          create: {
            eventCode: "dispatched",
            eventStatus: "dispatched",
            description: dispatchNotes || `Dispatched via ${courierProvider || shipment.courierProvider}. AWB: ${awbNumber}`,
            occurredAt: now,
            source: "seller_manual",
          },
        },
      },
      include: { events: true },
    });

    // Advance order to dispatched
    validateOrderStateTransition(shipment.order.status as any, "dispatched", "seller");

    await tx.order.update({
      where: { id: shipment.orderId },
      data: {
        status: "dispatched",
        version: { increment: 1 },
        statusHistory: {
          create: {
            fromStatus: shipment.order.status,
            toStatus: "dispatched",
            actorId: actorUserId,
            actorRole: "seller",
            reason: `Handed over to courier. AWB: ${awbNumber}`,
          },
        },
      },
    });

    void dispatchMarketplaceNotification({
      recipientUserId: shipment.order.customerId,
      eventType: "order_dispatched",
      category: "order",
      entityType: "order",
      entityId: shipment.order.id,
      title: `Order Dispatched: ${shipment.order.orderNumber}`,
      safePreview: `Your jewellery order has been dispatched via ${updatedShipment.courierProvider}. Tracking AWB: ${awbNumber}.`,
      targetPath: "/account",
      idempotencyBaseKey: `order_dispatched:${shipment.order.id}:${shipment.id}`,
    });

    return serializeShipment(updatedShipment);
  });
}

/**
 * Ingests a shipment tracking event (from webhook or authorized staff update).
 * Enforces idempotency via unique database constraint.
 */
export async function recordShipmentEvent(params: {
  shipmentId: string;
  eventCode: string;
  eventStatus: ShipmentStatus;
  location?: string | null;
  description: string;
  occurredAt?: Date;
  source: "courier_webhook" | "seller_manual" | "admin_override";
  rawPayload?: Record<string, unknown>;
  failureReason?: string | null;
  recipientSignature?: string | null;
}): Promise<ShipmentDTO> {
  const {
    shipmentId,
    eventCode,
    eventStatus,
    location,
    description,
    occurredAt = new Date(),
    source,
    rawPayload = {},
    failureReason,
    recipientSignature,
  } = params;

  return db.$transaction(async (tx) => {
    const shipment = await tx.shipment.findUnique({
      where: { id: shipmentId },
      include: { order: true, events: true },
    });

    if (!shipment) {
      throw new NotFoundError("Shipment not found.");
    }

    // Check duplicate event via deduplication key
    const existingEvent = await tx.shipmentEvent.findFirst({
      where: {
        shipmentId,
        eventCode,
        occurredAt,
      },
    });

    if (existingEvent) {
      logger.info("Duplicate courier webhook event received; returning existing shipment state", {
        shipmentId,
        eventCode,
      });
      return serializeShipment(shipment);
    }

    await tx.shipmentEvent.create({
      data: {
        shipmentId,
        eventCode,
        eventStatus,
        location: location || null,
        description,
        occurredAt,
        source,
        rawPayload: rawPayload as any,
      },
    });

    const isDelivered = eventStatus === "delivered";

    const updatedShipment = await tx.shipment.update({
      where: { id: shipmentId },
      data: {
        status: eventStatus,
        deliveredAt: isDelivered ? occurredAt : shipment.deliveredAt,
        recipientSignature: recipientSignature || shipment.recipientSignature,
        failureReason: failureReason || shipment.failureReason,
      },
      include: { events: true },
    });

    // Map shipment status to order status if valid
    const targetOrderStatusMap: Partial<Record<ShipmentStatus, string>> = {
      in_transit: "in_transit",
      out_for_delivery: "out_for_delivery",
      delivery_attempt_failed: "delivery_attempt_failed",
      delivered: "delivered",
      return_initiated: "return_initiated",
      returned_to_origin: "returned_to_origin",
    };

    const targetOrderStatus = targetOrderStatusMap[eventStatus];
    if (targetOrderStatus && targetOrderStatus !== shipment.order.status) {
      try {
        validateOrderStateTransition(
          shipment.order.status as any,
          targetOrderStatus as any,
          source === "courier_webhook" ? "payment_system" : "seller"
        );

        await tx.order.update({
          where: { id: shipment.orderId },
          data: {
            status: targetOrderStatus,
            version: { increment: 1 },
            statusHistory: {
              create: {
                fromStatus: shipment.order.status,
                toStatus: targetOrderStatus,
                actorRole: source === "courier_webhook" ? "courier_system" : "seller",
                reason: description,
              },
            },
          },
        });

        // Trigger notification
        const notificationEventTypeMap: Record<string, string> = {
          in_transit: "order_in_transit",
          out_for_delivery: "order_out_for_delivery",
          delivery_attempt_failed: "order_delivery_attempt_failed",
          delivered: "order_delivered",
          return_initiated: "order_return_initiated",
          returned_to_origin: "order_returned_to_origin",
        };

        const eventType = notificationEventTypeMap[targetOrderStatus];
        if (eventType) {
          const passCodeHint =
            targetOrderStatus === "out_for_delivery" && shipment.deliveryPasscode
              ? ` Your delivery security passcode is: ${shipment.deliveryPasscode}.`
              : "";

          void dispatchMarketplaceNotification({
            recipientUserId: shipment.order.customerId,
            eventType: eventType as any,
            category: "order",
            entityType: "order",
            entityId: shipment.order.id,
            title: `Delivery Update: ${shipment.order.orderNumber}`,
            safePreview: `${description}.${passCodeHint}`,
            targetPath: "/account",
            idempotencyBaseKey: `shipment_event:${shipment.id}:${eventCode}:${occurredAt.getTime()}`,
          });
        }
      } catch (err) {
        logger.warn("Could not transition order status automatically from shipment event", {
          orderId: shipment.orderId,
          currentStatus: shipment.order.status,
          targetStatus: targetOrderStatus,
          error: String(err),
        });
      }
    }

    return serializeShipment(updatedShipment);
  });
}

/**
 * Verifies customer OTP / delivery passcode and marks order completed.
 * Permanently deducts reserved stock from inventory movements.
 */
export async function verifyDeliveryPasscodeAndComplete(params: {
  orderId: string;
  shipmentId: string;
  passcode: string;
  recipientSignature?: string;
  actorUserId: string;
  actorRole: "seller" | "platform_admin";
}): Promise<ShipmentDTO> {
  const { orderId, shipmentId, passcode, recipientSignature, actorUserId, actorRole } = params;

  return db.$transaction(async (tx) => {
    const shipment = await tx.shipment.findUnique({
      where: { id: shipmentId },
      include: {
        order: {
          include: {
            items: true,
          },
        },
        events: true,
      },
    });

    if (!shipment || shipment.orderId !== orderId) {
      throw new NotFoundError("Shipment or associated order not found.");
    }

    if (shipment.status === "delivered") {
      throw new ConflictError("Shipment has already been verified and delivered.");
    }

    if (!shipment.deliveryPasscode) {
      throw new ValidationError("No delivery confirmation passcode is registered for this shipment.");
    }

    if (shipment.deliveryPasscode.trim() !== passcode.trim()) {
      throw new ValidationError("Invalid delivery passcode. Verification failed.");
    }

    const now = new Date();

    const updatedShipment = await tx.shipment.update({
      where: { id: shipmentId },
      data: {
        status: "delivered",
        deliveredAt: now,
        deliveryPasscodeVerifiedAt: now,
        recipientSignature: recipientSignature || shipment.recipientSignature || "OTP Verified Handover",
        events: {
          create: {
            eventCode: "delivered",
            eventStatus: "delivered",
            description: "Shipment delivered successfully. Customer OTP verified at destination.",
            occurredAt: now,
            source: "seller_manual",
          },
        },
      },
      include: { events: true },
    });

    // Transition order to delivered and completed
    validateOrderStateTransition(shipment.order.status as any, "delivered", actorRole);

    await tx.order.update({
      where: { id: orderId },
      data: {
        status: "completed",
        collectedAt: now,
        collectedByStaffId: actorUserId,
        version: { increment: 1 },
        statusHistory: {
          create: [
            {
              fromStatus: shipment.order.status,
              toStatus: "delivered",
              actorId: actorUserId,
              actorRole,
              reason: "Home delivery confirmed with verified OTP.",
            },
            {
              fromStatus: "delivered",
              toStatus: "completed",
              actorId: actorUserId,
              actorRole,
              reason: "Order fulfilled and completed.",
            },
          ],
        },
      },
    });

    // Permanently deduct stock for order items (convert order_reservation -> order_fulfillment)
    for (const item of shipment.order.items) {
      if (!item.productId) continue;

      const inventory = await tx.productInventory.findFirst({
        where: { productId: item.productId, shopId: item.shopId },
      });

      if (inventory) {
        const newOnHand = Math.max(0, inventory.quantityOnHand - item.quantity);
        const newReserved = Math.max(0, inventory.quantityReserved - item.quantity);

        await tx.productInventory.update({
          where: { id: inventory.id },
          data: {
            quantityOnHand: newOnHand,
            quantityReserved: newReserved,
          },
        });

        await tx.inventoryMovement.create({
          data: {
            shopId: item.shopId,
            productId: item.productId,
            inventoryItemId: inventory.id,
            movementType: "order_fulfillment",
            quantityDelta: -item.quantity,
            reservedDelta: -item.quantity,
            beforeOnHand: inventory.quantityOnHand,
            afterOnHand: newOnHand,
            beforeReserved: inventory.quantityReserved,
            afterReserved: newReserved,
            reason: `Home delivery fulfilled for order ${shipment.order.orderNumber}. Stock permanently deducted.`,
            referenceCode: shipment.shipmentNumber,
            actorId: actorUserId,
          },
        });
      }
    }

    void dispatchMarketplaceNotification({
      recipientUserId: shipment.order.customerId,
      eventType: "order_delivered",
      category: "order",
      entityType: "order",
      entityId: shipment.order.id,
      title: `Delivery Confirmed: ${shipment.order.orderNumber}`,
      safePreview: `Your jewellery order has been delivered and fulfilled. Thank you for shopping with AURIVON.`,
      targetPath: "/account",
      idempotencyBaseKey: `delivery_completed:${shipment.order.id}:${shipment.id}`,
    });

    return serializeShipment(updatedShipment);
  });
}
