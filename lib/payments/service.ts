// =============================================================================
// AURIVON — MODULE 09: PROVIDER-AGNOSTIC PAYMENT INTEGRATION ARCHITECTURE
// =============================================================================

import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { trackTrustedServerAnalyticsEvent } from "@/lib/analytics/events";
import { getPaymentGatewayPosture } from "@/lib/payments/config";
import {
  commitReservedInventoryOnPayment,
  restockCancelledOrderInventory,
} from "@/lib/inventory/atomic";
import { ValidationError, ConflictError, NotFoundError, AppError } from "@/lib/errors/app-error";
import type { PaymentProvider, PaymentStatus, OrderStatus } from "@/lib/orders/types";

// Development secret for testing signature verification
const DEV_WEBHOOK_SECRET =
  process.env.PAYMENT_WEBHOOK_SECRET ||
  (process.env.NODE_ENV !== "production"
    ? "aurivon_dev_webhook_signing_secret_key_32chars"
    : "");

export interface CreatePaymentIntentParams {
  orderId: string;
  shopId: string;
  customerId: string;
  amount: number;
  currency?: string;
  provider?: PaymentProvider;
  idempotencyKey?: string | null;
}

export interface PaymentIntentResult {
  paymentId: string;
  paymentReference: string;
  amount: number;
  currency: string;
  provider: PaymentProvider;
  status: PaymentStatus;
  clientSecretToken?: string;
}

export interface WebhookVerificationParams {
  provider: string;
  eventId: string;
  eventType: string;
  payload: Record<string, unknown>;
  rawBody: string;
  signatureHeader?: string | null;
}

export interface WebhookProcessingResult {
  success: boolean;
  duplicate: boolean;
  paymentId?: string;
  orderId?: string;
  status?: string;
  message: string;
}

/**
 * Verifies signed webhook payload using HMAC SHA-256 with constant-time comparison
 */
export function verifyWebhookSignature(
  rawBody: string,
  signatureHeader: string | null | undefined,
  secret: string = DEV_WEBHOOK_SECRET
): boolean {
  if (!signatureHeader || !rawBody || !secret) {
    return false;
  }

  try {
    const computedHmac = createHmac("sha256", secret).update(rawBody).digest("hex");
    const sigBuffer = Buffer.from(signatureHeader.replace(/^sha256=/, "").trim(), "hex");
    const compBuffer = Buffer.from(computedHmac, "hex");

    if (sigBuffer.length !== compBuffer.length) {
      return false;
    }

    return timingSafeEqual(sigBuffer, compBuffer);
  } catch (err) {
    logger.warn("Webhook signature comparison failed with error", { error: String(err) });
    return false;
  }
}

/**
 * Generates an HMAC SHA-256 signature for test payloads
 */
export function generateTestWebhookSignature(
  rawBody: string,
  secret: string = DEV_WEBHOOK_SECRET
): string {
  return createHmac("sha256", secret).update(rawBody).digest("hex");
}

/**
 * Initializes a payment intent record for an order
 */
export async function createPaymentIntent(
  params: CreatePaymentIntentParams
): Promise<PaymentIntentResult> {
  const {
    orderId,
    shopId,
    customerId,
    amount,
    currency = "INR",
    provider = "mock_gateway",
    idempotencyKey,
  } = params;

  if (amount <= 0) {
    throw new ValidationError("Payment amount must be greater than zero.");
  }

  if (process.env.NODE_ENV === "production") {
    const gatewayPosture = getPaymentGatewayPosture();
    if (provider === "mock_gateway" || gatewayPosture.checkoutBlocked) {
      throw new ValidationError(
        gatewayPosture.blockReason ||
          "Mock payment gateway cannot be used in production without live gateway configuration."
      );
    }
  }

  const orderRecord = await db.order.findUnique({
    where: { id: orderId },
    select: { shopId: true, customerId: true },
  });
  if (!orderRecord) {
    throw new NotFoundError("Order not found.");
  }
  const resolvedShopId = shopId || orderRecord.shopId;
  const resolvedCustomerId = customerId || orderRecord.customerId;

  const existing = await db.payment.findFirst({
    where: {
      orderId,
      status: { in: ["pending", "authorized"] },
    },
    orderBy: { createdAt: "desc" },
  });

  if (existing) {
    return {
      paymentId: existing.id,
      paymentReference: existing.paymentReference,
      amount: Number(existing.amount),
      currency: existing.currency,
      provider: existing.provider as PaymentProvider,
      status: existing.status as PaymentStatus,
    };
  }

  const now = new Date();
  const dateStr = now.toISOString().slice(0, 10).replace(/-/g, "");
  const randomSuffix = Math.random().toString(36).substring(2, 8).toUpperCase();
  const paymentReference = `PAY-${dateStr}-${randomSuffix}`;

  const payment = await db.payment.create({
    data: {
      orderId,
      shopId: resolvedShopId,
      customerId: resolvedCustomerId,
      paymentReference,
      amount,
      currency,
      provider,
      status: "pending",
      idempotencyKey: idempotencyKey || null,
    },
  });

  return {
    paymentId: payment.id,
    paymentReference: payment.paymentReference,
    amount: Number(payment.amount),
    currency: payment.currency,
    provider: payment.provider as PaymentProvider,
    status: payment.status as PaymentStatus,
  };
}

/**
 * Processes payment webhook events idempotently with duplicate prevention and order status updates
 */
export async function processPaymentWebhook(
  params: WebhookVerificationParams
): Promise<WebhookProcessingResult> {
  const { provider, eventId, eventType, payload, rawBody, signatureHeader } = params;

  // 1. Signature verification
  const isValid = verifyWebhookSignature(rawBody, signatureHeader);
  if (!isValid) {
    logger.warn("Webhook rejected due to invalid cryptographic signature", { eventId, provider });
    return {
      success: false,
      duplicate: false,
      message: "Invalid webhook signature",
    };
  }

  // 2. Duplicate webhook detection via unique event_id constraint
  const existingEvent = await db.paymentEvent.findUnique({
    where: { eventId },
  });

  if (existingEvent) {
    logger.info("Duplicate webhook event received; returning idempotent cached success", {
      eventId,
      provider,
    });
    return {
      success: true,
      duplicate: true,
      paymentId: existingEvent.paymentId || undefined,
      message: "Duplicate event already processed",
    };
  }

  // Extract payment identifiers from payload (sanitized without sensitive card numbers or CVV)
  const paymentReference = String(payload.paymentReference || payload.payment_reference || "");
  const providerPaymentId = String(payload.paymentId || payload.payment_id || "");
  const paymentStatus = String(payload.status || "");

  const payment = await db.payment.findFirst({
    where: {
      OR: [
        { paymentReference: paymentReference || undefined },
        { id: providerPaymentId || undefined },
        { providerPaymentId: providerPaymentId || undefined },
      ],
    },
    include: { order: true },
  });

  if (!payment) {
    return {
      success: false,
      duplicate: false,
      message: `No matching payment record found for reference: '${paymentReference || providerPaymentId}'`,
    };
  }

  // Execute database transaction to record event and update order/payment status atomically
  return await db.$transaction(async (tx) => {
    // Record payment event
    await tx.paymentEvent.create({
      data: {
        paymentId: payment.id,
        eventId,
        provider,
        eventType,
        signatureVerified: true,
        payload: payload as object,
      },
    });

    const isSuccessful =
      eventType === "payment.captured" ||
      eventType === "payment.authorized" ||
      paymentStatus === "captured" ||
      paymentStatus === "paid" ||
      paymentStatus === "authorized";

    if (isSuccessful) {
      // Mark payment captured
      await tx.payment.update({
        where: { id: payment.id },
        data: {
          status: "captured",
          providerPaymentId: providerPaymentId || payment.providerPaymentId,
          capturedAt: new Date(),
        },
      });

      // Update order to payment_confirmed if currently pending_payment
      if (payment.order.status === "pending_payment" || payment.order.status === "payment_failed") {
        await tx.order.update({
          where: { id: payment.order.id },
          data: {
            status: "payment_confirmed",
            paymentStatus: "paid",
            version: { increment: 1 },
          },
        });

        await commitReservedInventoryOnPayment(tx, {
          orderId: payment.order.id,
          referenceCode: payment.paymentReference,
        });

        await tx.orderStatusHistory.create({
          data: {
            orderId: payment.order.id,
            fromStatus: payment.order.status,
            toStatus: "payment_confirmed",
            actorRole: "payment_system",
            reason: `Payment verified via ${provider} webhook (Event: ${eventId})`,
            metadata: {
              eventId,
              provider,
              paymentReference: payment.paymentReference,
            },
          },
        });

        void trackTrustedServerAnalyticsEvent({
          eventName: "payment_verified",
          shopId: payment.shopId,
          userId: payment.customerId,
          metadata: {
            orderId: payment.order.id,
            provider,
          },
        });
      }

      return {
        success: true,
        duplicate: false,
        paymentId: payment.id,
        orderId: payment.order.id,
        status: "captured",
        message: "Payment successfully verified and order updated",
      };
    } else {
      // Mark payment failed
      await tx.payment.update({
        where: { id: payment.id },
        data: {
          status: "failed",
          failureReason: String(payload.failure_reason || payload.error || "Payment failed at gateway"),
        },
      });

      if (payment.order.status === "pending_payment") {
        await tx.order.update({
          where: { id: payment.order.id },
          data: {
            status: "payment_failed",
            paymentStatus: "failed",
            version: { increment: 1 },
          },
        });

        await restockCancelledOrderInventory(tx, {
          orderId: payment.order.id,
          shopId: payment.shopId,
          orderNumber: payment.order.orderNumber,
          reason: `Payment failed (${payment.paymentReference}); reserved inventory released`,
        });

        await tx.orderStatusHistory.create({
          data: {
            orderId: payment.order.id,
            fromStatus: payment.order.status,
            toStatus: "payment_failed",
            actorRole: "payment_system",
            reason: `Payment failed via ${provider} (Event: ${eventId})`,
            metadata: {
              eventId,
              provider,
              failureReason: String(payload.failure_reason || payload.error || "unknown"),
            },
          },
        });
      }

      return {
        success: true,
        duplicate: false,
        paymentId: payment.id,
        orderId: payment.order.id,
        status: "failed",
        message: "Payment failure recorded",
      };
    }
  });
}
