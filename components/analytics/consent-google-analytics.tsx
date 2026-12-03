"use client";

import { useEffect, useState } from "react";
import { GoogleAnalytics } from "@/components/analytics/google-analytics";
import {
  COOKIE_CONSENT_EVENT,
  hasAnalyticsConsent,
} from "@/lib/consent/cookie-consent";

interface ConsentGoogleAnalyticsProps {
  measurementId?: string | null;
}

/**
 * Consent-gated wrapper around GoogleAnalytics.
 * Never loads third-party gtag.js scripts until explicit analytics consent is saved.
 */
export function ConsentGoogleAnalytics({ measurementId }: ConsentGoogleAnalyticsProps) {
  const [allowed, setAllowed] = useState(false);

  useEffect(() => {
    const syncConsent = () => {
      setAllowed(hasAnalyticsConsent());
    };
    syncConsent();

    window.addEventListener(COOKIE_CONSENT_EVENT, syncConsent);
    window.addEventListener("storage", syncConsent);
    return () => {
      window.removeEventListener(COOKIE_CONSENT_EVENT, syncConsent);
      window.removeEventListener("storage", syncConsent);
    };
  }, []);

  if (!allowed) {
    return null;
  }

  return <GoogleAnalytics measurementId={measurementId} />;
}
