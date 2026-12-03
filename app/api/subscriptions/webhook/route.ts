import { NextRequest, NextResponse } from "next/server";
import { processBillingWebhook } from "@/lib/subscriptions/billing";
import { logger } from "@/lib/logger";

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text();
    const signatureHeader = req.headers.get("x-aurivon-billing-signature");

    let parsedBody: Record<string, unknown> = {};
    try {
      parsedBody = JSON.parse(rawBody);
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON body" },
        { status: 400 }
      );
    }

    const eventId = String(parsedBody.eventId || parsedBody.id || "");
    const eventType = String(parsedBody.eventType || parsedBody.event || "payment.captured");
    const provider = String(parsedBody.provider || "mock_billing_gateway");
    const paymentReference = String(parsedBody.paymentReference || parsedBody.reference || "");
    const amount = Number(parsedBody.amount || 0);
    const currency = String(parsedBody.currency || "INR");
    const status = (parsedBody.status === "failed" ? "failed" : "success") as "success" | "failed";
    const idempotencyKey = parsedBody.idempotencyKey ? String(parsedBody.idempotencyKey) : null;
    const failureReason = parsedBody.failureReason ? String(parsedBody.failureReason) : null;
    const metadata = (parsedBody.metadata || {}) as Record<string, unknown>;

    if (!paymentReference) {
      return NextResponse.json(
        { error: "Missing paymentReference in webhook payload" },
        { status: 422 }
      );
    }

    const result = await processBillingWebhook({
      eventId: eventId || `evt_${Date.now()}`,
      eventType,
      provider,
      paymentReference,
      amount,
      currency,
      status,
      rawBody,
      signatureHeader,
      idempotencyKey,
      failureReason,
      metadata,
    });

    if (!result.success && !result.duplicate) {
      return NextResponse.json(
        { error: result.message },
        { status: 400 }
      );
    }

    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    logger.error("Unhandled exception in billing webhook endpoint", {
      error: String(err),
    });
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

