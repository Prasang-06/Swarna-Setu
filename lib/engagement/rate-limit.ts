import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { RateLimitError } from "@/lib/team/rate-limit";

export { RateLimitError };

export const ENQUIRY_HOURLY_CUSTOMER_LIMIT = 20;
export const ENQUIRY_DUPLICATE_WINDOW_MS = 60_000;
export const CUSTOM_REQUEST_HOURLY_CUSTOMER_LIMIT = 15;

export function generateEnquiryReferenceNumber(now: Date = new Date()): string {
  const datePart = now.toISOString().slice(0, 10).replace(/-/g, "");
  const rand = randomUUID().replace(/-/g, "").slice(0, 6).toUpperCase();
  return `ENQ-${datePart}-${rand}`;
}

export function generateCustomRequestReference(now: Date = new Date()): string {
  const datePart = now.toISOString().slice(0, 10).replace(/-/g, "");
  const rand = randomUUID().replace(/-/g, "").slice(0, 6).toUpperCase();
  return `CRQ-${datePart}-${rand}`;
}

export function computeEnquirySubmissionHash(params: {
  customerId: string;
  shopId: string;
  productId?: string | null;
  customRequestId?: string | null;
  enquiryType: string;
  message: string;
}): string {
  const normalized = [
    params.customerId,
    params.shopId,
    params.productId ?? "",
    params.customRequestId ?? "",
    params.enquiryType,
    params.message.trim().replace(/\s+/g, " ").toLowerCase(),
  ].join("|");

  return createHash("sha256").update(normalized).digest("hex");
}

/**
 * Enforces database-backed duplicate enquiry suppression and per-customer hourly submission cap.
 * Blocks double-click submissions and automated enquiry spam without blocking distinct enquiries.
 */
export async function enforceEnquiryDuplicateAndRateLimit(params: {
  customerId: string;
  shopId: string;
  submissionHash: string;
  now?: Date;
}): Promise<void> {
  const now = params.now ?? new Date();
  const duplicateCutoff = new Date(now.getTime() - ENQUIRY_DUPLICATE_WINDOW_MS);
  const hourlyCutoff = new Date(now.getTime() - 60 * 60 * 1000);

  const [duplicate, recentHourlyCount] = await Promise.all([
    db.enquiry.findFirst({
      where: {
        customerId: params.customerId,
        shopId: params.shopId,
        submissionHash: params.submissionHash,
        createdAt: { gte: duplicateCutoff },
      },
      select: { id: true, referenceNumber: true },
    }),
    db.enquiry.count({
      where: {
        customerId: params.customerId,
        createdAt: { gte: hourlyCutoff },
      },
    }),
  ]);

  if (duplicate) {
    throw new RateLimitError(
      `This enquiry was already received moments ago (Ref: ${duplicate.referenceNumber}). Please wait a minute before sending an identical request.`
    );
  }

  if (recentHourlyCount >= ENQUIRY_HOURLY_CUSTOMER_LIMIT) {
    throw new RateLimitError(
      `Enquiry rate limit exceeded (max ${ENQUIRY_HOURLY_CUSTOMER_LIMIT} enquiries per hour). Please wait before submitting additional enquiries.`
    );
  }
}

export async function enforceCustomRequestRateLimit(params: {
  customerId: string;
  now?: Date;
}): Promise<void> {
  const now = params.now ?? new Date();
  const hourlyCutoff = new Date(now.getTime() - 60 * 60 * 1000);
  const count = await db.customJewelleryRequest.count({
    where: {
      customerId: params.customerId,
      createdAt: { gte: hourlyCutoff },
    },
  });

  if (count >= CUSTOM_REQUEST_HOURLY_CUSTOMER_LIMIT) {
    throw new RateLimitError(
      `Custom jewellery request rate limit exceeded (max ${CUSTOM_REQUEST_HOURLY_CUSTOMER_LIMIT} requests per hour).`
    );
  }
}

