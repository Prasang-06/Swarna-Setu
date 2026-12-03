import { getSiteUrl, normalizeSiteUrl } from "./config";

/**
 * Strips query parameters and hash fragments and normalizes slashes into a clean canonical path.
 */
export function normalizeCanonicalPath(rawPath: string): string {
  const withoutHash = rawPath.split("#")[0] || "/";
  const withoutQuery = withoutHash.split("?")[0] || "/";
  const withLeadingSlash = withoutQuery.startsWith("/") ? withoutQuery : `/${withoutQuery}`;
  const collapsed = withLeadingSlash.replace(/\/{2,}/g, "/");
  if (collapsed.length > 1) {
    return collapsed.replace(/\/+$/, "");
  }
  return "/";
}

/**
 * Builds an absolute canonical URL for a clean pathname against the configured site origin.
 */
export function buildCanonicalUrl(
  rawPath: string,
  siteUrl: string = getSiteUrl()
): string {
  const base = normalizeSiteUrl(siteUrl);
  const path = normalizeCanonicalPath(rawPath);
  return `${base}${path}`;
}

export function buildProductCanonicalPath(product: {
  id: string;
  slug?: string | null;
}): string {
  const pathSegment = product.slug?.trim() || product.id.trim();
  return normalizeCanonicalPath(`/product/${pathSegment}`);
}

export function buildCategoryCanonicalPath(slug: string): string {
  return normalizeCanonicalPath(`/category/${slug.trim().toLowerCase()}`);
}

export function buildShopCanonicalPath(slug: string): string {
  return normalizeCanonicalPath(`/shops/${slug.trim()}`);
}

export function buildLegalCanonicalPath(slug: string): string {
  return normalizeCanonicalPath(`/legal/${slug.trim().toLowerCase()}`);
}

/**
 * Detects whether a request includes search, filter, sort, pagination, or tracking query params
 * so search/filter states can be marked `noindex, follow` while preserving the clean canonical URL.
 */
export function hasNonCanonicalSearchParams(
  searchParams?:
    | Record<string, string | string[] | undefined>
    | URLSearchParams
    | null
): boolean {
  if (!searchParams) {
    return false;
  }

  if (searchParams instanceof URLSearchParams) {
    for (const [, value] of searchParams.entries()) {
      if (value.trim().length > 0) {
        return true;
      }
    }
    return false;
  }

  for (const [, value] of Object.entries(searchParams)) {
    if (Array.isArray(value)) {
      if (value.some((v) => typeof v === "string" && v.trim().length > 0)) {
        return true;
      }
    } else if (typeof value === "string" && value.trim().length > 0) {
      return true;
    }
  }

  return false;
}

