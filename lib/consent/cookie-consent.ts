export const COOKIE_CONSENT_STORAGE_KEY = "aurivon-cookie-consent-v1";
export const COOKIE_CONSENT_COOKIE_NAME = "aurivon_consent";
export const COOKIE_CONSENT_EVENT = "aurivon-consent-updated";
export const COOKIE_CONSENT_OPEN_PREFS_EVENT = "aurivon-open-cookie-prefs";
export const COOKIE_CONSENT_VERSION = 1;

export interface CookieConsentPreferences {
  essential: true;
  analytics: boolean;
  marketing: boolean;
  updatedAt: string;
  version: number;
}

export function getDefaultCookiePreferences(): CookieConsentPreferences {
  return {
    essential: true,
    analytics: false,
    marketing: false,
    updatedAt: "",
    version: COOKIE_CONSENT_VERSION,
  };
}

export function getStoredCookieConsent(): CookieConsentPreferences | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(COOKIE_CONSENT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CookieConsentPreferences>;
    if (typeof parsed.analytics !== "boolean" || typeof parsed.marketing !== "boolean") {
      return null;
    }
    return {
      essential: true,
      analytics: parsed.analytics,
      marketing: parsed.marketing,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : "",
      version: typeof parsed.version === "number" ? parsed.version : COOKIE_CONSENT_VERSION,
    };
  } catch {
    return null;
  }
}

export function hasAnalyticsConsent(): boolean {
  return getStoredCookieConsent()?.analytics === true;
}

export function hasMarketingConsent(): boolean {
  return getStoredCookieConsent()?.marketing === true;
}

export function saveCookieConsent(choices: {
  analytics: boolean;
  marketing: boolean;
}): CookieConsentPreferences {
  const next: CookieConsentPreferences = {
    essential: true,
    analytics: Boolean(choices.analytics),
    marketing: Boolean(choices.marketing),
    updatedAt: new Date().toISOString(),
    version: COOKIE_CONSENT_VERSION,
  };

  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(COOKIE_CONSENT_STORAGE_KEY, JSON.stringify(next));
      const isHttps = window.location.protocol === "https:";
      const value = `v${next.version}:a${next.analytics ? 1 : 0}:m${next.marketing ? 1 : 0}`;
      document.cookie = `${COOKIE_CONSENT_COOKIE_NAME}=${value}; Max-Age=15552000; Path=/; SameSite=Lax${
        isHttps ? "; Secure" : ""
      }`;
      if (!next.analytics) {
        window.localStorage.removeItem("aurivon-analytics-sid-v1");
      }
    } catch {
      // Ignore storage quota errors in private browsing
    }

    window.dispatchEvent(new CustomEvent(COOKIE_CONSENT_EVENT, { detail: next }));
  }

  return next;
}

export function openCookiePreferences(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(COOKIE_CONSENT_OPEN_PREFS_EVENT));
  }
}
