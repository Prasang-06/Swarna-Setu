import "server-only";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";

export const CLIENT_TRACKABLE_ANALYTICS_EVENTS = [
  "page_view",
  "product_view",
  "product_compare",
  "category_view",
  "shop_view",
  "search_query",
  "wishlist_add",
  "add_to_cart",
  "begin_checkout",
  "quotation_viewed",
] as const;

export const SERVER_ONLY_ANALYTICS_EVENTS = [
  "enquiry_initiated",
  "custom_request_submitted",
  "quotation_issued",
  "quotation_accepted",
  "order_created",
  "order_confirmed",
  "order_collect_created",
  "order_deliver_created",
  "order_completed",
  "payment_verified",
  "customer_registered",
  "seller_registered",
  "seller_onboarding_completed",
  "storefront_published",
  "product_published",
  "subscription_activated",
] as const;

export const ALLOWED_ANALYTICS_EVENTS = [
  ...CLIENT_TRACKABLE_ANALYTICS_EVENTS,
  ...SERVER_ONLY_ANALYTICS_EVENTS,
] as const;

export type ClientAnalyticsEventName = (typeof CLIENT_TRACKABLE_ANALYTICS_EVENTS)[number];
export type ServerAnalyticsEventName = (typeof SERVER_ONLY_ANALYTICS_EVENTS)[number];
export type AnalyticsEventName = (typeof ALLOWED_ANALYTICS_EVENTS)[number];

/**
 * Client-facing event schema strictly forbids financial/server-only conversion events
 * so browsers cannot spoof confirmed purchases, verified payments, or seller activations.
 */
export const ClientTrackEventSchema = z.object({
  eventName: z.enum(CLIENT_TRACKABLE_ANALYTICS_EVENTS),
  shopId: z.string().uuid().optional().nullable(),
  productId: z.string().uuid().optional().nullable(),
  categoryId: z.string().uuid().optional().nullable(),
  sessionId: z.string().max(128).optional().nullable(),
  metadata: z.record(z.unknown()).optional(),
});

export const TrackEventSchema = z.object({
  eventName: z.enum(ALLOWED_ANALYTICS_EVENTS),
  shopId: z.string().uuid().optional().nullable(),
  productId: z.string().uuid().optional().nullable(),
  categoryId: z.string().uuid().optional().nullable(),
  userId: z.string().uuid().optional().nullable(),
  sessionId: z.string().max(128).optional().nullable(),
  metadata: z.record(z.unknown()).optional(),
});

export interface TrackEventInput {
  eventName: AnalyticsEventName;
  shopId?: string | null;
  productId?: string | null;
  categoryId?: string | null;
  userId?: string | null;
  sessionId?: string | null;
  metadata?: Record<string, unknown>;
}

const SENSITIVE_META_KEY_REGEX =
  /(email|phone|mobile|password|passcode|otp|token|secret|address|street|pincode|postal|pan|gstin|aadhaar|card|cvv)/i;

/**
 * Strips potentially sensitive personal or auth keys from analytics metadata (Data Minimization).
 */
export function sanitizeAnalyticsMetadata(
  raw?: Record<string, unknown> | null
): Record<string, string | number | boolean | null> {
  if (!raw || typeof raw !== "object") {
    return {};
  }

  const sanitized: Record<string, string | number | boolean | null> = {};
  let keysCount = 0;

  for (const [key, val] of Object.entries(raw)) {
    if (keysCount >= 20) break;
    if (!key || SENSITIVE_META_KEY_REGEX.test(key)) {
      continue;
    }

    if (typeof val === "string") {
      const cleaned = val.trim().slice(0, 180);
      if (/[^\s@]+@[^\s@]+\.[^\s@]+/.test(cleaned)) {
        continue;
      }
      sanitized[key] = cleaned;
      keysCount += 1;
    } else if (typeof val === "number" && Number.isFinite(val)) {
      sanitized[key] = val;
      keysCount += 1;
    } else if (typeof val === "boolean" || val === null) {
      sanitized[key] = val;
      keysCount += 1;
    }
  }

  return sanitized;
}

const VIEW_DEDUP_WINDOW_MS = 5 * 60_000; // 5 minutes for product/shop/category views
const PAGE_VIEW_DEDUP_WINDOW_MS = 30_000; // 30 seconds for identical page views

/**
 * Persists an analytics event into the database with PII scrubbing and duplicate suppression.
 * Non-blocking, fails gracefully so tracking never breaks core marketplace flows.
 */
export async function trackAnalyticsEvent(input: TrackEventInput): Promise<boolean> {
  try {
    const validated = TrackEventSchema.parse(input);
    const cleanMeta = sanitizeAnalyticsMetadata(validated.metadata);

    let resolvedShopId = validated.shopId ?? null;
    let resolvedCategoryId = validated.categoryId ?? null;

    if (validated.productId && (!resolvedShopId || !resolvedCategoryId)) {
      const product = await db.product.findUnique({
        where: { id: validated.productId },
        select: { shopId: true, categoryId: true },
      });
      if (product) {
        if (!resolvedShopId) resolvedShopId = product.shopId;
        if (!resolvedCategoryId && product.categoryId) resolvedCategoryId = product.categoryId;
      }
    }

    // Deduplicate rapid repeated view/navigation events for the same session
    if (validated.sessionId) {
      const cleanSession = validated.sessionId.trim().slice(0, 128);
      if (
        validated.eventName === "product_view" ||
        validated.eventName === "shop_view" ||
        validated.eventName === "category_view"
      ) {
        const cutoff = new Date(Date.now() - VIEW_DEDUP_WINDOW_MS);
        const existing = await db.analyticsEvent.findFirst({
          where: {
            eventName: validated.eventName,
            sessionId: cleanSession,
            ...(validated.productId ? { productId: validated.productId } : {}),
            ...(resolvedShopId && validated.eventName === "shop_view"
              ? { shopId: resolvedShopId }
              : {}),
            ...(resolvedCategoryId && validated.eventName === "category_view"
              ? { categoryId: resolvedCategoryId }
              : {}),
            createdAt: { gte: cutoff },
          },
          select: { id: true },
        });
        if (existing) return false;
      } else if (validated.eventName === "page_view" && typeof cleanMeta.path === "string") {
        const cutoff = new Date(Date.now() - PAGE_VIEW_DEDUP_WINDOW_MS);
        const existingPage = await db.analyticsEvent.findFirst({
          where: {
            eventName: "page_view",
            sessionId: cleanSession,
            metadata: {
              path: ["path"],
              equals: cleanMeta.path,
            },
            createdAt: { gte: cutoff },
          },
          select: { id: true },
        });
        if (existingPage) return false;
      }
    }

    await db.analyticsEvent.create({
      data: {
        eventName: validated.eventName,
        shopId: resolvedShopId,
        productId: validated.productId ?? null,
        categoryId: resolvedCategoryId,
        userId: validated.userId ?? null,
        sessionId: validated.sessionId?.trim().slice(0, 128) ?? null,
        metadata: cleanMeta as Prisma.InputJsonValue,
      },
    });

    return true;
  } catch (error) {
    console.error("[trackAnalyticsEvent] Failed to record event:", error);
    return false;
  }
}

/**
 * Helper for verified server actions & webhooks to emit authoritative funnel/conversion events.
 * Never throws so core transactions always commit cleanly.
 */
export async function trackTrustedServerAnalyticsEvent(
  input: TrackEventInput
): Promise<void> {
  await trackAnalyticsEvent(input);
}
