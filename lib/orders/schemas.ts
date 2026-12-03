// =============================================================================
// AURIVON — MODULE 09: ORDER VALIDATION SCHEMAS
// =============================================================================

import { z } from "zod";

export const ORDER_STATUSES = [
  "pending_payment",
  "payment_confirmed",
  "seller_accepted",
  "processing",
  "ready_for_collection",
  "ready_for_dispatch",
  "dispatched",
  "in_transit",
  "out_for_delivery",
  "delivery_attempt_failed",
  "delivered",
  "completed",
  "cancelled",
  "payment_failed",
  "return_initiated",
  "returned_to_origin",
] as const;

export const PAYMENT_STATUSES = [
  "unpaid",
  "pending",
  "paid",
  "partially_refunded",
  "refunded",
  "failed",
] as const;

export const PAYMENT_PROVIDERS = [
  "mock_gateway",
  "manual_in_store",
  "razorpay_dev",
  "upi_dev",
] as const;

export const CANCELLATION_REASONS = [
  "customer_changed_mind",
  "incorrect_item",
  "delivery_delay",
  "pricing_dispute",
  "seller_out_of_stock",
  "customer_unreachable",
  "other",
] as const;

export const DISPUTE_CATEGORIES = [
  "product_condition",
  "purity_mismatch",
  "pricing_conflict",
  "collection_issue",
  "other",
] as const;

export const checkoutMultiVendorSchema = z.object({
  items: z
    .array(
      z.object({
        productId: z.string().uuid("Valid product ID required"),
        quantity: z.number().int().min(1).max(10),
        selectedAttributes: z.record(z.unknown()).default({}),
        fulfilmentType: z
          .enum(["in_store_collection", "showroom_handover", "home_delivery"])
          .default("in_store_collection"),
        branchId: z.string().uuid().optional().nullable(),
        customerAddressId: z.string().uuid().optional().nullable(),
        deliveryAddress: z
          .object({
            recipientName: z.string().trim().min(2),
            phone: z.string().trim().min(10),
            alternatePhone: z.string().trim().optional().nullable(),
            addressLine1: z.string().trim().min(5),
            addressLine2: z.string().trim().optional().nullable(),
            landmark: z.string().trim().optional().nullable(),
            city: z.string().trim().min(2),
            district: z.string().trim().optional().nullable(),
            state: z.string().trim().min(2),
            postalCode: z.string().trim().min(6),
            country: z.string().trim().default("IN"),
          })
          .optional()
          .nullable(),
      })
    )
    .min(1, "At least one item required for checkout"),
  customerNotes: z.string().trim().max(500).optional().nullable(),
  idempotencyKey: z.string().trim().max(100).optional().nullable(),
});

export const checkoutProductSchema = z.object({
  productId: z.string().uuid("Valid product ID required"),
  quantity: z.number().int().min(1, "Minimum quantity is 1").max(10, "Maximum 10 pieces per single checkout"),
  selectedAttributes: z.record(z.unknown()).default({}),
  fulfilmentType: z.enum(["in_store_collection", "showroom_handover", "home_delivery"]).default("in_store_collection"),
  branchId: z.string().uuid("Valid showroom branch ID required").optional().nullable(),
  customerAddressId: z.string().uuid("Valid saved address ID required").optional().nullable(),
  deliveryAddress: z
    .object({
      recipientName: z.string().trim().min(2),
      phone: z.string().trim().min(10),
      alternatePhone: z.string().trim().optional().nullable(),
      addressLine1: z.string().trim().min(5),
      addressLine2: z.string().trim().optional().nullable(),
      landmark: z.string().trim().optional().nullable(),
      city: z.string().trim().min(2),
      district: z.string().trim().optional().nullable(),
      state: z.string().trim().min(2),
      postalCode: z.string().trim().min(6),
      country: z.string().trim().default("IN"),
    })
    .optional()
    .nullable(),
  customerNotes: z.string().trim().max(500, "Notes cannot exceed 500 characters").optional().nullable(),
  idempotencyKey: z.string().trim().max(100).optional().nullable(),
});

export const convertQuotationToOrderSchema = z.object({
  quotationId: z.string().uuid("Valid quotation ID required"),
  branchId: z.string().uuid("Valid showroom branch ID required").optional().nullable(),
  customerNotes: z.string().trim().max(500, "Notes cannot exceed 500 characters").optional().nullable(),
  idempotencyKey: z.string().trim().max(100).optional().nullable(),
  expectedVersion: z.number().int().min(1).optional(),
});

export const orderStatusTransitionSchema = z.object({
  orderId: z.string().uuid("Valid order ID required"),
  toStatus: z.enum(ORDER_STATUSES),
  reason: z.string().trim().max(500).optional().nullable(),
  expectedVersion: z.number().int().min(1).optional(),
});

export const completeOrderCollectionSchema = z.object({
  orderId: z.string().uuid("Valid order ID required"),
  collectionPassCode: z.string().trim().min(4, "Collection pass code required").max(30),
  notes: z.string().trim().max(500).optional().nullable(),
});

export const requestCancellationSchema = z.object({
  orderId: z.string().uuid("Valid order ID required"),
  reasonCategory: z.enum(CANCELLATION_REASONS),
  reasonDetails: z.string().trim().min(5, "Reason details must be at least 5 characters").max(1000),
});

export const requestRefundSchema = z.object({
  orderId: z.string().uuid("Valid order ID required"),
  paymentId: z.string().uuid().optional().nullable(),
  amount: z.number().positive("Refund amount must be positive"),
  reason: z.string().trim().min(5, "Reason must be at least 5 characters").max(500),
});

export const openOrderDisputeSchema = z.object({
  orderId: z.string().uuid("Valid order ID required"),
  disputeCategory: z.enum(DISPUTE_CATEGORIES),
  claimDetails: z.string().trim().min(10, "Claim details must be at least 10 characters").max(2000),
  evidenceUrls: z.array(z.string().url("Invalid evidence URL")).max(5).default([]),
});

export const adminCancellationReviewSchema = z.object({
  requestId: z.string().uuid("Valid request ID required"),
  decision: z.enum(["approve", "reject"]),
  adminNotes: z.string().trim().max(1000).optional().nullable(),
});

export const adminRefundReviewSchema = z.object({
  requestId: z.string().uuid("Valid request ID required"),
  decision: z.enum(["approve", "reject", "mark_processed"]),
  adminNotes: z.string().trim().max(1000).optional().nullable(),
});

export const adminDisputeResolveSchema = z.object({
  disputeId: z.string().uuid("Valid dispute ID required"),
  status: z.enum(["under_investigation", "resolved", "dismissed"]),
  resolutionNotes: z.string().trim().min(5, "Resolution notes required").max(2000),
});

