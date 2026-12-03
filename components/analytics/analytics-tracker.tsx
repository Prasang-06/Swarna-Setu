"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { trackClientAnalyticsEvent } from "@/lib/analytics/client";
import { COOKIE_CONSENT_EVENT, hasAnalyticsConsent } from "@/lib/consent/cookie-consent";

/**
 * Consent-gated route-level page view & acquisition tracker.
 * Emits zero tracking requests until optional analytics consent is explicitly granted.
 */
export function AnalyticsTracker() {
  const pathname = usePathname();
  const lastTrackedRef = useRef<string | null>(null);

  useEffect(() => {
    const emitPageView = () => {
      if (!hasAnalyticsConsent()) return;
      if (pathname.startsWith("/admin") || pathname.startsWith("/seller")) {
        return;
      }
      const key = `${pathname}:${window.location.search}`;
      if (lastTrackedRef.current === key) return;
      lastTrackedRef.current = key;
      trackClientAnalyticsEvent({ eventName: "page_view" });
    };

    emitPageView();

    const onConsentChanged = () => {
      lastTrackedRef.current = null;
      emitPageView();
    };
    window.addEventListener(COOKIE_CONSENT_EVENT, onConsentChanged);
    return () => {
      window.removeEventListener(COOKIE_CONSENT_EVENT, onConsentChanged);
    };
  }, [pathname]);

  return null;
}
