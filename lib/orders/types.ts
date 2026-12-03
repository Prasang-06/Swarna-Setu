// =============================================================================
// AURIVON — MODULE 09: ORDERS, PAYMENTS & FULFILMENT TYPES
// =============================================================================

export type OrderStatus =
  | "pending_payment"
  | "payment_confirmed"
  | "seller_accepted"
  | "processing"
  | "ready_for_collection"
  | "ready_for_dispatch"
  | "dispatched"
  | "in_transit"
  | "out_for_delivery"
  | "delivery_attempt_failed"
  | "delivered"
  | "completed"
  | "cancelled"
  | "payment_failed"
  | "return_initiated"
  | "returned_to_origin";

export type PaymentStatus =
  | "unpaid"
  | "pending"
  | "paid"
  | "partially_refunded"
  | "refunded"
  | "failed";

export type PaymentProvider =
  | "mock_gateway"
  | "manual_in_store"
  | "razorpay_dev"
  | "upi_dev";

export type FulfilmentType = "in_store_collection" | "showroom_handover" | "home_delivery";

export interface OrderItemDTO {
  id: string;
  orderId: string;
  shopId: string;
  productId: string | null;
  priceSnapshotId: string | null;
  productName: string;
  sku: string | null;
  metalType: string | null;
  purityCode: string | null;
  netWeightGrams: number | null;
  grossWeightGrams: number | null;
  selectedAttributes: Record<string, unknown>;
  priceBreakdown: Record<string, unknown>;
  unitPrice: number;
  quantity: number;
  totalPrice: number;
  createdAt: string;
}

export interface OrderStatusHistoryDTO {
  id: string;
  orderId: string;
  fromStatus: string | null;
  toStatus: string;
  actorId: string | null;
  actorName: string | null;
  actorRole: string;
  reason: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface PaymentDTO {
  id: string;
  orderId: string;
  shopId: string;
  customerId: string;
  paymentReference: string;
  amount: number;
  currency: string;
  provider: PaymentProvider;
  providerOrderId: string | null;
  providerPaymentId: string | null;
  status: string;
  capturedAt: string | null;
  createdAt: string;
}

export interface PaymentEventDTO {
  id: string;
  paymentId: string | null;
  eventId: string;
  provider: string;
  eventType: string;
  signatureVerified: boolean;
  payload: Record<string, unknown>;
  processedAt: string;
}

export interface CancellationRequestDTO {
  id: string;
  orderId: string;
  shopId: string;
  requestedByUserId: string;
  requesterName: string | null;
  requesterRole: "customer" | "seller";
  reasonCategory: string;
  reasonDetails: string;
  status: "pending_review" | "approved" | "rejected";
  reviewedByAdminId: string | null;
  adminNotes: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RefundRequestDTO {
  id: string;
  orderId: string;
  paymentId: string | null;
  shopId: string;
  requestedByUserId: string;
  requesterName: string | null;
  amount: number;
  reason: string;
  status: "requested" | "under_review" | "approved" | "rejected" | "processed_manual";
  reviewedByAdminId: string | null;
  adminNotes: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DisputeDTO {
  id: string;
  orderId: string;
  shopId: string;
  openedByUserId: string;
  openerName: string | null;
  initiatorRole: "customer" | "seller";
  disputeCategory: string;
  claimDetails: string;
  evidenceUrls: string[];
  status: "open" | "under_investigation" | "resolved" | "dismissed";
  assignedAdminId: string | null;
  assignedAdminName: string | null;
  resolutionNotes: string | null;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OrderDTO {
  id: string;
  orderNumber: string;
  orderGroupId: string | null;
  customerId: string;
  shopId: string;
  shopName: string;
  shopSlug: string;
  quotationId: string | null;
  customRequestId: string | null;
  status: OrderStatus;
  currency: string;
  subtotalAmount: number;
  taxAmount: number;
  discountAmount: number;
  shippingAmount: number;
  totalAmount: number;
  paymentStatus: PaymentStatus;
  fulfilmentType: FulfilmentType;
  branchId: string | null;
  branchName: string | null;
  branchAddress: string | null;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  customerNotes: string | null;
  sellerNotes?: string | null; // Sanitized/omitted for customer requests
  cancellationReason: string | null;
  cancelledAt: string | null;
  collectionPassCode: string;
  collectedAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  items: OrderItemDTO[];
  statusHistory?: OrderStatusHistoryDTO[];
  payments?: PaymentDTO[];
  cancellationRequests?: CancellationRequestDTO[];
  refundRequests?: RefundRequestDTO[];
  disputes?: DisputeDTO[];
  deliveryDetails?: any;
  shipments?: any[];
}

export interface CheckoutBranchOption {
  id: string;
  name: string;
  address: string | null;
  locality: string | null;
  isPrimary: boolean;
}

export interface CheckoutProductItemDTO {
  id: string;
  title: string;
  slug: string | null;
  shopId: string;
  shopName: string;
  sku: string | null;
  metalType: string | null;
  purityCode: string | null;
  netWeight: number | null;
  grossWeight: number | null;
  imageUrl: string;
  price: number;
  currency: string;
  supportsDelivery: boolean;
  supportsCollection: boolean;
  deliveryBlockedReason: string | null;
  deliveryLeadDays: number | null;
  canDirectBuy: boolean;
  directBuyDisabledReason: string | null;
  branches: CheckoutBranchOption[];
}

