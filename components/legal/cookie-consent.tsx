"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Cookie, ShieldCheck, SlidersHorizontal, X } from "lucide-react";
import {
  COOKIE_CONSENT_EVENT,
  COOKIE_CONSENT_OPEN_PREFS_EVENT,
  getStoredCookieConsent,
  saveCookieConsent,
} from "@/lib/consent/cookie-consent";

export function CookieConsentBanner() {
  const [hydrated, setHydrated] = useState(false);
  const [bannerVisible, setBannerVisible] = useState(false);
  const [prefsOpen, setPrefsOpen] = useState(false);

  // Optional toggles strictly default to false (never preselected)
  const [analyticsEnabled, setAnalyticsEnabled] = useState(false);
  const [marketingEnabled, setMarketingEnabled] = useState(false);

  useEffect(() => {
    const existing = getStoredCookieConsent();
    if (!existing) {
      setBannerVisible(true);
      setAnalyticsEnabled(false);
      setMarketingEnabled(false);
    } else {
      setBannerVisible(false);
      setAnalyticsEnabled(existing.analytics);
      setMarketingEnabled(existing.marketing);
    }
    setHydrated(true);

    const handleOpenPrefs = () => {
      const current = getStoredCookieConsent();
      setAnalyticsEnabled(current?.analytics ?? false);
      setMarketingEnabled(current?.marketing ?? false);
      setPrefsOpen(true);
    };

    const handleConsentSync = () => {
      const current = getStoredCookieConsent();
      if (current) {
        setAnalyticsEnabled(current.analytics);
        setMarketingEnabled(current.marketing);
        setBannerVisible(false);
      }
    };

    window.addEventListener(COOKIE_CONSENT_OPEN_PREFS_EVENT, handleOpenPrefs);
    window.addEventListener(COOKIE_CONSENT_EVENT, handleConsentSync);
    return () => {
      window.removeEventListener(COOKIE_CONSENT_OPEN_PREFS_EVENT, handleOpenPrefs);
      window.removeEventListener(COOKIE_CONSENT_EVENT, handleConsentSync);
    };
  }, []);

  useEffect(() => {
    if (!prefsOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setPrefsOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [prefsOpen]);

  if (!hydrated) {
    return null;
  }

  const handleAcceptAll = () => {
    saveCookieConsent({ analytics: true, marketing: true });
    setAnalyticsEnabled(true);
    setMarketingEnabled(true);
    setBannerVisible(false);
    setPrefsOpen(false);
  };

  const handleRejectOptional = () => {
    saveCookieConsent({ analytics: false, marketing: false });
    setAnalyticsEnabled(false);
    setMarketingEnabled(false);
    setBannerVisible(false);
    setPrefsOpen(false);
  };

  const handleSavePrefs = () => {
    saveCookieConsent({
      analytics: analyticsEnabled,
      marketing: marketingEnabled,
    });
    setBannerVisible(false);
    setPrefsOpen(false);
  };

  return (
    <>
      {bannerVisible && !prefsOpen && (
        <aside
          className="cookie-banner"
          role="dialog"
          aria-live="polite"
          aria-label="Cookie and privacy consent"
        >
          <div className="cookie-banner-inner">
            <div className="cookie-banner-copy">
              <div className="cookie-banner-title">
                <Cookie size={16} color="var(--gold-dark)" aria-hidden="true" />
                <strong>Privacy &amp; Cookie Preferences</strong>
              </div>
              <p>
                AURIVON uses <strong>strictly essential</strong> cookies for authentication security,
                bag state, and theme preferences. Optional analytics and marketing attribution cookies
                are disabled by default and load only if you choose to enable them. Review our{" "}
                <Link href="/legal/privacy">Privacy Policy</Link>.
              </p>
            </div>
            <div className="cookie-banner-actions">
              <button
                type="button"
                className="button button--light button--sm"
                onClick={handleRejectOptional}
              >
                Reject Optional
              </button>
              <button
                type="button"
                className="button button--quiet button--sm"
                onClick={() => setPrefsOpen(true)}
              >
                <SlidersHorizontal size={13} aria-hidden="true" /> Manage Preferences
              </button>
              <button
                type="button"
                className="button button--gold button--sm"
                onClick={handleAcceptAll}
              >
                Accept All
              </button>
            </div>
          </div>
        </aside>
      )}

      {prefsOpen && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPrefsOpen(false);
          }}
        >
          <div
            className="modal-card cookie-prefs-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cookie-prefs-heading"
          >
            <div className="modal-head">
              <div>
                <h2 id="cookie-prefs-heading" style={{ fontSize: 18, margin: 0 }}>
                  Cookie &amp; Tracking Preferences
                </h2>
                <p style={{ fontSize: 12, color: "var(--muted)", marginTop: 4 }}>
                  You can update or withdraw optional consent at any time. Essential security cookies
                  cannot be disabled as sign-in and cart functionality depend on them.
                </p>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setPrefsOpen(false)}
                aria-label="Close cookie preferences"
              >
                <X size={16} />
              </button>
            </div>

            <div className="modal-body" style={{ display: "grid", gap: 14 }}>
              <div className="cookie-category-card">
                <div className="cookie-category-row">
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <ShieldCheck size={15} color="var(--green)" aria-hidden="true" />
                      <strong>Essential Security &amp; Session Cookies</strong>
                    </div>
                    <p>
                      Required for Supabase Auth SSR sign-in sessions, CSRF/session integrity, shopping
                      bag persistence, and display theme settings.
                    </p>
                  </div>
                  <span className="badge badge--success">Always Active</span>
                </div>
              </div>

              <label className="cookie-category-card cookie-category-toggle">
                <div className="cookie-category-row">
                  <div>
                    <strong>Analytics &amp; Storefront Insights</strong>
                    <p>
                      Allows AURIVON to measure non-identifying page views, search interest, and
                      optional GA4 insights (when configured) to improve showroom discovery. Zero PII is
                      recorded.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={analyticsEnabled}
                    onChange={(e) => setAnalyticsEnabled(e.target.checked)}
                    aria-label="Enable optional analytics cookies"
                  />
                </div>
              </label>

              <label className="cookie-category-card cookie-category-toggle">
                <div className="cookie-category-row">
                  <div>
                    <strong>Campaign &amp; Marketing Attribution</strong>
                    <p>
                      Allows measurement of referral sources and UTM campaign performance. Optional and
                      never preselected.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={marketingEnabled}
                    onChange={(e) => setMarketingEnabled(e.target.checked)}
                    aria-label="Enable optional marketing attribution cookies"
                  />
                </div>
              </label>

              <p style={{ fontSize: 11.5, color: "var(--muted)", lineHeight: 1.6, margin: 0 }}>
                Read full details in our <Link href="/legal/privacy" onClick={() => setPrefsOpen(false)} style={{ textDecoration: "underline", color: "var(--gold-dark)" }}>Privacy Policy &amp; Data Rights</Link>. Consent controls support technical preference enforcement alongside formal DPDP legal review.
              </p>

              <div className="cookie-modal-actions">
                <button
                  type="button"
                  className="button button--light button--sm"
                  onClick={handleRejectOptional}
                >
                  Reject Optional
                </button>
                <button
                  type="button"
                  className="button button--quiet button--sm"
                  onClick={handleSavePrefs}
                >
                  Save My Choices
                </button>
                <button
                  type="button"
                  className="button button--gold button--sm"
                  onClick={handleAcceptAll}
                >
                  Accept All
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
