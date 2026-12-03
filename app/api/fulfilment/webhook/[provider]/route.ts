// =============================================================================
// AURIVON — MODULE 09B: COURIER WEBHOOK API ROUTE
// HMAC Signed & Replay-Protected Delivery Event Ingestion
// =============================================================================

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { getCourierAdapter } from "@/lib/fulfilment/courier/registry";
import { recordShipmentEvent } from "@/lib/fulfilment/shipment-service";

export async function POST(
  request: Request,
  context: { params: Promise<{ provider: string }> }
) {
  try {
    const { provider } = await context.params;
    const adapter = getCourierAdapter(provider);

    // Read raw body for constant-time HMAC signature verification
    const rawBody = await request.text();
    const headersObj: Record<string, string> = {};
    request.headers.forEach((value, key) => {
      headersObj[key] = value;
    });

    const isSignatureValid = adapter.verifyWebhookSignature(headersObj, rawBody);
    if (!isSignatureValid) {
      logger.warn("Courier webhook rejected: invalid signature", { provider });
      return NextResponse.json({ error: "Invalid webhook signature" }, { status: 401 });
    }

    let payload: unknown;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      return NextResponse.json({ error: "Malformed JSON payload" }, { status: 400 });
    }

    const event = adapter.parseWebhookEvent(payload);
    if (!event) {
      return NextResponse.json({ error: "Invalid or unrecognized courier event structure" }, { status: 422 });
    }

    // Look up shipment by AWB or shipment number
    const shipment = await db.shipment.findFirst({
      where: {
        OR: [
          { awbNumber: event.awbNumber },
          ...(event.shipmentNumber ? [{ shipmentNumber: event.shipmentNumber }] : []),
        ],
      },
    });

    if (!shipment) {
      logger.warn("Courier webhook: shipment not found for AWB", { awbNumber: event.awbNumber });
      return NextResponse.json({ error: "Shipment not found for tracking reference" }, { status: 404 });
    }

    const updated = await recordShipmentEvent({
      shipmentId: shipment.id,
      eventCode: event.eventCode,
      eventStatus: event.status,
      location: event.location,
      description: event.description,
      occurredAt: event.occurredAt,
      source: "courier_webhook",
      rawPayload: event.rawPayload,
      failureReason: event.failureReason,
      recipientSignature: event.recipientSignature,
    });

    return NextResponse.json({
      success: true,
      eventId: event.eventId,
      shipmentStatus: updated.status,
    });
  } catch (err: unknown) {
    logger.error("Courier webhook processing failed", { error: String(err) });
    return NextResponse.json({ error: "Internal webhook processing error" }, { status: 500 });
  }
}
