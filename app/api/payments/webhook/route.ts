// =============================================================================
// AURIVON — MODULE 09: PAYMENT WEBHOOK ROUTE HANDLER
// =============================================================================

import { NextRequest, NextResponse } from "next/server";
import { processPaymentWebhook } from "@/lib/payments/service";
import { logger } from "@/lib/logger";

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text();
    const signature =
      req.headers.get("x-aurivon-signature") ||
      req.headers.get("x-payment-signature") ||
      req.headers.get("x-razorpay-signature");

    let payload: Record<string, unknown> = {};
    try {
      payload = JSON.parse(rawBody);
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON webhook payload" },
        { status: 400 }
      );
    }

    const provider = String(payload.provider || "mock_gateway");
    const eventId = String(payload.eventId || payload.id || `evt_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`);
    const eventType = String(payload.event || payload.eventType || "payment.captured");

    const result = await processPaymentWebhook({
      provider,
      eventId,
      eventType,
      payload,
      rawBody,
      signatureHeader: signature,
    });

    if (!result.success) {
      return NextResponse.json(
        { error: result.message },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: true,
      duplicate: result.duplicate,
      paymentId: result.paymentId,
      orderId: result.orderId,
      message: result.message,
    });
  } catch (err: unknown) {
    logger.error("Payment webhook handler encountered error", { error: String(err) });
    return NextResponse.json(
      { error: "Internal webhook processing error" },
      { status: 500 }
    );
  }
}

