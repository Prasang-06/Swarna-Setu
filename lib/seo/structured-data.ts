import type { SerializedProduct } from "@/actions/catalogue";
import type { SerializedShop } from "@/actions/shops";
import { getProductAttribute } from "@/lib/catalogue/formatters";
import {
  buildCanonicalUrl,
  buildProductCanonicalPath,
  buildShopCanonicalPath,
} from "./canonical";
import { getSiteUrl, SEO_DEFAULTS, toAbsoluteUrl } from "./config";
import { cleanSeoText, truncateSeoDescription } from "./metadata";

export type JsonLdNode = Record<string, unknown>;

const DAY_OF_WEEK_SCHEMA_MAP: Record<string, string> = {
  monday: "https://schema.org/Monday",
  tuesday: "https://schema.org/Tuesday",
  wednesday: "https://schema.org/Wednesday",
  thursday: "https://schema.org/Thursday",
  friday: "https://schema.org/Friday",
  saturday: "https://schema.org/Saturday",
  sunday: "https://schema.org/Sunday",
};

/**
 * Maps internal AURIVON product availability statuses to official Schema.org ItemAvailability URIs.
 * Uses `PreOrder` for custom/made-to-order items because `MadeToOrder` is not a valid Schema.org enum.
 */
export function mapAvailabilityToSchemaOrg(
  availabilityStatus?: string | null
): string | undefined {
  switch (availabilityStatus) {
    case "available":
    case "in_stock":
      return "https://schema.org/InStock";
    case "low_stock":
    case "reserved":
      return "https://schema.org/LimitedAvailability";
    case "made_to_order":
    case "custom_order":
      return "https://schema.org/PreOrder";
    case "on_enquiry":
      return "https://schema.org/InStoreOnly";
    case "out_of_stock":
    case "unavailable":
      return "https://schema.org/OutOfStock";
    default:
      return undefined;
  }
}

export function buildOrganizationJsonLd(siteUrl: string = getSiteUrl()): JsonLdNode {
  const normalizedHome = buildCanonicalUrl("/", siteUrl);
  const logoUrl = toAbsoluteUrl("/favicon.svg", siteUrl);

  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": `${normalizedHome}#organization`,
    name: SEO_DEFAULTS.siteName,
    legalName: SEO_DEFAULTS.legalEntityName,
    url: normalizedHome,
    ...(logoUrl ? { logo: logoUrl } : {}),
    description: SEO_DEFAULTS.defaultDescription,
    areaServed: {
      "@type": "City",
      name: "Nagpur",
      containedInPlace: {
        "@type": "AdministrativeArea",
        name: "Maharashtra",
      },
    },
  };
}

export function buildWebSiteJsonLd(siteUrl: string = getSiteUrl()): JsonLdNode {
  const normalizedHome = buildCanonicalUrl("/", siteUrl);
  const searchTarget = `${buildCanonicalUrl("/category/all", siteUrl)}?q={search_term_string}`;

  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": `${normalizedHome}#website`,
    name: SEO_DEFAULTS.siteName,
    url: normalizedHome,
    inLanguage: "en-IN",
    publisher: {
      "@id": `${normalizedHome}#organization`,
    },
    potentialAction: {
      "@type": "SearchAction",
      target: {
        "@type": "EntryPoint",
        urlTemplate: searchTarget,
      },
      "query-input": "required name=search_term_string",
    },
  };
}

export function buildBreadcrumbListJsonLd(
  items: Array<{ name: string; pathOrUrl: string }>,
  siteUrl: string = getSiteUrl()
): JsonLdNode {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, idx) => ({
      "@type": "ListItem",
      position: idx + 1,
      name: cleanSeoText(item.name) || "Page",
      item: toAbsoluteUrl(item.pathOrUrl, siteUrl) || buildCanonicalUrl("/", siteUrl),
    })),
  };
}

export function buildCollectionPageJsonLd(params: {
  name: string;
  description: string;
  canonicalPath: string;
  numberOfItems?: number;
  productLinks?: Array<{ name: string; path: string }>;
  siteUrl?: string;
}): JsonLdNode {
  const siteUrl = params.siteUrl ?? getSiteUrl();
  const normalizedHome = buildCanonicalUrl("/", siteUrl);
  const url = buildCanonicalUrl(params.canonicalPath, siteUrl);

  const itemList =
    params.productLinks && params.productLinks.length > 0
      ? {
          mainEntity: {
            "@type": "ItemList",
            ...(typeof params.numberOfItems === "number"
              ? { numberOfItems: params.numberOfItems }
              : {}),
            itemListElement: params.productLinks.slice(0, 12).map((item, index) => ({
              "@type": "ListItem",
              position: index + 1,
              name: cleanSeoText(item.name),
              url: buildCanonicalUrl(item.path, siteUrl),
            })),
          },
        }
      : {};

  return {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    "@id": `${url}#collection`,
    name: cleanSeoText(params.name),
    description: truncateSeoDescription(params.description, 220),
    url,
    inLanguage: "en-IN",
    isPartOf: {
      "@id": `${normalizedHome}#website`,
    },
    ...itemList,
  };
}

/**
 * Builds truthful Schema.org Product JSON-LD.
 * Emits `offers` ONLY when a verified numeric non-quote price exists; never fabricates prices,
 * SKUs, availability, ratings, or reviews.
 */
export function buildProductJsonLd(
  product: SerializedProduct,
  siteUrl: string = getSiteUrl()
): JsonLdNode {
  const canonicalUrl = buildCanonicalUrl(buildProductCanonicalPath(product), siteUrl);
  const shopUrl = product.shop?.slug
    ? buildCanonicalUrl(buildShopCanonicalPath(product.shop.slug), siteUrl)
    : undefined;

  const images = (product.images ?? [])
    .map((img) => toAbsoluteUrl(img.storagePath, siteUrl))
    .filter((url): url is string => Boolean(url));

  const purity = cleanSeoText(getProductAttribute(product, "purity"));
  const metalType = cleanSeoText(getProductAttribute(product, "metalType"));
  const material = [purity, metalType].filter(Boolean).join(" ").trim();
  const categoryLabel = cleanSeoText(
    product.taxonomy?.displayPath || product.category?.name
  );

  const weightNum = product.netWeight ?? product.grossWeight;
  const hasWeight = typeof weightNum === "number" && Number.isFinite(weightNum) && weightNum > 0;

  const description =
    cleanSeoText(product.description) ||
    truncateSeoDescription(
      [
        cleanSeoText(product.title),
        categoryLabel ? `in ${categoryLabel}` : "",
        product.shop?.displayName ? `crafted by ${cleanSeoText(product.shop.displayName)}` : "",
        hasWeight ? `Weight: ${weightNum} g` : "",
      ]
        .filter(Boolean)
        .join(" — ")
    );

  // Strict Offer gate: emit Offer only when a verified numeric non-quote INR price exists
  const ps = product.pricingSummary;
  const numericEstimatedTotal =
    ps && ps.estimatedTotal !== null && ps.estimatedTotal !== undefined
      ? Number(ps.estimatedTotal)
      : NaN;

  const hasVerifiedOfferPrice = Boolean(
    ps &&
      ps.pricingMode !== "quote_only" &&
      !ps.isRateUnavailable &&
      product.availabilityStatus !== "on_enquiry" &&
      Number.isFinite(numericEstimatedTotal) &&
      numericEstimatedTotal > 0
  );

  const schemaAvailability = mapAvailabilityToSchemaOrg(product.availabilityStatus);

  const node: JsonLdNode = {
    "@context": "https://schema.org",
    "@type": "Product",
    "@id": `${canonicalUrl}#product`,
    name: cleanSeoText(product.title),
    description,
    url: canonicalUrl,
    ...(images.length > 0 ? { image: images } : {}),
    ...(product.sku?.trim() ? { sku: cleanSeoText(product.sku) } : {}),
    ...(categoryLabel ? { category: categoryLabel } : {}),
    ...(material ? { material } : {}),
    ...(hasWeight
      ? {
          weight: {
            "@type": "QuantitativeValue",
            value: weightNum,
            unitCode: "GRM",
          },
        }
      : {}),
    ...(product.shop?.displayName
      ? {
          brand: {
            "@type": "Brand",
            name: cleanSeoText(product.shop.displayName),
          },
        }
      : {}),
    ...(hasVerifiedOfferPrice && ps
      ? {
          offers: {
            "@type": "Offer",
            url: canonicalUrl,
            priceCurrency: ps.currency || "INR",
            price: numericEstimatedTotal.toFixed(2),
            itemCondition: "https://schema.org/NewCondition",
            ...(schemaAvailability ? { availability: schemaAvailability } : {}),
            ...(product.shop?.displayName
              ? {
                  seller: {
                    "@type": "JewelryStore",
                    name: cleanSeoText(product.shop.displayName),
                    ...(shopUrl ? { url: shopUrl } : {}),
                  },
                }
              : {}),
          },
        }
      : {}),
  };

  return node;
}

/**
 * Builds truthful Schema.org JewelryStore (subtype of LocalBusiness) JSON-LD strictly for verified active showrooms.
 * Omits missing address/geo/hours fields and never fabricates reviews or ratings.
 */
export function buildJewelryStoreJsonLd(
  shop: SerializedShop,
  siteUrl: string = getSiteUrl()
): JsonLdNode {
  const shopUrl = buildCanonicalUrl(buildShopCanonicalPath(shop.slug), siteUrl);
  const logoUrl = toAbsoluteUrl(shop.logoUrl, siteUrl);
  const bannerUrl = toAbsoluteUrl(shop.bannerUrl, siteUrl);

  const primaryBranch =
    shop.branches?.find((b) => b.isPrimary) ?? shop.branches?.[0] ?? null;

  const streetAddress = cleanSeoText(primaryBranch?.address || shop.address);
  const locality = cleanSeoText(primaryBranch?.locality || shop.locality);
  const city = cleanSeoText(primaryBranch?.city);
  const region = cleanSeoText(primaryBranch?.state);
  const postalCode = cleanSeoText(primaryBranch?.pincode);
  const telephone = cleanSeoText(shop.contactPhone || primaryBranch?.contactPhone);
  const email = cleanSeoText(shop.contactEmail);

  const hasAddressParts = Boolean(streetAddress || locality || city || region || postalCode);
  const resolvedLocality = city || locality;

  const hasGeo =
    primaryBranch &&
    typeof primaryBranch.latitude === "number" &&
    Number.isFinite(primaryBranch.latitude) &&
    typeof primaryBranch.longitude === "number" &&
    Number.isFinite(primaryBranch.longitude);

  const openingHoursSpecification = (shop.operatingHours ?? [])
    .filter((entry) => entry.isOpen && entry.openTime && entry.closeTime)
    .map((entry) => {
      const schemaDay = DAY_OF_WEEK_SCHEMA_MAP[entry.dayOfWeek.toLowerCase()];
      if (!schemaDay) return null;
      return {
        "@type": "OpeningHoursSpecification",
        dayOfWeek: schemaDay,
        opens: entry.openTime,
        closes: entry.closeTime,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  let validWebsite: string | undefined;
  if (shop.website && /^https?:\/\//i.test(shop.website.trim())) {
    try {
      validWebsite = new URL(shop.website.trim()).toString();
    } catch {
      validWebsite = undefined;
    }
  }

  return {
    "@context": "https://schema.org",
    "@type": "JewelryStore",
    "@id": `${shopUrl}#showroom`,
    name: cleanSeoText(shop.displayName),
    url: shopUrl,
    ...(cleanSeoText(shop.description) ? { description: cleanSeoText(shop.description) } : {}),
    ...(bannerUrl ? { image: bannerUrl } : {}),
    ...(logoUrl ? { logo: logoUrl } : {}),
    ...(telephone ? { telephone } : {}),
    ...(email ? { email } : {}),
    ...(validWebsite ? { sameAs: [validWebsite] } : {}),
    ...(hasAddressParts
      ? {
          address: {
            "@type": "PostalAddress",
            ...(streetAddress ? { streetAddress } : {}),
            ...(resolvedLocality ? { addressLocality: resolvedLocality } : {}),
            ...(region ? { addressRegion: region } : {}),
            ...(postalCode ? { postalCode } : {}),
            addressCountry: "IN",
          },
        }
      : {}),
    ...(hasGeo
      ? {
          geo: {
            "@type": "GeoCoordinates",
            latitude: primaryBranch.latitude,
            longitude: primaryBranch.longitude,
          },
        }
      : {}),
    ...(openingHoursSpecification.length > 0 ? { openingHoursSpecification } : {}),
  };
}

