"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { searchPublicCatalogueAction } from "@/actions/discovery";
import type { SerializedProduct } from "@/actions/catalogue";
import { ProductCard } from "@/components/product-card";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { trackClientAnalyticsEvent } from "@/lib/analytics/client";
import {
  buildAppliedFilterChips,
  buildDiscoverySearchParams,
} from "@/lib/discovery/schemas";
import { PRICE_BUDGET_TIERS } from "@/lib/discovery/navigation";
import type {
  DiscoveryFilterState,
  DiscoverySearchResult,
  DiscoverySortOption,
  PublicAvailabilityFilterOption,
} from "@/lib/discovery/types";
import type { AttributeDefinitionDTO, TaxonomyTreeDTO } from "@/lib/taxonomy/types";

interface CatalogueExplorerProps {
  mode: "search" | "category" | "shop" | "collection";
  initialState: DiscoveryFilterState;
  initialResult: DiscoverySearchResult;
  taxonomyTree?: TaxonomyTreeDTO;
  lockedCategorySlug?: string;
  lockedShopId?: string;
  lockedCollectionPatch?: Partial<DiscoveryFilterState>;
  shopCategoryBreakdown?: Array<{
    id: string;
    name: string;
    slug: string;
    count: number;
  }>;
  initialError?: string | null;
  emptyTitle?: string;
  emptyDescription?: string;
  onEnquireProduct?: (product: SerializedProduct) => void;
  onTotalChange?: (total: number) => void;
}

const CONVENIENCE_ATTR_CODES = new Set([
  "metal_type",
  "purity",
  "metal_colour",
  "stone_type",
  "design_style",
  "occasion",
]);

function readAttributeValue(
  state: DiscoveryFilterState,
  attrCode: string
): string | string[] | boolean | undefined {
  if (attrCode === "purity") return state.purity;
  if (attrCode === "metal_type") return state.metalType;
  if (attrCode === "metal_colour") return state.metalColour;
  if (attrCode === "stone_type") return state.stoneType;
  if (attrCode === "design_style") return state.designStyle;
  if (attrCode === "occasion") return state.occasion;
  return state.attributeFilters[attrCode];
}

export function CatalogueExplorer({
  mode,
  initialState,
  initialResult,
  taxonomyTree,
  lockedCategorySlug,
  lockedShopId,
  lockedCollectionPatch,
  shopCategoryBreakdown,
  initialError = null,
  emptyTitle,
  emptyDescription,
  onEnquireProduct,
  onTotalChange,
}: CatalogueExplorerProps) {
  const [filterState, setFilterState] = useState<DiscoveryFilterState>(initialState);
  const [result, setResult] = useState<DiscoverySearchResult>(initialResult);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(initialError ?? null);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  const [searchInput, setSearchInput] = useState(initialState.search ?? "");
  const [minPriceInput, setMinPriceInput] = useState(
    initialState.minPrice != null ? String(initialState.minPrice) : ""
  );
  const [maxPriceInput, setMaxPriceInput] = useState(
    initialState.maxPrice != null ? String(initialState.maxPrice) : ""
  );
  const [priceValidationMsg, setPriceValidationMsg] = useState<string | null>(null);

  const requestSeqRef = useRef(0);
  const resultsTopRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setFilterState(initialState);
    setResult(initialResult);
    setSearchInput(initialState.search ?? "");
    setMinPriceInput(initialState.minPrice != null ? String(initialState.minPrice) : "");
    setMaxPriceInput(initialState.maxPrice != null ? String(initialState.maxPrice) : "");
    setPriceValidationMsg(null);
    setErrorMsg(initialError ?? null);
  }, [initialState, initialResult, initialError]);

  async function executeStateUpdate(
    nextState: DiscoveryFilterState,
    options: { scrollToTop?: boolean; syncUrl?: boolean } = {}
  ) {
    const seq = ++requestSeqRef.current;
    const normalizedNext: DiscoveryFilterState = {
      ...nextState,
      ...(mode === "category" && lockedCategorySlug
        ? { categorySlug: lockedCategorySlug }
        : {}),
      ...(mode === "shop" && lockedShopId ? { shopId: lockedShopId } : {}),
    };

    setFilterState(normalizedNext);
    setLoading(true);
    setErrorMsg(null);

    if (options.syncUrl !== false && typeof window !== "undefined") {
      const qs = buildDiscoverySearchParams(normalizedNext, {
        includeCategoryParam: mode !== "category",
      }).toString();
      const targetUrl = `${window.location.pathname}${qs ? `?${qs}` : ""}`;
      window.history.replaceState({}, "", targetUrl);
    }

    if (options.scrollToTop && resultsTopRef.current) {
      resultsTopRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    try {
      const res = await searchPublicCatalogueAction(normalizedNext);
      if (seq !== requestSeqRef.current) return;
      if (res.success) {
        setResult(res.data);
        onTotalChange?.(res.data.total);
        const searchTerm = normalizedNext.search?.trim();
        if (searchTerm) {
          trackClientAnalyticsEvent({
            eventName: "search_query",
            metadata: {
              queryLength: searchTerm.length,
              resultCount: res.data.total,
            },
          });
        }
      } else {
        setErrorMsg(res.error.message || "Unable to load jewellery listings.");
      }
    } catch {
      if (seq !== requestSeqRef.current) return;
      setErrorMsg("Unable to refresh catalogue filters right now.");
    } finally {
      if (seq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }

  function applyPatch(patch: Partial<DiscoveryFilterState>, scrollToTop = false) {
    const next: DiscoveryFilterState = {
      ...filterState,
      ...patch,
      page: patch.page ?? 1,
    };
    void executeStateUpdate(next, { scrollToTop });
  }

  function handleSearchFormSubmit(e: FormEvent) {
    e.preventDefault();
    const q = searchInput.trim() || undefined;
    const nextSort: DiscoverySortOption =
      q && filterState.sort === "newest" ? "relevance" : !q && filterState.sort === "relevance" ? "newest" : filterState.sort;
    applyPatch({ search: q, sort: nextSort, page: 1 });
  }

  function handleApplyPriceRange(e?: FormEvent) {
    if (e) e.preventDefault();
    setPriceValidationMsg(null);

    const parsedMin = minPriceInput.trim() === "" ? null : Number(minPriceInput.trim());
    const parsedMax = maxPriceInput.trim() === "" ? null : Number(maxPriceInput.trim());

    if (parsedMin !== null && (!Number.isFinite(parsedMin) || parsedMin < 0)) {
      setPriceValidationMsg("Minimum price must be ₹0 or greater.");
      return;
    }
    if (parsedMax !== null && (!Number.isFinite(parsedMax) || parsedMax < 0)) {
      setPriceValidationMsg("Maximum price must be ₹0 or greater.");
      return;
    }
    if (parsedMin !== null && parsedMax !== null && parsedMin > parsedMax) {
      setPriceValidationMsg("Minimum price cannot exceed maximum price.");
      return;
    }

    applyPatch({
      minPrice: parsedMin !== null ? Math.round(parsedMin) : null,
      maxPrice: parsedMax !== null ? Math.round(parsedMax) : null,
      page: 1,
    });
  }

  function setPricePreset(minP: number | null, maxP: number | null) {
    setMinPriceInput(minP !== null ? String(minP) : "");
    setMaxPriceInput(maxP !== null ? String(maxP) : "");
    setPriceValidationMsg(null);
    applyPatch({ minPrice: minP, maxPrice: maxP, page: 1 });
  }

  function handleDynamicAttributeChange(
    def: AttributeDefinitionDTO,
    value: string | string[] | boolean | undefined
  ) {
    const nextAttrs = { ...filterState.attributeFilters };
    const cleanStr = typeof value === "string" && (value === "all" || value === "") ? undefined : value;

    if (def.code === "purity") {
      applyPatch({ purity: typeof cleanStr === "string" ? cleanStr : undefined, page: 1 });
      return;
    }
    if (def.code === "metal_type") {
      applyPatch({ metalType: typeof cleanStr === "string" ? cleanStr : undefined, page: 1 });
      return;
    }
    if (def.code === "metal_colour") {
      applyPatch({ metalColour: typeof cleanStr === "string" ? cleanStr : undefined, page: 1 });
      return;
    }
    if (def.code === "stone_type") {
      applyPatch({ stoneType: typeof cleanStr === "string" ? cleanStr : undefined, page: 1 });
      return;
    }
    if (def.code === "design_style") {
      applyPatch({ designStyle: typeof cleanStr === "string" ? cleanStr : undefined, page: 1 });
      return;
    }
    if (def.code === "occasion" && typeof cleanStr !== "object") {
      applyPatch({ occasion: typeof cleanStr === "string" ? cleanStr : undefined, page: 1 });
      return;
    }

    if (
      cleanStr === undefined ||
      (Array.isArray(cleanStr) && cleanStr.length === 0)
    ) {
      delete nextAttrs[def.code];
    } else {
      nextAttrs[def.code] = cleanStr;
    }
    applyPatch({ attributeFilters: nextAttrs, page: 1 });
  }

  function removeFilterChip(chipKey: string) {
    if (chipKey === "search") {
      setSearchInput("");
      applyPatch({
        search: undefined,
        sort: filterState.sort === "relevance" ? "newest" : filterState.sort,
        page: 1,
      });
      return;
    }
    if (chipKey === "categorySlug") {
      applyPatch({ categorySlug: undefined, subcategorySlug: undefined, productTypeSlug: undefined, page: 1 });
      return;
    }
    if (chipKey === "subcategorySlug") {
      applyPatch({ subcategorySlug: undefined, productTypeSlug: undefined, page: 1 });
      return;
    }
    if (chipKey === "productTypeSlug") {
      applyPatch({ productTypeSlug: undefined, page: 1 });
      return;
    }
    if (chipKey === "shopId") {
      applyPatch({ shopId: undefined, page: 1 });
      return;
    }
    if (chipKey === "minPrice") {
      setMinPriceInput("");
      setPriceValidationMsg(null);
      applyPatch({ minPrice: null, page: 1 });
      return;
    }
    if (chipKey === "maxPrice") {
      setMaxPriceInput("");
      setPriceValidationMsg(null);
      applyPatch({ maxPrice: null, page: 1 });
      return;
    }
    if (chipKey.startsWith("attr:")) {
      const code = chipKey.slice(5);
      const nextAttrs = { ...filterState.attributeFilters };
      delete nextAttrs[code];
      applyPatch({ attributeFilters: nextAttrs, page: 1 });
      return;
    }
    applyPatch({ [chipKey]: undefined, page: 1 } as Partial<DiscoveryFilterState>);
  }

  function clearAllFilters() {
    setSearchInput("");
    setMinPriceInput("");
    setMaxPriceInput("");
    setPriceValidationMsg(null);
    const cleared: DiscoveryFilterState = {
      ...(mode === "category" && lockedCategorySlug ? { categorySlug: lockedCategorySlug } : {}),
      ...(mode === "shop" && lockedShopId ? { shopId: lockedShopId } : {}),
      attributeFilters: {},
      minPrice: null,
      maxPrice: null,
      sort: "newest",
      page: 1,
      limit: filterState.limit,
      ...(mode === "collection" && lockedCollectionPatch ? lockedCollectionPatch : {}),
    };
    void executeStateUpdate(cleared);
  }

  const rootNodes = useMemo(
    () => (taxonomyTree?.roots ?? []).filter((n) => n.isActive),
    [taxonomyTree]
  );

  const selectedRootNode = useMemo(() => {
    const activeCatSlug =
      mode === "category" ? lockedCategorySlug : filterState.categorySlug;
    if (!activeCatSlug || activeCatSlug === "all") return null;
    return (
      rootNodes.find((r) => r.slug.toLowerCase() === activeCatSlug.toLowerCase()) ??
      null
    );
  }, [rootNodes, mode, lockedCategorySlug, filterState.categorySlug]);

  const subcategoryNodes = useMemo(
    () => (selectedRootNode?.subcategories ?? []).filter((s) => s.isActive),
    [selectedRootNode]
  );

  const selectedSubcategoryNode = useMemo(() => {
    if (!filterState.subcategorySlug) return null;
    return (
      subcategoryNodes.find(
        (s) => s.slug.toLowerCase() === filterState.subcategorySlug!.toLowerCase()
      ) ?? null
    );
  }, [subcategoryNodes, filterState.subcategorySlug]);

  const productTypeNodes = useMemo(
    () => (selectedSubcategoryNode?.productTypes ?? []).filter((p) => p.isActive),
    [selectedSubcategoryNode]
  );

  const appliedChips = useMemo(
    () =>
      buildAppliedFilterChips(filterState, {
        taxonomyNodes: taxonomyTree?.nodes ?? [],
        shops: result.availableShops,
        attributes: result.effectiveFilterAttributes,
        includeCategoryChip: mode !== "category",
      }).filter((chip) => !(mode === "shop" && chip.key === "shopId")),
    [filterState, taxonomyTree, result.availableShops, result.effectiveFilterAttributes, mode]
  );

  const visibleAttributes = useMemo(() => {
    // Place core attributes first, followed by category-specific attributes
    const coreOrder = ["metal_type", "purity", "metal_colour", "stone_type", "occasion", "design_style"];
    const core = coreOrder
      .map((code) => result.effectiveFilterAttributes.find((a) => a.code === code))
      .filter((a): a is AttributeDefinitionDTO => Boolean(a));
    const categorySpecific = result.effectiveFilterAttributes.filter(
      (a) => !CONVENIENCE_ATTR_CODES.has(a.code)
    );
    return [...core, ...categorySpecific];
  }, [result.effectiveFilterAttributes]);

  const pageNumbers = useMemo(() => {
    const totalP = result.totalPages;
    if (totalP <= 1) return [];
    const curr = result.page;
    const pages: Array<number | "ellipsis"> = [];
    for (let i = 1; i <= totalP; i++) {
      if (i === 1 || i === totalP || (i >= curr - 1 && i <= curr + 1)) {
        pages.push(i);
      } else if (pages[pages.length - 1] !== "ellipsis") {
        pages.push("ellipsis");
      }
    }
    return pages;
  }, [result.page, result.totalPages]);

  const startIdx = result.total === 0 ? 0 : (result.page - 1) * result.limit + 1;
  const endIdx = Math.min(result.total, result.page * result.limit);

  return (
    <div ref={resultsTopRef}>
      {mode === "search" && (
        <div className="search-hero-banner">
          <span className="kicker" style={{ display: "block", fontSize: 10, fontWeight: 800, textTransform: "uppercase", letterSpacing: "0.12em", color: "var(--gold-dark)", marginBottom: 4 }}>
            Marketplace Search &amp; Faceted Discovery
          </span>
          <h1 style={{ margin: "0 0 6px", fontSize: "clamp(24px, 3vw, 34px)" }}>
            {filterState.search
              ? `Results for "${filterState.search}"`
              : "Search Verified Nagpur Jewellery"}
          </h1>
          <p style={{ margin: 0, color: "var(--muted)", fontSize: 13 }}>
            Search across product titles, SKUs, categories, metal purities, craftsmanship notes, and verified local showrooms.
          </p>

          <form onSubmit={handleSearchFormSubmit} className="search-hero-form">
            <div className="search-hero-input-wrap">
              <Search size={16} color="var(--muted)" />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search e.g. 22K Kolhapuri Saaj, diamond solitaire, SKU, or Batukbhai..."
                aria-label="Search marketplace jewellery"
              />
              {searchInput && (
                <button
                  type="button"
                  className="search-clear-btn"
                  onClick={() => {
                    setSearchInput("");
                    removeFilterChip("search");
                  }}
                  aria-label="Clear search query"
                >
                  <X size={14} />
                </button>
              )}
            </div>
            <button type="submit" className="button button--gold">
              <Search size={15} /> Search Catalogue
            </button>
          </form>
        </div>
      )}

      <div className="discovery-layout">
        {/* Faceted Filter Sidebar */}
        <aside
          className={`facet-sidebar ${mobileFiltersOpen ? "is-mobile-open" : ""}`}
          aria-label="Catalogue filters"
        >
          <div className="facet-sidebar-head">
            <strong style={{ fontSize: 13, display: "flex", alignItems: "center", gap: 6 }}>
              <SlidersHorizontal size={14} color="var(--gold-dark)" /> Refine Selection
            </strong>
            {appliedChips.length > 0 && (
              <button
                type="button"
                className="text-link"
                style={{ fontSize: 11, background: "none", border: 0, cursor: "pointer" }}
                onClick={clearAllFilters}
              >
                <RotateCcw size={11} /> Clear All
              </button>
            )}
          </div>

          {/* Fashion-First Quick Discovery Filters */}
          <div className="facet-group">
            <span className="facet-group-label">Delivery &amp; Shopping Mode</span>
            <div className="facet-pills-wrap">
              <button
                type="button"
                className={`facet-pill-btn ${filterState.sameDayOnly ? "is-active" : ""}`}
                onClick={() =>
                  applyPatch({ sameDayOnly: filterState.sameDayOnly ? undefined : true, page: 1 })
                }
              >
                Same-Day Delivery Eligible
              </button>
              <button
                type="button"
                className={`facet-pill-btn ${filterState.directBuyOnly ? "is-active" : ""}`}
                onClick={() =>
                  applyPatch({ directBuyOnly: filterState.directBuyOnly ? undefined : true, page: 1 })
                }
              >
                Ready to Buy
              </button>
              <button
                type="button"
                className={`facet-pill-btn ${filterState.city === "Nagpur" ? "is-active" : ""}`}
                onClick={() =>
                  applyPatch({ city: filterState.city === "Nagpur" ? undefined : "Nagpur", page: 1 })
                }
              >
                Nearby Nagpur Shops
              </button>
            </div>
          </div>

          {mode !== "search" && (
            <form onSubmit={handleSearchFormSubmit} className="facet-group">
              <label htmlFor="explorer-keyword-input" className="facet-group-label">
                Keyword / SKU
              </label>
              <div style={{ display: "flex", gap: 6 }}>
                <input
                  id="explorer-keyword-input"
                  className="facet-input"
                  placeholder="Title, SKU, metal..."
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                />
                <button type="submit" className="button button--light button--sm" aria-label="Apply keyword filter">
                  <Search size={13} />
                </button>
              </div>
            </form>
          )}

          {/* Category Hierarchy / Shop Breakdown Filter */}
          {mode === "shop" && shopCategoryBreakdown && shopCategoryBreakdown.length > 0 && (
            <div className="facet-group">
              <span className="facet-group-label">Showroom Collections</span>
              <div className="facet-pills-wrap">
                <button
                  type="button"
                  className={`facet-pill-btn ${!filterState.categorySlug || filterState.categorySlug === "all" ? "is-active" : ""}`}
                  onClick={() => applyPatch({ categorySlug: undefined, page: 1 })}
                >
                  All
                </button>
                {shopCategoryBreakdown.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    className={`facet-pill-btn ${filterState.categorySlug === cat.slug ? "is-active" : ""}`}
                    onClick={() =>
                      applyPatch({
                        categorySlug: filterState.categorySlug === cat.slug ? undefined : cat.slug,
                        page: 1,
                      })
                    }
                  >
                    {cat.name} ({cat.count})
                  </button>
                ))}
              </div>
            </div>
          )}

          {mode !== "shop" && rootNodes.length > 0 && (
            <div className="facet-group">
              <span className="facet-group-label">Jewellery Classification</span>
              {mode === "search" && (
                <select
                  className="facet-input"
                  aria-label="Filter by category"
                  value={filterState.categorySlug ?? "all"}
                  onChange={(e) =>
                    applyPatch({
                      categorySlug: e.target.value === "all" ? undefined : e.target.value,
                      subcategorySlug: undefined,
                      productTypeSlug: undefined,
                      page: 1,
                    })
                  }
                >
                  <option value="all">All Categories</option>
                  {rootNodes.map((node) => (
                    <option key={node.id} value={node.slug}>
                      {node.name}
                      {typeof node.productCount === "number" ? ` (${node.productCount})` : ""}
                    </option>
                  ))}
                  <option value="gold">22K Gold Collection</option>
                  <option value="diamonds">Diamonds &amp; Solitaires</option>
                  <option value="bridal">Bridal Sets</option>
                </select>
              )}

              {subcategoryNodes.length > 0 && (
                <select
                  className="facet-input"
                  aria-label="Filter by subcategory"
                  value={filterState.subcategorySlug ?? "all"}
                  onChange={(e) =>
                    applyPatch({
                      subcategorySlug: e.target.value === "all" ? undefined : e.target.value,
                      productTypeSlug: undefined,
                      page: 1,
                    })
                  }
                >
                  <option value="all">All Subcategories</option>
                  {subcategoryNodes.map((sub) => (
                    <option key={sub.id} value={sub.slug}>
                      {sub.name}
                      {typeof sub.productCount === "number" ? ` (${sub.productCount})` : ""}
                    </option>
                  ))}
                </select>
              )}

              {productTypeNodes.length > 0 && (
                <select
                  className="facet-input"
                  aria-label="Filter by product type"
                  value={filterState.productTypeSlug ?? "all"}
                  onChange={(e) =>
                    applyPatch({
                      productTypeSlug: e.target.value === "all" ? undefined : e.target.value,
                      page: 1,
                    })
                  }
                >
                  <option value="all">All Product Types</option>
                  {productTypeNodes.map((pt) => (
                    <option key={pt.id} value={pt.slug}>
                      {pt.name}
                      {typeof pt.productCount === "number" ? ` (${pt.productCount})` : ""}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}

          {/* Approved Price Range Filter */}
          <form onSubmit={handleApplyPriceRange} className="facet-group">
            <span className="facet-group-label">Approved Price Range (INR)</span>
            <div className="facet-price-row">
              <input
                type="number"
                min={0}
                className="facet-input"
                placeholder="Min ₹"
                value={minPriceInput}
                onChange={(e) => setMinPriceInput(e.target.value)}
                aria-label="Minimum price in INR"
              />
              <input
                type="number"
                min={0}
                className="facet-input"
                placeholder="Max ₹"
                value={maxPriceInput}
                onChange={(e) => setMaxPriceInput(e.target.value)}
                aria-label="Maximum price in INR"
              />
            </div>
            {priceValidationMsg && (
              <span style={{ fontSize: 11, color: "var(--red)" }}>{priceValidationMsg}</span>
            )}
            <div className="facet-pills-wrap">
              {PRICE_BUDGET_TIERS.map((tier) => {
                const isActive =
                  (tier.minPrice ?? null) === (filterState.minPrice ?? null) &&
                  (tier.maxPrice ?? null) === (filterState.maxPrice ?? null);
                return (
                  <button
                    key={tier.slug}
                    type="button"
                    className={`facet-pill-btn ${isActive ? "is-active" : ""}`}
                    onClick={() =>
                      isActive
                        ? setPricePreset(null, null)
                        : setPricePreset(tier.minPrice ?? null, tier.maxPrice ?? null)
                    }
                  >
                    {tier.shortLabel}
                  </button>
                );
              })}
            </div>
            <p style={{ margin: "6px 0 8px", fontSize: 11, color: "var(--muted)", lineHeight: 1.45 }}>
              Filters listings with an active visible price. Quote-only pieces appear without budget limits.
            </p>
            <button type="submit" className="button button--light button--sm">
              Apply Price Range
            </button>
          </form>

          {/* Verified Showroom Filter */}
          {mode !== "shop" && result.availableShops.length > 0 && (
            <div className="facet-group">
              <label htmlFor="facet-shop-select" className="facet-group-label">
                Verified Showroom
              </label>
              <select
                id="facet-shop-select"
                className="facet-input"
                value={filterState.shopId ?? "all"}
                onChange={(e) =>
                  applyPatch({
                    shopId: e.target.value === "all" ? undefined : e.target.value,
                    page: 1,
                  })
                }
              >
                <option value="all">All Verified Showrooms</option>
                {result.availableShops.map((shop) => (
                  <option key={shop.id} value={shop.id}>
                    {shop.displayName} ({(shop.locality || "Nagpur").split(",")[0]})
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Availability Filter (honors OOS policy) */}
          <div className="facet-group">
            <label htmlFor="facet-avail-select" className="facet-group-label">
              Availability Status
            </label>
            <select
              id="facet-avail-select"
              className="facet-input"
              value={filterState.availabilityStatus ?? "all"}
              onChange={(e) =>
                applyPatch({
                  availabilityStatus:
                    e.target.value === "all"
                      ? undefined
                      : (e.target.value as PublicAvailabilityFilterOption),
                  page: 1,
                })
              }
            >
              <option value="all">All Eligible Statuses</option>
              {result.availableAvailabilityStatuses.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {/* Dynamic Category-Adaptive Attributes */}
          {visibleAttributes.map((def) => {
            const currentVal = readAttributeValue(filterState, def.code);
            if (def.dataType === "boolean") {
              const isChecked = currentVal === true || currentVal === "true";
              return (
                <div className="facet-group" key={def.id}>
                  <span className="facet-group-label">{def.label}</span>
                  <div className="facet-pills-wrap">
                    <button
                      type="button"
                      className={`facet-pill-btn ${currentVal === undefined ? "is-active" : ""}`}
                      onClick={() => handleDynamicAttributeChange(def, undefined)}
                    >
                      Any
                    </button>
                    <button
                      type="button"
                      className={`facet-pill-btn ${isChecked ? "is-active" : ""}`}
                      onClick={() => handleDynamicAttributeChange(def, !isChecked ? true : undefined)}
                    >
                      Yes
                    </button>
                  </div>
                </div>
              );
            }

            if (def.dataType === "multi_select" && def.options.length > 0) {
              const selectedArr = Array.isArray(currentVal)
                ? currentVal
                : typeof currentVal === "string" && currentVal
                ? [currentVal]
                : [];
              return (
                <div className="facet-group" key={def.id}>
                  <span className="facet-group-label">{def.label}</span>
                  <div className="facet-pills-wrap">
                    {def.options.map((opt) => {
                      const active = selectedArr.some(
                        (v) => v.toLowerCase() === opt.value.toLowerCase()
                      );
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          className={`facet-pill-btn ${active ? "is-active" : ""}`}
                          onClick={() => {
                            if (def.code === "occasion" && selectedArr.length <= 1) {
                              handleDynamicAttributeChange(
                                def,
                                active ? undefined : opt.value
                              );
                              return;
                            }
                            const nextArr = active
                              ? selectedArr.filter(
                                  (v) => v.toLowerCase() !== opt.value.toLowerCase()
                                )
                              : [...selectedArr, opt.value];
                            handleDynamicAttributeChange(
                              def,
                              nextArr.length > 0 ? nextArr : undefined
                            );
                          }}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            }

            if (def.options.length > 0) {
              const selectValue =
                typeof currentVal === "string"
                  ? currentVal
                  : Array.isArray(currentVal)
                  ? currentVal[0] ?? "all"
                  : "all";
              return (
                <div className="facet-group" key={def.id}>
                  <label htmlFor={`facet-attr-${def.code}`} className="facet-group-label">
                    {def.label}
                  </label>
                  <select
                    id={`facet-attr-${def.code}`}
                    className="facet-input"
                    value={selectValue}
                    onChange={(e) => handleDynamicAttributeChange(def, e.target.value)}
                  >
                    <option value="all">All {def.label}</option>
                    {def.options.map((opt) => (
                      <option key={opt.id} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              );
            }

            return null;
          })}
        </aside>

        {/* Results Column */}
        <div>
          <div className="discovery-toolbar">
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <button
                type="button"
                className="button button--light button--sm facet-mobile-toggle"
                onClick={() => setMobileFiltersOpen((prev) => !prev)}
              >
                <SlidersHorizontal size={13} />
                {mobileFiltersOpen ? "Hide Filters" : `Filters${appliedChips.length > 0 ? ` (${appliedChips.length})` : ""}`}
              </button>

              <span style={{ fontSize: 12.5, color: "var(--muted)", fontWeight: 600 }}>
                {loading
                  ? "Updating verified catalogue..."
                  : result.total === 0
                  ? "0 pieces matching selection"
                  : `Showing ${startIdx}–${endIdx} of ${result.total} verified piece${result.total === 1 ? "" : "s"}`}
              </span>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <label htmlFor="discovery-sort-select" style={{ fontSize: 11.5, color: "var(--muted)", fontWeight: 600 }}>
                Sort by:
              </label>
              <select
                id="discovery-sort-select"
                className="catalog-filter-select"
                value={filterState.sort}
                onChange={(e) =>
                  applyPatch({ sort: e.target.value as DiscoverySortOption, page: 1 })
                }
              >
                {filterState.search && <option value="relevance">Best Match</option>}
                <option value="newest">Newest Arrivals</option>
                <option value="popularity">Popularity / Bestsellers</option>
                <option value="price-asc">Estimated Price: Low to High</option>
                <option value="price-desc">Estimated Price: High to Low</option>
                <option value="weight-asc">Weight: Low to High</option>
                <option value="weight-desc">Weight: High to Low</option>
                <option value="title-asc">Name: A to Z</option>
              </select>
            </div>
          </div>

          {appliedChips.length > 0 && (
            <div className="filter-chips-bar" aria-label="Applied filters">
              {appliedChips.map((chip) => (
                <span className="filter-chip" key={chip.key}>
                  <span>
                    {chip.label}: <strong>{chip.valueLabel}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => removeFilterChip(chip.key)}
                    aria-label={`Remove ${chip.label} filter`}
                  >
                    <X size={12} />
                  </button>
                </span>
              ))}
              <button
                type="button"
                className="button button--quiet button--sm"
                onClick={clearAllFilters}
              >
                Clear All
              </button>
            </div>
          )}

          {errorMsg ? (
            <ErrorState
              title="Catalogue search could not be loaded"
              message={errorMsg}
              onRetry={() => void executeStateUpdate(filterState)}
            />
          ) : result.products.length > 0 ? (
            <div
              className="products-grid"
              style={{ opacity: loading ? 0.65 : 1, transition: "opacity 0.15s ease" }}
            >
              {result.products.map((product) => (
                <ProductCard
                  key={product.id}
                  product={product}
                  onEnquire={onEnquireProduct}
                />
              ))}
            </div>
          ) : (
            <EmptyState
              title={
                emptyTitle ||
                (filterState.search
                  ? `No jewellery found matching "${filterState.search}"`
                  : "No active jewellery pieces match these filters")
              }
              description={
                emptyDescription ||
                "Try clearing a filter chip, broadening your price range, or exploring another jewellery category."
              }
              action={{
                label: "Reset Filters & Search",
                onClick: clearAllFilters,
              }}
            />
          )}

          {result.totalPages > 1 && (
            <nav className="pagination-bar" aria-label="Catalogue pagination">
              <span style={{ fontSize: 12, color: "var(--muted)" }}>
                Page {result.page} of {result.totalPages}
              </span>

              <div className="pagination-buttons">
                <button
                  type="button"
                  className="pagination-btn"
                  disabled={result.page <= 1 || loading}
                  onClick={() => applyPatch({ page: result.page - 1 }, true)}
                  aria-label="Previous page"
                >
                  <ChevronLeft size={14} /> Prev
                </button>

                {pageNumbers.map((entry, idx) =>
                  entry === "ellipsis" ? (
                    <span
                      key={`el-${idx}`}
                      style={{ padding: "0 4px", color: "var(--muted)", fontSize: 12 }}
                    >
                      …
                    </span>
                  ) : (
                    <button
                      key={entry}
                      type="button"
                      className={`pagination-btn ${entry === result.page ? "is-active" : ""}`}
                      disabled={loading}
                      onClick={() => applyPatch({ page: entry }, true)}
                    >
                      {entry}
                    </button>
                  )
                )}

                <button
                  type="button"
                  className="pagination-btn"
                  disabled={result.page >= result.totalPages || loading}
                  onClick={() => applyPatch({ page: result.page + 1 }, true)}
                  aria-label="Next page"
                >
                  Next <ChevronRight size={14} />
                </button>
              </div>
            </nav>
          )}
        </div>
      </div>
    </div>
  );
}

