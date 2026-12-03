import type { Metadata } from "next";
import type { SerializedProduct } from "@/actions/catalogue";
import type { SerializedShop } from "@/actions/shops";
import { getProductAttribute, formatWeightGrams } from "@/lib/catalogue/formatters";
import { sanitizePublicMediaUrl } from "@/lib/media/url";
import {
  buildCanonicalUrl,
  buildCategoryCanonicalPath,
  buildLegalCanonicalPath,
  buildProductCanonicalPath,
  buildShopCanonicalPath,
} from "./canonical";
import { getSiteUrl, getVerificationConfig, SEO_DEFAULTS, toAbsoluteUrl } from "./config";

/**
 * Strips whitespace, newlines, and angle brackets from dynamic values used in metadata.
 */
export function cleanSeoText(input?: string | null): string {
  if (!input || typeof input !== "string") {
    return "";
  }
  return input
    .replace(/[<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Truncates a meta description cleanly at a word boundary without cutting words abruptly.
 */
export function truncateSeoDescription(text: string, maxLength = 158): string {
  const cleaned = cleanSeoText(text);
  if (!cleaned) {
    return SEO_DEFAULTS.defaultDescription;
  }
  if (cleaned.length <= maxLength) {
    return cleaned;
  }
  const sliced = cleaned.slice(0, maxLength - 3);
  const lastSpace = sliced.lastIndexOf(" ");
  const cut = lastSpace > Math.floor(maxLength * 0.6) ? sliced.slice(0, lastSpace) : sliced;
  return `${cut.replace(/[,.;:\-]+$/, "")}...`;
}

const DEFAULT_OG_IMAGE_PATH = "/og-aurivon.png";

function buildSocialMetadata(params: {
  title: string;
  description: string;
  canonicalUrl: string;
  imageUrl?: string | null;
  type?: "website" | "article";
  siteUrl: string;
}) {
  const resolvedImage = toAbsoluteUrl(params.imageUrl || DEFAULT_OG_IMAGE_PATH, params.siteUrl);
  const isDefaultBrandOg = !params.imageUrl || params.imageUrl === DEFAULT_OG_IMAGE_PATH;

  return {
    openGraph: {
      title: params.title,
      description: params.description,
      url: params.canonicalUrl,
      siteName: SEO_DEFAULTS.siteName,
      locale: SEO_DEFAULTS.locale,
      type: params.type ?? "website",
      ...(resolvedImage
        ? {
            images: [
              {
                url: resolvedImage,
                ...(isDefaultBrandOg ? { width: 1200, height: 630 } : { width: 1200, height: 630 }),
                alt: params.title,
              },
            ],
          }
        : {}),
    },
    twitter: {
      card: (resolvedImage ? "summary_large_image" : "summary") as "summary_large_image" | "summary",
      title: params.title,
      description: params.description,
      ...(resolvedImage ? { images: [resolvedImage] } : {}),
    },
  };
}

export function buildRootLayoutMetadata(
  rawEnv: Record<string, string | undefined> = process.env
): Metadata {
  const siteUrl = getSiteUrl(rawEnv);
  const verification = getVerificationConfig(rawEnv);
  const defaultOgAbs = toAbsoluteUrl(DEFAULT_OG_IMAGE_PATH, siteUrl);

  return {
    metadataBase: new URL(siteUrl),
    title: {
      default: SEO_DEFAULTS.defaultTitle,
      template: `%s | ${SEO_DEFAULTS.siteName}`,
    },
    description: SEO_DEFAULTS.defaultDescription,
    applicationName: SEO_DEFAULTS.siteName,
    manifest: "/manifest.webmanifest",
    icons: {
      icon: [
        { url: "/favicon.svg", type: "image/svg+xml" },
        { url: "/favicon.ico", sizes: "any" },
        { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
        { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
      ],
      apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
      shortcut: ["/favicon.ico"],
    },
    keywords: [
      "AURIVON",
      "jewellery marketplace",
      "Nagpur jewellers",
      "custom jewellery",
      "gold jewellery",
      "artificial jewellery",
      "verified jewellers Nagpur",
    ],
    openGraph: {
      title: SEO_DEFAULTS.defaultTitle,
      description: SEO_DEFAULTS.defaultDescription,
      siteName: SEO_DEFAULTS.siteName,
      locale: SEO_DEFAULTS.locale,
      type: "website",
      ...(defaultOgAbs
        ? {
            images: [
              {
                url: defaultOgAbs,
                width: 1200,
                height: 630,
                alt: SEO_DEFAULTS.defaultTitle,
              },
            ],
          }
        : {}),
    },
    twitter: {
      card: "summary_large_image",
      title: SEO_DEFAULTS.defaultTitle,
      description: SEO_DEFAULTS.defaultDescription,
      ...(defaultOgAbs ? { images: [defaultOgAbs] } : {}),
    },
    ...(verification.google || verification.bing
      ? {
          verification: {
            ...(verification.google ? { google: verification.google } : {}),
            ...(verification.bing ? { other: { "msvalidate.01": verification.bing } } : {}),
          },
        }
      : {}),
  };
}

export function buildHomeMetadata(siteUrl: string = getSiteUrl()): Metadata {
  const title = SEO_DEFAULTS.defaultTitle;
  const description = SEO_DEFAULTS.defaultDescription;
  const canonicalUrl = buildCanonicalUrl("/", siteUrl);

  return {
    title: { absolute: title },
    description,
    alternates: { canonical: canonicalUrl },
    robots: { index: true, follow: true },
    ...buildSocialMetadata({
      title,
      description,
      canonicalUrl,
      imageUrl: DEFAULT_OG_IMAGE_PATH,
      type: "website",
      siteUrl,
    }),
  };
}

export function buildCategoryMetadata(params: {
  slug: string;
  title: string;
  description?: string | null;
  imageUrl?: string | null;
  hasSearchOrFilterParams?: boolean;
  siteUrl?: string;
}): Metadata {
  const siteUrl = params.siteUrl ?? getSiteUrl();
  const canonicalUrl = buildCanonicalUrl(buildCategoryCanonicalPath(params.slug), siteUrl);
  const cleanTitle = cleanSeoText(params.title) || "Nagpur Jewellery Collection";
  const description = truncateSeoDescription(
    params.description ||
      `Explore verified ${cleanTitle} listings from Nagpur jewellers on AURIVON.`
  );
  const isFiltered = Boolean(params.hasSearchOrFilterParams);

  const safeOgImage = sanitizePublicMediaUrl(params.imageUrl);

  return {
    title: cleanTitle,
    description,
    alternates: { canonical: canonicalUrl },
    robots: {
      index: !isFiltered,
      follow: true,
    },
    ...buildSocialMetadata({
      title: `${cleanTitle} | ${SEO_DEFAULTS.siteName}`,
      description,
      canonicalUrl,
      imageUrl: safeOgImage,
      type: "website",
      siteUrl,
    }),
  };
}

export function buildProductMetadata(
  product: SerializedProduct,
  siteUrl: string = getSiteUrl()
): Metadata {
  const canonicalUrl = buildCanonicalUrl(buildProductCanonicalPath(product), siteUrl);
  const shopName = cleanSeoText(product.shop?.displayName);
  const locality = cleanSeoText(product.shop?.locality)?.split(",")[0]?.trim();
  const cleanTitle = cleanSeoText(product.title) || "Fine Jewellery Piece";

  const pageTitle = shopName ? `${cleanTitle} — ${shopName}` : cleanTitle;

  const purity = cleanSeoText(getProductAttribute(product, "purity"));
  const weightText =
    product.grossWeight || product.netWeight
      ? formatWeightGrams(product.grossWeight, product.netWeight)
      : "";
  const categoryName = cleanSeoText(product.category?.name || product.taxonomy?.category?.name);

  const fallbackDescParts = [
    cleanTitle,
    categoryName ? `(${categoryName})` : "",
    shopName ? `by ${shopName}${locality ? `, ${locality}` : ""}` : "",
    weightText ? `Weight: ${weightText}` : "",
    purity ? `Purity: ${purity}` : "",
    "View specifications, pricing availability, and showroom fulfilment options on AURIVON.",
  ].filter(Boolean);

  const description = truncateSeoDescription(
    cleanSeoText(product.description) || fallbackDescParts.join(". ")
  );

  const primaryRaw =
    product.images?.find((img) => img.isPrimary && sanitizePublicMediaUrl(img.storagePath))
      ?.storagePath ??
    product.images?.find((img) => sanitizePublicMediaUrl(img.storagePath))?.storagePath ??
    null;
  const primaryImage = sanitizePublicMediaUrl(primaryRaw);

  return {
    title: pageTitle,
    description,
    alternates: { canonical: canonicalUrl },
    robots: { index: true, follow: true },
    ...buildSocialMetadata({
      title: `${pageTitle} | ${SEO_DEFAULTS.siteName}`,
      description,
      canonicalUrl,
      imageUrl: primaryImage,
      type: "website",
      siteUrl,
    }),
  };
}

export function buildShopMetadata(
  shop: SerializedShop,
  siteUrl: string = getSiteUrl(),
  options: { hasSearchOrFilterParams?: boolean } = {}
): Metadata {
  const canonicalUrl = buildCanonicalUrl(buildShopCanonicalPath(shop.slug), siteUrl);
  const displayName = cleanSeoText(shop.displayName) || "Verified Jewellery Showroom";
  const locality = cleanSeoText(shop.locality)?.split(",")[0]?.trim();
  const title = locality ? `${displayName} (${locality}) — Verified Showroom` : displayName;

  const fallbackDesc = `${displayName} is a verified jewellery showroom${
    locality ? ` in ${locality}, Nagpur` : " in Nagpur"
  } on AURIVON. Explore active jewellery pieces, view showroom timings, and submit direct quotation enquiries.`;
  const description = truncateSeoDescription(cleanSeoText(shop.description) || fallbackDesc);

  const ogImage =
    sanitizePublicMediaUrl(shop.bannerUrl) || sanitizePublicMediaUrl(shop.logoUrl) || null;
  const isFiltered = Boolean(options.hasSearchOrFilterParams);

  return {
    title,
    description,
    alternates: { canonical: canonicalUrl },
    robots: { index: !isFiltered, follow: true },
    ...buildSocialMetadata({
      title: `${title} | ${SEO_DEFAULTS.siteName}`,
      description,
      canonicalUrl,
      imageUrl: ogImage,
      type: "website",
      siteUrl,
    }),
  };
}

export function buildLegalMetadata(params: {
  slug: string;
  title: string;
  description: string;
  siteUrl?: string;
}): Metadata {
  const siteUrl = params.siteUrl ?? getSiteUrl();
  const canonicalUrl = buildCanonicalUrl(buildLegalCanonicalPath(params.slug), siteUrl);
  const cleanTitle = cleanSeoText(params.title);
  const description = truncateSeoDescription(params.description);

  return {
    title: cleanTitle,
    description,
    alternates: { canonical: canonicalUrl },
    robots: { index: true, follow: true },
    ...buildSocialMetadata({
      title: `${cleanTitle} | ${SEO_DEFAULTS.siteName}`,
      description,
      canonicalUrl,
      type: "article",
      siteUrl,
    }),
  };
}

export function buildNoIndexMetadata(params: {
  title: string;
  description: string;
  canonicalPath?: string;
  follow?: boolean;
  siteUrl?: string;
}): Metadata {
  const siteUrl = params.siteUrl ?? getSiteUrl();
  const follow = params.follow ?? false;

  return {
    title: cleanSeoText(params.title),
    description: truncateSeoDescription(params.description),
    ...(params.canonicalPath
      ? { alternates: { canonical: buildCanonicalUrl(params.canonicalPath, siteUrl) } }
      : {}),
    robots: {
      index: false,
      follow,
      nocache: !follow,
      googleBot: {
        index: false,
        follow,
      },
    },
  };
}
