// =============================================================================
// AURIVON — MODULE 09B: MOCK COURIER ADAPTER
// Automated Testing & Signed Webhook Verification Engine
// =============================================================================

import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import type {
  CourierAdapter,
  ServiceabilityOptions,
  ServiceabilityResult,
  ShippingCalculationRequest,
  ShippingCalculationResult,
  CreateShipmentRequest,
  CreateShipmentResult,
  CancelShipmentResult,
  TrackingResult,
  NormalizedCourierEvent,
  ShipmentStatus,
} from "../types";

export class MockCourierAdapter implements CourierAdapter {
  readonly providerId = "mock_courier";
  readonly displayName = "AURIVON Secure Express (Mock Testing)";

  private getWebhookSecret(): string {
    const secret =
      process.env.COURIER_WEBHOOK_SECRET ||
      (process.env.NODE_ENV !== "production" ? "aurivon_mock_courier_webhook_secret_key" : "");
    if (!secret) {
      throw new Error("COURIER_WEBHOOK_SECRET is required in production.");
    }
    return secret;
  }

  generateTestSignature(payload: string): string {
    return createHmac("sha256", this.getWebhookSecret()).update(payload).digest("hex");
  }

  async checkServiceability(
    pincode: string,
    options?: ServiceabilityOptions
  ): Promise<ServiceabilityResult> {
    const isServiceable = !pincode.startsWith("99"); // simulate unserviceable on 99xxxx
    return {
      isServiceable,
      estimatedDays: 2,
      codAvailable: false,
      prepaidAvailable: true,
      courierName: this.displayName,
      carrierCode: "MOCK_SECURE",
      message: isServiceable ? "Serviceable via Secure Armed Courier" : "PIN code unserviceable",
    };
  }

  async calculateShipping(
    request: ShippingCalculationRequest
  ): Promise<ShippingCalculationResult> {
    const isAvailable = !request.destinationPincode.startsWith("99");
    const charge = request.orderValue > 50000 ? 0 : 250; // free above 50k
    return {
      isAvailable,
      shippingCharge: charge,
      rateType: charge === 0 ? "free" : "flat_rate",
      estimatedDays: 2,
      courierName: this.displayName,
    };
  }

  async createShipment(
    request: CreateShipmentRequest
  ): Promise<CreateShipmentResult> {
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    const randomHex = Math.random().toString(36).substring(2, 8).toUpperCase();
    const shipmentNumber = `SHP-${dateStr}-${randomHex}`;
    const awbNumber = `MCK-${dateStr}-${randomHex}`;
    const deliveryPasscode = Math.floor(100000 + Math.random() * 900000).toString();

    return {
      success: true,
      shipmentNumber,
      awbNumber,
      courierProvider: this.providerId,
      trackingUrl: `https://tracking.aurivon.local/shipment/${awbNumber}`,
      shippingLabelUrl: `https://labels.aurivon.local/label/${awbNumber}.pdf`,
      estimatedDeliveryDate: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000),
      deliveryPasscode,
      rawResponse: {
        statusCode: 200,
        providerReference: `MOCK-REF-${randomHex}`,
      },
    };
  }

  async cancelShipment(
    _shipmentId: string,
    reason?: string
  ): Promise<CancelShipmentResult> {
    return {
      success: true,
      message: reason || "Mock shipment cancelled successfully.",
      cancelledAt: new Date(),
    };
  }

  async trackShipment(awbNumber: string): Promise<TrackingResult> {
    return {
      awbNumber,
      currentStatus: "in_transit",
      location: "Nagpur Central Logistics Hub",
      estimatedDelivery: new Date(Date.now() + 24 * 60 * 60 * 1000),
      events: [
        {
          eventCode: "manifested",
          eventStatus: "manifested",
          location: "Showroom",
          description: "Shipment created and manifests printed",
          occurredAt: new Date(Date.now() - 3600000),
        },
        {
          eventCode: "picked_up",
          eventStatus: "dispatched",
          location: "Showroom",
          description: "Courier executive collected parcel in tamper-evident secure box",
          occurredAt: new Date(Date.now() - 1800000),
        },
        {
          eventCode: "hub_inscan",
          eventStatus: "in_transit",
          location: "Nagpur Central Logistics Hub",
          description: "Parcel scanned at regional vault sorting center",
          occurredAt: new Date(),
        },
      ],
    };
  }

  verifyWebhookSignature(headers: Record<string, string>, rawBody: string): boolean {
    const signatureHeader = headers["x-courier-signature"] || headers["X-Courier-Signature"];
    if (!signatureHeader) {
      return false;
    }

    const expectedSignature = this.generateTestSignature(rawBody);

    try {
      const sigBuffer = Buffer.from(signatureHeader, "utf8");
      const expectedBuffer = Buffer.from(expectedSignature, "utf8");
      if (sigBuffer.length !== expectedBuffer.length) {
        return false;
      }
      return timingSafeEqual(sigBuffer, expectedBuffer);
    } catch {
      return false;
    }
  }

  parseWebhookEvent(payload: unknown): NormalizedCourierEvent | null {
    if (!payload || typeof payload !== "object") return null;

    const data = payload as Record<string, any>;
    if (!data.eventId || !data.awbNumber || !data.eventCode || !data.status) {
      return null;
    }

    const validStatuses: ShipmentStatus[] = [
      "manifested",
      "dispatched",
      "in_transit",
      "out_for_delivery",
      "delivery_attempt_failed",
      "delivered",
      "undeliverable",
      "return_initiated",
      "returned_to_origin",
    ];

    if (!validStatuses.includes(data.status)) {
      return null;
    }

    return {
      eventId: String(data.eventId),
      awbNumber: String(data.awbNumber),
      shipmentNumber: data.shipmentNumber ? String(data.shipmentNumber) : undefined,
      eventCode: String(data.eventCode),
      status: data.status as ShipmentStatus,
      location: data.location ? String(data.location) : undefined,
      description: String(data.description || `Courier status updated to ${data.status}`),
      occurredAt: data.occurredAt ? new Date(data.occurredAt) : new Date(),
      recipientSignature: data.recipientSignature ? String(data.recipientSignature) : undefined,
      failureReason: data.failureReason ? String(data.failureReason) : undefined,
      rawPayload: data,
    };
  }
}
