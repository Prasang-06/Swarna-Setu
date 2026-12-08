import { z } from "zod";
import { formatAvailabilityLabel, formatInrAmount } from "@/lib/catalogue/formatters";
import type { AttributeDefinitionDTO, TaxonomyNodeDTO } from "@/lib/taxonomy/types";
import {
  DISCOVERY_SORT_OPTIONS,
  PUBLIC_AVAILABILITY_FILTER_OPTIONS,
  type DiscoveryAppliedFilterChip,
  type DiscoveryFilterState,
  type DiscoverySortOption,
  type PublicAvailabilityFilterOption,
} from "./types";

export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const MAX_SEARCH_QUERY_LENGTH = 120;
export const MAX_COMPARE_PRODUCTS = 4;
export const MAX_WISHLIST_SYNC_IDS = 50;
export const MAX_RECENTLY_VIEWED_ITEMS = 20;

export function normalizeSearchQuery(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const collapsed = raw.trim().replace(/\s+/g, " ");
  if (!collapsed) return undefined;
  return collapsed.slice(0, MAX_SEARCH_QUERY_LENGTH);
}

export function normalizeSortOption(
  raw: unknown,
  hasSearch: boolean
): DiscoverySortOption {
  if (typeof raw !== "string") {
    return hasSearch ? "relevance" : "newest";
  }
  const clean = raw.trim().toLowerCase();
  if (clean === "featured" || clean === "") {
    return hasSearch ? "relevance" : "newest";
  }
  if ((DISCOVERY_SORT_OPTIONS as readonly string[]).includes(clean)) {
    const cast = clean as DiscoverySortOption;
    if (cast === "relevance" && !hasSearch) {
      return "newest";
    }
    return cast;
  }
  return hasSearch ? "relevance" : "newest";
}

function parseOptionalPrice(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === "") return null;
  const num = typeof raw === "number" ? raw : Number(String(raw).trim());
  if (!Number.isFinite(num) || num < 0 || num > 100_000_000) return null;
  return Math.round(num);
}

function parsePositiveInt(
  raw: unknown,
  fallback: number,
  min: number,
  max: number
): number {
  if (raw === undefined || raw === null || raw === "") return fallback;
  const parsed = Number.parseInt(String(raw), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function firstParam(
  value: string | string[] | undefined
): string | undefined {
  if (Array.isArray(value)) {
    return value.find((v) => typeof v === "string" && v.trim().length > 0)?.trim();
  }
  return typeof value === "string" && value.trim().length > 0
    ? value.trim()
    : undefined;
}

export const discoveryQueryValidationSchema = z
  .object({
    search: z.string().max(MAX_SEARCH_QUERY_LENGTH).optional(),
    categorySlug: z.string().max(120).optional(),
    subcategorySlug: z.string().max(120).optional(),
    productTypeSlug: z.string().max(120).optional(),
    shopId: z.string().uuid().optional(),
    purity: z.string().max(80).optional(),
    metalType: z.string().max(80).optional(),
    metalColour: z.string().max(80).optional(),
    stoneType: z.string().max(80).optional(),
    designStyle: z.string().max(80).optional(),
    occasion: z.string().max(80).optional(),
    availabilityStatus: z.enum(PUBLIC_AVAILABILITY_FILTER_OPTIONS).optional(),
    sameDayOnly: z.boolean().optional(),
    directBuyOnly: z.boolean().optional(),
    city: z.string().max(80).optional(),
    minPrice: z.number().min(0).max(100_000_000).nullable().optional(),
    maxPrice: z.number().min(0).max(100_000_000).nullable().optional(),
    sort: z.enum(DISCOVERY_SORT_OPTIONS).optional(),
    page: z.number().int().min(1).max(500).default(1),
    limit: z.number().int().min(1).max(60).default(24),
  })
  .refine(
    (data) =>
      data.minPrice == null ||
      data.maxPrice == null ||
      data.minPrice <= data.maxPrice,
    {
      message: "Minimum approved price cannot exceed maximum approved price.",
      path: ["minPrice"],
    }
  );

export const productIdInputSchema = z.string().trim().regex(UUID_REGEX, {
  message: "Valid product identifier is required.",
});

export const compareIdsInputSchema = z
  .array(z.string().trim())
  .transform((arr) => {
    const seen = new Set<string>();
    const valid: string[] = [];
    for (const id of arr) {
      if (UUID_REGEX.test(id) && !seen.has(id)) {
        seen.add(id);
        valid.push(id);
      }
      if (valid.length >= MAX_COMPARE_PRODUCTS) break;
    }
    return valid;
  });

export const wishlistBatchIdsSchema = z
  .array(z.string().trim())
  .transform((arr) => {
    const seen = new Set<string>();
    const valid: string[] = [];
    for (const id of arr) {
      if (UUID_REGEX.test(id) && !seen.has(id)) {
        seen.add(id);
        valid.push(id);
      }
      if (valid.length >= MAX_WISHLIST_SYNC_IDS) break;
    }
    return valid;
  });

/**
 * Safely parses URL searchParams (on SSR or client) into validated DiscoveryFilterState.
 * Handles invalid numbers/UUIDs without throwing so malformed links fail safely.
 */
export function parseDiscoverySearchParams(
  rawParams: Record<string, string | string[] | undefined>,
  options: {
    defaultCategorySlug?: string;
    defaultLimit?: number;
  } = {}
): DiscoveryFilterState {
  const search = normalizeSearchQuery(
    firstParam(rawParams.q) ?? firstParam(rawParams.search)
  );
  const categorySlug = (
    firstParam(rawParams.cat) ??
    firstParam(rawParams.category) ??
    options.defaultCategorySlug
  )?.toLowerCase();
  const subcategorySlug = firstParam(rawParams.sub)?.toLowerCase();
  const productTypeSlug = firstParam(rawParams.type)?.toLowerCase();

  const rawShop = firstParam(rawParams.shop);
  const shopId = rawShop && UUID_REGEX.test(rawShop) ? rawShop : undefined;

  const purity = firstParam(rawParams.purity);
  const metalType = firstParam(rawParams.metal);
  const metalColour = firstParam(rawParams.colour);
  const stoneType = firstParam(rawParams.stone);
  const designStyle = firstParam(rawParams.style);
  const occasion = firstParam(rawParams.occasion);

  const rawAvail = firstParam(rawParams.avail)?.toLowerCase();
  const availabilityStatus =
    rawAvail &&
    (PUBLIC_AVAILABILITY_FILTER_OPTIONS as readonly string[]).includes(rawAvail)
      ? (rawAvail as PublicAvailabilityFilterOption)
      : undefined;

  const rawSameDay = firstParam(rawParams.sameDay)?.toLowerCase();
  const sameDayOnly = rawSameDay === "1" || rawSameDay === "true";
  const rawDirectBuy = firstParam(rawParams.directBuy)?.toLowerCase();
  const directBuyOnly = rawDirectBuy === "1" || rawDirectBuy === "true";
  const city = firstParam(rawParams.city);

  let minPrice = parseOptionalPrice(firstParam(rawParams.minPrice));
  let maxPrice = parseOptionalPrice(firstParam(rawParams.maxPrice));
  if (minPrice !== null && maxPrice !== null && minPrice > maxPrice) {
    const temp = minPrice;
    minPrice = maxPrice;
    maxPrice = temp;
  }

  const attributeFilters: Record<string, string | string[] | boolean> = {};
  for (const [key, rawVal] of Object.entries(rawParams)) {
    if (!key.startsWith("attr_")) continue;
    const attrCode = key.slice(5).trim();
    if (!attrCode || attrCode.length > 64) continue;
    const strVal = firstParam(rawVal);
    if (!strVal || strVal === "all") continue;
    if (strVal === "true") {
      attributeFilters[attrCode] = true;
    } else if (strVal === "false") {
      attributeFilters[attrCode] = false;
    } else if (strVal.includes(",")) {
      const parts = strVal
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      if (parts.length > 0) {
        attributeFilters[attrCode] = parts;
      }
    } else {
      attributeFilters[attrCode] = strVal;
    }
  }

  const sort = normalizeSortOption(firstParam(rawParams.sort), Boolean(search));
  const page = parsePositiveInt(firstParam(rawParams.page), 1, 1, 500);
  const limit = parsePositiveInt(
    firstParam(rawParams.limit),
    options.defaultLimit ?? 24,
    1,
    60
  );

  return {
    ...(search ? { search } : {}),
    ...(categorySlug ? { categorySlug } : {}),
    ...(subcategorySlug ? { subcategorySlug } : {}),
    ...(productTypeSlug ? { productTypeSlug } : {}),
    ...(shopId ? { shopId } : {}),
    ...(purity && purity !== "all" ? { purity } : {}),
    ...(metalType && metalType !== "all" ? { metalType } : {}),
    ...(metalColour && metalColour !== "all" ? { metalColour } : {}),
    ...(stoneType && stoneType !== "all" ? { stoneType } : {}),
    ...(designStyle && designStyle !== "all" ? { designStyle } : {}),
    ...(occasion && occasion !== "all" ? { occasion } : {}),
    ...(availabilityStatus ? { availabilityStatus } : {}),
    ...(sameDayOnly ? { sameDayOnly: true } : {}),
    ...(directBuyOnly ? { directBuyOnly: true } : {}),
    ...(city && city !== "all" ? { city } : {}),
    minPrice,
    maxPrice,
    attributeFilters,
    sort,
    page,
    limit,
  };
}

/**
 * Serializes DiscoveryFilterState into clean deterministic URL query string params.
 */
export function buildDiscoverySearchParams(
  state: Partial<DiscoveryFilterState>,
  options: { includeCategoryParam?: boolean } = {}
): URLSearchParams {
  const params = new URLSearchParams();

  const search = normalizeSearchQuery(state.search);
  if (search) params.set("q", search);

  if (options.includeCategoryParam && state.categorySlug && state.categorySlug !== "all") {
    params.set("cat", state.categorySlug);
  }
  if (state.subcategorySlug && state.subcategorySlug !== "all") {
    params.set("sub", state.subcategorySlug);
  }
  if (state.productTypeSlug && state.productTypeSlug !== "all") {
    params.set("type", state.productTypeSlug);
  }
  if (state.shopId && state.shopId !== "all" && UUID_REGEX.test(state.shopId)) {
    params.set("shop", state.shopId);
  }
  if (state.purity && state.purity !== "all") {
    params.set("purity", state.purity);
  }
  if (state.metalType && state.metalType !== "all") {
    params.set("metal", state.metalType);
  }
  if (state.metalColour && state.metalColour !== "all") {
    params.set("colour", state.metalColour);
  }
  if (state.stoneType && state.stoneType !== "all") {
    params.set("stone", state.stoneType);
  }
  if (state.designStyle && state.designStyle !== "all") {
    params.set("style", state.designStyle);
  }
  if (state.occasion && state.occasion !== "all") {
    params.set("occasion", state.occasion);
  }
  if (state.availabilityStatus) {
    params.set("avail", state.availabilityStatus);
  }
  if (state.sameDayOnly) {
    params.set("sameDay", "1");
  }
  if (state.directBuyOnly) {
    params.set("directBuy", "1");
  }
  if (state.city && state.city !== "all") {
    params.set("city", state.city);
  }
  if (state.minPrice !== null && state.minPrice !== undefined && state.minPrice >= 0) {
    params.set("minPrice", String(Math.round(state.minPrice)));
  }
  if (state.maxPrice !== null && state.maxPrice !== undefined && state.maxPrice >= 0) {
    params.set("maxPrice", String(Math.round(state.maxPrice)));
  }
  if (state.attributeFilters) {
    for (const [code, val] of Object.entries(state.attributeFilters)) {
      if (val === undefined || val === null || val === "" || val === "all") continue;
      if (Array.isArray(val)) {
        if (val.length > 0) params.set(`attr_${code}`, val.join(","));
      } else {
        params.set(`attr_${code}`, String(val));
      }
    }
  }
  const defaultSort: DiscoverySortOption = search ? "relevance" : "newest";
  if (state.sort && state.sort !== defaultSort) {
    params.set("sort", state.sort);
  }
  if (state.page && state.page > 1) {
    params.set("page", String(state.page));
  }

  return params;
}

/**
 * Generates removable UI filter chips reflecting every active filter in DiscoveryFilterState.
 */
export function buildAppliedFilterChips(
  state: DiscoveryFilterState,
  context: {
    taxonomyNodes?: TaxonomyNodeDTO[];
    shops?: Array<{ id: string; displayName: string }>;
    attributes?: AttributeDefinitionDTO[];
    includeCategoryChip?: boolean;
  } = {}
): DiscoveryAppliedFilterChip[] {
  const chips: DiscoveryAppliedFilterChip[] = [];
  const nodeBySlug = new Map(
    (context.taxonomyNodes ?? []).map((n) => [n.slug.toLowerCase(), n.name])
  );
  const shopById = new Map(
    (context.shops ?? []).map((s) => [s.id, s.displayName])
  );
  const attrByCode = new Map(
    (context.attributes ?? []).map((a) => [a.code, a])
  );

  const resolveOptionLabel = (code: string, val: string) => {
    const def = attrByCode.get(code);
    const opt = def?.options.find(
      (o) => o.value.toLowerCase() === val.toLowerCase()
    );
    return opt?.label ?? val;
  };

  if (state.search) {
    chips.push({
      key: "search",
      label: "Search",
      valueLabel: `"${state.search}"`,
      paramKey: "q",
    });
  }
  if (context.includeCategoryChip && state.categorySlug && state.categorySlug !== "all") {
    chips.push({
      key: "categorySlug",
      label: "Category",
      valueLabel: nodeBySlug.get(state.categorySlug.toLowerCase()) ?? state.categorySlug,
      paramKey: "cat",
    });
  }
  if (state.subcategorySlug && state.subcategorySlug !== "all") {
    chips.push({
      key: "subcategorySlug",
      label: "Subcategory",
      valueLabel: nodeBySlug.get(state.subcategorySlug.toLowerCase()) ?? state.subcategorySlug,
      paramKey: "sub",
    });
  }
  if (state.productTypeSlug && state.productTypeSlug !== "all") {
    chips.push({
      key: "productTypeSlug",
      label: "Type",
      valueLabel: nodeBySlug.get(state.productTypeSlug.toLowerCase()) ?? state.productTypeSlug,
      paramKey: "type",
    });
  }
  if (state.shopId) {
    chips.push({
      key: "shopId",
      label: "Showroom",
      valueLabel: shopById.get(state.shopId) ?? "Selected Showroom",
      paramKey: "shop",
    });
  }
  if (state.metalType) {
    chips.push({
      key: "metalType",
      label: "Metal",
      valueLabel: resolveOptionLabel("metal_type", state.metalType),
      paramKey: "metal",
    });
  }
  if (state.purity) {
    chips.push({
      key: "purity",
      label: "Purity",
      valueLabel: resolveOptionLabel("purity", state.purity),
      paramKey: "purity",
    });
  }
  if (state.metalColour) {
    chips.push({
      key: "metalColour",
      label: "Metal Colour",
      valueLabel: resolveOptionLabel("metal_colour", state.metalColour),
      paramKey: "colour",
    });
  }
  if (state.stoneType) {
    chips.push({
      key: "stoneType",
      label: "Stone",
      valueLabel: resolveOptionLabel("stone_type", state.stoneType),
      paramKey: "stone",
    });
  }
  if (state.designStyle) {
    chips.push({
      key: "designStyle",
      label: "Style",
      valueLabel: resolveOptionLabel("design_style", state.designStyle),
      paramKey: "style",
    });
  }
  if (state.occasion) {
    chips.push({
      key: "occasion",
      label: "Occasion",
      valueLabel: resolveOptionLabel("occasion", state.occasion),
      paramKey: "occasion",
    });
  }
  if (state.availabilityStatus) {
    chips.push({
      key: "availabilityStatus",
      label: "Availability",
      valueLabel: formatAvailabilityLabel(state.availabilityStatus),
      paramKey: "avail",
    });
  }
  if (state.sameDayOnly) {
    chips.push({
      key: "sameDayOnly",
      label: "Delivery",
      valueLabel: "Same-Day Eligible",
      paramKey: "sameDay",
    });
  }
  if (state.directBuyOnly) {
    chips.push({
      key: "directBuyOnly",
      label: "Purchase",
      valueLabel: "Ready-to-Buy Direct",
      paramKey: "directBuy",
    });
  }
  if (state.city && state.city !== "all") {
    chips.push({
      key: "city",
      label: "City / Area",
      valueLabel: state.city,
      paramKey: "city",
    });
  }
  if (state.minPrice !== null && state.minPrice !== undefined) {
    chips.push({
      key: "minPrice",
      label: "Min Price",
      valueLabel: formatInrAmount(state.minPrice),
      paramKey: "minPrice",
    });
  }
  if (state.maxPrice !== null && state.maxPrice !== undefined) {
    chips.push({
      key: "maxPrice",
      label: "Max Price",
      valueLabel: formatInrAmount(state.maxPrice),
      paramKey: "maxPrice",
    });
  }

  for (const [code, val] of Object.entries(state.attributeFilters)) {
    const def = attrByCode.get(code);
    const label = def?.label ?? code.replace(/_/g, " ");
    let valueLabel = "";
    if (typeof val === "boolean") {
      valueLabel = val ? "Yes" : "No";
    } else if (Array.isArray(val)) {
      valueLabel = val.map((item) => resolveOptionLabel(code, item)).join(", ");
    } else {
      valueLabel = resolveOptionLabel(code, String(val));
    }
    chips.push({
      key: `attr:${code}`,
      label,
      valueLabel,
      paramKey: `attr_${code}`,
    });
  }

  return chips;
}

