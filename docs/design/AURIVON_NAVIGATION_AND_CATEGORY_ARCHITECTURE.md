# AURIVON — Navigation, Category & Discovery Route Architecture

## 1. Navigation Mapping Overview (`lib/discovery/navigation.ts`)

Every top-level desktop Mega Menu group, mobile accordion item, footer link, budget card, and curated collection maps deterministically to live Next.js App Router pages backed by PostgreSQL taxonomy & discovery queries.

### 1.1 Header Mega Menu & Mobile Accordion Hierarchy

| Top Group | Target Route | Sub-Navigation & Real Filter Mapping |
| :--- | :--- | :--- |
| **All Jewellery** | `/category/all` | Rings (`/category/rings`), Earrings (`/category/earrings`), Necklaces (`/category/necklaces`), Pendants (`/category/pendants`), Bangles (`/category/bangles`), Bracelets (`/category/bracelets`), Chains (`/category/chains`), Mangalsutras (`/category/mangalsutras`), Nose Pins (`/category/nose-jewellery`), Anklets (`/category/anklets`), Bridal Sets (`/category/bridal-sets`), Men's Jewellery (`/category/mens-jewellery`), Shop by Budget links (`/search?minPrice=...&maxPrice=...`) |
| **Gold** | `/category/gold` | Gold Rings (`/category/rings?metal=Gold`), Gold Earrings (`/category/earrings?metal=Gold`), Gold Necklaces (`/category/necklaces?metal=Gold`), Gold Bangles (`/category/bangles?metal=Gold`), Gold Chains (`/category/chains?metal=Gold`), Gold Mangalsutras (`/category/mangalsutras?metal=Gold`), 22K (`/search?metal=Gold&purity=22K`), 18K (`/search?metal=Gold&purity=18K`), 24K (`/search?metal=Gold&purity=24K`), Maharashtrian Heritage, Temple |
| **Diamond** | `/category/diamonds` | Diamond Rings (`/category/rings?stone=Natural%20Diamond`), Diamond Earrings (`/category/earrings?stone=Natural%20Diamond`), Diamond Necklaces, Diamond Pendants, Diamond Bracelets, Solitaire Classics (`/search?style=Solitaire%20Classic`), Lab-Grown (`/search?stone=Lab-Grown%20Diamond`), Engagement (`/search?occasion=Engagement`) |
| **Silver** | `/category/silver-jewellery` | All Silver (`/category/silver-jewellery`), Silver Rings, Silver Earrings, Silver Chains, Silver Anklets, Silver Pendants, 925 Sterling Edit (`/search?metal=Silver&purity=925`), Daily Wear & Gifting |
| **Fashion** | `/category/fashion-contemporary-jewellery` | All Fashion (`/category/fashion-contemporary-jewellery`), Fashion Earrings, Contemporary Necklaces, Fashion Bracelets, Under ₹5,000 (`/search?maxPrice=5000`), Ready-to-Buy (`/search?avail=available`), Modern Minimal (`/collections/modern-minimal`) |
| **Gemstones** | `/category/precious-stone-jewellery` | Precious-Stone Jewellery (`/category/precious-stone-jewellery`), Emerald (`/search?stone=Emerald`), Ruby (`/search?stone=Ruby`), Natural Pearl (`/search?stone=Pearl`), Uncut Polki (`/search?stone=Polki`), 950 Platinum (`/search?metal=Platinum`) |
| **Collections** | `/collections` | Daily Wear (`/collections/daily-wear`), Wedding Edit (`/collections/wedding`), Festive (`/collections/festive`), Modern Minimal (`/collections/modern-minimal`), Traditional (`/collections/traditional`), Gifting (`/collections/gifting`), Under ₹50K (`/collections/under-50k`), Newly Added (`/collections/new-arrivals`) |
| **Discover** | `/shops` | Verified Jewellers (`/shops`), Custom Studio (`/custom-request`), Compare (`/compare`), Help Centre (`/help`), Fulfilment (`/guides/fulfilment`), Seller Verification (`/guides/seller-verification`), Ring Size (`/guides/ring-size`), Jewellery Care (`/guides/jewellery-care`), FAQs (`/faqs`) |

---

## 2. Mobile Bottom App Bar (`components/mobile-bottom-nav.tsx`)

- `Home` -> `/`
- `Categories` -> `/category/all`
- `Wishlist` -> `/customer/wishlist`
- `Orders` -> `/customer/orders`
- `Account` -> Role-aware (`/customer/account`, `/seller/dashboard`, `/admin/dashboard`, or `/login`)

Automatically hidden inside `/seller`, `/admin`, `/checkout`, and `/auth` to prevent workspace clutter.

---

## 3. Budget Tier Filter Rules (`lib/discovery/server.ts`, `lib/discovery/schemas.ts`)

| Budget Label | Query String | SQL Behavior |
| :--- | :--- | :--- |
| `Under ₹5,000` | `/search?maxPrice=5000` | Numeric effective price `> 0 AND <= 5000` |
| `Under ₹10,000` | `/search?maxPrice=10000` | Numeric effective price `> 0 AND <= 10000` |
| `Under ₹25,000` | `/search?maxPrice=25000` | Numeric effective price `> 0 AND <= 25000` |
| `Under ₹50,000` | `/search?maxPrice=50000` | Numeric effective price `> 0 AND <= 50000` |
| `₹50,000 – ₹1,00,000` | `/search?minPrice=50000&maxPrice=100000` | `>= 50000 AND <= 100000` |
| `Above ₹1,00,000` | `/search?minPrice=100000` | `>= 100000` |

**Quotation-Only Guarantee**: Items with `pricing_mode = 'quote_only'`, `metadata.purchaseMode` in `('quote_only', 'quotation_required')`, `metadata.isPriceVisible = 'false'`, or `is_rate_unavailable = true` (when non-manual) resolve to `NULL` in `EFFECTIVE_PUBLIC_PRICE_SQL` and are never surfaced inside numeric budget filters.

---

## 4. Curated Collections & SEO Sitemap Integration

- Canonical collection landing pages under `/collections` and `/collections/[slug]` resolve dynamically via `executePublicCatalogueQuery`, honoring all user refinement facets (`shop`, `cat`, `metal`, `purity`, `stone`, `minPrice`, `maxPrice`, `sort`).
- Query-parameterized variations automatically carry `noindex, follow` metadata (`hasNonCanonicalSearchParams`) pointing canonical tags cleanly to `/collections/[slug]` or `/category/[slug]`.
- `buildSitemapEntries()` in `lib/seo/sitemap.ts` outputs `/shops` only when verified showrooms exist (`shops.length > 0`), `/collections` & curated collection URLs only when active public products exist (`products.length > 0`), and static informational guides (`/help`, `/faqs`, `/guides/*`).
