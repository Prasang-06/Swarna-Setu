// =============================================================================
// AURIVON — MODULE 11: SUBSCRIPTIONS & MONETISATION ARCHITECTURE
// Types & Domain Interfaces
// =============================================================================

export const SUBSCRIPTION_STATUSES = [
  "pending",
  "trialing",
  "active",
  "past_due",
  "grace_period",
  "suspended",
  "cancelled",
  "expired",
] as const;

export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

export const BILLING_INTERVALS = [
  "monthly",
  "quarterly",
  "annual",
  "lifetime",
  "custom",
] as const;

export type BillingInterval = (typeof BILLING_INTERVALS)[number];

export const PLAN_STATUSES = ["draft", "active", "inactive", "archived"] as const;

export type PlanStatus = (typeof PLAN_STATUSES)[number];

export const INVOICE_STATUSES = [
  "draft",
  "open",
  "paid",
  "uncollectible",
  "void",
] as const;

export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export const SUBSCRIPTION_PAYMENT_STATUSES = [
  "pending",
  "authorized",
  "captured",
  "failed",
  "refunded",
] as const;

export type SubscriptionPaymentStatus = (typeof SUBSCRIPTION_PAYMENT_STATUSES)[number];

export const SETTLEMENT_TYPES = [
  "manual_bank_transfer",
  "test_gateway",
  "admin_waiver",
  "mock_gateway",
] as const;

export type SettlementType = (typeof SETTLEMENT_TYPES)[number];

export const BILLING_REASONS = [
  "initial_activation",
  "recurring_renewal",
  "upgrade",
  "downgrade",
  "manual_adjustment",
] as const;

export type BillingReason = (typeof BILLING_REASONS)[number];

export const ADJUSTMENT_TYPES = [
  "grace_extension",
  "waiver",
  "credit",
  "status_override",
  "entitlement_override",
] as const;

export type AdjustmentType = (typeof ADJUSTMENT_TYPES)[number];

export interface PlanEntitlements {
  maxActiveListings: number;
  maxStaffAccounts: number;
  maxBranches: number;
  allowBulkImport: boolean;
  allowAdvancedAnalytics: boolean;
  allowCustomStorefront: boolean;
  allowFeaturedPromotions: boolean;
  [key: string]: unknown;
}

export const DEFAULT_PLAN_ENTITLEMENTS: PlanEntitlements = {
  maxActiveListings: 50,
  maxStaffAccounts: 10,
  maxBranches: 5,
  allowBulkImport: true,
  allowAdvancedAnalytics: false,
  allowCustomStorefront: false,
  allowFeaturedPromotions: false,
};

export interface SerializedSubscriptionPlan {
  id: string;
  code: string;
  name: string;
  description: string | null;
  billingInterval: BillingInterval;
  currency: string;
  price: number;
  introductoryPrice: number | null;
  trialPeriodDays: number;
  gracePeriodDays: number;
  status: PlanStatus;
  isPublic: boolean;
  version: number;
  entitlements: PlanEntitlements;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface SerializedShopSubscription {
  id: string;
  shopId: string;
  planId: string;
  status: SubscriptionStatus;
  billingInterval: BillingInterval;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  trialEndsAt: string | null;
  gracePeriodEndsAt: string | null;
  cancelledAt: string | null;
  cancelAtPeriodEnd: boolean;
  endedAt: string | null;
  customEntitlements: Partial<PlanEntitlements> | null;
  autoRenew: boolean;
  createdAt: string;
  updatedAt: string;
  plan?: SerializedSubscriptionPlan;
}

export interface ShopEntitlementUsage {
  entitlements: PlanEntitlements;
  usage: {
    activeListings: number;
    staffAccounts: number;
    branches: number;
  };
  remaining: {
    activeListings: number;
    staffAccounts: number;
    branches: number;
  };
  isSuspended: boolean;
  isInGracePeriod: boolean;
  status: SubscriptionStatus;
}

export interface SerializedSubscriptionInvoice {
  id: string;
  invoiceNumber: string;
  subscriptionId: string;
  shopId: string;
  amount: number;
  currency: string;
  periodStart: string;
  periodEnd: string;
  dueDate: string;
  status: InvoiceStatus;
  paidAt: string | null;
  billingReason: BillingReason;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SerializedSubscriptionPayment {
  id: string;
  invoiceId: string;
  subscriptionId: string;
  shopId: string;
  paymentReference: string;
  amount: number;
  currency: string;
  provider: string;
  providerPaymentId: string | null;
  status: SubscriptionPaymentStatus;
  settlementType: SettlementType;
  manualReference: string | null;
  manualNotes: string | null;
  manualVerifiedBy: string | null;
  manualVerifiedAt: string | null;
  failureReason: string | null;
  idempotencyKey: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SerializedSubscriptionHistory {
  id: string;
  subscriptionId: string;
  shopId: string;
  fromStatus: string | null;
  toStatus: string;
  fromPlanId: string | null;
  toPlanId: string | null;
  reason: string;
  actorId: string | null;
  actorType: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface SerializedSubscriptionAdjustment {
  id: string;
  subscriptionId: string;
  shopId: string;
  adjustmentType: AdjustmentType;
  reason: string;
  details: Record<string, unknown>;
  authorizedBy: string;
  createdAt: string;
}

