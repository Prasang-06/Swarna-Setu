// =============================================================================
// AURIVON — MODULE 15: MATERIAL TAXONOMY, FASHION STYLES & COMPARE-AT PRICING
// Note: Material classification and purchaseMode remain strictly independent.
// =============================================================================

export const PRODUCT_MATERIAL_TYPES = [
  "artificial",
  "imitation",
  "fashion",
  "oxidised",
  "gold_plated",
  "silver",
  "sterling_silver",
  "gold",
  "diamond",
  "platinum",
  "gemstone",
  "other",
] as const;

export type ProductMaterialType = (typeof PRODUCT_MATERIAL_TYPES)[number];

export const FASHION_STYLE_OPTIONS = [
  "Traditional",
  "Modern",
  "Minimal",
  "Ethnic",
  "Oxidised",
  "Bridal",
  "Contemporary",
  "Kundan & Polki",
] as const;

export const FASHION_OCCASION_OPTIONS = [
  "Everyday",
  "Office Wear",
  "Party Wear",
  "Festive",
  "Wedding",
  "Engagement",
  "Anniversary",
  "Gifting",
] as const;

export const MATERIAL_DISPLAY_LABELS: Record<ProductMaterialType, string> = {
  artificial: "Artificial",
  imitation: "Imitation",
  fashion: "Fashion Jewellery",
  oxidised: "Oxidised",
  gold_plated: "Gold-Plated",
  silver: "Silver",
  sterling_silver: "925 Silver",
  gold: "Gold",
  diamond: "Diamond",
  platinum: "Platinum",
  gemstone: "Gemstone",
  other: "Other Material",
};

const MATERIAL_SYNONYM_MAP: Record<string, ProductMaterialType> = {
  artificial: "artificial",
  "artificial jewellery": "artificial",
  imitation: "imitation",
  "imitation jewellery": "imitation",
  fashion: "fashion",
  "fashion jewellery": "fashion",
  alloy: "imitation",
  brass: "imitation",
  copper: "imitation",
  terracotta: "fashion",
  beads: "fashion",
  oxidised: "oxidised",
  oxidized: "oxidised",
  "oxidised silver": "oxidised",
  "oxidized silver": "oxidised",
  gold_plated: "gold_plated",
  "gold-plated": "gold_plated",
  "gold plated": "gold_plated",
  "rose gold plated": "gold_plated",
  "micro gold plated": "gold_plated",
  "rhodium plated": "gold_plated",
  plated: "gold_plated",
  silver: "silver",
  sterling_silver: "sterling_silver",
  "sterling silver": "sterling_silver",
  "925 silver": "sterling_silver",
  "925": "sterling_silver",
  gold: "gold",
  "22k gold": "gold",
  "18k gold": "gold",
  "24k gold": "gold",
  "14k gold": "gold",
  diamond: "diamond",
  diamonds: "diamond",
  platinum: "platinum",
  gemstone: "gemstone",
  gemstones: "gemstone",
  other: "other",
};

/**
 * Normalizes free-text or enum material values into a canonical Module 15 material type.
 */
export function normalizeProductMaterial(raw: unknown): ProductMaterialType | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().toLowerCase().replace(/\s+/g, " ");
  if (!cleaned) return null;

  if (cleaned in MATERIAL_SYNONYM_MAP) {
    return MATERIAL_SYNONYM_MAP[cleaned];
  }

  const underscored = cleaned.replace(/[\s-]+/g, "_");
  if ((PRODUCT_MATERIAL_TYPES as readonly string[]).includes(underscored)) {
    return underscored as ProductMaterialType;
  }

  if (/oxid[is]ed/.test(cleaned)) return "oxidised";
  if (/gold[- ]?plated|micro[- ]?plated|rhodium|vermeil/.test(cleaned)) return "gold_plated";
  if (/artificial/.test(cleaned)) return "artificial";
  if (/imitation|alloy|brass/.test(cleaned)) return "imitation";
  if (/925|sterling/.test(cleaned)) return "sterling_silver";
  if (/\bsilver\b/.test(cleaned)) return "silver";
  if (/\bfashion\b/.test(cleaned)) return "fashion";
  if (/\bplatinum\b/.test(cleaned)) return "platinum";
  if (/\bdiamond\b/.test(cleaned)) return "diamond";
  if (/\bgemstone\b|\bkundan\b|\bpolki\b|\bpearl\b/.test(cleaned)) return "gemstone";
  if (/\bgold\b|\b22k\b|\b18k\b|\b24k\b|\b916\b/.test(cleaned)) return "gold";

  return "other";
}

export function formatMaterialDisplayLabel(raw: unknown): string | null {
  const norm = normalizeProductMaterial(raw);
  if (!norm) return null;
  return MATERIAL_DISPLAY_LABELS[norm];
}

/**
 * Maps any Module 15 material into the underlying ProductPricingProfile.metalType bucket
 * so dynamic bullion rates work seamlessly for fine metals while fashion/artificial use manual_fixed.
 */
export function resolvePricingMetalBucket(
  materialType: ProductMaterialType | string | null | undefined
): "gold" | "silver" | "platinum" | "diamond" | "gemstone" | "fashion" | "other" {
  const norm = normalizeProductMaterial(materialType);
  switch (norm) {
    case "gold":
      return "gold";
    case "silver":
    case "sterling_silver":
      return "silver";
    case "platinum":
      return "platinum";
    case "diamond":
      return "diamond";
    case "gemstone":
      return "gemstone";
    case "artificial":
    case "imitation":
    case "fashion":
    case "oxidised":
    case "gold_plated":
      return "fashion";
    default:
      return "other";
  }
}

export function isFashionCategoryMaterial(raw: unknown): boolean {
  const norm = normalizeProductMaterial(raw);
  return (
    norm === "artificial" ||
    norm === "imitation" ||
    norm === "fashion" ||
    norm === "oxidised" ||
    norm === "gold_plated" ||
    norm === "silver" ||
    norm === "sterling_silver" ||
    norm === "other"
  );
}

export interface CompareAtDiscountInfo {
  compareAtPrice: number;
  savingsInr: number;
  discountPercent: number;
}

/**
 * Computes genuine savings/discount percentage ONLY when compareAtPrice is strictly greater than selling price.
 * Never fabricates fake discounts or invalid percentages.
 */
export function resolveCompareAtDiscount(
  unitPrice: number | null | undefined,
  compareAtPrice: number | null | undefined
): CompareAtDiscountInfo | null {
  if (
    typeof unitPrice !== "number" ||
    typeof compareAtPrice !== "number" ||
    !Number.isFinite(unitPrice) ||
    !Number.isFinite(compareAtPrice) ||
    unitPrice <= 0 ||
    compareAtPrice <= unitPrice
  ) {
    return null;
  }

  const savingsInr = Math.round((compareAtPrice - unitPrice) * 100) / 100;
  const discountPercent = Math.round(((compareAtPrice - unitPrice) / compareAtPrice) * 100);
  if (discountPercent <= 0) {
    return {
      compareAtPrice,
      savingsInr,
      discountPercent: 1,
    };
  }

  return {
    compareAtPrice,
    savingsInr,
    discountPercent,
  };
}
