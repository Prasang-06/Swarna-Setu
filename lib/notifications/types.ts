export const NOTIFICATION_CATEGORIES = [
  "enquiry",
  "custom_request",
  "quotation",
  "order",
  "payment",
  "inventory",
  "moderation",
  "security",
  "broadcast",
  "subscription",
] as const;

export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export const MARKETPLACE_NOTIFICATION_EVENTS = [
  // Module 04: Onboarding & KYC
  "showroom_application_submitted",
  "showroom_application_approved",
  "showroom_application_rejected",
  "showroom_application_revision_required",
  "showroom_kyc_approved",
  "showroom_kyc_rejected",
  "showroom_staff_invited",

  // Module 05: Product Catalogue & Inventory
  "product_created_review",
  "product_approved",
  "product_rejected",
  "inventory_low_stock",
  "inventory_out_of_stock",

  // Module 07: Customer Engagement & Custom Requests
  "new_enquiry",
  "new_custom_request",
  "seller_response",
  "quotation_issued",
  "quotation_revised",
  "quotation_accepted",
  "quotation_declined",
  "quotation_revision_requested",
  "quotation_withdrawn",

  // Module 08: Platform Governance & Admin
  "admin_broadcast",
  "account_suspended",
  "account_activated",
  "showroom_suspended",

  // Module 09: Orders, Fulfilment & Payments
  "order_created",
  "order_payment_confirmed",
  "order_status_changed",
  "order_ready_for_collection",
  "order_collected",
  "order_cancelled",
  "order_dispute_opened",
  "order_refund_issued",

  // Module 09B: Home Delivery & Fulfilment
  "order_ready_for_dispatch",
  "order_dispatched",
  "order_in_transit",
  "order_out_for_delivery",
  "order_delivery_attempt_failed",
  "order_delivered",
  "order_return_initiated",
  "order_returned_to_origin",

  // Module 11: Subscriptions & Monetisation
  "subscription_activated",
  "subscription_renewal_approaching",
  "subscription_payment_success",
  "subscription_payment_failed",
  "subscription_grace_period",
  "subscription_suspended",
  "subscription_cancelled",
  "subscription_expired",
  "subscription_upgraded",
  "subscription_downgraded",

  // Security & Authentication (Mandatory)
  "security_alert",
  "login_new_device",
  "password_changed",
] as const;

export type MarketplaceNotificationEvent =
  (typeof MARKETPLACE_NOTIFICATION_EVENTS)[number];

export const OUTBOX_STATUSES = [
  "pending",
  "sending",
  "delivered",
  "failed",
  "skipped_preference",
  "dead_letter",
] as const;

export type OutboxStatus = (typeof OUTBOX_STATUSES)[number];

export const BROADCAST_TARGET_AUDIENCES = [
  "all_users",
  "customers_only",
  "sellers_only",
] as const;

export type BroadcastTargetAudience = (typeof BROADCAST_TARGET_AUDIENCES)[number];

export interface SerializedNotificationPreference {
  userId: string;
  inAppEnabled: boolean;
  emailEnabled: boolean;
  enquiryUpdates: boolean;
  customRequestUpdates: boolean;
  quotationUpdates: boolean;
  orderUpdates: boolean;
  paymentUpdates: boolean;
  inventoryAlerts: boolean;
  moderationAlerts: boolean;
  securityAlerts: boolean;
  updatedAt: string;
}

export interface SerializedNotification {
  id: string;
  eventType: string;
  entityType: string;
  entityId: string;
  title: string;
  safePreview: string;
  targetPath: string;
  deliveryChannel: string;
  deliveryStatus: string;
  readAt: string | null;
  createdAt: string;
}

export interface SerializedOutboxEntry {
  id: string;
  notificationId: string | null;
  recipientUserId: string | null;
  recipientEmail: string;
  recipientName: string | null;
  eventType: string;
  category: string;
  subject: string;
  status: OutboxStatus;
  provider: string;
  attempts: number;
  maxAttempts: number;
  nextRetryAt: string | null;
  lastAttemptAt: string | null;
  deliveredAt: string | null;
  lastError: string | null;
  idempotencyKey: string;
  createdAt: string;
  updatedAt: string;
}

export interface SerializedAdminBroadcast {
  id: string;
  initiatorAdminId: string;
  targetAudience: BroadcastTargetAudience;
  title: string;
  message: string;
  targetPath: string | null;
  totalRecipients: number;
  deliveredCount: number;
  createdAt: string;
}

export interface OutboxProcessingResult {
  totalExamined: number;
  deliveredCount: number;
  failedCount: number;
  deadLetterCount: number;
  skippedCount: number;
}

