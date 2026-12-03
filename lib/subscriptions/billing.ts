// =============================================================================
// AURIVON — MODULE 11: SUBSCRIPTIONS & MONETISATION ARCHITECTURE
// Provider-Agnostic Billing Integration Layer & Webhook Security
// =============================================================================

import "server-only";
import { createHmac, timingSafeEqual, randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { ValidationError, ConflictError, NotFoundError } from "@/lib/errors/app-error";
import type {
  BillingReason,
  SettlementType,
  SubscriptionPaymentStatus,
} from "./types";

const DEV_BILLING_WEBHOOK_SECRET =
  process.env.BILLING_WEBHOOK_SECRET ||
  process.env.PAYMENT_WEBHOOK_SECRET ||
  (process.env.NODE_ENV !== "production"
    ? "aurivon_dev_billing_webhook_signing_secret_32bytes"
    : "");

/**
 * Verifies signed billing webhook payloads using HMAC SHA-256 with constant-time equality check.
 */
export function verifyBillingWebhookSignature(
  rawBody: string,
  signatureHeader: string | null | undefined,
  secret: string = DEV_BILLING_WEBHOOK_SECRET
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
    logger.warn("Billing webhook signature verification error", { error: String(err) });
    return false;
  }
}

/**
 * Generates an HMAC SHA-256 signature for automated test webhook fixtures.
 */
export function generateTestBillingWebhookSignature(
  rawBody: string,
  secret: string = DEV_BILLING_WEBHOOK_SECRET
): string {
  return createHmac("sha256", secret).update(rawBody).digest("hex");
}

export function generateSubscriptionInvoiceNumber(): string {
  const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const randomHex = randomBytes(3).toString("hex").toUpperCase();
  return `INV-SUB-${dateStr}-${randomHex}`;
}

export function generateSubscriptionPaymentRef(): string {
  const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const randomHex = randomBytes(4).toString("hex").toUpperCase();
  return `SUB-PAY-${dateStr}-${randomHex}`;
}

export interface CreateSubscriptionInvoiceParams {
  subscriptionId: string;
  shopId: string;
  amount: number;
  currency?: string;
  periodStart: Date;
  periodEnd: Date;
  dueDate: Date;
  billingReason?: BillingReason;
  notes?: string | null;
}

/**
 * Generates an open subscription invoice in the database.
 */
export async function createSubscriptionInvoice(
  tx: Prisma.TransactionClient,
  params: CreateSubscriptionInvoiceParams
) {
  const invoiceNumber = generateSubscriptionInvoiceNumber();
  return tx.subscriptionInvoice.create({
    data: {
      invoiceNumber,
      subscriptionId: params.subscriptionId,
      shopId: params.shopId,
      amount: params.amount,
      currency: params.currency || "INR",
      periodStart: params.periodStart,
      periodEnd: params.periodEnd,
      dueDate: params.dueDate,
      status: "open",
      billingReason: params.billingReason || "recurring_renewal",
      notes: params.notes || null,
    },
  });
}

export interface BillingWebhookParams {
  eventId: string;
  eventType: string;
  provider: string;
  paymentReference: string;
  amount: number;
  currency: string;
  status: "success" | "failed";
  rawBody: string;
  signatureHeader?: string | null;
  idempotencyKey?: string | null;
  failureReason?: string | null;
  metadata?: Record<string, unknown>;
}

export interface BillingWebhookResult {
  success: boolean;
  duplicate: boolean;
  paymentId?: string;
  invoiceId?: string;
  subscriptionId?: string;
  message: string;
}

/**
 * Processes billing gateway webhooks idempotently with cryptographic signature verification.
 */
export async function processBillingWebhook(
  params: BillingWebhookParams
): Promise<BillingWebhookResult> {
  const isValid = verifyBillingWebhookSignature(params.rawBody, params.signatureHeader);
  if (!isValid) {
    logger.warn("Billing webhook rejected: invalid cryptographic signature", {
      eventId: params.eventId,
      provider: params.provider,
    });
    return {
      success: false,
      duplicate: false,
      message: "Invalid webhook signature",
    };
  }

  // Idempotency check via idempotencyKey or paymentReference
  const existingPayment = await db.subscriptionPayment.findFirst({
    where: {
      OR: [
        { paymentReference: params.paymentReference },
        ...(params.idempotencyKey ? [{ idempotencyKey: params.idempotencyKey }] : []),
      ],
    },
    include: { invoice: true, subscription: true },
  });

  if (existingPayment && existingPayment.status === "captured") {
    logger.info("Duplicate billing webhook event received; returning idempotent cached success", {
      eventId: params.eventId,
      paymentReference: params.paymentReference,
    });
    return {
      success: true,
      duplicate: true,
      paymentId: existingPayment.id,
      invoiceId: existingPayment.invoiceId,
      subscriptionId: existingPayment.subscriptionId,
      message: "Duplicate billing event processed idempotently",
    };
  }

  // Find invoice matching the reference if exists, or via metadata
  let invoiceId = existingPayment?.invoiceId;
  let subscriptionId = existingPayment?.subscriptionId;
  let shopId = existingPayment?.shopId;

  if (!invoiceId && params.metadata?.invoiceId) {
    const inv = await db.subscriptionInvoice.findUnique({
      where: { id: String(params.metadata.invoiceId) },
    });
    if (inv) {
      invoiceId = inv.id;
      subscriptionId = inv.subscriptionId;
      shopId = inv.shopId;
    }
  }

  if (!invoiceId || !subscriptionId || !shopId) {
    return {
      success: false,
      duplicate: false,
      message: "Associated subscription invoice could not be located",
    };
  }

  const isSuccess = params.status === "success";

  const result = await db.$transaction(async (tx) => {
    let paymentRecord;
    if (existingPayment) {
      paymentRecord = await tx.subscriptionPayment.update({
        where: { id: existingPayment.id },
        data: {
          status: isSuccess ? "captured" : "failed",
          failureReason: isSuccess ? null : params.failureReason || "Payment failed at gateway",
          providerPaymentId: params.eventId,
        },
      });
    } else {
      paymentRecord = await tx.subscriptionPayment.create({
        data: {
          invoiceId,
          subscriptionId,
          shopId,
          paymentReference: params.paymentReference,
          amount: params.amount,
          currency: params.currency || "INR",
          provider: params.provider || "mock_billing_gateway",
          providerPaymentId: params.eventId,
          status: isSuccess ? "captured" : "failed",
          settlementType: "test_gateway",
          failureReason: isSuccess ? null : params.failureReason || "Payment failed at gateway",
          idempotencyKey: params.idempotencyKey || null,
        },
      });
    }

    if (isSuccess) {
      await tx.subscriptionInvoice.update({
        where: { id: invoiceId },
        data: {
          status: "paid",
          paidAt: new Date(),
        },
      });

      // Update subscription to active
      const sub = await tx.shopSubscription.findUnique({
        where: { id: subscriptionId },
      });
      if (sub && sub.status !== "active") {
        await tx.shopSubscription.update({
          where: { id: subscriptionId },
          data: {
            status: "active",
            cancelledAt: null,
            cancelAtPeriodEnd: false,
          },
        });

        await tx.subscriptionHistory.create({
          data: {
            subscriptionId,
            shopId,
            fromStatus: sub.status,
            toStatus: "active",
            reason: `Subscription activated via successful billing webhook payment (${params.paymentReference})`,
            actorType: "system",
          },
        });
      }
    }

    return paymentRecord;
  });

  return {
    success: isSuccess,
    duplicate: false,
    paymentId: result.id,
    invoiceId,
    subscriptionId,
    message: isSuccess ? "Billing payment captured successfully" : "Billing payment recorded as failed",
  };
}
