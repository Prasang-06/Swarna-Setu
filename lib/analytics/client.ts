"use client";

import { hasAnalyticsConsent, hasMarketingConsent } from "@/lib/consent/cookie-consent";

export type ClientAnalyticsEventName =
  | "page_view"
  | "product_view"
  | "product_compare"
  | "category_view"
  | "shop_view"
  | "search_query"
  | "wishlist_add"
  | "add_to_cart"
  | "begin_checkout"
  | "quotation_viewed";

const ANALYTICS_SESSION_STORAGE_KEY = "aurivon-analytics-sid-v1";

function getOrCreateAnonymousSessionId(): string | null {
  if (typeof window === "undefined" || !hasAnalyticsConsent()) {
    return null;
  }
  try {
    const existing = window.localStorage.getItem(ANALYTICS_SESSION_STORAGE_KEY);
    if (existing && existing.length >= 8 && existing.length <= 64) {
      return existing;
    }
    const generated =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `sid_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem(ANALYTICS_SESSION_STORAGE_KEY, generated);
    return generated;
  } catch {
    return null;
  }
}

export function detectDeviceCategory(): "mobile" | "tablet" | "desktop" {
  if (typeof window === "undefined") return "desktop";
  const w = window.innerWidth;
  if (w < 640) return "mobile";
  if (w < 1024) return "tablet";
  return "desktop";
}

export function classifyAcquisitionContext(): Record<string, string | number | boolean | null> {
  if (typeof window === "undefined") return {};

  const deviceCategory = detectDeviceCategory();
  let referrerHost: string | null = null;
  let trafficSource = "direct";

  try {
    if (document.referrer) {
      const refUrl = new URL(document.referrer);
      if (refUrl.hostname && refUrl.hostname !== window.location.hostname) {
        referrerHost = refUrl.hostname.toLowerCase();
        if (/(google|bing|duckduckgo|yahoo|ecosia)\./i.test(referrerHost)) {
          trafficSource = "search";
        } else if (/(instagram|facebook|whatsapp|t\.co|x\.com|linkedin|youtube|pinterest)\./i.test(referrerHost)) {
          trafficSource = "social";
        } else {
          trafficSource = "referral";
        }
      }
    }
  } catch {
    referrerHost = null;
  }

  let utmSource: string | null = null;
  let utmMedium: string | null = null;
  let utmCampaign: string | null = null;

  if (hasMarketingConsent()) {
    try {
      const sp = new URLSearchParams(window.location.search);
      utmSource = sp.get("utm_source")?.trim().slice(0, 60) || null;
      utmMedium = sp.get("utm_medium")?.trim().slice(0, 60) || null;
      utmCampaign = sp.get("utm_campaign")?.trim().slice(0, 80) || null;
      if (utmSource) {
        trafficSource = "campaign";
      }
    } catch {
      // Ignore query parse failures
    }
  }

  return {
    path: window.location.pathname,
    deviceCategory,
    trafficSource,
    ...(referrerHost ? { referrerHost } : {}),
    ...(utmSource ? { utmSource } : {}),
    ...(utmMedium ? { utmMedium } : {}),
    ...(utmCampaign ? { utmCampaign } : {}),
  };
}

/**
 * Emits a privacy-minimized marketplace analytics event strictly when the user has
 * opted into optional analytics consent. Never blocks UI interactions.
 */
export function trackClientAnalyticsEvent(params: {
  eventName: ClientAnalyticsEventName;
  shopId?: string | null;
  productId?: string | null;
  categoryId?: string | null;
  metadata?: Record<string, string | number | boolean | null>;
}): void {
  if (typeof window === "undefined") return;
  if (!hasAnalyticsConsent()) return;

  const sessionId = getOrCreateAnonymousSessionId();
  if (!sessionId) return;

  const acquisition = classifyAcquisitionContext();
  const payload = {
    eventName: params.eventName,
    ...(params.shopId ? { shopId: params.shopId } : {}),
    ...(params.productId ? { productId: params.productId } : {}),
    ...(params.categoryId ? { categoryId: params.categoryId } : {}),
    sessionId,
    metadata: {
      ...acquisition,
      ...(params.metadata ?? {}),
    },
  };

  // Optional GA4 event forwarding strictly if gtag was initialized under consent
  try {
    const gtagFn = (window as unknown as { gtag?: (...args: unknown[]) => void }).gtag;
    if (typeof gtagFn === "function") {
      gtagFn("event", params.eventName, {
        page_path: window.location.pathname,
        ...(params.productId ? { item_id: params.productId } : {}),
        ...(params.shopId ? { shop_id: params.shopId } : {}),
      });
    }
  } catch {
    // Ignore optional GA4 runtime failures
  }

  const body = JSON.stringify(payload);
  try {
    if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      const blob = new Blob([body], { type: "application/json" });
      if (navigator.sendBeacon("/api/analytics/track", blob)) {
        return;
      }
    }
  } catch {
    // Fallback to keepalive fetch
  }

  void fetch("/api/analytics/track", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
    keepalive: true,
  }).catch(() => {});
}
