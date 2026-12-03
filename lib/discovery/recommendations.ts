import type { SerializedProduct } from "@/actions/catalogue";
import {
  formatAvailabilityLabel,
  formatCardPriceInfo,
  formatInrAmount,
  getProductAttribute,
} from "@/lib/catalogue/formatters";
import { resolveProductPurchasePolicy } from "@/lib/catalogue/purchasing";
import type {
  CompareMatrixCell,
  CompareMatrixResult,
  CompareMatrixRow,
} from "./types";

/**
 * Verifies whether a serialized product satisfies marketplace public visibility eligibility.
 */
export function isEligiblePublicProduct(
  product: SerializedProduct,
  allowPublicDisplayWhenOutOfStock: boolean
): boolean {
  if (product.status !== "active") return false;
  if (!product.shop || product.shop.verificationStatus !== "verified") return false;
  if (
    !allowPublicDisplayWhenOutOfStock &&
    product.availabilityStatus === "out_of_stock"
  ) {
    return false;
  }
  if (product.taxonomy?.hasInactiveNode) {
    return false;
  }
  return true;
}

/**
 * Extracts a valid approved public price number strictly consistent with `PublicPriceSummaryDTO`.
 * Returns null for `quote_only`, `isRateUnavailable`, or unpriced products.
 */
export function extractNumericApprovedPrice(
  product: Pick<SerializedProduct, "pricingSummary">
): number | null {
  const ps = product.pricingSummary;
  if (!ps) return null;
  if (ps.pricingMode === "quote_only") return null;
  if (ps.isRateUnavailable && !ps.isManualPrice) return null;
  if (!ps.estimatedTotal) return null;
  const num = Number(ps.estimatedTotal);
  return Number.isFinite(num) && num > 0 ? num : null;
}

function normalizedAttr(product: SerializedProduct, code: string): string | null {
  const raw = getProductAttribute(product, code);
  if (!raw) return null;
  const clean = raw.trim().toLowerCase();
  if (!clean || clean === "none" || clean === "—") return null;
  return clean;
}

/**
 * Deterministic multi-attribute similarity score between an anchor product and candidate.
 * Operates exclusively on verified database SerializedProduct entities without fabricated claims.
 */
export function computeDiscoverySimilarityScore(
  anchor: SerializedProduct,
  candidate: SerializedProduct
): number {
  if (anchor.id === candidate.id) return -1;

  let score = 0;

  if (
    anchor.categoryId &&
    candidate.categoryId &&
    anchor.categoryId === candidate.categoryId
  ) {
    score += 45;
  } else if (
    anchor.taxonomy?.subcategory?.id &&
    candidate.taxonomy?.subcategory?.id &&
    anchor.taxonomy.subcategory.id === candidate.taxonomy.subcategory.id
  ) {
    score += 30;
  } else if (
    anchor.taxonomy?.category?.id &&
    candidate.taxonomy?.category?.id &&
    anchor.taxonomy.category.id === candidate.taxonomy.category.id
  ) {
    score += 20;
  }

  const attributeWeights: Array<[string, number]> = [
    ["purity", 22],
    ["metal_type", 16],
    ["stone_type", 14],
    ["design_style", 14],
    ["occasion", 14],
    ["metal_colour", 8],
  ];

  for (const [code, weight] of attributeWeights) {
    const aVal = normalizedAttr(anchor, code);
    const cVal = normalizedAttr(candidate, code);
    if (aVal && cVal && aVal === cVal) {
      score += weight;
    }
  }

  const aPrice = extractNumericApprovedPrice(anchor);
  const cPrice = extractNumericApprovedPrice(candidate);
  if (aPrice !== null && cPrice !== null) {
    const ratio = Math.min(aPrice, cPrice) / Math.max(aPrice, cPrice);
    if (ratio >= 0.7) {
      score += 12;
    } else if (ratio >= 0.45) {
      score += 6;
    }
  }

  if (
    anchor.grossWeight &&
    candidate.grossWeight &&
    anchor.grossWeight > 0 &&
    candidate.grossWeight > 0
  ) {
    const wRatio =
      Math.min(anchor.grossWeight, candidate.grossWeight) /
      Math.max(anchor.grossWeight, candidate.grossWeight);
    if (wRatio >= 0.75) {
      score += 6;
    }
  }

  return score;
}

/**
 * Selects top similar active public products ordered by deterministic attribute & taxonomy relevance.
 */
export function selectSimilarProducts(
  anchor: SerializedProduct,
  candidates: SerializedProduct[],
  options: {
    limit?: number;
    excludeIds?: string[];
    allowOutOfStock?: boolean;
  } = {}
): SerializedProduct[] {
  const limit = options.limit ?? 4;
  const allowOos = options.allowOutOfStock ?? true;
  const excluded = new Set([anchor.id, ...(options.excludeIds ?? [])]);

  const scored = candidates
    .filter((c) => !excluded.has(c.id) && isEligiblePublicProduct(c, allowOos))
    .map((candidate) => ({
      candidate,
      score: computeDiscoverySimilarityScore(anchor, candidate),
    }))
    .filter((item) => item.score > 0)
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const tA = Date.parse(a.candidate.publishedAt || a.candidate.createdAt || "") || 0;
      const tB = Date.parse(b.candidate.publishedAt || b.candidate.createdAt || "") || 0;
      if (tB !== tA) return tB - tA;
      return a.candidate.id.localeCompare(b.candidate.id);
    });

  return scored.slice(0, limit).map((entry) => entry.candidate);
}

const COMPLEMENTARY_ROOT_CATEGORY_MAP: Record<string, string[]> = {
  necklaces: ["earrings", "bangles", "rings", "mangalsutras", "pendants"],
  bridal: ["earrings", "bangles", "rings", "necklaces"],
  "bridal-sets": ["earrings", "bangles", "rings", "necklaces"],
  earrings: ["necklaces", "pendants", "chains", "bangles"],
  rings: ["bangles", "earrings", "chains", "necklaces"],
  bangles: ["rings", "necklaces", "earrings"],
  chains: ["pendants", "earrings", "rings"],
  pendants: ["chains", "earrings", "rings"],
  mangalsutras: ["earrings", "bangles", "rings"],
  "diamond-jewellery": ["earrings", "rings", "necklaces", "pendants"],
};

/**
 * Selects genuine complementary pieces (e.g., matching earrings or bangles for a necklace)
 * strictly from eligible public inventory, prioritizing matching purity/style/showroom.
 */
export function selectComplementaryProducts(
  anchor: SerializedProduct,
  candidates: SerializedProduct[],
  options: {
    limit?: number;
    excludeIds?: string[];
    allowOutOfStock?: boolean;
  } = {}
): SerializedProduct[] {
  const limit = options.limit ?? 4;
  const allowOos = options.allowOutOfStock ?? true;
  const excluded = new Set([anchor.id, ...(options.excludeIds ?? [])]);

  const anchorRootSlug = (
    anchor.taxonomy?.category?.slug ||
    anchor.category?.slug ||
    ""
  ).toLowerCase();
  const targetSlugs = new Set(
    COMPLEMENTARY_ROOT_CATEGORY_MAP[anchorRootSlug] ?? [
      "earrings",
      "bangles",
      "rings",
      "necklaces",
    ]
  );

  const anchorPurity = normalizedAttr(anchor, "purity");
  const anchorMetal = normalizedAttr(anchor, "metal_type");
  const anchorOccasion = normalizedAttr(anchor, "occasion");

  const ranked = candidates
    .filter((c) => {
      if (excluded.has(c.id)) return false;
      if (!isEligiblePublicProduct(c, allowOos)) return false;
      const cRootSlug = (
        c.taxonomy?.category?.slug ||
        c.category?.slug ||
        ""
      ).toLowerCase();
      if (!cRootSlug || cRootSlug === anchorRootSlug) return false;
      return targetSlugs.has(cRootSlug);
    })
    .map((candidate) => {
      let affinity = 10;
      if (anchorPurity && normalizedAttr(candidate, "purity") === anchorPurity) {
        affinity += 20;
      }
      if (anchorMetal && normalizedAttr(candidate, "metal_type") === anchorMetal) {
        affinity += 12;
      }
      if (
        anchorOccasion &&
        normalizedAttr(candidate, "occasion") === anchorOccasion
      ) {
        affinity += 12;
      }
      if (candidate.shopId === anchor.shopId) {
        affinity += 8;
      }
      return { candidate, affinity };
    })
    .sort((a, b) => {
      if (b.affinity !== a.affinity) return b.affinity - a.affinity;
      return a.candidate.id.localeCompare(b.candidate.id);
    });

  return ranked.slice(0, limit).map((item) => item.candidate);
}

/**
 * Selects public products for the same verified showroom ("More from This Showroom").
 */
export function selectMoreFromShop(
  anchor: SerializedProduct,
  candidates: SerializedProduct[],
  options: {
    limit?: number;
    excludeIds?: string[];
    allowOutOfStock?: boolean;
  } = {}
): SerializedProduct[] {
  const limit = options.limit ?? 4;
  const allowOos = options.allowOutOfStock ?? true;
  const excluded = new Set([anchor.id, ...(options.excludeIds ?? [])]);

  return candidates
    .filter(
      (c) =>
        !excluded.has(c.id) &&
        c.shopId === anchor.shopId &&
        isEligiblePublicProduct(c, allowOos)
    )
    .slice(0, limit);
}

const COMPARE_GROUP_ORDER: Record<CompareMatrixRow["group"], number> = {
  core: 1,
  metal: 2,
  stones: 3,
  category_spec: 4,
  showroom: 5,
};

function detectRowDifferences(values: CompareMatrixCell[]): boolean {
  const concrete = values
    .filter((v) => v.applicability === "applicable" && Boolean(v.displayValue))
    .map((v) => v.displayValue!.trim().toLowerCase());
  if (concrete.length >= 2) {
    return new Set(concrete).size > 1;
  }
  const notApplicableCount = values.filter(
    (v) => v.applicability === "not_applicable"
  ).length;
  const applicableCount = values.filter(
    (v) => v.applicability === "applicable"
  ).length;
  return notApplicableCount > 0 && applicableCount > 0;
}

/**
 * Builds an adaptive comparison matrix tailored to the compared products' taxonomy schemas.
 * Explicitly separates category-inapplicable specs (e.g. Ring Size vs Chain Length) from
 * unspecified attributes and highlights meaningful differences across products.
 */
export function buildDynamicCompareMatrix(
  products: SerializedProduct[],
  options: {
    requestedCount?: number;
    effectiveAttrCodesByProductId?: Record<string, Set<string> | string[]>;
  } = {}
): CompareMatrixResult {
  const requestedCount = options.requestedCount ?? products.length;
  const missingOrUnavailableCount = Math.max(0, requestedCount - products.length);

  if (products.length === 0) {
    return {
      products: [],
      requestedCount,
      missingOrUnavailableCount,
      crossCategoryWarning: false,
      rows: [],
    };
  }

  const rootCategoryKeys = new Set(
    products.map(
      (p) =>
        p.taxonomy?.category?.id ||
        p.category?.id ||
        "uncategorized"
    )
  );
  const leafCategoryKeys = new Set(
    products.map((p) => p.categoryId || p.category?.id || "uncategorized")
  );
  const crossCategoryWarning =
    rootCategoryKeys.size > 1 || leafCategoryKeys.size > 1;

  const effectiveSetByProductId = new Map<string, Set<string>>();
  for (const p of products) {
    const provided = options.effectiveAttrCodesByProductId?.[p.id];
    if (provided) {
      effectiveSetByProductId.set(
        p.id,
        provided instanceof Set ? provided : new Set(provided)
      );
    } else {
      const derived = new Set(
        (p.typedAttributes ?? [])
          .filter((a) => a.isCompatibleWithCategory && a.isActiveDefinition)
          .map((a) => a.code)
      );
      effectiveSetByProductId.set(p.id, derived);
    }
  }

  const rows: CompareMatrixRow[] = [];

  const pushStaticRow = (
    key: string,
    label: string,
    group: CompareMatrixRow["group"],
    extractor: (p: SerializedProduct) => string | null,
    missingText: string = "Not specified"
  ) => {
    const cells: CompareMatrixCell[] = products.map((p) => {
      const val = extractor(p);
      return val
        ? { productId: p.id, displayValue: val, applicability: "applicable" }
        : {
            productId: p.id,
            displayValue: missingText,
            applicability: "not_specified",
          };
    });
    rows.push({
      key,
      label,
      group,
      values: cells,
      hasDifferences: detectRowDifferences(cells),
    });
  };

  pushStaticRow(
    "showroom",
    "Verified Showroom",
    "showroom",
    (p) =>
      p.shop
        ? `${p.shop.displayName}${p.shop.locality ? ` (${p.shop.locality})` : ""}`
        : null,
    "Verified Partner"
  );

  pushStaticRow(
    "classification",
    "Jewellery Classification",
    "core",
    (p) => p.taxonomy?.displayPath || p.category?.name || null
  );

  pushStaticRow(
    "estimated_price",
    "Approved Price Estimate",
    "core",
    (p) => {
      const card = formatCardPriceInfo(p.pricingSummary);
      const ps = p.pricingSummary;
      if (ps && !ps.isManualPrice && ps.applicableRatePerGram) {
        return `${card.primaryLabel} · ${card.secondaryLabel} (${formatInrAmount(
          ps.applicableRatePerGram,
          ps.currency
        )}/g)`;
      }
      return `${card.primaryLabel} · ${card.secondaryLabel}`;
    }
  );

  pushStaticRow(
    "gross_weight",
    "Gross Weight",
    "core",
    (p) => (p.grossWeight !== null && p.grossWeight !== undefined ? `${p.grossWeight} g` : null),
    "Confirmed on enquiry"
  );

  pushStaticRow(
    "net_weight",
    "Net Metal Weight",
    "core",
    (p) => (p.netWeight !== null && p.netWeight !== undefined ? `${p.netWeight} g` : null),
    "Confirmed on enquiry"
  );

  pushStaticRow(
    "availability",
    "Showroom Availability",
    "core",
    (p) => formatAvailabilityLabel(p.availabilityStatus)
  );

  pushStaticRow(
    "purchase_method",
    "Purchasing Mode",
    "core",
    (p) => {
      const policy = resolveProductPurchasePolicy(p);
      if (policy.canDirectBuy && policy.canRequestQuotation) {
        return "Direct Buy & Quotation";
      }
      if (policy.canDirectBuy) {
        return "Direct Online Buy";
      }
      if (policy.primaryAction === "unavailable") {
        return policy.directBuyDisabledReason || "Currently Unavailable";
      }
      return "Quotation on Enquiry";
    }
  );

  pushStaticRow(
    "fulfilment",
    "Delivery & Collection",
    "core",
    (p) => {
      const policy = resolveProductPurchasePolicy(p);
      if (policy.supportsDelivery && policy.supportsCollection) {
        return "Home Delivery & Showroom Collection";
      }
      if (policy.supportsDelivery) {
        return "Home Delivery";
      }
      return "Showroom Collection Only";
    }
  );

  pushStaticRow(
    "sku",
    "Showroom Reference (SKU)",
    "showroom",
    (p) => p.sku || null,
    "Assigned on showroom enquiry"
  );

  // Collect union of all category-applicable public typed attributes across selected pieces
  const dynamicAttrMeta = new Map<
    string,
    {
      code: string;
      label: string;
      group: CompareMatrixRow["group"];
    }
  >();

  for (const p of products) {
    for (const attr of p.typedAttributes ?? []) {
      if (!attr.isActiveDefinition) continue;
      if (!attr.isCompatibleWithCategory) continue;
      if (dynamicAttrMeta.has(attr.code)) continue;
      const mappedGroup: CompareMatrixRow["group"] =
        attr.attributeGroup === "material_metal"
          ? "metal"
          : attr.attributeGroup === "stones"
          ? "stones"
          : "category_spec";
      dynamicAttrMeta.set(attr.code, {
        code: attr.code,
        label: attr.label,
        group: mappedGroup,
      });
    }
  }

  for (const meta of dynamicAttrMeta.values()) {
    const cells: CompareMatrixCell[] = products.map((p) => {
      const match = p.typedAttributes?.find(
        (a) => a.code === meta.code && a.isActiveDefinition
      );
      const effectiveCodes = effectiveSetByProductId.get(p.id);
      const isSchemaApplicable =
        (effectiveCodes && effectiveCodes.size > 0
          ? effectiveCodes.has(meta.code)
          : Boolean(match?.isCompatibleWithCategory)) || Boolean(match?.isCompatibleWithCategory);

      if (!isSchemaApplicable) {
        const catLabel = p.category?.name || p.taxonomy?.category?.name || "this category";
        return {
          productId: p.id,
          displayValue: `N/A (${catLabel})`,
          applicability: "not_applicable",
        };
      }

      if (match && match.displayValue && match.displayValue !== "—") {
        return {
          productId: p.id,
          displayValue: match.displayValue,
          applicability: "applicable",
        };
      }

      return {
        productId: p.id,
        displayValue: "Not specified",
        applicability: "not_specified",
      };
    });

    const hasAnyValue = cells.some((c) => c.applicability === "applicable");
    if (!hasAnyValue) continue;

    rows.push({
      key: `attr_${meta.code}`,
      label: meta.label,
      group: meta.group,
      values: cells,
      hasDifferences: detectRowDifferences(cells),
    });
  }

  rows.sort((a, b) => {
    const gDiff = COMPARE_GROUP_ORDER[a.group] - COMPARE_GROUP_ORDER[b.group];
    if (gDiff !== 0) return gDiff;
    return 0;
  });

  return {
    products,
    requestedCount,
    missingOrUnavailableCount,
    crossCategoryWarning,
    rows,
  };
}

