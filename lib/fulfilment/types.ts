// =============================================================================
// AURIVON — MODULE 09B: HOME DELIVERY & FULFILMENT TYPES & INTERFACES
// =============================================================================

export type FulfilmentType = "in_store_collection" | "showroom_handover" | "home_delivery";

export type ProductFulfilmentOption = "collect_only" | "deliver_only" | "both";

export const SHIPMENT_STATUSES = [
  "manifested",
  "dispatched",
  "in_transit",
  "out_for_delivery",
  "delivery_attempt_failed",
  "delivered",
  "undeliverable",
  "return_initiated",
  "returned_to_origin",
] as const;

export type ShipmentStatus = (typeof SHIPMENT_STATUSES)[number];

export const DELIVERY_RATE_TYPES = [
  "flat_rate",
  "order_value_tiered",
  "weight_tiered",
  "free",
  "pending_quotation",
  "unconfigured",
] as const;

export type DeliveryRateType = (typeof DELIVERY_RATE_TYPES)[number];

export interface CustomerAddressDTO {
  id: string;
  customerId: string;
  label: string | null;
  recipientName: string;
  phone: string;
  alternatePhone: string | null;
  addressLine1: string;
  addressLine2: string | null;
  landmark: string | null;
  city: string;
  district: string | null;
  state: string;
  postalCode: string;
  country: string;
  isDefault: boolean;
  isArchived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface OrderDeliveryDetailsDTO {
  id: string;
  orderId: string;
  customerAddressId: string | null;
  recipientName: string;
  phone: string;
  alternatePhone: string | null;
  addressLine1: string;
  addressLine2: string | null;
  landmark: string | null;
  city: string;
  district: string | null;
  state: string;
  postalCode: string;
  country: string;
  shippingCharge: number;
  estimatedDeliveryDate: string | null;
  specialInstructions: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ShopDeliverySettingDTO {
  id: string;
  shopId: string;
  isEnabled: boolean;
  rateType: DeliveryRateType;
  baseCharge: number | null;
  freeShippingThreshold: number | null;
  serviceablePincodes: string[];
  allowAllPincodes: boolean;
  handlingDays: number;
  courierPartner: string | null;
  city: string;
  originPincode: string | null;
  sameDayEnabled: boolean;
  sameDayCutoffTime: string | null;
  sameDayFee: number | null;
  sameDayFreeThreshold: number | null;
  sameDayPrepMinutes: number;
  maxDeliveryDistanceKm: number | null;
  sameDayPincodes: string[];
  deliverySuspended: boolean;
  suspensionReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DeliveryZoneDTO {
  id: string;
  city: string;
  zoneName: string;
  zoneCode: string;
  pincodes: string[];
  sameDaySupported: boolean;
  isActive: boolean;
  maxRadiusKm: number | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export type DeliveryEligibilityStatus =
  | "SAME_DAY_AVAILABLE"
  | "STANDARD_DELIVERY"
  | "SHOP_COLLECTION"
  | "DELIVERY_UNAVAILABLE"
  | "SELLER_CONFIRMATION_REQUIRED";

export interface DeliveryEligibilityResult {
  status: DeliveryEligibilityStatus;
  eligible: boolean;
  sameDayAvailable: boolean;
  standardDeliveryAvailable: boolean;
  collectionAvailable: boolean;
  shippingFee: number | null;
  sameDayFee: number | null;
  cutoffTimeIst: string | null;
  isBeforeCutoff: boolean;
  prepTimeMinutes: number | null;
  estimatedWindowLabel: string;
  destinationPincode: string | null;
  zoneName: string | null;
  partnerName: string | null;
  message: string;
  reasonCode: string;
}

export interface ThirdPartyPartnerStatusDTO {
  providerId: string;
  displayName: string;
  mode: "hyperlocal_same_day" | "national_courier" | "showroom_manual" | "test_mock";
  isEnvironmentAllowed: boolean;
  isConfigured: boolean;
  supportsSameDay: boolean;
  requiredEnvKeys: string[];
  statusNote: string;
}

export interface ShipmentDTO {
  id: string;
  orderId: string;
  shopId: string;
  shipmentNumber: string;
  courierProvider: string;
  serviceType: string | null;
  awbNumber: string | null;
  trackingUrl: string | null;
  shippingLabelUrl: string | null;
  status: ShipmentStatus;
  dispatchDate: string | null;
  estimatedDelivery: string | null;
  deliveredAt: string | null;
  deliveryPasscode?: string | null;
  deliveryPasscodeVerifiedAt: string | null;
  recipientSignature: string | null;
  weightGrams: number | null;
  dimensionsCm: Record<string, unknown> | null;
  failureReason: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  events?: ShipmentEventDTO[];
}

export interface ShipmentEventDTO {
  id: string;
  shipmentId: string;
  eventCode: string;
  eventStatus: string;
  location: string | null;
  description: string;
  occurredAt: string;
  source: string;
  rawPayload: Record<string, unknown>;
  createdAt: string;
}

// -----------------------------------------------------------------------------
// COURIER ADAPTER CONTRACTS
// -----------------------------------------------------------------------------

export interface ServiceabilityOptions {
  weightGrams?: number;
  orderValue?: number;
  isValuableJewellery?: boolean;
}

export interface ServiceabilityResult {
  isServiceable: boolean;
  estimatedDays: number;
  codAvailable: boolean;
  prepaidAvailable: boolean;
  courierName: string;
  carrierCode?: string;
  message?: string;
}

export interface ShippingCalculationRequest {
  shopId: string;
  originPincode?: string;
  destinationPincode: string;
  weightGrams?: number;
  orderValue: number;
}

export interface ShippingCalculationResult {
  isAvailable: boolean;
  shippingCharge: number;
  rateType: DeliveryRateType;
  estimatedDays: number;
  courierName: string;
  reason?: string;
}

export interface CreateShipmentRequest {
  orderId: string;
  shopId: string;
  deliveryDetails: OrderDeliveryDetailsDTO;
  items: Array<{
    productName: string;
    sku?: string | null;
    quantity: number;
    price: number;
    weightGrams?: number | null;
  }>;
  totalWeightGrams?: number;
  declaredValue: number;
  serviceType?: string;
}

export interface CreateShipmentResult {
  success: boolean;
  shipmentNumber: string;
  awbNumber: string;
  courierProvider: string;
  trackingUrl?: string;
  shippingLabelUrl?: string;
  estimatedDeliveryDate?: Date;
  deliveryPasscode?: string;
  rawResponse?: Record<string, unknown>;
}

export interface CancelShipmentResult {
  success: boolean;
  message: string;
  cancelledAt: Date;
}

export interface TrackingResult {
  awbNumber: string;
  currentStatus: ShipmentStatus;
  location?: string;
  estimatedDelivery?: Date;
  deliveredAt?: Date;
  events: Array<{
    eventCode: string;
    eventStatus: string;
    location?: string;
    description: string;
    occurredAt: Date;
  }>;
}

export interface NormalizedCourierEvent {
  eventId: string;
  awbNumber: string;
  shipmentNumber?: string;
  eventCode: string;
  status: ShipmentStatus;
  location?: string;
  description: string;
  occurredAt: Date;
  recipientSignature?: string;
  failureReason?: string;
  rawPayload: Record<string, unknown>;
}

export interface CourierAdapter {
  readonly providerId: string;
  readonly displayName: string;
  checkServiceability(pincode: string, options?: ServiceabilityOptions): Promise<ServiceabilityResult>;
  calculateShipping(request: ShippingCalculationRequest): Promise<ShippingCalculationResult>;
  createShipment(request: CreateShipmentRequest): Promise<CreateShipmentResult>;
  cancelShipment(shipmentId: string, reason?: string): Promise<CancelShipmentResult>;
  trackShipment(awbNumber: string): Promise<TrackingResult>;
  verifyWebhookSignature(headers: Record<string, string>, rawBody: string): boolean;
  parseWebhookEvent(payload: unknown): NormalizedCourierEvent | null;
}
