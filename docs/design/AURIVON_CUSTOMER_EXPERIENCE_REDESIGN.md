# AURIVON — Customer Experience Redesign Specification

## 1. Objective & Design Principles

AURIVON is a verified multi-vendor jewellery marketplace serving independent jewellery showrooms and customers across Nagpur. This redesign reorganizes header navigation, search, budget discovery, multi-shop curated collections, jeweller storefront discovery, and trust/help documentation while retaining AURIVON's original brand identity:

- **Color Palette**: Ivory surface (`#FAF8F5` / `#FFFEFC`), Heritage Gold (`#B38738` / `#9A722E`), Deep Burgundy (`#722631`), high-contrast dark mode tokens.
- **Original Identity**: Zero external brand cloning, zero copied visual trademarks, and zero fabricated product/rating/contact data.
- **Hybrid Commerce Integrity**: Ready-to-buy eligible items (`Add to Cart`, `Buy Now`) and showroom-quoted items (`Request Quotation`, `Price on Request`) coexist cleanly across browse, search, budget filters, collections, and PDPs.

---

## 2. Implemented Experience Enhancements

### 2.1 Header, Search & Recent History (`components/site-header.tsx`, `lib/discovery/navigation.ts`)
- **Standardized Search Placeholder**: `"Search rings, necklaces, earrings, jewellers and more..."`
- **Multi-Entity Ranked Search**: Matches titles, SKUs, categories/subcategories/product types, typed public attributes (metal, purity, stone, style, occasion, finish), legacy JSON attributes, and verified jeweller names/localities (`lib/discovery/server.ts`).
- **Live Debounced Suggestions & Recent Searches**: Shows category chips, product previews, showroom matches, `localStorage` recent search pills (`aurivon-recent-searches-v1`, max 6 items, user-clearable), and quick material/budget discovery shortcuts when focused with empty input.
- **Clean Mobile Header**: Compact bar (`AURIVON` logo, expandable search toggle, shopping bag badge, account quick link, drawer trigger) paired with fixed 5-tab mobile bottom navigation (`Home`, `Categories`, `Wishlist`, `Orders`, `Account`).

### 2.2 Desktop Mega Menu & Mobile Accordion Drawer (`components/site-header.tsx`)
- 8 structured groups (`All Jewellery`, `Gold`, `Diamond`, `Silver`, `Fashion`, `Gemstones`, `Collections`, `Discover`) mapped strictly to working `/category/*`, `/search?*`, `/collections/*`, `/shops`, `/custom-request`, `/help`, and `/guides/*` routes.
- Desktop opens a multi-column Mega Menu with featured editorial callout card and keyboard Escape / hover forgiveness handling.
- Mobile drawer renders expandable accordions (`ChevronDown`/`ChevronUp`), 6 one-tap Shop-by-Budget pills, Jeweller Directory, Help & Guides, Wishlist, Compare, Orders, Cart, Theme toggle, and role-aware workspace links.

### 2.3 Shop by Price / Budget (`lib/discovery/navigation.ts`, `lib/discovery/server.ts`, `components/discovery/catalogue-explorer.tsx`)
- Supports 6 budget tiers:
  1. `Under ₹5,000` (`maxPrice=5000`)
  2. `Under ₹10,000` (`maxPrice=10000`)
  3. `Under ₹25,000` (`maxPrice=25000`)
  4. `Under ₹50,000` (`maxPrice=50000`)
  5. `₹50,000 – ₹1,00,000` (`minPrice=50000&maxPrice=100000`)
  6. `Above ₹1,00,000` (`minPrice=100000`)
- SQL budget filtering (`EFFECTIVE_PUBLIC_PRICE_SQL`) strictly excludes `quote_only`, `QUOTATION_REQUIRED`, and `isPriceVisible = false` listings so quotation-required pieces are never filtered by misleading price figures.

### 2.4 Data-Driven Homepage Merchandising & Admin Governance (`components/marketplace-home-view.tsx`, `lib/discovery/merchandising-config.ts`)
- Structured vertical journey: Hero Banner -> Trust Bar & Live Rate Board -> Shop by Category -> Shop by Material -> Shop by Budget -> Curated Collections -> Daily Wear Edit -> Wedding & Occasion Edit -> Trending & Featured -> Under ₹50K -> Recommended/Recently Viewed -> Verified Jewellers Directory Showcase -> New Arrivals -> Custom Studio -> How It Works & Customer Assistance -> Jeweller Onboarding.
- **Sparse DB Resilience**: Data-backed product rows (`Daily Wear`, `Wedding`, `Under ₹50K`, `New Arrivals`) automatically hide when empty rather than rendering fake items.
- **Multi-Shop Diversification**: `diversifyAcrossShops()` distributes carousels round-robin across distinct participating showrooms.
- **Admin Governance**: Configurable via existing `PlatformSetting` store under key `homepage.merchandising` (`actions/admin-governance.ts` + Admin Platform Settings panel), zero schema migration required.

### 2.5 Curated Multi-Shop Collections & Jeweller Directory
- `/collections` (`app/collections/page.tsx`) & `/collections/[slug]` (`app/collections/[slug]/page.tsx`): Dynamic multi-vendor edits (`daily-wear`, `wedding`, `festive`, `modern-minimal`, `traditional`, `gifting`, `under-50k`, `new-arrivals`) powered by `searchPublicCatalogueAction` + `CatalogueExplorer`.
- `/shops` (`app/shops/page.tsx`): Independent Jewellers Directory with text search, Nagpur locality pills, verified status badge, listing & branch counts, and direct links to `/shops/[slug]`.

### 2.6 Customer Support, Information Pages & Footer (`app/help`, `app/faqs`, `app/guides/*`, `components/site-footer.tsx`)
- Added live routes: `/help`, `/faqs`, `/guides/fulfilment`, `/guides/seller-verification`, `/guides/jewellery-care`, `/guides/ring-size`.
- Updated `SiteFooter` into organized `ABOUT`, `CUSTOMER SUPPORT`, `INFORMATION`, `DISCOVER`, plus `CONTACT` & `SOCIAL` slots that read only configured `NEXT_PUBLIC_SUPPORT_*` and `NEXT_PUBLIC_SOCIAL_*` environment variables (never fabricated contacts or handles).

---

## 3. Module 6 — Image-Based Search Feasibility Audit & Future Architecture Design

### 3.1 Codebase Audit Result
- Audited `package.json`, `.env.example`, `prisma/schema.prisma`, `next.config.ts`, and `lib/discovery/server.ts`.
- AURIVON currently has **no computer-vision model SDK, vector database extension (`pgvector`), image embedding index, or external vision API keys** configured.
- **Design Decision**: Visual search is **not** faked via filename/text fallback in production UI. Customers continue using instant multi-field text search, category/material filters, and bespoke Custom Studio reference uploads.

### 3.2 Recommended Secure Future Implementation
When prioritized post-MVP:
1. **Image Ingestion Pipeline**: On product image approval, compute deterministic perceptual hash + vision multimodal embeddings (e.g., CLIP / Vertex AI Multimodal Embeddings stored in PostgreSQL `pgvector` with HNSW index).
2. **Scoped Upload Endpoint**: Signed direct upload or memory-only stream (`<= 5 MB`, magic-byte validated JPEG/PNG/WebP, EXIF/GPS stripped server-side, strict rate limiting per IP/session, zero arbitrary filesystem execution).
3. **Filtered Vector Query**: Top-K cosine similarity restricted strictly by public eligibility predicates (`status = 'active'`, `shop.verificationStatus = 'verified'`, `shop.sellingStatus = 'active'`, active taxonomy chain, OOS policy) plus optional user category/budget filters.

---

## 4. Module 10 — Old Gold / Jewellery Exchange Program Specification (HIDDEN BY POLICY)

> **Launch Gate**: As required, no Old Gold Exchange UI, banner, calculator, route, or customer navigation item is exposed in the live storefront until explicit founder, commercial, and legal approval.

### 4.1 Business & Valuation Model
- **Participation Opt-In**: Jeweller showrooms explicitly opt into Old Gold Exchange at showroom/branch level; exchange applies only when physical in-store purity testing is performed.
- **Assay & Testing**: XRF non-destructive purity analysis + calibrated electronic scale weighing conducted transparently in front of the customer on showroom premises before deduction.
- **Deduction Policy**: Documented transparent formula (`Net Tested Fine Weight × Live Reference/Agreed Exchange Rate − Declared Melting/Wastage Deduction Percentage`), zero hidden melting loss.

### 4.2 Settlement, Fraud Prevention & Dispute Handling
- **Settlement Scope**: Value is issued strictly as showroom credit note against a linked new purchase invoice (not cash payout / quasi-banking).
- **Mandatory KYC & Provenance**: Government photo ID verification + signed Ownership & Provenance Declaration aligned with local police/compliance anti-theft record retention requirements.
- **Dispute & Escrow Trail**: Mandatory timestamped pre-melt photo proof + signed customer weight/purity acceptance slip stored in immutable audit records before melting occurs.
- **Compliance Pre-Requisites**: Legal Metrology weight calibration verification, GST Exchange Supply rules review, RBI/PMLA non-cash threshold check, and formal founder counsel approval prior to UI enablement.
