// =============================================================================
// AURIVON — MODULE 11: SUBSCRIPTIONS & MONETISATION ARCHITECTURE
// Zod Validation Schemas
// =============================================================================

import { z } from "zod";
import {
  SUBSCRIPTION_STATUSES,
  BILLING_INTERVALS,
  PLAN_STATUSES,
  SETTLEMENT_TYPES,
  ADJUSTMENT_TYPES,
} from "./types";

export const PlanEntitlementsSchema = z.object({
  maxActiveListings: z.number().int().nonnegative().default(50),
  maxStaffAccounts: z.number().int().nonnegative().default(3),
  maxBranches: z.number().int().nonnegative().default(1),
  allowBulkImport: z.boolean().default(false),
  allowAdvancedAnalytics: z.boolean().default(false),
  allowCustomStorefront: z.boolean().default(false),
  allowFeaturedPromotions: z.boolean().default(false),
}).passthrough();

export const CreatePlanSchema = z.object({
  code: z
    .string()
    .min(3, "Plan code must be at least 3 characters")
    .max(50)
    .regex(/^[a-z0-9_-]+$/, "Plan code must only contain lowercase letters, numbers, hyphens, and underscores"),
  name: z.string().min(2, "Plan name must be at least 2 characters").max(100),
  description: z.string().max(500).optional(),
  billingInterval: z.enum(BILLING_INTERVALS).default("monthly"),
  currency: z.string().length(3).default("INR"),
  price: z.number().nonnegative("Price must be 0 or greater"),
  introductoryPrice: z.number().nonnegative().nullable().optional(),
  trialPeriodDays: z.number().int().nonnegative().default(0),
  gracePeriodDays: z.number().int().nonnegative().default(7),
  status: z.enum(PLAN_STATUSES).default("draft"),
  isPublic: z.boolean().default(true),
  entitlements: PlanEntitlementsSchema.optional(),
  metadata: z.record(z.unknown()).optional(),
});

export const UpdatePlanSchema = z.object({
  name: z.string().min(2).max(100).optional(),
  description: z.string().max(500).nullable().optional(),
  price: z.number().nonnegative().optional(),
  introductoryPrice: z.number().nonnegative().nullable().optional(),
  trialPeriodDays: z.number().int().nonnegative().optional(),
  gracePeriodDays: z.number().int().nonnegative().optional(),
  status: z.enum(PLAN_STATUSES).optional(),
  isPublic: z.boolean().optional(),
  entitlements: PlanEntitlementsSchema.optional(),
  metadata: z.record(z.unknown()).optional(),
});

export const SubscribePlanSchema = z.object({
  shopId: z.string().uuid("Invalid shop ID"),
  planId: z.string().uuid("Invalid plan ID"),
  billingInterval: z.enum(BILLING_INTERVALS).default("monthly"),
  autoRenew: z.boolean().default(true),
});

export const CancelSubscriptionSchema = z.object({
  shopId: z.string().uuid("Invalid shop ID"),
  reason: z.string().min(5, "Cancellation reason must be at least 5 characters").max(500),
  cancelAtPeriodEnd: z.boolean().default(true),
});

export const SubmitManualSettlementSchema = z.object({
  shopId: z.string().uuid("Invalid shop ID"),
  invoiceId: z.string().uuid("Invalid invoice ID"),
  amount: z.number().positive("Amount must be greater than zero"),
  settlementType: z.enum(SETTLEMENT_TYPES).default("manual_bank_transfer"),
  manualReference: z.string().min(3, "Reference must be at least 3 characters").max(100),
  manualNotes: z.string().max(500).optional(),
});

export const ReviewManualSettlementSchema = z.object({
  paymentId: z.string().uuid("Invalid payment ID"),
  decision: z.enum(["confirm", "reject"]),
  notes: z.string().max(500).optional(),
});

export const AdminSubscriptionAdjustmentSchema = z.object({
  shopId: z.string().uuid("Invalid shop ID"),
  subscriptionId: z.string().uuid("Invalid subscription ID"),
  adjustmentType: z.enum(ADJUSTMENT_TYPES),
  reason: z.string().min(5, "Adjustment reason must be at least 5 characters").max(500),
  details: z.record(z.unknown()).default({}),
});

export const AdminStatusOverrideSchema = z.object({
  shopId: z.string().uuid("Invalid shop ID"),
  subscriptionId: z.string().uuid("Invalid subscription ID"),
  targetStatus: z.enum(SUBSCRIPTION_STATUSES),
  reason: z.string().min(5, "Override reason must be at least 5 characters").max(500),
});

