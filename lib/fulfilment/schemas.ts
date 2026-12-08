// =============================================================================
// AURIVON — MODULE 09B: HOME DELIVERY & FULFILMENT VALIDATION SCHEMAS
// =============================================================================

import { z } from "zod";
import { SHIPMENT_STATUSES, DELIVERY_RATE_TYPES } from "./types";

// Indian 10-digit mobile phone regex
const phoneRegex = /^[6-9]\d{9}$/;
// Indian 6-digit postal PIN code regex
const postalCodeRegex = /^[1-9]\d{5}$/;

export const customerAddressSchema = z.object({
  label: z.string().trim().max(50).default("Home"),
  recipientName: z.string().trim().min(2, "Recipient name must be at least 2 characters").max(100),
  phone: z.string().trim().regex(phoneRegex, "Valid 10-digit mobile number required (e.g. 9876543210)"),
  alternatePhone: z.string().trim().regex(phoneRegex, "Valid 10-digit mobile number required").optional().nullable(),
  addressLine1: z.string().trim().min(5, "Address Line 1 must be at least 5 characters").max(255),
  addressLine2: z.string().trim().max(255).optional().nullable(),
  landmark: z.string().trim().max(100).optional().nullable(),
  city: z.string().trim().min(2, "City name required").max(100),
  district: z.string().trim().max(100).optional().nullable(),
  state: z.string().trim().min(2, "State name required").max(100),
  postalCode: z.string().trim().regex(postalCodeRegex, "Valid 6-digit PIN code required (e.g. 440001)"),
  country: z.string().trim().length(2, "2-letter ISO country code").default("IN"),
  isDefault: z.boolean().default(false),
});

export const updateCustomerAddressSchema = customerAddressSchema.partial();

export const shopDeliverySettingSchema = z.object({
  shopId: z.string().uuid("Valid showroom ID required"),
  isEnabled: z.boolean(),
  rateType: z.enum(DELIVERY_RATE_TYPES),
  baseCharge: z.number().min(0, "Base shipping charge cannot be negative").nullable().optional(),
  freeShippingThreshold: z.number().min(0, "Free shipping threshold cannot be negative").nullable().optional(),
  serviceablePincodes: z.array(z.string().regex(postalCodeRegex, "Invalid PIN code format")).default([]),
  allowAllPincodes: z.boolean().default(false),
  handlingDays: z.number().int().min(1).max(30).default(2),
  courierPartner: z.string().trim().max(100).default("manual_dispatch"),
  city: z.string().trim().min(2).max(80).default("Nagpur"),
  originPincode: z.string().regex(postalCodeRegex, "Valid 6-digit origin PIN required").optional().nullable(),
  sameDayEnabled: z.boolean().default(false),
  sameDayCutoffTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Cut-off time must be HH:MM (24-hour IST)")
    .optional()
    .nullable(),
  sameDayFee: z.number().min(0, "Same-day fee cannot be negative").nullable().optional(),
  sameDayFreeThreshold: z.number().min(0).nullable().optional(),
  sameDayPrepMinutes: z.number().int().min(0).max(1440).default(90),
  maxDeliveryDistanceKm: z.number().min(1).max(100).nullable().optional(),
  sameDayPincodes: z.array(z.string().regex(postalCodeRegex, "Invalid same-day PIN format")).default([]),
  deliverySuspended: z.boolean().default(false),
  suspensionReason: z.string().trim().max(255).optional().nullable(),
});

export const deliveryZoneInputSchema = z.object({
  id: z.string().uuid().optional(),
  city: z.string().trim().min(2).max(80).default("Nagpur"),
  zoneName: z.string().trim().min(2).max(140),
  zoneCode: z.string().trim().min(2).max(60).toUpperCase(),
  pincodes: z.array(z.string().regex(postalCodeRegex, "Invalid 6-digit PIN")).min(1, "At least one PIN required"),
  sameDaySupported: z.boolean().default(false),
  isActive: z.boolean().default(true),
  maxRadiusKm: z.number().min(1).max(100).nullable().optional(),
  notes: z.string().trim().max(500).optional().nullable(),
});

export const checkProductDeliveryPinSchema = z.object({
  productId: z.string().uuid("Valid product ID required"),
  destinationPincode: z.string().trim().regex(postalCodeRegex, "Enter a valid 6-digit Indian PIN code"),
  quantity: z.number().int().min(1).max(20).default(1),
});

export const createShipmentSchema = z.object({
  orderId: z.string().uuid("Valid order ID required"),
  shopId: z.string().uuid("Valid showroom ID required"),
  courierProvider: z.string().trim().min(2).default("manual_dispatch"),
  serviceType: z.string().trim().default("standard"),
  awbNumber: z.string().trim().max(100).optional().nullable(),
  trackingUrl: z.string().trim().url("Valid tracking URL required").optional().nullable(),
  shippingLabelUrl: z.string().trim().url().optional().nullable(),
  estimatedDelivery: z.string().datetime().optional().nullable(),
  weightGrams: z.number().min(0).optional().nullable(),
  dimensionsCm: z
    .object({
      length: z.number().positive(),
      width: z.number().positive(),
      height: z.number().positive(),
    })
    .optional()
    .nullable(),
});

export const dispatchShipmentSchema = z.object({
  shipmentId: z.string().uuid("Valid shipment ID required"),
  shopId: z.string().uuid("Valid showroom ID required"),
  awbNumber: z.string().trim().min(3, "AWB/Tracking reference required"),
  trackingUrl: z.string().trim().url("Valid tracking URL required").optional().nullable(),
  courierProvider: z.string().trim().min(2).default("manual_dispatch"),
  dispatchNotes: z.string().trim().max(500).optional(),
});

export const updateShipmentStatusSchema = z.object({
  shipmentId: z.string().uuid("Valid shipment ID required"),
  status: z.enum(SHIPMENT_STATUSES),
  location: z.string().trim().max(100).optional().nullable(),
  description: z.string().trim().min(3, "Status description required"),
  failureReason: z.string().trim().max(255).optional().nullable(),
  recipientSignature: z.string().trim().max(255).optional().nullable(),
});

export const verifyDeliveryPasscodeSchema = z.object({
  orderId: z.string().uuid("Valid order ID required"),
  shipmentId: z.string().uuid("Valid shipment ID required"),
  passcode: z.string().trim().min(4, "Delivery passcode required"),
  recipientSignature: z.string().trim().max(100).optional(),
});

export const deliveryExceptionSchema = z.object({
  orderId: z.string().uuid("Valid order ID required"),
  shipmentId: z.string().uuid("Valid shipment ID required"),
  exceptionType: z.enum([
    "customer_unavailable",
    "incorrect_address",
    "refused_delivery",
    "package_damaged",
    "package_lost",
    "rto_initiated",
  ]),
  notes: z.string().trim().min(5, "Detailed exception notes required"),
});
