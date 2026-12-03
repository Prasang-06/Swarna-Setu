// =============================================================================
// AURIVON — MODULE 09B: MANUAL COURIER DISPATCH ADAPTER
// Clearly Labelled Authorized Manual Fulfilment Workflow
// =============================================================================

import "server-only";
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
} from "../types";

export class ManualDispatchAdapter implements CourierAdapter {
  readonly providerId = "manual_dispatch";
  readonly displayName = "Showroom Authorized Manual Dispatch";

  async checkServiceability(
    pincode: string,
    _options?: ServiceabilityOptions
  ): Promise<ServiceabilityResult> {
    return {
      isServiceable: true,
      estimatedDays: 3,
      codAvailable: false,
      prepaidAvailable: true,
      courierName: this.displayName,
      message: `Manual dispatch available for PIN code ${pincode}`,
    };
  }

  async calculateShipping(
    request: ShippingCalculationRequest
  ): Promise<ShippingCalculationResult> {
    return {
      isAvailable: true,
      shippingCharge: 0,
      rateType: "flat_rate",
      estimatedDays: 3,
      courierName: this.displayName,
    };
  }

  async createShipment(
    request: CreateShipmentRequest
  ): Promise<CreateShipmentResult> {
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    const randomHex = Math.random().toString(36).substring(2, 8).toUpperCase();
    const shipmentNumber = `SHP-${dateStr}-${randomHex}`;
    const awbNumber = `MNL-${dateStr}-${randomHex}`;
    const deliveryPasscode = Math.floor(100000 + Math.random() * 900000).toString(); // 6-digit OTP

    return {
      success: true,
      shipmentNumber,
      awbNumber,
      courierProvider: this.providerId,
      estimatedDeliveryDate: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000),
      deliveryPasscode,
    };
  }

  async cancelShipment(
    _shipmentId: string,
    reason?: string
  ): Promise<CancelShipmentResult> {
    return {
      success: true,
      message: reason || "Manual dispatch cancelled by showroom staff.",
      cancelledAt: new Date(),
    };
  }

  async trackShipment(awbNumber: string): Promise<TrackingResult> {
    return {
      awbNumber,
      currentStatus: "dispatched",
      events: [
        {
          eventCode: "manifested",
          eventStatus: "manifested",
          description: "Showroom packed and prepared jewellery shipment.",
          occurredAt: new Date(),
        },
      ],
    };
  }

  verifyWebhookSignature(_headers: Record<string, string>, _rawBody: string): boolean {
    // Manual dispatch does not utilize external courier webhooks
    return false;
  }

  parseWebhookEvent(_payload: unknown): NormalizedCourierEvent | null {
    return null;
  }
}
