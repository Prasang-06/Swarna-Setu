export const SEO_DEFAULTS = {
  siteName: "AURIVON",
  legalEntityName: "AURIVON Marketplace Technologies Pvt. Ltd.",
  tagline: "Jewellery, made closer",
  defaultTitle: "AURIVON — Jewellery, made closer",
  defaultDescription:
    "Discover verified neighbourhood jewellery showrooms in Nagpur, explore gold and diamond catalogues, compare specifications, and request direct showroom quotations.",
  locale: "en_IN",
  language: "en",
  regionLabel: "Nagpur, Maharashtra, India",
} as const;

export const GA4_MEASUREMENT_ID_REGEX = /^G-[A-Z0-9]{4,20}$/i;

export const PRODUCTION_CANONICAL_ORIGIN = "https://aurivon.in";
const DEFAULT_FALLBACK_URL = "http://localhost:3000";

/**
 * Normalizes a configured base URL into an origin/base string with no trailing slash.
 * Falls back safely to `http://localhost:3000` when unset or invalid.
 */
export function normalizeSiteUrl(rawUrl?: string | null): string {
  if (!rawUrl || typeof rawUrl !== "string") {
    return DEFAULT_FALLBACK_URL;
  }

  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return DEFAULT_FALLBACK_URL;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return DEFAULT_FALLBACK_URL;
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, "");
    return `${parsed.origin}${cleanPath}`;
  } catch {
    return DEFAULT_FALLBACK_URL;
  }
}

/**
 * Resolves the canonical public site URL from environment variables without inventing a remote host.
 */
export function getSiteUrl(
  rawEnv: Record<string, string | undefined> = process.env
): string {
  const configured =
    rawEnv.APP_URL || rawEnv.NEXT_PUBLIC_APP_URL || rawEnv.NEXT_PUBLIC_SITE_URL;
  if (configured && configured.trim()) {
    return normalizeSiteUrl(configured);
  }
  if (rawEnv.NODE_ENV === "production") {
    return PRODUCTION_CANONICAL_ORIGIN;
  }
  return DEFAULT_FALLBACK_URL;
}

/**
 * Resolves a relative path or remote image/page URL to an absolute URL using the configured site origin.
 */
export function toAbsoluteUrl(
  pathOrUrl: string | null | undefined,
  siteUrl: string = getSiteUrl()
): string | null {
  if (!pathOrUrl || typeof pathOrUrl !== "string") {
    return null;
  }

  const trimmed = pathOrUrl.trim();
  if (!trimmed) {
    return null;
  }

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      return parsed.toString();
    } catch {
      return null;
    }
  }

  if (trimmed.startsWith("//") || /^[a-z]+:/i.test(trimmed)) {
    return null;
  }

  const base = normalizeSiteUrl(siteUrl);
  const normalizedPath = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  return `${base}${normalizedPath}`;
}

export interface SearchConsoleVerificationConfig {
  google?: string;
  bing?: string;
}

/**
 * Reads optional search engine site verification tokens strictly from environment configuration.
 * Never fabricates fallback verification tokens.
 */
export function getVerificationConfig(
  rawEnv: Record<string, string | undefined> = process.env
): SearchConsoleVerificationConfig {
  const google = rawEnv.GOOGLE_SITE_VERIFICATION?.trim();
  const bing = rawEnv.BING_SITE_VERIFICATION?.trim();

  return {
    ...(google ? { google } : {}),
    ...(bing ? { bing } : {}),
  };
}

/**
 * Reads and validates the optional Google Analytics 4 measurement ID (`G-XXXXXXXXXX`).
 * Returns null when unset, blank, or malformed so no script is rendered.
 */
export function getGaMeasurementId(
  rawId: string | null | undefined = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID
): string | null {
  if (!rawId || typeof rawId !== "string") {
    return null;
  }
  const trimmed = rawId.trim();
  if (!trimmed || !GA4_MEASUREMENT_ID_REGEX.test(trimmed)) {
    return null;
  }
  return trimmed.toUpperCase();
}

