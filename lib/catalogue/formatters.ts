import type { SerializedProduct } from "@/actions/catalogue";
import type { SerializedShop } from "@/actions/shops";
import type { PublicPriceSummaryDTO } from "@/lib/pricing/types";
import type { SerializedProductAttributeValue } from "@/lib/taxonomy/types";
import { sanitizeExternalWebsiteUrl, sanitizePublicMediaUrl } from "@/lib/media/url";

export { sanitizeExternalWebsiteUrl, sanitizePublicMediaUrl };

export function formatInrAmount(amount?: string | number | null, currency: string = "INR"): string {
  if (amount === null || amount === undefined || amount === "") return "—";
  const num = typeof amount === "number" ? amount : Number(amount);
  if (!Number.isFinite(num)) return String(amount);
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency,
      maximumFractionDigits: num % 1 === 0 ? 0 : 2,
    }).format(num);
  } catch {
    return `₹${num.toLocaleString("en-IN")}`;
  }
}

export function formatCardPriceInfo(pricingSummary?: PublicPriceSummaryDTO | null): {
  primaryLabel: string;
  secondaryLabel: string;
  isQuoteOnly: boolean;
  isStaleOrFallback: boolean;
} {
  if (!pricingSummary || pricingSummary.pricingMode === "quote_only") {
    return {
      primaryLabel: "Quotation on Showroom Enquiry",
      secondaryLabel: "Verified Bespoke Pricing",
      isQuoteOnly: true,
      isStaleOrFallback: false,
    };
  }

  if (pricingSummary.isRateUnavailable) {
    return {
      primaryLabel: "Rate Pending — Enquiry Only",
      secondaryLabel: `${pricingSummary.purityDisplayLabel} · Dynamic Rate`,
      isQuoteOnly: true,
      isStaleOrFallback: true,
    };
  }

  const priceText = pricingSummary.estimatedTotal
    ? formatInrAmount(pricingSummary.estimatedTotal, pricingSummary.currency)
    : pricingSummary.displayPriceLabel;

  return {
    primaryLabel: pricingSummary.isManualPrice ? priceText : `Est. ${priceText}`,
    secondaryLabel: pricingSummary.priceSourceBadge,
    isQuoteOnly: false,
    isStaleOrFallback: Boolean(pricingSummary.isStaleRate || pricingSummary.isManualRateSource),
  };
}

export const PLACEHOLDER_JEWELLERY_IMAGE =
  "https://images.unsplash.com/photo-1599643478518-a784e5dc4c8f?auto=format&fit=crop&w=900&q=80";

export const PLACEHOLDER_SHOP_COVER =
  "https://images.unsplash.com/photo-1617038220319-276d3cfab638?auto=format&fit=crop&w=1200&q=80";

export const SESSION_UPDATED_EVENT = "swarnasetu-session-updated";

export function emitSessionUpdated(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(SESSION_UPDATED_EVENT));
  }
}

/**
 * Client-safe return URL sanitizer preventing open-redirect vulnerabilities.
 */
export function sanitizeReturnUrl(raw: string | null | undefined, fallback: string): string {
  if (!raw || typeof raw !== "string") return fallback;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return fallback;
  }
  if (/^\/(https?:|javascript:|data:)/i.test(trimmed)) {
    return fallback;
  }
  return trimmed;
}

export function getProductPathId(product: { slug?: string | null; id: string }): string {
  return product.slug || product.id;
}

export function getProductPrimaryImage(product: {
  images?: Array<{ storagePath: string; isPrimary?: boolean }>;
}): string {
  if (product.images && product.images.length > 0) {
    const primary = product.images.find(
      (img) => img.isPrimary && sanitizePublicMediaUrl(img.storagePath)
    );
    if (primary) {
      return sanitizePublicMediaUrl(primary.storagePath, PLACEHOLDER_JEWELLERY_IMAGE)!;
    }
    for (const img of product.images) {
      const safe = sanitizePublicMediaUrl(img.storagePath);
      if (safe) return safe;
    }
  }
  return PLACEHOLDER_JEWELLERY_IMAGE;
}

export function getProductGalleryImages(product: {
  images?: Array<{ storagePath: string; isPrimary?: boolean; sortOrder?: number }>;
}): string[] {
  if (!product.images || product.images.length === 0) {
    return [PLACEHOLDER_JEWELLERY_IMAGE];
  }
  const sorted = [...product.images].sort((a, b) => {
    if (Boolean(a.isPrimary) !== Boolean(b.isPrimary)) return a.isPrimary ? -1 : 1;
    return (a.sortOrder ?? 0) - (b.sortOrder ?? 0);
  });
  const sanitized = sorted
    .map((img) => sanitizePublicMediaUrl(img.storagePath))
    .filter((url): url is string => Boolean(url));
  return sanitized.length > 0 ? sanitized : [PLACEHOLDER_JEWELLERY_IMAGE];
}

const ATTRIBUTE_ALIAS_MAP: Record<string, string> = {
  purity: "purity",
  metalType: "metal_type",
  metal_type: "metal_type",
  metalColour: "metal_colour",
  metal_colour: "metal_colour",
  stoneType: "stone_type",
  stone_type: "stone_type",
  stoneCertification: "stone_certification",
  stone_certification: "stone_certification",
  settingType: "setting_type",
  setting_type: "setting_type",
  ringSize: "ring_size",
  ring_size: "ring_size",
  designStyle: "design_style",
  design_style: "design_style",
  genderTarget: "gender_target",
  gender_target: "gender_target",
  hallmark: "hallmark",
  huid: "huid",
  finish: "finish",
  occasion: "occasion",
};

export function getProductAttribute(
  product: {
    attributes?: Record<string, unknown>;
    typedAttributes?: SerializedProductAttributeValue[];
  },
  key: string
): string | null {
  const attrs = product.attributes;

  // Prefer pre-composed stone summary if explicitly requested for legacy cards
  if (key === "stoneDetails" && attrs && typeof attrs.stoneDetails === "string" && attrs.stoneDetails.trim()) {
    return attrs.stoneDetails.trim();
  }

  if (Array.isArray(product.typedAttributes) && product.typedAttributes.length > 0) {
    const mappedCode = ATTRIBUTE_ALIAS_MAP[key] ?? key;
    const match = product.typedAttributes.find(
      (a) => a.code === key || a.code === mappedCode
    );
    if (match && match.displayValue && match.displayValue !== "—") {
      return match.displayValue;
    }
  }

  if (!attrs || typeof attrs !== "object") return null;
  const val = attrs[key];
  if (typeof val === "string" && val.trim().length > 0) {
    return val.trim();
  }
  if (typeof val === "number") {
    return String(val);
  }
  return null;
}

export function formatWeightGrams(grossWeight?: number | null, netWeight?: number | null): string {
  if (grossWeight && netWeight) {
    return `${grossWeight}g Gross / ${netWeight}g Net`;
  }
  if (grossWeight) {
    return `${grossWeight}g Gross`;
  }
  if (netWeight) {
    return `${netWeight}g Net`;
  }
  return "Weight on showroom enquiry";
}

export function formatAvailabilityLabel(status?: string | null): string {
  switch (status) {
    case "available":
      return "Available in Showroom";
    case "in_stock":
      return "In Stock";
    case "low_stock":
      return "Low Stock";
    case "made_to_order":
      return "Made to Order";
    case "custom_order":
      return "Custom Order";
    case "on_enquiry":
      return "Available on Enquiry";
    case "reserved":
      return "Currently Reserved";
    case "out_of_stock":
      return "Out of Stock";
    case "unavailable":
      return "Unavailable";
    default:
      return "Showroom Enquiry";
  }
}

export function formatProductStatusLabel(status?: string | null): string {
  switch (status) {
    case "draft":
      return "Draft";
    case "pending_review":
      return "Pending Review";
    case "rejected":
      return "Changes Requested / Rejected";
    case "active":
      return "Published";
    case "inactive":
      return "Inactive (Paused)";
    case "archived":
      return "Archived";
    default:
      return status || "Draft";
  }
}

export function formatStockModeLabel(mode?: string | null): string {
  switch (mode) {
    case "standard":
      return "Tracked Physical Stock";
    case "made_to_order":
      return "Made to Order";
    case "custom_order":
      return "Custom Order";
    case "on_enquiry":
      return "Available on Enquiry";
    case "unquantified":
      return "Showroom Display (Unquantified)";
    default:
      return "Tracked Physical Stock";
  }
}

export function formatMovementTypeLabel(movementType?: string | null): string {
  switch (movementType) {
    case "initial_seed":
      return "Initial Opening Stock";
    case "restock":
      return "Restock / Intake";
    case "manual_adjustment":
      return "Manual Adjustment";
    case "damage_loss":
      return "Damage / Loss Write-off";
    case "branch_transfer_in":
      return "Branch Transfer In";
    case "branch_transfer_out":
      return "Branch Transfer Out";
    case "reservation_hold":
      return "Reservation Hold";
    case "reservation_release":
      return "Reservation Released";
    default:
      return movementType || "Stock Event";
  }
}

export function getShopMonogram(shopName: string): string {
  const words = shopName
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return "AU";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

export function niceDate(iso?: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

const RECENT_KEY = "swarnasetu-recently-viewed-v1";

export function recordRecentlyViewedPublic(productId: string): void {
  if (typeof window === "undefined" || !productId) return;
  try {
    const raw = window.localStorage.getItem(RECENT_KEY);
    const list: string[] = raw ? JSON.parse(raw) : [];
    const next = [productId, ...list.filter((id) => id !== productId)].slice(0, 8);
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // ignore storage limits
  }
}

export function getRecentlyViewedPublicIds(excludeId?: string, limit = 4): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(RECENT_KEY);
    const list: string[] = raw ? JSON.parse(raw) : [];
    return list.filter((id) => id !== excludeId).slice(0, limit);
  } catch {
    return [];
  }
}

export function filterPublicProductsClient(
  products: SerializedProduct[],
  filters: {
    search?: string;
    purity?: string;
    shopId?: string;
    categorySlug?: string;
    sort?: string;
  }
): SerializedProduct[] {
  let list = [...products];
  const cat = (filters.categorySlug || "all").toLowerCase();

  if (cat !== "all") {
    const matchesCategoryHierarchy = (p: SerializedProduct, slugToMatch: string) =>
      p.category?.slug?.toLowerCase() === slugToMatch ||
      Boolean(p.taxonomy?.path?.some((item) => item.slug.toLowerCase() === slugToMatch));

    if (cat === "gold" || cat === "gold-22k") {
      list = list.filter((p) => {
        const purity = getProductAttribute(p, "purity") || "";
        const metal = getProductAttribute(p, "metalType") || "";
        return /22k|gold/i.test(`${p.title} ${p.description || ""} ${purity} ${metal}`);
      });
    } else if (cat === "diamonds") {
      list = list.filter((p) => {
        const stones = getProductAttribute(p, "stoneDetails") || getProductAttribute(p, "stoneType") || "";
        return (
          matchesCategoryHierarchy(p, "diamond-jewellery") ||
          /diamond|solitaire|polki/i.test(`${p.title} ${p.description || ""} ${stones}`)
        );
      });
    } else if (cat === "bridal") {
      list = list.filter(
        (p) =>
          matchesCategoryHierarchy(p, "bridal-sets") ||
          matchesCategoryHierarchy(p, "jewellery-sets") ||
          /bridal|choker|trousseau/i.test(`${p.title} ${p.description || ""}`)
      );
    } else {
      list = list.filter((p) => matchesCategoryHierarchy(p, cat));
    }
  }

  if (filters.purity && filters.purity !== "all") {
    const pur = filters.purity.toLowerCase();
    list = list.filter((p) => {
      const attrPurity = (getProductAttribute(p, "purity") || "").toLowerCase();
      return attrPurity.includes(pur) || p.title.toLowerCase().includes(pur);
    });
  }

  if (filters.shopId && filters.shopId !== "all") {
    list = list.filter((p) => p.shopId === filters.shopId);
  }

  if (filters.search && filters.search.trim()) {
    const q = filters.search.trim().toLowerCase();
    list = list.filter((p) => {
      const purity = getProductAttribute(p, "purity") || "";
      const stones = getProductAttribute(p, "stoneDetails") || getProductAttribute(p, "stoneType") || "";
      const tag = getProductAttribute(p, "tag") || "";
      const typedMatch =
        p.typedAttributes?.some((a) => a.displayValue.toLowerCase().includes(q)) ?? false;
      return (
        p.title.toLowerCase().includes(q) ||
        (p.description || "").toLowerCase().includes(q) ||
        (p.sku || "").toLowerCase().includes(q) ||
        (p.category?.name || "").toLowerCase().includes(q) ||
        (p.taxonomy?.displayPath || "").toLowerCase().includes(q) ||
        (p.shop?.displayName || "").toLowerCase().includes(q) ||
        (p.shop?.locality || "").toLowerCase().includes(q) ||
        purity.toLowerCase().includes(q) ||
        stones.toLowerCase().includes(q) ||
        tag.toLowerCase().includes(q) ||
        typedMatch
      );
    });
  }

  if (filters.sort === "weight-asc") {
    list.sort((a, b) => (a.grossWeight ?? Number.MAX_SAFE_INTEGER) - (b.grossWeight ?? Number.MAX_SAFE_INTEGER));
  } else if (filters.sort === "weight-desc") {
    list.sort((a, b) => (b.grossWeight ?? -1) - (a.grossWeight ?? -1));
  } else if (filters.sort === "price-asc") {
    list.sort((a, b) => {
      const pa = a.pricingSummary?.estimatedTotal ? Number(a.pricingSummary.estimatedTotal) : Number.MAX_SAFE_INTEGER;
      const pb = b.pricingSummary?.estimatedTotal ? Number(b.pricingSummary.estimatedTotal) : Number.MAX_SAFE_INTEGER;
      return pa - pb;
    });
  } else if (filters.sort === "price-desc") {
    list.sort((a, b) => {
      const pa = a.pricingSummary?.estimatedTotal ? Number(a.pricingSummary.estimatedTotal) : -1;
      const pb = b.pricingSummary?.estimatedTotal ? Number(b.pricingSummary.estimatedTotal) : -1;
      return pb - pa;
    });
  } else if (filters.sort === "title-asc") {
    list.sort((a, b) => a.title.localeCompare(b.title));
  }

  return list;
}

export function exportRowsToCsv(filename: string, headers: string[], rows: Array<Array<string | number | null | undefined>>): void {
  if (typeof window === "undefined") return;
  const escapeCell = (val: string | number | null | undefined): string => {
    const str = val === null || val === undefined ? "" : String(val);
    if (/[",\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csv = [headers.map(escapeCell).join(","), ...rows.map((r) => r.map(escapeCell).join(","))].join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export type ShopLite = SerializedShop;

