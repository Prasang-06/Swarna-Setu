"use server";

import "server-only";
import { assertShopMember } from "@/lib/auth/action-auth";
import { assertPlatformPermission } from "@/lib/admin/permissions";
import { ActionResponse, errorResponse, successResponse } from "@/lib/types/action-response";
import { AppError } from "@/lib/errors/app-error";
import { mapDatabaseError } from "@/lib/errors/db-error-mapper";
import { calculateDateRange } from "@/lib/analytics/dates";
import { getJewellerAnalytics } from "@/lib/analytics/jeweller";
import { getAdminAnalytics } from "@/lib/analytics/admin";
import { generateAnalyticsCsv } from "@/lib/analytics/export";
import {
  ClientTrackEventSchema,
  trackAnalyticsEvent,
  TrackEventInput,
} from "@/lib/analytics/events";
import { getCurrentSession } from "@/lib/auth/session";
import { enforceActionRateLimit } from "@/lib/security/anti-spam";
import {
  AdminAnalyticsDTO,
  AnalyticsPeriod,
  ExportCsvInput,
  ExportCsvResult,
  JewellerAnalyticsDTO,
} from "@/lib/analytics/types";

/**
 * Fetches comprehensive, tenant-isolated analytics for a jeweller showroom.
 * STRICT SECURITY: Enforces assertShopMember before executing queries.
 */
export async function getJewellerAnalyticsAction(input: {
  shopId: string;
  period?: AnalyticsPeriod;
  customStart?: string;
  customEnd?: string;
}): Promise<ActionResponse<JewellerAnalyticsDTO>> {
  try {
    if (!input.shopId) {
      return errorResponse("VALIDATION_ERROR", "Showroom identifier is required.");
    }

    // Tenant isolation boundary assertion
    await assertShopMember(input.shopId);

    const dateRange = calculateDateRange(input.period ?? "last_30_days", input.customStart, input.customEnd);
    const analytics = await getJewellerAnalytics(input.shopId, dateRange);

    return successResponse(analytics);
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message);
  }
}

/**
 * Fetches platform-wide cross-tenant analytics for authorized platform administrators.
 * STRICT SECURITY: Enforces assertPlatformPermission before executing aggregation.
 */
export async function getAdminAnalyticsAction(input?: {
  period?: AnalyticsPeriod;
  customStart?: string;
  customEnd?: string;
}): Promise<ActionResponse<AdminAnalyticsDTO>> {
  try {
    // Admin authority boundary assertion
    await assertPlatformPermission([
      "analytics.read",
      "analytics.platform.read",
      "platform.admin",
    ]);

    const dateRange = calculateDateRange(
      input?.period ?? "last_30_days",
      input?.customStart,
      input?.customEnd
    );
    const analytics = await getAdminAnalytics(dateRange);

    return successResponse(analytics);
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message);
  }
}

/**
 * Exports CSV reports with strict tenant isolation and formula injection sanitization.
 */
export async function exportAnalyticsCsvAction(
  input: ExportCsvInput
): Promise<ActionResponse<ExportCsvResult>> {
  try {
    if (input.scope === "shop") {
      if (!input.shopId) {
        return errorResponse("VALIDATION_ERROR", "Showroom identifier is required for jeweller report.");
      }
      await assertShopMember(input.shopId);
    } else if (input.scope === "admin") {
      await assertPlatformPermission(["analytics.export", "platform.admin"]);
    } else {
      return errorResponse("VALIDATION_ERROR", "Invalid export scope provided.");
    }

    const result = await generateAnalyticsCsv(input);
    return successResponse(result);
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message);
  }
}

/**
 * Records an analytics event (e.g. prospective views, compares, searches).
 */
export async function recordAnalyticsEventAction(
  input: TrackEventInput
): Promise<ActionResponse<{ success: boolean }>> {
  try {
    const parsed = ClientTrackEventSchema.safeParse(input);
    if (!parsed.success) {
      return successResponse({ success: false });
    }

    await enforceActionRateLimit({
      namespace: "analytics_action",
      limit: 60,
      windowMs: 60_000,
      message: "Too many analytics events.",
    });

    const session = await Promise.resolve(getCurrentSession()).catch(() => null);
    const success = await trackAnalyticsEvent({
      ...parsed.data,
      userId: session?.user?.id ?? null,
    });
    return successResponse({ success });
  } catch (error) {
    console.error("[recordAnalyticsEventAction] Error:", error);
    return successResponse({ success: false });
  }
}
